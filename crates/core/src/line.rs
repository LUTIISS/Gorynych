//! What the person says while somebody is at work. It waits in a line, and until its turn comes it can be read, changed,
//! moved and taken away. Only then it becomes a message of the chat. The line stands still after an answer that has not
//! ended well: nobody wants five messages to go into a chat that is broken.

use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use jiff::Timestamp;
use serde::Deserialize;
use uuid::Uuid;

use crate::core::{Core, Inner};
use crate::member::Order;
use crate::model::{Attachment, Body, Chat, Held, HeldBy, IntoWork, LimitWindow, Push, TurnStatus, Waiting};
use crate::store::{ChatRow, LineRow, MemberRow, Writing};
use crate::talk;
use crate::{note, word};

/// Whoever changes a message says so again before this is over. A page that is closed in the middle holds nobody up.
const EDITING: Duration = Duration::from_secs(60);
/// As many files as one message may have.
const MOST_FILES: usize = 10;
/// A setting of the page that is looked into here: whether the line goes as one message.
const SETTING: &str = "line";
const TOGETHER: &str = "together";

/// A message that was said into the running work.
pub(crate) struct Given {
    chat: String,
    /// Whose programs have it and have not read it yet.
    waits: Vec<String>,
    /// It stands in the chat already, because somebody else has read it or could begin with it.
    seq: Option<i64>,
}

/// Only what is named changes.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LineChange {
    pub text: Option<String>,
    pub to: Option<Vec<String>>,
    /// It stands before this one from now on, and at the end when that is empty.
    pub before: Option<String>,
    /// Somebody is writing. Said again every now and then for as long as that is so.
    pub editing: Option<bool>,
    /// Takes back that it was taken away.
    pub back: bool,
}

fn said(row: &LineRow) -> (&str, &[String], &[Attachment]) {
    match &row.body {
        Body::User { text, to, files, .. } => (text, to, files),
        _ => ("", &[], &[]),
    }
}

/// A call has to stand at the very beginning of a message, so it goes alone.
fn is_call(row: &LineRow) -> bool {
    said(row).0.starts_with('/')
}

/// Several messages as one, in their order.
fn together(rows: &[LineRow]) -> Body {
    let texts: Vec<&str> = rows.iter().map(|row| said(row).0).filter(|text| !text.is_empty()).collect();
    let files = rows.iter().flat_map(|row| said(row).2).cloned().collect();
    let flag = |of: fn(&Body) -> bool| rows.iter().all(|row| of(&row.body));
    Body::User {
        text: texts.join("\n\n"),
        to: rows.first().map(|row| said(row).1.to_vec()).unwrap_or_default(),
        files,
        repeated: flag(|body| matches!(body, Body::User { repeated: true, .. })),
        offered: rows.len() == 1 && flag(|body| matches!(body, Body::User { offered: true, .. })),
    }
}

/// Before all others.
fn put_in_front(to: &Writing, row: &LineRow) -> Result<()> {
    let mut order: Vec<String> = to.line(&row.chat)?.into_iter().map(|row| row.id).collect();
    order.retain(|other| *other != row.id);
    order.insert(0, row.id.clone());
    to.order_line(&order)
}

/// Puts it at the end, under the name that the page has given it. A repeat stands there once at most.
pub(crate) fn wait_in_line(to: &Writing, chat: &str, body: &Body, key: &str, repeat: Option<&str>) -> Result<String> {
    if let Some(repeat) = repeat
        && let Some(same) = to.line(chat)?.into_iter().find(|row| row.repeat.as_deref() == Some(repeat))
    {
        return Ok(same.id);
    }
    let id = if key.is_empty() { Uuid::new_v4().to_string() } else { key.to_owned() };
    to.put_in_line(&id, chat, body, repeat)?;
    Ok(id)
}

