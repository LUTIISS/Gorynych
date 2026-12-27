//! The person goes back in a chat: changes a message that was sent long ago, lets one agent answer once more, or looks at
//! how it was before. Nothing is thrown away by that. What stood after that place is put aside as a way of its own,
//! together with what every member knew at the end of it, and can be taken up again. Its events leave the chat (`WayRow`),
//! so nobody who reads a chat has to know about ways.
//!
//! There are two kinds. One is everything after the round of a message. The other is the answer of one member to a message,
//! without anything after it: so several answers of several members can stand beside each other in one round, and what was
//! said after it belongs to those that stood there then (`picks`).
//!
//! A program never forgets anything. It goes on with a copy of its conversation that ends where the chat does now, and the
//! conversation itself stays as it is for whoever comes back. When nobody knows the place in it, because the chat is from
//! before places were kept, the member is told in words what was said.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use tokio::time::Instant;
use uuid::Uuid;

use crate::before::{Point, TakenBack};
use crate::bounds::Place;
use crate::core::{Core, Inner, Said, title_of};
use crate::member::Order;
use crate::model::{Body, Branch, Chat, ChatEvent, Check, NewMessage, Push, TurnStatus, Versions, View};
use crate::sessions::{Mark, copied};
use crate::store::{Knows, Light, MemberRow, Store, WayRow, Writing};
use crate::talk::Back;
use crate::unanswered::unanswered;
use crate::{note, say, word};

/// A program has eight seconds to stop by itself, and then it is ended.
const STOPPING: Duration = Duration::from_secs(15);
/// Somebody may begin something new in the moment after everybody has stopped.
const TRIES: usize = 4;

/// One message with all the answers to it, as the page lays them out (`rounds.ts`).
#[derive(Default)]
struct Round {
    /// 0 for what stands before every message.
    question: i64,
    to: Vec<String>,
    answers: BTreeMap<String, Vec<i64>>,
    /// What is about the chat as a whole.
    others: Vec<i64>,
}

impl Round {
    fn seqs(&self) -> impl Iterator<Item = i64> {
        let question = Some(self.question).filter(|seq| *seq > 0);
        question.into_iter().chain(self.answers.values().flatten().copied()).chain(self.others.iter().copied())
    }
}

/// An event at which it is known where the conversation of a member stood (`Store::knew`).
struct Stand {
    member: String,
    seq: i64,
    /// The message to which it stands in the answer.
    round: i64,
    /// The next message was read here, in the middle, and the answer goes on there. Without one it has ended.
    leads: Option<i64>,
}

/// Where one member is while a chat is read.
#[derive(Default)]
struct Track {
    /// The round of a turn that has begun and has not ended.
    open: Option<usize>,
    waiting: VecDeque<usize>,
    last: Option<usize>,
}

struct Line {
    rounds: Vec<Round>,
    /// In the order of the chat.
    stands: Vec<Stand>,
}

impl Line {
    fn of(events: Vec<Light>) -> Self {
        let mut rounds = vec![Round::default()];
        let mut places: HashMap<i64, usize> = HashMap::new();
        let mut tracks: HashMap<String, Track> = HashMap::new();
        let mut stands = Vec::new();
        let never = unanswered(&events);
        for Light { seq, member, kind, to, of, during, .. } in events {
            if kind == "user" || kind == "relay" {
                for id in to.iter().filter(|id| !never.get(*id).is_some_and(|seqs| seqs.contains(&seq))) {
                    tracks.entry(id.clone()).or_default().waiting.push_back(rounds.len());
                }
                places.insert(seq, rounds.len());
                rounds.push(Round { question: seq, to, ..Round::default() });
                continue;
            }
            let Some(member) = member else {
                // Where a chat works, and what has become of its files, is so in every version of it, and never put aside.
                if !["moved", "returned"].contains(&kind.as_str()) {
                    rounds.last_mut().expect("there is always one").others.push(seq);
                }
                continue;
            };
            let track = tracks.entry(member.clone()).or_default();
            let next = of.and_then(|of| places.get(&of).copied());
            if let Some(of) = of {
                // It stands in the answer that it cuts. With one that begins with the message it goes where that goes.
                let before = during.and_then(|during| track.open.or_else(|| places.get(&during).copied()));
                let here = before.or(next).or(track.last).unwrap_or(0);
                rounds[here].answers.entry(member.clone()).or_default().push(seq);
                if before.is_some() {
                    stands.push(Stand { member, seq, round: rounds[here].question, leads: next.map(|_| of) });
                }
                track.waiting.retain(|round| Some(*round) != next && Some(*round) != before);
                // When the message was put aside the answer has ended here.
                (track.open, track.last) = (next, next.or(Some(here)));
                continue;
            }
            // The answer to an ask stands where the ask is, and begins nothing.
            let is_beside = kind == "ask_done";
            let first = |track: &mut Track| if is_beside { None } else { track.waiting.pop_front() };
            let round = track.open.or_else(|| first(track)).or(track.last).unwrap_or(0);
            rounds[round].answers.entry(member.clone()).or_default().push(seq);
            if !is_beside {
                let is_over = kind == "turn";
                (track.last, track.open) = (Some(round), (!is_over).then_some(round));
                if is_over {
                    stands.push(Stand { member, seq, round: rounds[round].question, leads: None });
                }
            }
        }
        Self { rounds, stands }
    }

    fn round(&self, question: i64) -> Option<&Round> {
        self.rounds.iter().find(|round| round.question == question)
    }

