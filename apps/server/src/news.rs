//! What is worth telling somebody who is not looking: an agent needs an answer, or everybody in a chat has finished.
//! Only decides and finds the words; showing is `notices.rs`.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use gorynych_core::model::{Body, By, Chat, ChatEvent, Member, MemberState, Net, Push, TurnStatus, Yours};
use gorynych_core::{say, word};
use serde::Serialize;
use serde_json::{Map, Value};

/// What it is about, for whoever has more room than a notice: the companion on the desktop (`companion.rs`).
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Kind {
    /// Somebody wants to do something. `whole` is every letter that stands about it in the chat, and `light` says that a yes may come
    /// from far away (`is_light` in the core).
    Wants {
        tool: String,
        whole: String,
        light: bool,
    },
    /// A question or a plan. It is answered in the chat.
    Asks,
    Ended,
    /// Somebody could not finish.
    Failed,
}

/// Every letter that stands about a question in the chat. The title comes first, unless the rest begins with it, as in `What` of
/// web/src/thread/ask-card.tsx: a tool of a server says only there which one it is.
fn whole(tool: &str, title: &str, detail: &str) -> String {
    let in_one_line = |words: &str| words.trim_end_matches('…').split_whitespace().collect::<Vec<_>>().join(" ");
    let detail = detail.trim();
    match detail {
        "" => title.to_owned(),
        _ if title == tool || in_one_line(detail).starts_with(&in_one_line(title)) => detail.to_owned(),
        _ => format!("{title}\n{detail}"),
    }
}

/// How a plan is called in an event. An old one may be in the other language.
const PLAN: [&str; 2] = ["План", "Plan"];

#[derive(Clone, PartialEq, Debug)]
pub struct News {
    /// Later news of the same name take the place of the earlier.
    pub name: String,
    pub chat: String,
    pub title: String,
    pub who: String,
    pub text: String,
    pub can: Can,
    pub kind: Kind,
    /// It only says more in the place of one that was told already, so nobody has to hear it.
    pub quiet: bool,
    /// What it is heard as, unless the person has switched that off.
    pub sound: Option<Sound>,
}

/// Words about the door and not about a chat (`entrance.rs`) have names that begin like this.
const DOOR: &str = "door:";
/// The VPN is gone, and everybody is held (`cut.rs` in the core).
const NET: &str = "net";

impl News {
    pub fn name_of_the_door(what: &str) -> String {
        format!("{DOOR}{what}")
    }

    pub fn of_the_door(what: &str, title: &str, text: String, sound: Option<Sound>) -> Self {
        Self::of_no_chat(Self::name_of_the_door(what), title, text, sound)
    }

    fn of_no_chat(name: String, title: &str, text: String, sound: Option<Sound>) -> Self {
        Self {
            name,
            chat: String::new(),
            title: title.to_owned(),
            who: String::new(),
            text,
            can: Can::Open,
            kind: Kind::Ended,
            quiet: false,
            sound,
        }
    }

    /// Where a touch on it leads.
    pub fn page(name: &str, chat: &str) -> String {
        match (name, chat) {
            (name, "") if name.starts_with(DOOR) => "/settings/devices".into(),
            (NET, "") => "/settings/bounds#net".into(),
            (_, "") => "/settings/notices".into(),
            (_, chat) => format!("/chat/{chat}"),
        }
    }
}

/// What news are heard as. packaging/sounds/make.ts makes them.
#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Sound {
    /// Somebody waits for the person.
    Asks,
    /// Everybody in a chat has finished.
    Ready,
    /// Something went wrong.
    Wrong,
}

impl Sound {
    pub const ALL: [Self; 3] = [Self::Asks, Self::Ready, Self::Wrong];

    /// Its file, in the bundle of the app and in web/src/news/sounds.
    pub fn file(self) -> &'static str {
        match self {
            Self::Asks => "strum.wav",
            Self::Ready => "bell.wav",
            Self::Wrong => "pot.wav",
        }
    }

    /// Whether the person has not switched it off.
    pub fn is_wanted(self, setting: impl Fn(&str) -> Option<Value>) -> bool {
        let name = match self {
            Self::Asks => "soundAsks",
            Self::Ready => "soundReady",
            Self::Wrong => "soundWrong",
        };
        setting(name) != Some(Value::Bool(false))
    }

    /// Those that the person has switched off.
    fn without(settings: &Map<String, Value>) -> Vec<Self> {
        Self::ALL.into_iter().filter(|sound| !sound.is_wanted(|name| settings.get(name).cloned())).collect()
    }
}

