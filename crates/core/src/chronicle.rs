//! The chronicle: what the person and the agents have done together. It is found by reading what has happened in the chats, on
//! this Mac alone and without a model. Every deed happens once and stays, also when its chat is gone. What was there before the
//! chronicle counts as well, so whoever opens it after months finds half of it done.
//!
//! One more is a function here and a line in `OF_A_CHAT`; its words and its picture are on the page (`web/src/chronicle`).

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::MutexGuard;

use anyhow::Result;
use jiff::Timestamp;
use jiff::civil::Date;
use jiff::tz::TimeZone;
use serde::{Deserialize, Serialize};

use crate::accounts::AccountRef;
use crate::core::Core;
use crate::model::{Body, ChatEvent, Relayed, TurnStatus};
use crate::note;
use crate::provider::Provider;
use crate::traces;

/// Where the service keeps what has been found.
const KEPT: &str = "chronicle";
const HOUR: i64 = 60 * 60;
const COMMITS: usize = 33;
/// So long nobody has touched a project, and so long the person was away.
const LAY: i32 = 90;
const AWAY: i32 = 7;

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    /// Which one. A page that does not know it leaves it out.
    pub id: String,
    pub at: String,
    pub chat_id: String,
    /// The programs it is about, in the order in which the story tells of them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub who: Vec<Provider>,
}

/// One that is on its way, as far as it can be counted.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Near {
    pub id: String,
    pub have: usize,
    pub of: usize,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Chronicle {
    /// The newest first.
    pub done: Vec<Done>,
    pub near: Vec<Near>,
}

/// What has been read, so that only a chat in which something has happened is read again.
#[derive(Default)]
pub struct Memory {
    chats: HashMap<String, Read>,
    done: Option<Vec<Done>>,
    /// So many of them are on the disk.
    written: usize,
}

/// What a chat says about its project and about the person.
#[derive(Default)]
struct Read {
    up_to: i64,
    project: String,
    commits: Vec<String>,
    /// The first moment of every day on which something has happened, and on which the person has said something.
    days: BTreeMap<Date, String>,
    spoke: BTreeMap<Date, String>,
}

/// A chat as the chronicle reads it.
struct Story<'a> {
    events: Vec<(i64, &'a ChatEvent)>,
    who: &'a HashMap<String, AccountRef>,
    zone: TimeZone,
    now: i64,
}

/// By whom, and in which event it was done.
type Found = Option<(usize, Vec<Provider>)>;

/// A name, and how it is found out.
type Rule = (&'static str, fn(&Story) -> Found);

const OF_A_CHAT: [Rule; 9] = [
    ("three", asked_at_once),
    ("head", grew_again),
    ("check", was_caught),
    ("night", through_the_night),
    ("bun", caught_by_the_third),
    ("fish", put_back),
    ("turnip", pulled_together),
    ("what", said_in_three_words),
    ("iron", forged_together),
];

impl<'a> Story<'a> {
    fn new(events: &'a [ChatEvent], who: &'a HashMap<String, AccountRef>, zone: TimeZone, now: i64) -> Self {
        let events = events.iter().filter_map(|event| Some((event.at.parse::<Timestamp>().ok()?.as_second(), event)));
        Self { events: events.collect(), who, zone, now }
    }

    fn program(&self, member: &str) -> Option<Provider> {
        self.who.get(member).map(|account| account.provider)
    }

    /// Each once, in the order of the programs.
    fn programs<'b>(&self, members: impl IntoIterator<Item = &'b String>) -> Vec<Provider> {
        members.into_iter().filter_map(|id| self.program(id)).collect::<BTreeSet<_>>().into_iter().collect()
    }

    /// What the person has said, not the clock.
    fn said(&self) -> impl Iterator<Item = (usize, i64, &'a str, &'a [String])> + '_ {
        self.events.iter().enumerate().filter_map(|(place, (at, event))| match &event.body {
            Body::User { text, to, repeated: false, .. } => Some((place, *at, text.as_str(), to.as_slice())),
            _ => None,
        })
    }

    /// The answers that have ended well.
    fn answers(&self) -> impl Iterator<Item = (usize, i64, &'a str)> + '_ {
        self.events.iter().enumerate().filter_map(|(place, (at, event))| match event.body {
            Body::Turn { status: TurnStatus::Done, .. } => Some((place, *at, event.member_id.as_deref()?)),
            _ => None,
        })
    }

    fn hour(&self, at: i64) -> i8 {
        Timestamp::from_second(at).map_or(12, |at| at.to_zoned_datetime(self.zone.clone()).hour())
    }

    /// Nothing has happened here for so long. Before that nobody knows whether it is over.
    fn is_quiet_for(&self, hours: i64) -> bool {
        self.events.last().is_some_and(|(at, _)| self.now - at >= hours * HOUR)
    }
}