    /// The message of the round before the one that begins with this message.
    fn before(&self, question: i64) -> i64 {
        self.rounds.iter().rev().find(|round| round.question < question).map_or(0, |round| round.question)
    }

    fn after(&self, question: i64) -> &[Round] {
        &self.rounds[self.rounds.partition_point(|round| round.question <= question)..]
    }

    /// Which answers stand in a round, by the first event of each.
    fn picks(&self, question: i64) -> BTreeMap<String, i64> {
        let answers = self.round(question).into_iter().flat_map(|round| &round.answers);
        answers.filter_map(|(member, seqs)| Some((member.clone(), *seqs.first()?))).collect()
    }

    /// Whether a member has heard anything of what stands after the round of this message.
    fn has_heard(&self, member: &MemberRow, after: i64) -> bool {
        let rest = self.after(after);
        rest.first().is_some_and(|round| member.seen >= round.question)
            || rest.iter().any(|round| round.answers.contains_key(&member.id))
            || self.stands.iter().any(|stand| stand.member == member.id && stand.leads.is_some_and(|to| to > after))
    }

    /// What a member knows when only the rounds up to this message are left.
    fn knew(&self, store: &Store, member: &MemberRow, last: i64) -> Result<Knows> {
        let own = || self.stands.iter().filter(|stand| stand.member == member.id);
        let is_left = |stand: &&Stand| stand.round <= last && stand.leads.is_none_or(|to| to > last);
        let gone = self.after(last).iter().filter_map(|round| round.answers.get(&member.id)?.first());
        let marks = own().filter(|stand| stand.leads.is_some_and(|to| to > last)).map(|stand| &stand.seq);
        let first_gone = gone.chain(marks).min().copied().unwrap_or(i64::MAX);
        // Only when it has begun with nothing that is gone before its last word that is left. Otherwise it remembers that too.
        let end = own().rfind(is_left).filter(|stand| stand.seq <= first_gone);
        if let Some(knows) = end.map(|stand| store.knew(stand.seq)).transpose()?.flatten() {
            return Ok(knows);
        }
        // Without a place in its conversation the member begins anew, and hears everything in words.
        let is_given = |round: &&Round| {
            round.question > 0 && round.question <= last.min(member.seen) && round.to.contains(&member.id)
        };
        let seen = self.rounds.iter().rfind(is_given).map_or(0, |round| round.question);
        Ok(Knows { seen, ..Knows::default() })
    }
}

/// Whether this way goes on from the answers that stand in the round before it now. Only those count of which there are several.
fn fits(way: &WayRow, now: &BTreeMap<String, i64>, ways: &[WayRow]) -> bool {
    let mut several = ways.iter().filter(|other| other.after == way.after).filter_map(|other| other.member.as_ref());
    several.all(|member| way.picks.get(member) == now.get(member))
}

/// What one step back has moved.
#[derive(Default)]
struct Moved {
    /// The ways that were made by it.
    left: Vec<String>,
    /// The first event that is another one now, or is not there any more.
    from: Option<i64>,
    /// Those who go on with another conversation. Whoever of them is at work has to be stopped before.
    touched: BTreeSet<String>,
    /// A message that is said with it, and right before it that files went back.
    said: Option<ChatEvent>,
    told: Option<ChatEvent>,
    /// These files.
    returned: Vec<String>,
    /// The overview of the chat has known what is not there any more.
    has_other_brief: bool,
}

/// Everything about it is stored, and everybody has heard it.
struct WentBack {
    /// The message that was said with it.
    said: Option<i64>,
    /// The versions that were left.
    left: Vec<String>,
}

impl Moved {
    fn at(&mut self, seq: i64) {
        self.from = Some(self.from.map_or(seq, |from| from.min(seq)));
    }
}

impl Inner {
    fn line_up(&self, chat: &str) -> Result<Line> {
        Ok(Line::of(self.store.lightly(chat)?))
    }

    /// Puts aside everything after the round of this message. What the members have heard since then they do not know any more.
    fn leave_rest(&self, to: &Writing, chat: &str, after: i64, moved: &mut Moved) -> Result<()> {
        let line = self.line_up(chat)?;
        let rest = line.after(after);
        let Some(first) = rest.first().map(|round| round.question) else { return Ok(()) };
        let members = self.store.members(chat)?;
        let way = WayRow {
            id: Uuid::new_v4().to_string(),
            chat: chat.to_owned(),
            line: chat.to_owned(),
            after,
            member: None,
            first,
            until: 0,
            picks: line.picks(after),
            knows: members.iter().map(|member| Ok((member.id.clone(), self.knows(member)?))).collect::<Result<_>>()?,
            place: 0,
        };
        to.add_way(&way, &rest.iter().flat_map(Round::seqs).collect::<Vec<_>>())?;
        to.take_along(chat, &way.id, first)?;
        let has_to_do_with_it =
            |member: &&MemberRow| line.has_heard(member, after) || self.has_in_hand(&member.id, first);
        for member in members.iter().filter(has_to_do_with_it) {
            to.set_knows(&member.id, &line.knew(to, member, after)?)?;
            moved.touched.insert(member.id.clone());
        }
        moved.at(first);
        moved.left.push(way.id);
        Ok(())
    }

