//! What of the store goes into a copy, and how it comes back from one.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use anyhow::{Context as _, Result};
use rusqlite::types::ValueRef;
use rusqlite::{Connection, OptionalExtension as _, params};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use super::members::MIND;
use super::{INDEX, Knows, NEWS, SAID, Store, Writing, fold, words_of};
use crate::bounds::{self, Place};
use crate::brief::Brief;
use crate::digest::Lists as _;
use crate::model::{Begun, Body, Repeat};
use crate::{begun, word};

/// All that a copy has. A table that is not named here stays out, and so does every new one until somebody has thought about
/// it: the connected devices with their keys never leave this Mac.
const COPIED: [&str; 14] = [
    "project",
    "chat",
    "member",
    "event",
    "turn",
    "way",
    "setting",
    "role",
    "repeat",
    "source",
    "shared_source",
    "unwanted_source",
    "digest",
    "spent",
];
/// Where paths are. They begin with the home folder of the Mac that the copy is from.
const PATHS: [(&str, &str); 5] = [
    ("project", "path"),
    ("chat", "folder"),
    ("source", "path"),
    ("shared_source", "path"),
    ("unwanted_source", "path"),
];
/// What the core notes for itself, by the beginning of the name: only where conversations of the terminal go on, which quick
/// replies nobody wants to see again, what was begun and not sent, how far agents go, and how hard each of them is to think.
const NOTED: [&str; 6] = ["session ", "terminal ", MIND, REPLIES, begun::KEPT, bounds::KEPT];
const REPLIES: &str = "replies";
/// Settings with which agents do more without asking: a new chat that never asks, and tools that were allowed for good.
const FREER: &str = "name = 'mode' AND value = '\"full\"' OR name = 'allowed' AND value NOT IN ('[]', 'null')";

/// Writes a store of its own with everything that belongs into a copy, and says how many chats that are. `live` may be in use.
pub fn write(live: &Path, to: &Path) -> Result<i64> {
    // The empty tables, as this version has them.
    drop(Store::open(to)?);
    let db = Connection::open(to)?;
    // One file and nothing beside it. Nobody misses it when the Mac loses its power.
    db.pragma_update(None, "journal_mode", "DELETE")?;
    db.pragma_update(None, "synchronous", "OFF")?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute("ATTACH ? AS live", [live.to_string_lossy()])?;
    let change = db.unchecked_transaction()?;
    for table in COPIED {
        let sql = "SELECT group_concat(name) FROM pragma_table_info(?)";
        let columns: String = change.query_row(sql, [table], |row| row.get(0))?;
        change.execute_batch(&format!(
            "DELETE FROM main.{table}; INSERT INTO main.{table}({columns}) SELECT {columns} FROM live.{table};"
        ))?;
    }
    for beginning in NOTED {
        let sql = "INSERT INTO main.own SELECT name, value FROM live.own WHERE substr(name, 1, length(?1)) = ?1";
        change.execute(sql, [beginning])?;
    }
    let chats = change.query_row("SELECT count(*) FROM main.chat WHERE deleted IS NULL", [], |row| row.get(0))?;
    change.commit()?;
    db.execute_batch("DETACH live; VACUUM;")?;
    Ok(chats)
}

/// The events of a chat (?1) with all that was put aside in it. By their numbers they stand in one order.
const OF_CHAT: &str = "chat IN (SELECT ?1 UNION ALL SELECT id FROM copy.way WHERE chat = ?1)";
/// Where paths are inside of an event, by its kind.
const PATHS_INSIDE: [(&str, &str); 2] = [("moved", "$.from.folder"), ("moved", "$.to.folder")];
/// Where a project is named inside of an event. The same folder may be another project where it comes back to.
const PROJECTS_INSIDE: [(&str, &str); 2] = [("moved", "$.from.projectId"), ("moved", "$.to.projectId")];
/// Where one event speaks of another by its number, which is another one after it came back.
const NUMBERS: [(&str, &str); 2] = [("read", "$.of"), ("read", "$.during")];