/// Whether the person has done something here.
fn is_of_the_person(body: &Body) -> bool {
    matches!(body, Body::User { repeated: false, .. } | Body::AskDone { auto: false, withdrawn: false, .. })
}

fn is_edit(body: &Body) -> bool {
    matches!(body, Body::Tool { name, failed: false, .. } if crate::tools::WRITES.contains(&name.as_str()))
}

/// One question to several programs, and each has its own mistakes.
fn asked_at_once(story: &Story) -> Found {
    story.said().map(|(place, _, _, to)| (place, story.programs(to))).find(|(_, programs)| programs.len() > 1)
}

/// A subscription had nothing left, and another one went on with the work.
fn grew_again(story: &Story) -> Found {
    let mut spent: Option<&str> = None;
    for (place, (_, event)) in story.events.iter().enumerate() {
        match &event.body {
            Body::Turn { status: TurnStatus::Failed, problem: Some(problem), .. } if is_about_a_limit(problem) => {
                spent = event.member_id.as_deref();
            }
            Body::Turn { status: TurnStatus::Done, .. } if event.member_id.as_deref() == spent => spent = None,
            Body::User { to, .. } => {
                let Some(old) = spent.and_then(|member| story.who.get(member)) else { continue };
                let next = to.iter().filter_map(|id| story.who.get(id)).find(|account| *account != old);
                if let Some(next) = next {
                    return Some((place, vec![old.provider, next.provider]));
                }
            }
            _ => {}
        }
    }
    None
}

fn is_about_a_limit(problem: &str) -> bool {
    let problem = problem.to_lowercase();
    ["лимит", "limit", "quota"].iter().any(|word| problem.contains(word))
}

/// The one who checks has found something, and it went back.
fn was_caught(story: &Story) -> Found {
    story.events.iter().enumerate().find_map(|(place, (_, event))| match &event.body {
        Body::Relay { what: Relayed::Fix, to, of, .. } => {
            Some((place, vec![story.program(of.first()?)?, story.program(to.first()?)?]))
        }
        _ => None,
    })
}

/// Said in the evening, done in the morning, and the person has slept in between.
fn through_the_night(story: &Story) -> Found {
    story.said().find_map(|(place, from, _, to)| {
        let later = story.events[place + 1..].iter().take_while(|(_, event)| !is_of_the_person(&event.body));
        let done = later.enumerate().filter(|(_, (_, event))| {
            matches!(event.body, Body::Turn { status: TurnStatus::Done, .. })
                && event.member_id.as_ref().is_some_and(|member| to.contains(member))
        });
        let (after, (until, event)) = done.last()?;
        let is_night = matches!(story.hour(from), 19..=23 | 0..=3) && matches!(story.hour(*until), 4..=11);
        let program = story.program(event.member_id.as_ref()?)?;
        (is_night && (4 * HOUR..20 * HOUR).contains(&(until - from))).then(|| (place + 1 + after, vec![program]))
    })
}

/// Whether somebody speaks of something that does not work.
fn is_about_a_mistake(text: &str) -> bool {
    const BEGIN: [&str; 14] = [
        "ошибк",
        "слома",
        "почин",
        "чини",
        "упал",
        "падает",
        "глюч",
        "bug",
        "error",
        "broke",
        "crash",
        "fail",
        "fix",
        "glitch",
    ];
    // Not the luggage, which begins with the same letters.
    const WHOLE: [&str; 7] = ["баг", "бага", "багу", "багом", "баге", "баги", "багов"];
    const TOGETHER: [&str; 3] = ["не работает", "doesn't work", "does not work"];
    let text = text.to_lowercase();
    let mut words = text.split(|letter: char| !letter.is_alphanumeric());
    TOGETHER.iter().any(|words| text.contains(words))
        || words.any(|word| WHOLE.contains(&word) || BEGIN.iter().any(|stem| word.starts_with(stem)))
}

