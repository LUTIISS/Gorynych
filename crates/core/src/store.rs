//! What outlives the core: chats, their events, projects and connected devices, in one SQLite file. The programs keep
//! their own side of every conversation; the events here are what the person sees.

use std::path::Path;

use anyhow::{Context as _, Result, bail};
use rusqlite::{Connection, OptionalExtension as _, Row, params};

use crate::accounts::AccountRef;
use crate::model::{Body, ChatEvent, Mode, Project};

pub struct Store {
    db: Connection,
}

pub struct ChatRow {
    pub id: String,
    pub project: String,
    pub title: String,
    pub created: String,
    pub updated: String,
    pub archived: bool,
}

#[derive(Clone)]
pub struct MemberRow {
    pub id: String,
    pub chat: String,
    pub account: AccountRef,
    pub model: Option<String>,
    pub mode: Mode,
    pub session: Option<String>,
    /// The last event it has been told about. Messages after it are its queue.
    pub seen: i64,
    pub busy: bool,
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

pub struct DeviceRow {
    pub id: String,
    pub name: String,
    pub created: String,
    pub seen: String,
}

/// Grows when the tables change. A change comes with the way from the version before it.
const VERSION: i64 = 1;

/// All or nothing: a Mac that loses its power in the middle must not leave half of them.
const TABLES: &str = "
BEGIN;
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
PRAGMA user_version = 1;
COMMIT;
";

pub fn now() -> String {
    let now = jiff::Timestamp::now();
    now.round(jiff::Unit::Millisecond).unwrap_or(now).to_string()
}

fn text_of<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_default()
}

fn event(row: &Row) -> rusqlite::Result<ChatEvent> {
    let body: String = row.get(4)?;
    let body = serde_json::from_str(&body)
        .unwrap_or(Body::Note { text: "Эту запись не прочитать".into() });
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
    })
}

fn member(row: &Row) -> rusqlite::Result<MemberRow> {
    let account: String = row.get(2)?;
    let (provider, name) = account.split_once('/').unwrap_or(("claude", crate::accounts::OWN));
    let provider = crate::provider::Provider::ALL.into_iter().find(|p| p.key() == provider);
    let mode: String = row.get(4)?;
    Ok(MemberRow {
        id: row.get(0)?,
        chat: row.get(1)?,
        account: AccountRef { provider: provider.unwrap_or(crate::provider::Provider::Claude), name: name.into() },
        model: row.get(3)?,
        mode: serde_json::from_value(mode.into()).unwrap_or_default(),
        session: row.get(5)?,
        seen: row.get(6)?,
        busy: row.get(7)?,
    })
}

