//! The companion on the desktop of the Mac: what he shows, and when he says something. Only decides; `apps/mac` draws him. In a page he
//! belongs to one chat (web/src/companion), and here he speaks for all of them. Nothing of it is made up: he shows what is so.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use gorynych_core::COMMANDS;
use gorynych_core::model::{Account, Body, Chat, Member, MemberState, Push, TurnStatus};
use jiff::{Timestamp, ZonedDateTime};
use serde_json::{Map, Value};

use crate::news::{Kind, News};

/// What somebody at work does, as far as it is seen from outside. Of two that the same program does the later one here counts.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub enum Doing {
    Checks,
    Thinks,
    /// Words come, or a command runs.
    Works,
    Waits,
}

/// What each program does, in the order of `Provider::ALL`. Whoever is not at work is missing.
pub type Heads = [Option<Doing>; 3];

/// What he shows, what must not be missed first.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Default)]
pub enum Mood {
    /// Somebody waits for the person, or could not finish and nobody has looked at it.
    Needed(Heads),
    /// Something has ended that nobody has looked at.
    Ended,
    Works(Heads),
    /// The subscription that was used last is at its limit.
    Spent,
    Sleeps,
    #[default]
    Rests,
}

/// That, and the chat it is about when there is one.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Shown {
    pub mood: Mood,
    pub chat: Option<Of>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Of {
    pub id: String,
    pub title: String,
}

impl From<Mood> for Shown {
    fn from(mood: Mood) -> Self {
        Self { mood, chat: None }
    }
}

/// So long after the last words somebody is still speaking, as in web/src/heads/talking.ts.
const BREATH: Duration = Duration::from_millis(1100);
/// From when to when he sleeps, in hours of this Mac, as in web/src/companion/mood.ts.
const NIGHT: (i8, i8) = (23, 6);

/// What the person has chosen for him, out of the settings of the page.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Chosen {
    /// Nobody is there until somebody is chosen.
    pub who: Option<String>,
    /// He stands on the desktop and not in the chats of the app.
    pub is_out: bool,
    pub away: Away,
    /// He stays also while somebody else sees the screen.
    pub stays: bool,
    /// What opens his slate from anywhere, as the page writes keys down (web/src/lib/keys.ts).
    pub keys: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Away {
    #[default]
    No,
    Until(Timestamp),
    UntilCalled,
}

impl Chosen {
    pub const WHO: &str = "companion";
    pub const OUT: &str = "companionOut";
    pub const AWAY: &str = "companionAway";
    pub const STAYS: &str = "companionStays";
    /// The wardrobe offers it once, and not to somebody who has let him out already.
    pub const OFFERED: &str = "companionOffered";
    const NO_KEYS: &str = "companionKeys";
    /// Under this name they are among all the others that the person can change.
    const KEYS: &str = "slate";
    const USUAL_KEYS: &str = "alt+shift+Space";

    pub fn of(settings: &Map<String, Value>) -> Self {
        let is_yes = |name| settings.get(name) == Some(&Value::Bool(true));
        Self {
            who: settings.get(Self::WHO).and_then(Value::as_str).map(str::to_owned),
            is_out: is_yes(Self::OUT),
            away: match settings.get(Self::AWAY) {
                Some(Value::Bool(true)) => Away::UntilCalled,
                Some(Value::String(until)) => until.parse().map_or(Away::No, Away::Until),
                _ => Away::No,
            },
            stays: is_yes(Self::STAYS),
            keys: (settings.get(Self::NO_KEYS) != Some(&Value::Bool(false))).then(|| {
                let own = settings.get("keys").and_then(|keys| keys.get(Self::KEYS)?.as_str());
                own.unwrap_or(Self::USUAL_KEYS).to_owned()
            }),
        }
    }

    /// Who should stand on the desktop at this moment.
    pub fn there_now(&self) -> Option<&str> {
        self.there(Timestamp::now())
    }

    fn there(&self, now: Timestamp) -> Option<&str> {
        let is_away = match self.away {
            Away::No => false,
            Away::Until(end) => now < end,
            Away::UntilCalled => true,
        };
        self.who.as_deref().filter(|_| self.is_out && !is_away)
    }
}

/// For `Chosen::AWAY`: when somebody comes back who was sent away until tomorrow.
pub fn until_tomorrow() -> Value {
    tomorrow(&ZonedDateTime::now()).to_string().into()
}