/// A mistake got away from two of them. The third was called, and after his answer nobody had to say anything more.
fn caught_by_the_third(story: &Story) -> Found {
    let mut called: Vec<(Provider, usize)> = Vec::new();
    for (place, _, _, to) in story.said() {
        let new: Vec<Provider> =
            story.programs(to).into_iter().filter(|one| called.iter().all(|(known, _)| known != one)).collect();
        match new[..] {
            [] => {}
            [one] => called.push((one, place)),
            // Whoever is asked together does not come after the other.
            _ => return None,
        }
    }
    let [(first, _), (second, _), (third, since)] = called[..] else { return None };
    let tried = |program: Provider, before: usize| {
        story.answers().any(|(place, _, member)| place < before && story.program(member) == Some(program))
    };
    let is_his = story.said().all(|(place, _, _, to)| place < since || story.programs(to) == [third]);
    let is_hunt = story.said().any(|(place, _, text, _)| place <= since && is_about_a_mistake(text));
    let end = story.answers().filter(|(_, _, member)| story.program(member) == Some(third)).last()?.0;
    let is_over = story.said().all(|(place, ..)| place < end) && story.is_quiet_for(12);
    (is_hunt && tried(first, since) && tried(second, since) && is_his && is_over)
        .then(|| (end, vec![first, second, third]))
}

/// Three rounds of changes, and then the first version once more.
fn put_back(story: &Story) -> Found {
    const WORDS: [&str; 12] = [
        "как было",
        "верни назад",
        "верни обратно",
        "вернись к перв",
        "откати",
        "первый вариант",
        "the way it was",
        "put it back",
        "roll it back",
        "revert",
        "the first version",
        "undo all",
    ];
    let short = |text: &str| text.chars().count() <= 160;
    let says = |text: &str| WORDS.iter().any(|words| text.to_lowercase().contains(words));
    let (place, ..) = story.said().skip(3).find(|(_, _, text, _)| short(text) && says(text))?;
    Some((place, Vec::new()))
}

/// Three have worked at it, the person was in it all the time, and in the end there was a commit.
fn pulled_together(story: &Story) -> Found {
    let mut pulled: Vec<&str> = Vec::new();
    let mut said = 0;
    for (place, (_, event)) in story.events.iter().enumerate() {
        match &event.body {
            Body::User { repeated: false, .. } => said += 1,
            Body::Turn { status: TurnStatus::Done, .. } => {
                pulled.extend(event.member_id.as_deref().filter(|member| !pulled.contains(member)));
            }
            _ if pulled.len() >= 3 && said >= 3 && !traces::commits_in(std::slice::from_ref(*event)).is_empty() => {
                let members: Vec<String> = pulled.iter().map(|member| (*member).to_owned()).collect();
                return Some((place, story.programs(&members)));
            }
            _ => {}
        }
    }
    None
}

/// Three words, and it was right at the first try: nobody has said anything since, and something was made.
fn said_in_three_words(story: &Story) -> Found {
    let mut said = story.said();
    let (place, _, text, _) = said.next()?;
    let words = text.split_whitespace().filter(|word| word.chars().any(char::is_alphabetic)).count();
    let has_files = matches!(&story.events[place].1.body, Body::User { files, .. } if !files.is_empty());
    let is_made = story.events.iter().any(|(_, event)| is_edit(&event.body));
    if said.next().is_some() || !(1..=3).contains(&words) || has_files || !is_made || !story.is_quiet_for(24) {
        return None;
    }
    let (end, _, member) = story.answers().last()?;
    Some((end, vec![story.program(member)?]))
}

