//! One member at work. Each has a task of its own, so members of a chat answer at the same time and one that is slow
//! or broken holds nobody up.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio::time::Instant;
use uuid::Uuid;

use crate::agent::{self, Agent, In, Out};
use crate::core::Core;
use crate::model::{Answers, Body, LiveTool, MemberState, Mode, TurnStatus};

pub enum Order {
    /// There may be something to do.
    Wake,
    Stop,
    Answer {
        id: String,
        allow: bool,
        note: Option<String>,
        answers: Answers,
    },
    /// The model or the mode has changed.
    Changed,
    Leave,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Settings {
    pub model: Option<String>,
    pub mode: Mode,
}

pub fn spawn(core: Arc<Core>, id: String) -> mpsc::UnboundedSender<Order> {
    let (orders, inbox) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut work = Work {
            core,
            id,
            agent: None,
            busy: false,
            stopping: false,
            settings: Settings::default(),
            background: false,
            tools: HashMap::new(),
            asks: Vec::new(),
            said: None,
        };
        work.run(inbox).await;
    });
    orders
}

/// Programs number their asks from zero after every start. With only their numbers, a new ask would pass for an old one
/// that has been answered already.
struct OpenAsk {
    name: String,
    of_the_program: String,
}

struct Work {
    core: Arc<Core>,
    id: String,
    agent: Option<Agent>,
    busy: bool,
    stopping: bool,
    /// What the running program was started with.
    settings: Settings,
    /// It has something of its own going on, like a server that the person has asked for.
    background: bool,
    tools: HashMap<String, LiveTool>,
    asks: Vec<OpenAsk>,
    /// The message being answered, to say it again to a new conversation when the old one is lost.
    said: Option<i64>,
}

impl Work {
    async fn run(&mut self, mut inbox: mpsc::UnboundedReceiver<Order>) {
        let mut idle_since = Instant::now();
        loop {
            if !self.busy && self.next() {
                continue;
            }
            if self.busy {
                idle_since = Instant::now();
            }
            let rest = idle_since + self.core.patience();
            tokio::select! {
                order = inbox.recv() => match order {
                    Some(Order::Wake) => {}
                    Some(Order::Stop) => if self.busy && !self.stopping {
                        self.stopping = true;
                        self.tell(In::Stop);
                    },
                    Some(Order::Answer { id, allow, note, answers }) => self.answer(&id, allow, note, answers),
                    Some(Order::Changed) => if !self.busy { self.close() },
                    Some(Order::Leave) | None => {
                        self.core.end_block(&self.id);
                        self.close();
                        return;
                    }
                },
                out = heard(&mut self.agent) => match out {
                    Some(out) => self.heard(out),
                    None => self.agent = None,
                },
                // An idle program holds hundreds of megabytes. The conversation is taken up again when needed.
                () = tokio::time::sleep_until(rest), if self.agent.is_some() && !self.busy && !self.background => self.close(),
            }
        }
    }

    fn tell(&self, order: In) {
        if let Some(agent) = &self.agent {
            let _ = agent.input.send(order);
        }
    }

    fn close(&mut self) {
        // The program saves what it has to and ends; nobody waits for it.
        self.tell(In::Close);
        self.agent = None;
        self.background = false;
    }

    /// Takes the next message of the queue. `false` when there is none.
    fn next(&mut self) -> bool {
        let Some((seq, text, settings)) = self.core.next_message(&self.id) else { return false };
        // Read together with the message, so settings that were changed before it was sent always count for it.
        if self.agent.is_some() && self.settings != settings {
            self.close();
        }
        let state = if self.agent.is_some() { MemberState::Working } else { MemberState::Starting };
        // What cannot be marked as taken would be taken again and again.
        if !self.core.begin(&self.id, seq, state) {
            return false;
        }
        self.busy = true;
        self.said = Some(seq);
        self.say(text);
        true
    }

    fn say(&mut self, text: String) {
        if self.agent.is_none() {
            match self.core.launch(&self.id) {
                Ok(launch) => {
                    self.settings = Settings { model: launch.model.clone(), mode: launch.mode };
                    self.agent = Some(agent::start(launch));
                }
                Err(problem) => return self.finish(TurnStatus::Failed, Some(format!("{problem:#}"))),
            }
        }
        self.tell(In::Say(text));
    }

    fn answer(&mut self, name: &str, allow: bool, note: Option<String>, answers: Answers) {
        let Some(place) = self.asks.iter().position(|ask| ask.name == name) else { return };
        let ask = self.asks.remove(place);
        let shown = (!answers.is_empty()).then(|| answers.clone());
        self.core.emit(&self.id, Body::AskDone { id: ask.name, allowed: allow, answers: shown, withdrawn: false });
        if self.asks.is_empty() {
            self.core.set_state(&self.id, MemberState::Working);
        }
        self.tell(In::Answer { id: ask.of_the_program, allow, note, answers });
    }