/// In the morning. Whoever says it in the middle of the night means the morning that is coming.
fn tomorrow(now: &ZonedDateTime) -> Timestamp {
    const LATE: i8 = 3;
    let day = if now.hour() < LATE { Ok(now.date()) } else { now.date().tomorrow() };
    let morning = day.and_then(|day| day.at(NIGHT.1, 0, 0, 0).to_zoned_datetime(now.time_zone().clone()));
    morning.map_or_else(|_| now.timestamp(), |morning| morning.timestamp())
}

/// Everything that goes on in the chats, as far as he has to know it.
#[derive(Default)]
pub struct Around {
    chats: HashMap<String, Chat>,
    accounts: HashMap<String, Account>,
    /// Members whose words are coming or whose command runs.
    seen: HashSet<String>,
    words: Option<Instant>,
    /// When the work in a chat has begun and when it has ended, as he has heard it. Of what went on before he came he knows neither.
    began: HashMap<String, Instant>,
    ended: HashMap<String, Instant>,
}

impl Around {
    /// Whether he may have to show something else after it.
    pub fn hear(&mut self, push: &Push, now: Instant) -> bool {
        match push {
            Push::Snapshot { state, live, .. } => {
                self.chats = state.chats.iter().map(|chat| (chat.id.clone(), chat.clone())).collect();
                self.accounts = state.accounts.iter().map(|account| (account.id.clone(), account.clone())).collect();
                let is_seen = live.iter().filter(|live| live.tool.is_some() || !live.text.is_empty());
                self.seen = is_seen.map(|live| live.member_id.clone()).collect();
                (self.began, self.ended) = Default::default();
            }
            Push::Chat { chat } => {
                let idle = chat.members.iter().filter(|member| member.state == MemberState::Idle);
                idle.for_each(|member| _ = self.seen.remove(&member.id));
                let before = self.chats.insert(chat.id.clone(), chat.clone()).as_ref().map(is_over);
                if is_over(chat) {
                    self.began.remove(&chat.id);
                    if before != Some(true) {
                        self.ended.insert(chat.id.clone(), now);
                    }
                } else if before != Some(false) {
                    self.began.insert(chat.id.clone(), now);
                }
            }
            Push::ChatGone { id } => {
                self.chats.remove(id);
                self.began.remove(id);
                self.ended.remove(id);
            }
            Push::Account { account } => _ = self.accounts.insert(account.id.clone(), account.clone()),
            Push::AccountGone { id } => _ = self.accounts.remove(id),
            // They come many times in a second, and only the first one changes anything.
            Push::Live { member_id, .. } | Push::LiveTool { member_id, tool: Some(_), .. } => {
                self.words = Some(now);
                return !self.seen.contains(member_id) && self.seen.insert(member_id.clone());
            }
            Push::LiveTool { member_id, tool: None, .. } => _ = self.seen.remove(member_id),
            // The answer is whole, and what comes after it has to be thought of first.
            Push::Event { event } if matches!(event.body, Body::Answer { .. } | Body::Turn { .. }) => {
                event.member_id.iter().for_each(|member| _ = self.seen.remove(member));
            }
            _ => return false,
        }
        true
    }

    /// Words come right now. Otherwise he stands still, though he is at work.
    pub fn speaks(&self, now: Instant) -> bool {
        self.words.is_some_and(|last| now.saturating_duration_since(last) < BREATH)
    }

    /// How soon he falls silent, if he speaks and nothing more is said.
    pub fn silence(&self, now: Instant) -> Option<Duration> {
        let until = self.words? + BREATH;
        until.checked_duration_since(now).filter(|left| !left.is_zero())
    }

    pub fn shown_now(&self) -> Shown {
        let now = ZonedDateTime::now();
        self.shown(now.timestamp(), now.hour())
    }