/// Two have changed files at the same time, for one chat, and it went well.
fn forged_together(story: &Story) -> Found {
    // Who is at work since when, and whether something was changed. What has ended: from, until, by whom, in which event.
    let mut at_work: HashMap<&str, (i64, bool)> = HashMap::new();
    let mut spans: Vec<(i64, i64, &str)> = Vec::new();
    for (place, (at, event)) in story.events.iter().enumerate() {
        let member = event.member_id.as_deref().unwrap_or_default();
        match &event.body {
            Body::User { to, .. } | Body::Relay { to, .. } => {
                for one in to {
                    at_work.entry(one).or_insert((*at, false));
                }
            }
            Body::Turn { status, .. } => {
                let Some((from, true)) = at_work.remove(member) else { continue };
                if *status != TurnStatus::Done {
                    continue;
                }
                let other = spans.iter().find(|(_, until, other)| *other != member && *until > from);
                if let Some((.., other)) = other {
                    return Some((place, vec![story.program(other)?, story.program(member)?]));
                }
                spans.push((from, *at, member));
            }
            body if is_edit(body) => _ = at_work.entry(member).and_modify(|(_, has_edited)| *has_edited = true),
            _ => {}
        }
    }
    None
}

/// The first day after a pause of so many days, and when it began.
fn after_a_pause(days: &BTreeMap<Date, (String, String)>, pause: i32) -> Option<(String, String)> {
    let both = days.iter().zip(days.iter().skip(1));
    let mut long =
        both.filter(|((one, _), (next, _))| next.since(**one).is_ok_and(|between| between.get_days() >= pause));
    long.next().map(|(_, (_, moment))| moment.clone())
}

impl Memory {
    /// Everything that is not about one chat alone.
    fn of_all_chats(&self) -> (Vec<Done>, Vec<Near>) {
        let mut projects: BTreeMap<&str, Vec<(&String, &Read)>> = BTreeMap::new();
        for (chat, read) in &self.chats {
            projects.entry(&read.project).or_default().push((chat, read));
        }
        let together = |chats: &[(&String, &Read)], days: fn(&Read) -> &BTreeMap<Date, String>| {
            let mut all: BTreeMap<Date, (String, String)> = BTreeMap::new();
            for (chat, read) in chats {
                for (day, at) in days(read) {
                    let earliest = all.entry(*day).or_insert_with(|| (at.clone(), (*chat).clone()));
                    if *at < earliest.0 {
                        *earliest = (at.clone(), (*chat).clone());
                    }
                }
            }
            all
        };
        let done = |id: &str, (at, chat_id): (String, String)| Done { id: id.into(), at, chat_id, who: Vec::new() };
        let mut found = Vec::new();
        let mut most = 0;
        for chats in projects.values() {
            let mut commits: Vec<(&String, &String)> =
                chats.iter().flat_map(|(chat, read)| read.commits.iter().map(move |at| (at, *chat))).collect();
            commits.sort_unstable();
            most = most.max(commits.len());
            found.extend(commits.get(COMMITS - 1).map(|(at, chat)| done("thirty", ((*at).clone(), (*chat).clone()))));
            found.extend(after_a_pause(&together(chats, |read| &read.days), LAY).map(|moment| done("stove", moment)));
        }
        let everywhere: Vec<(&String, &Read)> = self.chats.iter().collect();
        found
            .extend(after_a_pause(&together(&everywhere, |read| &read.spoke), AWAY).map(|moment| done("wolf", moment)));
        found.sort_by(|one, other| one.at.cmp(&other.at));
        let near = (1..COMMITS).contains(&most).then(|| Near { id: "thirty".into(), have: most, of: COMMITS });
        (found, near.into_iter().collect())
    }
}

