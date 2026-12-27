//! What the page is told. `web/src/api/types.ts` is the same in TypeScript.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::before::Wish;
use crate::by_itself::ByItself;
use crate::mind::{Level, Mind, Works};
use crate::provider::Provider;
use crate::risk::Act;

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// How hard it can think, from the least on (`mind.rs`). Empty when there is nothing to choose.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub levels: Vec<Level>,
    /// The one of them that it takes by itself, as its program is set up on this Mac.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usual: Option<String>,
    /// What the program calls it in its answers, when that is another name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub full: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitWindow {
    pub key: String,
    pub label: String,
    pub used: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AccountStatus {
    Checking,
    Ready,
    SignedOut,
    NotInstalled,
    Problem,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub provider: Provider,
    pub name: String,
    pub own: bool,
    pub status: AccountStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign_in_ends: Option<String>,
    pub limits: Vec<LimitWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limits_checked_at: Option<String>,
    pub models: Vec<Model>,
    /// The model that the program takes by itself, as it is set up on this Mac.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usual: Option<String>,
    /// What it asks about when nobody has chosen a mode for it here. Missing when it does not say.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by_itself: Option<ByItself>,
    pub rev: u64,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    /// Folders beside it that belong to it: calls, plans, notes (`context.rs`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<String>,
    /// Those of the folders for all projects that its agents are not told about.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub unwanted: Vec<String>,
}

/// What a member may do without asking. `Program` passes nothing, and the program goes by its own settings.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[default]
    Program,
    Ask,
    Edits,
    /// Decides by itself, and asks only about what could do harm (`risk.rs`).
    Auto,
    /// Asks about nothing at all.
    Full,
    Plan,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MemberState {
    #[default]
    Idle,
    Starting,
    Working,
    Waiting,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub id: String,
    pub chat_id: String,
    pub account_id: String,
    pub provider: Provider,
    pub account_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    /// What works in the answer that is being written, as the program has said it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub works: Option<Mind>,
    /// What its conversation goes on with by itself: the model that it has, and its effort as long as nobody has ever said which to take.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keeps: Option<Mind>,
    pub mode: Mode,
    pub state: MemberState,
    pub queued: usize,
    /// The settings were changed in the middle of an answer, and the program takes them only for the next one.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub later: bool,
    /// The part it plays, one of `State::roles`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// What the person could say next, in the words of the program. Until the next message.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggestion: Option<String>,
}

/// A part that a member can play: what it is told before anything else.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Role {
    pub id: String,
    pub name: String,
    pub words: String,
    /// What it begins with, if the person has not chosen another one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<Mode>,
}

/// Somebody looks at what the others have done, without being asked every time.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Check {
    /// The member who checks.
    pub by: String,
    /// How many times at most, for one task.
    pub rounds: u32,
}

/// A message that the core sends by itself, again and again.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Repeat {
    pub id: String,
    pub chat_id: String,
    pub text: String,
    pub to: Vec<String>,
    pub rule: Rule,
    pub on: bool,
    /// When it is said the next time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Rule {
    Every {
        minutes: u32,
    },
    /// At a time of the day where this Mac is, on some days of the week: 1 is Monday.
    At {
        time: String,
        days: Vec<i8>,
    },
}

/// Somebody who has left. What was said stays, and needs a name.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Former {
    pub id: String,
    pub provider: Provider,
    pub account_name: String,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    pub archived: bool,
    /// In the trash since then.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<String>,
    pub members: Vec<Member>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub former: Vec<Former>,
    /// An answer has ended or a question was asked, and the person has not looked yet.
    pub unread: bool,
    /// How the last answer has ended.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<TurnStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub check: Option<Check>,
    /// What was said while somebody was at work and is still to be said, in its order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub line: Vec<Waiting>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<Held>,
    /// Where the person has put it on the board, in words of the page.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    /// Where it stands, in one line of its overview (`brief.rs`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stands: Option<String>,
    /// What the last piece of work has left to the person, by the same overview. Missing as soon as an agent has said more.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yours: Option<Yours>,
    /// The working copy it works in, if that is not the folder of the project.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// The folder of its project when that is not in the list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// The chat that it branches off from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<Box<Branch>>,
    /// Where there is more than one version (`ways.rs`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<Versions>,
    /// Another one when something before the end is not what it was: the page reads the events anew.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub turned: i64,
    /// Grows with every change, so that a page can tell which of two is newer.
    pub rev: u64,
}

