//! What the person says again and again. It is found by counting, on this Mac alone: short messages that mean the same
//! belong together, however they were typed or dictated, and each has its moment. `replies.rs` offers what is found here.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};

use crate::model::{Body, TurnStatus};
use crate::risk;

/// What had happened in a chat before something was said.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sign {
    /// Nothing yet: it is the first message.
    Start,
    Plan,
    Push,
    Commit,
    Error,
    /// The answer ends with one.
    Question,
    Tests,
    Changes,
}

/// The rarer it is, the more it says about what comes next.
const SIGNS: [(Sign, f64); 8] = [
    (Sign::Start, 6.0),
    (Sign::Plan, 3.0),
    (Sign::Push, 3.0),
    (Sign::Commit, 3.0),
    (Sign::Error, 2.5),
    (Sign::Question, 2.5),
    (Sign::Tests, 1.5),
    (Sign::Changes, 1.0),
];

/// Several at once are usual: files were changed, the tests ran, and there is a question.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Moment(u8);

impl Moment {
    pub fn of(signs: &[Sign]) -> Self {
        let mut moment = Self::default();
        signs.iter().for_each(|sign| moment.set(*sign, true));
        moment
    }

    pub fn has(self, sign: Sign) -> bool {
        self.0 & (1 << sign as u8) != 0
    }

    fn set(&mut self, sign: Sign, yes: bool) {
        let bit = 1 << sign as u8;
        self.0 = if yes { self.0 | bit } else { self.0 & !bit };
    }

    /// For a model: "commit, changes", and "answer" when there is nothing to say about it.
    pub fn name(self) -> String {
        let signs =
            SIGNS.iter().filter(|(sign, _)| self.has(*sign)).map(|(sign, _)| format!("{sign:?}").to_lowercase());
        let signs = signs.collect::<Vec<_>>().join(", ");
        if signs.is_empty() { "answer".into() } else { signs }
    }

    /// How much one moment is like another, from 0 to 1. Two in which nothing particular has happened are the same.
    fn likeness(self, other: Self) -> f64 {
        // A first message has nothing to do with any other.
        if self.has(Sign::Start) != other.has(Sign::Start) {
            return 0.0;
        }
        const PLAIN: f64 = 0.15;
        let sum =
            |bits: u8| SIGNS.iter().filter(|(sign, _)| Self(bits).has(*sign)).map(|(_, weight)| weight).sum::<f64>();
        (PLAIN + sum(self.0 & other.0)) / (PLAIN + sum(self.0 | other.0))
    }
}

/// Follows a chat from one message of the person to the next.
#[derive(Clone, Debug)]
pub struct Follow {
    moment: Moment,
}

impl Default for Follow {
    fn default() -> Self {
        Self { moment: Moment::of(&[Sign::Start]) }
    }
}

/// As `tools.rs` calls them. What was done before the language was changed keeps its name.
const WRITES: &[&str] = &["Правка", "Новый файл", "Edit", "New file"];
const COMMANDS: &[&str] = &["Команда", "Command"];
const PLANS: &[&str] = &["План", "Plan"];

impl Follow {
    /// Of a chat whose beginning is not read.
    pub fn in_the_middle() -> Self {
        Self { moment: Moment::default() }
    }

    pub fn moment(&self) -> Moment {
        self.moment
    }

    pub fn hear(&mut self, body: &Body) {
        let moment = &mut self.moment;
        match body {
            Body::User { .. } => *moment = Moment::default(),
            Body::Answer { text } => moment.set(Sign::Question, is_question(text)),
            Body::Tool { name, title, failed, .. } => {
                moment.set(Sign::Error, *failed);
                if *failed {
                    return;
                }
                if WRITES.contains(&name.as_str()) {
                    moment.set(Sign::Changes, true);
                }
                if COMMANDS.contains(&name.as_str()) {
                    let does = |what: &[&str]| what.iter().any(|one| title.contains(one));
                    if does(&["git commit"]) {
                        moment.set(Sign::Commit, true);
                    }
                    if does(&["git push", "gh pr create"]) {
                        moment.set(Sign::Push, true);
                    }
                    if does(&["test", "jest", "playwright", "rspec"]) {
                        moment.set(Sign::Tests, true);
                    }
                }
            }
            Body::Ask { tool, .. } if PLANS.contains(&tool.as_str()) => moment.set(Sign::Plan, true),
            Body::Turn { status: TurnStatus::Failed, .. } => moment.set(Sign::Error, true),
            _ => {}
        }
    }
}

fn is_question(answer: &str) -> bool {
    let last = answer.lines().rev().map(str::trim).find(|line| !line.is_empty()).unwrap_or_default();
    last.trim_end_matches(['*', '_', '"', '»', '”', ')', ' ']).ends_with('?')
}

/// Something that the person has said, with everything that counts here.
#[derive(Clone, PartialEq, Debug)]
pub struct Said {
    pub chat: String,
    pub seq: i64,
    pub project: String,
    /// In seconds.
    pub at: i64,
    pub moment: Moment,
    /// Missing for what could not be said again.
    pub short: Option<Short>,
    /// A press on something offered has sent it.
    pub offered: bool,
}

impl Said {
    pub fn meaning(&self) -> Option<&Meaning> {
        self.short.as_ref()?.meaning.as_ref()
    }
}

/// What could be said again as it is, and what it means. It is worked out once, because everything is counted again with
/// every new message.
#[derive(Clone, PartialEq, Debug)]
pub struct Short {
    pub words: String,
    meaning: Option<Meaning>,
}

impl Short {
    /// Nothing for a task, and for something with a name or an address in it.
    pub fn of(text: &str) -> Option<Self> {
        is_reply(text).then(|| Self { words: text.trim().to_owned(), meaning: Meaning::of(text) })
    }
}