impl Inner {
    fn read(
        &mut self,
        core: &Core,
        member: &str,
        name: &str,
        during: Option<i64>,
        place: Option<&str>,
    ) -> Result<Option<i64>> {
        let Some(given) = self.given.get_mut(name) else { return Ok(None) };
        given.waits.retain(|other| other != member);
        let (chat, said_as, is_over) = (given.chat.clone(), given.seq, given.waits.is_empty());
        let read = self.store.write(|to| {
            let seq = match said_as {
                Some(seq) => seq,
                None => {
                    let row = to.waiting(name)?.context("it is not in the line")?;
                    let event = to.add_event(&chat, None, &row.body)?;
                    to.leave_line(name)?;
                    let seq = event.seq;
                    to.tell(Push::Event { event });
                    seq
                }
            };
            let event = to.add_event(&chat, Some(member), &Body::Read { of: seq, during })?;
            if let Some(row) = to.member(member)? {
                // Whoever goes back from this message goes on from here (`ways.rs`).
                to.keep_place(&row, event.seq, place)?;
            }
            to.tell(Push::Event { event });
            Ok(seq)
        });
        // When it could not be written down it waits in the line like any other, and the person can do something about it.
        if is_over {
            self.given.remove(name);
        } else if let (Some(given), Ok(seq)) = (self.given.get_mut(name), &read) {
            given.seq = Some(*seq);
        }
        let seq = read?;
        core.send(Push::Chat { chat: self.chat(&chat)? });
        Ok(Some(seq))
    }

    /// Its program was given this message, or a later one of the chat, and has not read it yet.
    pub(crate) fn has_in_hand(&self, member: &str, from: i64) -> bool {
        let is_it =
            |given: &Given| given.seq.is_some_and(|seq| seq >= from) && given.waits.iter().any(|id| id == member);
        self.given.values().any(is_it)
    }

    /// Nobody waits for an answer of this one, and nothing was said to it that it has not begun with.
    fn is_free(&self, member: &MemberRow) -> bool {
        let is_still = !member.busy && !self.is_at_work(&member.id);
        is_still && self.store.queue(member).is_ok_and(|queue| queue.is_empty())
    }

    /// Its last answer has broken off, and it has begun nothing since then.
    fn is_held(&self, member: &MemberRow) -> bool {
        self.is_free(member)
            && self.store.how_it_ended(&member.id).is_ok_and(|end| end.is_some_and(|end| end != TurnStatus::Done))
    }

    /// Somebody of them is busy with what the clock has said the last time.
    pub(crate) fn is_answering(&self, members: &[String], text: &str) -> bool {
        let at_it = |id: &String| {
            let member = self.store.member(id).ok()??;
            let given = self.store.between(&member.chat, member.seen - 1, member.seen + 1).ok()?.into_iter().next()?;
            Some(matches!(given.body, Body::User { repeated: true, text: said, .. } if said == text))
        };
        members.iter().any(|id| at_it(id) == Some(true))
    }

    fn is_edited(&self, id: &str) -> bool {
        self.editing.get(id).is_some_and(|until| *until > Instant::now())
    }

    /// While somebody checks the others, everything belongs to one piece of work, and the line waits for the end of it.
    fn is_checked(&self, chat: &ChatRow, members: &[MemberRow]) -> bool {
        let is_on = chat.check.as_ref().is_some_and(|check| members.iter().any(|member| member.id == check.by));
        is_on && !members.iter().all(|member| self.is_free(member))
    }

    /// Whether what is said now has to wait. What the person types into a line that stands still goes first: it is about what
    /// has just gone wrong.
    pub(crate) fn has_to_wait(&self, chat: &str, to: &[String], by_the_clock: bool) -> Result<bool> {
        let row = self.store.chat(chat)?.context("no chat")?;
        let members = self.store.members(chat)?;
        let mine: Vec<&MemberRow> = members.iter().filter(|member| to.contains(&member.id)).collect();
        let is_held = mine.iter().any(|member| self.is_held(member));
        let is_behind = self.store.line(chat)?.iter().any(|row| said(row).1.iter().any(|id| to.contains(id)));
        let stands_before = if is_held { by_the_clock } else { is_behind };
        Ok(stands_before || self.is_checked(&row, &members) || !mine.iter().any(|member| self.is_free(member)))
    }

