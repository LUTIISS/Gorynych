//! What waits to be said.

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};

use super::{Store, Writing, now};
use crate::model::Body;

const LINE: &str = "SELECT id, chat, body, at, repeat, first, gone IS NOT NULL FROM line";

/// A message that is still to be said.
pub struct LineRow {
    pub id: String,
    pub chat: String,
    /// Always `Body::User`.
    pub body: Body,
    pub at: String,
    /// The repeat it comes from.
    pub repeat: Option<String>,
    pub first: bool,
    pub gone: bool,
}

fn line_row(row: &Row) -> rusqlite::Result<LineRow> {
    let body: String = row.get(2)?;
    Ok(LineRow {
        id: row.get(0)?,
        chat: row.get(1)?,
        body: serde_json::from_str(&body).unwrap_or(Body::Note { text: String::new() }),
        at: row.get(3)?,
        repeat: row.get(4)?,
        first: row.get(5)?,
        gone: row.get(6)?,
    })
}

impl Store {
    /// In its order, without what was taken away.
    pub fn line(&self, chat: &str) -> Result<Vec<LineRow>> {
        self.all(&format!("{LINE} WHERE chat = ? AND gone IS NULL ORDER BY place"), [chat], line_row)
    }

    /// Also one that was taken away.
    pub fn waiting(&self, id: &str) -> Result<Option<LineRow>> {
        Ok(self.one(&format!("{LINE} WHERE id = ?"), [id], line_row).optional()?)
    }

    pub fn chats_with_a_line(&self) -> Result<Vec<String>> {
        self.all("SELECT DISTINCT chat FROM line WHERE gone IS NULL", [], |row| row.get(0))
    }

    pub fn goes_on(&self, chat: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT goes_on FROM chat WHERE id = ?", [chat], |row| row.get(0)).optional()?.flatten())
    }

    /// The chats whose time to go on has come.
    pub fn going_on(&self, now: &str) -> Result<Vec<String>> {
        self.all("SELECT id FROM chat WHERE goes_on <= ?", [now], |row| row.get(0))
    }
}

impl Writing<'_> {
    /// At the end.
    pub fn put_in_line(&self, id: &str, chat: &str, body: &Body, repeat: Option<&str>) -> Result<()> {
        let sql = "INSERT INTO line(id, chat, place, body, at, repeat)
            VALUES(?1, ?2, (SELECT coalesce(max(place), 0) + 1 FROM line WHERE chat = ?2), ?3, ?4, ?5)";
        self.db.execute(sql, params![id, chat, serde_json::to_string(body)?, now(), repeat])?;
        Ok(())
    }

    pub fn change_in_line(&self, id: &str, body: &Body) -> Result<()> {
        self.db.execute("UPDATE line SET body = ? WHERE id = ?", params![serde_json::to_string(body)?, id])?;
        Ok(())
    }

    /// The whole line in its new order.
    pub fn order_line(&self, ids: &[String]) -> Result<()> {
        self.whole(|| {
            for (place, id) in ids.iter().enumerate() {
                self.db.execute("UPDATE line SET place = ? WHERE id = ?", params![place as i64, id])?;
            }
            Ok(())
        })
    }

    pub fn put_first(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE line SET first = 1 WHERE id = ?", [id])?;
        Ok(())
    }

    /// `false` brings it back.
    pub fn take_from_line(&self, id: &str, away: bool) -> Result<()> {
        self.db.execute("UPDATE line SET gone = ? WHERE id = ?", params![away.then(now), id])?;
        Ok(())
    }

    /// It is said.
    pub fn leave_line(&self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM line WHERE id = ?", [id])?;
        Ok(())
    }

    /// For good, with what was taken away before this moment.
    pub fn sweep_line(&self, before: &str) -> Result<Vec<LineRow>> {
        let gone = self.all(&format!("{LINE} WHERE gone < ?"), [before], line_row)?;
        self.db.execute("DELETE FROM line WHERE gone < ?", [before])?;
        Ok(gone)
    }

    /// Nothing of it is said any more.
    pub fn drop_line(&self, chat: &str) -> Result<()> {
        self.db.execute("DELETE FROM line WHERE chat = ?", [chat])?;
        Ok(())
    }

    pub fn set_goes_on(&self, chat: &str, when: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE chat SET goes_on = ? WHERE id = ?", params![when, chat])?;
        Ok(())
    }
}
