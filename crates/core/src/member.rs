//! One member at work. Each has a task of its own, so members of a chat answer at the same time and one that is slow
//! or broken holds nobody up.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio::time::Instant;
use uuid::Uuid;

use crate::agent::{self, Agent, In, Message, Out};
use crate::before::Sign;
use crate::bounds::Fence;
use crate::core::Core;
use crate::cut;
use crate::drive;
use crate::mind::Mind;
use crate::model::{Answers, Attachment, Body, LiveTool, MemberState, Mode, TurnStatus};
use crate::risk::{self, Act, Acts, Need};
use crate::tools;
use crate::trust::Trust;
use crate::word;

pub enum Order {
    /// There may be something to do.
    Wake,
    /// The answer that has broken off is taken up.
    Again,
    /// A message of the line goes into the answer that is being written.
    Add(String),
    Stop,
    Answer {
        id: String,
        allow: bool,
        note: Option<String>,
        answers: Answers,
    },
    /// The model, the mode or the boundaries have changed.
    Changed,
    /// Its conversation has gone on elsewhere, and a program that still runs here does not know that.
    Outgrown,
    /// The person goes on in a terminal. A program that only waits here lets go of the conversation.
    Rest,
    /// The person has gone back, and what runs here belongs to the way that was left.
    Elsewhere,
    Leave,
}

impl Order {
    /// Which kind it is, for `trail.rs`. What the person has written stays out of that.
    pub fn name(&self) -> &'static str {
        match self {
            Self::Wake => "wake up",
            Self::Again => "go on with the answer",
            Self::Add(_) => "take this in as well",
            Self::Stop => "stop",
            Self::Answer { allow: true, .. } => "yes",
            Self::Answer { .. } => "no",
            Self::Changed => "something was set anew",
            Self::Outgrown => "the conversation has gone on elsewhere",
            Self::Rest => "let go of the conversation",
            Self::Elsewhere => "the person has gone back",
            Self::Leave => "leave",
        }
    }
}