fn is_zero<T: Default + PartialEq>(number: &T) -> bool {
    *number == T::default()
}

/// Where a chat has gone its own way.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub chat_id: String,
    /// The message there whose round is the last that both have, 0 for none.
    pub seq: i64,
    /// The last event here that comes from there.
    pub end: i64,
}

/// Several versions of a message of the person, with everything that follows from each, or of the answer of one member to it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Versions {
    /// The message that stands there now.
    pub seq: i64,
    /// Whose answer to it has several versions. Without it, it is the message itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    /// The oldest first. `None` is the one that stands there.
    pub ways: Vec<Option<String>>,
}

/// Events of a chat one after another, the oldest first.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Passage {
    pub events: Vec<ChatEvent>,
    /// There are older ones before them.
    pub more: bool,
    /// There are newer ones after them. Said only of a passage from the middle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub later: Option<bool>,
}

/// A chat as it is in another version: everything from an event on, in place of what the chat has from there.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub from: i64,
    pub events: Vec<ChatEvent>,
    /// As in `Chat`. An empty name leads back to the chat as it is.
    pub versions: Vec<Versions>,
}

/// How many lines of an overview are open.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Yours {
    /// To look at,
    pub check: usize,
    /// and to decide.
    pub decide: usize,
}

/// A message that waits until somebody it is for is free. Until then it can be changed.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Waiting {
    pub id: String,
    pub text: String,
    pub to: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<Attachment>,
    /// By the clock, not by the person.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub repeated: bool,
    pub at: String,
    /// Somebody is changing it right now, and nothing goes past it meanwhile.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub editing: bool,
    /// The work was stopped for it, and it goes as soon as that has ended.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub first: bool,
    /// It was to go into the running work.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub now: Option<IntoWork>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntoWork {
    /// The program has it, and reads it at the next pause of its answer. Then it stands in the chat.
    Given,
    /// The program takes nothing in the middle. It stays in the line, before all others.
    Refused,
}