    fn shown(&self, at: Timestamp, hour: i8) -> Shown {
        let mut open: Vec<&Chat> =
            self.chats.values().filter(|chat| !chat.archived && chat.deleted_at.is_none()).collect();
        // The one that has been quiet longest comes first.
        open.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
        let mut heads = Heads::default();
        for (chat, member) in open.iter().flat_map(|chat| chat.members.iter().map(move |member| (chat, member))) {
            let head = &mut heads[member.provider as usize];
            *head = (*head).max(self.doing(chat, member));
        }
        let waits = |chat: &&&Chat| chat.members.iter().any(|member| member.state == MemberState::Waiting);
        let has_ended = |chat: &Chat, how| chat.unread && chat.outcome == Some(how) && is_over(chat);
        // Whoever has given somebody new work since then has been here, and knows it.
        let begun_last = self.began.values().max();
        let is_news = |chat: &Chat| begun_last.is_none() || self.ended.get(&chat.id) > begun_last;
        let of = |chat: &Chat, mood| {
            let (id, title) = (chat.id.clone(), chat.title.clone());
            Shown { mood, chat: Some(Of { id, title }) }
        };
        if let Some(chat) = open.iter().find(waits) {
            of(chat, Mood::Needed(heads))
        } else if let Some(chat) = open.iter().rev().find(|chat| has_ended(chat, TurnStatus::Failed)) {
            // Which of them it was is written in the chat. The first one brings it.
            chat.members.first().inspect(|member| heads[member.provider as usize] = Some(Doing::Waits));
            of(chat, Mood::Needed(heads))
        } else if let Some(chat) = open.iter().rev().find(|chat| has_ended(chat, TurnStatus::Done) && is_news(chat)) {
            of(chat, Mood::Ended)
        } else if heads.iter().any(Option::is_some) {
            Mood::Works(heads).into()
        } else if self.is_spent(open.last().copied(), at) {
            Mood::Spent.into()
        } else if hour >= NIGHT.0 || hour < NIGHT.1 {
            Mood::Sleeps.into()
        } else {
            Mood::Rests.into()
        }
    }

    fn doing(&self, chat: &Chat, member: &Member) -> Option<Doing> {
        match member.state {
            MemberState::Waiting => Some(Doing::Waits),
            MemberState::Idle if member.queued == 0 => None,
            _ if self.seen.contains(&member.id) => Some(Doing::Works),
            _ if chat.check.as_ref().is_some_and(|check| check.by == member.id) => Some(Doing::Checks),
            _ => Some(Doing::Thinks),
        }
    }

    fn is_spent(&self, last: Option<&Chat>, at: Timestamp) -> bool {
        let own =
            last.into_iter().flat_map(|chat| &chat.members).filter_map(|member| self.accounts.get(&member.account_id));
        own.flat_map(|account| &account.limits).any(|window| {
            let is_over = window
                .resets_at
                .as_ref()
                .and_then(|resets| resets.parse::<Timestamp>().ok())
                .is_some_and(|resets| resets <= at);
            window.used.round() >= 100.0 && !is_over
        })
    }
}

fn is_free(member: &Member) -> bool {
    member.state == MemberState::Idle && member.queued == 0
}

/// Nobody in it is at work any more.
fn is_over(chat: &Chat) -> bool {
    chat.members.iter().all(is_free)
}

/// What the person can press under his words.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Key {
    Allow,
    Deny,
    Open,
    /// To say what comes next, right there.
    GoOn,
    /// Heard. He need not say it any more.
    Hush,
    /// He was hidden a moment ago, and is to come back.
    Back,
}

/// One may say yes here only to what the core calls light, and only as long as all of it is seen: whoever draws it takes that key away
/// when it does not fit. A no does no harm. Everything else is answered in the chat.
pub fn keys(news: &News) -> &'static [Key] {
    match &news.kind {
        Kind::Wants { light: true, .. } => &[Key::Allow, Key::Deny, Key::Open],
        Kind::Wants { light: false, .. } => &[Key::Open, Key::Deny],
        Kind::Asks => &[Key::Open],
        Kind::Ended | Kind::Failed => &[Key::Open, Key::GoOn],
    }
}

/// What stands under the first line.
#[derive(Clone, PartialEq, Debug)]
pub enum Below {
    /// Every letter of it counts, and where it breaks off that has to be said.
    Whole(String),
    /// A question, or what went wrong.
    Words(String),
}

/// All that is wanted, as it stands in the chat. What an agent has said at the end is read there.
pub fn below(news: &News) -> Option<Below> {
    match &news.kind {
        // That it is a command is seen. Of anything else the kind is told, as in the chat.
        Kind::Wants { tool, whole, .. } if COMMANDS.contains(&tool.as_str()) => Some(Below::Whole(whole.clone())),
        Kind::Wants { tool, whole, .. } => Some(Below::Whole(format!("{tool}\n{whole}"))),
        Kind::Asks | Kind::Failed if !news.text.is_empty() => Some(Below::Words(news.text.clone())),
        _ => None,
    }
}