/// Something that is said again and again.
#[derive(Clone, PartialEq, Debug)]
pub struct Habit {
    /// The way it is written most often, without what one says in passing.
    pub words: String,
    pub meaning: Meaning,
    /// Typed or pressed.
    pub times: usize,
    /// When it is said more often than not.
    pub sign: Option<Sign>,
    uses: Vec<Use>,
}

#[derive(Clone, PartialEq, Debug)]
struct Use {
    at: i64,
    moment: Moment,
    project: String,
    /// Sent by a press.
    offered: bool,
}

const DAY: i64 = 24 * 60 * 60;
/// After so many days a message counts half as much.
const HALF: f64 = 21.0;
/// Nothing is older than that.
pub const LONGEST_AGO: i64 = 120 * DAY;
const OFTEN: usize = 3;
const ON_DAYS: usize = 2;
/// Two messages that mean the same share at least this much.
const SAME: f64 = 0.75;
/// And this much when one can be said for the other: "прогони тесты ещё раз" for "прогони тесты", but not "прогони тесты на
/// телефоне".
const EVEN: f64 = 0.9;
/// What is offered at the same time has to be further apart than that.
const ALIKE: f64 = 0.5;
/// A smaller part of what is said in such a moment is no habit of this moment.
const SHARE: f64 = 0.07;

fn weight(at: i64, now: i64) -> f64 {
    0.5_f64.powf((now - at).max(0) as f64 / DAY as f64 / HALF)
}

/// Everything that is said again and again, the most frequent first. `pressed`: what stands ready for the person, so that it
/// is pressed and no longer typed. `now` in seconds.
pub fn find(said: &[Said], pressed: &[Meaning], now: i64) -> Vec<Habit> {
    // What was written with the same words, but for the small ones, is counted together before anything is compared.
    let mut heaps: HashMap<&Meaning, Vec<(&Said, &str)>> = HashMap::new();
    for one in said.iter().filter(|one| now - one.at < LONGEST_AGO) {
        if let Some(Short { words, meaning: Some(meaning) }) = &one.short {
            heaps.entry(meaning).or_default().push((one, words));
        }
    }
    let mut heaps: Vec<_> = heaps.into_iter().collect();
    heaps.sort_by(|(a, one), (b, other)| other.len().cmp(&one.len()).then_with(|| a.cmp(b)));
    let mut groups: Vec<(&Meaning, Vec<(&Said, &str)>)> = Vec::new();
    // Which groups have a word that begins like this. Nothing else has to be compared.
    let mut index: HashMap<String, Vec<usize>> = HashMap::new();
    for (meaning, heap) in heaps {
        let near: HashSet<usize> =
            meaning.beginnings().filter_map(|begin| index.get(&begin)).flatten().copied().collect();
        let best = near
            .into_iter()
            .map(|place| (groups[place].0.likeness(meaning), std::cmp::Reverse(place)))
            .filter(|(likeness, _)| *likeness >= SAME)
            .max_by(|one, other| one.0.total_cmp(&other.0).then_with(|| one.1.cmp(&other.1)));
        if let Some((_, std::cmp::Reverse(place))) = best {
            groups[place].1.extend(heap);
        } else {
            meaning.beginnings().for_each(|begin| index.entry(begin).or_default().push(groups.len()));
            groups.push((meaning, heap));
        }
    }
    let mut habits: Vec<(f64, Habit)> =
        groups.into_iter().filter_map(|(meaning, all)| habit(meaning, &all, pressed, now)).collect();
    habits.sort_by(|(one, a), (other, b)| other.total_cmp(one).then_with(|| a.words.cmp(&b.words)));
    habits.into_iter().map(|(_, habit)| habit).collect()
}

fn habit(meaning: &Meaning, all: &[(&Said, &str)], pressed: &[Meaning], now: i64) -> Option<(f64, Habit)> {
    // A press says that an offer was a good one, and nothing about how the person talks. But whoever has such a reply stops
    // typing it, and it must not go for that.
    let is_ready = pressed.iter().any(|one| one.is_like(meaning));
    let own: Vec<_> = all.iter().filter(|(one, _)| is_ready || !one.offered).collect();
    let days: HashSet<i64> = own.iter().map(|(one, _)| one.at / DAY).collect();
    let heavy: f64 = all.iter().map(|(one, _)| weight(one.at, now)).sum();
    if own.len() < OFTEN || days.len() < ON_DAYS || heavy < 1.0 {
        return None;
    }
    let uses: Vec<Use> = all
        .iter()
        .map(|(one, _)| Use { at: one.at, moment: one.moment, project: one.project.clone(), offered: one.offered })
        .collect();
    let most = |sign: Sign| uses.iter().filter(|one| one.moment.has(sign)).count() * 100 >= uses.len() * 55;
    let sign = SIGNS.iter().map(|(sign, _)| *sign).find(|sign| most(*sign));
    let words = usual_words(own.iter().map(|(one, words)| (one.at, *words)));
    Some((heavy, Habit { words, meaning: meaning.clone(), times: all.len(), sign, uses }))
}

#[derive(Default)]
struct Way {
    times: usize,
    at: i64,
    words: String,
    is_question: bool,
}

