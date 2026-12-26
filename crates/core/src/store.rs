//! What outlives the core: chats, their events, projects and connected devices, in one SQLite file. The programs keep
//! their own side of every conversation; the events here are what the person sees.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Deref;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use rusqlite::trace::{TraceEvent, TraceEventCodes};
use rusqlite::{Connection, OpenFlags, OptionalExtension as _, Row, params};
use serde::{Deserialize, Serialize};

use crate::accounts::AccountRef;
use crate::brief::Brief;
use crate::core::Listeners;
use crate::digest::Digest;
use crate::language;
use crate::log;
use crate::model::{Body, Branch, ChatEvent, Check, LiveTool, Mode, Project, Push, Repeat, Role, TurnStatus, Yours};
use crate::sorting::Deed;
use crate::{let_in, note, say, word};

pub mod copy;
mod line;
mod patient;
mod smaller;

pub use line::LineRow;

use patient::{PATIENCE, Patient};

pub struct Store {
    db: Patient,
    /// What agents have said while there was no room on the disk, with the numbers that it will have.
    owed: RefCell<Vec<ChatEvent>>,
    /// Who has finished meanwhile.
    rested: RefCell<HashSet<String>>,
    /// What everybody hears as soon as all that belongs to it is in the file, and who they are.
    told: RefCell<Vec<Push>>,
    listeners: Option<Arc<Listeners>>,
}

/// The one door to whatever changes the file. Only `Store::write` opens it, so whoever changes two things says there whether they belong together: all of
/// it is in the file afterwards, or nothing. It reads as the store does, and sees what was written with it a moment ago.
pub struct Writing<'a>(&'a Store);

impl Deref for Writing<'_> {
    type Target = Store;

    fn deref(&self) -> &Store {
        self.0
    }
}

impl Writing<'_> {
    /// Everybody hears it when all of it is in the file, under the same lock, and nobody when it comes to nothing.
    pub fn tell(&self, push: Push) {
        self.told.borrow_mut().push(push);
    }
}

/// What was on the page and not finished yet: after a sudden end it is all that is left of it.
#[derive(Default, PartialEq, Debug, serde::Serialize, serde::Deserialize)]
pub struct Draft {
    pub text: String,
    pub tool: Option<LiveTool>,
}

pub struct ChatRow {
    pub id: String,
    pub project: String,
    pub title: String,
    pub created: String,
    pub updated: String,
    pub archived: bool,
    /// In the trash since then.
    pub deleted: Option<String>,
    pub check: Option<Check>,
    pub stage: Option<String>,
    /// A working copy, if it is not the folder of the project itself.
    pub folder: Option<String>,
    /// The folder of the project when that is not in the list.
    pub place: Option<String>,
    /// How often something before its end has become another one.
    pub turned: i64,
    pub branch: Option<Branch>,
}

#[derive(Clone, PartialEq)]
pub struct MemberRow {
    pub id: String,
    pub chat: String,
    pub account: AccountRef,
    pub model: Option<String>,
    pub mode: Mode,
    /// What to go on with when the plan is approved.
    pub after_plan: Option<Mode>,
    pub session: Option<String>,
    /// The last message it was given. Those after it are its queue.
    pub seen: i64,
    /// The last event that its conversation knows about.
    pub told: i64,
    pub role: Option<String>,
    /// What its conversation knows about its part.
    pub role_told: Option<String>,
    pub busy: bool,
    /// It has to be told that the person has gone back, and what the way that was left has done to the files (`talk::Back`).
    pub back: Option<String>,
}

/// What the conversation of a member with its program knows of a chat.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
pub struct Knows {
    pub session: Option<String>,
    pub seen: i64,
    pub told: i64,
    pub role_told: Option<String>,
    /// How far this conversation has come into the chat from a terminal (`sessions::Mark`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mark: Option<serde_json::Value>,
}

impl Knows {
    pub fn of(member: &MemberRow) -> Self {
        let MemberRow { session, seen, told, role_told, .. } = member.clone();
        Self { session, seen, told, role_told, mark: None }
    }
}

/// A part of a chat that was put aside when the person went back. Its events bear its name instead of that of the chat, so
/// nobody who reads the chat meets them.
#[derive(Clone, PartialEq, Debug)]
pub struct WayRow {
    pub id: String,
    pub chat: String,
    /// Where it hangs: the chat, or another way that was put aside together with the message before it.
    pub line: String,
    /// The message after whose round it begins, 0 for the beginning of the chat. With a member: the message that this was the
    /// answer to.
    pub after: i64,
    pub member: Option<String>,
    /// The number of its first event. The versions of a message stand in this order.
    pub first: i64,
    /// The last event there was anywhere when it was put aside.
    pub until: i64,
    /// Which of several answers to the message before it this way goes on from: by member, the first event of the answer.
    pub picks: BTreeMap<String, i64>,
    /// What the members knew when it was put aside.
    pub knows: BTreeMap<String, Knows>,
    /// Grows from one to the next: the last one that was put aside has the greatest. The store gives it, and `until` as well.
    pub place: i64,
}

/// An event of a chat without what makes it heavy.
pub struct Light {
    pub seq: i64,
    pub at: String,
    pub member: Option<String>,
    pub kind: String,
    /// Of the end of an answer: somebody has stopped it.
    pub is_stopped: bool,
    /// Of a message: those who were asked.
    pub to: Vec<String>,
    /// Of a mark in the middle of an answer: the message that was read there, and the one that was being answered.
    pub of: Option<i64>,
    pub during: Option<i64>,
}

/// Where the browser of a device takes news, and what they are sealed with.
#[derive(Clone, PartialEq, Debug)]
pub struct PushTo {
    pub endpoint: String,
    pub key: Vec<u8>,
    pub secret: Vec<u8>,
}

/// Who is behind a request, as far as the store knows. Times are in seconds.
pub struct Presence {
    pub device: String,
    pub passkey: Option<String>,
    pub born: i64,
    pub proven: i64,
    pub used: i64,
}

pub fn seconds() -> i64 {
    jiff::Timestamp::now().as_second()
}

/// A conversation from elsewhere, or a part of it, with the times it had there.
pub struct Imported<'a> {
    pub chat: &'a str,
    /// Who has said everything that the person has not.
    pub member: &'a str,
    /// Its last word.
    pub at: &'a str,
    pub said: &'a [(String, Body)],
    /// The chat begins with it.
    pub is_first: bool,
}

pub struct OpenAsk {
    pub id: String,
    /// The tool that can be allowed for good.
    pub always: Option<String>,
}

pub struct DeviceRow {
    pub id: String,
    pub name: String,
    pub created: String,
    pub seen: String,
    /// Another Gorynych, and not a browser.
    pub mac: bool,
    pub passkey: Option<String>,
    /// The device whose link it has come by. It may be gone itself.
    pub by: Option<String>,
}

/// A link that was good. With this it is used up.
pub struct Opened {
    /// The device that has made it, or the name of the window.
    pub by: Option<String>,
}

/// Grows when the tables change. A change comes with the way from the version before it, and new data goes the same way,
/// so there is only one.
const VERSION: i64 = 7;
/// More than there are in this file.
const STATEMENTS: usize = 300;