impl Core {
    /// What has been done, and what is on its way. Reads only the chats in which something has happened since the last time, one
    /// after the other, so that nobody waits for all of them.
    pub fn chronicle(&self) -> Result<Chronicle> {
        if self.setting(KEPT).is_some_and(|how| how == "off") {
            return Ok(Chronicle::default());
        }
        let mut memory = self.chapters();
        let memory = &mut *memory;
        if memory.done.is_none() {
            let kept = self.lock().store.own(KEPT)?;
            let kept: Vec<Done> = kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default();
            (memory.written, memory.done) = (kept.len(), Some(kept));
        }
        // Whatever is found stands there at once: a chat that has been read is not read again, also when something after it does not work out.
        let done = memory.done.get_or_insert_default();
        let (chats, heads) = {
            let inner = self.lock();
            (inner.store.chats()?, inner.store.heads()?)
        };
        let there: HashSet<&str> = chats.iter().map(|chat| chat.id.as_str()).collect();
        memory.chats.retain(|chat, _| there.contains(chat.as_str()));
        let zone = TimeZone::system();
        let now = Timestamp::now().as_second();
        for chat in chats.iter().filter(|chat| chat.deleted.is_none()) {
            let head = heads.get(&chat.id).copied().unwrap_or_default();
            let was = memory.chats.get(&chat.id).map(|read| read.up_to);
            // One that has ended a while ago is looked at once more: some deeds are only sure when nothing has followed.
            if was == Some(head) {
                continue;
            }
            let (events, members) = {
                let inner = self.lock();
                (inner.store.story(&chat.id)?, inner.store.everybody(&chat.id)?)
            };
            let who = members.into_iter().map(|member| (member.id, member.account)).collect();
            let story = Story::new(&events, &who, zone.clone(), now);
            // What it has from another chat was done there.
            let copied = chat.branch.as_ref().map_or(0, |branch| branch.end);
            for (id, find) in OF_A_CHAT {
                if done.iter().any(|one| one.id == id) {
                    continue;
                }
                if let Some((place, programs)) = find(&story).filter(|(place, _)| story.events[*place].1.seq > copied) {
                    let at = story.events[place].1.at.clone();
                    done.push(Done { id: id.into(), at, chat_id: chat.id.clone(), who: programs });
                }
            }
            let is_settled = story.is_quiet_for(24);
            let chapter = read(&story, &chat.project, if is_settled { head } else { -1 }, copied);
            memory.chats.insert(chat.id.clone(), chapter);
        }
        let (of_all, near) = memory.of_all_chats();
        let done = memory.done.get_or_insert_default();
        for one in of_all {
            if done.iter().all(|known| known.id != one.id) {
                done.push(one);
            }
        }
        done.sort_by(|one, other| other.at.cmp(&one.at));
        let done = done.clone();
        if done.len() != memory.written {
            // Without room on the disk they are told all the same, and written down the next time.
            match self.lock().store.write(|to| to.keep_own(KEPT, &serde_json::to_vec(&done)?)) {
                Ok(()) => memory.written = done.len(),
                Err(problem) => note!("the chronicle was not written down: {problem:#}"),
            }
        }
        Ok(Chronicle { done, near })
    }

    /// Always before the lock of the store, never behind it.
    fn chapters(&self) -> MutexGuard<'_, Memory> {
        self.read_chapters().lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// `copied`: up to there it has come from another chat, whose commits are counted there.
fn read(story: &Story, project: &str, up_to: i64, copied: i64) -> Read {
    let mut read = Read { up_to, project: project.to_owned(), ..Read::default() };
    for (at, event) in &story.events {
        let Ok(at) = Timestamp::from_second(*at) else { continue };
        let day = at.to_zoned_datetime(story.zone.clone()).date();
        read.days.entry(day).or_insert_with(|| event.at.clone());
        if is_of_the_person(&event.body) {
            read.spoke.entry(day).or_insert_with(|| event.at.clone());
        }
        if event.seq > copied {
            let commits = traces::commits_in(std::slice::from_ref(*event));
            read.commits.extend(commits.into_iter().map(|commit| commit.at));
        }
    }
    read
}

#[cfg(test)]
mod tests {
    use super::*;
    use Provider::{Antigravity, Claude, Codex};

    /// A chat that is written down here. `at` is "1 10:00", the day of December and the time.
    #[derive(Default)]
    struct Chat(Vec<ChatEvent>);

    fn moment(at: &str) -> String {
        let (day, time) = at.split_once(' ').unwrap();
        format!("2026-12-{day:0>2}T{time}:00Z")
    }

    fn seconds(at: &str) -> i64 {
        moment(at).parse::<Timestamp>().unwrap().as_second()
    }

