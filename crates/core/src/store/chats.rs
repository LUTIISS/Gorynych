//! Chats, and what a list of them says of each.

use std::collections::HashMap;

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};

use super::members::MIND;
use super::own::{draft_of, gone_on_of};
use super::{EVENT, SAID, Store, Writing, event, now};
use crate::brief::Brief;
use crate::model::{Body, Branch, ChatEvent, Check, Yours};

pub(super) const CHAT: &str = "SELECT id, project, title, created, updated, archived, deleted, checked_by, rounds, stage, folder,
    (SELECT path FROM project WHERE project.id = chat.project AND project.gone = 1), turned, branch_of, branch_at, branch_end
    FROM chat";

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

pub(super) fn chat(row: &Row) -> rusqlite::Result<ChatRow> {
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

fn found(row: &Row) -> rusqlite::Result<ChatEvent> {
    let body: String = row.get(5)?;
    let body = serde_json::from_str(&body).unwrap_or(Body::Note { text: String::new() });
    Ok(ChatEvent { seq: row.get(0)?, chat_id: row.get(1)?, member_id: row.get(2)?, at: row.get(3)?, body })
}

/// Where words are looked for.
#[derive(Clone, Copy)]
pub enum Among<'a> {
    Chat(&'a str),
    /// All of them without the trash.
    Chats,
    Trash,
}

impl Store {
    pub fn chats(&self) -> Result<Vec<ChatRow>> {
        self.all(&format!("{CHAT} ORDER BY updated DESC"), [], chat)
    }

    pub fn chat(&self, id: &str) -> Result<Option<ChatRow>> {
        Ok(self.one(&format!("{CHAT} WHERE id = ?"), [id], chat).optional()?)
    }

    /// The folder that a chat works in: a working copy, or the one of the project.
    pub fn folder_of(&self, chat: &str) -> Result<Option<String>> {
        let sql = "SELECT coalesce(c.folder, p.path) FROM project p JOIN chat c ON c.project = p.id WHERE c.id = ?";
        Ok(self.one(sql, [chat], |row| row.get(0)).optional()?)
    }

    /// The folders in which a chat has worked before, the first one first, and with which event it has left each of them. What was
    /// said there counted from there.
    pub fn former_folders(&self, chat: &str) -> Result<Vec<(i64, String)>> {
        let sql =
            "SELECT seq, json_extract(body, '$.from.folder') FROM event WHERE chat = ? AND kind = 'moved' ORDER BY seq";
        self.all(sql, [chat], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// The chats that work in a working copy, wherever they lie.
    pub fn chats_in(&self, folder: &str) -> Result<Vec<String>> {
        self.all("SELECT id FROM chat WHERE folder = ?", [folder], |row| row.get(0))
    }

    /// The overview of a chat lies in the same table, under the id of the chat: every id here is random, so none of them is also
    /// the one of a project, and the tables need no new version. It goes when the chat is erased (`erase_chat`).
    pub fn brief(&self, chat: &str) -> Result<Brief> {
        let sql = "SELECT body FROM digest WHERE project = ?";
        let body: Option<String> = self.one(sql, [chat], |row| row.get(0)).optional()?;
        Ok(body.and_then(|body| serde_json::from_str(&body).ok()).unwrap_or_default())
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

    /// When a message was written.
    pub fn time_of(&self, seq: i64) -> Result<Option<String>> {
        Ok(self.one("SELECT at FROM event WHERE seq = ?", [seq], |row| row.get(0)).optional()?)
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

    /// Whom the person has spoken to last.
    pub fn last_said(&self, chat: &str) -> Result<Vec<String>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind = 'user' ORDER BY seq DESC LIMIT 1");
        let last = self.one(&sql, [chat], event).optional()?;
        Ok(last.map_or(Vec::new(), |event| if let Body::User { to, .. } = event.body { to } else { Vec::new() }))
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

    /// What was said and has all of these words in it, the newest first.
    pub fn find(&self, words: &[String], place: Among<'_>, most: usize) -> Result<Vec<ChatEvent>> {
        // The index knows pieces of three letters. Shorter words are looked for in what the longer ones have found.
        let long: Vec<String> = words
            .iter()
            .filter(|word| word.chars().count() >= 3)
            .map(|word| format!("\"{}\"", word.replace('"', "\"\"")))
            .collect();
        let columns = "SELECT e.seq, e.chat, e.member, e.at, e.kind, e.body FROM";
        let (chat, here) = match place {
            Among::Chat(chat) => (Some(chat), "WHERE e.chat = ?1"),
            Among::Chats => (None, "JOIN chat c ON c.id = e.chat WHERE c.deleted IS NULL AND ?1 IS NULL"),
            Among::Trash => (None, "JOIN chat c ON c.id = e.chat WHERE c.deleted IS NOT NULL AND ?1 IS NULL"),
        };
        let said = format!("AND e.kind IN {SAID}");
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
}

impl Writing<'_> {
    pub fn add_chat(&self, id: &str, project: &str, title: &str, folder: Option<&str>) -> Result<()> {
        let now = now();
        self.db.execute(
            "INSERT INTO chat(id, project, title, created, updated, folder) VALUES(?, ?, ?, ?, ?, ?)",
            params![id, project, title, &now, &now, folder],
        )?;
        Ok(())
    }

    pub fn change_chat(&self, id: &str, title: Option<&str>, archived: Option<bool>) -> Result<()> {
        let sql = "UPDATE chat SET title = coalesce(?, title), archived = coalesce(?, archived) WHERE id = ?";
        self.db.execute(sql, params![title, archived, id])?;
        Ok(())
    }

    /// `folder`: a working copy, if it is not the folder of the project. `updated`: when something was said there last.
    pub fn move_chat(&self, chat: &str, project: &str, folder: Option<&str>, updated: &str) -> Result<()> {
        let sql = "UPDATE chat SET project = ?, folder = ?, updated = ? WHERE id = ?";
        self.db.execute(sql, params![project, folder, updated, chat])?;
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

    pub fn look(&self, chat: &str, seq: i64) -> Result<()> {
        self.db.execute("UPDATE chat SET looked = max(looked, ?) WHERE id = ?", params![seq, chat])?;
        Ok(())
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

    pub fn keep_brief(&self, chat: &str, brief: &Brief) -> Result<()> {
        let body = serde_json::to_string(brief)?;
        self.db.execute("INSERT OR REPLACE INTO digest(project, body) VALUES(?, ?)", [chat, &body])?;
        Ok(())
    }

    /// For good.
    pub fn erase_chat(&self, id: &str) -> Result<()> {
        // What was put aside goes with it.
        self.db.execute("UPDATE event SET chat = ?1 WHERE chat IN (SELECT id FROM way WHERE chat = ?1)", [id])?;
        self.db.execute("DELETE FROM words WHERE rowid IN (SELECT seq FROM event WHERE chat = ?)", [id])?;
        self.db.execute("DELETE FROM turn WHERE seq IN (SELECT seq FROM event WHERE chat = ?)", [id])?;
        // What is noted under the names of its members: where their conversations lie on the disk is among it.
        for about in [&draft_of(""), &gone_on_of(""), MIND, crate::sessions::TERMINAL, crate::sessions::RETOLD] {
            self.db
                .execute("DELETE FROM own WHERE name IN (SELECT ?2 || id FROM member WHERE chat = ?1)", [id, about])?;
        }
        for table in ["event", "member", "repeat", "line", "way"] {
            self.db.execute(&format!("DELETE FROM {table} WHERE chat = ?"), [id])?;
        }
        self.db.execute("DELETE FROM digest WHERE project = ?", [id])?;
        self.db.execute("DELETE FROM chat WHERE id = ?", [id])?;
        self.owed.borrow_mut().retain(|owed| owed.event.chat_id != id);
        Ok(())
    }
}
