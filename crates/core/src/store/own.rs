//! What is no chat: settings, parts, repeats, how the limits were spent, and what the service keeps for itself.

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};

use super::{Store, Writing, now, seconds, text_of};
use crate::model::{LiveTool, Repeat, Role};

/// What was on the page and not finished yet: after a sudden end it is all that is left of it.
#[derive(Default, PartialEq, Debug, serde::Serialize, serde::Deserialize)]
pub struct Draft {
    pub text: String,
    pub tool: Option<LiveTool>,
}

pub(super) fn draft_of(member: &str) -> String {
    format!("draft:{member}")
}

pub(super) fn gone_on_of(member: &str) -> String {
    format!("gone-on:{member}")
}

fn role(row: &Row) -> rusqlite::Result<Role> {
    let mode: Option<String> = row.get(3)?;
    let mode = mode.and_then(|mode| serde_json::from_value(mode.into()).ok());
    Ok(Role { id: row.get(0)?, name: row.get(1)?, words: row.get(2)?, mode })
}

impl Store {
    pub fn settings(&self) -> Result<serde_json::Map<String, serde_json::Value>> {
        let read = |row: &Row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?));
        let all = self.all("SELECT name, value FROM setting ORDER BY name", [], read)?;
        Ok(all.into_iter().filter_map(|(name, value)| Some((name, serde_json::from_str(&value).ok()?))).collect())
    }

    pub fn roles(&self) -> Result<Vec<Role>> {
        self.all("SELECT id, name, words, mode FROM role ORDER BY place", [], role)
    }

    pub fn role(&self, id: &str) -> Result<Option<Role>> {
        Ok(self.one("SELECT id, name, words, mode FROM role WHERE id = ?", [id], role).optional()?)
    }

    pub fn repeats(&self) -> Result<Vec<Repeat>> {
        let bodies = self.all("SELECT body FROM repeat ORDER BY rowid", [], |row| row.get::<_, String>(0))?;
        Ok(bodies.into_iter().filter_map(|body| serde_json::from_str(&body).ok()).collect())
    }

    /// How every window of every account has filled since then: account, window, moment, percent.
    pub fn spent(&self, since: i64) -> Result<Vec<(String, String, i64, f64)>> {
        self.all("SELECT account, key, at, used FROM spent WHERE at >= ? ORDER BY account, key, at", [since], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
    }

    pub fn recall(&self, key: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT answer FROM done WHERE key = ?", [key], |row| row.get(0)).optional()?)
    }

    pub fn draft(&self, member: &str) -> Result<Option<Draft>> {
        Ok(self.own(&draft_of(member))?.and_then(|kept| serde_json::from_slice(&kept).ok()))
    }

    pub fn has_gone_on(&self, member: &str, seq: i64) -> Result<bool> {
        Ok(self.own(&gone_on_of(member))?.is_some_and(|kept| kept == seq.to_string().as_bytes()))
    }

    /// What the service keeps for itself. No page gets to see it.
    pub fn own(&self, name: &str) -> Result<Option<Vec<u8>>> {
        Ok(self.one("SELECT value FROM own WHERE name = ?", [name], |row| row.get(0)).optional()?)
    }

    /// Everything whose name begins like this.
    pub fn owns(&self, beginning: &str) -> Result<Vec<(String, Vec<u8>)>> {
        let sql = "SELECT name, value FROM own WHERE substr(name, 1, length(?1)) = ?1 ORDER BY rowid";
        self.all(sql, [beginning], |row| Ok((row.get(0)?, row.get(1)?)))
    }
}

impl Writing<'_> {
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

    pub fn remember(&self, key: &str, answer: &str) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO done(key, answer, at) VALUES(?, ?, ?)", [key, answer, &now()])?;
        // A page repeats a request within minutes, not weeks.
        self.db.execute("DELETE FROM done WHERE rowid <= (SELECT max(rowid) FROM done) - 2000", [])?;
        Ok(())
    }

    pub fn keep_draft(&self, member: &str, draft: &Draft) -> Result<()> {
        self.keep_own(&draft_of(member), &serde_json::to_vec(draft)?)
    }

    pub fn drop_draft(&self, member: &str) -> Result<()> {
        self.forget_own(&draft_of(member))
    }

    /// The answer to this message has gone on by itself once. Whatever brings the app down is not to do so again and again.
    pub fn note_gone_on(&self, member: &str, seq: i64) -> Result<()> {
        self.keep_own(&gone_on_of(member), seq.to_string().as_bytes())
    }

    pub fn keep_own(&self, name: &str, value: &[u8]) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO own(name, value) VALUES(?, ?)", params![name, value])?;
        Ok(())
    }

    pub fn forget_own(&self, name: &str) -> Result<()> {
        self.db.execute("DELETE FROM own WHERE name = ?", [name])?;
        Ok(())
    }
}