/// After a sound it is quiet for so long, however many agents end. As REST in web/src/news/ring.ts.
const REST: Duration = Duration::from_secs(5);

/// Lets news be heard one at a time. Whoever does not hear one still sees it.
#[derive(Default)]
pub struct Bell {
    last: Option<(Sound, Instant)>,
}

impl Bell {
    /// Only a question breaks the rest, unless another one has just been heard: that somebody waits must not be missed.
    pub fn rings(&mut self, sound: Sound, now: Instant) -> bool {
        let rests = self
            .last
            .is_some_and(|(last, at)| now.duration_since(at) < REST && (sound != Sound::Asks || last == Sound::Asks));
        if !rests {
            self.last = Some((sound, now));
        }
        !rests
    }
}

/// What the person can do without opening the chat.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Can {
    /// Nothing: there is something to read or to choose.
    Open,
    Allow,
    Reply,
}

#[derive(PartialEq, Debug)]
pub enum Word {
    Tell(News),
    /// It is over, or somebody has seen it.
    Take(String),
    /// How many chats have something for the person.
    Count(usize),
    /// Somebody begins to work, so there will be news.
    Begins,
    /// What goes on has changed.
    Now(Now),
}

/// What goes on in all chats together.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Now {
    #[default]
    Quiet,
    /// Somebody works.
    Busy,
    /// Somebody waits for the person, whoever else is at work.
    Needed,
}

/// The setting of the page. Without it everything is told.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
enum Wanted {
    #[default]
    All,
    Asks,
    Nothing,
}

impl Wanted {
    fn of(settings: &Map<String, Value>) -> Self {
        match settings.get("notices").and_then(Value::as_str) {
            Some("asks") => Self::Asks,
            Some("none") => Self::Nothing,
            _ => Self::All,
        }
    }
}

#[derive(Default)]
pub struct Watch {
    chats: HashMap<String, Chat>,
    /// The last words of each chat.
    said: HashMap<String, String>,
    /// Who has ended since the chat was quiet, and what went wrong.
    ended: HashMap<String, Vec<(String, TurnStatus, Option<String>)>>,
    /// Of these the person was told that the work has ended, and not yet what it leaves to them.
    told: HashSet<String>,
    wanted: Wanted,
    /// What the person does not want to hear.
    mute: Vec<Sound>,
    count: usize,
    now: Now,
    /// The VPN has cut the net off by going away, and the person was told.
    without_vpn: bool,
}

fn is_cut_by_vpn(net: &Net) -> bool {
    net.cut.as_ref().is_some_and(|cut| cut.by == By::Vpn)
}

impl Watch {
    pub fn hear(&mut self, push: &Push) -> Vec<Word> {
        let mut words = Vec::new();
        match push {
            Push::Snapshot { state, .. } => {
                self.chats = state.chats.iter().map(|chat| (chat.id.clone(), chat.clone())).collect();
                self.obey(&state.settings);
                self.without_vpn = is_cut_by_vpn(&state.net);
            }
            Push::Net { net } => {
                let was = std::mem::replace(&mut self.without_vpn, is_cut_by_vpn(net));
                match (was, self.without_vpn) {
                    // Whoever has pressed the switch knows of it.
                    (false, true) if self.wanted != Wanted::Nothing => {
                        let text = word!(
                            "Агенты на паузе. Включится, и они продолжат сами",
                            "The agents are paused. When it is on again, they go on by themselves"
                        );
                        let title = word!("VPN отключился", "The VPN went off");
                        let sound = self.heard_as(Sound::Wrong);
                        words.push(Word::Tell(News::of_no_chat(NET.into(), title, text.into(), sound)));
                    }
                    (true, false) => words.push(Word::Take(NET.into())),
                    _ => {}
                }
            }
            Push::Settings { settings, .. } => self.obey(settings),
            Push::Event { event } => self.event(event, &mut words),
            Push::Chat { chat } => {
                if !chat.unread {
                    self.told.remove(&chat.id);
                    words.push(Word::Take(done(&chat.id)));
                }
                self.chats.insert(chat.id.clone(), chat.clone());
                if chat.members.iter().all(is_free) {
                    let ended = self.ended.remove(&chat.id).unwrap_or_default();
                    if let Some(news) = self.finished(chat, &ended) {
                        self.told.insert(chat.id.clone());
                        words.push(Word::Tell(news));
                    } else if let Some(yours) = chat.yours
                        && self.told.remove(&chat.id)
                    {
                        words.push(Word::Tell(self.left_by(chat, yours)));
                    }
                }
            }
            Push::ChatGone { id } => {
                self.told.remove(id);
                self.chats.remove(id);
                words.push(Word::Take(done(id)));
            }
            _ => {}
        }
        let count = self.chats.values().filter(|chat| wants_somebody(chat)).count();
        if count != self.count {
            self.count = count;
            words.push(Word::Count(count));
        }
        let now = self.now_in_all();
        if now != self.now {
            self.now = now;
            words.push(Word::Now(now));
        }
        words
    }