    impl Chat {
        fn add(mut self, at: &str, member: Option<&str>, body: Body) -> Self {
            let (seq, member_id) = (self.0.len() as i64 + 1, member.map(str::to_owned));
            self.0.push(ChatEvent { seq, chat_id: "c".into(), member_id, at: moment(at), body });
            self
        }

        fn say(self, at: &str, to: &[&str], text: &str) -> Self {
            let to = to.iter().map(|id| (*id).to_owned()).collect();
            self.add(at, None, Body::User { text: text.into(), to, files: Vec::new(), repeated: false, offered: false })
        }

        fn done(self, at: &str, member: &str) -> Self {
            self.add(at, Some(member), Body::Turn { status: TurnStatus::Done, problem: None, works: None })
        }

        fn failed(self, at: &str, member: &str, problem: &str) -> Self {
            self.add(
                at,
                Some(member),
                Body::Turn { status: TurnStatus::Failed, problem: Some(problem.into()), works: None },
            )
        }

        fn tool(self, at: &str, member: &str, name: &str, title: &str, printed: Option<&str>) -> Self {
            let (name, title, detail) = (name.into(), title.into(), printed.map(str::to_owned));
            let id = String::new();
            self.add(at, Some(member), Body::Tool { id, name, title, about: None, whole: None, detail, failed: false })
        }

        fn edits(self, at: &str, member: &str) -> Self {
            self.tool(at, member, "Правка", "cart.ts", None)
        }

        fn commits(self, at: &str, member: &str) -> Self {
            let printed = format!("[main {:07x}] Step {}", self.0.len() + 1, self.0.len());
            self.tool(at, member, "Команда", "git commit -m x", Some(&printed))
        }

        fn sends_back(self, at: &str, by: &str, to: &str) -> Self {
            let (to, of) = (vec![to.to_owned()], vec![by.to_owned()]);
            self.add(at, None, Body::Relay { what: Relayed::Fix, text: String::new(), to, of, round: 1, rounds: 2 })
        }

        /// Which event it was, counted from 1, and by whom.
        fn has(&self, id: &str, now: &str) -> Option<(usize, Vec<Provider>)> {
            let own = |id: &str, provider, name: &str| (id.to_owned(), AccountRef { provider, name: name.into() });
            let who = [
                own("a", Claude, "own"),
                own("a2", Claude, "work"),
                own("b", Codex, "own"),
                own("c", Antigravity, "own"),
            ];
            let who = who.into_iter().collect();
            let story = Story::new(&self.0, &who, TimeZone::UTC, seconds(now));
            let (_, find) = OF_A_CHAT.iter().find(|(one, _)| *one == id).unwrap();
            find(&story).map(|(place, who)| (place + 1, who))
        }
    }

    #[test]
    fn one_question_to_two_programs_counts_and_one_to_two_subscriptions_of_the_same_does_not() {
        let chat = Chat::default().say("1 10:00", &["a", "a2"], "Что скажете").say("1 11:00", &["b", "a"], "А вы");
        assert_eq!(chat.has("three", "2 10:00"), Some((2, vec![Claude, Codex])));
    }

    #[test]
    fn another_subscription_goes_on_when_the_limit_of_one_has_run_out() {
        let spent = || Chat::default().say("1 10:00", &["a"], "Чини").failed("1 10:05", "a", "Лимит кончился до 18:00");
        assert_eq!(
            spent().say("1 10:06", &["a2"], "Продолжай").has("head", "2 10:00"),
            Some((3, vec![Claude, Claude]))
        );
        assert_eq!(spent().say("1 10:06", &["b"], "Продолжай").has("head", "2 10:00"), Some((3, vec![Claude, Codex])));
        assert_eq!(spent().say("1 18:06", &["a"], "Продолжай").has("head", "2 10:00"), None, "it was the same one");
        let back = spent().done("1 18:10", "a").say("1 18:20", &["b"], "Проверь");
        assert_eq!(back.has("head", "2 10:00"), None, "he had already gone on himself");
        let lost = Chat::default().say("1 10:00", &["a"], "Чини").failed("1 10:05", "a", "Нет связи").say(
            "1 10:06",
            &["b"],
            "Чини",
        );
        assert_eq!(lost.has("head", "2 10:00"), None);
    }

