//! One conversation with one program. A protocol only translates: it reads the program's messages and says what they
//! mean, and it knows what to write for what the core wants. The loop here does the waiting, the writing and the
//! ending, so that a protocol can be tested on recorded messages alone.

use std::collections::HashSet;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use serde_json::Value;
use tokio::process::Command;
use tokio::sync::mpsc;
use tokio::time::Instant;

use crate::bounds::Fence;
use crate::core::AtWork;
use crate::cut;
use crate::gate::{self, Gate};
use crate::log::{self, Speaker};
use crate::mind::Mind;
use crate::model::{Answers, LimitWindow, Mode, Question, TurnStatus};
use crate::processes::{Agents, MARK};
use crate::program::{ENDING, Program};
use crate::provider::Provider;
use crate::risk::Need;
use crate::trail;
use crate::trust::Trust;

/// Waits until every program has ended by itself, but not for ever.
pub async fn all_closed(running: &AtomicUsize) {
    let limit = Instant::now() + CLOSING + ENDING + Duration::from_secs(1);
    while running.load(Ordering::Relaxed) > 0 && Instant::now() < limit {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// How long a program has to stop by itself before it is ended.
const STOPPING: Duration = Duration::from_secs(8);
/// How long a program has to save what it is saving when its conversation is closed.
const CLOSING: Duration = Duration::from_secs(10);

pub struct Launch {
    pub provider: Provider,
    /// The program, already with the environment of its account.
    pub run: Command,
    pub folder: PathBuf,
    /// Folders beside it that belong to the project.
    pub more: Vec<PathBuf>,
    /// Which model, and how hard it is to think. What is missing the program does as it is set up.
    pub mind: Mind,
    pub mode: Mode,
    /// It has to ask about everything that may be beyond the boundaries, whatever it is configured for.
    pub fence: Fence,
    /// Where it asks before it does something, when it would not do so by itself.
    pub gate: Option<gate::Way>,
    /// The conversation to go on with.
    pub session: Option<String>,
    /// Only with a copy of it: somebody else is still talking there.
    pub copies: bool,
    /// The copy goes only as far as this place, as `Out::Place` has named it.
    pub place: Option<String>,
    /// This version of the program can say what the person could say next.
    pub suggests: bool,
    /// For a single question: without tools, without the settings of the person, and nothing of it is kept.
    pub is_bare: bool,
    /// Counts the programs of a core that still have something to finish.
    pub running: Arc<AtomicUsize>,
    /// Here it is known by its number.
    pub agents: Agents,
    /// What of the folder it may start by itself.
    pub trust: Trust,
}

impl Launch {
    /// Whose program it is, as it is written on it.
    fn member(&self) -> Option<String> {
        let mark = self.run.as_std().get_envs().find(|(name, _)| *name == MARK);
        mark.and_then(|(_, member)| Some(member?.to_string_lossy().into_owned()))
    }
}

/// The words of a message, with everything that the program has to be told besides, and the pictures beside them.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Message {
    pub text: String,
    pub pictures: Vec<Picture>,
}

impl From<String> for Message {
    fn from(text: String) -> Self {
        Self { text, pictures: Vec::new() }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Picture {
    pub path: PathBuf,
    /// `image/png`, `image/jpeg`, `image/gif` or `image/webp`.
    pub media: &'static str,
    /// The same as base64: two of the programs want it so.
    pub data: String,
}

#[derive(Debug)]
pub enum In {
    Say(Message),
    Stop,
    Answer {
        id: String,
        allow: bool,
        note: Option<String>,
        answers: Answers,
    },
    /// A no that is not the person's, with what the agent has to know about it.
    Refuse {
        id: String,
        why: String,
    },
    /// Nothing speaks against what it has told `Before`. What it asks about anyway it still asks.
    Pass(String),
    /// From now on, also in the middle of an answer.
    Mode(Mode),
    /// From the next message on, said right before it. Only what is another one.
    Think(Mind),
    /// From now on there are boundaries. A program that can be told so in the middle asks about everything from this moment on, and with
    /// the next message each of them is started anew for it.
    Fence,
    /// Into the answer that is being written, without stopping anything. The program says under this name whether it has
    /// read it: `Out::Taken`, `Out::NotTaken`.
    Add(String, Message),
    Close,
}

#[derive(Clone, PartialEq, Debug)]
pub enum Out {
    /// The name of the conversation, to go on with it later.
    Session(String),
    /// The file in which the program keeps the conversation.
    KeptIn(PathBuf),
    /// Somebody else is writing in the conversation, so a copy goes on.
    Copied,
    /// The conversation it was asked to go on with is gone, or the place in it.
    SessionLost,
    /// Where the conversation stands at the end of this answer, or right before it has read what comes with the next
    /// `Taken`. A copy of it can end there one day.
    Place(String),
    Text(String),
    TextEnd,
    ToolStart {
        id: String,
        name: String,
        title: String,
        about: Option<String>,
        whole: Option<String>,
    },
    ToolEnd {
        id: String,
        detail: Option<String>,
        failed: bool,
    },
    Ask {
        id: String,
        tool: String,
        title: String,
        detail: String,
        questions: Option<Vec<Question>>,
        need: Need,
    },
    /// It wants to do this, and tells of it first (`gate.rs`), also where it would not ask.
    Before {
        id: String,
        tool: String,
        title: String,
        detail: String,
        need: Need,
    },
    /// It does not need the answer any more.
    AskGone(String),
    /// It was to tell of what it does first, and will not.
    Unguarded,
    Limits(Vec<LimitWindow>),
    /// What the person could say next.
    Suggest(String),
    Note(String),
    /// The program works in this mode now. It may have changed it by itself, after a plan that was approved.
    Mode(Mode),
    /// It has not taken the mode it was told in the middle.
    ModeRefused(String),
    /// What it works with, by its own names. An effort that is missing is whatever it takes by itself, or there is none.
    Works(Mind),
    /// Whether something it has started goes on after its answer.
    Background(bool),
    /// It has read what was said into its answer. After the end of the answer it has begun another one with it.
    Taken(String),
    /// It has not and will not. `refused`: it takes nothing in the middle of this answer.
    NotTaken {
        name: String,
        refused: bool,
    },
    Turn(TurnStatus, Option<String>),
    /// The program has ended. With a problem when nobody asked it to.
    Gone(Option<String>),
}

#[derive(Default)]
pub struct Io {
    pub write: Vec<Value>,
    pub out: Vec<Out>,
    /// Answers for the gate, by the name of the question: a no with its words, or none.
    pub gate: Vec<(String, Option<String>)>,
}

pub trait Protocol: Send {
    fn arguments(&self, launch: &Launch) -> Vec<String>;
    fn hello(&mut self, launch: &Launch, io: &mut Io);
    fn read(&mut self, message: &Value, io: &mut Io);
    fn say(&mut self, message: Message, io: &mut Io);
    fn stop(&mut self, io: &mut Io);
    fn add(&mut self, name: String, message: Message, io: &mut Io);
    /// Only for programs that can change it while they run (`Provider::takes_mode`).
    fn mode(&mut self, _mode: Mode, _io: &mut Io) {}
    /// Another model or effort for the message that comes next. Nothing runs at this moment.
    fn think(&mut self, mind: Mind, io: &mut Io);
    /// The same.
    fn fence(&mut self, _io: &mut Io) {}
    /// It asks at its gate.
    fn before(&mut self, name: String, _asked: &Value, io: &mut Io) {
        io.gate.push((name, None));
    }
    fn pass(&mut self, name: &str, io: &mut Io) {
        io.gate.push((name.to_owned(), None));
    }
    fn answer(&mut self, id: &str, allow: bool, note: Option<&str>, answers: &Answers, io: &mut Io);
    /// Most programs take no words with a no. They were told before what it means (`bounds.rs`).
    fn refuse(&mut self, id: &str, _why: &str, io: &mut Io) {
        self.answer(id, false, None, &Answers::new(), io);
    }
}

pub fn protocol(launch: &Launch) -> Box<dyn Protocol> {
    match launch.provider {
        Provider::Claude => {
            Box::new(crate::claude::Claude::new(&launch.folder).knowing(launch.trust.skills_below.clone()))
        }
        Provider::Codex => Box::new(crate::codex::Codex::new(launch)),
        Provider::Antigravity => Box::new(crate::antigravity::Antigravity::new(launch)),
    }
}

pub struct Agent {
    pub input: mpsc::UnboundedSender<In>,
    pub output: mpsc::UnboundedReceiver<Out>,
}

pub fn start(launch: Launch) -> Agent {
    let (input, orders) = mpsc::unbounded_channel();
    let (said, output) = mpsc::unbounded_channel();
    // Over also when something in there falls over: otherwise the end of the app would wait for it to the last second.
    let at_work = AtWork::begins(&launch.running);
    tokio::spawn(async move {
        run(launch, orders, said).await;
        drop(at_work);
    });
    Agent { input, output }
}

/// What a program says and what it asks at its gate come by two ways, and on a busy Mac the question was here first: half of a sentence
/// stood before the card and the rest behind it. So a question waits until its call was told, which comes after the words. Codex may ask
/// before it tells: then until all is read that was said before the question, and nothing more has come for a moment.
#[derive(Default)]
struct Knocks {
    waiting: Vec<(String, Value)>,
    /// When the first of them came.
    since: Option<Instant>,
    /// So many times it has not been read yet to where the program was when somebody knocked.
    behind: usize,
    /// Since when it has said nothing.
    quiet: Option<Instant>,
    /// The calls that it is at, by their names.
    told: HashSet<String>,
}

const A_MOMENT: Duration = Duration::from_millis(25);
/// Somebody may talk all the time, like its helpers. They are not waited for. On a Mac that is busy with ten other things a third of a second was
/// not enough for the words that had been said long since.
const AT_MOST: Duration = Duration::from_secs(1);

impl Knocks {
    fn comes(&mut self, name: String, asked: Value) {
        self.waiting.push((name, asked));
        self.since.get_or_insert_with(Instant::now);
        (self.behind, self.quiet) = (self.behind + 1, None);
    }

    /// Something was read, or all that was said before a question (`Program::mark`).
    fn hears(&mut self, is_mark: bool) {
        self.behind = self.behind.saturating_sub(usize::from(is_mark));
        self.quiet = (self.behind == 0).then(Instant::now);
    }

    /// One that has nothing to wait for any more.
    fn told(&mut self) -> Option<(String, Value)> {
        let is_told = |asked: &Value| asked["tool_use_id"].as_str().is_some_and(|call| self.told.contains(call));
        let place = self.waiting.iter().position(|(_, asked)| is_told(asked))?;
        let one = self.waiting.remove(place);
        self.since = self.since.filter(|_| !self.waiting.is_empty());
        Some(one)
    }

    /// Until then the others wait.
    fn until(&self) -> Option<Instant> {
        let latest = self.since? + AT_MOST;
        Some(self.quiet.map_or(latest, |quiet| latest.min(quiet + A_MOMENT)))
    }

    fn is_late(&self) -> bool {
        self.since.is_some_and(|since| since.elapsed() >= AT_MOST)
    }

    fn all(&mut self) -> Vec<(String, Value)> {
        self.since = None;
        std::mem::take(&mut self.waiting)
    }
}

/// For `trail.rs`: which kind of thing it is, and nothing of what stands in it. What comes many times a second says nothing.
fn kind_of(out: &Out) -> Option<&'static str> {
    Some(match out {
        Out::ToolStart { .. } => "begins to do something",
        Out::ToolEnd { failed: true, .. } => "has done it, and it failed",
        Out::ToolEnd { .. } => "has done it",
        Out::Ask { questions: Some(_), .. } => "has a question",
        Out::Ask { .. } => "asks whether it may",
        Out::Before { .. } => "is about to run a command",
        Out::Turn(TurnStatus::Done, _) => "has finished the answer",
        Out::Turn(TurnStatus::Failed, _) => "has failed",
        Out::Turn(..) => "has stopped",
        Out::Gone(_) => "is gone",
        _ => return None,
    })
}

async fn run(mut launch: Launch, mut orders: mpsc::UnboundedReceiver<In>, said: mpsc::UnboundedSender<Out>) {
    let member = launch.member();
    let place = log::about(launch.provider.program(), member.as_deref());
    let mut run = std::mem::replace(&mut launch.run, Command::new(""));
    let mut gate = None;
    if let Some(way) = &mut launch.gate {
        match way.open(&mut run).await {
            Ok(open) => gate = Some(open),
            Err(error) => {
                log::heard(Speaker::Us, &place, &format!("has no gate: {error:#}"), "");
                // Claude Code asks about everything all the same.
                if launch.provider == Provider::Codex {
                    let _ = said.send(Out::Unguarded);
                }
            }
        }
    }
    let mut protocol = protocol(&launch);
    let arguments = protocol.arguments(&launch);
    run.args(arguments).current_dir(&launch.folder);
    let mut program = match Program::start(run) {
        Ok(program) => program,
        Err(error) => {
            log::heard(Speaker::Us, &place, &format!("did not start: {error:#}"), "");
            let _ = said.send(Out::Gone(Some(format!("{error:#}"))));
            return;
        }
    };
    trail::step(&place, &format!("its program begins, {}", program.pid()));
    let _inside = launch.agents.enter(program.pid(), member);
    let _until = trail::Until(place.clone(), "its program has ended");
    let mut io = Io::default();
    let mut give_up: Option<Pin<Box<dyn Future<Output = ()> + Send>>> = None;
    // From a message until the end of the answer. It may also begin one by itself.
    let mut is_answering = false;
    let mut knocks = Knocks::default();
    protocol.hello(&launch, &mut io);
    loop {
        for message in io.write.drain(..) {
            program.send(&message);
        }
        for (name, no) in io.gate.drain(..) {
            if let Some(gate) = &mut gate {
                gate.answer(&name, no);
            }
        }
        for out in io.out.drain(..) {
            if let Some(kind) = kind_of(&out) {
                trail::step(&place, kind);
            }
            match &out {
                Out::Turn(..) => {
                    (give_up, is_answering) = (None, false);
                    gate.iter_mut().for_each(Gate::turn_away);
                    knocks.all();
                    knocks.told.clear();
                }
                Out::ToolStart { id, .. } => {
                    is_answering = true;
                    knocks.told.insert(id.clone());
                }
                Out::ToolEnd { id, .. } => _ = knocks.told.remove(id),
                Out::Text(_) | Out::Ask { .. } | Out::Taken(_) => is_answering = true,
                Out::Unguarded => gate::forget(),
                _ => {}
            }
            if said.send(out).is_err() {
                program.close(CLOSING).await;
                return;
            }
        }
        if let Some((name, asked)) = knocks.told() {
            protocol.before(name, &asked, &mut io);
            continue;
        }
        tokio::select! {
            line = program.line() => match line {
                Some(line) => {
                    knocks.hears(line.is_empty());
                    // Programs also print plain words now and then.
                    if let Ok(message) = serde_json::from_str::<Value>(&line) {
                        protocol.read(&message, &mut io);
                    }
                }
                None => {
                    let words = program.last_words().await;
                    let how = format!("has ended by itself, {}", program.status().await);
                    // Before it is written down: whatever comes of that, nobody waits for a program that is gone.
                    let _ = said.send(Out::Gone(Some(words.clone())));
                    log::heard(Speaker::Program, &place, &how, &words);
                    return;
                }
            },
            (name, asked) = knock(&mut gate) => {
                knocks.comes(name, asked);
                program.mark();
            }
            () = tokio::time::sleep_until(knocks.until().unwrap_or_else(Instant::now)), if knocks.until().is_some() => {
                // What has come in the same moment goes first.
                if program.is_quiet() || knocks.is_late() {
                    knocks.all().iter().for_each(|(name, asked)| protocol.before(name.clone(), asked, &mut io));
                }
            }
            order = orders.recv() => match order {
                Some(In::Say(message)) => {
                    (give_up, is_answering) = (None, true);
                    protocol.say(message, &mut io);
                }
                // The answer has ended while the word was on its way. The next one is not meant, and a program that only waits would
                // be ended after a while for not hearing, with everything it has started.
                Some(In::Stop) if !is_answering => {}
                Some(In::Stop) => {
                    protocol.stop(&mut io);
                    give_up.get_or_insert_with(|| Box::pin(cut::passes(STOPPING)));
                }
                Some(In::Answer { id, allow, note, answers }) => {
                    protocol.answer(&id, allow, note.as_deref(), &answers, &mut io);
                }
                Some(In::Refuse { id, why }) => protocol.refuse(&id, &why, &mut io),
                Some(In::Pass(name)) => protocol.pass(&name, &mut io),
                Some(In::Mode(mode)) => protocol.mode(mode, &mut io),
                Some(In::Think(mind)) => protocol.think(mind, &mut io),
                Some(In::Fence) => protocol.fence(&mut io),
                Some(In::Add(name, message)) => protocol.add(name, message, &mut io),
                Some(In::Close) | None => {
                    // Whoever waits there for an answer would keep the program from ending.
                    drop(gate);
                    program.close(CLOSING).await;
                    let _ = said.send(Out::Gone(None));
                    return;
                }
            },
            () = over(&mut give_up) => {
                // It does not hear the request. Dropping the program ends it with all it has started.
                drop(program);
                let _ = said.send(Out::Gone(None));
                return;
            }
        }
    }
}

async fn over(time: &mut Option<Pin<Box<dyn Future<Output = ()> + Send>>>) {
    match time {
        Some(time) => time.await,
        None => std::future::pending().await,
    }
}

async fn knock(gate: &mut Option<Gate>) -> (String, Value) {
    match gate {
        Some(gate) => gate.next().await,
        None => std::future::pending().await,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_question_waits_for_the_words_before_it_unless_its_call_was_told() {
        let mut knocks = Knocks::default();
        assert!(knocks.until().is_none(), "nobody waits");
        knocks.told.insert("call-1".into());
        for call in ["call-1", "call-2"] {
            knocks.comes(format!("about {call}"), json!({ "tool_use_id": call }));
        }
        assert_eq!(knocks.told().unwrap().0, "about call-1");
        assert!(knocks.told().is_none());
        let latest = knocks.until().unwrap();
        knocks.hears(false);
        knocks.hears(true);
        assert_eq!(knocks.until(), Some(latest), "it is not read yet to where the second of them has come");
        knocks.hears(true);
        assert!(knocks.until().unwrap() < latest, "from now on a moment of silence is enough");
        assert!(!knocks.is_late() && knocks.all().len() == 1);
        assert!(knocks.until().is_none());
    }
}