    fn obey(&mut self, settings: &Map<String, Value>) {
        (self.wanted, self.mute) = (Wanted::of(settings), Sound::without(settings));
    }

    fn heard_as(&self, sound: Sound) -> Option<Sound> {
        (!self.mute.contains(&sound)).then_some(sound)
    }

    fn now_in_all(&self) -> Now {
        let open = self.chats.values().filter(|chat| is_open(chat));
        open.flat_map(|chat| &chat.members).fold(Now::Quiet, |now, member| match (now, member.state) {
            (Now::Needed, _) | (_, MemberState::Waiting) => Now::Needed,
            (_, MemberState::Working | MemberState::Starting) => Now::Busy,
            _ => now,
        })
    }

    fn event(&mut self, event: &ChatEvent, words: &mut Vec<Word>) {
        let chat = &event.chat_id;
        match &event.body {
            Body::User { .. } => words.push(Word::Begins),
            Body::Answer { text } => _ = self.said.insert(chat.clone(), text.clone()),
            Body::Turn { status, problem, .. } => {
                let member = event.member_id.clone().unwrap_or_default();
                self.ended.entry(chat.clone()).or_default().push((member, *status, problem.clone()));
            }
            Body::AskDone { id, .. } => words.push(Word::Take(asked(id))),
            Body::Ask { id, title, detail, questions, tool, light, .. } if self.wanted != Wanted::Nothing => {
                let Some(chat) = self.chats.get(chat) else { return };
                let member = chat.members.iter().find(|member| Some(&member.id) == event.member_id.as_ref());
                // Whoever does not wait has been given the answer by the mode already.
                let Some(member) = member.filter(|member| member.state == MemberState::Waiting) else { return };
                let who = name_of(member, chat);
                let question = questions.iter().flatten().next();
                let mut kind = Kind::Asks;
                let (who, text, can) = match question {
                    Some(question) => {
                        (say!("{who} спрашивает", "{who} has a question"), question.question.clone(), Can::Open)
                    }
                    None if PLAN.contains(&tool.as_str()) => {
                        (say!("{who}: план готов", "{who}: the plan is ready"), short(detail), Can::Open)
                    }
                    None => {
                        // A yes only where all of it is seen: not to a change that has to be opened, nor to a command
                        // that goes on in the next line.
                        let can = if detail.trim() == title { Can::Allow } else { Can::Open };
                        kind = Kind::Wants { tool: tool.clone(), whole: whole(tool, title, detail), light: *light };
                        (say!("{who} просит разрешения", "{who} asks for permission"), title.clone(), can)
                    }
                };
                words.push(Word::Tell(News {
                    name: asked(id),
                    chat: chat.id.clone(),
                    title: chat.title.clone(),
                    who,
                    text,
                    can,
                    kind,
                    quiet: false,
                    sound: self.heard_as(Sound::Asks),
                }));
            }
            _ => {}
        }
    }