    #[test]
    fn a_mistake_that_was_found_names_first_who_has_found_it() {
        let chat = Chat::default().say("1 10:00", &["a"], "Чини").done("1 10:20", "a").sends_back("1 10:30", "b", "a");
        assert_eq!(chat.has("check", "2 10:00"), Some((3, vec![Codex, Claude])));
    }

    #[test]
    fn a_job_through_the_night_counts_only_when_the_person_has_slept() {
        let night = || Chat::default().say("1 22:00", &["a", "b"], "Перенеси всё").done("1 22:30", "b");
        assert_eq!(night().done("2 05:30", "a").has("night", "2 10:00"), Some((3, vec![Claude])));
        let awake = night().say("2 01:00", &["b"], "Как там").done("2 05:30", "a");
        assert_eq!(awake.has("night", "2 10:00"), None);
        assert_eq!(night().done("1 23:50", "a").has("night", "2 10:00"), None, "that was the evening");
    }

    #[test]
    fn a_bug_that_got_away_from_two_is_caught_by_the_third_when_nobody_says_anything_after_him() {
        let hunt = |what: &str| {
            let one = Chat::default().say("1 10:00", &["a"], what).done("1 10:20", "a");
            let both = one.say("1 11:00", &["b"], "Теперь ты").done("1 11:20", "b");
            both.say("1 12:00", &["c"], "Осталось тебе").done("1 12:30", "c")
        };
        let bug = "Корзина теряет товары, поймай баг";
        assert_eq!(hunt(bug).has("bun", "2 01:00"), Some((6, vec![Claude, Codex, Antigravity])));
        assert_eq!(hunt(bug).has("bun", "1 13:00"), None, "nobody knows yet whether it is over");
        assert_eq!(hunt(bug).say("1 13:00", &["c"], "Нет, ещё тут").has("bun", "2 10:00"), None);
        assert_eq!(hunt("Собери багаж и напиши текст").has("bun", "2 01:00"), None, "nobody was hunting");
        let together = Chat::default().say("1 10:00", &["a", "b", "c"], "Поймайте баг").done("1 10:20", "c");
        assert_eq!(together.has("bun", "2 10:00"), None);
    }

    #[test]
    fn a_mistake_is_known_by_the_words_people_have_for_it() {
        let words = ["Почини вход", "Тут ошибка", "Оплата не работает", "Fix the login", "It doesn't work", "Два бага"];
        for text in words {
            assert!(is_about_a_mistake(text), "{text}");
        }
        let others = ["Напиши статью про багаж", "Make it nicer", "Придумай название"];
        for text in others {
            assert!(!is_about_a_mistake(text), "{text}");
        }
    }

    #[test]
    fn put_it_back_counts_after_three_rounds_and_not_as_the_first_thing_that_is_asked_for() {
        let rounds = Chat::default().say("1 10:00", &["a"], "Обложку").say("1 10:10", &["a"], "Крупнее").say(
            "1 10:20",
            &["a"],
            "Теплее",
        );
        assert_eq!(rounds.say("1 10:30", &["a"], "Верните, как было").has("fish", "2 10:00"), Some((4, vec![])));
        let first = Chat::default().say("1 10:00", &["a"], "Верни, как было до обновления");
        assert_eq!(first.has("fish", "2 10:00"), None);
    }

    #[test]
    fn three_have_pulled_when_there_is_a_commit_in_the_end() {
        let pull = || {
            let all =
                Chat::default().say("1 10:00", &["a", "b", "c"], "Тянем").done("1 10:10", "a").done("1 10:11", "b");
            all.say("1 10:20", &["c"], "Ещё").done("1 10:30", "c").say("1 10:40", &["a"], "Ещё раз")
        };
        assert_eq!(pull().has("turnip", "2 10:00"), None);
        assert_eq!(
            pull().commits("1 10:50", "a").has("turnip", "2 10:00"),
            Some((7, vec![Claude, Codex, Antigravity]))
        );
    }