/// On another Mac the home folder may have another name, and everything in it lies elsewhere.
pub fn move_home(copy: &Path, from: &str, to: &str) -> Result<()> {
    let db = Connection::open(copy)?;
    for (table, column) in PATHS {
        let sql = format!(
            "UPDATE OR IGNORE {table} SET {column} = ?2 || substr({column}, length(?1) + 1)
             WHERE {column} = ?1 OR substr({column}, 1, length(?1) + 1) = ?1 || '/'"
        );
        db.execute(&sql, [from, to])?;
    }
    for (kind, field) in PATHS_INSIDE {
        let sql = "UPDATE event SET body = json_set(body, ?4, ?2 || substr(json_extract(body, ?4), length(?1) + 1))
             WHERE kind = ?3 AND (json_extract(body, ?4) = ?1 OR substr(json_extract(body, ?4), 1, length(?1) + 1) = ?1 || '/')";
        db.execute(sql, [from, to, kind, field])?;
    }
    Ok(())
}

impl Store {
    /// Is another one whenever a copy would be another one. How the limits were spent does not count: that never stands still.
    pub fn stamp(&self) -> Result<String> {
        let mut sum = Sha256::new();
        for table in COPIED.into_iter().filter(|table| !["event", "spent"].contains(table)) {
            let many = self.db.prepare(&format!("SELECT * FROM {table}"))?.column_count();
            let order = if many > 1 { "1, 2" } else { "1" };
            let mut query = self.db.prepare(&format!("SELECT * FROM {table} ORDER BY {order}"))?;
            let mut rows = query.query([])?;
            while let Some(row) = rows.next()? {
                for place in 0..many {
                    match row.get_ref(place)? {
                        ValueRef::Null => sum.update([0]),
                        ValueRef::Integer(number) => sum.update(number.to_le_bytes()),
                        ValueRef::Real(number) => sum.update(number.to_le_bytes()),
                        ValueRef::Text(bytes) | ValueRef::Blob(bytes) => {
                            sum.update((bytes.len() as u64).to_le_bytes());
                            sum.update(bytes);
                        }
                    }
                }
            }
        }
        // Half an hour of writing that was not sent is worth a copy, and so is a boundary or how hard somebody is to think.
        let noted = [begun::KEPT, bounds::KEPT, MIND].into_iter().map(|beginning| self.owns(beginning));
        for (name, kept) in noted.collect::<Result<Vec<_>>>()?.into_iter().flatten() {
            for bytes in [name.as_bytes(), kept.as_slice()] {
                sum.update((bytes.len() as u64).to_le_bytes());
                sum.update(bytes);
            }
        }
        let sql = "SELECT coalesce(max(seq), 0), count(*) FROM event";
        let (last, many): (i64, i64) = self.db.query_row(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))?;
        sum.update(last.to_le_bytes());
        sum.update(many.to_le_bytes());
        Ok(sum.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
    }

    /// Beside this store lies what `write` has made, opened once by itself, so that it has the tables of this version.
    pub fn attach(&self, copy: &Path) -> Result<()> {
        // The one before it may have broken off in the middle, and would be in the way for as long as the app runs.
        let _ = self.db.execute_batch("DETACH copy");
        self.db.execute("ATTACH ? AS copy", [copy.to_string_lossy()])?;
        Ok(())
    }

    pub fn detach(&self) -> Result<()> {
        self.db.execute_batch("DETACH copy")?;
        Ok(())
    }

    /// Its chats that are not here, neither among the others nor in the trash, the latest first. What lay in the trash then is
    /// not wanted back.
    pub fn missing_from_copy(&self) -> Result<Vec<String>> {
        let sql = "SELECT id FROM copy.chat WHERE deleted IS NULL AND id NOT IN (SELECT id FROM main.chat)
            ORDER BY updated DESC";
        self.all(sql, [], |row| row.get(0))
    }
}