struct Told {
    news: News,
    since: Instant,
    /// So long it is seen without anybody coming close.
    until: Instant,
    is_heard: bool,
}

/// His balloon. One thing at a time, only when something has changed, and once: after that he says it again only to whoever comes close.
#[derive(Default)]
pub struct Speech {
    /// What was told and is still so, the oldest first.
    open: Vec<Told>,
}

impl Speech {
    const ASKS: Duration = Duration::from_secs(30);
    const ENDED: Duration = Duration::from_secs(12);
    /// So long macOS waits with a notice while he is in sight.
    pub const PATIENCE: Duration = Duration::from_secs(60);

    pub fn tell(&mut self, news: News, now: Instant) {
        let before = self.open.iter().position(|told| told.news.name == news.name).map(|at| self.open.remove(at));
        self.open.push(match before {
            // What only says more takes the place of what was there, and calls nobody.
            Some(before) if news.quiet => Told { news: News { quiet: before.news.quiet, ..news }, ..before },
            _ => {
                let long = if is_ask(&news) { Self::ASKS } else { Self::ENDED };
                let until = if news.quiet { now } else { now + long };
                Told { news, since: now, until, is_heard: false }
            }
        });
    }

    /// It is over, or somebody has seen it.
    pub fn take(&mut self, name: &str) {
        self.open.retain(|told| told.news.name != name);
    }

    /// The person was there while he said it. It need not be told by anybody else, and stays only as long as they are there.
    pub fn heard(&mut self, name: &str, now: Instant) {
        for told in self.open.iter_mut().filter(|told| told.news.name == name) {
            (told.until, told.is_heard) = (told.until.min(now), true);
        }
    }

    /// What was told and is still so.
    pub fn knows(&self, name: &str) -> Option<&News> {
        self.open.iter().map(|told| &told.news).find(|news| news.name == name)
    }

    /// What macOS has to tell after all: nobody has come to him in all this time, and it is still so.
    pub fn unheard(&self, name: &str, now: Instant) -> Option<&News> {
        /// Whoever asks was woken by a clock of its own.
        const ABOUT: Duration = Duration::from_secs(1);
        let is_late = |told: &&Told| now.saturating_duration_since(told.since) + ABOUT >= Self::PATIENCE;
        let told = self.open.iter().find(|told| told.news.name == name).filter(is_late)?;
        (!told.is_heard && !told.news.quiet).then_some(&told.news)
    }

    /// What stands in the balloon at this moment. `near`: the pointer is on him.
    pub fn says(&self, now: Instant, near: bool) -> Option<&News> {
        let all = self.open.iter().enumerate().filter(|(_, told)| near || told.until > now);
        // Whoever waits longest is heard first. Of what has ended the last one counts.
        let place = |at: usize, news: &News| match &news.kind {
            Kind::Wants { .. } | Kind::Asks => (0, at),
            Kind::Failed => (1, usize::MAX - at),
            Kind::Ended => (2, usize::MAX - at),
        };
        all.min_by_key(|(at, told)| place(*at, &told.news)).map(|(_, told)| &told.news)
    }

    /// When the balloon may be another one by itself.
    pub fn changes(&self, now: Instant) -> Option<Instant> {
        self.open.iter().map(|told| told.until).filter(|until| *until > now).min()
    }
}

fn is_ask(news: &News) -> bool {
    matches!(news.kind, Kind::Wants { .. } | Kind::Asks)
}

#[cfg(test)]
mod tests {
    use gorynych_core::model::{AccountStatus, ChatEvent, Check, LimitWindow, Mode};
    use gorynych_core::provider::Provider;
    use serde_json::json;

    use crate::news::Can;

    use super::*;

    const DAY: i8 = 15;

    fn member(id: &str, provider: Provider, state: MemberState) -> Member {
        Member {
            id: id.into(),
            chat_id: "c".into(),
            account_id: format!("{}/own", provider.key()),
            provider,
            account_name: String::new(),
            model: None,
            effort: None,
            works: None,
            keeps: None,
            mode: Mode::Program,
            state,
            queued: 0,
            later: false,
            role: None,
            suggestion: None,
        }
    }