    /// Puts the answer of one member to a message aside, and it knows nothing of the message any more. Nothing stands after
    /// its round.
    fn leave_answer(&self, to: &Writing, chat: &str, question: i64, member: &str, moved: &mut Moved) -> Result<()> {
        let line = self.line_up(chat)?;
        let row = self.store.member(member)?;
        let seqs = line.round(question).and_then(|round| round.answers.get(member)).cloned().unwrap_or_default();
        if let Some(first) = seqs.first().copied() {
            let way = WayRow {
                id: Uuid::new_v4().to_string(),
                chat: chat.to_owned(),
                line: chat.to_owned(),
                after: question,
                member: Some(member.to_owned()),
                first,
                until: 0,
                picks: BTreeMap::new(),
                knows: row.iter().map(|row| Ok((row.id.clone(), self.knows(row)?))).collect::<Result<_>>()?,
                place: 0,
            };
            to.add_way(&way, &seqs)?;
            moved.at(first);
            moved.left.push(way.id);
        }
        if let Some(row) = row {
            to.set_knows(member, &line.knew(to, &row, line.before(question))?)?;
            moved.touched.insert(row.id);
        }
        Ok(())
    }

    /// What a member knows now, with everything that is needed to go on from there one day.
    fn knows(&self, member: &MemberRow) -> Result<Knows> {
        let mark = Mark::of(&self.store, &member.id)?;
        Ok(Knows { mark: Some(serde_json::to_value(mark)?), ..Knows::of(member) })
    }

    fn bring_back(&self, to: &Writing, way: &WayRow, moved: &mut Moved) -> Result<()> {
        to.bring_back(way)?;
        let line = self.line_up(&way.chat)?;
        for member in self.store.members(&way.chat)? {
            // Whoever has joined since then has been told by `leave_rest` where the chat is now.
            let Some(then) = way.knows.get(&member.id) else { continue };
            let knows = self.still_knows(&line, &member, then, way.until)?;
            if knows != Knows::of(&member) {
                to.set_knows(&member.id, &knows)?;
                moved.touched.insert(member.id.clone());
            }
            if let Some(mark) = then.mark.clone() {
                serde_json::from_value::<Mark>(mark)?.keep(to, &member.id)?;
            }
        }
        moved.at(way.first);
        Ok(())
    }

    /// Whoever had nothing to do with what was put aside has gone on in the same conversation. Then that one knows too much for
    /// this way, and a copy up to where it was then takes its place.
    fn still_knows(&self, line: &Line, member: &MemberRow, then: &Knows, until: i64) -> Result<Knows> {
        let then = Knows { mark: None, ..then.clone() };
        let session = then.session.as_deref().filter(|session| copied(session).is_none());
        if !session.map_or(Ok(false), |session| self.store.has_answered_in(&member.id, session, until))? {
            return Ok(then);
        }
        Ok(match line.knew(&self.store, member, i64::MAX)?.session {
            Some(session) => Knows { session: Some(session), ..then },
            None => Knows { seen: then.seen, ..Knows::default() },
        })
    }

    /// Goes on with a way that was left. What stands in its place is put aside instead.
    fn take_up(&self, to: &Writing, chat: &str, way: &str, moved: &mut Moved) -> Result<()> {
        let find = || {
            let found = self.store.way(way)?.filter(|found| found.chat == chat);
            found.context(word!("Такого варианта нет", "There is no such version"))
        };
        let mut row = find()?;
        if row.line != chat {
            self.take_up(to, chat, &row.line, moved)?;
            row = find()?;
        }
        self.leave_rest(to, chat, row.after, moved)?;
        if let Some(member) = &row.member {
            self.leave_answer(to, chat, row.after, member, moved)?;
            self.bring_back(to, &row, moved)?;
            // With the answer comes what was said after it, as it was left last.
            let (ways, now) = (self.store.ways(chat)?, self.line_up(chat)?.picks(row.after));
            let is_next = |way: &&WayRow| way.after == row.after && way.member.is_none() && fits(way, &now, &ways);
            return match ways.iter().filter(is_next).max_by_key(|way| way.place) {
                Some(rest) => self.bring_back(to, rest, moved),
                None => Ok(()),
            };
        }
        // It goes on from certain answers, and these have to stand before it.
        let now = self.line_up(chat)?.picks(row.after);
        for (member, first) in row.picks.iter().filter(|(member, first)| now.get(*member) != Some(*first)) {
            let is_it =
                |way: &&WayRow| way.after == row.after && way.member.as_ref() == Some(member) && way.first == *first;
            if let Some(answer) = self.store.ways(chat)?.iter().find(is_it) {
                self.leave_answer(to, chat, row.after, member, moved)?;
                self.bring_back(to, answer, moved)?;
            }
        }
        self.bring_back(to, &row, moved)
    }

    /// The places of a chat at which there is more than one version, and which of them stands there.
    pub(crate) fn versions(&self, chat: &str) -> Result<Vec<Versions>> {
        let ways = self.store.ways(chat)?;
        if ways.is_empty() {
            return Ok(Vec::new());
        }
        let line = self.line_up(chat)?;
        let mut found: Vec<Versions> = Vec::new();
        for way in &ways {
            let (seq, first) = match &way.member {
                // An answer that has only been asked for stands last.
                Some(member) => (way.after, line.picks(way.after).get(member).copied().unwrap_or(i64::MAX)),
                None => match line.after(way.after).first() {
                    Some(next) if fits(way, &line.picks(way.after), &ways) => (next.question, next.question),
                    _ => continue,
                },
            };
            let place = found.iter().position(|one| one.seq == seq && one.member_id == way.member);
            let versions = match place {
                Some(place) => &mut found[place],
                None => {
                    found.push(Versions { seq, member_id: way.member.clone(), ways: vec![None] });
                    found.last_mut().expect("it has just been put there")
                }
            };
            // They come in their order, and the one that stands there is between them.
            let now = versions.ways.iter().position(Option::is_none).unwrap_or_default();
            let place = if way.first < first { now } else { versions.ways.len() };
            versions.ways.insert(place, Some(way.id.clone()));
        }
        Ok(found)
    }