impl Writing<'_> {
    /// Everything around the chats. Somebody who has nothing yet gets all of it. Otherwise what is here stays as it is, and only
    /// what the chats that come back need comes with them.
    /// Says whether something was left out that would let agents go further: that is asked about in a profile, one by one, and a copy may be
    /// made by anybody as well.
    pub fn take_surroundings(&self, is_empty: bool) -> Result<bool> {
        const NEW: &str = "SELECT id FROM copy.chat WHERE deleted IS NULL AND id NOT IN (SELECT id FROM main.chat)";
        self.whole(|| {
            self.db.execute_batch(
                "DROP TABLE IF EXISTS temp.overview;
                 CREATE TEMP TABLE comes AS SELECT id FROM copy.project c
                    WHERE NOT EXISTS (SELECT 1 FROM main.project m WHERE m.path = c.path OR m.id = c.id);
                 INSERT INTO main.project(id, name, path, gone) SELECT id, name, path, gone FROM copy.project
                    WHERE id IN (SELECT id FROM comes);",
            )?;
            // The same folder may be another project here.
            for table in ["source", "unwanted_source"] {
                let sql = format!(
                    "INSERT OR IGNORE INTO main.{table}(project, path) SELECT m.id, c.path FROM copy.{table} c
                        JOIN copy.project p ON p.id = c.project JOIN main.project m ON m.path = p.path
                        WHERE ? OR p.id IN (SELECT id FROM comes)"
                );
                self.db.execute(&sql, [is_empty])?;
            }
            self.db.execute(
                "CREATE TEMP TABLE overview AS SELECT m.id AS project, p.id AS was, d.body AS body FROM copy.digest d
                    JOIN copy.project p ON p.id = d.project JOIN main.project m ON m.path = p.path
                    WHERE (? OR p.id IN (SELECT id FROM comes)) AND m.id NOT IN (SELECT project FROM main.digest)",
                [is_empty],
            )?;
            self.db.execute_batch("INSERT INTO main.digest(project, body) SELECT project, body FROM temp.overview")?;
            let or = if is_empty { "REPLACE" } else { "IGNORE" };
            let sql = format!(
                "INSERT OR {or} INTO main.role(id, name, words, mode) SELECT id, name, words, mode FROM copy.role
                    WHERE ? OR id IN (SELECT role FROM copy.member WHERE chat IN ({NEW})) ORDER BY place"
            );
            self.db.execute(&sql, [is_empty])?;
            let mut is_less = false;
            if is_empty {
                let sql = format!("SELECT EXISTS(SELECT 1 FROM copy.setting WHERE {FREER})");
                is_less = self.db.query_row(&sql, [], |row| row.get(0))?;
                self.db.execute_batch(&format!(
                    "INSERT OR REPLACE INTO main.setting(name, value) SELECT name, value FROM copy.setting WHERE NOT ({FREER});"
                ))?;
                self.db.execute_batch(
                    "INSERT OR IGNORE INTO main.shared_source(path) SELECT path FROM copy.shared_source ORDER BY rowid;
                     INSERT INTO main.spent SELECT account, key, used, resets, at FROM copy.spent
                        WHERE NOT EXISTS (SELECT 1 FROM main.spent);",
                )?;
            }
            // Whoever has none gets back those that were there, or an agent would go further than it was let.
            let sql = "INSERT OR IGNORE INTO main.own(name, value) SELECT ?1 || m.id, o.value FROM copy.own o
                JOIN copy.project p ON o.name = ?1 || p.id JOIN main.project m ON m.path = p.path
                WHERE ?2 OR p.id IN (SELECT id FROM comes)";
            self.db.execute(sql, params![Place::Project("").name(), is_empty])?;
            if is_empty {
                self.take_own(&Place::Everywhere.name())?;
            }
            self.db.execute_batch("DROP TABLE comes")?;
            if is_empty && let Some(kept) = self.noted_in_copy(REPLIES)? {
                // The rest is counted anew: it speaks of messages by numbers that they do not have here.
                self.keep_own(REPLIES, json!({ "never": kept["never"] }).to_string().as_bytes())?;
            }
            if is_empty {
                self.take_begun(None)?;
            }
            Ok(is_less)
        })
    }

    /// What was begun in this chat, or in none yet, and not sent. It goes only with a press, so nothing speaks by itself.
    fn take_begun(&self, chat: Option<&str>) -> Result<()> {
        let sql = "SELECT name, value FROM copy.own WHERE substr(name, 1, length(?1)) = ?1 ORDER BY rowid";
        let all: Vec<(String, Vec<u8>)> = self.all(sql, [begun::KEPT], |row| Ok((row.get(0)?, row.get(1)?)))?;
        for (name, kept) in all {
            if !serde_json::from_slice::<Begun>(&kept).is_ok_and(|begun| begun.chat_id.as_deref() == chat) {
                continue;
            }
            if chat.is_some() {
                // It was over here only because its chat was erased.
                self.db.execute("DELETE FROM main.done WHERE key = ?", [&name])?;
            } else if self.recall(&name)?.is_some() {
                // Sent or thrown away here since then.
                continue;
            }
            self.keep_own(&name, &kept)?;
        }
        Ok(())
    }

    /// An overview says up to which event it knows its project, and here the events have other numbers. To be called when all
    /// chats are back.
    pub fn renumber_overviews(&self) -> Result<()> {
        let came: Vec<(String, String, String)> =
            self.all("SELECT project, was, body FROM temp.overview", [], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?;
        for (project, was, body) in came {
            let Ok(mut overview) = serde_json::from_str::<Value>(&body) else { continue };
            let sql = format!(
                "SELECT count(*) FROM copy.chat c JOIN copy.event e ON e.chat = c.id
                WHERE c.project = ? AND c.deleted IS NULL AND e.kind IN {NEWS} AND e.seq > ?"
            );
            let news: i64 = self.db.query_row(&sql, params![was, overview["seq"].as_i64()], |row| row.get(0))?;
            overview["seq"] = if news == 0 { self.last_word(&project)? } else { 0 }.into();
            let sql = "UPDATE main.digest SET body = ? WHERE project = ? AND body = ?";
            self.db.execute(sql, params![overview.to_string(), project, body])?;
        }
        self.db.execute_batch("DROP TABLE temp.overview")?;
        Ok(())
    }

    fn take_own(&self, name: &str) -> Result<()> {
        let sql = "INSERT OR REPLACE INTO main.own(name, value) SELECT name, value FROM copy.own WHERE name = ?";
        self.db.execute(sql, [name])?;
        Ok(())
    }

    fn noted_in_copy(&self, name: &str) -> Result<Option<Value>> {
        let sql = "SELECT value FROM copy.own WHERE name = ?";
        let noted: Option<Vec<u8>> = self.db.query_row(sql, [name], |row| row.get(0)).optional()?;
        Ok(noted.and_then(|noted| serde_json::from_slice(&noted).ok()))
    }

    /// One chat of the copy, with everything that was said in it. Its events get new numbers behind all others: the old ones
    /// may belong to something else by now.
    pub fn take_chat(&self, id: &str) -> Result<()> {
        // What waits for room has been promised the next numbers.
        self.write_owed()?;
        self.whole(|| {
            let db = &self.db;
            // The same folder may be another project here.
            db.execute(
                "INSERT INTO main.chat(id, project, title, created, updated, archived, checked_by, rounds, stage, folder,
                    turned, branch_of, branch_at)
                 SELECT c.id, (SELECT m.id FROM main.project m JOIN copy.project p ON p.path = m.path WHERE p.id = c.project),
                    c.title, c.created, c.updated, c.archived, c.checked_by, c.rounds, c.stage, c.folder,
                    c.turned, c.branch_of, c.branch_at
                 FROM copy.chat c WHERE c.id = ?",
                [id],
            )?;
            // A chat that goes on is no use without its project.
            db.execute(
                "UPDATE main.project SET gone = 0 WHERE id = (SELECT project FROM main.chat WHERE id = ? AND archived = 0)",
                [id],
            )?;
            db.execute(
                "INSERT INTO main.member(id, chat, account, model, mode, session, gone, after_plan, role, role_told, back)
                 SELECT id, chat, account, model, mode, session, gone, after_plan, role, role_told, back
                 FROM copy.member WHERE chat = ? ORDER BY place",
                [id],
            )?;
            let sql = format!(
                "INSERT INTO main.event(chat, member, at, kind, body)
                 SELECT chat, member, at, kind, body FROM copy.event WHERE {OF_CHAT} ORDER BY seq"
            );
            db.execute(&sql, [id])?;
            let sql = format!("SELECT min(seq) FROM main.event WHERE {OF_CHAT}");
            let first: Option<i64> = db.query_row(&sql, [id], |row| row.get(0))?;
            let up_to = format!("SELECT count(*) FROM copy.event WHERE {OF_CHAT} AND seq <= ?2");
            let now = |seq: Option<i64>| -> Result<Option<i64>> {
                let Some(seq) = seq else { return Ok(None) };
                let many: i64 = db.prepare_cached(&up_to)?.query_row(params![id, seq], |row| row.get(0))?;
                Ok(Some(first.filter(|_| many > 0).map_or(0, |first| first + many - 1)))
            };
            let new = |seq: i64| now(Some(seq)).map(Option::unwrap_or_default);
            for (kind, field) in PROJECTS_INSIDE {
                const SAME: &str = "SELECT m.id FROM main.project m JOIN copy.project p ON p.path = m.path
                    WHERE p.id = json_extract(body, ?3)";
                let sql = format!(
                    "UPDATE main.event SET body = json_set(body, ?3, ({SAME})) WHERE {OF_CHAT} AND kind = ?2 AND EXISTS ({SAME})"
                );
                db.execute(&sql, [id, kind, field])?;
            }
            for (kind, field) in NUMBERS {
                let sql = format!(
                    "SELECT seq, json_extract(body, ?3) FROM main.event
                     WHERE {OF_CHAT} AND kind = ?2 AND json_extract(body, ?3) IS NOT NULL"
                );
                let there: Vec<(i64, i64)> =
                    self.all(&sql, [id, kind, field], |row| Ok((row.get(0)?, row.get(1)?)))?;
                for (seq, number) in there {
                    let sql = "UPDATE main.event SET body = json_set(body, ?, ?) WHERE seq = ?";
                    db.execute(sql, params![field, now(Some(number))?, seq])?;
                }
            }
            self.take_versions(id, new)?;
            let sql = "SELECT looked, branch_end FROM copy.chat WHERE id = ?";
            let (looked, end) = db.query_row(sql, [id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            let sql = "UPDATE main.chat SET looked = ?, branch_end = ? WHERE id = ?";
            db.execute(sql, params![now(looked)?.unwrap_or(0), now(end)?, id])?;
            let sql = "SELECT id, seen, told FROM copy.member WHERE chat = ?";
            let members: Vec<(String, Option<i64>, Option<i64>)> =
                self.all(sql, [id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
            for (member, seen, told) in members {
                db.execute(
                    "UPDATE main.member SET seen = ?, told = ? WHERE id = ?",
                    params![now(seen)?.unwrap_or(0), now(told)?, member],
                )?;
                self.take_own(&format!("{MIND}{member}"))?;
                let name = format!("terminal {member}");
                if let Some(mut mark) = self.noted_in_copy(&name)? {
                    mark["seq"] = now(mark["seq"].as_i64())?.into();
                    self.keep_own(&name, mark.to_string().as_bytes())?;
                }
            }
            db.execute(
                "INSERT OR REPLACE INTO main.own SELECT name, value FROM copy.own
                 WHERE substr(name, 1, 8) = 'session ' AND value = CAST(? AS BLOB)",
                [id],
            )?;
            self.take_begun(Some(id))?;
            self.take_own(&Place::Chat(id).name())?;
            // What the person has written in its overview is as much theirs as the chat, and every line of it leads to a message.
            let sql = "SELECT body FROM copy.digest WHERE project = ?";
            let brief: Option<String> = db.query_row(sql, [id], |row| row.get(0)).optional()?;
            if let Some(mut brief) = brief.and_then(|body| serde_json::from_str::<Brief>(&body).ok()) {
                brief.seq = now(Some(brief.seq))?.unwrap_or(0);
                for item in brief.lists().into_iter().flatten() {
                    item.from = now(item.from)?;
                }
                self.keep_brief(id, &brief)?;
            }
            // Nothing begins to speak by itself on a Mac that has just been set up.
            let sql = "SELECT body FROM copy.repeat WHERE chat = ?";
            for body in self.all(sql, [id], |row| row.get::<_, String>(0))? {
                if let Ok(repeat) = serde_json::from_str::<Repeat>(&body) {
                    self.keep_repeat(&Repeat { on: false, next: None, ..repeat })?;
                }
            }
            let sql = format!("SELECT seq, body FROM main.event WHERE {OF_CHAT} AND kind IN {SAID}");
            for (seq, body) in self.all(&sql, [id], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))? {
                if let Ok(body) = serde_json::from_str::<Body>(&body)
                    && let Some(text) = words_of(&body)
                {
                    db.prepare_cached(INDEX)?.execute(params![seq, fold(text), id])?;
                }
            }
            Ok(())
        })
        .context(word!("Чат из копии не вернулся", "A chat could not be brought back from the copy"))
    }

    /// What was put aside in a chat, and where the conversations of its agents stood at each answer. `new`: the number that an
    /// event has here.
    fn take_versions(&self, chat: &str, new: impl Fn(i64) -> Result<i64>) -> Result<()> {
        let sql =
            "SELECT id, line, member, after, first, until, picks, knows FROM copy.way WHERE chat = ? ORDER BY rowid";
        type Way = (String, String, Option<String>, i64, i64, i64, String, String);
        let ways: Vec<Way> = self.all(sql, [chat], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get(6)?, row.get(7)?))
        })?;
        for (id, line, member, after, first, until, picks, knows) in ways {
            let mut picks: BTreeMap<String, i64> = serde_json::from_str(&picks)?;
            for seq in picks.values_mut() {
                *seq = new(*seq)?;
            }
            let mut knows: BTreeMap<String, Knows> = serde_json::from_str(&knows)?;
            for known in knows.values_mut() {
                (known.seen, known.told) = (new(known.seen)?, new(known.told)?);
                if let Some(mark) = &mut known.mark {
                    mark["seq"] = mark["seq"].as_i64().map(&new).transpose()?.into();
                }
            }
            self.db.execute(
                "INSERT INTO main.way(id, chat, line, member, after, first, until, picks, knows)
                 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
                params![
                    id,
                    chat,
                    line,
                    member,
                    new(after)?,
                    new(first)?,
                    new(until)?,
                    serde_json::to_string(&picks)?,
                    serde_json::to_string(&knows)?
                ],
            )?;
        }
        let sql = format!(
            "SELECT seq, member, session, place, seen, told, role_told FROM copy.turn
             WHERE seq IN (SELECT seq FROM copy.event WHERE {OF_CHAT})"
        );
        type Turn = (i64, String, String, Option<String>, i64, i64, Option<String>);
        let turns: Vec<Turn> = self.all(&sql, [chat], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get(6)?))
        })?;
        for (seq, member, session, place, seen, told, role_told) in turns {
            self.db.execute(
                "INSERT INTO main.turn(seq, member, session, place, seen, told, role_told) VALUES(?, ?, ?, ?, ?, ?, ?)",
                params![new(seq)?, member, session, place, new(seen)?, new(told)?, role_told],
            )?;
        }
        Ok(())
    }

    /// Where a chat has branched off is said by a number of the other one, which may have come back with other numbers. To be
    /// called when all chats are back, with those that came. Gives the chats that are not what they were a moment ago.
    pub fn renumber_branches(&self, came: &[String]) -> Result<Vec<String>> {
        let sql = "SELECT id, branch_of, branch_at FROM main.chat WHERE branch_of IS NOT NULL AND branch_at > 0";
        let branches: Vec<(String, String, i64)> =
            self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let mut others = Vec::new();
        for (id, of, at) in branches {
            if !came.contains(&id) && !came.contains(&of) {
                continue;
            }
            // Nothing is ever taken out of a chat, so an event keeps its place among the others.
            let sql = format!("SELECT count(*) FROM copy.event WHERE {OF_CHAT} AND seq <= ?2");
            let many: i64 = self.db.query_row(&sql, params![of, at], |row| row.get(0))?;
            let sql =
                "SELECT seq FROM main.event WHERE chat IN (SELECT ?1 UNION ALL SELECT id FROM main.way WHERE chat = ?1)
                ORDER BY seq LIMIT 1 OFFSET ?2";
            let new: Option<i64> =
                self.db.query_row(sql, params![of, many - 1], |row| row.get(0)).optional()?.filter(|_| many > 0);
            let sql = "UPDATE main.chat SET branch_at = ? WHERE id = ?";
            self.db.execute(sql, params![new.unwrap_or(0), id])?;
            others.push(id);
        }
        Ok(others)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_table_is_thought_about_before_it_goes_into_a_copy() {
        // What still waits in the line of a chat would be said by itself on a Mac that has just been set up.
        const LEFT_OUT: [&str; 9] = ["device", "passkey", "link", "push", "own", "done", "words", "reading", "line"];
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("x.db")).unwrap();
        let sql = "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'words_%'";
        for table in store.all(sql, [], |row| row.get::<_, String>(0)).unwrap() {
            let is_known = COPIED.contains(&table.as_str()) || LEFT_OUT.contains(&table.as_str());
            assert!(is_known, "does {table} belong into a copy, or has it something that must stay on this Mac?");
        }
        // No number inside of an event is forgotten: what stands there as `i64` is one.
        let model = include_str!("../model.rs");
        let body = &model[model.find("pub enum Body {").unwrap()..];
        let body = &body[..body.find("\n}\n").unwrap()];
        assert_eq!(body.matches("i64").count(), NUMBERS.len(), "which event speaks of another by its number?");
        // And no place, which is a project and a folder.
        assert_eq!(body.matches("Spot").count(), PATHS_INSIDE.len(), "which event names a folder?");
        assert_eq!(PATHS_INSIDE.len(), PROJECTS_INSIDE.len());
        // And no path in it is forgotten when the home folder has another name.
        for table in COPIED {
            let sql = "SELECT name FROM pragma_table_info(?) WHERE name IN ('path', 'folder')";
            for column in store.all(sql, [table], |row| row.get::<_, String>(0)).unwrap() {
                assert!(PATHS.contains(&(table, column.as_str())), "{table}.{column}");
            }
        }
    }
}