const FIRST: &str = "
CREATE TABLE project(id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, gone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE chat(id TEXT PRIMARY KEY, project TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL,
    updated TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE member(place INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, chat TEXT NOT NULL, account TEXT NOT NULL,
    model TEXT, mode TEXT NOT NULL, session TEXT, seen INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0,
    gone INTEGER NOT NULL DEFAULT 0);
CREATE INDEX member_chat ON member(chat);
CREATE TABLE event(seq INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, member TEXT, at TEXT NOT NULL,
    kind TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX event_chat ON event(chat, seq);
CREATE TABLE done(key TEXT PRIMARY KEY, answer TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE device(id TEXT PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, created TEXT NOT NULL, seen TEXT NOT NULL,
    passkey TEXT, born INTEGER NOT NULL, proven INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE passkey(id TEXT PRIMARY KEY, key BLOB NOT NULL, counter INTEGER NOT NULL);
CREATE TABLE link(code TEXT PRIMARY KEY, expires INTEGER NOT NULL, device TEXT);
";

/// The trash, what the person has looked at, settings, what the service keeps for itself, where to send news, the index of everything that was said, and how the limits were
/// spent.
const SECOND: &str = "
ALTER TABLE chat ADD COLUMN deleted TEXT;
ALTER TABLE member ADD COLUMN after_plan TEXT;
ALTER TABLE chat ADD COLUMN looked INTEGER NOT NULL DEFAULT 0;
UPDATE chat SET looked = (SELECT coalesce(max(seq), 0) FROM event WHERE event.chat = chat.id);
CREATE TABLE setting(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE own(name TEXT PRIMARY KEY, value BLOB NOT NULL);
CREATE TABLE push(device TEXT PRIMARY KEY, endpoint TEXT NOT NULL, key BLOB NOT NULL, secret BLOB NOT NULL);
CREATE VIRTUAL TABLE words USING fts5(text, chat UNINDEXED, tokenize = 'trigram');
CREATE TABLE spent(account TEXT NOT NULL, key TEXT NOT NULL, used REAL NOT NULL, resets TEXT, at INTEGER NOT NULL);
CREATE INDEX spent_account ON spent(account, key, at);
";

/// Parts, who checks whom, what is repeated, the place on the board, working copies, folders with notes, overviews. `told` is how far a conversation knows what the others
/// have said; before, that was always the last message it was given.
const THIRD: &str = "
ALTER TABLE member ADD COLUMN told INTEGER;
ALTER TABLE member ADD COLUMN role TEXT;
ALTER TABLE member ADD COLUMN role_told TEXT;
ALTER TABLE chat ADD COLUMN checked_by TEXT;
ALTER TABLE chat ADD COLUMN rounds INTEGER NOT NULL DEFAULT 2;
ALTER TABLE chat ADD COLUMN stage TEXT;
ALTER TABLE chat ADD COLUMN folder TEXT;
CREATE TABLE role(place INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, words TEXT NOT NULL, mode TEXT);
CREATE TABLE repeat(id TEXT PRIMARY KEY, chat TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE source(project TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project, path));
CREATE TABLE digest(project TEXT PRIMARY KEY, body TEXT NOT NULL);
";

/// Folders with context for all projects, the projects that do not want one of them, and who has read in one last.
const FOURTH: &str = "
CREATE TABLE shared_source(path TEXT PRIMARY KEY);
CREATE TABLE unwanted_source(project TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project, path));
CREATE TABLE reading(path TEXT PRIMARY KEY, at TEXT NOT NULL, member TEXT NOT NULL);
";

/// What the person has said while somebody was at work, until it is said. `first`: it goes also when the last answer has not
/// ended well. `goes_on`: when the line of a chat goes on after a limit has run out.
const FIFTH: &str = "
CREATE TABLE line(id TEXT PRIMARY KEY, chat TEXT NOT NULL, place INTEGER NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL,
    repeat TEXT, first INTEGER NOT NULL DEFAULT 0, gone TEXT);
CREATE INDEX line_chat ON line(chat, place);
ALTER TABLE chat ADD COLUMN goes_on TEXT;
";

/// Where the conversations of the members stood at events of theirs: at the end of an answer, or where another message was read
/// in the middle of it (`place` is missing when the program has not said it), and what they knew then. The parts of chats that
/// were put aside, who has to hear of it, and the chats that branch off from others.
const SIXTH: &str = "
CREATE TABLE turn(seq INTEGER PRIMARY KEY, member TEXT NOT NULL, session TEXT NOT NULL, place TEXT, seen INTEGER NOT NULL,
    told INTEGER NOT NULL, role_told TEXT);
CREATE INDEX turn_session ON turn(session, seq);
CREATE TABLE way(id TEXT PRIMARY KEY, chat TEXT NOT NULL, line TEXT NOT NULL, after INTEGER NOT NULL, member TEXT,
    first INTEGER NOT NULL, until INTEGER NOT NULL, picks TEXT NOT NULL, knows TEXT NOT NULL);
CREATE INDEX way_line ON way(line);
ALTER TABLE member ADD COLUMN back TEXT;
ALTER TABLE chat ADD COLUMN turned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat ADD COLUMN branch_of TEXT;
ALTER TABLE chat ADD COLUMN branch_at INTEGER;
ALTER TABLE chat ADD COLUMN branch_end INTEGER;
";

/// The key of another Gorynych, which has no face to show. Empty for a phone or a browser.
const SEVENTH: &str = "
ALTER TABLE device ADD COLUMN mac BLOB;
";

/// Always with three digits behind the seconds: moments are sorted as words, and there `.1Z` comes after `.105Z`.
pub fn now() -> String {
    format!("{:.3}", jiff::Timestamp::now())
}

fn text_of<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_default()
}

fn event(row: &Row) -> rusqlite::Result<ChatEvent> {
    let body: String = row.get(4)?;
    let body = serde_json::from_str(&body).unwrap_or(Body::Note {
        text: word!("Эту запись не прочитать", "This entry cannot be read").into(),
    });
    Ok(ChatEvent { seq: row.get(0)?, chat_id: row.get(1)?, member_id: row.get(2)?, at: row.get(3)?, body })
}

fn chat(row: &Row) -> rusqlite::Result<ChatRow> {
    Ok(ChatRow {
        id: row.get(0)?,
        project: row.get(1)?,
        title: row.get(2)?,
        created: row.get(3)?,
        updated: row.get(4)?,
        archived: row.get(5)?,
        deleted: row.get(6)?,
        check: row.get::<_, Option<String>>(7)?.map(|by| row.get(8).map(|rounds| Check { by, rounds })).transpose()?,
        stage: row.get(9)?,
        folder: row.get(10)?,
        place: row.get(11)?,
        turned: row.get(12)?,
        branch: match row.get(13)? {
            Some(chat_id) => Some(Branch { chat_id, seq: row.get(14)?, end: row.get(15)? }),
            None => None,
        },
    })
}

fn member(row: &Row) -> rusqlite::Result<MemberRow> {
    let account: String = row.get(2)?;
    let (provider, name) = account.split_once('/').unwrap_or(("claude", crate::accounts::OWN));
    let provider = crate::provider::Provider::ALL.into_iter().find(|p| p.key() == provider);
    let mode: String = row.get(4)?;
    let after_plan: Option<String> = row.get(8)?;
    Ok(MemberRow {
        id: row.get(0)?,
        chat: row.get(1)?,
        account: AccountRef { provider: provider.unwrap_or(crate::provider::Provider::Claude), name: name.into() },
        model: row.get(3)?,
        mode: serde_json::from_value(mode.into()).unwrap_or_default(),
        after_plan: after_plan.and_then(|mode| serde_json::from_value(mode.into()).ok()),
        session: row.get(5)?,
        seen: row.get(6)?,
        busy: row.get(7)?,
        told: row.get(9)?,
        role: row.get(10)?,
        role_told: row.get(11)?,
        back: row.get(12)?,
    })
}

fn way(row: &Row) -> rusqlite::Result<WayRow> {
    let read = |place| row.get::<_, String>(place);
    Ok(WayRow {
        id: row.get(0)?,
        chat: row.get(1)?,
        line: row.get(2)?,
        after: row.get(3)?,
        member: row.get(4)?,
        first: row.get(5)?,
        until: row.get(6)?,
        picks: serde_json::from_str(&read(7)?).unwrap_or_default(),
        knows: serde_json::from_str(&read(8)?).unwrap_or_default(),
        place: row.get(9)?,
    })
}

const WAY: &str = "SELECT id, chat, line, after, member, first, until, picks, knows, rowid FROM way";

fn role(row: &Row) -> rusqlite::Result<Role> {
    let mode: Option<String> = row.get(3)?;
    let mode = mode.and_then(|mode| serde_json::from_value(mode.into()).ok());
    Ok(Role { id: row.get(0)?, name: row.get(1)?, words: row.get(2)?, mode })
}

fn found(row: &Row) -> rusqlite::Result<ChatEvent> {
    let body: String = row.get(5)?;
    let body = serde_json::from_str(&body).unwrap_or(Body::Note { text: String::new() });
    Ok(ChatEvent { seq: row.get(0)?, chat_id: row.get(1)?, member_id: row.get(2)?, at: row.get(3)?, body })
}

/// What can be looked for.
pub fn words_of(body: &Body) -> Option<&str> {
    match body {
        Body::User { text, .. } | Body::Answer { text } => Some(text),
        _ => None,
    }
}

/// People write "е" for "ё" and expect to find both. Large and small letters are the business of the index.
fn fold(text: &str) -> String {
    text.replace('ё', "е").replace('Ё', "Е")
}

fn draft_of(member: &str) -> String {
    format!("draft:{member}")
}

fn gone_on_of(member: &str) -> String {
    format!("gone-on:{member}")
}

const INDEX: &str = "INSERT INTO words(rowid, text, chat) VALUES(?, ?, ?)";
const EVENT: &str = "SELECT seq, chat, member, at, body FROM event";
const CHAT: &str = "SELECT id, project, title, created, updated, archived, deleted, checked_by, rounds, stage, folder,
    (SELECT path FROM project WHERE project.id = chat.project AND project.gone = 1), turned, branch_of, branch_at, branch_end
    FROM chat";
const MEMBER: &str = "SELECT id, chat, account, model, mode, session, seen, busy, after_plan, coalesce(told, seen), role, role_told, back FROM member";

/// What was said after an event. What was put aside meanwhile belongs to no chat that a page could show it in. Asked for as `chat IN (…)`
/// SQLite goes from chat to chat and sorts everything afterwards, in a file on the disk: with every page that comes back, under the lock.
fn missed() -> String {
    format!("{EVENT} WHERE seq > ? AND EXISTS (SELECT 1 FROM chat WHERE id = event.chat) ORDER BY seq LIMIT ?")
}

/// Words as they are written in the table.
fn as_stored(words: &str) -> Result<String> {
    Ok(serde_json::to_string(words)?.trim_matches('"').to_owned())
}

fn note_what_is_slow(said: TraceEvent) {
    if let TraceEvent::Profile(statement, took) = said {
        log::stored(took, &statement.sql());
    }
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut db = Connection::open(path)
            .with_context(|| say!("Не удалось открыть {}", "{} could not be opened", path.display()))?;
        db.trace_v2(TraceEventCodes::SQLITE_TRACE_PROFILE, Some(note_what_is_slow))?;
        // The `gorynych link` command writes into the same file while the core runs.
        db.busy_timeout(PATIENCE)?;
        // To read one line again costs more than to look it up, and one chat is asked for in a dozen of them. Usually only 16 are kept.
        db.set_prepared_statement_cache_capacity(STATEMENTS);
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            smaller::begin(&db)?;
        }
        db.pragma_update(None, "journal_mode", "WAL")?;
        if version > VERSION {
            bail!(word!(
                "Эти данные записал более новый Горыныч. Обнови приложение",
                "This data was written by a newer Gorynych. Update the app"
            ));
        }
        let mut store = Self::over(db);
        if version < VERSION {
            store.renew(version, path)?;
        }
        Ok(store)
    }

    fn over(db: Connection) -> Self {
        let (owed, rested, told) = Default::default();
        Self { db: Patient::new(db), owed, rested, told, listeners: None }
    }

    /// Who hears of what is written from now on (`Writing::tell`).
    pub(crate) fn tells(&mut self, listeners: Arc<Listeners>) {
        self.listeners = Some(listeners);
    }

    /// Eyes of their own for what takes long to look for, while the one with the lock goes on. Nothing can be changed with them.
    pub fn open_to_look(path: &Path) -> Result<Self> {
        let mut db =
            Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        db.trace_v2(TraceEventCodes::SQLITE_TRACE_PROFILE, Some(note_what_is_slow))?;
        db.busy_timeout(PATIENCE)?;
        Ok(Self::over(db))
    }

    fn renew(&mut self, from: i64, path: &Path) -> Result<()> {
        if from > 0 {
            // The way there is tested, and still these are the only chats there are.
            let copy = path.with_file_name(format!("before-version-{VERSION}.db"));
            let _ = std::fs::remove_file(&copy);
            self.db
                .execute("VACUUM INTO ?", [copy.to_string_lossy()])
                .context(word!("Не удалось сделать копию чатов", "A copy of the chats could not be made"))?;
        }
        // All or nothing: a Mac that loses its power in the middle must not leave half of it.
        let change = self.db.transaction()?;
        if from < 1 {
            change.execute_batch(FIRST)?;
        }
        if from < 2 {
            change.execute_batch(SECOND)?;
            let mut said = change.prepare(&format!("{EVENT} WHERE kind IN ('user', 'answer')"))?;
            let mut index = change.prepare(INDEX)?;
            for event in said.query_map([], event)? {
                let event = event?;
                if let Some(text) = words_of(&event.body) {
                    index.execute(params![event.seq, fold(text), event.chat_id])?;
                }
            }
        }
        if from < 3 {
            change.execute_batch(THIRD)?;
            for (id, name, mode, words) in crate::roles::first(language::now()) {
                let sql = "INSERT INTO role(id, name, words, mode) VALUES(?, ?, ?, ?)";
                change.execute(sql, params![id, name, words, mode.map(|mode| text_of(&mode))])?;
            }
        }
        if from < 4 {
            change.execute_batch(FOURTH)?;
        }
        if from < 5 {
            change.execute_batch(FIFTH)?;
        }
        if from < 6 {
            change.execute_batch(SIXTH)?;
        }
        if from < 7 {
            change.execute_batch(SEVENTH)?;
        }
        if from == 0 {
            // Without this setting the data are from before the app had more than one language (language.rs).
            let system = serde_json::Value::from(language::SYSTEM).to_string();
            change.execute("INSERT INTO setting(name, value) VALUES(?, ?)", [language::SETTING, &system])?;
        }
        change.pragma_update(None, "user_version", VERSION)?;
        change.commit()?;
        Ok(())
    }

    fn one<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        read: impl FnOnce(&Row) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<T> {
        self.db.prepare_cached(sql)?.query_row(params, read)
    }

    fn all<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        read: fn(&Row) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>> {
        let mut query = self.db.prepare_cached(sql)?;
        let found = query.query_map(params, read)?.collect::<rusqlite::Result<Vec<T>>>()?;
        Ok(found)
    }

    // Projects

    pub fn projects(&self) -> Result<Vec<Project>> {
        let sql = "SELECT id, name, path FROM project WHERE gone = 0 ORDER BY name COLLATE NOCASE";
        let mut projects = self.all(sql, [], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                sources: Vec::new(),
                unwanted: Vec::new(),
            })
        })?;
        for project in &mut projects {
            project.sources = self.sources(&project.id)?;
            project.unwanted = self.unwanted(&project.id)?;
        }
        Ok(projects)
    }

    pub fn project_path(&self, id: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT path FROM project WHERE id = ?", [id], |row| row.get(0)).optional()?)
    }

    pub fn project_name(&self, id: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT name FROM project WHERE id = ?", [id], |row| row.get(0)).optional()?)
    }

    /// `folder`: a working copy, if it is not the folder of the project. `updated`: when something was said there last.
    pub fn move_chat(&self, chat: &str, project: &str, folder: Option<&str>, updated: &str) -> Result<()> {
        let sql = "UPDATE chat SET project = ?, folder = ?, updated = ? WHERE id = ?";
        self.db.execute(sql, params![project, folder, updated, chat])?;
        Ok(())
    }

    /// The folders in which a chat has worked before, the first one first, and with which event it has left each of them. What was
    /// said there counted from there.
    pub fn former_folders(&self, chat: &str) -> Result<Vec<(i64, String)>> {
        let sql =
            "SELECT seq, json_extract(body, '$.from.folder') FROM event WHERE chat = ? AND kind = 'moved' ORDER BY seq";
        self.all(sql, [chat], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// The folder that a chat works in: a working copy, or the one of the project.
    pub fn folder_of(&self, chat: &str) -> Result<Option<String>> {
        let sql = "SELECT coalesce(c.folder, p.path) FROM project p JOIN chat c ON c.project = p.id WHERE c.id = ?";
        Ok(self.one(sql, [chat], |row| row.get(0)).optional()?)
    }

    /// Every folder in which a chat has worked last, with its project.
    pub fn worked_in(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT DISTINCT p.id, coalesce(c.folder, p.path) FROM chat c JOIN project p ON p.id = c.project ORDER BY p.rowid";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// The chats that work in a working copy, wherever they lie.
    pub fn chats_in(&self, folder: &str) -> Result<Vec<String>> {
        self.all("SELECT id FROM chat WHERE folder = ?", [folder], |row| row.get(0))
    }

    /// Whether a folder is a project of its own, in the list at this moment.
    pub fn is_project(&self, folder: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM project WHERE path = ? AND gone = 0)";
        Ok(self.one(sql, [folder], |row| row.get(0))?)
    }

    pub fn sources(&self, project: &str) -> Result<Vec<String>> {
        self.all("SELECT path FROM source WHERE project = ? ORDER BY rowid", [project], |row| row.get(0))
    }

    pub fn set_sources(&self, project: &str, folders: &[String]) -> Result<()> {
        self.all_or_nothing(|| {
            self.db.execute("DELETE FROM source WHERE project = ?", [project])?;
            for folder in folders {
                self.db.execute("INSERT OR IGNORE INTO source(project, path) VALUES(?, ?)", [project, folder])?;
            }
            Ok(())
        })
    }

    pub fn shared_sources(&self) -> Result<Vec<String>> {
        self.all("SELECT path FROM shared_source ORDER BY rowid", [], |row| row.get(0))
    }

    /// What no project has any more, none of them has to say no to.
    pub fn set_shared_sources(&self, folders: &[String]) -> Result<()> {
        self.all_or_nothing(|| {
            self.db.execute("DELETE FROM shared_source", [])?;
            for folder in folders {
                self.db.execute("INSERT OR IGNORE INTO shared_source(path) VALUES(?)", [folder])?;
            }
            self.db.execute("DELETE FROM unwanted_source WHERE path NOT IN (SELECT path FROM shared_source)", [])?;
            Ok(())
        })
    }

    pub fn unwanted(&self, project: &str) -> Result<Vec<String>> {
        self.all("SELECT path FROM unwanted_source WHERE project = ? ORDER BY rowid", [project], |row| row.get(0))
    }

    pub fn set_unwanted(&self, project: &str, folders: &[String]) -> Result<()> {
        self.all_or_nothing(|| {
            self.db.execute("DELETE FROM unwanted_source WHERE project = ?", [project])?;
            for folder in folders {
                let sql = "INSERT OR IGNORE INTO unwanted_source(project, path)
                    SELECT ?, path FROM shared_source WHERE path = ?";
                self.db.execute(sql, [project, folder])?;
            }
            Ok(())
        })
    }

    /// Everything that the agents of a project know beside it: its own folders first, then those for all projects.
    pub fn context(&self, project: &str) -> Result<Vec<String>> {
        let mut folders = self.sources(project)?;
        let unwanted = self.unwanted(project)?;
        for folder in self.shared_sources()? {
            if !folders.contains(&folder) && !unwanted.contains(&folder) {
                folders.push(folder);
            }
        }
        Ok(folders)
    }

    pub fn keep_reading(&self, folder: &str, member: &str) -> Result<()> {
        let sql = "INSERT OR REPLACE INTO reading(path, at, member) VALUES(?, ?, ?)";
        self.db.execute(sql, [folder, &now(), member])?;
        Ok(())
    }

    /// When somebody has read there last, and who.
    pub fn reading(&self, folder: &str) -> Result<Option<(String, String)>> {
        let sql = "SELECT at, member FROM reading WHERE path = ?";
        Ok(self.one(sql, [folder], |row| Ok((row.get(0)?, row.get(1)?))).optional()?)
    }

    /// When a message was written.
    pub fn time_of(&self, seq: i64) -> Result<Option<String>> {
        Ok(self.one("SELECT at FROM event WHERE seq = ?", [seq], |row| row.get(0)).optional()?)
    }

    pub fn digest(&self, project: &str) -> Result<Digest> {
        let sql = "SELECT body FROM digest WHERE project = ?";
        let body: Option<String> = self.one(sql, [project], |row| row.get(0)).optional()?;
        Ok(body.and_then(|body| serde_json::from_str(&body).ok()).unwrap_or_default())
    }

    pub fn keep_digest(&self, project: &str, digest: &Digest) -> Result<()> {
        let body = serde_json::to_string(digest)?;
        self.db.execute("INSERT OR REPLACE INTO digest(project, body) VALUES(?, ?)", [project, &body])?;
        Ok(())
    }

    /// The overview of a chat lies in the same table, under the id of the chat: every id here is random, so none of them is also
    /// the one of a project, and the tables need no new version. It goes when the chat is erased (`erase_chat`).
    pub fn brief(&self, chat: &str) -> Result<Brief> {
        let sql = "SELECT body FROM digest WHERE project = ?";
        let body: Option<String> = self.one(sql, [chat], |row| row.get(0)).optional()?;
        Ok(body.and_then(|body| serde_json::from_str(&body).ok()).unwrap_or_default())
    }

    pub fn keep_brief(&self, chat: &str, brief: &Brief) -> Result<()> {
        let body = serde_json::to_string(brief)?;
        self.db.execute("INSERT OR REPLACE INTO digest(project, body) VALUES(?, ?)", [chat, &body])?;
        Ok(())
    }

    /// What a list of chats says of an overview: where the chat stands, and what is on the person. After a try that has failed
    /// both may not be true any more, and in a list nobody would see that. What is on the person is about the last piece of
    /// work, so it is over with the next word of an agent.
    pub fn in_short(&self, chat: &str) -> Result<(Option<String>, Option<Yours>)> {
        let brief = self.brief(chat)?;
        if brief.at.is_none() || brief.problem.is_some() {
            return Ok((None, None));
        }
        let yours = brief.yours();
        let is_open = yours.check + yours.decide > 0 && brief.seq >= self.last_answer(chat)?;
        Ok((Some(brief.stands).filter(|stands| !stands.is_empty()), is_open.then_some(yours)))
    }

    /// The last time that somebody has answered in a chat, or an answer has ended.
    pub fn last_answer(&self, chat: &str) -> Result<i64> {
        let sql = "SELECT coalesce(max(seq), 0) FROM event WHERE chat = ? AND kind IN ('answer', 'turn')";
        Ok(self.one(sql, [chat], |row| row.get(0))?)
    }

    /// Whether it was work that a member has just ended, and not only an answer: for this long, or with one of these tools. What
    /// agents hand on to each other is one piece of work, and it has begun with the words of the person.
    pub fn was_work(&self, member: &MemberRow, long: Duration, tools: &[&str]) -> Result<bool> {
        let Some(given) = self.last_given(member)? else { return Ok(false) };
        let sql = "SELECT seq, at FROM event WHERE chat = ? AND kind = 'user' AND seq <= ? ORDER BY seq DESC LIMIT 1";
        let asked: Option<(i64, String)> =
            self.one(sql, params![member.chat, given.seq], |row| Ok((row.get(0)?, row.get(1)?))).optional()?;
        let (seq, at) = asked.unwrap_or((given.seq, given.at));
        let sql = "SELECT EXISTS(SELECT 1 FROM event WHERE chat = ? AND seq > ? AND kind = 'tool'
            AND json_extract(body, '$.name') IN (SELECT value FROM json_each(?)))";
        let tools = serde_json::to_string(tools)?;
        let has_changed: bool = self.one(sql, params![member.chat, seq, tools], |row| row.get(0))?;
        let since = at.parse::<jiff::Timestamp>().ok();
        let took = since.map(|since| since.duration_until(jiff::Timestamp::now()).unsigned_abs());
        Ok(has_changed || took.is_some_and(|took| took >= long))
    }

    /// What was said in a chat after an event, without what the tools have done: the last of it, the oldest first.
    pub fn said_after(&self, chat: &str, seq: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!(
            "{EVENT} WHERE chat = ? AND seq > ? AND kind IN ('user', 'relay', 'answer', 'ask', 'turn')
            ORDER BY seq DESC LIMIT ?"
        );
        let mut said = self.all(&sql, params![chat, seq, most as i64], event)?;
        said.reverse();
        Ok(said)
    }

    /// The message with which a chat has begun.
    pub fn first_words(&self, chat: &str) -> Result<Option<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind = 'user' ORDER BY seq LIMIT 1");
        Ok(self.one(&sql, [chat], event).optional()?)
    }

    /// When the person has last said something in any chat. By the clock nobody has said anything.
    pub fn last_words(&self) -> Result<Option<String>> {
        let sql = "SELECT at FROM event WHERE kind = 'user' AND NOT coalesce(json_extract(body, '$.repeated'), 0)
            ORDER BY seq DESC LIMIT 1";
        Ok(self.one(sql, [], |row| row.get(0)).optional()?)
    }

    /// When somebody was asked to do something in a chat, when that ended, and when the person was waited for.
    pub fn marks(&self, chat: &str) -> Result<Vec<ChatEvent>> {
        let sql =
            format!("{EVENT} WHERE chat = ? AND kind IN ('user', 'relay', 'ask', 'ask_done', 'turn') ORDER BY seq");
        self.all(&sql, [chat], event)
    }

    /// The last event in any chat of a project that says something.
    pub fn last_word(&self, project: &str) -> Result<i64> {
        let sql = "SELECT coalesce(max(e.seq), 0) FROM chat c JOIN event e ON e.chat = c.id
            WHERE c.project = ? AND c.deleted IS NULL AND e.kind IN ('user', 'answer', 'turn')";
        Ok(self.one(sql, [project], |row| row.get(0))?)
    }

    /// Chats of a project in which something was said since then, the latest first.
    pub fn chats_of(&self, project: &str, since: &str) -> Result<Vec<ChatRow>> {
        let sql = format!("{CHAT} WHERE project = ? AND deleted IS NULL AND updated >= ? ORDER BY updated DESC");
        self.all(&sql, [project, since], chat)
    }

    /// What the person has said in every chat, as far as it may name a task by its number or its address, with the title. The
    /// chat, its project and the words, the lately used first.
    pub fn words_about_tasks(&self) -> Result<Vec<(String, String, String)>> {
        let sql = "SELECT c.id, c.project, c.title || ' ' || coalesce(e.body, '') FROM chat c
            LEFT JOIN event e ON e.chat = c.id AND e.kind = 'user'
                AND (e.body GLOB '*#[0-9]*' OR e.body GLOB '*/issues/[0-9]*' OR e.body GLOB '*/pull/[0-9]*')
            WHERE c.deleted IS NULL ORDER BY c.updated DESC";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
    }

    /// Chats that work in a copy, with its folder.
    pub fn chats_in_copies(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT id, folder FROM chat WHERE folder IS NOT NULL AND deleted IS NULL ORDER BY updated DESC";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// Ids and folders, the lately used first.
    pub fn projects_by_use(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT p.id, p.path FROM project p LEFT JOIN chat c ON c.project = p.id AND c.deleted IS NULL
            WHERE p.gone = 0 GROUP BY p.id ORDER BY max(c.updated) DESC NULLS LAST, p.name COLLATE NOCASE";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// A folder that was taken off the list and comes back is the same project, with its chats.
    pub fn add_project(&self, id: &str, name: &str, path: &str) -> Result<Project> {
        self.db.execute(
            "INSERT INTO project(id, name, path) VALUES(?, ?, ?) ON CONFLICT(path) DO UPDATE SET gone = 0",
            [id, name, path],
        )?;
        self.project_at(path)
    }

    /// The project of a folder, without a place in the list if it had none: for a chat that only lies in the archive.
    pub fn know_project(&self, id: &str, name: &str, path: &str) -> Result<Project> {
        self.db.execute("INSERT OR IGNORE INTO project(id, name, path, gone) VALUES(?, ?, ?, 1)", [id, name, path])?;
        self.project_at(path)
    }

    fn project_at(&self, path: &str) -> Result<Project> {
        Ok(self.one("SELECT id, name, path FROM project WHERE path = ?", [path], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                sources: Vec::new(),
                unwanted: Vec::new(),
            })
        })?)
    }

    /// Whether a chat of it is left that was not thrown away.
    pub fn has_chats(&self, project: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM chat WHERE project = ? AND deleted IS NULL)";
        Ok(self.one(sql, [project], |row| row.get(0))?)
    }

    pub fn remove_project(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE project SET gone = 1 WHERE id = ?", [id])?;
        Ok(())
    }

    // Chats

    pub fn chats(&self) -> Result<Vec<ChatRow>> {
        self.all(&format!("{CHAT} ORDER BY updated DESC"), [], chat)
    }

    pub fn chat(&self, id: &str) -> Result<Option<ChatRow>> {
        Ok(self.one(&format!("{CHAT} WHERE id = ?"), [id], chat).optional()?)
    }

    pub fn add_chat(&self, id: &str, project: &str, title: &str, folder: Option<&str>) -> Result<()> {
        let now = now();
        self.db.execute(
            "INSERT INTO chat(id, project, title, created, updated, folder) VALUES(?, ?, ?, ?, ?, ?)",
            params![id, project, title, &now, &now, folder],
        )?;
        Ok(())
    }

    /// `Some(false)` takes it out of the trash.
    pub fn throw_away(&self, id: &str, away: bool) -> Result<()> {
        self.db.execute("UPDATE chat SET deleted = ? WHERE id = ?", params![away.then(now), id])?;
        // What waited for an answer does not start when the chat comes back. What the others have said is still told.
        self.db.execute(
            "UPDATE member SET told = coalesce(told, seen), seen = (SELECT coalesce(max(seq), 0) FROM event WHERE chat = ?1)
            WHERE chat = ?1 AND ?2",
            params![id, away],
        )?;
        Ok(())
    }

    // What waits to be said

    /// How the last answer of a member has ended.
    pub fn how_it_ended(&self, member: &str) -> Result<Option<TurnStatus>> {
        let sql = format!(
            "{EVENT} WHERE chat = (SELECT chat FROM member WHERE id = ?1) AND member = ?1 AND kind = 'turn' ORDER BY seq DESC LIMIT 1"
        );
        let last = self.one(&sql, [member], event).optional()?;
        Ok(last.and_then(|event| if let Body::Turn { status, .. } = event.body { Some(status) } else { None }))
    }

    /// Chats in the trash, all of them or those thrown away before a moment.
    pub fn trash(&self, before: Option<&str>) -> Result<Vec<String>> {
        let sql = "SELECT id FROM chat WHERE deleted IS NOT NULL AND (?1 IS NULL OR deleted < ?1)";
        self.all(sql, [before], |row| row.get(0))
    }

    /// Whether something has ended or is being asked that the person has not seen. What a mode has answered or somebody
    /// on another device is no news.
    pub fn is_unread(&self, chat: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM event e JOIN chat c ON c.id = e.chat
            WHERE e.chat = ? AND e.seq > c.looked AND (e.kind = 'turn' OR e.kind = 'ask' AND NOT EXISTS(
                SELECT 1 FROM event d WHERE d.chat = e.chat AND d.seq > e.seq AND d.kind = 'ask_done'
                    AND json_extract(d.body, '$.id') = json_extract(e.body, '$.id'))))";
        Ok(self.one(sql, [chat], |row| row.get(0))?)
    }

    pub fn look(&self, chat: &str, seq: i64) -> Result<()> {
        self.db.execute("UPDATE chat SET looked = max(looked, ?) WHERE id = ?", params![seq, chat])?;
        Ok(())
    }

    /// Whom the person has spoken to last.
    pub fn last_said(&self, chat: &str) -> Result<Vec<String>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind = 'user' ORDER BY seq DESC LIMIT 1");
        let last = self.one(&sql, [chat], event).optional()?;
        Ok(last.map_or(Vec::new(), |event| if let Body::User { to, .. } = event.body { to } else { Vec::new() }))
    }

    /// When the last answer of a member has ended.
    pub fn last_end(&self, member: &MemberRow) -> Result<Option<String>> {
        let sql = "SELECT at FROM event WHERE chat = ? AND member = ? AND kind = 'turn' ORDER BY seq DESC LIMIT 1";
        Ok(self.one(sql, [&member.chat, &member.id], |row| row.get(0)).optional()?)
    }

    /// How the last answer in the chat has ended.
    pub fn outcome(&self, chat: &str) -> Result<Option<Body>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind = 'turn' ORDER BY seq DESC LIMIT 1");
        Ok(self.one(&sql, [chat], event).optional()?.map(|event| event.body))
    }

    /// Answers that have failed since then, the newest first.
    pub fn failures(&self, since: &str) -> Result<Vec<ChatEvent>> {
        // Numbers follow the time, and nothing is looked for in the years before.
        const LAST: i64 = 50_000;
        let sql = format!(
            "{EVENT} WHERE kind = 'turn' AND at >= ? AND seq > (SELECT coalesce(max(seq), 0) FROM event) - ?
            AND json_extract(body, '$.status') = 'failed' ORDER BY seq DESC LIMIT 200"
        );
        self.all(&sql, params![since, LAST], event)
    }

    // Settings

    pub fn settings(&self) -> Result<serde_json::Map<String, serde_json::Value>> {
        let read = |row: &Row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?));
        let all = self.all("SELECT name, value FROM setting ORDER BY name", [], read)?;
        Ok(all.into_iter().filter_map(|(name, value)| Some((name, serde_json::from_str(&value).ok()?))).collect())
    }

    /// `None` forgets it.
    pub fn set(&self, name: &str, value: Option<&serde_json::Value>) -> Result<()> {
        match value {
            Some(value) => {
                let sql = "INSERT OR REPLACE INTO setting(name, value) VALUES(?, ?)";
                self.db.execute(sql, [name, &value.to_string()])?
            }
            None => self.db.execute("DELETE FROM setting WHERE name = ?", [name])?,
        };
        Ok(())
    }

    /// The last event of every chat.
    pub fn heads(&self) -> Result<HashMap<String, i64>> {
        // Chat by chat this takes a jump each, and grouped all events would be gone through.
        let each = "SELECT id, ifnull((SELECT max(seq) FROM event WHERE event.chat = chat.id), 0) FROM chat";
        let mut heads = self.db.prepare_cached(each)?;
        let heads = heads.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(heads.collect::<rusqlite::Result<_>>()?)
    }

    /// What has happened in a chat after an event and a moment, so many at a time, without what makes it heavy: of an answer
    /// only its end, of an action only what it was.
    pub fn outline(&self, chat: &str, after: i64, since: &str, most: usize) -> Result<Vec<ChatEvent>> {
        let light = "CASE kind
            WHEN 'answer' THEN json_object('kind', kind, 'text', substr(body ->> 'text', -300))
            WHEN 'tool' THEN json_object('kind', kind, 'id', '', 'name', body ->> 'name', 'title', substr(body ->> 'title', 1, 300),
                'failed', json(iif(body ->> 'failed', 'true', 'false')))
            WHEN 'user' THEN body WHEN 'ask' THEN body WHEN 'turn' THEN body
            ELSE '{\"kind\":\"note\",\"text\":\"\"}' END";
        let sql = format!(
            "SELECT seq, chat, member, at, {light} FROM event WHERE chat = ? AND seq > ? AND at > ? ORDER BY seq LIMIT ?"
        );
        self.all(&sql, params![chat, after, since, most as i64], event)
    }

    /// A chat from its beginning, as the chronicle reads it: of an answer nothing, of an action only what it was, and what a commit
    /// has printed.
    pub fn story(&self, chat: &str) -> Result<Vec<ChatEvent>> {
        let light = "CASE
            WHEN kind IN ('user', 'relay', 'turn', 'ask_done') THEN body
            WHEN kind = 'tool' AND coalesce(body ->> 'whole', body ->> 'title') LIKE '%commit%' THEN body
            WHEN kind = 'tool' THEN json_object('kind', kind, 'id', '', 'name', body ->> 'name', 'title', '',
                'failed', json(iif(body ->> 'failed', 'true', 'false')))
            ELSE '{\"kind\":\"note\",\"text\":\"\"}' END";
        self.all(
            &format!("SELECT seq, chat, member, at, {light} FROM event WHERE chat = ? ORDER BY seq"),
            [chat],
            event,
        )
    }

    /// For good.
    pub fn erase_chat(&mut self, id: &str) -> Result<()> {
        let change = self.db.transaction()?;
        // What was put aside goes with it.
        change.execute("UPDATE event SET chat = ?1 WHERE chat IN (SELECT id FROM way WHERE chat = ?1)", [id])?;
        change.execute("DELETE FROM words WHERE rowid IN (SELECT seq FROM event WHERE chat = ?)", [id])?;
        change.execute("DELETE FROM turn WHERE seq IN (SELECT seq FROM event WHERE chat = ?)", [id])?;
        // What is noted under the names of its members: where their conversations lie on the disk is among it.
        for about in [&draft_of(""), &gone_on_of(""), crate::sessions::TERMINAL, crate::sessions::RETOLD] {
            change
                .execute("DELETE FROM own WHERE name IN (SELECT ?2 || id FROM member WHERE chat = ?1)", [id, about])?;
        }
        for table in ["event", "member", "repeat", "line", "way"] {
            change.execute(&format!("DELETE FROM {table} WHERE chat = ?"), [id])?;
        }
        change.execute("DELETE FROM digest WHERE project = ?", [id])?;
        change.execute("DELETE FROM chat WHERE id = ?", [id])?;
        change.commit()?;
        self.owed.borrow_mut().retain(|event| event.chat_id != id);
        Ok(())
    }

    /// What was said and has all of these words in it, the newest first: in one chat, or in all of them without the trash.
    pub fn find(&self, words: &[String], chat: Option<&str>, most: usize) -> Result<Vec<ChatEvent>> {
        // The index knows pieces of three letters. Shorter words are looked for in what the longer ones have found.
        let long: Vec<String> = words
            .iter()
            .filter(|word| word.chars().count() >= 3)
            .map(|word| format!("\"{}\"", word.replace('"', "\"\"")))
            .collect();
        let columns = "SELECT e.seq, e.chat, e.member, e.at, e.kind, e.body FROM";
        let here = match chat {
            Some(_) => "WHERE e.chat = ?1",
            None => "JOIN chat c ON c.id = e.chat WHERE c.deleted IS NULL AND ?1 IS NULL",
        };
        let said = "AND e.kind IN ('user', 'answer')";
        if long.is_empty() {
            let sql = format!("{columns} event e {here} {said} ORDER BY e.seq DESC LIMIT ?2");
            return self.all(&sql, params![chat, most as i64], found);
        }
        let sql = format!(
            "{columns} words w JOIN event e ON e.seq = w.rowid {here} {said} AND words MATCH ?3
             ORDER BY w.rowid DESC LIMIT ?2"
        );
        self.all(&sql, params![chat, most as i64, long.join(" AND ")], found)
    }

    pub fn set_check(&self, id: &str, check: Option<&Check>) -> Result<()> {
        let sql = "UPDATE chat SET checked_by = ?, rounds = coalesce(?, rounds) WHERE id = ?";
        self.db.execute(sql, params![check.map(|check| &check.by), check.map(|check| check.rounds), id])?;
        Ok(())
    }

    pub fn set_stage(&self, id: &str, stage: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE chat SET stage = ? WHERE id = ?", params![stage, id])?;
        Ok(())
    }

    // Parts

    pub fn roles(&self) -> Result<Vec<Role>> {
        self.all("SELECT id, name, words, mode FROM role ORDER BY place", [], role)
    }

    pub fn role(&self, id: &str) -> Result<Option<Role>> {
        Ok(self.one("SELECT id, name, words, mode FROM role WHERE id = ?", [id], role).optional()?)
    }

    pub fn keep_role(&self, role: &Role) -> Result<()> {
        let sql = "INSERT INTO role(id, name, words, mode) VALUES(?1, ?2, ?3, ?4)
            ON CONFLICT(id) DO UPDATE SET name = ?2, words = ?3, mode = ?4";
        self.db.execute(sql, params![role.id, role.name, role.words, role.mode.as_ref().map(text_of)])?;
        Ok(())
    }

    pub fn drop_role(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE member SET role = NULL WHERE role = ?", [id])?;
        self.db.execute("DELETE FROM role WHERE id = ?", [id])?;
        Ok(())
    }

    // Repeats

    pub fn repeats(&self) -> Result<Vec<Repeat>> {
        let bodies = self.all("SELECT body FROM repeat ORDER BY rowid", [], |row| row.get::<_, String>(0))?;
        Ok(bodies.into_iter().filter_map(|body| serde_json::from_str(&body).ok()).collect())
    }

    pub fn keep_repeat(&self, repeat: &Repeat) -> Result<()> {
        let sql =
            "INSERT INTO repeat(id, chat, body) VALUES(?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET chat = ?2, body = ?3";
        self.db.execute(sql, params![repeat.id, repeat.chat_id, serde_json::to_string(repeat)?])?;
        Ok(())
    }

    pub fn drop_repeat(&self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM repeat WHERE id = ?", [id])?;
        Ok(())
    }

    pub fn change_chat(&self, id: &str, title: Option<&str>, archived: Option<bool>) -> Result<()> {
        let sql = "UPDATE chat SET title = coalesce(?, title), archived = coalesce(?, archived) WHERE id = ?";
        self.db.execute(sql, params![title, archived, id])?;
        Ok(())
    }

    // Members

    pub fn members(&self, chat: &str) -> Result<Vec<MemberRow>> {
        let found = self.all(&format!("{MEMBER} WHERE chat = ? AND gone = 0 ORDER BY place"), [chat], member)?;
        Ok(found.into_iter().map(|row| self.as_it_is(row)).collect())
    }

    /// Also the ones that have left: what they said stays, and it needs a name.
    pub fn everybody(&self, chat: &str) -> Result<Vec<MemberRow>> {
        let found = self.all(&format!("{MEMBER} WHERE chat = ? ORDER BY place"), [chat], member)?;
        Ok(found.into_iter().map(|row| self.as_it_is(row)).collect())
    }

    pub fn member(&self, id: &str) -> Result<Option<MemberRow>> {
        let found = self.one(&format!("{MEMBER} WHERE id = ? AND gone = 0"), [id], member).optional()?;
        Ok(found.map(|row| self.as_it_is(row)))
    }

    /// Whoever has finished is not busy, also while that cannot be written down.
    fn as_it_is(&self, row: MemberRow) -> MemberRow {
        MemberRow { busy: row.busy && !self.rested.borrow().contains(&row.id), ..row }
    }

    /// Also of somebody who has left it.
    pub fn chat_of(&self, member: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT chat FROM member WHERE id = ?", [member], |row| row.get(0)).optional()?)
    }

    pub fn unfinished(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE busy = 1"), [], member)
    }

    /// What the person has said since then in any chat that was not thrown away, the latest first.
    pub fn said_since(&self, since: &str, most: usize) -> Result<Vec<Body>> {
        let sql = "SELECT e.body FROM event e JOIN chat c ON c.id = e.chat
            WHERE e.kind = 'user' AND e.at >= ? AND c.deleted IS NULL ORDER BY e.seq DESC LIMIT ?";
        let said = self.all(sql, params![since, most as i64], |row| row.get::<_, String>(0))?;
        Ok(said.iter().filter_map(|body| serde_json::from_str(body).ok()).collect())
    }

    /// Whose program answers for a member, also for those who have left.
    pub fn providers(&self) -> Result<std::collections::HashMap<String, crate::provider::Provider>> {
        let all = self.all("SELECT id, account FROM member", [], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?;
        Ok(all.into_iter().filter_map(|(id, account)| Some((id, AccountRef::parse(&account).ok()?.provider))).collect())
    }

    pub fn everyone(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE gone = 0"), [], member)
    }

    pub fn uses(&self, account: &AccountRef) -> Result<i64> {
        let sql = "SELECT count(*) FROM member WHERE account = ? AND gone = 0 AND busy = 1";
        Ok(self.one(sql, [account.id()], |row| row.get(0))?)
    }

    pub fn add_member(
        &self,
        id: &str,
        chat: &str,
        account: &AccountRef,
        model: Option<&str>,
        mode: Mode,
        seen: i64,
    ) -> Result<()> {
        self.db.execute(
            "INSERT INTO member(id, chat, account, model, mode, seen, after_plan) VALUES(?, ?, ?, ?, ?, ?, ?)",
            // Somebody who begins with a plan and approves it wants it done.
            params![id, chat, account.id(), model, text_of(&mode), seen, text_of(&Mode::Auto)],
        )?;
        Ok(())
    }

    pub fn set_settings(&self, id: &str, model: Option<&str>, mode: Mode) -> Result<()> {
        let sql = "UPDATE member SET model = ?1, mode = ?2,
            after_plan = CASE WHEN ?2 = 'plan' AND mode != 'plan' THEN mode ELSE after_plan END WHERE id = ?3";
        self.db.execute(sql, params![model, text_of(&mode), id])?;
        Ok(())
    }

    pub fn set_session(&self, id: &str, session: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET session = ? WHERE id = ?", params![session, id])?;
        Ok(())
    }

    /// `told`: with this message the conversation knows everything before it, and this about its part. Without it the
    /// message was only a command, and the rest is told with the next one.
    pub fn begin(&self, id: &str, seen: i64, told: Option<&Option<String>>) -> Result<()> {
        self.write_owed()?;
        let sql = "UPDATE member SET busy = 1, told = CASE WHEN ?3 THEN max(seen, ?2) ELSE coalesce(told, seen) END,
            role_told = CASE WHEN ?3 THEN ?4 ELSE role_told END, back = CASE WHEN ?3 THEN NULL ELSE back END,
            seen = max(seen, ?2) WHERE id = ?1";
        self.db.execute(sql, params![id, seen, told.is_some(), told.and_then(Option::as_ref)])?;
        Ok(())
    }

    pub fn set_role(&self, id: &str, role: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET role = ? WHERE id = ?", params![role, id])?;
        Ok(())
    }

    pub fn set_busy(&self, id: &str, busy: bool) -> Result<()> {
        self.db.execute("UPDATE member SET busy = ? WHERE id = ?", params![busy, id])?;
        Ok(())
    }

    /// Its answer is over, whether that can be written down now or later.
    pub fn rest(&self, id: &str) {
        if self.set_busy(id, false).is_err() {
            self.rested.borrow_mut().insert(id.to_owned());
        }
    }

    pub fn remove_member(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE member SET gone = 1, busy = 0 WHERE id = ?", [id])?;
        Ok(())
    }

    // Events

    /// For what a person does. Without room on the disk it is refused.
    pub fn add_event(&self, chat: &str, member: Option<&str>, body: &Body) -> Result<ChatEvent> {
        self.write_owed()?;
        let at = now();
        let seq = self.write_event(None, chat, member, &at, body)?;
        Ok(ChatEvent { seq, chat_id: chat.into(), member_id: member.map(str::to_owned), at, body: body.clone() })
    }

    /// For what an agent has said and done, which nobody can say again. Without room on the disk it waits in memory with the
    /// number that it will have, everybody sees it already, and nothing else is written before it.
    pub fn keep_event(&self, chat: &str, member: Option<&str>, body: &Body) -> ChatEvent {
        self.add_event(chat, member, body).unwrap_or_else(|problem| {
            note!("an event waits to be stored: {problem:#}");
            let (chat_id, member_id) = (chat.to_owned(), member.map(str::to_owned));
            let event = ChatEvent { seq: self.next_seq(), chat_id, member_id, at: now(), body: body.clone() };
            self.owed.borrow_mut().push(event.clone());
            event
        })
    }

    fn next_seq(&self) -> i64 {
        // Numbers of what was erased are not given out again.
        let given = self.one("SELECT seq FROM sqlite_sequence WHERE name = 'event'", [], |row| row.get(0));
        self.owed.borrow().last().map_or(given.unwrap_or(0), |last| last.seq) + 1
    }

    /// Writes down what had to wait. An error says that there is still no room.
    pub fn write_owed(&self) -> Result<()> {
        if self.owed.borrow().is_empty() && self.rested.borrow().is_empty() {
            return Ok(());
        }
        loop {
            let Some(event) = self.owed.borrow().first().cloned() else { break };
            let ChatEvent { seq, chat_id, member_id, at, body } = &event;
            self.write_event(Some(*seq), chat_id, member_id.as_deref(), at, body)?;
            self.owed.borrow_mut().remove(0);
        }
        let rested: Vec<String> = self.rested.borrow().iter().cloned().collect();
        for id in rested {
            self.set_busy(&id, false)?;
            self.rested.borrow_mut().remove(&id);
        }
        Ok(())
    }

    /// For somebody else who writes into the same file.
    pub fn waits(&self, how_long: Duration) -> Result<()> {
        Ok(self.db.busy_timeout(how_long)?)
    }

    /// How much waits to be written down.
    pub fn owes(&self) -> usize {
        self.owed.borrow().len()
    }

    /// `seq`: the number that was promised, or the next one.
    fn write_event(&self, seq: Option<i64>, chat: &str, member: Option<&str>, at: &str, body: &Body) -> Result<i64> {
        let value = serde_json::to_value(body)?;
        let kind = value["kind"].as_str().unwrap_or_default();
        // On a full disk a message that was refused must not be there all the same.
        self.whole(|| {
            self.db.execute(
                "INSERT INTO event(seq, chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?, ?)",
                params![seq, chat, member, at, kind, value.to_string()],
            )?;
            let seq = self.db.last_insert_rowid();
            if let Some(text) = words_of(body) {
                self.db.execute(INDEX, params![seq, fold(text), chat])?;
            }
            self.db.execute("UPDATE chat SET updated = ? WHERE id = ?", [at, chat])?;
            Ok(seq)
        })
    }

    /// Those that wait to be written down come after all others.
    fn with_owed(&self, mut found: Vec<ChatEvent>, belongs: impl Fn(&ChatEvent) -> bool) -> Vec<ChatEvent> {
        found.extend(self.owed.borrow().iter().filter(|event| belongs(event)).cloned());
        found
    }

    // Drafts

    pub fn keep_draft(&self, member: &str, draft: &Draft) -> Result<()> {
        self.keep_own(&draft_of(member), &serde_json::to_vec(draft)?)
    }

    pub fn draft(&self, member: &str) -> Result<Option<Draft>> {
        Ok(self.own(&draft_of(member))?.and_then(|kept| serde_json::from_slice(&kept).ok()))
    }

    /// The answer to this message has gone on by itself once. Whatever brings the app down is not to do so again and again.
    pub fn note_gone_on(&self, member: &str, seq: i64) -> Result<()> {
        self.keep_own(&gone_on_of(member), seq.to_string().as_bytes())
    }

    pub fn has_gone_on(&self, member: &str, seq: i64) -> Result<bool> {
        Ok(self.own(&gone_on_of(member))?.is_some_and(|kept| kept == seq.to_string().as_bytes()))
    }

    pub fn drop_draft(&self, member: &str) -> Result<()> {
        self.forget_own(&draft_of(member))
    }

    pub fn import(&self, from: &Imported) -> Result<Vec<ChatEvent>> {
        self.write_owed()?;
        self.all_or_nothing(|| self.write_down(from))
    }

    fn write_down(&self, from: &Imported) -> Result<Vec<ChatEvent>> {
        let Imported { chat, member, at: last, said, is_first } = from;
        let mut events = Vec::new();
        for (at, body) in *said {
            let at = if at.is_empty() { last } else { at.as_str() };
            let mut body = body.clone();
            let is_of_the_person = matches!(body, Body::User { .. });
            if let Body::User { to, .. } = &mut body {
                *to = vec![(*member).to_owned()];
            }
            let value = serde_json::to_value(&body)?;
            let kind = value["kind"].as_str().unwrap_or_default();
            let member_id = (!is_of_the_person).then(|| (*member).to_owned());
            let sql = "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)";
            self.db.prepare_cached(sql)?.execute(params![chat, member_id, at, kind, value.to_string()])?;
            let seq = self.db.last_insert_rowid();
            if let Some(text) = words_of(&body) {
                self.db.prepare_cached(INDEX)?.execute(params![seq, fold(text), chat])?;
            }
            events.push(ChatEvent { seq, chat_id: (*chat).to_owned(), member_id, at: at.to_owned(), body });
        }
        // Together with the words: without it the old messages in them would wait for an answer once more.
        if let Some(ChatEvent { seq, .. }) = events.last() {
            if *is_first { self.knows(member, *seq)? } else { self.pass(member, *seq)? }
        }
        let first = said.first().map(|(at, _)| at.as_str()).filter(|at| !at.is_empty()).unwrap_or(last);
        if !last.is_empty() {
            if *is_first {
                self.db.execute("UPDATE chat SET created = ? WHERE id = ?", [first, chat])?;
            }
            // Something else may have been said here since then.
            let sql = "UPDATE chat SET updated = CASE WHEN ?1 THEN ?2 ELSE max(updated, ?2) END WHERE id = ?3";
            self.db.execute(sql, params![is_first, last, chat])?;
        }
        Ok(events)
    }

    /// The messages of a chat and the actions of one of its members, with their numbers and moments.
    pub fn told(&self, chat: &str, member: &str) -> Result<Vec<(i64, String, Body)>> {
        let sql = "SELECT seq, at, body FROM event WHERE chat = ? AND (kind = 'user' OR kind = 'tool' AND member = ?) ORDER BY seq";
        let stored: Vec<(i64, String, String)> =
            self.all(sql, [chat, member], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let read = |(seq, at, body): (i64, String, String)| Some((seq, at, serde_json::from_str::<Body>(&body).ok()?));
        Ok(stored.into_iter().filter_map(read).collect())
    }

    /// Something more is known now about what was written down with these numbers.
    pub fn retell(&self, better: &[(i64, Body)]) -> Result<()> {
        for (seq, body) in better {
            let body = serde_json::to_string(body)?;
            self.db.prepare_cached("UPDATE event SET body = ? WHERE seq = ?")?.execute(params![body, seq])?;
        }
        Ok(())
    }

    /// Changes something: all of it is in the file afterwards, or nothing, and only then everybody hears of it. One may be inside of another, and then the
    /// outer one decides. What must not be lost whatever comes (`keep_event`, `rest`) is not said in here.
    pub fn write<T>(&self, act: impl FnOnce(&Writing) -> Result<T>) -> Result<T> {
        let before = self.in_memory();
        let done = self.whole(|| act(&Writing(self)));
        if done.is_err() {
            self.is_again(before);
        } else if self.db.is_autocommit() {
            let told = self.told.take();
            if let Some(listeners) = &self.listeners {
                told.into_iter().for_each(|push| listeners.tell(push));
            }
        }
        done
    }

    /// What waits here for the file or for its listeners.
    fn in_memory(&self) -> (Vec<ChatEvent>, HashSet<String>, usize) {
        (self.owed.borrow().clone(), self.rested.borrow().clone(), self.told.borrow().len())
    }

    /// What was written goes back. What had waited for room and was written on the way has to wait again, and nobody hears of the rest.
    fn is_again(&self, (owed, rested, told): (Vec<ChatEvent>, HashSet<String>, usize)) {
        (*self.owed.borrow_mut(), *self.rested.borrow_mut()) = (owed, rested);
        self.told.borrow_mut().truncate(told);
    }

    /// The same without the door, for what has not come through it yet.
    pub fn all_or_nothing<T>(&self, write: impl FnOnce() -> Result<T>) -> Result<T> {
        self.write_owed()?;
        self.write(|_| write())
    }

    fn whole<T>(&self, write: impl FnOnce() -> Result<T>) -> Result<T> {
        self.db.execute_batch("SAVEPOINT whole")?;
        let done = write().and_then(|done| Ok(self.db.execute_batch("RELEASE whole").map(|()| done)?));
        if done.is_err() {
            self.go_back_to("whole");
        }
        done
    }

    /// What counts for whoever hears of it is why it was not done, and not how this has gone.
    fn go_back_to(&self, name: &str) {
        let is_back = self.db.execute_batch(&format!("ROLLBACK TO {name}; RELEASE {name}")).is_ok();
        // Without any room on the disk SQLite takes back everything by itself, and then it knows no such name. After a large write it
        // may leave a transaction open with that. Nobody would ever end it, and whatever is said later would be on the pages and in no
        // file, until the app ends and it is gone.
        if !is_back && !self.db.is_autocommit() {
            let _ = self.db.execute_batch("ROLLBACK");
        }
    }

    /// These messages are not for this member any more: its conversation knows them. What the others have said meanwhile it
    /// still has to be told.
    pub fn pass(&self, member: &str, seq: i64) -> Result<()> {
        let sql = "UPDATE member SET told = coalesce(told, seen), seen = max(seen, ?) WHERE id = ?";
        self.db.execute(sql, params![seq, member])?;
        Ok(())
    }

    /// The number of the last event in a chat.
    pub fn last_of(&self, chat: &str) -> Result<i64> {
        let sql = "SELECT coalesce(max(seq), 0) FROM event WHERE chat = ?";
        Ok(self.one(sql, [chat], |row| row.get(0))?)
    }

    /// The conversation of this member knows everything up to here.
    pub fn knows(&self, member: &str, seq: i64) -> Result<()> {
        self.db.execute("UPDATE member SET seen = ?1, told = ?1 WHERE id = ?2", params![seq, member])?;
        Ok(())
    }

    /// The chats that are not thrown away and have a member in one of these two conversations.
    pub fn chats_with(&self, sessions: &[&str; 2]) -> Result<Vec<String>> {
        let sql = "SELECT DISTINCT chat FROM member JOIN chat ON chat.id = member.chat
            WHERE member.session IN (?, ?) AND member.gone = 0 AND chat.deleted IS NULL";
        self.all(sql, sessions, |row| row.get(0))
    }

    /// Somebody goes on in this very conversation.
    pub fn is_used(&self, session: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM member WHERE session = ?1 AND gone = 0) OR EXISTS(SELECT 1 FROM turn WHERE session = ?1)";
        Ok(self.one(sql, [session], |row| row.get(0))?)
    }

    /// Every conversation that somebody here goes on with, or could go back to.
    pub fn sessions(&self) -> Result<HashSet<String>> {
        let sql = "SELECT session FROM member WHERE session IS NOT NULL UNION SELECT session FROM turn";
        Ok(self.all(sql, [], |row| row.get(0))?.into_iter().collect())
    }

    /// What was written lately is put in its place. After very much of it at once everything is read slowly until then.
    pub fn settle(&self) -> Result<()> {
        Ok(self.one("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?)
    }

    pub fn last_seq(&self) -> Result<i64> {
        let last = self.one("SELECT coalesce(max(seq), 0) FROM event", [], |row| row.get(0))?;
        Ok(self.owed.borrow().last().map_or(last, |owed| owed.seq))
    }

    /// `None`: there are more of them than `most`, or they have more `bytes` than anybody wants to read one after another.
    pub fn events_after(&self, seq: i64, most: usize, bytes: usize) -> Result<Option<Vec<ChatEvent>>> {
        let mut query = self.db.prepare_cached(&missed())?;
        let mut rows = query.query(params![seq, most as i64 + 1])?;
        let (mut found, mut size) = (Vec::new(), 0);
        while let Some(row) = rows.next()? {
            size += row.get_ref(4)?.as_bytes().unwrap_or_default().len();
            if found.len() == most || size > bytes {
                return Ok(None);
            }
            found.push(event(row)?);
        }
        Ok(Some(self.with_owed(found, |owed| owed.seq > seq)))
    }

    pub fn page(&self, chat: &str, before: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq < ? ORDER BY seq DESC LIMIT ?");
        let mut found = self.all(&sql, params![chat, before, most as i64], event)?;
        found.reverse();
        let mut found = self.with_owed(found, |owed| owed.chat_id == chat && owed.seq < before);
        Ok(found.split_off(found.len().saturating_sub(most)))
    }

    /// The first events of a chat after this one.
    pub fn next(&self, chat: &str, after: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq > ? ORDER BY seq LIMIT ?");
        let found = self.all(&sql, params![chat, after, most as i64], event)?;
        let mut found = self.with_owed(found, |owed| owed.chat_id == chat && owed.seq > after);
        found.truncate(most);
        Ok(found)
    }

    pub fn between(&self, chat: &str, after: i64, before: i64) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq > ? AND seq < ? ORDER BY seq");
        let found = self.all(&sql, params![chat, after, before], event)?;
        Ok(self.with_owed(found, |owed| owed.chat_id == chat && owed.seq > after && owed.seq < before))
    }

    /// These events of a chat, as far as they are there, also those that were put aside.
    pub fn these(&self, chat: &str, seqs: &[i64]) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE {} AND seq = ?2", self.with_ways(chat)?);
        let mut found = Vec::new();
        for seq in seqs {
            found.extend(self.all(&sql, params![chat, seq], event)?);
        }
        Ok(found)
    }

    /// Everything that was ever said and done in a chat after an event, also what was put aside. What is done to the files stays.
    pub fn ever_after(&self, chat: &str, seq: i64) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE {} AND seq > ?2 ORDER BY seq", self.with_ways(chat)?);
        self.all(&sql, params![chat, seq], event)
    }

    /// Which events are those of a chat together with everything that was put aside in it. Asked in this way they come out of
    /// two places and have to be put in order first, so only where there is something.
    fn with_ways(&self, chat: &str) -> Result<&'static str> {
        let sql = "SELECT EXISTS(SELECT 1 FROM way WHERE chat = ?)";
        let has_some: bool = self.one(sql, [chat], |row| row.get(0))?;
        Ok(if has_some { "chat IN (SELECT ?1 UNION ALL SELECT id FROM way WHERE chat = ?1)" } else { "chat = ?1" })
    }

    /// Events of a chat that have these letters in them, the newest first, also those that were put aside.
    pub fn with_words(&self, chat: &str, words: &str, after: i64) -> Result<Vec<ChatEvent>> {
        let here = self.with_ways(chat)?;
        let sql = format!("{EVENT} WHERE {here} AND seq > ?2 AND instr(body, ?3) > 0 ORDER BY seq DESC LIMIT 1000");
        self.all(&sql, params![chat, after, as_stored(words)?], event)
    }

    /// The same for any of these words, and only as far back as it goes at once. What programs have done and printed can be as long
    /// as it likes: of that nothing is looked through before `near`.
    pub fn with_any(&self, chat: &str, words: &[String], after: i64, near: i64) -> Result<Vec<ChatEvent>> {
        /// In bytes.
        const MOST: usize = 8_000_000;
        let here = self.with_ways(chat)?;
        let sql = format!("{EVENT} WHERE {here} AND seq > ?2 AND (kind <> 'tool' OR seq > ?3) ORDER BY seq DESC");
        let words = words.iter().map(|words| as_stored(words)).collect::<Result<Vec<_>>>()?;
        let finders: Vec<_> = words.iter().map(memchr::memmem::Finder::new).collect();
        let mut query = self.db.prepare_cached(&sql)?;
        let mut rows = query.query(params![chat, after, near])?;
        let (mut found, mut read) = (Vec::new(), 0);
        while read < MOST
            && let Some(row) = rows.next()?
        {
            let body = row.get_ref(4)?.as_bytes().unwrap_or_default();
            read += body.len();
            if finders.iter().any(|finder| finder.find(body).is_some()) {
                found.push(event(row)?);
            }
        }
        Ok(found)
    }

    /// What has come into a chat after an event, the oldest first.
    pub fn after(&self, chat: &str, seq: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq > ? ORDER BY seq LIMIT ?");
        self.all(&sql, params![chat, seq, most as i64], event)
    }

    /// Actions with one of these names in a chat, after an event.
    pub fn edits(&self, chat: &str, after: i64, names: &[&str; 4]) -> Result<Vec<ChatEvent>> {
        // The name stands at the beginning. What a command has printed can be long, and there may be thousands of them.
        let sql = format!(
            "{EVENT} WHERE chat = ?1 AND seq > ?2 AND kind = 'tool' AND (instr(substr(body, 1, 400), ?3) > 0
            OR instr(substr(body, 1, 400), ?4) > 0 OR instr(substr(body, 1, 400), ?5) > 0
            OR instr(substr(body, 1, 400), ?6) > 0) ORDER BY seq"
        );
        let [first, second, third, fourth] = names.map(|name| format!("\"name\":\"{name}\""));
        self.all(&sql, params![chat, after, first, second, third, fourth], event)
    }

    /// The latest things that were done in a chat with one of these names, and what the person has said there, the latest first.
    pub fn deeds(&self, chat: &str, names: &[&str], most: usize) -> Result<Vec<Deed>> {
        // What a command has printed stays where it is: there can be thousands of them, each with a book behind it.
        let sql = "SELECT json_extract(body, '$.name'), coalesce(json_extract(body, '$.title'), json_extract(body, '$.text'), '')
            FROM event WHERE chat = ?1 AND (kind = 'user' OR kind = 'tool' AND NOT json_extract(body, '$.failed')
                AND json_extract(body, '$.name') IN (SELECT value FROM json_each(?2)))
            ORDER BY seq DESC LIMIT ?3";
        let names = serde_json::to_string(names)?;
        self.all(sql, params![chat, names, most as i64], |row| Ok(Deed { name: row.get(0)?, about: row.get(1)? }))
    }

    /// The same in all chats of a project, also what was put aside in them: the files are as they were left.
    pub fn edits_in(&self, project: &str, after: i64, names: &[&str; 4]) -> Result<Vec<ChatEvent>> {
        let sql = "SELECT seq, coalesce((SELECT chat FROM way WHERE id = event.chat), chat), member, at, body FROM event
            WHERE chat IN (SELECT id FROM chat WHERE project = ?1
                UNION ALL SELECT way.id FROM way JOIN chat ON chat.id = way.chat WHERE chat.project = ?1)
            AND seq > ?2 AND kind = 'tool' AND (instr(substr(body, 1, 400), ?3) > 0 OR instr(substr(body, 1, 400), ?4) > 0
            OR instr(substr(body, 1, 400), ?5) > 0 OR instr(substr(body, 1, 400), ?6) > 0) ORDER BY seq";
        let [first, second, third, fourth] = names.map(|name| format!("\"name\":\"{name}\""));
        self.all(sql, params![project, after, first, second, third, fourth], event)
    }

    // Going back

    /// Where the conversation of a member stands at an event of it, as far as its program has said it. `seq` may be a number that
    /// was only promised: the event itself waits for room on the disk.
    pub fn keep_place(&self, member: &MemberRow, seq: i64, place: Option<&str>) -> Result<()> {
        let MemberRow { id, session: Some(session), seen, told, role_told, .. } = member else { return Ok(()) };
        let sql = "INSERT OR REPLACE INTO turn(seq, member, session, place, seen, told, role_told) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![seq, id, session, place, seen, told, role_told])?;
        Ok(())
    }

    /// This event only says that a message will not be answered any more. The conversation knows nothing of that one.
    pub fn keep_place_as_it_was(&self, member: &MemberRow, seq: i64) -> Result<()> {
        let sql = "SELECT place FROM turn WHERE member = ? AND session = ? ORDER BY seq DESC LIMIT 1";
        let place: Option<Option<String>> =
            self.one(sql, params![member.id, member.session], |row| row.get(0)).optional()?;
        self.keep_place(member, seq, place.flatten().as_deref())
    }

    /// Every conversation that a member goes on with, or could go back to.
    pub fn conversations(&self, member: &str) -> Result<Vec<String>> {
        let sql = "SELECT session FROM member WHERE id = ?1 AND session IS NOT NULL UNION SELECT session FROM turn WHERE member = ?1";
        self.all(sql, [member], |row| row.get(0))
    }

    /// Whether a member has answered something in this conversation after an event.
    pub fn has_answered_in(&self, member: &str, session: &str, seq: i64) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM turn WHERE session = ? AND member = ? AND seq > ?)";
        Ok(self.one(sql, params![session, member, seq], |row| row.get(0))?)
    }

    /// What the conversation of a member knew at an event of it. Its session is a copy that ends there.
    pub fn knew(&self, seq: i64) -> Result<Option<Knows>> {
        let sql = "SELECT session, place, seen, told, role_told FROM turn WHERE seq = ? AND place IS NOT NULL";
        let read = |row: &Row| {
            let (session, place): (String, String) = (row.get(0)?, row.get(1)?);
            let session = Some(crate::sessions::copy_up_to(&session, &place));
            Ok(Knows { session, seen: row.get(2)?, told: row.get(3)?, role_told: row.get(4)?, mark: None })
        };
        Ok(self.one(sql, [seq], read).optional()?)
    }

    pub fn set_knows(&self, member: &str, knows: &Knows) -> Result<()> {
        let sql = "UPDATE member SET session = ?, seen = ?, told = ?, role_told = ? WHERE id = ?";
        self.db.execute(sql, params![knows.session, knows.seen, knows.told, knows.role_told, member])?;
        Ok(())
    }

    pub fn set_back(&self, member: &str, back: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET back = ? WHERE id = ?", params![back, member])?;
        Ok(())
    }

    /// A chat, or a way of it, without the words.
    pub fn lightly(&self, line: &str) -> Result<Vec<Light>> {
        let sql = "SELECT seq, member, kind, CASE WHEN kind IN ('user', 'relay') THEN json_extract(body, '$.to') END,
            CASE WHEN kind = 'read' THEN json_extract(body, '$.of') END, CASE WHEN kind = 'read' THEN json_extract(body, '$.during') END,
            at, CASE WHEN kind = 'turn' THEN json_extract(body, '$.status') = 'stopped' ELSE 0 END
            FROM event WHERE chat = ? ORDER BY seq";
        self.all(sql, [line], |row| {
            let to: Option<String> = row.get(3)?;
            let to = to.and_then(|to| serde_json::from_str(&to).ok()).unwrap_or_default();
            let (seq, member, kind) = (row.get(0)?, row.get(1)?, row.get(2)?);
            let (of, during, at, is_stopped) = (row.get(4)?, row.get(5)?, row.get(6)?, row.get(7)?);
            Ok(Light { seq, at, member, kind, is_stopped, to, of, during })
        })
    }

    /// Whether this event belongs to the chat of this member as it is now.
    pub fn is_heard_by(&self, member: &str, seq: i64) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM event e JOIN member m ON m.chat = e.chat WHERE e.seq = ? AND m.id = ?)";
        Ok(self.one(sql, params![seq, member], |row| row.get(0))?)
    }

    pub fn add_way(&self, way: &WayRow, seqs: &[i64]) -> Result<()> {
        let sql = "INSERT INTO way(id, chat, line, after, member, first, until, picks, knows)
            VALUES(?, ?, ?, ?, ?, ?, (SELECT coalesce(max(seq), 0) FROM event), ?, ?)";
        let (picks, knows) = (serde_json::to_string(&way.picks)?, serde_json::to_string(&way.knows)?);
        self.db.execute(sql, params![way.id, way.chat, way.line, way.after, way.member, way.first, picks, knows])?;
        let mut leave = self.db.prepare_cached("UPDATE event SET chat = ? WHERE seq = ? AND chat = ?")?;
        for seq in seqs {
            leave.execute(params![way.id, seq, way.chat])?;
        }
        Ok(())
    }

    /// What hangs at a message of this part goes along with it.
    pub fn take_along(&self, from: &str, to: &str, after: i64) -> Result<()> {
        self.db
            .execute("UPDATE way SET line = ? WHERE line = ? AND after >= ? AND id != ?1", params![to, from, after])?;
        Ok(())
    }

    /// Its events are those of the chat again, and it is no way beside it any more.
    pub fn bring_back(&self, way: &WayRow) -> Result<()> {
        self.db.execute("UPDATE event SET chat = ? WHERE chat = ?", [&way.chat, &way.id])?;
        self.db.execute("UPDATE way SET line = ? WHERE line = ?", [&way.line, &way.id])?;
        self.db.execute("DELETE FROM way WHERE id = ?", [&way.id])?;
        Ok(())
    }

    /// Those that hang at a line, in the order in which they were begun.
    pub fn ways(&self, line: &str) -> Result<Vec<WayRow>> {
        self.all(&format!("{WAY} WHERE line = ? ORDER BY first"), [line], way)
    }

    pub fn way(&self, id: &str) -> Result<Option<WayRow>> {
        Ok(self.one(&format!("{WAY} WHERE id = ?"), [id], way).optional()?)
    }

    /// Something before the end of the chat has become another one.
    pub fn turn(&self, chat: &str) -> Result<()> {
        self.db.execute("UPDATE chat SET turned = turned + 1 WHERE id = ?", [chat])?;
        Ok(())
    }

    /// The files that were changed in these ways, and whether commands were run there, which may have changed others.
    pub fn changed_in(&self, ways: &[String]) -> Result<(Vec<String>, bool)> {
        let (mut files, mut has_commands) = (Vec::new(), false);
        for way in ways {
            let sql = "SELECT body ->> 'name', body ->> 'title' FROM event WHERE chat = ? AND kind = 'tool'
                AND NOT body ->> 'failed' ORDER BY seq";
            for (name, title) in self.all(sql, [way], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))? {
                if crate::tools::WRITES.contains(&name.as_str()) {
                    files.extend(title.split(", ").map(str::to_owned));
                }
                has_commands |= crate::tools::COMMANDS.contains(&name.as_str());
            }
        }
        let mut known = HashSet::new();
        files.retain(|file| known.insert(file.clone()));
        Ok((files, has_commands))
    }

    /// The same question is asked somebody else too.
    pub fn ask_too(&self, seq: i64, member: &str) -> Result<()> {
        self.db
            .execute("UPDATE event SET body = json_insert(body, '$.to[#]', ?) WHERE seq = ?", params![member, seq])?;
        Ok(())
    }

    /// This chat begins with what another one had up to there.
    pub fn set_branch(&self, chat: &str, branch: &Branch) -> Result<()> {
        let sql = "UPDATE chat SET branch_of = ?, branch_at = ?, branch_end = ? WHERE id = ?";
        self.db.execute(sql, params![branch.chat_id, branch.seq, branch.end, chat])?;
        Ok(())
    }

    /// The same events in another chat, with their old times and new numbers, and with what the conversations knew at each.
    /// `members`: who says them there.
    pub fn copy_events(
        &self,
        chat: &str,
        events: &[ChatEvent],
        members: &HashMap<String, String>,
    ) -> Result<BTreeMap<i64, i64>> {
        let there = |id: &String| members.get(id).unwrap_or(id).clone();
        let mut seqs = BTreeMap::new();
        for event in events {
            let mut body = event.body.clone();
            match &mut body {
                Body::User { to, .. } => to.iter_mut().for_each(|id| *id = there(id)),
                Body::Relay { to, of, .. } => to.iter_mut().chain(of).for_each(|id| *id = there(id)),
                // The part before the colon leads an answer back to the member. Of the first chat nobody here means anybody.
                Body::Ask { id, .. } | Body::AskDone { id, .. } | Body::Refused { id, .. } => {
                    if let Some((member, rest)) = id.split_once(':') {
                        *id = format!("{}:{rest}", there(&member.to_owned()));
                    }
                }
                Body::Read { of, during } => match seqs.get(of) {
                    Some(new) => (*of, *during) = (*new, during.and_then(|seq| seqs.get(&seq).copied())),
                    // The message that was read here has not come along, so the answer ends here.
                    None => body = Body::Turn { status: TurnStatus::Done, problem: None },
                },
                // Only the first chat can undo it.
                Body::Returned { moment, undoes, .. } => (*moment, *undoes) = (None, None),
                _ => {}
            }
            let value = serde_json::to_value(&body)?;
            let kind = value["kind"].as_str().unwrap_or_default();
            self.db.execute(
                "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)",
                params![chat, event.member_id.as_ref().map(there), event.at, kind, value.to_string()],
            )?;
            let seq = self.db.last_insert_rowid();
            if let Some(text) = words_of(&body) {
                self.db.execute(INDEX, params![seq, fold(text), chat])?;
            }
            seqs.insert(event.seq, seq);
        }
        // Everything up to a number there is everything up to another one here.
        let here = |seq: i64| seqs.range(..=seq).next_back().map_or(0, |(_, new)| *new);
        for (old, new) in &seqs {
            let sql = "SELECT member, session, place, seen, told, role_told FROM turn WHERE seq = ?";
            type Turn = (String, String, Option<String>, i64, i64, Option<String>);
            let read = |row: &Row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?));
            let turn: Option<Turn> = self.one(sql, [old], read).optional()?;
            let Some((member, session, place, seen, told, role_told)) = turn else { continue };
            let sql =
                "INSERT INTO turn(seq, member, session, place, seen, told, role_told) VALUES(?, ?, ?, ?, ?, ?, ?)";
            self.db.execute(sql, params![new, there(&member), session, place, here(seen), here(told), role_told])?;
        }
        Ok(seqs)
    }

    /// Everything that was seen of a try is as it was before.
    pub fn as_if<T>(&self, act: impl FnOnce() -> Result<T>) -> Result<T> {
        self.db.execute_batch("SAVEPOINT try")?;
        let done = act();
        self.go_back_to("try");
        done
    }

    /// Messages that a member has not been given yet, oldest first.
    pub fn queue(&self, member: &MemberRow) -> Result<Vec<ChatEvent>> {
        let sql = format!(
            "{EVENT} WHERE chat = ? AND kind IN ('user', 'relay') AND seq > ? AND instr(body, ?) > 0 ORDER BY seq"
        );
        let found = self.all(&sql, params![member.chat, member.seen, member.id], event)?;
        if found.is_empty() {
            return Ok(found);
        }
        // Some it has read in the middle of an answer already.
        let read =
            "SELECT json_extract(body, '$.of') FROM event WHERE chat = ? AND seq > ? AND member = ? AND kind = 'read'";
        let read: Vec<i64> = self.all(read, params![member.chat, member.seen, member.id], |row| row.get(0))?;
        let is_to = |event: &ChatEvent| match &event.body {
            Body::User { to, .. } | Body::Relay { to, .. } => to.contains(&member.id) && !read.contains(&event.seq),
            _ => false,
        };
        Ok(found.into_iter().filter(is_to).collect())
    }

    /// The message that a member was given last.
    pub fn last_given(&self, member: &MemberRow) -> Result<Option<ChatEvent>> {
        let sql = format!(
            "{EVENT} WHERE chat = ? AND kind IN ('user', 'relay') AND seq <= ?
            AND EXISTS (SELECT 1 FROM json_each(body, '$.to') WHERE value = ?) ORDER BY seq DESC LIMIT 1"
        );
        Ok(self.one(&sql, params![member.chat, member.seen, member.id], event).optional()?)
    }

    /// Which message it was given before this one. Up to there its conversation has heard everything for certain.
    pub fn given_before(&self, member: &MemberRow, seq: i64) -> Result<i64> {
        let sql = "SELECT coalesce(max(seq), 0) FROM event WHERE chat = ? AND kind IN ('user', 'relay') AND seq < ?
            AND EXISTS (SELECT 1 FROM json_each(body, '$.to') WHERE value = ?)";
        Ok(self.one(sql, params![member.chat, seq, member.id], |row| row.get(0))?)
    }

    /// What a member has made of a message: whether it has said or done anything, and how its last answer ended.
    pub fn done_since(&self, member: &MemberRow, seq: i64) -> Result<(bool, Option<TurnStatus>)> {
        let mut has_begun = false;
        let mut end = None;
        for event in self.between(&member.chat, seq, i64::MAX)? {
            match event.body {
                _ if event.member_id.as_ref() != Some(&member.id) => {}
                Body::Answer { .. } | Body::Tool { .. } => has_begun = true,
                Body::Turn { status, .. } => end = Some(status),
                _ => {}
            }
        }
        Ok((has_begun, end))
    }

    /// Asks of a member that nobody has answered.
    pub fn open_asks(&self, member: &str) -> Result<Vec<OpenAsk>> {
        // With the end of an answer all of its asks are over, and before that there may be any number of them.
        let sql = format!(
            "{EVENT} WHERE chat = (SELECT chat FROM member WHERE id = ?1) AND member = ?1 AND kind IN ('ask', 'ask_done')
            AND seq > (SELECT coalesce(max(seq), 0) FROM event WHERE chat = (SELECT chat FROM member WHERE id = ?1)
            AND member = ?1 AND kind = 'turn') ORDER BY seq DESC"
        );
        let mut done = Vec::new();
        let mut open = Vec::new();
        for event in self.all(&sql, [member], event)? {
            match event.body {
                Body::AskDone { id, .. } => done.push(id),
                Body::Ask { id, always, .. } if !done.contains(&id) => open.push(OpenAsk { id, always }),
                _ => {}
            }
        }
        Ok(open)
    }

    /// Something that a member of this chat was refused, as long as nobody has allowed it since.
    pub fn refusal(&self, chat: &str, id: &str) -> Result<Option<Body>> {
        let sql = format!(
            "{EVENT} WHERE chat = ?1 AND kind = 'refused' AND body ->> 'id' = ?2 AND NOT EXISTS (SELECT 1 FROM event done
            WHERE done.chat = ?1 AND done.kind = 'ask_done' AND done.body ->> 'id' = ?2)"
        );
        let found = self.one(&sql, params![chat, id], event).optional()?;
        Ok(found.map(|event| event.body))
    }

    // Limits

    /// Keeps how much was spent, for the picture of it. Not every answer: a point when it has changed, or twice an hour.
    pub fn note_spent(&self, account: &str, key: &str, used: f64, resets: Option<&str>) -> Result<()> {
        let sql = "SELECT used, at FROM spent WHERE account = ? AND key = ? ORDER BY at DESC LIMIT 1";
        let last: Option<(f64, i64)> =
            self.one(sql, [account, key], |row| Ok((row.get(0)?, row.get(1)?))).optional()?;
        if last.is_some_and(|(before, at)| (before - used).abs() < 1.0 && seconds() - at < 30 * 60) {
            return Ok(());
        }
        let sql = "INSERT INTO spent(account, key, used, resets, at) VALUES(?, ?, ?, ?, ?)";
        self.db.execute(sql, params![account, key, used, resets, seconds()])?;
        self.db.execute("DELETE FROM spent WHERE at < ?", [seconds() - 90 * 24 * 3600])?;
        Ok(())
    }

    /// How every window of every account has filled since then: account, window, moment, percent.
    pub fn spent(&self, since: i64) -> Result<Vec<(String, String, i64, f64)>> {
        self.all("SELECT account, key, at, used FROM spent WHERE at >= ? ORDER BY account, key, at", [since], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
    }

    // Requests that must not be done twice

    pub fn recall(&self, key: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT answer FROM done WHERE key = ?", [key], |row| row.get(0)).optional()?)
    }

    pub fn remember(&self, key: &str, answer: &str) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO done(key, answer, at) VALUES(?, ?, ?)", [key, answer, &now()])?;
        // A page repeats a request within minutes, not weeks.
        self.db.execute("DELETE FROM done WHERE rowid <= (SELECT max(rowid) FROM done) - 2000", [])?;
        Ok(())
    }

    // Devices

    /// Whoever comes from outside makes a key in the first minutes, and another Mac brings one.
    pub fn forget_devices_without_a_key(&self) -> Result<()> {
        let gone = "SELECT id FROM device WHERE passkey IS NULL AND mac IS NULL";
        self.db.execute(&format!("DELETE FROM link WHERE device IN ({gone})"), [])?;
        self.db.execute(&format!("DELETE FROM push WHERE device IN ({gone})"), [])?;
        self.db.execute("DELETE FROM device WHERE passkey IS NULL AND mac IS NULL", [])?;
        Ok(())
    }

    /// `device`: who has made it. It goes with the device.
    pub fn add_link(&self, code: &str, expires: i64, device: Option<&str>) -> Result<()> {
        self.db.execute("DELETE FROM link WHERE expires < ?", [jiff::Timestamp::now().as_second()])?;
        self.db.execute("INSERT INTO link(code, expires, device) VALUES(?, ?, ?)", params![code, expires, device])?;
        Ok(())
    }

    /// `None`: the code was no good. It is gone after this, good or not.
    pub fn use_link(&self, code: &str) -> Result<Option<Opened>> {
        let sql = "DELETE FROM link WHERE code = ? RETURNING expires, device";
        let read = |row: &Row| Ok((row.get(0)?, Opened { by: row.get(1)? }));
        let link: Option<(i64, Opened)> = self.one(sql, [code], read).optional()?;
        Ok(link.filter(|(expires, _)| *expires >= seconds()).map(|(_, opened)| opened))
    }

    fn let_in_by(&self) -> Result<let_in::By> {
        Ok(self.own(let_in::KEPT)?.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    /// Whatever has come by a link of the Mac itself, from its window or from a browser there, has nobody to go with. Only a device from outside
    /// has a key.
    pub fn keep_who_let_in(&self, device: &str, Opened { by }: Opened) -> Result<()> {
        let ids = |of: &str| self.all(of, [], |row| row.get::<_, String>(0));
        let there = ids("SELECT id FROM device")?;
        let far = ids("SELECT id FROM device WHERE passkey IS NOT NULL")?;
        let mut kept = self.let_in_by()?;
        kept.retain(|one, _| there.contains(one) && one != device);
        if let Some(by) = by.filter(|by| far.contains(by)) {
            kept.insert(device.to_owned(), by);
        }
        self.keep_own(let_in::KEPT, &serde_json::to_vec(&kept)?)
    }

    pub fn open_links(&self) -> Result<Vec<String>> {
        let now = jiff::Timestamp::now().as_second();
        self.all("SELECT code FROM link WHERE expires >= ?", [now], |row| row.get(0))
    }

    pub fn add_device(&self, id: &str, name: &str, token: &str, passkey: Option<&str>) -> Result<()> {
        let now = now();
        let sql = "INSERT INTO device(id, name, token, created, seen, passkey, born) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, name, token, now, now, passkey, seconds()])?;
        Ok(())
    }

    /// Gives the id that it has from now on. One that comes once more is the same as before: with a second id something of it would
    /// stay when the person takes it off the list. No cookie leads to it, what stands there for one is no hash of anything.
    pub fn add_mac(&self, id: &str, name: &str, key: &[u8]) -> Result<String> {
        let now = now();
        let again = "UPDATE device SET name = ?, seen = ? WHERE mac = ? RETURNING id";
        if let Some(known) = self.one(again, params![name, now, key], |row| row.get(0)).optional()? {
            return Ok(known);
        }
        let sql = "INSERT INTO device(id, name, token, created, seen, born, mac) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, name, format!("mac {id}"), now, now, seconds(), key])?;
        Ok(id.to_owned())
    }

    /// The key of another Gorynych, for as long as it is let in here.
    pub fn mac_of(&self, device: &str) -> Result<Option<Vec<u8>>> {
        let sql = "SELECT mac FROM device WHERE id = ? AND mac IS NOT NULL";
        Ok(self.one(sql, [device], |row| row.get(0)).optional()?)
    }

    pub fn device_of(&self, token: &str) -> Result<Option<Presence>> {
        let sql = "SELECT id, passkey, born, proven, used FROM device WHERE token = ?";
        let read = |row: &Row| {
            Ok(Presence {
                device: row.get(0)?,
                passkey: row.get(1)?,
                born: row.get(2)?,
                proven: row.get(3)?,
                used: row.get(4)?,
            })
        };
        Ok(self.one(sql, [token], read).optional()?)
    }

    pub fn seen_device(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE device SET seen = ?, used = ? WHERE id = ?", params![now(), seconds(), id])?;
        Ok(())
    }

    /// The person has just shown a face, a finger or the code of the device. With `token` its cookie is replaced.
    pub fn prove_device(&self, id: &str, passkey: &str, token: Option<&str>) -> Result<()> {
        let sql = "UPDATE device SET passkey = ?, proven = ?, used = ?, token = coalesce(?, token) WHERE id = ?";
        self.db.execute(sql, params![passkey, seconds(), seconds(), token, id])?;
        Ok(())
    }

    pub fn add_passkey(&self, id: &str, key: &[u8], counter: u32) -> Result<()> {
        self.db.execute("INSERT INTO passkey(id, key, counter) VALUES(?, ?, ?)", params![id, key, counter])?;
        Ok(())
    }

    pub fn passkey(&self, id: &str) -> Result<Option<(Vec<u8>, u32)>> {
        let read = |row: &Row| Ok((row.get(0)?, row.get(1)?));
        Ok(self.one("SELECT key, counter FROM passkey WHERE id = ?", [id], read).optional()?)
    }

    pub fn count_passkey(&self, id: &str, counter: u32) -> Result<()> {
        self.db.execute("UPDATE passkey SET counter = ? WHERE id = ?", params![counter, id])?;
        Ok(())
    }

    pub fn devices(&self) -> Result<Vec<DeviceRow>> {
        let sql = "SELECT id, name, created, seen, mac IS NOT NULL, passkey FROM device ORDER BY seen DESC";
        let mut all = self.all(sql, [], |row| {
            Ok(DeviceRow {
                id: row.get(0)?,
                name: row.get(1)?,
                created: row.get(2)?,
                seen: row.get(3)?,
                mac: row.get(4)?,
                passkey: row.get(5)?,
                by: None,
            })
        })?;
        let mut by = self.let_in_by()?;
        all.iter_mut().for_each(|device| device.by = by.remove(&device.id));
        Ok(all)
    }

    /// Also everything that has come in with the same key: on an iPhone the browser and the installed page are two
    /// devices with one key, and a lost phone is lost with both. Gives the devices that are gone.
    pub fn remove_device(&self, id: &str) -> Result<Vec<String>> {
        let key: Option<String> =
            self.db.query_row("SELECT passkey FROM device WHERE id = ?", [id], |row| row.get(0)).optional()?.flatten();
        // Half of it would be a lost phone that stands on no list any more and still gets what agents write.
        self.all_or_nothing(|| {
            let gone: Vec<String> =
                self.all("DELETE FROM device WHERE id = ? OR passkey = ? RETURNING id", params![id, key], |row| {
                    row.get(0)
                })?;
            self.db.execute("DELETE FROM passkey WHERE id = ?", [&key])?;
            for device in &gone {
                self.db.execute("DELETE FROM link WHERE device = ?", [device])?;
                self.set_push(device, None)?;
            }
            Ok(gone)
        })
    }

    pub fn set_push(&self, device: &str, to: Option<&PushTo>) -> Result<()> {
        self.all_or_nothing(|| {
            self.db.execute("DELETE FROM push WHERE device = ?", [device])?;
            if let Some(PushTo { endpoint, key, secret }) = to {
                // A page that was installed anew is another device with the same address.
                self.db.execute("DELETE FROM push WHERE endpoint = ?", [endpoint])?;
                let sql = "INSERT INTO push(device, endpoint, key, secret) VALUES(?, ?, ?, ?)";
                self.db.execute(sql, params![device, endpoint, key, secret])?;
            }
            Ok(())
        })
    }

    pub fn pushes(&self) -> Result<Vec<(String, PushTo)>> {
        self.all("SELECT device, endpoint, key, secret FROM push ORDER BY device", [], |row| {
            Ok((row.get(0)?, PushTo { endpoint: row.get(1)?, key: row.get(2)?, secret: row.get(3)? }))
        })
    }

    /// What the service keeps for itself. No page gets to see it.
    pub fn own(&self, name: &str) -> Result<Option<Vec<u8>>> {
        Ok(self.one("SELECT value FROM own WHERE name = ?", [name], |row| row.get(0)).optional()?)
    }

    pub fn keep_own(&self, name: &str, value: &[u8]) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO own(name, value) VALUES(?, ?)", params![name, value])?;
        Ok(())
    }

    pub fn forget_own(&self, name: &str) -> Result<()> {
        self.db.execute("DELETE FROM own WHERE name = ?", [name])?;
        Ok(())
    }

    /// Everything whose name begins like this.
    pub fn owns(&self, beginning: &str) -> Result<Vec<(String, Vec<u8>)>> {
        let sql = "SELECT name, value FROM own WHERE substr(name, 1, length(?1)) = ?1 ORDER BY rowid";
        self.all(sql, [beginning], |row| Ok((row.get(0)?, row.get(1)?)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_a_chat(store: &Store) {
        let made = store.write(|to| {
            to.add_project("p", "сайт", "/tmp/x")?;
            to.add_chat("c", "p", "Шапка", None)
        });
        made.unwrap();
    }

    #[test]
    fn moments_that_are_sorted_as_words_stay_in_their_order() {
        let mut moments = Vec::new();
        while moments.len() < 60 {
            moments.push(now());
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        assert!(moments.is_sorted(), "{moments:?}");
        assert!(moments.iter().all(|at| at.len() == moments[0].len()));
    }

    #[test]
    fn a_page_that_comes_back_costs_what_it_has_missed_and_not_what_there_is() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        let plan = format!("EXPLAIN QUERY PLAN {}", missed());
        let plan = store.all(&plan, params![0, 10], |row| row.get::<_, String>(3)).unwrap().join("; ");
        assert!(plan.contains("event USING INTEGER PRIMARY KEY") && !plan.contains("TEMP B-TREE"), "{plan}");
    }

    #[test]
    fn whoever_else_holds_the_file_is_waited_for_once_and_not_with_every_word() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        let store = Store::open(&path).unwrap();
        with_a_chat(&store);
        let other = Connection::open(&path).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        let waits = || store.db.pragma_query_value::<i64, _>(None, "busy_timeout", |row| row.get(0)).unwrap();
        let first = waits();
        // With each request of a page it is noted that this device was there.
        assert!(store.write(|to| to.seen_device("phone")).is_err());
        assert!(first > 0 && waits() == 0, "{} ms for each of them, and everybody waits along", waits());
        let said = |n: usize| store.keep_event("c", Some("m"), &Body::Answer { text: format!("слово {n}") }).seq;
        let kept: Vec<i64> = (0..8).map(said).collect();
        let problem = store.write(|to| to.add_event("c", None, &Body::Note { text: "и я".into() })).unwrap_err();
        assert!(crate::room::in_words(&problem).contains("другой программ"), "{problem:#}");
        other.execute_batch("ROLLBACK").unwrap();
        store.write(|to| to.add_event("c", None, &Body::Note { text: "и я".into() })).unwrap();
        let there: Vec<i64> = store.page("c", i64::MAX, 100).unwrap().iter().map(|event| event.seq).collect();
        assert_eq!((&there[..8], there.len(), store.owes()), (&kept[..], 9, 0));
        assert_eq!(waits(), first, "the next one is waited for again");
    }

    #[test]
    fn data_of_a_newer_version_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        Store::open(&path).unwrap();
        assert!(Store::open(&path).is_ok(), "the same version opens again");
        Connection::open(&path).unwrap().pragma_update(None, "user_version", VERSION + 1).unwrap();
        let problem = Store::open(&path).err().unwrap().to_string();
        assert!(problem.contains("более новый Горыныч"), "{problem}");
    }

    #[test]
    fn on_a_full_disk_an_event_is_stored_whole_or_not_at_all() {
        for room in 0..30 {
            let dir = tempfile::tempdir().unwrap();
            let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
            with_a_chat(&store);
            // SQLite says that the disk is full when it needs one page more than this.
            let pages: i64 = store.db.pragma_query_value(None, "page_count", |row| row.get(0)).unwrap();
            store.db.pragma_update(None, "max_page_count", pages + room).unwrap();
            let refused = (0..2000).find(|n| {
                let text = format!("сообщение номер {n} с какими-то словами {}", n * 7919);
                let body =
                    Body::User { text, to: vec!["m".into()], files: Vec::new(), repeated: false, offered: false };
                let said = store.write(|to| to.add_event("c", None, &body));
                // The page has words for this and says what to do about it.
                let is_told = said.as_ref().err().is_none_or(crate::room::is_full);
                assert!(is_told, "with room for {room} more: {:#}", said.unwrap_err());
                said.is_err()
            });
            let stored = store.page("c", i64::MAX, 5000).unwrap().len();
            assert_eq!(Some(stored), refused, "the one that was refused is there all the same");
        }
    }

    #[test]
    fn whatever_belongs_together_is_written_whole_or_not_at_all_and_is_heard_of_only_then() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        with_a_chat(&store);
        let listeners = Arc::new(Listeners::new());
        store.tells(listeners.clone());
        let mut heard = listeners.listen();
        let mut hears = || match heard.try_recv().ok().as_deref() {
            Some(Push::ChatGone { id }) => id.clone(),
            other => format!("{other:?}"),
        };
        let word = |id: &str| Push::ChatGone { id: id.into() };
        let title = || store.chat("c").unwrap().unwrap().title;
        let done = store.write(|to| {
            to.change_chat("c", Some("Раз"), None)?;
            to.tell(word("one"));
            Ok(hears())
        });
        assert_eq!((done.unwrap().as_str(), title().as_str(), hears().as_str()), ("None", "Раз", "one"));
        let nothing = store.write(|to| {
            to.change_chat("c", Some("Два"), None)?;
            to.tell(word("two"));
            bail!("the second half has found no room") as Result<()>
        });
        assert_eq!((nothing.is_err(), title().as_str(), hears().as_str()), (true, "Раз", "None"));
        // One inside of another: the outer one decides, and what has come to nothing in the middle takes nobody with it.
        let outer = store.write(|to| {
            to.write(|to| {
                to.tell(word("three"));
                Ok(())
            })?;
            let inner = to.write(|to| {
                to.change_chat("c", Some("Три"), None)?;
                to.tell(word("four"));
                bail!("no") as Result<()>
            });
            to.tell(word("five"));
            Ok((inner.is_err(), hears()))
        });
        assert_eq!(outer.unwrap(), (true, "None".into()), "it was told before all of it was there");
        assert_eq!(
            (title().as_str(), hears().as_str(), hears().as_str(), hears().as_str()),
            ("Раз", "three", "five", "None")
        );
    }

    /// Data of version 0.1.0 with one chat in it.
    fn first_version(path: &Path) {
        let db = Connection::open(path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-1.sql")).unwrap();
        db.execute_batch(
            r#"INSERT INTO project(id, name, path) VALUES('p', 'сайт', '/tmp/сайт');
            INSERT INTO chat(id, project, title, created, updated) VALUES('c', 'p', 'Шапка', '2026-12-23T20:00:00Z', '2026-12-23T20:05:00Z');
            INSERT INTO member(id, chat, account, mode, session, seen) VALUES('m', 'c', 'claude/own', 'auto', 's', 1);
            INSERT INTO event(chat, member, at, kind, body) VALUES
                ('c', NULL, '2026-12-23T20:00:00Z', 'user', '{"kind":"user","text":"Сделай ёлку","to":["m"]}'),
                ('c', 'm', '2026-12-23T20:04:00Z', 'answer', '{"kind":"answer","text":"Готово, ёлка в углу"}'),
                ('c', 'm', '2026-12-23T20:05:00Z', 'turn', '{"kind":"turn","status":"done"}');"#,
        )
        .unwrap();
    }

    #[test]
    fn chats_of_the_first_version_come_along() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        for _ in 0..2 {
            let store = Store::open(&path).unwrap();
            let chat = store.chat("c").unwrap().unwrap();
            assert_eq!((chat.title.as_str(), chat.deleted), ("Шапка", None));
            assert_eq!(store.page("c", i64::MAX, 100).unwrap().len(), 3);
            let member = store.member("m").unwrap().unwrap();
            assert_eq!((member.session.as_deref(), member.mode), (Some("s"), Mode::Auto));
            let found = store.find(&["елк".into()], None, 10).unwrap();
            assert_eq!(
                found.iter().map(|event| event.seq).collect::<Vec<_>>(),
                [2, 1],
                "what was said before is found too"
            );
        }
        let copy = Connection::open(dir.path().join(format!("before-version-{VERSION}.db"))).unwrap();
        let version: i64 = copy.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        let events: i64 = copy.query_row("SELECT count(*) FROM event", [], |row| row.get(0)).unwrap();
        assert_eq!((version, events), (1, 3), "a copy from before stays");
    }

    #[test]
    fn a_conversation_of_the_second_version_is_told_what_it_has_missed_and_not_everything_again() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute("UPDATE member SET seen = 3, mode = 'plan', after_plan = 'edits'", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told, member.after_plan), (3, 3, Some(Mode::Edits)));
        assert_eq!((member.role, store.chat("c").unwrap().unwrap().check), (None, None));
        let roles: Vec<String> = store.roles().unwrap().into_iter().map(|role| role.name).collect();
        assert_eq!(roles, ["Исполнитель", "Проверяющий", "Планировщик", "Дизайнер"]);
        // A command about the conversation is given, and what the others have said is still to be told.
        store.write(|to| to.begin("m", 5, None)).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told), (5, 3));
        store.write(|to| to.begin("m", 7, Some(&Some("part".into())))).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told, member.role_told.as_deref()), (7, 7, Some("part")));
    }

    #[test]
    fn folders_of_the_third_version_come_along_and_can_be_for_all_projects() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute("INSERT INTO source(project, path) VALUES('p', '/Users/me/Notes')", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        store.write(|to| to.add_project("q", "другой", "/tmp/другой")).unwrap();
        assert_eq!(store.context("p").unwrap(), ["/Users/me/Notes"]);
        assert!(store.context("q").unwrap().is_empty());
        let shared = ["/Users/me/Calls".to_owned(), "/Users/me/Notes".to_owned()];
        store.write(|to| to.set_shared_sources(&shared)).unwrap();
        assert_eq!(store.context("p").unwrap(), ["/Users/me/Notes", "/Users/me/Calls"], "each of them once");
        store.write(|to| to.set_unwanted("q", &[shared[1].clone(), "/etc".into()])).unwrap();
        assert_eq!(
            (store.context("q").unwrap(), store.unwanted("q").unwrap()),
            (vec![shared[0].clone()], vec![shared[1].clone()])
        );
        // Somebody who connects it again some day begins with a yes.
        store.write(|to| to.set_shared_sources(&shared[..1])).unwrap();
        assert!(store.unwanted("q").unwrap().is_empty());
        store.write(|to| to.keep_reading(&shared[0], "m")).unwrap();
        assert_eq!(store.reading(&shared[0]).unwrap().unwrap().1, "m");
    }

    #[test]
    fn what_waited_in_the_fourth_version_is_still_said_and_the_line_is_empty() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        // Before there was a line, a message that waited was an event like any other.
        db.execute("UPDATE member SET seen = 0", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert!(!store.queue(&member).unwrap().is_empty());
        assert!(store.line("c").unwrap().is_empty() && store.goes_on("c").unwrap().is_none());
        let body = |text: &str| Body::User {
            text: text.into(),
            to: vec!["m".into()],
            files: Vec::new(),
            repeated: false,
            offered: false,
        };
        store.write(|to| to.put_in_line("one", "c", &body("раз"), None)).unwrap();
        store.write(|to| to.put_in_line("two", "c", &body("два"), Some("r"))).unwrap();
        store.write(|to| to.order_line(&["two".into(), "one".into()])).unwrap();
        let line: Vec<_> = store.line("c").unwrap().into_iter().map(|row| (row.id, row.repeat)).collect();
        assert_eq!(line, [("two".into(), Some("r".into())), ("one".into(), None)]);
        store.write(|to| to.take_from_line("two", true)).unwrap();
        assert_eq!((store.line("c").unwrap().len(), store.write(|to| to.sweep_line("2000")).unwrap().len()), (1, 0));
        assert_eq!(store.write(|to| to.sweep_line("9999")).unwrap().len(), 1);
        assert!(store.waiting("two").unwrap().is_none());
    }

    #[test]
    fn chats_of_the_fifth_version_have_one_way_only_and_can_get_more() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-5.sql")).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let chat = store.chat("c").unwrap().unwrap();
        assert_eq!((chat.turned, chat.branch, store.ways("c").unwrap()), (0, None, vec![]));
        let member = store.member("m").unwrap().unwrap();
        let last = store.page("c", i64::MAX, 9).unwrap().last().unwrap().seq;
        assert_eq!(
            (member.back.as_deref(), store.knew(last).unwrap()),
            (None, None),
            "nobody knows the places of old answers"
        );

        let end = Body::Turn { status: TurnStatus::Done, problem: None };
        let end = store.write(|to| to.add_event("c", Some("m"), &end)).unwrap().seq;
        store.write(|to| to.keep_place(&member, end, None)).unwrap();
        assert_eq!((store.knew(end).unwrap(), store.has_answered_in("m", "s", end - 1).unwrap()), (None, true));
        store.write(|to| to.keep_place(&member, end, Some("entry"))).unwrap();
        let knew = Knows { session: Some("copy-of:s@entry".into()), ..Knows::of(&member) };
        assert_eq!((store.knew(end).unwrap(), store.has_answered_in("m", "s", end).unwrap()), (Some(knew), false));
        assert_eq!(store.sessions().unwrap(), HashSet::from(["s".to_owned()]));

        let seqs: Vec<i64> = store.page("c", i64::MAX, 9).unwrap().iter().map(|event| event.seq).collect();
        let way = WayRow {
            id: "w".into(),
            chat: "c".into(),
            line: "c".into(),
            after: 0,
            member: None,
            first: seqs[0],
            until: end,
            picks: BTreeMap::new(),
            knows: BTreeMap::from([("m".into(), Knows::of(&member))]),
            place: 1,
        };
        store.write(|to| to.add_way(&way, &seqs)).unwrap();
        assert_eq!((store.page("c", i64::MAX, 9).unwrap().len(), store.ways("c").unwrap()), (0, vec![way.clone()]));
        assert!(
            store.events_after(0, 9, 1000).unwrap().is_some_and(|missed| missed.is_empty()),
            "a page would not know what to do with it"
        );
        assert_eq!(store.these("c", &seqs).unwrap().len(), seqs.len(), "it can still be read");
        assert_eq!(store.ever_after("c", seqs[0]).unwrap().len(), seqs.len() - 1);
        store.write(|to| to.bring_back(&way)).unwrap();
        assert_eq!((store.page("c", i64::MAX, 9).unwrap().len(), store.ways("c").unwrap().len()), (seqs.len(), 0));
    }

    #[test]
    fn the_files_that_a_way_has_changed_are_known_by_name_and_what_a_command_did_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        let tool = |name: &str, title: &str, failed| {
            let body = Body::Tool {
                id: "t".into(),
                name: name.into(),
                title: title.into(),
                about: None,
                whole: None,
                detail: None,
                failed,
            };
            store.write(|to| to.add_event("w", Some("m"), &body)).unwrap();
        };
        tool("Чтение", "read.ts", false);
        tool("Правка", "a.ts, b.ts", false);
        tool("Edit", "a.ts", false);
        tool("Новый файл", "refused.ts", true);
        let ways = ["w".to_owned()];
        assert_eq!(store.changed_in(&ways).unwrap(), (vec!["a.ts".into(), "b.ts".into()], false));
        tool("Command", "pnpm format", false);
        assert!(store.changed_in(&ways).unwrap().1);
        assert_eq!(store.changed_in(&[]).unwrap(), (vec![], false));
    }

    #[test]
    fn a_phone_that_could_not_be_taken_off_the_list_still_stands_there() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        store.write(|to| to.add_device("phone", "iPhone", "token", Some("key"))).unwrap();
        let phone = PushTo { endpoint: "https://push.example/1".into(), key: vec![1], secret: vec![2] };
        store.write(|to| to.set_push("phone", Some(&phone))).unwrap();
        let full = "CREATE TRIGGER full BEFORE DELETE ON push BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        store.db.execute_batch(full).unwrap();
        assert!(store.write(|to| to.remove_device("phone")).is_err());
        assert_eq!(store.devices().unwrap().len(), 1, "nobody could take it off any more, and it goes on getting news");
        store.db.execute_batch("DROP TRIGGER full").unwrap();
        assert_eq!(store.write(|to| to.remove_device("phone")).unwrap(), ["phone"]);
        assert!(store.pushes().unwrap().is_empty());
    }

    #[test]
    fn phones_of_the_sixth_version_stay_connected_and_another_mac_comes_with_a_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-5.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-6.sql")).unwrap();
        db.execute(
            "INSERT INTO device(id, name, token, created, seen, born) VALUES('p', 'iPhone', 't', '', '', 1)",
            [],
        )
        .unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        assert_eq!(store.device_of("t").unwrap().unwrap().device, "p");
        assert_eq!(store.write(|to| to.add_mac("m", "Mac mini", &[4; 65])).unwrap(), "m");
        assert_eq!((store.mac_of("m").unwrap(), store.mac_of("p").unwrap()), (Some(vec![4; 65]), None));
        assert_eq!(
            store.write(|to| to.add_mac("n", "Mac mini 2", &[4; 65])).unwrap(),
            "m",
            "by its key it is the same one"
        );
        let macs: Vec<bool> = store.devices().unwrap().iter().map(|device| device.mac).collect();
        assert_eq!(macs, [true, false], "the last one that was here stands first");
        assert_eq!(store.write(|to| to.remove_device("m")).unwrap(), ["m"]);
        assert!(store.mac_of("m").unwrap().is_none() && store.device_of("t").unwrap().is_some());
    }

    /// Somebody has emptied the trash of the Mac, and everything goes on.
    #[test]
    fn what_is_said_after_a_full_disk_is_really_written_down() {
        for room in 0..30 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("gorynych.db");
            let store = Store::open(&path).unwrap();
            with_a_chat(&store);
            let pages: i64 = store.db.pragma_query_value(None, "page_count", |row| row.get(0)).unwrap();
            store.db.pragma_update(None, "max_page_count", pages + room).unwrap();
            let say = |n: usize| {
                let text = format!("сообщение номер {n} с какими-то словами {}", n * 7919);
                store.write(|to| to.add_event("c", None, &Body::Answer { text }))
            };
            assert!((0..2000).any(|n| say(n).is_err()));
            store.db.pragma_update(None, "max_page_count", 1_000_000).unwrap();
            let seq = say(3000).unwrap_or_else(|problem| panic!("with room for {room} more: {problem:#}")).seq;
            // Whoever opens the app after its end finds only this.
            let after = Connection::open(&path).unwrap();
            let there: i64 =
                after.query_row("SELECT count(*) FROM event WHERE seq = ?", [seq], |row| row.get(0)).unwrap();
            assert_eq!(there, 1, "with room for {room} more: it is in no file, and everything after it is not either");
        }
    }

    #[test]
    fn what_has_waited_for_room_is_still_there_when_something_else_is_taken_back() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        with_a_chat(&store);
        let full = "CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        store.db.execute_batch(full).unwrap();
        store.keep_event("c", Some("m"), &Body::Answer { text: "Готово".into() });
        store.db.execute_batch("DROP TRIGGER full").unwrap();
        // As when a chat moves into another project, and that is where the room is over again.
        let moved = store.write(|to| {
            to.add_event("c", None, &Body::Note { text: "Переехал".into() })?;
            bail!("no room for the rest") as Result<()>
        });
        assert!(moved.is_err());
        let there: Vec<Body> = store.page("c", i64::MAX, 9).unwrap().into_iter().map(|event| event.body).collect();
        assert_eq!(there, [Body::Answer { text: "Готово".into() }], "nobody can make the agent say it again");
    }

    #[test]
    fn data_that_could_not_be_renewed_stays_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        // Something in the way of the second step.
        Connection::open(&path).unwrap().execute_batch("CREATE TABLE spent(x)").unwrap();
        assert!(Store::open(&path).is_err());
        let db = Connection::open(&path).unwrap();
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        let columns = db.prepare("SELECT * FROM chat").unwrap().column_count();
        assert_eq!((version, columns), (1, 6), "half of a change was left");
    }

    #[test]
    fn how_the_limits_were_spent_is_kept_without_repeating_itself() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        for used in [10.0, 10.2, 10.4, 12.0, 0.0] {
            store.write(|to| to.note_spent("claude/own", "five_hour", used, None)).unwrap();
        }
        let kept = store.all("SELECT used FROM spent ORDER BY rowid", [], |row| row.get::<_, f64>(0)).unwrap();
        assert_eq!(kept, [10.0, 12.0, 0.0]);
    }
}