    /// What can be said now, more than one when they go together. `anyway`: also after an answer that has not ended well.
    fn due(&self, chat: &str, anyway: bool) -> Result<Vec<LineRow>> {
        let rows = self.store.line(chat)?;
        if rows.is_empty() {
            return Ok(rows);
        }
        let row = self.store.chat(chat)?.context("no chat")?;
        let members = self.store.members(chat)?;
        if row.deleted.is_some() || self.is_checked(&row, &members) {
            return Ok(Vec::new());
        }
        let as_one = self.store.settings()?.get(SETTING).is_some_and(|how| how == TOGETHER);
        // Whoever has something before it. Nothing goes past that.
        let mut behind: HashSet<String> = HashSet::new();
        let mut rows = rows.into_iter().peekable();
        while let Some(first) = rows.next() {
            let to = said(&first).1.to_vec();
            let of = || members.iter().filter(|member| to.contains(&member.id));
            let is_first = to.iter().all(|id| !behind.contains(id));
            let is_held = !anyway && !first.first && of().any(|member| self.is_held(member));
            // Whoever has it in the middle of an answer says by itself when it is read.
            let given = self.given.get(&first.id).map(|given| given.waits.as_slice()).unwrap_or_default();
            let can_begin = |member: &MemberRow| self.is_free(member) && !given.contains(&member.id);
            if is_first && !is_held && !self.is_edited(&first.id) && of().any(can_begin) {
                let is_alone = !as_one || is_call(&first) || self.given.contains_key(&first.id);
                let mut found = vec![first];
                let mut files = said(&found[0]).2.len();
                let fits = |next: &LineRow, files: usize| {
                    let (_, others, more) = said(next);
                    let is_free = !self.is_edited(&next.id) && !self.given.contains_key(&next.id);
                    others == to && !is_call(next) && is_free && files + more.len() <= MOST_FILES
                };
                while !is_alone && let Some(next) = rows.next_if(|next| fits(next, files)) {
                    files += said(&next).2.len();
                    found.push(next);
                }
                return Ok(found);
            }
            behind.extend(to);
        }
        Ok(Vec::new())
    }

    /// Says what can be said, under the lock of whoever has changed something. Gives those who have something to do now.
    pub(crate) fn advance(&mut self, chat: &str, anyway: bool) -> Result<Vec<String>> {
        let mut woken = Vec::new();
        // Only the first one goes in spite of what has happened. How that one ends decides about the others.
        let mut anyway = anyway;
        loop {
            let rows = self.due(chat, anyway)?;
            if rows.is_empty() {
                return Ok(woken);
            }
            anyway = false;
            let body = together(&rows);
            // In the chat and still in the line it would be said twice.
            let seq = self.store.write(|to| {
                let event = to.add_event(chat, None, &body)?;
                rows.iter().try_for_each(|row| to.leave_line(&row.id))?;
                to.set_goes_on(chat, None)?;
                let seq = event.seq;
                to.tell(Push::Event { event });
                Ok(seq)
            })?;
            for row in &rows {
                self.refused.remove(&row.id);
                if let Some(given) = self.given.get_mut(&row.id) {
                    given.seq = Some(seq);
                }
            }
            if let Body::User { to, .. } = body {
                woken.extend(to);
            }
        }
    }

