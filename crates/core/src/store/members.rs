//! The members of the chats, what each has heard, and what it still has to hear.

use std::collections::HashSet;
use std::time::Duration;

use anyhow::Result;
use rusqlite::{OptionalExtension as _, Row, params};

use super::{EVENT, Store, TOLD, Writing, event, text_of};
use crate::accounts::AccountRef;
use crate::mind::{Beside, Mind};
use crate::model::{Body, ChatEvent, Mode, TurnStatus};

/// What is kept of a member that has no place in the tables: a new one would shut the way back to the app before (docs/how-to/store.md).
pub(super) const MIND: &str = "mind ";

/// The last one is kept under `MIND`.
pub(super) const MEMBER: &str = "SELECT id, chat, account, model, mode, session, seen, busy, after_plan, coalesce(told, seen), role, role_told, back,
    (SELECT value FROM own WHERE name = 'mind ' || member.id) FROM member";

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
    /// How hard it is to think, and what has worked last.
    pub beside: Beside,
}

fn member(row: &Row) -> rusqlite::Result<MemberRow> {
    let account: String = row.get(2)?;
    let (provider, name) = account.split_once('/').unwrap_or(("claude", crate::accounts::OWN));
    let provider = crate::provider::Provider::ALL.into_iter().find(|p| p.key() == provider);
    let mode: String = row.get(4)?;
    let after_plan: Option<String> = row.get(8)?;
    let beside: Option<Vec<u8>> = row.get(13)?;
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
        beside: beside.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default(),
    })
}

impl Store {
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

    pub fn everyone(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE gone = 0"), [], member)
    }

    /// Whose program answers for a member, also for those who have left.
    pub fn providers(&self) -> Result<std::collections::HashMap<String, crate::provider::Provider>> {
        let all = self.all("SELECT id, account FROM member", [], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?;
        Ok(all.into_iter().filter_map(|(id, account)| Some((id, AccountRef::parse(&account).ok()?.provider))).collect())
    }

    pub fn uses(&self, account: &AccountRef) -> Result<i64> {
        let sql = "SELECT count(*) FROM member WHERE account = ? AND gone = 0 AND busy = 1";
        Ok(self.one(sql, [account.id()], |row| row.get(0))?)
    }

    pub fn unfinished(&self) -> Result<Vec<MemberRow>> {
        self.all(&format!("{MEMBER} WHERE busy = 1"), [], member)
    }

    /// How the last answer of a member has ended.
    pub fn how_it_ended(&self, member: &str) -> Result<Option<TurnStatus>> {
        let sql = format!(
            "{EVENT} WHERE chat = (SELECT chat FROM member WHERE id = ?1) AND member = ?1 AND kind = 'turn' ORDER BY seq DESC LIMIT 1"
        );
        let last = self.one(&sql, [member], event).optional()?;
        Ok(last.and_then(|event| if let Body::Turn { status, .. } = event.body { Some(status) } else { None }))
    }

    /// When the last answer of a member has ended.
    pub fn last_end(&self, member: &MemberRow) -> Result<Option<String>> {
        let sql = "SELECT at FROM event WHERE chat = ? AND member = ? AND kind = 'turn' ORDER BY seq DESC LIMIT 1";
        Ok(self.one(sql, [&member.chat, &member.id], |row| row.get(0)).optional()?)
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

    /// What the person has said since then in any chat that was not thrown away, the latest first.
    pub fn said_since(&self, since: &str, most: usize) -> Result<Vec<Body>> {
        let sql = "SELECT e.body FROM event e JOIN chat c ON c.id = e.chat
            WHERE e.kind = 'user' AND e.at >= ? AND c.deleted IS NULL ORDER BY e.seq DESC LIMIT ?";
        let said = self.all(sql, params![since, most as i64], |row| row.get::<_, String>(0))?;
        Ok(said.iter().filter_map(|body| serde_json::from_str(body).ok()).collect())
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

    /// Messages that a member has not been given yet, oldest first.
    pub fn queue(&self, member: &MemberRow) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND kind IN {TOLD} AND seq > ? AND instr(body, ?) > 0 ORDER BY seq");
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
            "{EVENT} WHERE chat = ? AND kind IN {TOLD} AND seq <= ?
            AND EXISTS (SELECT 1 FROM json_each(body, '$.to') WHERE value = ?) ORDER BY seq DESC LIMIT 1"
        );
        Ok(self.one(&sql, params![member.chat, member.seen, member.id], event).optional()?)
    }

    /// Which message it was given before this one. Up to there its conversation has heard everything for certain.
    pub fn given_before(&self, member: &MemberRow, seq: i64) -> Result<i64> {
        let sql = format!(
            "SELECT coalesce(max(seq), 0) FROM event WHERE chat = ? AND kind IN {TOLD} AND seq < ?
            AND EXISTS (SELECT 1 FROM json_each(body, '$.to') WHERE value = ?)"
        );
        Ok(self.one(&sql, params![member.chat, seq, member.id], |row| row.get(0))?)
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
}

impl Writing<'_> {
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

    /// What the person has chosen for this one.
    pub fn set_mind(&self, member: &MemberRow, mind: &Mind) -> Result<()> {
        self.db.execute("UPDATE member SET model = ? WHERE id = ?", params![mind.model, member.id])?;
        self.keep_beside(&member.id, &Beside { effort: mind.effort.clone(), ..member.beside.clone() })
    }

    pub fn keep_beside(&self, member: &str, beside: &Beside) -> Result<()> {
        let name = format!("{MIND}{member}");
        if *beside == Beside::default() {
            self.forget_own(&name)
        } else {
            self.keep_own(&name, &serde_json::to_vec(beside)?)
        }
    }

    pub fn set_session(&self, id: &str, session: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET session = ? WHERE id = ?", params![session, id])?;
        Ok(())
    }

    pub fn set_role(&self, id: &str, role: Option<&str>) -> Result<()> {
        self.db.execute("UPDATE member SET role = ? WHERE id = ?", params![role, id])?;
        Ok(())
    }

    pub fn remove_member(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE member SET gone = 1, busy = 0 WHERE id = ?", [id])?;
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

    pub fn set_busy(&self, id: &str, busy: bool) -> Result<()> {
        self.db.execute("UPDATE member SET busy = ? WHERE id = ?", params![busy, id])?;
        Ok(())
    }

    /// These messages are not for this member any more: its conversation knows them. What the others have said meanwhile it
    /// still has to be told.
    pub fn pass(&self, member: &str, seq: i64) -> Result<()> {
        let sql = "UPDATE member SET told = coalesce(told, seen), seen = max(seen, ?) WHERE id = ?";
        self.db.execute(sql, params![seq, member])?;
        Ok(())
    }

    /// The conversation of this member knows everything up to here.
    pub fn knows(&self, member: &str, seq: i64) -> Result<()> {
        self.db.execute("UPDATE member SET seen = ?1, told = ?1 WHERE id = ?2", params![seq, member])?;
        Ok(())
    }
}