    /// The messages that are still in the chat when it goes on in this version, or instead of this message.
    pub(crate) fn stays(&self, chat: &str, way: Option<&str>, seq: Option<i64>) -> Result<HashSet<i64>> {
        self.store.as_if(|to| {
            let mut moved = Moved::default();
            if let Some(way) = way {
                self.take_up(to, chat, way, &mut moved)?;
            }
            let end = seq.map_or(Ok(i64::MAX), |seq| self.asked(chat, seq).map(|_| seq))?;
            let rounds = self.line_up(chat)?.rounds;
            Ok(rounds.into_iter().map(|round| round.question).filter(|question| *question < end).collect())
        })
    }

    /// Everybody hears with the next message what the ways that were left have done to the files. What went back is told by itself.
    fn tell_of_files(&self, to: &Writing, chat: &str, Moved { left, returned, .. }: &Moved) -> Result<()> {
        let (mut files, commands) = self.store.changed_in(left)?;
        let folder = self.store.folder_of(chat)?.unwrap_or_default();
        files.retain(|file| !returned.contains(&crate::tools::short_path(file, Path::new(&folder))));
        let back = Back { files, commands, some: !returned.is_empty() };
        if back.files.is_empty() && !back.commands {
            return Ok(());
        }
        for member in self.store.members(chat)? {
            let before = member.back.as_deref().and_then(|back| serde_json::from_str::<Back>(back).ok());
            let back = before.map_or_else(|| back.clone(), |before| back.clone().and(&before));
            to.set_back(&member.id, Some(&serde_json::to_string(&back)?))?;
        }
        Ok(())
    }

    /// Those who are at work and go on with another conversation by this.
    fn stopped_by(&self, chat: &str, moved: &Moved) -> Result<Vec<String>> {
        let members = self.store.members(chat)?.into_iter();
        Ok(members.filter(|one| one.busy && moved.touched.contains(&one.id)).map(|one| one.id).collect())
    }

    /// A message of the chat, as it is now.
    fn asked(&self, chat: &str, seq: i64) -> Result<ChatEvent> {
        let found = self.store.between(chat, seq - 1, seq + 1)?.into_iter().next();
        let is_message = |event: &ChatEvent| matches!(event.body, Body::User { .. } | Body::Relay { .. });
        let found = found.filter(is_message);
        found.context(word!("Этого сообщения в чате уже нет", "This message is not in the chat any more"))
    }

    /// One that can be read and changed: the chat is there, and not in the trash.
    fn open_chat(&self, chat: &str) -> Result<crate::store::ChatRow> {
        let row = self.store.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
        if row.deleted.is_some() {
            bail!(word!("Чат в корзине. Верни его, чтобы продолжить", "The chat is in the trash. Restore it to go on"));
        }
        Ok(row)
    }
}

impl Core {
    /// Goes back in a chat, all of it or nothing. Whoever is in the middle of something that is put aside by it is stopped
    /// first. `way`: the version that the person looks at, which becomes the one that counts.
    /// `files`: the moment that was kept before files were put back for this. Without one the folder is looked at now, so that one can
    /// come back to the files of the version that is left.
    async fn go_back(
        self: &Arc<Self>,
        chat: &str,
        way: Option<&str>,
        files: Option<i64>,
        act: impl Fn(&Inner, &Writing, &mut Moved) -> Result<()>,
    ) -> Result<Option<i64>> {
        // What was said in a terminal meanwhile stands in the version it belongs to.
        self.catch_up(chat);
        self.bring_up_to_date(chat).await;
        for _ in 0..TRIES {
            match self.try_to_go_back(chat, way, &act)? {
                Ok(WentBack { said, left }) => {
                    // Before anybody begins to work in the other version.
                    let moment = if files.is_some() { files } else { self.look_at_the_end(chat).await };
                    if let Some(moment) = moment {
                        self.files_were_left(&left, moment);
                    }
                    // Whoever had to be waited for may be free now.
                    if let Err(problem) = self.go_on(chat, false) {
                        note!("the line did not go on: {problem:#}");
                    }
                    return Ok(said);
                }
                Err(at_work) => self.stop_all(&at_work).await?,
            }
        }
        bail!(word!("Не получилось остановить ответ. Попробуй ещё раз", "The answer could not be stopped. Try again"))
    }

