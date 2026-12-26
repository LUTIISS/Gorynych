//! What was said and done.

use anyhow::Result;
use rusqlite::{OptionalExtension as _, params};

use super::{EVENT, INDEX, Store, Writing, event, fold, now, words_of};
use crate::model::{Body, ChatEvent};
use crate::sorting::Deed;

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

/// What was said after an event. What was put aside meanwhile belongs to no chat that a page could show it in. Asked for as `chat IN (…)`
/// SQLite goes from chat to chat and sorts everything afterwards, in a file on the disk: with every page that comes back, under the lock.
pub(super) fn missed() -> String {
    format!("{EVENT} WHERE seq > ? AND EXISTS (SELECT 1 FROM chat WHERE id = event.chat) ORDER BY seq LIMIT ?")
}

/// Words as they are written in the table.
fn as_stored(words: &str) -> Result<String> {
    Ok(serde_json::to_string(words)?.trim_matches('"').to_owned())
}

impl Store {
    /// The number of the last event in a chat.
    pub fn last_of(&self, chat: &str) -> Result<i64> {
        let sql = "SELECT coalesce(max(seq), 0) FROM event WHERE chat = ?";
        Ok(self.one(sql, [chat], |row| row.get(0))?)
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

    /// The messages of a chat and the actions of one of its members, with their numbers and moments.
    pub fn told(&self, chat: &str, member: &str) -> Result<Vec<(i64, String, Body)>> {
        let sql = "SELECT seq, at, body FROM event WHERE chat = ? AND (kind = 'user' OR kind = 'tool' AND member = ?) ORDER BY seq";
        let stored: Vec<(i64, String, String)> =
            self.all(sql, [chat, member], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let read = |(seq, at, body): (i64, String, String)| Some((seq, at, serde_json::from_str::<Body>(&body).ok()?));
        Ok(stored.into_iter().filter_map(read).collect())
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
}

impl Writing<'_> {
    /// For what a person does. Without room on the disk it is refused.
    pub fn add_event(&self, chat: &str, member: Option<&str>, body: &Body) -> Result<ChatEvent> {
        self.write_owed()?;
        let at = now();
        let seq = self.write_event(None, chat, member, &at, body)?;
        Ok(ChatEvent { seq, chat_id: chat.into(), member_id: member.map(str::to_owned), at, body: body.clone() })
    }

    /// `seq`: the number that was promised, or the next one.
    pub(super) fn write_event(
        &self,
        seq: Option<i64>,
        chat: &str,
        member: Option<&str>,
        at: &str,
        body: &Body,
    ) -> Result<i64> {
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

    pub fn import(&self, from: &Imported) -> Result<Vec<ChatEvent>> {
        self.write_owed()?;
        self.whole(|| self.write_down(from))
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

    /// Something more is known now about what was written down with these numbers.
    pub fn retell(&self, better: &[(i64, Body)]) -> Result<()> {
        for (seq, body) in better {
            let body = serde_json::to_string(body)?;
            self.db.prepare_cached("UPDATE event SET body = ? WHERE seq = ?")?.execute(params![body, seq])?;
        }
        Ok(())
    }
}