/// Why the line stands still although nobody is at work.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Held {
    pub by: HeldBy,
    /// Whose last answer has ended so.
    pub members: Vec<String>,
    /// When the limit comes back that has run out.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub until: Option<String>,
    /// The person has said that the line goes on by itself then.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub goes_on: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HeldBy {
    /// By the person.
    Stopped,
    Failed,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Choice {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Question {
    pub id: String,
    pub question: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header: Option<String>,
    pub many: bool,
    pub options: Vec<Choice>,
}

/// The person's answers: a question's id to the chosen labels or own words.
pub type Answers = BTreeMap<String, Vec<String>>;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnStatus {
    Done,
    Stopped,
    Failed,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Relayed {
    /// Look at what has been done.
    Check,
    /// Correct what was found.
    Fix,
}

/// How large a picture is, in pixels.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Extent {
    pub width: u32,
    pub height: u32,
}

impl Extent {
    pub fn is_real(&self) -> bool {
        (1..100_000).contains(&self.width) && (1..100_000).contains(&self.height)
    }
}

/// A file beside the words of a message.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    /// In bytes.
    pub size: u64,
    /// It can be shown, and the agents see it together with the message.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<Extent>,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Body {
    User {
        text: String,
        to: Vec<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        files: Vec<Attachment>,
        /// Said by the clock, not by the person.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        repeated: bool,
        /// One of the quick replies, sent as it stood there. It says nothing about how the person talks.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        offered: bool,
    },
    /// The core has given the word from one member to others by itself.
    Relay {
        what: Relayed,
        text: String,
        to: Vec<String>,
        /// Whose work it is about.
        of: Vec<String>,
        round: u32,
        /// How many there could be when this was said. The person may allow another number later.
        rounds: u32,
    },
    Answer {
        text: String,
    },
    Tool {
        id: String,
        name: String,
        /// The fact: the command, the file, the address. Whatever decides something looks at this.
        title: String,
        /// What it is for, in the words of the agent. Only the person reads it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        about: Option<String>,
        /// All of it, when the title is only its beginning.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        whole: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
        failed: bool,
    },
    Ask {
        id: String,
        tool: String,
        title: String,
        detail: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        questions: Option<Vec<Question>>,
        /// `server/tool`: the person can allow it once and for all.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        always: Option<String>,
        /// What of it is beyond the boundaries (`bounds.rs`), the furthest at the end. This is why somebody is asked.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        beyond: Vec<Act>,
        /// One may say yes to it from far away, without the chat around it: `is_light` in `risk.rs`.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        light: bool,
    },
    AskDone {
        id: String,
        allowed: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        answers: Option<Answers>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        withdrawn: bool,
        /// The mode said yes, not the person.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        auto: bool,
    },
    /// In a mode that asks about nothing it was refused what is beyond the boundaries. It has heard so, and goes on with the rest. The
    /// person can allow it later: then there is an `AskDone` for it.
    Refused {
        id: String,
        tool: String,
        title: String,
        /// The whole of it, as for an ask.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
        beyond: Vec<Act>,
    },
    /// This member has read a message in the middle of its answer. What it says from here on is about that one as well.
    Read {
        /// The message, by its number.
        of: i64,
        /// The one whose answer this was. Missing when it has begun a new answer with it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        during: Option<i64>,
    },
    Turn {
        status: TurnStatus,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        problem: Option<String>,
        /// Which model that was, and how hard it has thought.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        works: Option<Works>,
    },
    Note {
        text: String,
    },
    /// The person has moved the chat to another project. Since then its agents work in another folder.
    Moved {
        from: Spot,
        to: Spot,
    },
    /// The person has put files of the folder back to how they were (`before.rs`).
    Returned {
        /// By their way from the folder.
        files: Vec<String>,
        /// So many more, when there are too many to name them all.
        #[serde(default, skip_serializing_if = "is_zero")]
        more: usize,
        /// These were wanted too and could not go back.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        stayed: Vec<String>,
        /// How everything was right before. With it this can be undone. Missing in a branch and in a chat out of a copy.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        moment: Option<String>,
        /// This is such an undoing, of the one with this moment.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        undoes: Option<String>,
    },
}