    pub(crate) fn line_of(&self, chat: &str) -> Result<Vec<Waiting>> {
        let rows = self.store.line(chat)?.into_iter();
        let shown = rows.filter_map(|row| {
            let editing = self.is_edited(&row.id);
            let is_given = self.given.contains_key(&row.id);
            let is_refused = self.refused.contains(&row.id).then_some(IntoWork::Refused);
            let now = if is_given { Some(IntoWork::Given) } else { is_refused };
            let LineRow { id, body: Body::User { text, to, files, repeated, .. }, at, first, .. } = row else {
                return None;
            };
            Some(Waiting { id, text, to, files, repeated, at, editing, first, now })
        });
        Ok(shown.collect())
    }

    /// Why the line stands still although nobody is at work.
    pub(crate) fn held(&self, chat: &str) -> Result<Option<Held>> {
        let Some(first) = self.store.line(chat)?.into_iter().next() else { return Ok(None) };
        let to = said(&first).1;
        let members = self.store.members(chat)?;
        let held: Vec<&MemberRow> = members.iter().filter(|one| to.contains(&one.id) && self.is_held(one)).collect();
        if held.is_empty() || first.first || self.given.contains_key(&first.id) {
            return Ok(None);
        }
        let was_stopped =
            |member: &&MemberRow| self.store.how_it_ended(&member.id).is_ok_and(|end| end == Some(TurnStatus::Stopped));
        let by = if held.iter().all(was_stopped) { HeldBy::Stopped } else { HeldBy::Failed };
        let goes_on = self.store.goes_on(chat)?;
        let until = goes_on.clone().or_else(|| held.iter().filter_map(|member| self.limit_until(member)).max());
        let members = held.into_iter().map(|member| member.id.clone()).collect();
        Ok(Some(Held { by, members, until, goes_on: goes_on.is_some() }))
    }

    /// One of the line that can still be changed. What an agent has already cannot.
    fn still_ours(&self, id: &str) -> Result<LineRow> {
        if self.given.contains_key(id) {
            bail!(word!("Это сообщение уже у агента", "The agent already has this message"));
        }
        self.store.waiting(id)?.context(word!("Это сообщение уже отправлено", "This message has already been sent"))
    }

    /// The chat was thrown away with everything that has waited in its line, and nothing of it is said any more.
    pub(crate) fn forget_line(&mut self, chat: &str, line: &[LineRow]) {
        self.given.retain(|_, given| given.chat != chat);
        line.iter().for_each(|row| _ = self.refused.remove(&row.id));
    }

    fn limit_until(&self, member: &MemberRow) -> Option<String> {
        back_at(&self.known.get(&member.account)?.limits, Timestamp::now())
    }
}

/// When the limit comes back that has run out. Of several the last one decides.
fn back_at(limits: &[LimitWindow], now: Timestamp) -> Option<String> {
    let over = limits.iter().filter(|window| window.used >= 100.0).filter_map(|window| window.resets_at.clone());
    let moments = over.filter_map(|at| Some((at.parse::<Timestamp>().ok()?, at)));
    moments.filter(|(moment, _)| *moment > now).max_by_key(|(moment, _)| *moment).map(|(_, at)| at)
}

/// Programs tell a moment in the time of any place, and the store compares the letters.
fn in_our_time(moment: &str) -> Result<String> {
    Ok(moment.parse::<Timestamp>()?.to_string())
}

impl Core {
    /// After something has changed that may have been in the way.
    pub(crate) fn go_on(self: &Arc<Self>, chat: &str, anyway: bool) -> Result<Chat> {
        let (woken, chat) = {
            let mut inner = self.lock();
            let woken = inner.advance(chat, anyway)?;
            let chat = inner.chat(chat)?;
            self.send(Push::Chat { chat: chat.clone() });
            (woken, chat)
        };
        woken.iter().for_each(|id| self.order(id, Order::Wake));
        Ok(chat)
    }