    fn chat(id: &str, members: Vec<Member>) -> Chat {
        Chat {
            id: id.into(),
            project_id: "p".into(),
            title: "Сайт".into(),
            created_at: String::new(),
            updated_at: "2026-12-25T10:00:00Z".into(),
            archived: false,
            deleted_at: None,
            members,
            former: Vec::new(),
            unread: false,
            outcome: Some(TurnStatus::Done),
            check: None,
            line: Vec::new(),
            held: None,
            stage: None,
            stands: None,
            yours: None,
            folder: None,
            place: None,
            branch: None,
            versions: Vec::new(),
            turned: 0,
            rev: 0,
        }
    }

    fn at() -> Timestamp {
        "2026-12-25T12:00:00Z".parse().unwrap()
    }

    fn around(chats: Vec<Chat>) -> Around {
        let mut around = Around::default();
        chats.into_iter().for_each(|chat| assert!(around.hear(&Push::Chat { chat }, Instant::now())));
        around
    }

    use MemberState::{Idle, Waiting, Working};
    use Provider::{Antigravity, Claude, Codex};

    #[test]
    fn he_stands_on_the_desktop_only_when_he_was_let_out_and_not_sent_away() {
        let there = |settings: Value| {
            let chosen = Chosen::of(settings.as_object().unwrap());
            chosen.there(at()).map(str::to_owned)
        };
        let cat = Some("cat".to_owned());
        assert_eq!(there(json!({ "companion": "cat", "companionOut": true })), cat);
        assert_eq!(there(json!({ "companion": "cat" })), None);
        assert_eq!(there(json!({ "companionOut": true })), None, "nobody was chosen");
        assert_eq!(there(json!({ "companion": "cat", "companionOut": true, "companionAway": true })), None);
        for (until, who) in [("2026-12-25T12:00:01Z", None), ("2026-12-25T12:00:00Z", cat.clone()), ("soon", cat)] {
            let settings = json!({ "companion": "cat", "companionOut": true, "companionAway": until });
            assert_eq!(there(settings), who, "{until}");
        }
        assert!(Chosen::of(json!({ "companionStays": true }).as_object().unwrap()).stays);
    }

    #[test]
    fn his_slate_has_keys_until_somebody_changes_them_or_does_not_want_any() {
        let keys = |settings: Value| Chosen::of(settings.as_object().unwrap()).keys;
        assert_eq!(keys(json!({})).as_deref(), Some("alt+shift+Space"));
        assert_eq!(keys(json!({ "keys": { "search": "mod+KeyP" } })).as_deref(), Some("alt+shift+Space"));
        assert_eq!(keys(json!({ "keys": { "slate": "mod+alt+KeyG" } })).as_deref(), Some("mod+alt+KeyG"));
        assert_eq!(keys(json!({ "companionKeys": false, "keys": { "slate": "mod+alt+KeyG" } })), None);
    }

    #[test]
    fn tomorrow_begins_in_the_morning() {
        let at = |time: &str| tomorrow(&format!("2026-12-{time}:00[Europe/Berlin]").parse().unwrap()).to_string();
        assert_eq!(at("25T16:20"), "2026-12-26T05:00:00Z");
        assert_eq!(at("25T04:00"), "2026-12-26T05:00:00Z");
        assert_eq!(at("26T01:30"), "2026-12-26T05:00:00Z", "at night it is the morning that is coming");
        assert_eq!(at("31T23:59"), "2027-01-01T05:00:00Z");
    }

    #[test]
    fn he_shows_what_must_not_be_missed_first_over_all_chats() {
        let waits = chat("waits", vec![member("a", Codex, Waiting)]);
        let failed = Chat {
            unread: true,
            outcome: Some(TurnStatus::Failed),
            ..chat("failed", vec![member("b", Antigravity, Idle)])
        };
        let ended = Chat { unread: true, ..chat("ended", vec![member("c", Claude, Idle)]) };
        let works = chat("works", vec![member("d", Claude, Working)]);
        let quiet = chat("quiet", vec![member("e", Claude, Idle)]);
        let mut all = vec![quiet, works, ended, failed, waits];
        let mut shown = Vec::new();
        while !all.is_empty() {
            shown.push(around(all.clone()).shown(at(), DAY).mood);
            all.pop();
        }
        let thinks = Some(Doing::Thinks);
        assert_eq!(
            shown,
            [
                Mood::Needed([thinks, Some(Doing::Waits), None]),
                Mood::Needed([thinks, None, Some(Doing::Waits)]),
                Mood::Ended,
                Mood::Works([thinks, None, None]),
                Mood::Rests,
            ]
        );
    }