    #[test]
    fn three_words_count_when_something_was_made_and_nobody_had_to_say_more() {
        let short =
            |text: &str| Chat::default().say("1 10:00", &["b"], text).edits("1 10:05", "b").done("1 10:10", "b");
        assert_eq!(short("Сделай покрасивее, ладно?").has("what", "2 11:00"), Some((3, vec![Codex])));
        assert_eq!(short("Сделай покрасивее").has("what", "1 12:00"), None, "it may go on today");
        assert_eq!(short("Сделай покрасивее, но не так").has("what", "2 11:00"), None);
        assert_eq!(short("Сделай").say("1 11:00", &["b"], "Не то").has("what", "3 11:00"), None);
        let hello = Chat::default().say("1 10:00", &["b"], "Привет").done("1 10:10", "b");
        assert_eq!(hello.has("what", "3 11:00"), None);
    }

    #[test]
    fn two_forge_at_one_thing_when_both_have_changed_files_at_the_same_time() {
        let both = Chat::default().say("1 10:00", &["a", "b"], "Куйте").edits("1 10:05", "a").edits("1 10:06", "b");
        assert_eq!(
            both.done("1 10:10", "a").done("1 10:12", "b").has("iron", "2 10:00"),
            Some((5, vec![Claude, Codex]))
        );
        let one = Chat::default().say("1 10:00", &["a"], "Куй").edits("1 10:05", "a").done("1 10:10", "a");
        let after = one.say("1 11:00", &["b"], "Теперь ты").edits("1 11:05", "b").done("1 11:10", "b");
        assert_eq!(after.has("iron", "2 10:00"), None);
    }

    #[test]
    fn commits_and_pauses_are_counted_over_all_chats_of_a_project() {
        let who = HashMap::new();
        let read_from = |chat: &Chat, project: &str| {
            read(&Story::new(&chat.0, &who, TimeZone::UTC, seconds("31 10:00")), project, 1, 0)
        };
        let many = |from: usize, count: usize| {
            (0..count)
                .fold(Chat::default(), |chat, n| chat.commits(&format!("{} 10:{:02}", from + n / 50, n % 50), "a"))
        };
        let mut memory = Memory::default();
        memory.chats.insert("one".into(), read_from(&many(1, 20), "shop"));
        memory.chats.insert("two".into(), read_from(&many(2, 12), "shop"));
        memory.chats.insert("three".into(), read_from(&many(3, 5), "blog"));
        let near = |have| vec![Near { id: "thirty".into(), have, of: 33 }];
        assert_eq!(memory.of_all_chats(), (Vec::new(), near(32)));
        memory.chats.insert("four".into(), read_from(&many(9, 1), "shop"));
        let (done, near) = memory.of_all_chats();
        assert_eq!(
            (done[0].id.as_str(), done[0].at.as_str(), done[0].chat_id.as_str()),
            ("thirty", "2026-12-09T10:00:00Z", "four")
        );
        assert_eq!((done.len(), near), (1, Vec::new()));
    }

    #[test]
    fn a_commit_that_a_chat_has_from_another_one_is_counted_once() {
        let chat = Chat::default().commits("1 10:00", "a").commits("1 10:01", "a").commits("2 10:00", "a");
        let who = HashMap::new();
        let story = Story::new(&chat.0, &who, TimeZone::UTC, seconds("31 10:00"));
        let commits = |copied| read(&story, "shop", 1, copied).commits.len();
        assert_eq!((commits(0), commits(2)), (3, 1));
    }

    #[test]
    fn a_week_without_the_person_and_three_months_without_a_project_end_with_the_first_day_after_them() {
        let days = |all: &[(&str, &str)]| {
            all.iter()
                .map(|(day, chat)| (day.parse().unwrap(), (format!("{day}T10:00:00Z"), (*chat).to_owned())))
                .collect()
        };
        let here = days(&[("2026-07-01", "a"), ("2026-07-07", "b"), ("2026-07-14", "c"), ("2026-10-12", "d")]);
        assert_eq!(after_a_pause(&here, AWAY), Some(("2026-07-14T10:00:00Z".into(), "c".into())));
        assert_eq!(after_a_pause(&here, LAY), Some(("2026-10-12T10:00:00Z".into(), "d".into())));
        assert_eq!(after_a_pause(&days(&[("2026-07-01", "a"), ("2026-07-07", "b")]), AWAY), None);
    }
}