const EVENT: &str = "SELECT seq, chat, member, at, body FROM event";
const CHAT: &str = "SELECT id, project, title, created, updated, archived FROM chat";
const MEMBER: &str = "SELECT id, chat, account, model, mode, session, seen, busy FROM member";

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let db = Connection::open(path).with_context(|| format!("Не удалось открыть {}", path.display()))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        // The `shtab link` command writes into the same file while the core runs.
        db.busy_timeout(std::time::Duration::from_secs(5))?;
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            db.execute_batch(TABLES)?;
        }
        if version > VERSION {
            bail!("Эти данные записал более новый Штаб. Обнови приложение");
        }
        Ok(Self { db })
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
        self.all("SELECT id, name, path FROM project WHERE gone = 0 ORDER BY name COLLATE NOCASE", [], |row| {
            Ok(Project { id: row.get(0)?, name: row.get(1)?, path: row.get(2)? })
        })
    }

    pub fn project_path(&self, id: &str) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT path FROM project WHERE id = ?", [id], |row| row.get(0)).optional()?)
    }

    /// A folder that was taken off the list and comes back is the same project, with its chats.
    pub fn add_project(&self, id: &str, name: &str, path: &str) -> Result<Project> {
        self.db.execute(
            "INSERT INTO project(id, name, path) VALUES(?, ?, ?) ON CONFLICT(path) DO UPDATE SET gone = 0",
            [id, name, path],
        )?;
        Ok(self.db.query_row("SELECT id, name, path FROM project WHERE path = ?", [path], |row| {
            Ok(Project { id: row.get(0)?, name: row.get(1)?, path: row.get(2)? })
        })?)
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
        Ok(self.db.query_row(&format!("{CHAT} WHERE id = ?"), [id], chat).optional()?)
    }

    pub fn add_chat(&self, id: &str, project: &str, title: &str) -> Result<()> {
        let now = now();
        self.db.execute(
            "INSERT INTO chat(id, project, title, created, updated) VALUES(?, ?, ?, ?, ?)",
            [id, project, title, &now, &now],
        )?;
        Ok(())
    }

    pub fn change_chat(&self, id: &str, title: Option<&str>, archived: Option<bool>) -> Result<()> {
        let sql = "UPDATE chat SET title = coalesce(?, title), archived = coalesce(?, archived) WHERE id = ?";
        self.db.execute(sql, params![title, archived, id])?;
        Ok(())
    }

    // Members

    pub fn members(&self, chat: &str) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE chat = ? AND gone = 0 ORDER BY place"), [chat], member)
    }

    /// Also the ones that have left: what they said stays, and it needs a name.
    pub fn everybody(&self, chat: &str) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE chat = ? ORDER BY place"), [chat], member)
    }

    pub fn member(&self, id: &str) -> Result<Option<MemberRow>> {
        Ok(self.db.query_row(&format!("{MEMBER} WHERE id = ? AND gone = 0"), [id], member).optional()?)
    }

    pub fn unfinished(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE busy = 1"), [], member)
    }

    pub fn everyone(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE gone = 0"), [], member)
    }

    pub fn uses(&self, account: &AccountRef) -> Result<i64> {
        let sql = "SELECT count(*) FROM member WHERE account = ? AND gone = 0 AND busy = 1";
        Ok(self.db.query_row(sql, [account.id()], |row| row.get(0))?)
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
            "INSERT INTO member(id, chat, account, model, mode, seen) VALUES(?, ?, ?, ?, ?, ?)",
            params![id, chat, account.id(), model, text_of(&mode), seen],
        )?;
        Ok(())
    }

    pub fn set_settings(&self, id: &str, model: Option<&str>, mode: Mode) -> Result<()> {
        self.db.execute("UPDATE member SET model = ?, mode = ? WHERE id = ?", params![model, text_of(&mode), id])?;
        Ok(())
    }

    pub fn set_session(&self, id: &str, session: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET session = ? WHERE id = ?", params![session, id])?;
        Ok(())
    }

    pub fn begin(&self, id: &str, seen: i64) -> Result<()> {
        self.db.execute("UPDATE member SET busy = 1, seen = max(seen, ?) WHERE id = ?", params![seen, id])?;
        Ok(())
    }

    pub fn set_busy(&self, id: &str, busy: bool) -> Result<()> {
        self.db.execute("UPDATE member SET busy = ? WHERE id = ?", params![busy, id])?;
        Ok(())
    }

    pub fn remove_member(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE member SET gone = 1, busy = 0 WHERE id = ?", [id])?;
        Ok(())
    }

    // Events

    pub fn add_event(&self, chat: &str, member: Option<&str>, body: &Body) -> Result<ChatEvent> {
        let value = serde_json::to_value(body)?;
        let (at, kind) = (now(), value["kind"].as_str().unwrap_or_default().to_owned());
        self.db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)",
            params![chat, member, at, kind, value.to_string()],
        )?;
        let seq = self.db.last_insert_rowid();
        self.db.execute("UPDATE chat SET updated = ? WHERE id = ?", [&at, chat])?;
        Ok(ChatEvent { seq, chat_id: chat.into(), member_id: member.map(str::to_owned), at, body: body.clone() })
    }

    pub fn last_seq(&self) -> Result<i64> {
        Ok(self.db.query_row("SELECT coalesce(max(seq), 0) FROM event", [], |row| row.get(0))?)
    }

    pub fn events_after(&self, seq: i64, most: usize) -> Result<Vec<ChatEvent>> {
        self.all(&format!("{EVENT} WHERE seq > ? ORDER BY seq LIMIT ?"), params![seq, most as i64], event)
    }

    pub fn page(&self, chat: &str, before: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq < ? ORDER BY seq DESC LIMIT ?");
        let mut found = self.all(&sql, params![chat, before, most as i64], event)?;
        found.reverse();
        Ok(found)
    }

    pub fn between(&self, chat: &str, after: i64, before: i64) -> Result<Vec<ChatEvent>> {
        self.all(
            &format!("{EVENT} WHERE chat = ? AND seq > ? AND seq < ? ORDER BY seq"),
            params![chat, after, before],
            event,
        )
    }

    /// Messages that a member has not been given yet, oldest first.
    pub fn queue(&self, member: &MemberRow) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind = 'user' AND seq > ? AND instr(body, ?) > 0 ORDER BY seq");
        let found = self.all(&sql, params![member.chat, member.seen, member.id], event)?;
        let is_to = |event: &ChatEvent| matches!(&event.body, Body::User { to, .. } if to.contains(&member.id));
        Ok(found.into_iter().filter(is_to).collect())
    }

    /// Asks of a member that nobody has answered.
    pub fn open_asks(&self, member: &str) -> Result<Vec<String>> {
        let sql = format!("{EVENT} WHERE member = ? AND kind IN ('ask', 'ask_done') ORDER BY seq DESC LIMIT 100");
        let mut done = Vec::new();
        let mut open = Vec::new();
        for event in self.all(&sql, [member], event)? {
            match event.body {
                Body::AskDone { id, .. } => done.push(id),
                Body::Ask { id, .. } if !done.contains(&id) => open.push(id),
                _ => {}
            }
        }
        Ok(open)
    }

    // Requests that must not be done twice

    pub fn recall(&self, key: &str) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT answer FROM done WHERE key = ?", [key], |row| row.get(0)).optional()?)
    }

    pub fn remember(&self, key: &str, answer: &str) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO done(key, answer, at) VALUES(?, ?, ?)", [key, answer, &now()])?;
        // A page repeats a request within minutes, not weeks.
        self.db.execute("DELETE FROM done WHERE rowid <= (SELECT max(rowid) FROM done) - 2000", [])?;
        Ok(())
    }

    // Devices

    /// `device`: who has made it. It goes with the device.
    pub fn add_link(&self, code: &str, expires: i64, device: Option<&str>) -> Result<()> {
        self.db.execute("DELETE FROM link WHERE expires < ?", [jiff::Timestamp::now().as_second()])?;
        self.db.execute("INSERT INTO link(code, expires, device) VALUES(?, ?, ?)", params![code, expires, device])?;
        Ok(())
    }

    /// Whether the code was good. It is gone after this, good or not.
    pub fn use_link(&self, code: &str) -> Result<bool> {
        let sql = "DELETE FROM link WHERE code = ? RETURNING expires";
        let expires: Option<i64> = self.db.query_row(sql, [code], |row| row.get(0)).optional()?;
        Ok(expires.is_some_and(|expires| expires >= jiff::Timestamp::now().as_second()))
    }

    pub fn add_device(&self, id: &str, name: &str, token: &str, passkey: Option<&str>) -> Result<()> {
        let now = now();
        let sql = "INSERT INTO device(id, name, token, created, seen, passkey, born) VALUES(?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, name, token, now, now, passkey, seconds()])?;
        Ok(())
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
        Ok(self.db.query_row(sql, [token], read).optional()?)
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
        Ok(self.db.query_row("SELECT key, counter FROM passkey WHERE id = ?", [id], read).optional()?)
    }

    pub fn count_passkey(&self, id: &str, counter: u32) -> Result<()> {
        self.db.execute("UPDATE passkey SET counter = ? WHERE id = ?", params![counter, id])?;
        Ok(())
    }

    pub fn devices(&self) -> Result<Vec<DeviceRow>> {
        self.all("SELECT id, name, created, seen FROM device ORDER BY seen DESC", [], |row| {
            Ok(DeviceRow { id: row.get(0)?, name: row.get(1)?, created: row.get(2)?, seen: row.get(3)? })
        })
    }

    /// Also everything that has come in with the same key: on an iPhone the browser and the installed page are two
    /// devices with one key, and a lost phone is lost with both. Gives the devices that are gone.
    pub fn remove_device(&self, id: &str) -> Result<Vec<String>> {
        let key: Option<String> =
            self.db.query_row("SELECT passkey FROM device WHERE id = ?", [id], |row| row.get(0)).optional()?.flatten();
        let gone =
            self.all("DELETE FROM device WHERE id = ? OR passkey = ? RETURNING id", params![id, key], |row| {
                row.get(0)
            })?;
        self.db.execute("DELETE FROM passkey WHERE id = ?", [key])?;
        for device in &gone {
            self.db.execute("DELETE FROM link WHERE device = ?", [device])?;
        }
        Ok(gone)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_of_a_newer_version_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shtab.db");
        Store::open(&path).unwrap();
        assert!(Store::open(&path).is_ok(), "the same version opens again");
        Connection::open(&path).unwrap().pragma_update(None, "user_version", VERSION + 1).unwrap();
        let problem = Store::open(&path).err().unwrap().to_string();
        assert!(problem.contains("более новый Штаб"), "{problem}");
    }
}