    #[test]
    fn work_that_was_begun_after_an_end_goes_before_it() {
        let ended = || Chat { unread: true, ..chat("ended", vec![member("a", Claude, Idle)]) };
        let works = |id: &str| chat(id, vec![member(id, Codex, Working)]);
        let shown = |around: &Around| around.shown(at(), DAY).mood;
        let start = Instant::now();
        let mut around = Around::default();
        let hear = |around: &mut Around, chat: Chat, second| {
            around.hear(&Push::Chat { chat }, start + Duration::from_secs(second));
        };
        hear(&mut around, works("ended"), 0);
        hear(&mut around, ended(), 1);
        assert_eq!(shown(&around), Mood::Ended);
        hear(&mut around, works("next"), 2);
        assert!(matches!(shown(&around), Mood::Works(_)), "the person has seen the end, and gave somebody more to do");
        // What goes on in a chat all the time says nothing new about when it has begun.
        hear(&mut around, Chat { title: "Другой".into(), ..works("next") }, 3);
        hear(&mut around, works("other"), 4);
        hear(&mut around, Chat { unread: true, ..chat("other", vec![member("other", Codex, Idle)]) }, 5);
        let of = around.shown(at(), DAY);
        assert_eq!((of.mood, of.chat.unwrap().id.as_str()), (Mood::Ended, "other"), "an end is news again");
        hear(&mut around, Chat { unread: true, ..chat("next", vec![member("next", Codex, Idle)]) }, 6);
        assert_eq!(shown(&around), Mood::Ended);
    }

    #[test]
    fn a_press_leads_to_whoever_has_waited_longest_and_to_what_has_ended_last() {
        let at_hour = |hour: u32, chat: Chat| Chat { updated_at: format!("2026-12-25T0{hour}:00:00Z"), ..chat };
        let waits = |id: &str, hour| at_hour(hour, chat(id, vec![member(id, Codex, Waiting)]));
        let ended = |id: &str, hour| at_hour(hour, Chat { unread: true, ..chat(id, vec![member(id, Claude, Idle)]) });
        let leads = |chats: Vec<Chat>| around(chats).shown(at(), DAY).chat.map(|of| of.id);
        let all = vec![ended("e", 9), waits("b", 5), waits("a", 3), waits("c", 7), ended("d", 1)];
        assert_eq!(leads(all).as_deref(), Some("a"));
        assert_eq!(leads(vec![ended("a", 3), ended("b", 9), ended("c", 5)]).as_deref(), Some("b"));
        assert_eq!(leads(vec![chat("a", vec![member("a", Claude, Working)])]), None);
    }

    #[test]
    fn what_lies_in_the_archive_or_was_stopped_by_the_person_does_not_call() {
        let unread = Chat { unread: true, ..chat("c", vec![member("a", Claude, Idle)]) };
        assert_eq!(around(vec![unread.clone()]).shown(at(), DAY).mood, Mood::Ended);
        for quiet in [
            Chat { archived: true, ..unread.clone() },
            Chat { deleted_at: Some("2026-12-25T11:00:00Z".into()), ..unread.clone() },
            Chat { outcome: Some(TurnStatus::Stopped), ..unread },
        ] {
            assert_eq!(around(vec![quiet]).shown(at(), DAY).mood, Mood::Rests);
        }
    }