/// The way it is written most often. Of two the one in one language, then the shorter and then the later one.
fn usual_words<'a>(all: impl Iterator<Item = (i64, &'a str)>) -> String {
    let mut ways: HashMap<String, Way> = HashMap::new();
    for (at, words) in all {
        let clean = without_passing(words);
        let bare = clean.trim_end_matches('?').to_owned();
        let way = ways.entry(fold(&bare)).or_default();
        way.times += 1;
        way.is_question |= bare.len() < clean.len();
        if at >= way.at {
            (way.at, way.words) = (at, bare);
        }
    }
    let is_mixed = |words: &str| {
        let letters = || words.chars().filter(|letter| letter.is_alphabetic());
        letters().any(|letter| letter.is_ascii()) && letters().any(|letter| !letter.is_ascii())
    };
    let rank = |way: &Way| (way.times, !is_mixed(&way.words), std::cmp::Reverse(way.words.chars().count()), way.at);
    let best = ways.into_values().max_by_key(rank).unwrap_or_default();
    if best.is_question { format!("{}?", best.words) } else { best.words }
}

/// "Ну давай запушь, пожалуйста." becomes "Запушь".
fn without_passing(text: &str) -> String {
    let text = text.trim();
    let is_part = |letter: char| letter.is_alphanumeric() || matches!(letter, '\'' | '’' | '-');
    // Where every word begins and ends.
    let mut words: Vec<(usize, usize)> = Vec::new();
    for (at, letter) in text.char_indices().filter(|(_, letter)| is_part(*letter)) {
        match words.last_mut() {
            Some((_, end)) if *end == at => *end = at + letter.len_utf8(),
            _ => words.push((at, at + letter.len_utf8())),
        }
    }
    let word = |(from, to): (usize, usize)| fold(&text[from..to]);
    // "Давай" may be all that is said.
    let first = words.iter().position(|one| !PASSING.has(&word(*one))).unwrap_or(0);
    let last = words.iter().rposition(|one| !POLITE.has(&word(*one)) && !AT_THE_END.has(&word(*one)));
    let mut clean = String::new();
    let mut end = 0;
    let mut is_cut = false;
    for one in words.get(first..=last.unwrap_or(0).max(first)).unwrap_or_default() {
        if POLITE.has(&word(*one)) && !clean.is_empty() {
            is_cut = true;
            continue;
        }
        let between = if is_cut && !JOINS.has(&word(*one)) { " " } else { &text[end..one.0] };
        if !clean.is_empty() {
            clean.push_str(if is_cut && between != " " { ", " } else { between });
        }
        clean.push_str(&text[one.0..one.1]);
        (end, is_cut) = (one.1, false);
    }
    if text.ends_with('?') {
        clean.push('?');
    }
    let mut letters = clean.chars();
    letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

fn fold(word: &str) -> String {
    word.to_lowercase().replace('ё', "е")
}

/// What fits this moment, the best first, with how well it fits.
pub fn fitting<'a>(habits: &'a [Habit], said: &[Said], now: Moment, project: &str, at: i64) -> Vec<(&'a Habit, f64)> {
    let here = |other: &str| if other == project { 1.0 } else { 0.6 };
    let part = |moment: Moment, project: &str, when: i64| moment.likeness(now) * here(project) * weight(when, at);
    let all: f64 =
        said.iter().filter(|one| at - one.at < LONGEST_AGO).map(|one| part(one.moment, &one.project, one.at)).sum();
    let mut found: Vec<(&Habit, f64)> = habits
        .iter()
        .filter(|habit| !habit.meaning.is_done(now))
        .filter_map(|habit| {
            let own: f64 = habit.uses.iter().map(|one| part(one.moment, &one.project, one.at)).sum();
            let evidence: f64 = habit.uses.iter().map(|one| one.moment.likeness(now)).sum();
            let presses = habit.uses.iter().filter(|one| one.offered && at - one.at < 14 * DAY).count();
            let share = own / all.max(f64::MIN_POSITIVE);
            (share >= SHARE && evidence >= 1.5).then(|| (habit, share * (1.0 + 0.25 * presses.min(4) as f64)))
        })
        .collect();
    found.sort_by(|(_, one), (_, other)| other.total_cmp(one));
    // Two that say nearly the same would only take the place of something else.
    let mut apart: Vec<(&Habit, f64)> = Vec::new();
    for (habit, score) in found {
        if apart.iter().all(|(other, _)| !is_near(&other.meaning, &habit.meaning)) {
            apart.push((habit, score));
        }
    }
    apart
}

/// Not the same, and still too much alike to stand side by side.
pub fn is_near(one: &Meaning, other: &Meaning) -> bool {
    one.likeness(other) >= ALIKE
}

/// What a message means, as far as that can be told by counting: its words without endings and without the small ones,
/// and those that say the same in other letters or in the other language as one.
#[derive(Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Debug)]
pub struct Meaning(Vec<String>);

impl Meaning {
    /// Nothing for what is no request: thanks, praise, a greeting.
    pub fn of(words: &str) -> Option<Self> {
        let mut folded = format!(" {} ", split(words).collect::<Vec<_>>().join(" "));
        for (phrase, concept) in PHRASES {
            let instead = if concept.is_empty() { " ".to_owned() } else { format!(" ={concept} ") };
            folded = folded.replace(&format!(" {phrase} "), &instead);
        }
        let all: Vec<&str> = folded.split_whitespace().collect();
        // "Короче, запушь" and "сделай короче": at the beginning it is said in passing.
        let first = all.iter().position(|word| !PASSING.has(word)).unwrap_or(0);
        let all = &all[first..];
        let mut pieces: Vec<String> = all.iter().filter(|word| !SMALL.has(word)).map(|word| piece(word)).collect();
        if pieces.is_empty() {
            // "Давай", "ок": in passing it says nothing, and alone it is a yes.
            let is_yes = all.iter().any(|word| AGREES.has(word));
            pieces = if is_yes { vec!["=yes".into()] } else { all.iter().map(|word| piece(word)).collect() };
        }
        // Beside a request they are only manners, and alone they ask for nothing.
        let is_kind = |piece: &String| piece == "=thanks" || piece == "=hello";
        if pieces.iter().any(is_kind) {
            pieces.retain(|piece| !is_kind(piece));
            if !pieces.iter().any(|piece| piece.starts_with('=')) {
                return None;
            }
        }
        pieces.sort();
        pieces.dedup();
        (!pieces.is_empty()).then_some(Self(pieces))
    }