    /// First the answer that has broken off comes to its end, and with that the line goes on by itself. Where there is none
    /// it goes on at once.
    fn take_up(self: &Arc<Self>, chat: &str) -> Result<Chat> {
        let broken = {
            let inner = self.lock();
            inner.store.write(|to| to.set_goes_on(chat, None))?;
            let held = inner.held(chat)?.map(|held| held.members).unwrap_or_default();
            let members = inner.store.members(chat)?.into_iter();
            let is_broken = |member: &MemberRow| {
                held.contains(&member.id) && inner.broken_off(member).is_ok_and(|message| message.is_some())
            };
            members.filter(is_broken).map(|member| member.id).collect::<Vec<_>>()
        };
        broken.iter().for_each(|id| self.order(id, Order::Again));
        self.go_on(chat, broken.is_empty())
    }

    /// The person wants the line to go on after an answer that has not ended well: at once, or when the limit comes back.
    pub fn go_on_with_line(self: &Arc<Self>, chat: &str, then: bool) -> Result<Chat> {
        if then {
            let inner = self.lock();
            let until = inner
                .held(chat)?
                .and_then(|held| held.until)
                .context(word!("Неизвестно, когда вернётся лимит", "Nobody knows when the limit comes back"))?;
            let when = if inner.store.goes_on(chat)?.is_some() { None } else { Some(in_our_time(&until)?) };
            return inner.store.write(|to| {
                to.set_goes_on(chat, when.as_deref())?;
                let chat = inner.chat(chat)?;
                to.tell(Push::Chat { chat: chat.clone() });
                Ok(chat)
            });
        }
        self.take_up(chat)
    }

    /// By the clock: the limits that have run out are back.
    pub fn go_on_when_it_is_time(self: &Arc<Self>) {
        let due = self.lock().store.going_on(&Timestamp::now().to_string()).unwrap_or_default();
        for chat in due {
            if let Err(problem) = self.take_up(&chat) {
                note!("a line did not go on: {problem:#}");
            }
        }
    }

    pub fn change_waiting(self: &Arc<Self>, id: &str, change: &LineChange) -> Result<Chat> {
        let LineChange { text, to: whom, before, editing, back } = change;
        let chat = {
            let mut inner = self.lock();
            let row = inner.still_ours(id)?;
            if row.gone && !back {
                bail!(word!("Этого сообщения уже нет в очереди", "This message is not in the line any more"));
            }
            let is_gone = row.gone;
            let LineRow { chat, body: Body::User { text: old, to: before_that, files, repeated, offered }, .. } = row
            else {
                bail!("not a message");
            };
            let new = if text.is_some() || whom.is_some() {
                let text = text.as_deref().map_or(old.clone(), |text| text.trim().to_owned());
                if text.is_empty() && files.is_empty() {
                    bail!(word!("Пустое сообщение", "The message is empty"));
                }
                crate::core::fits(&text)?;
                let to = match whom {
                    Some(whom) => inner.whom(&chat, whom)?,
                    None => before_that,
                };
                // Changed by hand it is the person's own.
                let offered = offered && text == old;
                Some(Body::User { text, to, files, repeated, offered })
            } else {
                None
            };
            inner.store.write(|to| {
                if is_gone {
                    to.take_from_line(id, false)?;
                }
                if let Some(new) = &new {
                    to.change_in_line(id, new)?;
                }
                if let Some(before) = before {
                    let mut order: Vec<String> = to.line(&chat)?.into_iter().map(|row| row.id).collect();
                    order.retain(|other| other != id);
                    let place = order.iter().position(|other| other == before).unwrap_or(order.len());
                    order.insert(place, id.to_owned());
                    to.order_line(&order)?;
                }
                Ok(())
            })?;
            if new.is_some() {
                inner.editing.remove(id);
            }
            match editing {
                Some(true) => {
                    // In tests everybody has less patience.
                    let while_editing = EDITING.min(self.patience());
                    inner.editing.insert(id.to_owned(), Instant::now() + while_editing);
                    self.look_at_line_again(&chat, while_editing);
                }
                Some(false) => drop(inner.editing.remove(id)),
                None => {}
            }
            chat
        };
        self.go_on(&chat, false)
    }