    #[test]
    fn a_head_does_the_most_that_its_program_does_anywhere() {
        let checker = Check { by: "c".into(), rounds: 3 };
        let one = Chat {
            check: Some(checker),
            ..chat("one", vec![member("a", Claude, Working), member("c", Codex, Working)])
        };
        let mut around = around(vec![one, chat("two", vec![member("b", Claude, Working)])]);
        assert_eq!(around.shown(at(), DAY).mood, Mood::Works([Some(Doing::Thinks), Some(Doing::Checks), None]));
        let words = |member: &str| Push::Live {
            chat_id: "two".into(),
            member_id: member.into(),
            block: 0,
            at: 0,
            text: "Так".into(),
        };
        let now = Instant::now();
        assert!(around.hear(&words("b"), now) && !around.hear(&words("b"), now), "only the first word is news");
        assert_eq!(around.shown(at(), DAY).mood, Mood::Works([Some(Doing::Works), Some(Doing::Checks), None]));
        // Only while words come he moves.
        assert!(around.speaks(now + Duration::from_millis(900)) && !around.speaks(now + Duration::from_secs(2)));
        assert_eq!(around.silence(now + Duration::from_millis(100)), Some(Duration::from_secs(1)));
        assert_eq!(around.silence(now + Duration::from_secs(2)), None);
        let answer = Body::Answer { text: "Так".into() };
        let event =
            ChatEvent { seq: 1, chat_id: "two".into(), member_id: Some("b".into()), at: String::new(), body: answer };
        around.hear(&Push::Event { event }, now);
        assert_eq!(around.shown(at(), DAY).mood, Mood::Works([Some(Doing::Thinks), Some(Doing::Checks), None]));
    }

    #[test]
    fn he_is_out_of_fire_for_the_subscription_that_was_used_last_and_sleeps_at_night() {
        let account = |used: f64, resets_at: &str| Account {
            id: "claude/own".into(),
            provider: Claude,
            name: String::new(),
            own: true,
            status: AccountStatus::Ready,
            problem: None,
            email: None,
            plan: None,
            sign_in_ends: None,
            limits: vec![LimitWindow {
                key: "five".into(),
                label: "5 часов".into(),
                used,
                resets_at: Some(resets_at.into()),
            }],
            limits_checked_at: None,
            models: Vec::new(),
            usual: None,
            by_itself: None,
            rev: 0,
        };
        let mood = |used, resets_at: &str, chats: Vec<Chat>, hour| {
            let mut around = around(chats);
            around.hear(&Push::Account { account: account(used, resets_at) }, Instant::now());
            around.shown(at(), hour).mood
        };
        let own = || vec![chat("c", vec![member("a", Claude, Idle)])];
        assert_eq!(mood(99.6, "2026-12-25T13:00:00Z", own(), DAY), Mood::Spent);
        assert_eq!(mood(98.0, "2026-12-25T13:00:00Z", own(), DAY), Mood::Rests);
        assert_eq!(mood(100.0, "2026-12-25T11:00:00Z", own(), DAY), Mood::Rests, "the window has begun anew");
        let later = Chat { updated_at: "2026-12-25T11:00:00Z".into(), ..chat("d", vec![member("b", Codex, Idle)]) };
        assert_eq!(mood(100.0, "2026-12-25T13:00:00Z", [own(), vec![later]].concat(), DAY), Mood::Rests);
        let night = [22, 23, 0, 5, 6].map(|hour| around(own()).shown(at(), hour).mood);
        assert_eq!(night, [Mood::Rests, Mood::Sleeps, Mood::Sleeps, Mood::Sleeps, Mood::Rests]);
    }

    fn wants(tool: &str, light: bool) -> Kind {
        Kind::Wants { tool: tool.into(), whole: "cd web\npnpm test".into(), light }
    }

    /// `ask:` is a command, `why:` a question, `done:` an end and `lost:` one that did not go well.
    fn news(name: &str) -> News {
        let (kind, can) = match name.split(':').next() {
            Some("ask") => (wants("Команда", true), Can::Open),
            Some("why") => (Kind::Asks, Can::Open),
            Some("lost") => (Kind::Failed, Can::Reply),
            _ => (Kind::Ended, Can::Reply),
        };
        let (title, who, text) = ("Сайт".into(), String::new(), "Лимит исчерпан".into());
        News { name: name.into(), chat: "c".into(), title, who, text, can, kind, quiet: false, sound: None }
    }

    #[test]
    fn he_says_one_thing_at_a_time_and_whoever_waits_longest_is_heard_first() {
        let (mut speech, now) = (Speech::default(), Instant::now());
        assert_eq!(speech.says(now, true), None, "never without a reason");
        for name in ["done:a", "ask:1", "done:b", "lost:c", "why:2", "done:d"] {
            speech.tell(news(name), now);
        }
        let mut heard = Vec::new();
        while let Some(name) = speech.says(now, false).map(|news| news.name.clone()) {
            speech.take(&name);
            heard.push(name);
        }
        assert_eq!(heard, ["ask:1", "why:2", "lost:c", "done:d", "done:b", "done:a"]);
    }