    fn finished(&self, chat: &Chat, ended: &[(String, TurnStatus, Option<String>)]) -> Option<News> {
        // What the person has stopped is no news.
        let ended: Vec<_> = ended.iter().filter(|(_, status, _)| *status != TurnStatus::Stopped).collect();
        if self.wanted != Wanted::All || ended.is_empty() || !chat.unread || chat.deleted_at.is_some() {
            return None;
        }
        let mut names: Vec<String> = Vec::new();
        for (id, ..) in &ended {
            let name = chat.members.iter().find(|member| member.id == *id).map(|member| name_of(member, chat));
            names.extend(name.filter(|name| !names.contains(name)));
        }
        let failed = ended.iter().find(|(_, status, _)| *status == TurnStatus::Failed);
        let (who, text) = match (failed, names.as_slice()) {
            (Some((id, _, problem)), _) => {
                let who = chat.members.iter().find(|member| member.id == *id).map(|member| name_of(member, chat));
                // Whoever has left messages there thinks that they go on by themselves.
                let waits = chat.line.len();
                let line = say!("В очереди ждёт: {waits}", "Waiting in the queue: {waits}");
                let line = (waits > 0 && chat.held.is_some()).then_some(line);
                let words = [problem.clone().map(|problem| problem.trim_end_matches('.').to_owned()), line];
                (
                    say!("{}: не получилось", "{} did not finish", who.unwrap_or_default()),
                    words.into_iter().flatten().filter(|words| !words.is_empty()).collect::<Vec<_>>().join(". "),
                )
            }
            (None, [one]) => (
                say!("{one} закончил", "{one} has finished"),
                short(self.said.get(&chat.id).map_or("", String::as_str)),
            ),
            (None, _) => (word!("Все закончили", "Everybody has finished").into(), names.join(", ")),
        };
        let (name, title) = (done(&chat.id), chat.title.clone());
        let (kind, sound) = if failed.is_some() { (Kind::Failed, Sound::Wrong) } else { (Kind::Ended, Sound::Ready) };
        let sound = self.heard_as(sound);
        Some(News { name, chat: chat.id.clone(), title, who, text, can: Can::Reply, kind, quiet: false, sound })
    }

    /// The overview of the finished work is there. The same notice says now what it leaves to the person.
    fn left_by(&self, chat: &Chat, yours: Yours) -> News {
        let who = match yours {
            Yours { check: 0, decide } => say!("Решить {decide}", "{decide} to decide"),
            Yours { check, decide: 0 } => say!("Проверить {check}", "{check} to check"),
            Yours { check, decide } => {
                say!("Проверить {check}, решить {decide}", "{check} to check, {decide} to decide")
            }
        };
        let (name, title) = (done(&chat.id), chat.title.clone());
        let text = short(chat.stands.as_deref().unwrap_or_default());
        let sound = self.heard_as(Sound::Ready);
        News { name, chat: chat.id.clone(), title, who, text, can: Can::Reply, kind: Kind::Ended, quiet: true, sound }
    }
}

fn done(chat: &str) -> String {
    format!("done:{chat}")
}

pub const ASK: &str = "ask:";

fn asked(ask: &str) -> String {
    format!("{ASK}{ask}")
}

fn is_free(member: &Member) -> bool {
    member.state == MemberState::Idle && member.queued == 0
}

fn is_open(chat: &Chat) -> bool {
    !chat.archived && chat.deleted_at.is_none()
}

fn wants_somebody(chat: &Chat) -> bool {
    let is_waiting = chat.members.iter().any(|member| member.state == MemberState::Waiting);
    is_open(chat) && (chat.unread || is_waiting)
}

/// The name of the account only where it tells two of a kind apart.
fn name_of(member: &Member, chat: &Chat) -> String {
    let title = member.provider.title();
    let is_alone = chat.members.iter().filter(|other| other.provider == member.provider).count() < 2;
    if is_alone { title.to_owned() } else { format!("{title} ({})", member.account_name) }
}

/// The beginning of a text, without its marks.
fn short(text: &str) -> String {
    const LONGEST: usize = 180;
    let lines = text.lines().map(|line| line.trim_start_matches(['#', '>', ' ', '-', '*']).trim());
    let plain: String = lines.filter(|line| !line.is_empty() && !line.starts_with("```")).collect::<Vec<_>>().join(" ");
    let plain = plain.replace("**", "").replace('`', "");
    if plain.chars().count() <= LONGEST {
        return plain;
    }
    let cut: String = plain.chars().take(LONGEST).collect();
    let whole = cut.rsplit_once(' ').map_or(cut.as_str(), |(whole, _)| whole);
    format!("{}…", whole.trim_end_matches([',', '.', ':', ';']))
}

#[cfg(test)]
mod tests {
    use gorynych_core::model::{Held, HeldBy, Mode, Question, Waiting as Waits};
    use gorynych_core::provider::Provider;

    use super::*;

    const DONE: TurnStatus = TurnStatus::Done;