    fn heard(&mut self, out: Out) {
        let (core, id) = (self.core.clone(), self.id.clone());
        if !self.busy && matches!(out, Out::Text(_) | Out::ToolStart { .. } | Out::Ask { .. }) {
            // Something it had left running in the background has come to an end, and it goes on by itself.
            self.busy = true;
            core.begin(&id, 0, MemberState::Working);
        }
        match out {
            Out::Session(session) => {
                core.set_session(&id, Some(&session));
                if self.busy && self.asks.is_empty() {
                    core.set_state(&id, MemberState::Working);
                }
            }
            Out::SessionLost => {
                self.agent = None;
                core.set_session(&id, None);
                if self.stopping {
                    return self.finish(TurnStatus::Stopped, None);
                }
                match self.said.and_then(|seq| core.whole_story(&id, seq)) {
                    Some(text) => {
                        core.emit(
                            &id,
                            Body::Note {
                                text: "Прежний разговор не нашёлся, продолжаю по записи этого чата".into()
                            },
                        );
                        self.say(text);
                    }
                    None => self.finish(TurnStatus::Failed, Some("Прежний разговор не нашёлся".into())),
                }
            }
            Out::Text(text) => core.write(&id, &text),
            Out::TextEnd => core.end_block(&id),
            Out::ToolStart { id: tool, name, title } => {
                let shown = LiveTool { id: tool.clone(), name, title };
                core.show_tool(&id, Some(shown.clone()));
                self.tools.insert(tool, shown);
            }
            Out::ToolEnd { id: tool, detail, failed } => {
                if let Some(LiveTool { name, title, .. }) = self.tools.remove(&tool) {
                    core.emit(&id, Body::Tool { id: tool, name, title, detail, failed });
                }
                core.show_tool(&id, self.tools.values().next().cloned());
            }
            Out::Ask { id: ask, tool, title, detail, questions } => {
                core.end_block(&id);
                // The part before the colon leads an answer back to this member.
                let name = format!("{id}:{}", Uuid::new_v4());
                self.asks.push(OpenAsk { name: name.clone(), of_the_program: ask });
                // In this order: whoever sees the ask must find the member waiting.
                core.set_state(&id, MemberState::Waiting);
                core.emit(&id, Body::Ask { id: name, tool, title, detail, questions });
            }
            Out::AskGone(ask) => {
                if let Some(place) = self.asks.iter().position(|open| open.of_the_program == ask) {
                    let ask = self.asks.remove(place);
                    self.withdraw(ask);
                    if self.asks.is_empty() && self.busy {
                        core.set_state(&id, MemberState::Working);
                    }
                }
            }
            Out::Limits(windows) => core.set_limits(&id, windows),
            Out::Note(text) => core.emit(&id, Body::Note { text }),
            Out::Background(going) => self.background = going,
            Out::Turn(status, problem) => self.finish(status, problem),
            Out::Gone(problem) => {
                self.agent = None;
                self.background = false;
                if self.busy {
                    let words = problem.unwrap_or_default();
                    let status = if self.stopping { TurnStatus::Stopped } else { TurnStatus::Failed };
                    let said = if words.is_empty() {
                        "Программа закрылась посреди ответа".into()
                    } else {
                        words
                    };
                    self.finish(status, (!self.stopping).then_some(said));
                }
            }
        }
    }

    fn withdraw(&self, ask: OpenAsk) {
        self.core.emit(&self.id, Body::AskDone { id: ask.name, allowed: false, answers: None, withdrawn: true });
    }

    fn finish(&mut self, status: TurnStatus, problem: Option<String>) {
        if !self.busy {
            return;
        }
        self.core.end_block(&self.id);
        for (id, LiveTool { name, title, .. }) in std::mem::take(&mut self.tools) {
            self.core.emit(&self.id, Body::Tool { id, name, title, detail: None, failed: true });
        }
        for ask in std::mem::take(&mut self.asks) {
            self.withdraw(ask);
        }
        // A stop that came a moment too late has stopped nothing.
        self.stopping = false;
        self.busy = false;
        self.said = None;
        self.core.finish(&self.id, status, problem);
    }
}

async fn heard(agent: &mut Option<Agent>) -> Option<Out> {
    match agent {
        Some(agent) => agent.output.recv().await,
        None => std::future::pending().await,
    }
}

pub const PATIENCE: Duration = Duration::from_secs(15 * 60);
