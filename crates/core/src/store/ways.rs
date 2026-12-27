//! What was put aside when the person went back, and what the conversations knew at each end of an answer.

use std::collections::{BTreeMap, HashMap, HashSet};

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};
use serde::{Deserialize, Serialize};

use super::{INDEX, MemberRow, Store, TOLD, Writing, fold, words_of};
use crate::model::{Body, Branch, ChatEvent, TurnStatus};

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

const WAY: &str = "SELECT id, chat, line, after, member, first, until, picks, knows, rowid FROM way";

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

impl Store {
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

    /// A chat, or a way of it, without the words.
    pub fn lightly(&self, line: &str) -> Result<Vec<Light>> {
        let sql = format!(
            "SELECT seq, member, kind, CASE WHEN kind IN {TOLD} THEN json_extract(body, '$.to') END,
            CASE WHEN kind = 'read' THEN json_extract(body, '$.of') END, CASE WHEN kind = 'read' THEN json_extract(body, '$.during') END,
            at, CASE WHEN kind = 'turn' THEN json_extract(body, '$.status') = 'stopped' ELSE 0 END
            FROM event WHERE chat = ? ORDER BY seq"
        );
        self.all(&sql, [line], |row| {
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

    /// Those that hang at a line, in the order in which they were begun.
    pub fn ways(&self, line: &str) -> Result<Vec<WayRow>> {
        self.all(&format!("{WAY} WHERE line = ? ORDER BY first"), [line], way)
    }

    pub fn way(&self, id: &str) -> Result<Option<WayRow>> {
        Ok(self.one(&format!("{WAY} WHERE id = ?"), [id], way).optional()?)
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
}

impl Writing<'_> {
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

    pub fn set_knows(&self, member: &str, knows: &Knows) -> Result<()> {
        let sql = "UPDATE member SET session = ?, seen = ?, told = ?, role_told = ? WHERE id = ?";
        self.db.execute(sql, params![knows.session, knows.seen, knows.told, knows.role_told, member])?;
        Ok(())
    }

    pub fn set_back(&self, member: &str, back: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET back = ? WHERE id = ?", params![back, member])?;
        Ok(())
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

    /// Something before the end of the chat has become another one.
    pub fn turn(&self, chat: &str) -> Result<()> {
        self.db.execute("UPDATE chat SET turned = turned + 1 WHERE id = ?", [chat])?;
        Ok(())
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
                    None => body = Body::Turn { status: TurnStatus::Done, problem: None, works: None },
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
}