    fn chat(states: &[MemberState], unread: bool) -> Chat {
        let member = |(place, state): (usize, &MemberState)| Member {
            id: format!("m{place}"),
            chat_id: "c".into(),
            account_id: "claude/own".into(),
            provider: Provider::Claude,
            account_name: ["личный", "рабочий"][place].into(),
            model: None,
            effort: None,
            works: None,
            keeps: None,
            mode: Mode::Program,
            state: *state,
            queued: 0,
            later: false,
            role: None,
            suggestion: None,
        };
        Chat {
            id: "c".into(),
            project_id: "p".into(),
            title: "Сайт".into(),
            created_at: String::new(),
            updated_at: String::new(),
            archived: false,
            deleted_at: None,
            members: states.iter().enumerate().map(member).collect(),
            former: Vec::new(),
            unread,
            outcome: None,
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

    fn now(states: &[MemberState], unread: bool) -> Push {
        Push::Chat { chat: chat(states, unread) }
    }

    fn event(member: &str, body: Body) -> Push {
        let member_id = Some(member.to_owned());
        Push::Event { event: ChatEvent { seq: 1, chat_id: "c".into(), member_id, at: String::new(), body } }
    }

    fn ask(member: &str, questions: Option<Vec<Question>>) -> Push {
        let (id, tool) = (format!("{member}:1"), "Команда".into());
        event(
            member,
            Body::Ask {
                id,
                tool,
                title: "git push".into(),
                detail: "git push".into(),
                questions,
                always: None,
                beyond: Vec::new(),
                light: false,
            },
        )
    }

    fn turn(member: &str, status: TurnStatus, problem: Option<&str>) -> Push {
        event(member, Body::Turn { status, problem: problem.map(str::to_owned), works: None })
    }

    /// Everything that is told while these come in.
    fn told(watch: &mut Watch, pushes: &[Push]) -> Vec<News> {
        let words = pushes.iter().flat_map(|push| watch.hear(push));
        words.filter_map(|word| if let Word::Tell(news) = word { Some(news) } else { None }).collect()
    }

    use MemberState::{Idle, Waiting, Working};

    #[test]
    fn the_same_notice_says_without_a_sound_what_finished_work_leaves_to_the_person() {
        let mut watch = Watch::default();
        let left = |check, decide, unread| {
            let stands = Some("Вход готов".to_owned());
            Push::Chat { chat: Chat { yours: Some(Yours { check, decide }), stands, ..chat(&[Idle], unread) } }
        };
        assert_eq!(told(&mut watch, &[left(3, 2, true)]), [], "nothing was told that it could say more about");
        let ended = told(&mut watch, &[turn("m0", DONE, None), now(&[Idle], true)]);
        let more = told(&mut watch, &[left(3, 2, true)]);
        let ([before], [after]) = (&ended[..], &more[..]) else { panic!("{ended:?} {more:?}") };
        assert_eq!((&before.name, before.quiet), (&after.name, false));
        assert_eq!(
            (after.who.as_str(), after.text.as_str(), after.quiet),
            ("Проверить 3, решить 2", "Вход готов", true)
        );
        assert_eq!(told(&mut watch, &[left(2, 2, true)]), [], "a tick of the person is no news");
        // Somebody has seen the chat before it was known.
        told(&mut watch, &[turn("m0", DONE, None), now(&[Idle], true), now(&[Idle], false)]);
        assert_eq!(told(&mut watch, &[left(1, 0, true)]), []);
    }

    #[test]
    fn a_vpn_that_has_gone_is_told_once_and_taken_back_when_it_is_there_again() {
        let mut watch = Watch::default();
        let net = |by: Option<By>| {
            let cut = by.map(|by| gorynych_core::model::Cut { since: String::new(), by });
            Push::Net { net: Net { cut, vpn: None, lock: None } }
        };
        assert_eq!(told(&mut watch, &[net(Some(By::Person)), net(None)]), [], "whoever presses the switch knows of it");
        let news = told(&mut watch, &[net(Some(By::Vpn)), net(Some(By::Vpn))]);
        let [gone] = &news[..] else { panic!("{news:?}") };
        assert_eq!((gone.title.as_str(), gone.sound), ("VPN отключился", Some(Sound::Wrong)));
        assert_eq!(News::page(&gone.name, &gone.chat), "/settings/bounds#net");
        // Back within a moment, nobody's phone has rung.
        assert_eq!(watch.hear(&net(None)), [Word::Take(gone.name.clone())]);
        watch.wanted = Wanted::Nothing;
        assert_eq!(told(&mut watch, &[net(Some(By::Vpn))]), []);
    }

    #[test]
    fn an_answer_is_told_when_the_whole_chat_is_quiet() {
        let mut watch = Watch::default();
        let said = event(
            "m0",
            Body::Answer {
                text: "## Готово\n\nПочинил `вход`, **тесты** зелёные.".into()
            },
        );
        let one = [now(&[Working], false), said, turn("m0", DONE, None), now(&[Idle], true)];
        let news = told(&mut watch, &one).remove(0);
        assert_eq!((news.title.as_str(), news.who.as_str()), ("Сайт", "Claude закончил"));
        assert_eq!((news.text.as_str(), news.can), ("Готово Починил вход, тесты зелёные.", Can::Reply));
        let first = [turn("m0", DONE, None), now(&[Idle, Working], true)];
        assert_eq!(told(&mut watch, &first), [], "the other one still works");
        let news = told(&mut watch, &[turn("m1", DONE, None), now(&[Idle, Idle], true)]).remove(0);
        assert_eq!((news.who.as_str(), news.text.as_str()), ("Все закончили", "Claude (личный), Claude (рабочий)"));
        assert_eq!(told(&mut watch, &[now(&[Idle, Idle], true)]), [], "once");
    }

    #[test]
    fn a_failure_is_told_and_what_the_person_has_stopped_or_seen_is_not() {
        let mut watch = Watch::default();
        let failed = [turn("m0", TurnStatus::Failed, Some("Лимит исчерпан")), now(&[Idle], true)];
        let news = told(&mut watch, &failed).remove(0);
        assert_eq!((news.who.as_str(), news.text.as_str()), ("Claude: не получилось", "Лимит исчерпан"));
        assert_eq!(news.kind, Kind::Failed);
        assert_eq!(told(&mut watch, &[turn("m0", TurnStatus::Stopped, None), now(&[Idle], true)]), []);
        assert_eq!(told(&mut watch, &[turn("m0", DONE, None), now(&[Idle], false)]), [], "it was read at once");
    }

    #[test]
    fn whoever_has_left_messages_in_the_line_hears_that_they_wait() {
        let waits = Waits {
            id: "w".into(),
            text: "дальше".into(),
            to: vec!["m0".into()],
            files: Vec::new(),
            repeated: false,
            at: String::new(),
            editing: false,
            first: false,
            now: None,
        };
        let held = Held { by: HeldBy::Failed, members: vec!["m0".into()], until: None, goes_on: false };
        let stuck = Chat { line: vec![waits.clone(), waits], held: Some(held), ..chat(&[Idle], true) };
        let failed = [turn("m0", TurnStatus::Failed, Some("Лимит исчерпан.")), Push::Chat { chat: stuck }];
        assert_eq!(told(&mut Watch::default(), &failed).remove(0).text, "Лимит исчерпан. В очереди ждёт: 2");
    }

    #[test]
    fn who_waits_for_the_person_says_so_and_who_was_answered_by_the_mode_does_not() {
        let mut watch = Watch::default();
        assert_eq!(told(&mut watch, &[now(&[Working], false), ask("m0", None)]), []);
        let news = told(&mut watch, &[now(&[Waiting], false), ask("m0", None)]).remove(0);
        assert_eq!((news.name.as_str(), news.can), ("ask:m0:1", Can::Allow));
        assert_eq!((news.who.as_str(), news.text.as_str()), ("Claude просит разрешения", "git push"));
        let question =
            Question {
                id: "q".into(), question: "Какой цвет?".into(), header: None, many: false, options: Vec::new()
            };
        let news = told(&mut watch, &[ask("m0", Some(vec![question]))]).remove(0);
        assert_eq!((news.text.as_str(), news.can), ("Какой цвет?", Can::Open));
        let done = Body::AskDone { id: "m0:1".into(), allowed: true, answers: None, withdrawn: false, auto: false };
        assert_eq!(watch.hear(&event("m0", done)), [Word::Take("ask:m0:1".into())]);
    }

    #[test]
    fn whoever_has_more_room_than_a_notice_gets_all_of_the_question_and_what_the_core_says_about_it() {
        let wish = |tool: &str, title: &str, detail: &str, light| Body::Ask {
            id: "m0:1".into(),
            tool: tool.into(),
            title: title.into(),
            detail: detail.into(),
            questions: None,
            always: None,
            beyond: Vec::new(),
            light,
        };
        let wants = |tool: &str, whole: &str, light| Kind::Wants { tool: tool.into(), whole: whole.into(), light };
        let script = "cd web\npnpm test  # все";
        for (body, kind) in [
            (wish("Команда", "cd web pnpm test # все", script, true), wants("Команда", script, true)),
            (wish("Команда", "git push", "git push\n", false), wants("Команда", "git push", false)),
            (wish("Чтение", "/Users/me/notes.md", "", true), wants("Чтение", "/Users/me/notes.md", true)),
            // The title was cut, and all of it stands below.
            (
                wish("Команда", "pnpm test limits…", "pnpm  test limits order", true),
                wants("Команда", "pnpm  test limits order", true),
            ),
            // Without the title nobody would know what these words are for.
            (
                wish("Инструмент", "notion: create", "{ page: 1 }", false),
                wants("Инструмент", "notion: create\n{ page: 1 }", false),
            ),
            (
                wish("Правка", "a.ts", "a.ts\n\n- let a;\n+ let b;", true),
                wants("Правка", "a.ts\n\n- let a;\n+ let b;", true),
            ),
            (wish("План", "План", "Сначала тест", false), Kind::Asks),
        ] {
            let news = told(&mut Watch::default(), &[now(&[Waiting], false), event("m0", body)]).remove(0);
            assert_eq!(news.kind, kind);
        }
        let question = vec![Question {
            id: "q".into(),
            question: "Какой цвет?".into(),
            header: None,
            many: false,
            options: Vec::new(),
        }];
        let news = told(&mut Watch::default(), &[now(&[Waiting], false), ask("m0", Some(question))]).remove(0);
        assert_eq!(news.kind, Kind::Asks);
    }

    #[test]
    fn a_yes_is_offered_only_where_all_of_it_is_seen() {
        let long = format!("cd web && {}rm -rf ~/Documents", "pnpm build && ".repeat(25));
        let shown: String = long.chars().take(300).chain(['…']).collect();
        for (tool, title, detail, can) in [
            ("Команда", "git push", "git push", Can::Allow),
            ("Команда", "echo a rm -rf ~", "echo a\nrm -rf ~", Can::Open),
            ("Команда", shown.as_str(), long.as_str(), Can::Open),
            ("Правка", "Изменить файлы", "/Users/me/.zshrc\n\n+export PATH=", Can::Open),
            ("Доступ", "Дать больше прав до конца ответа", "{\"fileSystem\":{}}", Can::Open),
        ] {
            let mut watch = Watch::default();
            let (tool, title, detail) = (tool.to_owned(), title.to_owned(), detail.to_owned());
            let ask = Body::Ask {
                id: "m0:1".into(),
                tool,
                title: title.clone(),
                detail,
                questions: None,
                always: None,
                beyond: Vec::new(),
                light: false,
            };
            let news = told(&mut watch, &[now(&[Waiting], false), event("m0", ask)]).remove(0);
            assert_eq!(news.can, can, "{title}");
        }
    }

    #[test]
    fn the_number_is_of_chats_that_want_somebody() {
        let mut watch = Watch::default();
        let mut count = |chat: Chat| {
            let words = watch.hear(&Push::Chat { chat });
            words.into_iter().find_map(|word| if let Word::Count(count) = word { Some(count) } else { None })
        };
        assert_eq!(count(chat(&[Waiting], false)), Some(1));
        assert_eq!(count(chat(&[Idle], true)), None, "it is still one");
        assert_eq!(count(Chat { id: "other".into(), ..chat(&[Idle], true) }), Some(2));
        assert_eq!(count(Chat { archived: true, ..chat(&[Idle], true) }), Some(1));
        assert_eq!(count(Chat { id: "other".into(), ..chat(&[Idle], false) }), Some(0));
    }

    #[test]
    fn the_icon_hears_whether_somebody_works_or_waits_for_the_person() {
        let mut watch = Watch::default();
        let mut now = |chat: Chat| {
            let words = watch.hear(&Push::Chat { chat });
            words.into_iter().find_map(|word| if let Word::Now(now) = word { Some(now) } else { None })
        };
        let other = |states: &[MemberState]| Chat { id: "other".into(), ..chat(states, false) };
        assert_eq!(now(chat(&[Idle], true)), None, "what is unread is for the number, not for the icon");
        assert_eq!(now(chat(&[MemberState::Starting], false)), Some(Now::Busy));
        assert_eq!(now(chat(&[Working, Working], false)), None, "it is busy already");
        assert_eq!(now(other(&[Waiting, Working])), Some(Now::Needed));
        assert_eq!(now(chat(&[Working, Idle], false)), None, "whoever waits goes before whoever works");
        assert_eq!(now(Chat { archived: true, ..other(&[Waiting]) }), Some(Now::Busy));
        assert_eq!(now(chat(&[Idle, Idle], true)), Some(Now::Quiet));
    }

    #[test]
    fn the_person_can_have_less_of_it() {
        let quiet = |value: &str| {
            let settings = serde_json::json!({ "notices": value }).as_object().unwrap().clone();
            let mut watch = Watch::default();
            watch.hear(&Push::Settings { settings, language: gorynych_core::language::Language::Ru });
            let asks = told(&mut watch, &[now(&[Waiting], false), ask("m0", None)]).len();
            let ends = told(&mut watch, &[turn("m0", DONE, None), now(&[Idle], true)]).len();
            (asks, ends)
        };
        assert_eq!([quiet("all"), quiet("asks"), quiet("none")], [(1, 1), (1, 0), (0, 0)]);
    }

    #[test]
    fn a_question_the_end_and_a_failure_sound_different_and_each_of_them_can_be_switched_off() {
        let heard = |settings: Value| {
            let (settings, language) = (settings.as_object().unwrap().clone(), gorynych_core::language::Language::Ru);
            let mut watch = Watch::default();
            watch.hear(&Push::Settings { settings, language });
            let asks = told(&mut watch, &[now(&[Waiting], false), ask("m0", None)]);
            let ready = told(&mut watch, &[turn("m0", DONE, None), now(&[Idle], true)]);
            let wrong = told(&mut watch, &[turn("m0", TurnStatus::Failed, None), now(&[Idle], true)]);
            [asks, ready, wrong].map(|news| news[0].sound)
        };
        let [asks, ready, wrong] = Sound::ALL.map(Some);
        assert_eq!(heard(serde_json::json!({})), [asks, ready, wrong]);
        assert_eq!(heard(serde_json::json!({ "soundAsks": false })), [None, ready, wrong]);
        assert_eq!(heard(serde_json::json!({ "soundReady": false })), [asks, None, wrong]);
        assert_eq!(heard(serde_json::json!({ "soundWrong": false })), [asks, ready, None]);
        assert_eq!(heard(serde_json::json!({ "soundAsks": null, "soundReady": "no" })), [asks, ready, wrong]);
    }

    #[test]
    fn however_many_end_at_once_they_are_heard_once_and_a_question_is_heard_all_the_same() {
        use Sound::{Asks, Ready, Wrong};
        let (begin, mut bell) = (Instant::now(), Bell::default());
        let mut heard = |sound, tenths: u64| bell.rings(sound, begin + Duration::from_millis(100 * tenths));
        assert_eq!([heard(Ready, 0), heard(Ready, 1), heard(Wrong, 49)], [true, false, false]);
        assert_eq!([heard(Asks, 49), heard(Asks, 50), heard(Ready, 98)], [true, false, false]);
        assert_eq!([heard(Wrong, 99), heard(Asks, 100)], [true, true]);
    }

    #[test]
    fn every_sound_is_short_ends_in_silence_and_is_of_a_kind_that_macos_plays() {
        for sound in Sound::ALL {
            let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../web/src/news/sounds/");
            let file = std::fs::read(format!("{path}{}", sound.file())).unwrap();
            let number = |at: usize| u32::from_le_bytes(file[at..at + 4].try_into().unwrap());
            assert_eq!((&file[..4], &file[8..16], &file[36..40]), (&b"RIFF"[..], &b"WAVEfmt "[..], &b"data"[..]));
            // Plain numbers of 16 bits, one channel.
            assert_eq!((&file[20..24], number(32)), (&[1, 0, 1, 0][..], 0x0010_0002), "{sound:?}");
            let milliseconds = number(40) * 10 / (number(28) / 100);
            assert!((300..=900).contains(&milliseconds), "{sound:?}: {milliseconds} ms");
            assert_eq!(file[file.len() - 20..], [0; 20], "{sound:?}");
        }
    }

    #[test]
    fn a_long_text_ends_at_a_word() {
        let text = short(&"слово ".repeat(60));
        assert!(text.ends_with("слово…") && text.chars().count() < 185, "{text}");
    }
}