    /// `Err`: those who have to be stopped before, and nothing has changed.
    fn try_to_go_back(
        self: &Arc<Self>,
        chat: &str,
        way: Option<&str>,
        act: impl Fn(&Inner, &Writing, &mut Moved) -> Result<()>,
    ) -> Result<Result<WentBack, Vec<String>>> {
        let mut inner = self.lock();
        inner.open_chat(chat)?;
        // What only waits in memory cannot be put aside.
        inner.store.write_owed()?;
        let mut at_work = Vec::new();
        let done = inner.store.write(|to| {
            let mut moved = Moved::default();
            if let Some(way) = way {
                inner.take_up(to, chat, way, &mut moved)?;
            }
            act(&inner, to, &mut moved)?;
            at_work = inner.stopped_by(chat, &moved)?;
            if !at_work.is_empty() {
                bail!("somebody is at work");
            }
            inner.tell_of_files(to, chat, &moved)?;
            to.turn(chat)?;
            let mut brief = inner.store.brief(chat)?;
            moved.has_other_brief = moved.from.is_some_and(|from| brief.goes_back(from));
            if moved.has_other_brief {
                to.keep_brief(chat, &brief)?;
            }
            Ok(moved)
        });
        if !at_work.is_empty() {
            return Ok(Err(at_work));
        }
        let Moved { touched, said, told, left, has_other_brief, .. } = done?;
        touched.iter().for_each(|member| inner.goes_elsewhere(member));
        if has_other_brief {
            self.tell_brief(&inner, chat)?;
        } else {
            self.send(Push::Chat { chat: inner.chat(chat)? });
        }
        let seq = said.as_ref().map(|event| event.seq);
        for event in told.into_iter().chain(said) {
            self.send(Push::Event { event });
        }
        Ok(Ok(WentBack { said: seq, left }))
    }

    /// Everybody who works on what goes aside when the chat goes on in this version, or instead of this message, has stopped.
    async fn quiet_there(self: &Arc<Self>, chat: &str, way: Option<&str>, seq: Option<i64>) -> Result<()> {
        for _ in 0..TRIES {
            let at_work = {
                let inner = self.lock();
                inner.open_chat(chat)?;
                inner.store.write_owed()?;
                inner.store.as_if(|to| {
                    let mut moved = Moved::default();
                    if let Some(way) = way {
                        inner.take_up(to, chat, way, &mut moved)?;
                    }
                    if let Some(seq) = seq {
                        let last = inner.line_up(chat)?.before(inner.asked(chat, seq)?.seq);
                        inner.leave_rest(to, chat, last, &mut moved)?;
                    }
                    inner.stopped_by(chat, &moved)
                })?
            };
            if at_work.is_empty() {
                return Ok(());
            }
            self.stop_all(&at_work).await?;
        }
        bail!(word!("Не получилось остановить ответ. Попробуй ещё раз", "The answer could not be stopped. Try again"))
    }