    /// Two pieces that count as the same begin with the same letters.
    fn beginnings(&self) -> impl Iterator<Item = String> + '_ {
        self.0.iter().map(|piece| if piece.starts_with('=') { piece.clone() } else { piece.chars().take(4).collect() })
    }

    /// From 0 to 1.
    pub fn likeness(&self, other: &Self) -> f64 {
        let heavy = |piece: &str| if LIGHT.contains(&piece) { 0.3 } else { 1.0 };
        let sum = |all: &[String]| all.iter().map(|piece| heavy(piece)).sum::<f64>();
        let shared: f64 =
            self.0.iter().filter(|one| other.0.iter().any(|two| is_same(one, two))).map(|one| heavy(one)).sum();
        2.0 * shared / (sum(&self.0) + sum(&other.0))
    }

    pub fn is_like(&self, other: &Self) -> bool {
        self.likeness(other) >= SAME
    }

    /// Nothing gets lost when one is said for the other.
    pub fn is_the_same(&self, other: &Self) -> bool {
        self.likeness(other) >= EVEN
    }

    /// Asks for what has just happened.
    pub fn is_done(&self, moment: Moment) -> bool {
        let asks = |piece: &str| self.0.iter().any(|own| own == piece);
        moment.has(Sign::Commit) && asks("=commit")
            || moment.has(Sign::Push) && asks("=push")
            || moment.has(Sign::Tests) && asks("=test") && asks("=run")
    }

    /// The one thing it is about, if it is one of those that the page has words for.
    pub fn concept(&self) -> Option<&'static str> {
        let heavy: Vec<&str> = self.0.iter().map(String::as_str).filter(|piece| !LIGHT.contains(piece)).collect();
        OF_THE_PAGE.iter().find(|(_, pieces)| **pieces == heavy[..]).map(|(name, _)| *name)
    }
}

/// How the page calls its own replies, and what they mean here. See `web/src/bubbles/bubbles.ts`.
const OF_THE_PAGE: &[(&str, &[&str])] = &[
    ("yes", &["=yes"]),
    ("continue", &["=continue"]),
    ("left", &["=left"]),
    ("check", &["=check", "=self"]),
    ("test", &["=run", "=test"]),
    ("show", &["=change", "=show"]),
];

fn is_same(one: &str, other: &str) -> bool {
    if one == other {
        return true;
    }
    if one.starts_with('=') || other.starts_with('=') {
        return false;
    }
    let shared = one.chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
    let longest = one.chars().count().max(other.chars().count());
    shared >= 4 && shared * 10 >= longest * 7
}

fn split(words: &str) -> impl Iterator<Item = String> + '_ {
    let is_inside = |letter: char| letter.is_alphanumeric() || letter == '\'' || letter == '’';
    words
        .split(move |letter| !is_inside(letter))
        .map(|word| fold(word).replace(['\'', '’'], ""))
        .filter(|word| !word.is_empty())
}

fn piece(word: &str) -> String {
    if word.starts_with('=') {
        return word.to_owned();
    }
    let concept = CONCEPTS
        .iter()
        .find(|(_, begins, exact)| exact.contains(&word) || begins.iter().any(|begin| word.starts_with(begin)));
    concept.map_or_else(|| stem(word), |(name, ..)| format!("={name}"))
}

/// Russian words change at the end, and so do English ones, only less. Rough, and enough to compare.
fn stem(word: &str) -> String {
    const ENDS: &[&str] = &[
        "ться", "ами", "ями", "ого", "его", "ому", "ему", "ыми", "ими", "ешь", "ишь", "ите", "йте", "ить", "ать",
        "ять", "еть", "ing", "ую", "юю", "ой", "ей", "ый", "ий", "ая", "яя", "ое", "ее", "ые", "ие", "ов", "ев", "ам",
        "ям", "ах", "ях", "ом", "ем", "им", "ым", "ла", "ло", "ли", "ть", "ed", "es", "ly", "а", "я", "о", "е", "и",
        "ы", "у", "ю", "ь", "й", "s",
    ];
    let mut left = word;
    for _ in 0..2 {
        let shorter = ENDS.iter().find_map(|end| left.strip_suffix(end).filter(|left| left.chars().count() >= 4));
        let Some(shorter) = shorter else { break };
        left = shorter;
    }
    left.to_owned()
}