    #[test]
    fn he_falls_silent_by_himself_and_says_it_again_to_whoever_comes_close() {
        let (mut speech, now) = (Speech::default(), Instant::now());
        speech.tell(news("done:a"), now);
        speech.tell(news("ask:1"), now);
        let [soon, later, late] = [13, 29, 31].map(|seconds| now + Duration::from_secs(seconds));
        assert_eq!(speech.changes(now), Some(now + Speech::ENDED));
        assert_eq!(speech.says(soon, false).unwrap().name, "ask:1");
        assert!(speech.says(later, false).is_some() && speech.says(late, false).is_none());
        assert_eq!(speech.says(late, true).unwrap().name, "ask:1");
        assert_eq!(speech.changes(late), None);
        speech.take("ask:1");
        assert_eq!(speech.says(late, true).unwrap().name, "done:a");
        assert!(speech.knows("done:a").is_some() && speech.knows("ask:1").is_none());
    }

    #[test]
    fn what_only_says_more_calls_nobody() {
        let (mut speech, now) = (Speech::default(), Instant::now());
        let more = |name: &str| News { quiet: true, who: "Проверить 3".into(), ..news(name) };
        speech.tell(more("done:a"), now);
        assert_eq!(speech.says(now, false), None);
        speech.tell(news("done:b"), now);
        speech.tell(more("done:b"), now + Duration::from_secs(5));
        assert_eq!(speech.says(now + Duration::from_secs(11), false).unwrap().who, "Проверить 3");
        assert_eq!(speech.says(now + Duration::from_secs(13), false), None, "it is not seen any longer for that");
    }

    #[test]
    fn macos_tells_it_after_a_minute_in_which_nobody_has_come_to_him() {
        let (mut speech, now) = (Speech::default(), Instant::now());
        let at = |seconds| now + Duration::from_secs(seconds);
        for name in ["ask:1", "ask:2", "ask:3", "done:a"] {
            speech.tell(news(name), now);
        }
        assert_eq!(speech.unheard("ask:1", at(30)), None);
        assert_eq!(speech.unheard("ask:1", at(60)).unwrap().name, "ask:1");
        // Somebody was there, or has done something about it.
        speech.heard("ask:2", at(5));
        speech.take("ask:3");
        assert_eq!((speech.unheard("ask:2", at(60)), speech.unheard("ask:3", at(60))), (None, None));
        assert_eq!(speech.says(at(6), true).unwrap().name, "ask:1", "and he goes on with the others");
        // The same chat has ended once more, so its minute begins anew. What only says more is no beginning.
        speech.tell(news("done:a"), at(40));
        speech.tell(News { quiet: true, who: "Проверить 3".into(), ..news("done:a") }, at(50));
        assert_eq!(speech.unheard("done:a", at(60)), None);
        let told = speech.unheard("done:a", at(100)).unwrap();
        assert_eq!((told.who.as_str(), told.quiet), ("Проверить 3", false));
    }

    #[test]
    fn from_here_one_can_say_yes_only_to_what_can_be_taken_back_and_no_to_everything() {
        let ask = news("ask:1");
        assert_eq!(keys(&ask), [Key::Allow, Key::Deny, Key::Open]);
        assert_eq!(keys(&News { kind: wants("Command", false), ..ask.clone() }), [Key::Open, Key::Deny]);
        assert_eq!(keys(&news("why:1")), [Key::Open], "it is answered with words");
        assert_eq!(keys(&news("done:a")), [Key::Open, Key::GoOn]);
    }

    #[test]
    fn what_is_wanted_stands_there_as_in_the_chat_and_what_was_said_at_the_end_is_read_in_the_chat() {
        let below = |kind| below(&News { kind, ..news("done:a") });
        assert_eq!(below(wants("Command", true)), Some(Below::Whole("cd web\npnpm test".into())));
        assert_eq!(below(wants("Правка", true)), Some(Below::Whole("Правка\ncd web\npnpm test".into())));
        assert_eq!(below(Kind::Asks), Some(Below::Words("Лимит исчерпан".into())));
        assert_eq!((below(Kind::Failed).is_some(), below(Kind::Ended)), (true, None));
    }
}