    async fn stop_all(self: &Arc<Self>, members: &[String]) -> Result<()> {
        let mut waiting = Vec::new();
        for id in members {
            let inner = self.lock();
            let Some(row) = inner.store.member(id)? else { continue };
            // What waits for this one is not begun any more either.
            let queue = inner.store.queue(&row)?;
            if let Some(last) = queue.last() {
                inner.store.write(|to| to.pass(id, last.seq))?;
            }
            waiting.push((id, queue.len()));
        }
        // Also somebody who was about to take up an answer that had broken off with the app.
        members.iter().try_for_each(|id| self.stop(id))?;
        let limit = Instant::now() + STOPPING;
        while self.is_somebody_at_work(members)? {
            if Instant::now() > limit {
                bail!(word!(
                    "Не получилось остановить ответ. Попробуй ещё раз",
                    "The answer could not be stopped. Try again"
                ));
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
        let mut inner = self.lock();
        for (id, messages) in waiting {
            for _ in 0..messages {
                // A message without an end would take the next answer for its own.
                let over =
                    inner.emit(self, id, &Body::Turn { status: TurnStatus::Stopped, problem: None, works: None });
                if let (Some(over), Some(row)) = (over, inner.store.member(id)?) {
                    inner.store.write(|to| to.keep_place_as_it_was(&row, over))?;
                }
            }
        }
        Ok(())
    }

    fn is_somebody_at_work(&self, members: &[String]) -> Result<bool> {
        let inner = self.lock();
        for id in members {
            if inner.store.member(id)?.is_some_and(|member| member.busy) {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The version that the person looks at is the one that counts from now on.
    pub async fn go_on_with_way(self: &Arc<Self>, chat: &str, way: &str) -> Result<()> {
        // It counts already, on another device or with a request that was repeated.
        if !self.is_aside(way) {
            return Ok(());
        }
        self.go_back(chat, Some(way), None, |_, _, _| Ok(())).await.map(drop)
    }

    /// Whether this version is one of those that were put aside. It may have become the one that counts meanwhile.
    pub fn is_aside(&self, way: &str) -> bool {
        self.lock().store.way(way).is_ok_and(|way| way.is_some())
    }

    /// The person says something at another place than the end of the chat: `instead` of an earlier message, which is changed by
    /// it or sent once more as it was, or in a version that was put aside. It waits in no line. Once per key, like any other.
    pub async fn say_there(self: &Arc<Self>, chat: &str, message: &NewMessage) -> Result<Said> {
        let (core, chat, message) = (self.clone(), chat.to_owned(), message.clone());
        crate::once::to_the_end(async move {
            let act = async { Ok(Said::Seq(core.say_at(&chat, &message).await?)) };
            let said = serde_json::from_str(&core.once_done(&message.key, act).await?)?;
            core.has_come_of_begun(message.begun.as_deref(), &message.key);
            Ok(said)
        })
        .await
    }

    async fn say_at(self: &Arc<Self>, chat: &str, message: &NewMessage) -> Result<i64> {
        let NewMessage { text, files, to: whom, offered, instead, way, returns, .. } = message;
        let text = text.trim();
        if text.is_empty() && files.is_empty() {
            bail!(word!("Пустое сообщение", "The message is empty"));
        }
        crate::core::fits(text)?;
        self.look_at_files(files)?;
        let way = way.as_deref().filter(|way| self.is_aside(way));
        let returned = match returns {
            Some(wish) => {
                self.quiet_there(chat, way, *instead).await?;
                self.take_files_back(chat, Point { way, seq: *instead, moment: None }, wish).await?
            }
            None => TakenBack::default(),
        };
        let told = returned.told(None);
        if !returned.stayed.is_empty() {
            // An agent would begin with some of the files as they were then and the others as they are now.
            told.iter().for_each(|told| self.keep_done(chat, told));
            let files = returned.stayed.join(", ");
            bail!(say!(
                "Не все файлы удалось вернуть, поэтому сообщение не отправлено. Остались как есть: {files}",
                "Not all files could be put back, so the message was not sent. These stay as they are: {files}"
            ));
        }
        let said = self.go_back(chat, way, returned.moment.parse().ok(), |inner, to, moved| {
            let whom = inner.whom(chat, whom)?;
            let old = instead.map(|seq| inner.asked(chat, seq)).transpose()?;
            if let Some(old) = &old {
                let Body::User { text: before, .. } = &old.body else {
                    bail!(word!("Это сообщение не твоё", "This message is not yours"));
                };
                inner.leave_rest(to, chat, inner.line_up(chat)?.before(old.seq), moved)?;
                // A chat that was named by its first message is named by it again.
                let is_first = inner.store.last_said(chat)?.is_empty() && !text.is_empty();
                if is_first && inner.store.chat(chat)?.is_some_and(|chat| chat.title == title_of(before)) {
                    to.change_chat(chat, Some(&title_of(text)), None)?;
                }
            }
            if let Some(told) = &told {
                moved.told = Some(to.add_event(chat, None, told)?);
                moved.returned.clone_from(&returned.files);
            }
            let offered = *offered && files.is_empty() && old.is_none();
            let files = self.give_files(files, chat)?;
            let body = Body::User { text: text.to_owned(), to: whom, files, repeated: false, offered };
            let event = to.add_event(chat, None, &body)?;
            to.look(chat, event.seq)?;
            moved.said = Some(event);
            Ok(())
        });
        let said = said.await;
        if said.is_err()
            && let Some(told) = &told
        {
            // The files are back all the same, and that has to be seen and can be undone.
            self.keep_done(chat, told);
        }
        let seq = said?.context("nothing was said")?;
        whom.iter().for_each(|id| self.order(id, Order::Wake));
        Ok(seq)
    }

    /// One member answers this message. When it has done that already, its first answer stays beside the new one, and so does
    /// what was said after it. When it was not asked, it is asked now: its answer comes beside the others, which it is not told.
    pub async fn answer_message(self: &Arc<Self>, member: &str, way: Option<&str>, seq: i64) -> Result<()> {
        let find = |inner: &Inner| {
            inner.store.member(member)?.context(word!("Такого участника нет", "There is no such member"))
        };
        let chat = find(&self.lock())?.chat;
        self.go_back(&chat, way, None, |inner, to, moved| {
            let message = inner.asked(&chat, seq)?;
            let (Body::User { to: whom, .. } | Body::Relay { to: whom, .. }) = &message.body else {
                bail!("not a message");
            };
            if whom.iter().any(|id| id == member) {
                inner.leave_rest(to, &chat, seq, moved)?;
                return inner.leave_answer(to, &chat, seq, member, moved);
            }
            if find(inner)?.seen >= seq {
                bail!(word!(
                    "Он уже отвечал на то, что сказано позже. Отправь сообщение ещё раз",
                    "It has already answered something that was said later. Send the message again"
                ));
            }
            to.ask_too(seq, member)
        })
        .await?;
        self.order(member, Order::Wake);
        Ok(())
    }

    /// How the chat is in another version, without anything being changed: what is seen is what taking it up would give.
    pub fn look_at_way(&self, chat: &str, way: &str) -> Result<View> {
        let inner = self.lock();
        inner.store.as_if(|to| {
            let mut moved = Moved::default();
            inner.take_up(to, chat, way, &mut moved)?;
            let from = moved.from.unwrap_or(i64::MAX);
            let mut versions = inner.versions(chat)?;
            for one in versions.iter_mut().flat_map(|versions| &mut versions.ways) {
                // The way that would be left is the chat as it is, and has no name of its own yet.
                if one.as_ref().is_some_and(|way| moved.left.contains(way)) {
                    *one = Some(String::new());
                }
            }
            Ok(View { from, events: inner.store.between(chat, from - 1, i64::MAX)?, versions })
        })
    }
}

/// Where a new chat goes its own way.
pub struct Fork<'a> {
    /// The version that the person looks at.
    pub way: Option<&'a str>,
    /// The message at which it does.
    pub seq: i64,
    /// With this message and the answers to it. Otherwise with what stands before it.
    pub with_answers: bool,
    /// Only this member comes along.
    pub only: Option<&'a str>,
}

/// A chat as it was at some moment.
struct Then {
    /// The last message of it, 0 for none.
    last: i64,
    /// The one that the person has pointed at.
    question: ChatEvent,
    /// Without answers that are still being written: those belong to the first chat alone.
    events: Vec<ChatEvent>,
    /// Everybody whose words are in it, with what they knew.
    members: Vec<(MemberRow, Knows)>,
}

impl Inner {
    fn as_it_was(&self, chat: &str, from: &Fork) -> Result<Then> {
        self.store.as_if(|to| {
            let mut moved = Moved::default();
            if let Some(way) = from.way {
                self.take_up(to, chat, way, &mut moved)?;
            }
            let question = self.asked(chat, from.seq)?;
            let last = if from.with_answers { from.seq } else { self.line_up(chat)?.before(from.seq) };
            self.leave_rest(to, chat, last, &mut moved)?;
            let line = self.line_up(chat)?;
            let mut events = self.store.between(chat, 0, i64::MAX)?;
            let mut members = Vec::new();
            for member in self.store.everybody(chat)? {
                let ends = || line.stands.iter().filter(|stand| stand.member == member.id && stand.leads.is_none());
                let end = ends().next_back().map(|stand| stand.seq);
                if member.busy && !moved.touched.contains(&member.id) {
                    events.retain(|event| event.member_id.as_ref() != Some(&member.id) || Some(event.seq) <= end);
                }
                let knows = match member.session.as_deref().map(copied) {
                    None => None,
                    // A copy that nobody has begun with yet. It can be made twice.
                    Some(Some((_, Some(_)))) => Some(Knows::of(&member)),
                    // The first chat may go on in its conversation at any moment, so the new one needs a copy that ends there.
                    Some(_) => end.map(|end| self.store.knew(end)).transpose()?.flatten(),
                };
                members.push((member, knows.unwrap_or_default()));
            }
            Ok(Then { last, question, events, members })
        })
    }
}

impl Core {
    /// Another chat that begins with what this one had up to there, and with agents that remember it. The first one stays as it
    /// is, whoever is at work there.
    pub fn fork(self: &Arc<Self>, chat: &str, from: &Fork) -> Result<Chat> {
        self.catch_up(chat);
        let inner = self.lock();
        let row = inner.open_chat(chat)?;
        // What waits for room on the disk has been promised the next numbers.
        inner.store.write_owed()?;
        let Then { last, question, events, members } = inner.as_it_was(chat, from)?;
        let here: Vec<String> = inner.store.members(chat)?.into_iter().map(|member| member.id).collect();
        let comes = |member: &MemberRow| here.contains(&member.id) && from.only.is_none_or(|only| only == member.id);
        if !members.iter().any(|(member, _)| comes(member)) {
            bail!(word!("Такого участника нет", "There is no such member"));
        }
        let id = Uuid::new_v4().to_string();
        let files =
            |event: &ChatEvent| if let Body::User { files, .. } = &event.body { files.clone() } else { Vec::new() };
        // Also those of the message that goes back into the field. Before the chat is there: whose chat never came is nobody's.
        let shared: Vec<_> = events.iter().chain([&question]).flat_map(files).collect();
        self.share_files(shared.iter(), &id)?;
        inner.store.write(|to| {
            // Its first message names it, like any other chat.
            to.add_chat(&id, &row.project, crate::core::new_chat(), row.folder.as_deref())?;
            // Nobody in it goes further by themselves than here.
            if let Some(bounds) = inner.store.own(&Place::Chat(chat).name())? {
                to.keep_own(&Place::Chat(&id).name(), &bounds)?;
            }
            let mut names = HashMap::new();
            for (member, _) in &members {
                let new = Uuid::new_v4().to_string();
                let MemberRow { account, model, mode, role, .. } = member;
                to.add_member(&new, &id, account, model.as_deref(), *mode, 0)?;
                to.set_role(&new, role.as_deref())?;
                to.keep_beside(&new, &member.beside)?;
                if !comes(member) {
                    // What it has said stays, and needs a name.
                    to.remove_member(&new)?;
                }
                names.insert(member.id.clone(), new);
            }
            let seqs = to.copy_events(&id, &events, &names)?;
            let end = seqs.values().next_back().copied().unwrap_or_default();
            for (member, knows) in members.iter().filter(|(member, _)| comes(member)) {
                let told = seqs.range(..=knows.told).next_back().map_or(0, |(_, new)| *new);
                // Nothing in it waits for an answer.
                to.set_knows(&names[&member.id], &Knows { seen: end, told, ..knows.clone() })?;
                // What was said in a terminal before is there already.
                let Mark { at, turn, .. } = Mark::of(&inner.store, &member.id)?;
                Mark { at, turn, seq: end, ..Mark::default() }.keep(to, &names[&member.id])?;
            }
            if let Some(check) = row.check.as_ref().filter(|_| from.only.is_none()) {
                let by = names.get(&check.by).cloned().unwrap_or_default();
                to.set_check(&id, Some(&Check { by, rounds: check.rounds }))?;
            }
            to.set_branch(&id, &Branch { chat_id: chat.to_owned(), seq: last, end })?;
            to.look(&id, end)
        })?;
        inner.tell_bounds(self)?;
        let made = inner.chat(&id)?;
        self.send(Push::Chat { chat: made.clone() });
        Ok(made)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::AccountRef;
    use crate::model::Mode;
    use crate::provider::Provider;

    /// A chat of `a` and `b`, written as it happens: `ask a b`, `a says`, `a ends`, and `a reads 4 1`, which is the message 4 in
    /// the middle of its answer to the message 1. Wherever a conversation can be cut it has a place, called after the event.
    fn chat(dir: &tempfile::TempDir, happens: &[&str]) -> (Store, Line) {
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        let begin = store.write(|to| {
            to.add_project("p", "Проект", "/tmp/p")?;
            to.add_chat("c", "p", "Чат", None)?;
            for id in ["a", "b"] {
                to.add_member(id, "c", &AccountRef::own(Provider::Claude), None, Mode::Program, 0)?;
                to.set_session(id, Some(&format!("session of {id}")))?;
            }
            Ok(())
        });
        begin.unwrap();
        for (place, what) in happens.iter().enumerate() {
            let words: Vec<&str> = what.split(' ').collect();
            let number = |place: usize| words.get(place).map(|number| number.parse().unwrap());
            let (who, body) = match words[..] {
                ["ask", ..] => {
                    let to = words[1..].iter().map(|id| id.to_string()).collect();
                    let body = Body::User { text: "?".into(), to, files: Vec::new(), repeated: false, offered: false };
                    (None, body)
                }
                [who, "says"] => (Some(who), Body::Answer { text: "!".into() }),
                [who, "ends"] => (Some(who), Body::Turn { status: TurnStatus::Done, problem: None, works: None }),
                [who, "reads", ..] => (Some(who), Body::Read { of: number(2).unwrap(), during: number(3) }),
                _ => panic!("{what}"),
            };
            let seq = store.write(|to| {
                let seq = to.add_event("c", who, &body)?.seq;
                if let Some(who) = who {
                    to.keep_place(&member(to, who), seq, Some(&seq.to_string()))?;
                }
                Ok(seq)
            });
            assert_eq!(seq.unwrap(), place as i64 + 1);
        }
        let line = Line::of(store.lightly("c").unwrap());
        (store, line)
    }

    fn member(store: &Store, id: &str) -> MemberRow {
        store.member(id).unwrap().unwrap()
    }

    /// Each message with the numbers of what `a` has done about it.
    fn of_a(line: &Line) -> Vec<(i64, Vec<i64>)> {
        line.rounds[1..]
            .iter()
            .map(|round| (round.question, round.answers.get("a").cloned().unwrap_or_default()))
            .collect()
    }

    /// Where the conversation of `a` ends when only the rounds up to a message are left. 0: it is told in words.
    fn ends(store: &Store, line: &Line, last: i64) -> i64 {
        let session = line.knew(store, &member(store, "a"), last).unwrap().session;
        session.map_or(0, |session| session.rsplit_once('@').unwrap().1.parse().unwrap())
    }

    #[test]
    fn an_answer_from_a_terminal_belongs_to_its_own_message_and_not_to_the_command_before_it() {
        let dir = tempfile::tempdir().unwrap();
        let happens = ["ask a", "ask a", "a says", "a ends", "ask a", "a says", "a ends"];
        let (store, line) = chat(&dir, &happens);
        assert_eq!(of_a(&line), [(1, vec![]), (2, vec![3, 4]), (5, vec![6, 7])]);
        // Whoever answers the second anew goes back to the end of the first.
        assert_eq!(ends(&store, &line, 2), 4);
    }

    #[test]
    fn a_member_goes_back_to_the_end_of_its_last_answer_before_that_place() {
        let dir = tempfile::tempdir().unwrap();
        let happens =
            ["ask a b", "b says", "a says", "ask a", "a ends", "b ends", "a says", "a ends", "ask b", "b ends"];
        let (store, line) = chat(&dir, &happens);
        assert_eq!(of_a(&line), [(1, vec![3, 5]), (4, vec![7, 8]), (9, vec![])]);
        assert_eq!([0, 1, 4, 9].map(|last| ends(&store, &line, last)), [0, 5, 8, 8]);
        assert_eq!([1, 4, 9].map(|last| line.has_heard(&member(&store, "a"), last)), [true, false, false]);
    }

    #[test]
    fn an_answer_that_is_cut_where_a_message_was_read_ends_there() {
        let dir = tempfile::tempdir().unwrap();
        let happens = ["ask a", "a says", "ask a", "a reads 3 1", "a says", "a ends"];
        let (store, line) = chat(&dir, &happens);
        // The mark stays with the answer that it cuts.
        assert_eq!(of_a(&line), [(1, vec![2, 4]), (3, vec![5, 6])]);
        assert_eq!([0, 1, 3].map(|last| ends(&store, &line, last)), [0, 4, 6]);
        // Nobody has taken a note that it was given the second message: it is known by what it has done.
        assert!(member(&store, "a").seen == 0 && line.has_heard(&member(&store, "a"), 1));

        // Without the message what comes next is an answer to the next one.
        let happens = ["ask a", "a says", "a reads 99 1", "ask a", "a says", "a ends"];
        let dir = tempfile::tempdir().unwrap();
        let (store, line) = chat(&dir, &happens);
        assert_eq!(of_a(&line), [(1, vec![2, 3]), (4, vec![5, 6])]);
        assert_eq!([1, 4].map(|last| ends(&store, &line, last)), [3, 6]);
    }

    #[test]
    fn whoever_remembers_what_is_gone_in_an_answer_that_stays_is_told_in_words() {
        let dir = tempfile::tempdir().unwrap();
        // The third message waited, and the fourth was read before it. The answer to the third remembers the fourth.
        let happens =
            ["ask a", "a says", "ask a b", "ask a", "a reads 4 1", "a says", "a ends", "a says", "a ends", "b ends"];
        let (store, line) = chat(&dir, &happens);
        assert_eq!(of_a(&line), [(1, vec![2, 5]), (3, vec![8, 9]), (4, vec![6, 7])]);
        assert_eq!([1, 3, 4].map(|last| ends(&store, &line, last)), [5, 0, 9]);
        store.write(|to| to.begin("a", 3, None)).unwrap();
        let knows = line.knew(&store, &member(&store, "a"), 3).unwrap();
        assert_eq!((knows.session, knows.seen), (None, 3), "what it has answered is not answered again");
    }
}