/// Words apart by spaces.
struct Words(&'static str);

impl Words {
    fn has(&self, word: &str) -> bool {
        self.0.split_ascii_whitespace().any(|one| one == word)
    }
}

/// Said in passing at the beginning. Alone they may be all that is meant.
const PASSING: Words = Words(
    "\
    ну так вот давай слушай короче ладно ок окей ой а и го now ok okay so well hey and please um uh just \
    наверное наверно пожалуй actually alright maybe then",
);
const POLITE: Words = Words("пожалуйста плиз плз please pls plz");
const AT_THE_END: Words = Words("тогда тоже then too");
/// Before these a comma stays when a polite word has gone.
const JOINS: Words = Words("что как почему зачем если когда чтобы где куда какой какая какие");

/// Words that change nothing about what is asked for.
const SMALL: Words = Words(
    "\
    ну вот так давай давайте пожалуйста плиз плз слушай ладно ок окей го хорошо теперь тогда тоже еще же бы уж \
    просто это этот эту эти типа вообще значит кстати сейчас мне нам меня нас ты вы у тебя ее его их я мы а и в \
    во на с со к по за из от до о об что чтобы как надо нужно можно можешь все сначала потом ой блин то там тут \
    здесь please pls plz ok okay just now so well um uh hey can could would will you me i we us then and the a \
    an it its this that these those to for of on in at with is are was were did does be let lets first my your \
    all наверное наверно пожалуй собственно получается maybe actually basically probably alright guess think",
);
/// Of those the ones that are a yes when nothing else is said.
const AGREES: Words = Words("давай давайте ок окей го хорошо ладно ok okay");

/// They come and go: "сделай план" and "план", "open a PR" and "make a PR", "run the tests" and "run the tests again".
const LIGHT: &[&str] = &["=make", "=open", "=again"];

/// Said with several words and meant as one.
const PHRASES: &[(&str, &str)] = &[
    ("go on", "continue"),
    ("keep going", "continue"),
    ("carry on", "continue"),
    ("go ahead and", ""),
    ("go ahead", "yes"),
    ("еще раз", "again"),
    ("как было", "asis"),
    ("как есть", "asis"),
    ("as it is", "asis"),
    ("as it was", "asis"),
    ("as is", "asis"),
    ("pull request", "pr"),
    ("пул реквест", "pr"),
];

type Concept = (&'static str, &'static [&'static str], &'static [&'static str]);

/// What is said over agents all day, in both languages: how such a word begins, and whole words.
const CONCEPTS: &[Concept] = &[
    ("commit", &["коммит", "закоммит", "комит", "закомит", "commit"], &[]),
    ("push", &["пуш", "запуш", "push"], &[]),
    ("test", &["тест", "протест", "test"], &[]),
    ("pr", &["пулреквест"], &["pr", "пр"]),
    ("merge", &["мерж", "смерж", "мердж", "смердж", "merge"], &["влей", "влить", "вливай"]),
    (
        "release",
        &["релиз", "выкат", "деплой", "задеплой", "публик", "опублик", "deploy", "release", "publish"],
        &["ship"],
    ),
    ("build", &["собер", "сборк", "билд", "сбилд", "build"], &[]),
    ("continue", &["продолж", "дальш", "continu", "proceed"], &[]),
    ("yes", &[], &["да", "ага", "угу", "норм", "конечно", "yes", "yep", "yeah", "yup", "sure", "fine"]),
    ("no", &[], &["нет", "не", "no", "not", "dont", "nope", "неа"]),
    (
        "thanks",
        &["спасиб", "благодар", "thank", "отличн", "молодец"],
        &["спс", "thx", "супер", "класс", "круто", "nice", "great", "cool", "perfect"],
    ),
    ("hello", &["привет", "здравств"], &["hi", "hello"]),
    ("make", &["сдела", "дела", "созда", "make", "create"], &["do"]),
    ("again", &["снова", "опять"], &["again"]),
    ("try", &["попроб", "retry"], &["try"]),
    ("run", &["прогон", "прогна", "запуст", "запуска"], &["run", "running", "rerun"]),
    ("show", &["покаж", "показ", "show"], &[]),
    ("look", &["глян", "посмотр", "смотр", "чекн", "взглян", "look"], &[]),
    ("check", &["провер", "check", "verify"], &[]),
    ("fix", &["почин", "исправ", "пофикс", "фикс", "поправ"], &["fix", "fixes"]),
    ("explain", &["объясн", "поясн", "explain"], &[]),
    ("simple", &["прощ", "попрощ", "simpl"], &[]),
    ("short", &["короч", "покороч", "коротк", "кратк", "short", "brief"], &[]),
    ("tell", &["скаж", "расскаж"], &["tell"]),
    ("outcome", &["получил", "вышло", "вышел", "результат", "result"], &[]),
    ("change", &["измен", "changed", "changes"], &[]),
    ("left", &["остал", "remain"], &["left"]),
    ("why", &["почему", "зачем"], &["why", "whyd"]),
    ("fail", &["упал", "сломал", "слома", "fail", "broke", "crash"], &[]),
    ("logs", &[], &["лог", "логи", "логах", "логов", "log", "logs"]),
    ("plan", &["plan"], &["план", "плана", "плану", "планом", "планы"]),
    ("phone", &["телефон", "мобил", "mobile", "phone"], &[]),
    ("shot", &["скрин", "screenshot"], &["снимок", "снимки", "сними"]),
    ("self", &[], &["себя", "yourself"]),
    ("open", &["откр", "open"], &[]),
];

/// The most a reply may have. A longer message is a task.
const LETTERS: usize = 80;
const WORDS: usize = 12;

/// Words that could be said again in another place. Nothing in them belongs to one place or to one person: no names, no
/// addresses, no paths, no numbers, no keys.
pub fn is_reply(text: &str) -> bool {
    let text = text.trim();
    let is_small = !text.is_empty() && text.chars().count() <= LETTERS && text.split_whitespace().count() <= WORDS;
    // A slash calls something, and an exclamation mark or a hash means something to a program.
    is_small && !text.contains('\n') && !text.starts_with(['/', '!', '#']) && !is_particular(text)
}

fn is_particular(text: &str) -> bool {
    const SIGNS: &[char] = &['@', '`', '{', '}', '<', '>', '=', '~', '\\', '|', '_', '*', '$', '[', ']', '#'];
    if text.contains(SIGNS) || text.contains("://") || text.contains("www.") || risk::is_secret(text) {
        return true;
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let has_place = |word: &&str| {
        // "src/app", "config.ts", but not "и/или" and not the end of a sentence.
        let inside = word.trim_matches(|letter: char| !letter.is_alphanumeric());
        let is_file = inside.split_once('.').is_some_and(|(_, end)| !end.is_empty());
        let is_path = inside.contains('/') && inside.is_ascii();
        let digits = inside.chars().filter(char::is_ascii_digit).count();
        let is_mixed = digits > 0 && inside.chars().any(char::is_alphabetic) && inside.chars().count() >= 8;
        is_file || is_path || digits > 2 || is_mixed
    };
    const KEYS: &[&str] =
        &["пароль", "пароля", "паролем", "токен", "ключ", "password", "passwords", "token", "secret", "apikey"];
    words.iter().any(has_place) || split(text).any(|word| KEYS.contains(&word.as_str())) || has_name(text)
}

/// Somebody is named in it. Names are written with a capital, and dictation does that too; whoever types fast does not, so
/// the common ones are known.
fn has_name(text: &str) -> bool {
    let mut begins = true;
    for word in text.split_whitespace() {
        let inside = word.trim_matches(|letter: char| !letter.is_alphanumeric());
        let mut letters = inside.chars();
        let is_capital =
            letters.next().is_some_and(char::is_uppercase) && letters.clone().next().is_some_and(char::is_lowercase);
        let folded = fold(inside);
        if NAMES.contains(folded.as_str()) || is_capital && !begins && !is_known(&folded) {
            return true;
        }
        begins = word.ends_with(['.', '!', '?', '…', ':', '«', '"']);
    }
    false
}

/// Programs, not people.
fn is_known(word: &str) -> bool {
    const KNOWN: &[&str] = &[
        "claude",
        "codex",
        "antigravity",
        "gorynych",
        "figma",
        "github",
        "gitlab",
        "slack",
        "notion",
        "linear",
        "telegram",
        "safari",
        "chrome",
        "firefox",
        "tailwind",
        "react",
        "storybook",
        "vercel",
        "docker",
        "postgres",
        "redis",
        "python",
        "rust",
        "node",
        "swift",
        "mac",
        "windows",
        "linux",
        "android",
        "клод",
        "кодекс",
        "фигм",
        "гитхаб",
        "телеграм",
        "сафари",
        "хром",
        "мак",
        "айфон",
        "айпад",
        "горыныч",
        "english",
        "russian",
        "spanish",
        "german",
        "french",
    ];
    KNOWN.iter().any(|known| word.starts_with(known) && word.chars().count() <= known.chars().count() + 3)
}

/// Every form of the common names. Those that are ordinary words of such chats as well ("mark", "will", "тема") are missing:
/// with a capital in the middle of a sentence they are noticed all the same.
static NAMES: LazyLock<HashSet<String>> = LazyLock::new(|| {
    // Of "Дима" everything changes after "дим", of "Антон" something comes to the end.
    const SOFT: &str = "анн ан ален алин алис анастаси наст бор валентин варвар вас вер вик виктори вов галин гал ген гош гриш дарь даш \
        дим екатерин кат елен лен елизавет лиз жен иль инн ир ирин кост кол ксени ксюш ларис леш людмил люд маргарит марин мари маш миш \
        надежд наталь натал наташ никит нин оксан ол ольг пет полин раис рит ром саш свет светлан сереж слав соф софь сон степ татьян \
        тан тол том ульян фед юл юли юр ян";
    const HARD: &str = "антон александр алексе андре артем артур борис вадим валери виктор витал владимир влад владислав глеб григори \
        даниил денис дмитри евгени егор захар иван игор кирилл константин леонид максим макс марат матве михаил назар никола олег павел \
        павл петр ринат роман руслан рустам серге семен станислав стас степан тарас тимур федор филипп эдуард эльдар юри яков ярослав";
    const ENGLISH: &str = "james john johnny robert michael mike david dave william richard joseph joe thomas tom tommy charles charlie \
        chris christopher daniel danny dan matthew matt anthony tony steven steve stephen andrew andy paul joshua josh kenneth kevin brian \
        george timothy tim ronald jason jeffrey jeff ryan jacob jake gary nicholas eric jonathan jon larry justin scott brandon benjamin ben \
        samuel sam gregory greg alexander alex patrick jack dennis jerry tyler aaron jose adam nathan henry zachary zach douglas peter kyle \
        mary patricia jennifer jenny linda elizabeth liz barbara susan jessica sarah sara karen lisa nancy betty sandra ashley emily \
        kimberly donna michelle carol amanda melissa deborah stephanie rebecca laura helen sharon cynthia kathleen kate katie amy angela \
        anna brenda pamela emma nicole samantha katherine christine catherine olivia sophia maria julia rachel";
    /// Forms that everybody uses for something else.
    const WORDS: &str =
        "или тома томе тому толи коли кола гены ире яне вики люди людей свету свет сонь вере полу макса";
    let forms = |stems: &str, ends: &[&str]| -> Vec<String> {
        stems.split_whitespace().flat_map(|stem| ends.iter().map(move |end| format!("{stem}{end}"))).collect()
    };
    let soft = forms(SOFT, &["а", "я", "ы", "и", "е", "у", "ю", "ой", "ей"]);
    let hard = forms(HARD, &["", "а", "у", "ом", "е", "й", "я", "ю", "ем", "ь"]);
    let english = forms(ENGLISH, &["", "s"]);
    let is_name = |form: &String| form.chars().count() > 2 && !WORDS.split(' ').any(|word| word == form);
    soft.into_iter().chain(hard).chain(english).filter(is_name).collect()
});

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    /// Three people who do not exist. The files say at the top who they are and what stands in a line.
    fn said_by(who: &str) -> Vec<Said> {
        let file = match who {
            "lena" => include_str!("../tests/habits/lena.txt"),
            "dan" => include_str!("../tests/habits/dan.txt"),
            _ => include_str!("../tests/habits/rustam.txt"),
        };
        let lines = file.lines().filter(|line| !line.starts_with('#')).enumerate();
        lines
            .map(|(place, line)| {
                let parts: Vec<&str> = line.splitn(5, '|').collect();
                let signs: Vec<Sign> = parts[3].split(' ').filter(|sign| *sign != "answer").map(sign_of).collect();
                Said {
                    chat: parts[1].into(),
                    seq: place as i64,
                    project: parts[2].into(),
                    at: NOW - parts[0].parse::<i64>().unwrap() * DAY,
                    moment: Moment::of(&signs),
                    short: Short::of(parts[4]),
                    offered: false,
                }
            })
            .collect()
    }

    fn sign_of(name: &str) -> Sign {
        serde_json::from_value(name.into()).unwrap()
    }

    fn shown(habits: &[Habit]) -> Vec<String> {
        let sign = |habit: &Habit| habit.sign.map_or("-".into(), |sign| format!("{sign:?}").to_lowercase());
        habits.iter().map(|habit| format!("{} {} {}", habit.times, sign(habit), habit.words)).collect()
    }

    fn after(who: &str, signs: &[Sign]) -> Vec<String> {
        let said = said_by(who);
        let habits = find(&said, &[], NOW);
        let project = &said.last().unwrap().project;
        fitting(&habits, &said, Moment::of(signs), project, NOW)
            .into_iter()
            .map(|(habit, _)| habit.words.clone())
            .collect()
    }

    #[test]
    fn what_one_says_again_and_again_is_found_however_it_was_dictated_or_typed() {
        let found = |who| shown(&find(&said_by(who), &[], NOW));
        assert_eq!(
            found("lena"),
            [
                "11 question Да, давай",
                "9 commit Запушь",
                "9 changes Покажи, что получилось",
                "5 changes На телефоне проверь",
                "4 changes Сделай скриншоты в обеих темах",
                "5 start Прочитай карточку и скажи, как ты её понял",
            ]
        );
        assert_eq!(
            found("dan"),
            [
                "9 commit Push it",
                "9 tests Commit",
                "9 changes Run the tests",
                "7 question Yes",
                "5 error Why did that fail?",
                "5 push Open a pr",
            ]
        );
        assert_eq!(
            found("rustam"),
            [
                "14 - Дальше",
                "11 changes Закоммить и запушь",
                "5 error Глянь логи",
                "4 question Оставь как было",
                "4 - Проще объясни",
                "4 start Сначала план",
            ]
        );
    }

    #[test]
    fn everything_is_offered_in_its_own_moment() {
        assert_eq!(after("lena", &[Sign::Changes, Sign::Commit])[0], "Запушь");
        assert!(!after("lena", &[Sign::Question]).contains(&"Запушь".to_owned()));
        assert_eq!(after("lena", &[Sign::Start]), ["Прочитай карточку и скажи, как ты её понял"]);
        assert_eq!(after("dan", &[Sign::Changes])[0], "Run the tests");
        assert_eq!(after("dan", &[Sign::Changes, Sign::Tests])[0], "Commit");
        assert_eq!(after("dan", &[Sign::Changes, Sign::Tests, Sign::Commit])[0], "Push it");
        assert_eq!(after("dan", &[Sign::Push]), ["Open a pr"]);
        assert_eq!(after("rustam", &[Sign::Error]), ["Глянь логи"]);
        assert_eq!(after("rustam", &[]), ["Дальше", "Проще объясни"]);
        // Never what has just happened.
        assert!(after("rustam", &[Sign::Changes, Sign::Commit]).is_empty());
        // And nothing where nothing is known: neither has ever seen a plan.
        assert!(after("lena", &[Sign::Plan]).is_empty() && after("dan", &[Sign::Plan]).is_empty());
    }

    #[test]
    fn the_same_is_known_in_other_words_letters_and_languages() {
        let likeness = |one: &str, other: &str| Meaning::of(one).unwrap().is_like(&Meaning::of(other).unwrap());
        for (one, other) in [
            ("Запушь", "ну давай, запушь это, пожалуйста"),
            ("Дальше", "Так, ну давай, наверное, дальше тогда."),
            ("push it", "I think you can actually push it now"),
            ("запушить", "Пушь!"),
            ("push it", "запушь"),
            ("закоммить и запушь", "commit и push"),
            ("Прогони тесты", "run the tests again"),
            ("Продолжай", "go on"),
            ("ещё раз", "еще раз"),
            ("покажи, что изменилось", "покажи изменения"),
            ("yep", "Да, давай"),
            ("why'd that fail?", "why is it failing"),
            ("open a PR", "create a pull request for this"),
            ("Короче, запушь", "запушь"),
            ("сделай короче", "покороче"),
        ] {
            assert!(likeness(one, other), "{one} / {other}");
        }
        for (one, other) in [
            ("запушь", "не пушь"),
            ("закоммить", "закоммить и запушь"),
            ("да", "нет"),
            ("да", "да, первый"),
            ("покажи логи", "покажи план"),
            ("проверь на телефоне", "проверь себя"),
            ("сделай короче", "сделай"),
        ] {
            assert!(!likeness(one, other), "{one} / {other}");
        }
        for nothing in ["Спасибо!", "ок, спс", "nice", "Отлично, спасибо большое", "Привет"]
        {
            assert_eq!(Meaning::of(nothing), None, "{nothing}");
        }
        assert_eq!(Meaning::of("Отлично, запушь"), Meaning::of("запушь"));
        assert_eq!(Meaning::of("давай дальше").unwrap().concept(), Some("continue"));
        assert_eq!(Meaning::of("а что осталось-то?").unwrap().concept(), Some("left"));
    }

    #[test]
    fn nothing_that_belongs_to_one_place_or_one_person_is_learned() {
        for no in [
            "Скинь Лизе ссылку",
            "скинь диме ссылку",
            "напиши роману",
            "Ну и напиши об этом Харитонову",
            "tell Sarah it's ready",
            "ask mike",
            "send it to dan@example.com",
            "открой https://example.com",
            "поправь src/app",
            "fix config.ts",
            "use sk-live-51HxT9aLq8",
            "набери 916 000",
            "вот пароль, войди",
            "/review",
            "Сделай так.\nИ вот так.",
            "Слушай, а давай сделаем эту карточку пошире и уберём тень, мне кажется, она тут всё-таки лишняя",
            "",
        ] {
            assert!(!is_reply(no), "{no}");
        }
        for yes in
            ["Запушь", "Проверь в Safari", "сделай 3 варианта", "Да, или нет?", "Try it in English", "обнови вики"]
        {
            assert!(is_reply(yes), "{yes}");
        }
    }

    #[test]
    fn on_a_reply_stands_what_is_meant_and_not_what_is_said_in_passing() {
        for (said, clean) in [
            ("Ну давай запушь, пожалуйста.", "Запушь"),
            ("Да, давай.", "Да, давай"),
            ("Давай!", "Давай"),
            ("Покажи мне, пожалуйста, что получилось", "Покажи мне, что получилось"),
            ("Проверь, пожалуйста, на телефоне тоже.", "Проверь на телефоне"),
            ("ok push it please", "Push it"),
            ("Так, ну наверное дальше тогда.", "Дальше"),
            ("А почему упало?", "Почему упало?"),
            ("why'd that fail", "Why'd that fail"),
        ] {
            assert_eq!(without_passing(said), clean);
        }
    }

    #[test]
    fn what_is_no_longer_said_goes_and_a_press_is_no_habit() {
        let said = said_by("dan");
        assert!(find(&said, &[], NOW + 100 * DAY).is_empty());
        let mut pressed = said;
        for one in pressed.iter_mut().filter(|one| one.short.as_ref().is_some_and(|short| short.words.contains("push")))
        {
            one.offered = true;
        }
        let words: Vec<String> = find(&pressed, &[], NOW).into_iter().map(|habit| habit.words).collect();
        assert!(!words.contains(&"Push it".to_owned()), "{words:?}");
    }

    #[test]
    fn what_is_only_pressed_from_now_on_stays() {
        let push = |days: i64, offered| Said {
            chat: "a".into(),
            seq: days,
            project: "p".into(),
            at: NOW - days * DAY,
            moment: Moment::of(&[Sign::Commit]),
            short: Short::of("Запушь"),
            offered,
        };
        // Typed four times long ago, and pressed every other day since then.
        let typed = (101..=104).map(|days| push(days, false));
        let said: Vec<Said> = typed.chain((0..30).map(|times| push(times * 2, true))).collect();
        assert_eq!(shown(&find(&said, &[], NOW)), ["34 commit Запушь"]);
        // When the typed ones are too old to be read, it is still known what was offered.
        let later = &said[4..];
        assert!(find(later, &[], NOW).is_empty());
        assert_eq!(shown(&find(later, &[Meaning::of("запушь").unwrap()], NOW)), ["30 commit Запушь"]);
        assert!(
            find(later, &[Meaning::of("запушь").unwrap()], NOW + 119 * DAY).is_empty(),
            "nobody presses it any more"
        );
    }

    #[test]
    fn a_moment_is_told_by_what_has_happened_since_the_last_message() {
        let answer = |text: &str| Body::Answer { text: text.into() };
        let tool = |name: &str, title: &str, failed| Body::Tool {
            id: "t".into(),
            name: name.into(),
            title: title.into(),
            detail: None,
            failed,
        };
        let user =
            || Body::User {
                text: "Дальше".into(), to: Vec::new(), files: Vec::new(), repeated: false, offered: false
            };
        let turn = |status| Body::Turn { status, problem: None };
        let after = |events: &[Body]| {
            let mut follow = Follow::default();
            events.iter().for_each(|event| follow.hear(event));
            follow.moment()
        };
        assert_eq!(after(&[]), Moment::of(&[Sign::Start]));
        assert_eq!(after(&[user(), answer("Готово.")]), Moment::default());
        assert_eq!(
            after(&[user(), answer("Запушить?"), answer("Готово.")]),
            Moment::default(),
            "only the last word counts"
        );
        assert_eq!(after(&[user(), answer("Готово.\n\n**Запушить?**\n")]), Moment::of(&[Sign::Question]));
        let work = [
            user(),
            tool("Edit", "a.ts", false),
            tool("Command", "pnpm test", true),
            tool("Правка", "a.ts", false),
            tool("Команда", "pnpm test", false),
            tool("Команда", "git commit -m \"Вход\"", false),
        ];
        assert_eq!(after(&work), Moment::of(&[Sign::Changes, Sign::Tests, Sign::Commit]));
        assert_eq!(after(&[user(), tool("Команда", "pnpm test", true)]), Moment::of(&[Sign::Error]));
        assert_eq!(after(&[user(), turn(TurnStatus::Failed)]), Moment::of(&[Sign::Error]));
        assert_eq!(after(&[user(), turn(TurnStatus::Failed), user(), turn(TurnStatus::Stopped)]), Moment::default());
    }
}