    /// A page that has gone in the middle of a change does not say so.
    fn look_at_line_again(self: &Arc<Self>, chat: &str, after: Duration) {
        let (core, chat) = (Arc::downgrade(self), chat.to_owned());
        tokio::spawn(async move {
            tokio::time::sleep(after + Duration::from_millis(100)).await;
            if let Some(core) = core.upgrade() {
                let _ = core.go_on(&chat, false);
            }
        });
    }

    /// `change_waiting` can bring it back for a day.
    pub fn drop_waiting(self: &Arc<Self>, id: &str) -> Result<Chat> {
        let chat = {
            let mut inner = self.lock();
            let row = inner.still_ours(id)?;
            inner.store.write(|to| to.take_from_line(id, true))?;
            inner.editing.remove(id);
            inner.refused.remove(id);
            row.chat
        };
        self.go_on(&chat, false)
    }

    /// The work is stopped, and this message is what follows, whatever stood before it.
    pub fn begin_with(self: &Arc<Self>, id: &str) -> Result<Chat> {
        let (chat, at_work) = {
            let inner = self.lock();
            let row = inner
                .store
                .waiting(id)?
                .filter(|row| !row.gone)
                .context(word!("Это сообщение уже отправлено", "This message has already been sent"))?;
            inner.store.write(|to| {
                put_in_front(to, &row)?;
                to.put_first(id)
            })?;
            // With a check everybody works for the same thing.
            let is_checked = inner.store.chat(&row.chat)?.is_some_and(|chat| chat.check.is_some());
            let members = inner.store.members(&row.chat)?.into_iter();
            let at_work: Vec<String> = members
                .filter(|member| (is_checked || said(&row).1.contains(&member.id)) && inner.is_at_work(&member.id))
                .map(|member| member.id)
                .collect();
            (row.chat, at_work)
        };
        at_work.iter().for_each(|id| self.order(id, Order::Stop));
        self.go_on(&chat, false)
    }

    /// Into the running work, without stopping anybody. Whoever is free begins with it, and the others read it at the next
    /// pause of their answers. Where it is read it stands in the chat.
    pub fn say_now(self: &Arc<Self>, id: &str) -> Result<Chat> {
        let (chat, busy) = {
            let mut inner = self.lock();
            let row = inner
                .store
                .waiting(id)?
                .filter(|row| !row.gone)
                .context(word!("Это сообщение уже отправлено", "This message has already been sent"))?;
            if inner.given.contains_key(id) {
                return inner.chat(&row.chat);
            }
            let to = said(&row).1;
            let members = inner.store.members(&row.chat)?.into_iter().filter(|member| to.contains(&member.id));
            let (free, busy): (Vec<_>, Vec<_>) = members.partition(|member| inner.is_free(member));
            let mut busy: Vec<String> = busy.into_iter().map(|member| member.id).collect();
            inner.store.write(|to| {
                put_in_front(to, &row)?;
                // Also after an answer that has not ended well.
                if free.is_empty() { Ok(()) } else { to.put_first(id) }
            })?;
            inner.refused.remove(id);
            if is_call(&row) && !busy.is_empty() {
                // In the middle of an answer a command is only a word.
                inner.refused.insert(id.to_owned());
                busy.clear();
            } else if !busy.is_empty() {
                let given = Given { chat: row.chat.clone(), waits: busy.clone(), seq: None };
                inner.given.insert(id.to_owned(), given);
            }
            (row.chat, busy)
        };
        busy.iter().for_each(|member| self.order(member, Order::Add(id.to_owned())));
        self.go_on(&chat, false)
    }