/// Where a chat works.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Spot {
    pub project_id: String,
    /// Of the project, as it was called then.
    pub name: String,
    pub folder: String,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatEvent {
    pub seq: i64,
    pub chat_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    pub at: String,
    pub body: Body,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct LiveTool {
    pub id: String,
    pub name: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub about: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub whole: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Live {
    pub chat_id: String,
    pub member_id: String,
    pub block: u32,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<LiveTool>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LoginStep {
    Starting,
    OpenLink,
    ShowCode,
    Done,
    Failed,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Login {
    pub id: String,
    pub account_id: String,
    pub step: LoginStep,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_code: Option<String>,
    pub wants_code: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    pub rev: u64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct State {
    pub accounts: Vec<Account>,
    pub projects: Vec<Project>,
    /// Folders with context that all projects know.
    pub sources: Vec<String>,
    /// How far agents go by themselves, wherever that is set.
    pub bounds: crate::bounds::BoundsOfAll,
    pub chats: Vec<Chat>,
    pub logins: Vec<Login>,
    /// What the person has set on any device. The core keeps it and does not understand it.
    pub settings: serde_json::Map<String, serde_json::Value>,
    /// In which the core speaks at this moment, by the setting or by the Mac.
    pub language: crate::language::Language,
    pub voice: crate::voice::Voice,
    pub roles: Vec<Role>,
    pub repeats: Vec<Repeat>,
    /// What was begun and not sent, what was changed last at the end.
    pub begun: Vec<Begun>,
    /// Conversations that are open in a terminal at this moment.
    pub terminal: Vec<crate::sessions::Session>,
    /// How far it is to bring in what was said in the terminal, or how it has ended the last time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bringing: Option<crate::bring::Bringing>,
    /// What agents have left running after themselves.
    pub left: Vec<Left>,
    /// Only while there is little.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room: Option<Room>,
    /// Only when there is something to say about it.
    #[serde(skip_serializing_if = "Net::is_usual")]
    pub net: Net,
    /// The app itself has fallen, and the person has not looked at it yet.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fall: Option<crate::falls::Fall>,
}

/// Whether everybody who works here may go to the net (cut.rs), and what the person has made that depend on.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize)]
pub struct Net {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cut: Option<Cut>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vpn: Option<Vpn>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lock: Option<Lock>,
}

impl Net {
    fn is_usual(&self) -> bool {
        *self == Self::default()
    }
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Cut {
    pub since: String,
    pub by: By,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum By {
    Person,
    /// The VPN is gone without which nobody may go out.
    Vpn,
}

/// The VPN without which nobody here goes to the net.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vpn {
    pub kind: Tunnel,
    pub is_there: bool,
}

/// macOS itself lets nobody on this Mac past the VPN (lock.rs).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
pub struct Lock {
    pub closes: Closes,
    /// It was tried a moment ago, and there is no way past.
    pub holds: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Closes {
    /// Anthropic and OpenAI.
    Agents,
    All,
}

/// What stands still while the VPN is gone. Each of them includes the one before.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stops {
    Nobody,
    Agents,
    /// Those of the agents, for everybody on this Mac.
    Sites,
    Everything,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Tunnel {
    /// Everything goes through it.
    Whole,
    /// Only what is meant for one network does.
    Beside,
}

/// A program that an agent has started and that has outlived it: a server, a build that watches the files.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Left {
    pub id: String,
    pub chat_id: String,
    /// As one would say it: `npm run dev`.
    pub name: String,
    /// Where a browser on this Mac finds it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ports: Vec<u16>,
    pub since: String,
}

/// How things are with the disk that has the chats.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Room {
    /// In bytes.
    pub left: u64,
    /// So much of what agents have said waits in memory until it can be written down.
    pub waiting: usize,
}

/// What somebody has begun to write and not sent. It waits wherever the chat is opened next.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Begun {
    /// Given by the page that has begun it.
    pub id: String,
    /// Missing for a chat that has not begun yet.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    pub words: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<Attachment>,
    /// What was chosen beside the words, above all whom it is for. The core keeps it and does not understand it.
    #[serde(default, skip_serializing_if = "serde_json::Value::is_null")]
    pub choice: serde_json::Value,
    pub version: Version,
    pub at: String,
    /// The name of the device it was written on. Missing for the app on this Mac.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device: Option<String>,
}

/// Which page has changed something last, and how many changes that page had made by then.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub struct Version {
    pub page: String,
    pub change: u64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Push {
    Snapshot {
        state: Box<State>,
        live: Vec<Live>,
        last_seq: i64,
        /// More was missed than is told one by one. What the page holds of the chats is old, and none of it follows.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        anew: bool,
    },
    Event {
        event: ChatEvent,
    },
    Live {
        chat_id: String,
        member_id: String,
        block: u32,
        at: usize,
        text: String,
    },
    LiveTool {
        chat_id: String,
        member_id: String,
        tool: Option<LiveTool>,
    },
    Chat {
        chat: Chat,
    },
    Net {
        net: Net,
    },
    /// `null`: it has been looked at.
    Fall {
        fall: Option<Box<crate::falls::Fall>>,
    },
    ChatGone {
        id: String,
    },
    Begun {
        begun: Begun,
    },
    /// It was sent, emptied or thrown away.
    BegunGone {
        id: String,
    },
    Account {
        account: Account,
    },
    AccountGone {
        id: String,
    },
    Projects {
        projects: Vec<Project>,
    },
    Sources {
        sources: Vec<String>,
    },
    /// All of them, after a change.
    Bounds {
        bounds: crate::bounds::BoundsOfAll,
    },
    /// What its folders bring that runs by itself is something else now, or was answered.
    #[serde(rename_all = "camelCase")]
    Trust {
        project_id: String,
    },
    Login {
        login: Login,
    },
    LoginGone {
        id: String,
    },
    Settings {
        settings: serde_json::Map<String, serde_json::Value>,
        language: crate::language::Language,
    },
    Voice {
        voice: crate::voice::Voice,
    },
    Roles {
        roles: Vec<Role>,
    },
    Repeats {
        repeats: Vec<Repeat>,
    },
    #[serde(rename_all = "camelCase")]
    Digest {
        project_id: String,
        digest: crate::digest::Digest,
    },
    #[serde(rename_all = "camelCase")]
    Brief {
        chat_id: String,
        brief: crate::brief::Brief,
    },
    /// A skill has a new version, or is gone.
    Library {},
    /// All that are open in a terminal now.
    Terminal {
        sessions: Vec<crate::sessions::Session>,
    },
    /// Another copy, another folder for them, or something that comes back from one.
    Copies {
        copies: crate::copies::Copies,
    },
    /// Missing when it was taken back or put away.
    Bringing {
        #[serde(skip_serializing_if = "Option::is_none")]
        bringing: Option<crate::bring::Bringing>,
    },
    /// All that agents have left running.
    Left {
        left: Vec<Left>,
    },
    /// `null`: there is enough again.
    Room {
        room: Option<Room>,
    },
}

/// How a window of limits has filled over time.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spent {
    pub account_id: String,
    /// The one of `LimitWindow`.
    pub key: String,
    /// Seconds since 1970 and percent, the oldest first.
    pub points: Vec<(i64, f64)>,
}

/// One place where the words were found.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub chat_id: String,
    /// Missing when it is the title that matches.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    pub at: String,
    pub text: String,
    /// In UTF-16 units.
    pub marks: Vec<[usize; 2]>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Found {
    pub hits: Vec<Hit>,
    pub more: bool,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub seen_at: String,
    pub current: bool,
    /// Another Gorynych, and not a browser.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mac: bool,
    /// A guest is let in until then, and is no device of the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ends_at: Option<String>,
    /// The device whose link it has come by. It may be gone from the list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    /// Those that have come by its links, or by links of these (`let_in.rs`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub brought: Vec<String>,
}

#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMember {
    pub account_id: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    #[serde(default)]
    pub mode: Mode,
    #[serde(default)]
    pub role: Option<String>,
}

/// A message as the person sends it. With files it needs no words.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct NewMessage {
    /// Its name, given by the page. A page that has lost the answer asks again under the same one.
    pub key: String,
    pub text: String,
    /// What `keep_file` has given for them.
    pub files: Vec<String>,
    pub to: Vec<String>,
    /// One of the quick replies, as it stood there.
    pub offered: bool,
    /// Into the running work of those who have something to do, instead of the line.
    pub now: bool,
    /// The message whose place it takes, by its number. What came after that one is put aside (`ways.rs`).
    pub instead: Option<i64>,
    /// The version of the chat that it is said in, when that is not the one that counts.
    pub way: Option<String>,
    /// Files that go back with it to how they were at that place, before anybody hears the message.
    pub returns: Option<Wish>,
    /// What it was until now, and is over with it.
    pub begun: Option<String>,
}

/// Only what is named changes.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct ChatChange {
    pub title: Option<String>,
    pub archived: Option<bool>,
    pub deleted: Option<bool>,
    /// `null` ends it.
    #[serde(deserialize_with = "named")]
    pub check: Option<Option<Check>>,
    #[serde(deserialize_with = "named")]
    pub stage: Option<Option<String>>,
}

/// Tells `null` from a missing field.
fn named<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(value: D) -> Result<Option<Option<T>>, D::Error> {
    Option::deserialize(value).map(Some)
}