/// The next message of the queue, ready to be said.
pub struct Next {
    pub seq: i64,
    pub text: String,
    pub files: Vec<Attachment>,
    pub settings: Settings,
    /// What the conversation knows about its part from now on. `None`: this one tells nothing, it is only a command.
    pub told: Option<Option<String>>,
    /// The conversation that it goes into.
    pub session: Option<String>,
    /// That the person has gone back, if this message tells it.
    pub back: Option<String>,
    /// It was broken off with the app and is taken up by itself.
    pub goes_on: bool,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Settings {
    pub mind: Mind,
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
            fence: Fence::default(),
            unguarded: false,
            trust: Trust::default(),
            before: Mode::default(),
            chosen: Mode::default(),
            folder: PathBuf::new(),
            background: false,
            tools: HashMap::new(),
            asks: Vec::new(),
            said: None,
            outgrown: false,
            session: None,
            place: None,
            back: None,
            given: Vec::new(),
            round: 0,
            looks: None,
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
    need: Need,
    /// The action that waits for the answer, when it has been told of already.
    tool: Option<String>,
}

struct Work {
    core: Arc<Core>,
    id: String,
    agent: Option<Agent>,
    busy: bool,
    stopping: bool,
    /// What the running program works with.
    settings: Settings,
    /// What it was told at its start to ask about.
    fence: Fence,
    /// The chat was told that this program does not tell of everything first.
    unguarded: bool,
    /// What of the folder it was given at its start.
    trust: Trust,
    /// The mode before the last change, if the program does not take the new one.
    before: Mode,
    /// The mode the person has chosen. Asks of the program are answered by it, whatever the program was started with.
    chosen: Mode,
    folder: PathBuf,
    /// It has something of its own going on, like a server that the person has asked for.
    background: bool,
    tools: HashMap<String, LiveTool>,
    asks: Vec<OpenAsk>,
    /// The message being answered, to say it again to a new conversation when the old one is lost.
    said: Option<i64>,
    /// The running program does not know what its conversation has heard elsewhere.
    outgrown: bool,
    /// The conversation of the running program, as the member had it then.
    session: Option<String>,
    /// Where that conversation stands at the end of this answer.
    place: Option<String>,
    /// What the message being answered tells about a way that was left, for the same case as `said`.
    back: Option<String>,
    /// Messages that were said into the answer and that the program has not read yet, by their name in the line.
    given: Vec<String>,
    /// The message whose answer everything that is done now belongs to. It stays when the answer is over.
    round: i64,
    /// To be set before it does anything: somebody may still look how the files were before this message.
    looks: Option<Sign>,
}

impl Work {
    async fn run(&mut self, mut inbox: mpsc::UnboundedReceiver<Order>) {
        let mut idle_since = Instant::now();
        loop {
            // With what it was given at the very end of its answer the program begins the next one by itself.
            if !self.busy && self.given.is_empty() && self.next() {
                continue;
            }
            if self.busy {
                idle_since = Instant::now();
            }
            let rest = idle_since + self.core.patience();
            tokio::select! {
                order = inbox.recv() => match order {
                    Some(Order::Wake) => {}
                    // Between the press and this moment something else may have begun.
                    Some(Order::Again) => if !self.busy && !cut::is_cut() && let Some(next) = self.core.broken_off(&self.id, false) {
                        self.take(next, false);
                    },
                    Some(Order::Add(name)) => self.give(name),
                    Some(Order::Stop) => if self.busy && !self.stopping {
                        self.stopping = true;
                        self.tell(In::Stop);
                    },
                    Some(Order::Answer { id, allow, note, answers }) => self.answered(&id, allow, note, answers, false),
                    Some(Order::Changed) => self.changed(),
                    Some(Order::Outgrown) => self.outgrown = true,
                    Some(Order::Rest) => if !self.busy && !self.background {
                        self.close();
                    },
                    Some(Order::Elsewhere) => if !self.busy {
                        self.close();
                    },
                    Some(Order::Leave) | None => {
                        self.core.end_block(&self.id);
                        self.close();
                        return;
                    }
                },
                out = heard(&mut self.agent) => match out {
                    Some(out) => self.heard(out),
                    // Whatever has stood between us and the program has fallen over, and nobody else says that this answer is over.
                    None => self.heard(Out::Gone(None)),
                },
                // It says nothing of it, so it has lost it, and the line of the chat has waited for that long enough. Nobody would find out by its
                // rest either while it has something going in the background. But whoever is held cannot say anything.
                () = tokio::time::sleep_until(idle_since + self.core.patience() / LOST), if !self.busy && !self.given.is_empty() && !cut::is_cut() => {
                    self.take_back();
                }
                // An idle program holds hundreds of megabytes. The conversation is taken up again when needed.
                () = tokio::time::sleep_until(rest), if self.agent.is_some() && !self.busy && !self.background && !cut::is_cut() => self.close(),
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
        self.leaves_nothing_running();
        self.take_back();
    }

    /// With the program everything has ended that it had going in the background.
    fn leaves_nothing_running(&mut self) {
        if std::mem::take(&mut self.background) {
            self.core.goes_on_beside(&self.folder, (&self.id, self.round), false);
        }
    }

    /// What lies in the folder now and what was answered about it is what the running program was started with. When that cannot be told
    /// it is not: the next start says why.
    fn is_trusted_as_before(&self) -> bool {
        drive::may_sleep(|| self.core.trust_for(&self.id)).is_ok_and(|trust| trust == self.trust)
    }

    /// Into the answer that is being written. When that has come to its end a moment ago the message is said as usual. It also waits for
    /// the end when the folder brings something else by now, and the program would start that together with these words.
    fn give(&mut self, name: String) {
        let is_at_it = self.busy && !self.stopping && self.agent.is_some();
        if is_at_it && self.trust.is_read_again && !self.is_trusted_as_before() {
            return self.core.not_taken(&self.id, &name, true);
        }
        let words = self.core.words_into(&name).filter(|_| is_at_it);
        let Some((text, files)) = words else { return self.core.not_taken(&self.id, &name, false) };
        self.given.push(name.clone());
        self.tell(In::Add(name, Message { text, pictures: self.core.pictures_of(&files) }));
    }

    /// The program is gone, and nobody will read what it was given.
    fn take_back(&mut self) {
        for name in std::mem::take(&mut self.given) {
            self.core.not_taken(&self.id, &name, false);
        }
    }

    /// The person has changed the settings. Where the program can, the mode counts at once, also for the answer that is
    /// being written. Otherwise the program is started anew for the next message. Another model or effort it hears with that message.
    fn changed(&mut self) {
        let Some((provider, wanted)) = self.core.settings(&self.id) else { return };
        self.chosen = wanted.mode;
        // Before a mode that asks about nothing.
        let fence = self.core.fence_for(&self.id, wanted.mode);
        if fence.is_there && !self.fence.is_there {
            self.tell(In::Fence);
        }
        self.answer_what_the_mode_allows();
        if self.agent.is_none() || self.settings.mode == wanted.mode {
            return;
        }
        if provider.takes_mode(wanted.mode) {
            self.before = std::mem::replace(&mut self.settings.mode, wanted.mode);
            self.tell(In::Mode(self.settings.mode));
            self.core.works_with(&self.id, Some(&self.settings));
        } else if !self.busy {
            self.close();
        }
    }

    /// Somebody who gives an agent more rights does not want to press "allow" for what it has asked before.
    fn answer_what_the_mode_allows(&mut self) {
        let allowed = |ask: &OpenAsk| self.may(&ask.need);
        let names: Vec<String> = self.asks.iter().filter(|ask| allowed(ask)).map(|ask| ask.name.clone()).collect();
        for name in names {
            self.answered(&name, true, None, Answers::new(), true);
        }
    }

    /// Whether nobody has to be asked: by the mode, or because the person has allowed this very thing for good. Never about
    /// something beyond the boundaries.
    fn may(&self, need: &Need) -> bool {
        if !self.beyond(need).is_empty() {
            return false;
        }
        let for_good = || need.lasting().is_some_and(|name| self.core.is_allowed_for_good(name));
        let granted = self.core.bounds_now(&self.id).granted();
        risk::allows(self.chosen, need, &self.folder, &self.core.context_of(&self.id), &granted)
            || (self.chosen != Mode::Plan && for_good())
    }

    fn acts(&self, need: &Need) -> Acts {
        risk::acts(need, &self.folder, &self.core.context_of(&self.id))
    }

    /// What of it goes further than the person wants, the furthest at the end.
    fn beyond(&self, need: &Need) -> Vec<Act> {
        self.core.bounds_now(&self.id).beyond(&self.acts(need))
    }

    /// Takes the next message of the queue. `false` when there is none, or when nobody may go to the net: then all of them wait where they are.
    fn next(&mut self) -> bool {
        !cut::is_cut() && self.core.next_message(&self.id).is_some_and(|next| self.take(next, true))
    }

    /// `is_new`: not one that it has begun with before.
    fn take(&mut self, next: Next, is_new: bool) -> bool {
        let Next { seq, text, files, settings, told, session, back, goes_on } = next;
        self.chosen = settings.mode;
        // Read together with the message, so settings that were changed before it was sent always count for it.
        let is_outgrown = std::mem::take(&mut self.outgrown) || self.core.is_taken_over(&self.id);
        let is_fenced_otherwise = self.fence != self.core.fence_for(&self.id, settings.mode);
        let is_elsewhere = self.session != session;
        let can_go_on = self.settings.mode == settings.mode && self.settings.mind.can_become(&settings.mind);
        let is_another = !can_go_on || is_outgrown || is_fenced_otherwise || is_elsewhere;
        if self.agent.is_some() && (is_another || !self.is_trusted_as_before()) {
            self.close();
        }
        let state = if self.agent.is_some() { MemberState::Working } else { MemberState::Starting };
        self.core.note_if_behind(&self.id);
        // What cannot be marked as taken would be taken again and again.
        if !self.core.begin_or_go_on(&self.id, seq, told.as_ref(), state, goes_on) {
            return false;
        }
        self.busy = true;
        self.said = Some(seq);
        self.round = seq;
        self.looks = if is_new { self.core.look_before(&self.id, seq) } else { None };
        if !is_new {
            // Nobody knows how the files were before it, but what has been done to them until now is not its work.
            self.core.look_after(&self.id, seq);
        }
        (self.session, self.back) = (session, back);
        self.thinks_like(settings.mind);
        self.say(text, &files);
        true
    }

    /// Nothing is started anew for that: whatever it has going in the background goes on, and it need not read its conversation once more.
    fn thinks_like(&mut self, mind: Mind) {
        if self.agent.is_none() || self.settings.mind == mind {
            return;
        }
        let another = |had: &Option<String>, wanted: &Option<String>| wanted.clone().filter(|_| had != wanted);
        let Mind { model, effort } = &self.settings.mind;
        self.tell(In::Think(Mind { model: another(model, &mind.model), effort: another(effort, &mind.effort) }));
        self.settings.mind = mind;
        self.core.works_with(&self.id, Some(&self.settings));
    }

    fn say(&mut self, text: String, files: &[Attachment]) {
        if self.agent.is_none() {
            match self.core.launch(&self.id) {
                Ok(launch) => {
                    self.folder.clone_from(&launch.folder);
                    self.settings = Settings { mind: launch.mind.clone(), mode: launch.mode };
                    self.fence = launch.fence;
                    self.trust = launch.trust.clone();
                    self.core.works_with(&self.id, Some(&self.settings));
                    self.agent = Some(agent::start(launch));
                }
                Err(problem) => return self.finish(TurnStatus::Failed, Some(format!("{problem:#}"))),
            }
        }
        self.tell(In::Say(Message { text, pictures: self.core.pictures_of(files) }));
    }

    fn answered(&mut self, name: &str, allow: bool, note: Option<String>, answers: Answers, auto: bool) {
        let Some(place) = self.asks.iter().position(|ask| ask.name == name) else { return };
        let ask = self.asks.remove(place);
        if let Some(tool) = &ask.tool {
            self.core.has_answered_about_deed(&self.folder, (&self.id, self.round), tool, allow);
        }
        let shown = (!answers.is_empty()).then(|| answers.clone());
        self.core
            .emit(&self.id, Body::AskDone { id: ask.name, allowed: allow, answers: shown, withdrawn: false, auto });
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
            core.begin(&id, 0, None, MemberState::Working);
        }
        match out {
            Out::Session(session) => {
                core.begins(&id, &session, &self.settings.mind);
                self.session = Some(session);
                if self.busy && self.asks.is_empty() {
                    core.set_state(&id, MemberState::Working);
                }
            }
            Out::KeptIn(file) => core.kept_in(&id, file),
            Out::Copied => {
                let text = word!(
                    "Codex ещё держит прежний разговор для терминала, здесь продолжается его копия",
                    "Codex still holds the conversation for the terminal, so a copy of it goes on here"
                );
                core.emit(&id, Body::Note { text: text.into() });
            }
            Out::SessionLost => {
                self.agent = None;
                self.take_back();
                core.lost_session(&id);
                self.session = None;
                if self.stopping {
                    return self.finish(TurnStatus::Stopped, None);
                }
                match self.said.and_then(|seq| core.whole_story(&id, seq, self.back.take())) {
                    Some((text, files)) => {
                        core.emit(
                            &id,
                            Body::Note {
                                text: word!(
                                    "Прежний разговор не нашёлся, продолжаю по записи этого чата",
                                    "The earlier conversation was not found, going on from what this chat has"
                                )
                                .into(),
                            },
                        );
                        self.say(text, &files);
                    }
                    None => self.finish(
                        TurnStatus::Failed,
                        Some(word!("Прежний разговор не нашёлся", "The earlier conversation was not found").into()),
                    ),
                }
            }
            Out::Text(text) => core.write(&id, &text),
            Out::TextEnd => core.end_block(&id),
            Out::ToolStart { id: tool, name, title, about, whole } => {
                if !tools::only_looks(&name) {
                    if let Some(looks) = self.looks.take() {
                        looks.store(true, Ordering::Relaxed);
                    }
                    core.begins_deed(&self.folder, (&id, self.round), &tool, &name, &title);
                }
                let shown = LiveTool { id: tool.clone(), name, title, about, whole };
                core.show_tool(&id, Some(shown.clone()));
                self.tools.insert(tool, shown);
            }
            Out::ToolEnd { id: tool, detail, failed } => {
                core.ends_deed(&self.folder, (&id, self.round), &tool, failed);
                if let Some(LiveTool { name, title, about, whole, .. }) = self.tools.remove(&tool) {
                    core.emit(&id, Body::Tool { id: tool, name, title, about, whole, detail, failed });
                }
                core.show_tool(&id, self.tools.values().next().cloned());
            }
            Out::Ask { id: ask, tool, title, detail, questions, need } => {
                let (need, _in_hand) = core.take_in_hand(&id, need);
                core.end_block(&id);
                let is_it = |shown: &&LiveTool| shown.name == tool && shown.title == title;
                let waits = self.tools.values().find(is_it).map(|shown| shown.id.clone());
                let (title, detail) = (tools::seen(&title), tools::seen(&detail));
                // The part before the colon leads an answer back to this member.
                let name = format!("{id}:{}", Uuid::new_v4());
                let beyond = self.beyond(&need);
                if let Some(act) = beyond.last().filter(|_| !self.stopping && self.chosen == Mode::Full) {
                    let why = core.bounds_now(&id).refusal(*act);
                    let detail = Some(detail).filter(|detail| !detail.is_empty() && *detail != title);
                    core.emit(&id, Body::Refused { id: name, tool, title, detail, beyond });
                    return self.tell(In::Refuse { id: ask, why });
                }
                if !self.stopping && self.may(&need) {
                    // The action itself is told about. That nobody had to be asked is no news.
                    core.has_done(&id, &self.acts(&need));
                    return self.tell(In::Answer { id: ask, allow: true, note: None, answers: Answers::new() });
                }
                // A yes for good does not reach beyond the boundaries.
                let always = need.lasting().filter(|_| beyond.is_empty()).map(str::to_owned);
                // Whoever has drawn a line wants to see what goes over it.
                let light = beyond.is_empty() && risk::is_light(&need, &self.folder, &core.context_of(&id));
                if let Some(tool) = &waits {
                    core.asks_about_deed(&id, tool);
                }
                self.asks.push(OpenAsk { name: name.clone(), of_the_program: ask, need, tool: waits });
                // In this order: whoever sees the ask must find the member waiting.
                core.set_state(&id, MemberState::Waiting);
                core.emit(&id, Body::Ask { id: name, tool, title, detail, questions, always, beyond, light });
            }
            // The boundaries speak here, and for a key also the mode: nobody else asks about that one. What the mode has to say about
            // everything else comes when the program really asks.
            Out::Before { id: ask, tool, title, detail, need } => {
                let (need, _in_hand) = core.take_in_hand(&id, need);
                let (acts, bounds) = (self.acts(&need), core.bounds_now(&id));
                if !bounds.beyond(&acts).is_empty() || risk::opens_a_secret(&need) && !self.may(&need) {
                    return self.heard(Out::Ask { id: ask, tool, title, detail, questions: None, need });
                }
                if bounds.allows_once(&acts) {
                    core.has_done(&id, &acts);
                    return self.tell(In::Answer { id: ask, allow: true, note: None, answers: Answers::new() });
                }
                self.tell(In::Pass(ask));
            }
            Out::Unguarded => {
                // Where there are no boundaries nothing goes past them.
                if self.fence.is_there && !std::mem::replace(&mut self.unguarded, true) {
                    let text = word!(
                        "Codex не принял проверку команд. То, что ты разрешил ему навсегда в нём самом, он сделает и за границами, без вопроса",
                        "Codex did not take the check of its commands. What you have allowed for good in Codex itself it does beyond the boundaries too, without asking"
                    );
                    core.emit(&id, Body::Note { text: text.into() });
                }
            }
            Out::AskGone(ask) => {
                if let Some(place) = self.asks.iter().position(|open| open.of_the_program == ask) {
                    let ask = self.asks.remove(place);
                    // Somebody else has answered, and nobody says how.
                    if let Some(tool) = &ask.tool {
                        core.has_answered_about_deed(&self.folder, (&id, self.round), tool, true);
                    }
                    self.withdraw(ask);
                    if self.asks.is_empty() && self.busy {
                        core.set_state(&id, MemberState::Working);
                    }
                }
            }
            Out::Limits(windows) => core.set_limits(&id, windows),
            Out::Works(mind) => core.works(&id, &self.settings.mind, mind),
            Out::Note(text) => core.emit(&id, Body::Note { text }),
            // Late: the next message is being answered already.
            Out::Suggest(_) if self.busy => {}
            Out::Suggest(words) => core.suggest(&id, words),
            Out::Background(going) => {
                self.background = going;
                core.holds(&id, going);
                core.goes_on_beside(&self.folder, (&id, self.round), going);
            }
            Out::Taken(name) => {
                self.given.retain(|other| *other != name);
                // What it has written until now stands before the message, and what follows after it.
                core.end_block(&id);
                let seq = core.has_read(&id, &name, self.said.filter(|_| self.busy), self.place.take());
                if let Some(seq) = seq {
                    self.round = seq;
                    self.looks = core.look_before(&id, seq);
                }
                if !self.busy {
                    self.busy = true;
                    self.said = seq;
                    core.begin(&id, 0, None, MemberState::Working);
                }
            }
            Out::NotTaken { name, refused } => {
                self.given.retain(|other| *other != name);
                core.not_taken(&id, &name, refused);
            }
            // A plan that was approved is over, and the program goes on in another mode by itself.
            Out::Mode(mode) => {
                if self.settings.mode == Mode::Plan && mode != Mode::Plan {
                    self.settings.mode = mode;
                    core.leave_plan(&id, &self.settings);
                    self.changed();
                }
            }
            Out::ModeRefused(said) => {
                self.settings.mode = self.before;
                core.works_with(&id, Some(&self.settings));
                core.emit(&id, Body::Note { text: said });
            }
            Out::Place(place) => self.place = Some(place),
            Out::Turn(status, problem) => self.finish(status, problem),
            Out::Gone(problem) => {
                self.agent = None;
                self.leaves_nothing_running();
                self.take_back();
                if self.busy {
                    let words = problem.unwrap_or_default();
                    let status = if self.stopping { TurnStatus::Stopped } else { TurnStatus::Failed };
                    let said = if words.is_empty() {
                        word!("Программа закрылась посреди ответа", "The program closed in the middle of the answer")
                            .into()
                    } else {
                        words
                    };
                    self.finish(status, (!self.stopping).then_some(said));
                }
            }
        }
    }

    fn withdraw(&self, ask: OpenAsk) {
        self.core.emit(
            &self.id,
            Body::AskDone { id: ask.name, allowed: false, answers: None, withdrawn: true, auto: false },
        );
    }

    fn finish(&mut self, status: TurnStatus, problem: Option<String>) {
        if !self.busy {
            return;
        }
        self.core.end_block(&self.id);
        for (id, LiveTool { name, title, about, whole, .. }) in std::mem::take(&mut self.tools) {
            self.core.ends_deed(&self.folder, (&self.id, self.round), &id, false);
            self.core.emit(&self.id, Body::Tool { id, name, title, about, whole, detail: None, failed: true });
        }
        for ask in std::mem::take(&mut self.asks) {
            self.withdraw(ask);
        }
        // A stop that came a moment too late has stopped nothing.
        self.stopping = false;
        self.busy = false;
        self.looks = None;
        self.core.look_after(&self.id, self.round);
        self.core.finish(&self.id, status, problem, self.said.take(), self.place.take());
    }
}

async fn heard(agent: &mut Option<Agent>) -> Option<Out> {
    match agent {
        Some(agent) => agent.output.recv().await,
        None => std::future::pending().await,
    }
}

/// A program begins at once with what it was given at the end of its answer. In this part of the patience it would have done so on any Mac.
const LOST: u32 = 5;

/// How long a program is kept after its last answer. `claude` holds 130 MB before anybody has asked it anything and several
/// hundred after a long conversation, and it is there again in a second or two: longer than one reads an answer is a waste.
pub const PATIENCE: Duration = Duration::from_secs(5 * 60);