    /// What a program is given in the middle of its answer. What the others have said comes with the next message.
    pub(crate) fn words_into(&self, name: &str) -> Option<(String, Vec<Attachment>)> {
        let inner = self.lock();
        let given = inner.given.get(name)?;
        let body = match given.seq {
            Some(seq) => inner.store.these(&given.chat, &[seq]).ok()?.into_iter().next()?.body,
            None => inner.store.waiting(name).ok()??.body,
        };
        let Body::User { text, files, .. } = body else { return None };
        let beside = talk::beside(&files, &|files| self.paths_of(files)).unwrap_or_default();
        let whole = [text, beside].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n");
        Some((whole, files))
    }

    /// A member has read it, and from here on its words are about that one as well. `during`: the message that it was
    /// answering, and `place`: where its conversation stood before that. Gives the number that it has in the chat.
    pub(crate) fn has_read(&self, member: &str, name: &str, during: Option<i64>, place: Option<String>) -> Option<i64> {
        let mut inner = self.lock();
        let read = inner.read(self, member, name, during, place.as_deref());
        read.unwrap_or_else(|problem| {
            note!("a message was read and could not be put into the chat: {problem:#}");
            None
        })
    }

    /// A member will not read it in the middle. Whoever else has it goes on with it.
    pub(crate) fn not_taken(self: &Arc<Self>, member: &str, name: &str, refused: bool) {
        let chat = {
            let mut inner = self.lock();
            let Some(given) = inner.given.get_mut(name) else { return };
            given.waits.retain(|other| other != member);
            let (chat, is_over, is_said) = (given.chat.clone(), given.waits.is_empty(), given.seq.is_some());
            if is_over {
                inner.given.remove(name);
            }
            // Said already it is answered after what goes on now, as ever.
            if is_over && !is_said && refused {
                inner.refused.insert(name.to_owned());
            }
            chat
        };
        if let Err(problem) = self.go_on(&chat, false) {
            note!("the line did not go on: {problem:#}");
        }
    }

    /// Nobody is there any more to whom it could be said.
    pub(crate) fn leave_line(self: &Arc<Self>, chat: &str, member: &str) -> Result<()> {
        self.lock().store.write(|line| {
            for row in line.line(chat)? {
                let Body::User { text, mut to, files, repeated, offered } = row.body else { continue };
                if !to.iter().any(|id| id == member) {
                    continue;
                }
                to.retain(|id| id != member);
                if to.is_empty() {
                    line.leave_line(&row.id)?;
                } else {
                    line.change_in_line(&row.id, &Body::User { text, to, files, repeated, offered })?;
                }
            }
            Ok(())
        })?;
        self.go_on(chat, false).map(drop)
    }

    /// The files of messages that were taken away a day ago.
    pub(crate) fn sweep_line(&self, inner: &Inner) -> Result<()> {
        let before = (Timestamp::now() - jiff::SignedDuration::from_hours(24)).to_string();
        for row in inner.store.write(|to| to.sweep_line(&before))? {
            said(&row).2.iter().for_each(|file| self.lose_file(&file.id));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_limit_comes_back_when_the_last_of_those_does_that_have_run_out() {
        let window = |key: &str, used, resets_at: Option<&str>| LimitWindow {
            key: key.into(),
            label: key.into(),
            used,
            resets_at: resets_at.map(str::to_owned),
        };
        let now: Timestamp = "2026-12-24T12:00:00Z".parse().unwrap();
        let (hours, week) = (Some("2026-12-24T15:00:00Z"), Some("2026-12-28T09:00:00+01:00"));
        assert_eq!(back_at(&[window("5h", 100.0, hours), window("week", 60.0, week)], now).as_deref(), hours);
        assert_eq!(back_at(&[window("5h", 100.0, hours), window("week", 100.0, week)], now).as_deref(), week);
        assert_eq!(back_at(&[window("5h", 93.0, hours), window("week", 100.0, None)], now), None);
        assert_eq!(back_at(&[window("5h", 100.0, Some("2026-12-24T11:00:00Z"))], now), None, "it is back already");
        assert_eq!(in_our_time("2026-12-28T09:00:00.5+01:00").unwrap(), "2026-12-28T08:00:00.5Z");
    }
}
