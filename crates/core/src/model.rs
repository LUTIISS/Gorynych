//! What the page is told. `web/src/api/types.ts` is the same in TypeScript.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::provider::Provider;

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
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
    pub rev: u64,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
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

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MemberState {
    #[default]
    Idle,
    Starting,
    Working,
    Waiting,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub id: String,
    pub chat_id: String,
    pub account_id: String,
    pub provider: Provider,
    pub account_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    pub mode: Mode,
    pub state: MemberState,
    pub queued: usize,
    /// The settings were changed in the middle of an answer, and the program takes them only for the next one.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub later: bool,
}

/// Somebody who has left. What was said stays, and needs a name.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Former {
    pub id: String,
    pub provider: Provider,
    pub account_name: String,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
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
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub former: Vec<Former>,
    /// An answer has ended or a question was asked, and the person has not looked yet.
    pub unread: bool,
    /// How the last answer has ended.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<TurnStatus>,
    /// Grows with every change, so that a page can tell which of two is newer.
    pub rev: u64,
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

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Body {
    User {
        text: String,
        to: Vec<String>,
    },
    Answer {
        text: String,
    },
    Tool {
        id: String,
        name: String,
        title: String,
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
    Turn {
        status: TurnStatus,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        problem: Option<String>,
    },
    Note {
        text: String,
    },
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatEvent {
    pub seq: i64,
    pub chat_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    pub at: String,
    pub body: Body,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct LiveTool {
    pub id: String,
    pub name: String,
    pub title: String,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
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
    pub chats: Vec<Chat>,
    pub logins: Vec<Login>,
    /// What the person has set on any device. The core keeps it and does not understand it.
    pub settings: serde_json::Map<String, serde_json::Value>,
    pub voice: crate::voice::Voice,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Push {
    Snapshot { state: State, live: Vec<Live>, last_seq: i64 },
    Event { event: ChatEvent },
    Live { chat_id: String, member_id: String, block: u32, at: usize, text: String },
    LiveTool { chat_id: String, member_id: String, tool: Option<LiveTool> },
    Chat { chat: Chat },
    ChatGone { id: String },
    Account { account: Account },
    AccountGone { id: String },
    Projects { projects: Vec<Project> },
    Login { login: Login },
    LoginGone { id: String },
    Settings { settings: serde_json::Map<String, serde_json::Value> },
    Voice { voice: crate::voice::Voice },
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
}

#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMember {
    pub account_id: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub mode: Mode,
}
