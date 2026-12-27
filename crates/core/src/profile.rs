//! Everything that makes this app the person's own, in one file that they take along: how they talk, the parts they give to
//! agents, their skills, the look, the keys. Never a sign-in, a key, a chat, a file or a device.
//!
//! The file is a zip that can be read without us: `profile.json`, the skills as folders, and their history beside them. What is
//! in one is foreign until the person has said yes. Skills and parts are commands for agents, and what is always allowed opens
//! a door, so those are shown one by one.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Cursor, Read as _, Write as _};
use std::path::{Component, Path};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, ensure};
use hmac::{Hmac, Mac as _};
use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest as _, Sha256};
use uuid::Uuid;

use crate::core::Core;
use crate::habits::{self, Meaning, Short};
use crate::library::{By, Packed, Step};
use crate::mind;
use crate::model::{Body, Mode, Role, Rule};
use crate::provider::Provider;
use crate::replies::{Phrase, Reply};
use crate::store::{self, Store};
use crate::{keys, language, library, note, roles, room, say, skills, word};

/// Grows when an older app could not make sense of the file any more.
const FORMAT: u32 = 1;
pub const ENDING: &str = "gorynych";
const PAPER: &str = "profile.json";
const SIGNATURE: &str = "signature";
/// Of itself in the store: what makes the signature, and how everything was before the last one was taken over.
const KEY: &str = "profile key";
const BEFORE: &str = "profile before";

/// So much may come in one file, and so much may be in it when it is opened.
pub const LARGEST: usize = 64 * 1024 * 1024;
const LARGEST_OPEN: u64 = 64 * 1024 * 1024;
const MOST_ENTRIES: usize = 20_000;
const LARGEST_FILE: usize = 2 * 1024 * 1024;
const LARGEST_SETTING: usize = 64 * 1024;
/// More of one kind nobody has, and nobody would read.
const MOST: usize = 500;
/// So much of a skill is shown before it is taken.
const LONGEST_SHOWN: usize = 20_000;
/// A file that was looked into waits so long for a yes.
const WAITS: Duration = Duration::from_secs(30 * 60);
const MOST_PHRASES: usize = 60;
/// What the mirror looks at.
const LATELY: SignedDuration = SignedDuration::from_hours(90 * 24);
const MOST_SAID: usize = 8000;
/// Below that nothing is a habit.
const OFTEN: usize = 3;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Part {
    Phrases,
    Roles,
    Skills,
    Look,
    Keys,
    Chats,
    Overview,
    Dictation,
    Clock,
    Folders,
    Allowed,
}

/// The settings that belong to the person, by their part. Whoever adds one to the app names it here or below, and a test asks
/// for it.
const OF_THE_PERSON: &[(Part, &[&str])] = &[
    (Part::Phrases, &["bubbles", "suggest"]),
    (Part::Look, &["theme", "palette", "icon", "companion", "chronicle", "text", "language", "sidebar"]),
    (Part::Keys, &["keys", "enter"]),
    (
        Part::Chats,
        &[
            "mode",
            "line",
            "goOn",
            "papers",
            "clockApart",
            "folderView",
            "skillsOrder",
            "usual",
            "filesBack",
            "copyForTasks",
            "minds",
        ],
    ),
    (Part::Overview, &["overview", "tasksOf", "boardTasks", "boardView"]),
    (Part::Dictation, &["voiceWords", "voiceSends", "voiceLanguage"]),
    (Part::Clock, &["clockIdeas"]),
    (Part::Folders, &["folderHints"]),
    (Part::Allowed, &["allowed"]),
];

/// Those of this Mac, of its subscriptions, projects and microphones, and what was only asked once.
#[cfg(test)]
const OF_THIS_MAC: &[&str] = &[
    "askAtLogin",
    "awake",
    "boardsReminder",
    // Overviews of chats are written with a model once the person has agreed to it, and that is asked on every Mac.
    "briefs",
    "bringNew",
    "bringOffered",
    // What was done is counted on every Mac for itself, and so is what the person has seen of it.
    "chronicleSeen",
    "chronicleTold",
    // Whether a companion stands over all windows is said on every Mac: there are other programs, other keys, and others who see it.
    "companionAway",
    "companionKeys",
    "companionOffered",
    "companionOut",
    "companionStays",
    "copiesOffered",
    "digest",
    "folded",
    // What a connected phone can do has to be read on every Mac that one is connected to.
    "knowsPhones",
    "limitsFolded",
    "meeting",
    "metReplies",
    // Said once on every Mac that had chats before there was something to choose.
    "mindsAreNew",
    "mirrorWithout",
    "movesCards",
    "movesOnBegin",
    "noNewsOn",
    "notices",
    "overviewOut",
    // Asked once on every Mac, when the way from outside is opened there.
    "passwordOffered",
    "pinned",
    "pinnedChats",
    "present",
    "seenVersion",
    "settled",
    "soundAsks",
    "soundReady",
    "soundWrong",
    "teamBoard",
    "teamViews",
    "unsorted",
    "updates",
    "voiceMicrophone",
    "voiceMicrophoneIpad",
    "voiceMicrophoneIphone",
];

/// Of the settings only these are handled one by one, the others are taken as they are.
const APART: &[&str] = &["bubbles", "clockIdeas", "folderHints", "allowed"];

/// `profile.json`. Another version may have written it, so nothing in it is taken for granted.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Paper {
    gorynych: u32,
    app: String,
    at: String,
    settings: BTreeMap<String, Value>,
    phrases: Vec<Phrase>,
    never: Vec<String>,
    roles: Vec<Played>,
    skills: Vec<Carried>,
}

/// A role without its number, which means nothing elsewhere.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Played {
    name: String,
    words: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    mode: Option<Mode>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Carried {
    folder: String,
    name: String,
    description: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    command: bool,
    programs: BTreeSet<Provider>,
}

/// One version of a skill, with the sums of its files.
#[derive(Serialize, Deserialize)]
struct Written {
    at: String,
    by: By,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    #[serde(default)]
    added: u32,
    #[serde(default)]
    removed: u32,
    /// Path, sum, and whether it can be started.
    files: Vec<(String, String, bool)>,
}

/// Something that the person says by the clock.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Idea {
    pub text: String,
    pub rule: Rule,
}

/// With what a new chat begins while there is none yet.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Usual {
    provider: Provider,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    model: Option<String>,
}

/// What the person sees of how they work.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub mirror: Mirror,
    /// What a file would have, and how much of it.
    pub parts: BTreeMap<Part, usize>,
    /// What stays out of any file, because there seems to be a key in it: skills, their files, roles.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub held: Vec<String>,
    /// The last one that was taken over, for as long as it can be taken back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taken: Option<Taken>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Mirror {
    /// What the person says most often.
    pub phrases: Vec<Reply>,
    /// Who is asked for what.
    pub asks: Vec<Asks>,
    pub skills: Vec<Used>,
}

/// One of them hears something more often than the others.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Asks {
    pub words: String,
    pub provider: Provider,
    pub times: usize,
    /// How often it was said at all.
    pub of: usize,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Used {
    /// In the library.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub name: String,
    pub times: usize,
}

/// What is in a file, before anything of it is taken.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Inside {
    /// For `take_profile`.
    pub id: String,
    pub at: String,
    /// This very Gorynych has made it, and nobody has changed it since.
    pub own: bool,
    pub items: Vec<Item>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Item {
    pub part: Part,
    /// Within its part: the name of a setting, of a role, the words of a phrase, the folder of a skill.
    pub id: String,
    pub how: How,
    /// It opens a door, so nobody says yes to it in passing.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub careful: bool,
    /// What is in the file, and what is here instead.
    pub there: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub here: Option<Value>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum How {
    New,
    Same,
    /// Here is another one of that name.
    Differs,
}

/// What the person has said yes to.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Take {
    pub id: String,
    pub items: Vec<(Part, String)>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
pub struct Taken {
    pub at: String,
    /// How much of each part has come.
    pub parts: BTreeMap<Part, usize>,
    /// What has not come, and why.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub problems: Vec<String>,
}

/// What was put back, and what stays because the person has changed it since.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize)]
pub struct PutBack {
    pub back: usize,
    pub kept: usize,
}

/// How everything was. Only what is still as it has come is put back.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Before {
    taken: Taken,
    /// Name, before, after. `null` is a setting that was not there.
    settings: Vec<(String, Value, Value)>,
    phrases: Vec<Phrase>,
    never: Vec<String>,
    /// Id, before, after.
    roles: Vec<(String, Option<Played>, Played)>,
    /// Id, the version before, the version after.
    skills: Vec<(String, Option<String>, String)>,
}

impl Before {
    fn is_empty(&self) -> bool {
        let Self { settings, phrases, never, roles, skills, .. } = self;
        settings.is_empty() && phrases.is_empty() && never.is_empty() && roles.is_empty() && skills.is_empty()
    }
}

/// A file that was looked into and waits for a yes.
pub(crate) struct Waiting {
    since: Instant,
    paper: Paper,
    skills: Vec<Packed>,
    /// What the person was shown. Nothing else is taken.
    shown: HashSet<(Part, String)>,
}

pub(crate) type Waits = HashMap<String, Waiting>;

fn not_ours() -> anyhow::Error {
    anyhow::anyhow!(word!("Это не профиль Горыныча", "This is not a profile of Gorynych"))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A mode that asks less than the one of this Mac.
fn asks_less(mode: Mode, than: Mode) -> bool {
    let rank = |mode| match mode {
        Mode::Plan => 0,
        Mode::Ask => 1,
        Mode::Program => 2,
        Mode::Edits => 3,
        Mode::Auto => 4,
        Mode::Full => 5,
    };
    rank(mode) > rank(than).max(rank(Mode::Edits))
}

/// A path that stays inside of a skill.
pub(crate) fn stays_inside(path: &str) -> bool {
    let path = Path::new(path);
    path.components().next().is_some()
        && path.components().all(|part| matches!(part, Component::Normal(name) if !name.is_empty()))
}

/// One name on a shelf, and nothing that leads elsewhere or hides there.
fn is_a_folder(name: &str, command: bool) -> bool {
    let own = if command { name.strip_suffix(".md") } else { Some(name).filter(|name| !name.ends_with(".md")) };
    own.is_some_and(|own| {
        let is_strange = |letter: char| letter.is_control() || "/\\:".contains(letter);
        !own.is_empty() && own.len() <= 200 && !own.starts_with('.') && own.trim() == own && !own.contains(is_strange)
    })
}

/// Letters that nobody sees, or that turn the others around. An agent reads them all the same.
fn is_unseen(letter: char) -> bool {
    letter.is_control() && !"\n\r\t".contains(letter)
        || matches!(letter, '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}')
        || matches!(letter, '\u{2060}'..='\u{2069}' | '\u{feff}' | '\u{e0000}'..='\u{e007f}')
}

fn has_unseen(words: &str) -> bool {
    words.trim_start_matches('\u{feff}').contains(is_unseen)
}

/// What is offered to be said is exactly what one sees.
fn can_be_said(words: &str) -> bool {
    !words.trim().is_empty() && words.chars().count() <= 500 && !has_unseen(words)
}

type Parts = BTreeMap<String, Vec<u8>>;

/// Everything in it but the signature itself, under names that cannot run into each other.
fn signature(key: &[u8], parts: &Parts) -> String {
    let mut sum = <Hmac<Sha256> as hmac::Mac>::new_from_slice(key).expect("any length is a key");
    for (name, bytes) in parts.iter().filter(|(name, _)| *name != SIGNATURE) {
        sum.update(&(name.len() as u64).to_le_bytes());
        sum.update(name.as_bytes());
        sum.update(&Sha256::digest(bytes));
    }
    hex(&sum.finalize().into_bytes())
}

fn pack(parts: &Parts) -> Result<Vec<u8>> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        zip.start_file(name.as_str(), zip::write::SimpleFileOptions::default())?;
        zip.write_all(bytes)?;
    }
    Ok(zip.finish()?.into_inner())
}

/// It is read in memory and never laid down as it is: whoever has written it may have thought of names that lead elsewhere, and
/// of a few bytes that become a disk full of them.
fn unpack(bytes: &[u8]) -> Result<Parts> {
    let too_large = || word!("Файл слишком большой для профиля", "The file is too large for a profile");
    ensure!(bytes.len() <= LARGEST, too_large());
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_ours())?;
    ensure!(zip.len() <= MOST_ENTRIES, too_large());
    let (mut parts, mut room) = (Parts::new(), LARGEST_OPEN);
    for place in 0..zip.len() {
        let file = zip.by_index(place).map_err(|_| not_ours())?;
        if file.is_dir() {
            continue;
        }
        let name = file.name().map_err(|_| not_ours())?.into_owned();
        let mut content = Vec::new();
        file.take(room + 1).read_to_end(&mut content).map_err(|_| not_ours())?;
        room = room.checked_sub(content.len() as u64).with_context(too_large)?;
        parts.insert(name, content);
    }
    Ok(parts)
}

/// Where a file of a skill lies as it is now. A command is only one.
fn place_of(folder: &str, command: bool, path: &str) -> String {
    if command { format!("skills/{folder}") } else { format!("skills/{folder}/{path}") }
}

/// Lays a skill into the file: as it is now in folders that anybody can read, and beside them what it was before.
fn put_skill(parts: &mut Parts, packed: &Packed) -> Result<Carried> {
    let Packed { folder, name, description, command, programs, steps } = packed;
    let (mut history, mut here) = (Vec::new(), HashSet::new());
    for (age, step) in steps.iter().enumerate() {
        let mut files = Vec::new();
        for (path, bytes, runs) in &step.files {
            let sum = hex(&Sha256::digest(bytes));
            if age == 0 {
                parts.insert(place_of(folder, *command, path), bytes.clone());
                here.insert(sum.clone());
            } else if !here.contains(&sum) {
                parts.entry(format!("history/pieces/{sum}")).or_insert_with(|| bytes.clone());
            }
            files.push((path.clone(), sum, *runs));
        }
        let Step { at, by, note, added, removed, .. } = step.clone();
        history.push(Written { at, by, note, added, removed, files });
    }
    parts.insert(format!("history/{folder}.json"), serde_json::to_vec_pretty(&history)?);
    let (folder, name, description) = (folder.clone(), name.clone(), description.clone());
    Ok(Carried { folder, name, description, command: *command, programs: programs.clone() })
}

/// The other way round, and nothing in it is believed. `room`: so many bytes may still come out of the file.
fn take_skill(parts: &Parts, carried: &Carried, room: &mut usize) -> Option<Packed> {
    let Carried { folder, name, description, command, programs } = carried.clone();
    if !is_a_folder(&folder, command) || programs.is_empty() {
        return None;
    }
    let history: Vec<Written> = serde_json::from_slice(parts.get(&format!("history/{folder}.json"))?).ok()?;
    let now = Timestamp::now();
    let (mut steps, mut here) = (Vec::new(), HashMap::new());
    for (age, Written { at, by, note, added, removed, files }) in history.into_iter().enumerate() {
        let at = at.parse::<Timestamp>().ok().filter(|at| *at <= now)?.to_string();
        let note = note.map(|note| note.chars().take(300).collect());
        let mut content = Vec::new();
        for (path, sum, runs) in files {
            // As it is now it lies in folders, and what one reads there is what one gets.
            let bytes = if age == 0 {
                parts.get(&place_of(&folder, command, &path))?
            } else {
                here.get(&sum).copied().or_else(|| parts.get(&format!("history/pieces/{sum}")))?
            };
            let is_good = stays_inside(&path) && bytes.len() <= LARGEST_FILE && hex(&Sha256::digest(bytes)) == sum;
            // One piece can stand in any number of versions, and each time it is a piece of memory.
            *room = room.checked_sub(bytes.len() + path.len()).filter(|_| is_good)?;
            if age == 0 {
                here.insert(sum, bytes);
            }
            content.push((path, bytes.clone(), runs));
        }
        steps.push(Step { at, by, note, added, removed, files: content });
    }
    let packed = Packed { folder, name, description, command, programs, steps };
    (!packed.text().trim().is_empty()).then_some(packed)
}

/// Without everything that seems to hold a key. `None` when the words of the skill themselves do.
fn without_keys(mut skill: Packed) -> Option<Packed> {
    let is_main = |path: &str| path == library::MAIN;
    let has_key =
        |step: &Step| step.files.iter().any(|(path, bytes, _)| is_main(path) && keys::holds_a_key(path, bytes));
    if skill.steps.first().is_none_or(has_key) {
        return None;
    }
    skill.steps.retain(|step| !has_key(step));
    skill.steps.iter_mut().for_each(|step| step.files.retain(|(path, bytes, _)| !keys::holds_a_key(path, bytes)));
    Some(skill)
}

fn strings(value: Option<&Value>) -> Vec<String> {
    let all = value.and_then(Value::as_array).into_iter().flatten().take(MOST);
    all.filter_map(|one| one.as_str().map(str::to_owned)).collect()
}

fn ideas(value: Option<&Value>) -> Vec<Idea> {
    let all = value.and_then(Value::as_array).into_iter().flatten().take(MOST);
    all.filter_map(|one| serde_json::from_value::<Idea>(one.clone()).ok()).collect()
}

impl Paper {
    /// Only what this version knows and what somebody could have written themselves.
    fn sound(mut self) -> Self {
        self.settings.retain(|name, value| part_of(name).is_some() && value.to_string().len() <= LARGEST_SETTING);
        self.phrases.truncate(MOST_PHRASES);
        self.phrases.retain(|one| can_be_said(&one.words) && habits::is_reply(&one.words));
        self.never.truncate(MOST);
        self.roles.truncate(MOST);
        self.roles.retain(is_good_role);
        self.skills.truncate(MOST);
        for name in ["bubbles", "folderHints", "allowed"] {
            if let Some(kept) = self.settings.get_mut(name) {
                *kept = strings(Some(&*kept)).into_iter().filter(|words| can_be_said(words)).collect();
            }
        }
        if let Some(kept) = self.settings.get_mut("clockIdeas") {
            *kept = json!(ideas(Some(&*kept)).into_iter().filter(|idea| can_be_said(&idea.text)).collect::<Vec<_>>());
        }
        self
    }
}

fn part_of(name: &str) -> Option<Part> {
    OF_THE_PERSON.iter().find(|(_, names)| names.contains(&name)).map(|(part, _)| *part)
}

/// The parts that everybody has at first are nothing of one's own.
fn is_a_first_one(role: &Played) -> bool {
    [language::Language::Ru, language::Language::En].into_iter().any(|language| {
        roles::first(language).iter().any(|(_, name, mode, words)| {
            (*name, *words, *mode) == (role.name.as_str(), role.words.as_str(), role.mode)
        })
    })
}

fn played(role: &Role) -> Played {
    Played { name: role.name.clone(), words: role.words.clone(), mode: role.mode }
}

impl Core {
    fn waits(&self) -> std::sync::MutexGuard<'_, Waits> {
        self.waiting_profiles.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn profile_key(&self) -> Result<Vec<u8>> {
        let inner = self.lock();
        if let Some(key) = inner.store.own(KEY)? {
            return Ok(key);
        }
        let key = [*Uuid::new_v4().as_bytes(), *Uuid::new_v4().as_bytes()].concat();
        inner.store.write(|to| to.keep_own(KEY, &key))?;
        Ok(key)
    }

    /// How the person works, as far as it can be counted here.
    pub fn profile(&self) -> Result<Profile> {
        let (paper, _) = self.write_paper(&BTreeSet::new(), false)?;
        let mut parts: BTreeMap<Part, usize> = BTreeMap::new();
        for name in paper.settings.keys().filter(|name| !APART.contains(&name.as_str())) {
            *parts.entry(part_of(name).context("a setting of no part")?).or_default() += 1;
        }
        let own = strings(paper.settings.get("bubbles")).len();
        parts.insert(Part::Phrases, own + paper.phrases.len());
        parts.insert(Part::Roles, paper.roles.len());
        parts.insert(Part::Clock, ideas(paper.settings.get("clockIdeas")).len());
        parts.insert(Part::Folders, strings(paper.settings.get("folderHints")).len());
        parts.insert(Part::Allowed, strings(paper.settings.get("allowed")).len());
        let library = self.library()?;
        let mine = library.skills.iter().filter(|skill| skill.project_id.is_none() && !skill.gone);
        parts.insert(Part::Skills, mine.count());
        parts.retain(|_, many| *many > 0);
        let mirror = self.mirror(&library)?;
        Ok(Profile { mirror, parts, held: self.held()?, taken: self.before()?.map(|before| before.taken) })
    }

    /// What `without_keys` and `write_paper` leave here, by name.
    fn held(&self) -> Result<Vec<String>> {
        let mut held = Vec::new();
        self.each_file_of_skills(|folder, path, bytes| {
            if keys::holds_a_key(path, bytes) {
                held.push(if path == library::MAIN { folder.to_owned() } else { format!("{folder}/{path}") });
            }
        })?;
        let roles = self.lock().store.roles()?;
        held.extend(roles.into_iter().filter(|role| keys::has_a_key(&role.words)).map(|role| role.name));
        Ok(held)
    }

    fn mirror(&self, library: &crate::library::Library) -> Result<Mirror> {
        let without: HashSet<String> = strings(self.setting("mirrorWithout").as_ref()).into_iter().collect();
        let phrases: Vec<Reply> = self
            .learned()?
            .into_iter()
            .filter(|reply| reply.times.is_some_and(|times| times >= OFTEN))
            .take(5)
            .collect();
        let (said, providers) = {
            let since = (Timestamp::now() - LATELY).to_string();
            let inner = self.lock();
            (inner.store.said_since(&since, MOST_SAID)?, inner.store.providers()?)
        };
        // Under any of its names a skill is that one.
        let known: HashMap<&str, &str> =
            library.skills.iter().map(|skill| (skill.name.as_str(), skill.id.as_str())).collect();
        let mut used: HashMap<&str, usize> = HashMap::new();
        let meanings: Vec<Option<Meaning>> = phrases.iter().map(|reply| Meaning::of(&reply.words)).collect();
        let mut asked: Vec<BTreeMap<Provider, usize>> = vec![BTreeMap::new(); phrases.len()];
        for body in &said {
            let Body::User { text, to, repeated: false, .. } = body else { continue };
            if let Some((name, _)) = skills::split(text) {
                if let Some((name, _)) = known.get_key_value(name) {
                    *used.entry(name).or_default() += 1;
                }
                continue;
            }
            // Said to several at once it tells nothing about any of them.
            let [to] = to.as_slice() else { continue };
            let Some(provider) = providers.get(to) else { continue };
            let Some(meaning) = Short::of(text).and_then(|short| Meaning::of(&short.words)) else { continue };
            let is_it = |known: &Option<Meaning>| known.as_ref().is_some_and(|known| known.is_like(&meaning));
            if let Some(place) = meanings.iter().position(is_it) {
                *asked[place].entry(*provider).or_default() += 1;
            }
        }
        let mut skills: Vec<Used> = used
            .into_iter()
            .filter(|(name, times)| *times >= OFTEN && !without.contains(&format!("skill {name}")))
            .map(|(name, times)| Used { id: known.get(name).map(|id| (*id).to_owned()), name: name.to_owned(), times })
            .collect();
        skills.sort_by(|one, other| other.times.cmp(&one.times).then_with(|| one.name.cmp(&other.name)));
        skills.truncate(5);
        let asks = phrases.iter().zip(&asked).filter_map(|(reply, by)| {
            let of: usize = by.values().sum();
            let (provider, times) = by.iter().max_by_key(|(_, times)| **times)?;
            // Two thirds, and only where there was a choice.
            let is_told = *times >= OFTEN && of > *times && times * 3 >= of * 2;
            let words = reply.words.clone();
            is_told.then_some(Asks { words, provider: *provider, times: *times, of })
        });
        let asks = asks.filter(|one| !without.contains(&format!("asks {}", one.words))).take(2).collect();
        Ok(Mirror { phrases, asks, skills })
    }

    /// `without`: what stays out. `skills`: theirs take a look at the disk.
    fn write_paper(&self, without: &BTreeSet<Part>, skills: bool) -> Result<(Paper, Parts)> {
        let wants = |part: Part| !without.contains(&part);
        let (phrases, never) = if wants(Part::Phrases) { self.phrases()? } else { Default::default() };
        let mut parts = Parts::new();
        let carried = if skills && wants(Part::Skills) {
            let packed = self.pack_skills()?.into_iter().filter_map(without_keys);
            let good = packed.filter(|skill| is_a_folder(&skill.folder, skill.command) && !skill.programs.is_empty());
            good.map(|skill| put_skill(&mut parts, &skill)).collect::<Result<_>>()?
        } else {
            Vec::new()
        };
        let inner = self.lock();
        let kept = inner.store.settings()?;
        let mut settings: BTreeMap<String, Value> = BTreeMap::new();
        for (part, names) in OF_THE_PERSON.iter().filter(|(part, _)| wants(*part)) {
            for name in *names {
                let value = match (part, *name) {
                    (Part::Clock, _) => Some(json!(clock(&inner.store, kept.get(*name))?)),
                    (Part::Folders, _) => Some(json!(folders(&inner.store, kept.get(*name))?)),
                    (Part::Chats, "usual") => Some(usual(&inner.store, kept.get(*name))?),
                    _ => kept.get(*name).cloned(),
                };
                let is_empty = |value: &Value| {
                    // Everybody has the language of the system at first.
                    let is_no_choice = *name == language::SETTING && value == language::SYSTEM;
                    is_no_choice || value.is_null() || value.as_array().is_some_and(Vec::is_empty)
                };
                // An empty set of one's own phrases is a choice as well.
                if let Some(value) = value.filter(|value| *name == "bubbles" || !is_empty(value)) {
                    settings.insert((*name).to_owned(), value);
                }
            }
        }
        let own = inner.store.roles()?.into_iter().map(|role| played(&role));
        let own = own.filter(|role| !is_a_first_one(role) && !keys::has_a_key(&role.words)).collect();
        let paper = Paper {
            gorynych: FORMAT,
            app: env!("CARGO_PKG_VERSION").to_owned(),
            at: store::now(),
            settings,
            phrases: phrases.into_iter().take(MOST_PHRASES).collect(),
            never,
            roles: if wants(Part::Roles) { own } else { Vec::new() },
            skills: carried,
        };
        Ok((paper, parts))
    }

    /// The whole file, with a signature by which this Gorynych knows it again.
    pub fn profile_file(&self, without: &BTreeSet<Part>) -> Result<Vec<u8>> {
        let (paper, mut parts) = self.write_paper(without, true)?;
        parts.insert(PAPER.to_owned(), serde_json::to_vec_pretty(&paper)?);
        let signed = signature(&self.profile_key()?, &parts);
        parts.insert(SIGNATURE.to_owned(), signed.into_bytes());
        pack(&parts)
    }

    /// What is in a file, beside what is here. Nothing changes yet.
    pub fn look_into_profile(&self, bytes: &[u8]) -> Result<Inside> {
        let parts = unpack(bytes)?;
        let paper: Paper =
            parts.get(PAPER).and_then(|paper| serde_json::from_slice(paper).ok()).ok_or_else(not_ours)?;
        ensure!(paper.gorynych > 0 && paper.at.parse::<Timestamp>().is_ok(), not_ours());
        ensure!(
            paper.gorynych <= FORMAT,
            word!(
                "Этот профиль сделал более новый Горыныч. Обнови приложение, и он откроется",
                "A newer Gorynych has made this profile. Update the app, and it opens"
            )
        );
        let own = parts.get(SIGNATURE).is_some_and(|signed| {
            // Compared in a time that tells nothing: both are of the same length, or it is not ours.
            let ours = self.profile_key().map(|key| signature(&key, &parts)).unwrap_or_default();
            ours.len() == signed.len() && ours.bytes().zip(signed).fold(0, |sum, (one, two)| sum | (one ^ two)) == 0
        });
        let paper = paper.sound();
        let mut room = library::LARGEST_PACKED;
        let skills: Vec<Packed> =
            paper.skills.iter().filter_map(|carried| take_skill(&parts, carried, &mut room)).collect();
        let items = self.compare(&paper, &skills, own)?;
        ensure!(!items.is_empty(), word!("В этом профиле ничего нет", "There is nothing in this profile"));
        let id = Uuid::new_v4().to_string();
        let shown = items.iter().map(|item| (item.part, item.id.clone())).collect();
        let inside = Inside { id: id.clone(), at: paper.at.clone(), own, items };
        let mut waits = self.waits();
        waits.retain(|_, one| one.since.elapsed() < WAITS);
        // The one before it may still be open on another device.
        if waits.len() >= 2
            && let Some(oldest) = waits.iter().max_by_key(|(_, one)| one.since.elapsed()).map(|(id, _)| id.clone())
        {
            waits.remove(&oldest);
        }
        waits.insert(id, Waiting { since: Instant::now(), paper, skills, shown });
        Ok(inside)
    }

    fn compare(&self, paper: &Paper, skills: &[Packed], own: bool) -> Result<Vec<Item>> {
        let (known, never) = self.phrases()?;
        let known: Vec<Meaning> = known.iter().filter_map(|one| Meaning::of(&one.words)).collect();
        let mut compared = Vec::new();
        for skill in skills {
            compared.push(self.compare_skill(skill)?.map(|(_, is_same)| is_same));
        }
        let inner = self.lock();
        let settings = inner.store.settings()?;
        let mut items = Vec::new();
        let mut add = |part, id: &str, how, careful: bool, there: Value, here: Option<Value>| {
            items.push(Item {
                part,
                id: id.to_owned(),
                how,
                careful: careful && !own && how != How::Same,
                there,
                here,
            });
        };
        let how = |is_here: bool| if is_here { How::Same } else { How::New };

        let own_words = strings(settings.get("bubbles"));
        for words in strings(paper.settings.get("bubbles")) {
            add(Part::Phrases, &words, how(own_words.contains(&words)), false, json!({ "own": true }), None);
        }
        for phrase in &paper.phrases {
            let Some(meaning) = Meaning::of(&phrase.words) else { continue };
            let is_here = known.iter().any(|known| known.is_like(&meaning));
            add(Part::Phrases, &phrase.words, how(is_here), false, json!({ "sign": phrase.sign }), None);
        }
        let new = paper.never.iter().filter(|words| !never.contains(words)).count();
        if new > 0 {
            add(Part::Phrases, NEVER, How::New, false, json!({ "count": new }), None);
        }

        let roles = inner.store.roles()?;
        for role in &paper.roles {
            let same = roles.iter().find(|known| known.name == role.name).map(played);
            let how = same.as_ref().map_or(How::New, |same| if same == role { How::Same } else { How::Differs });
            let here = same.filter(|_| how == How::Differs).map(|same| json!(same));
            let mut there = json!(role);
            there["unseen"] = json!(has_unseen(&role.words));
            add(Part::Roles, &role.name, how, true, there, here);
        }

        for (skill, is_same) in skills.iter().zip(compared) {
            let how = is_same.map_or(How::New, |is_same| if is_same { How::Same } else { How::Differs });
            let text = skill.text();
            let shown: String = text.chars().take(LONGEST_SHOWN).collect();
            let files = &skill.steps[0].files;
            let has_unseen = files.iter().any(|(_, bytes, _)| std::str::from_utf8(bytes).is_ok_and(has_unseen));
            let files: Vec<&str> = files.iter().map(|(path, ..)| path.as_str()).collect();
            let there = json!({ "name": skill.name, "description": skill.description, "text": shown, "files": files,
                "cut": shown.len() < text.len(), "unseen": has_unseen, "programs": skill.programs });
            add(Part::Skills, &skill.folder, how, true, there, None);
        }

        let usual_mode = settings.get("mode").and_then(|mode| serde_json::from_value(mode.clone()).ok());
        for (name, value) in paper.settings.iter().filter(|(name, _)| !APART.contains(&name.as_str())) {
            let part = part_of(name).context("a setting of no part")?;
            let here = settings.get(name);
            let how = here.map_or(How::New, |here| if here == value { How::Same } else { How::Differs });
            let mode = serde_json::from_value::<Mode>(value.clone()).ok().filter(|_| name == "mode");
            if name == "mode" && mode.is_none() {
                continue;
            }
            let careful = mode.is_some_and(|mode| asks_less(mode, usual_mode.unwrap_or_default()));
            add(part, name, how, careful, value.clone(), here.filter(|_| how == How::Differs).cloned());
        }

        let here = ideas(settings.get("clockIdeas"));
        for idea in ideas(paper.settings.get("clockIdeas")) {
            add(Part::Clock, &idea.text, how(here.contains(&idea)), false, json!(idea.rule), None);
        }
        let here = strings(settings.get("folderHints"));
        for name in strings(paper.settings.get("folderHints")) {
            add(Part::Folders, &name, how(here.contains(&name)), false, Value::Null, None);
        }
        let here = strings(settings.get("allowed"));
        for name in strings(paper.settings.get("allowed")) {
            add(Part::Allowed, &name, how(here.contains(&name)), true, Value::Null, None);
        }
        Ok(items)
    }

    /// Whether something in this choice opens a door, so that somebody far away has to show a face for it.
    pub fn opens_a_door(&self, take: &Take) -> bool {
        let waits = self.waits();
        let Some(waiting) = waits.get(&take.id) else { return false };
        take.items.iter().any(|(part, id)| match part {
            Part::Skills | Part::Allowed => true,
            Part::Chats => id == "mode",
            Part::Roles => waiting.paper.roles.iter().any(|role| role.name == *id && role.mode.is_some()),
            _ => false,
        })
    }

    /// Takes over what was chosen. How it was is kept, so that all of it can be put back with one press.
    pub fn take_profile(self: &Arc<Self>, take: &Take) -> Result<Taken> {
        let is_closed =
            || word!("Файл уже закрыт. Выбери его ещё раз", "The file is closed by now. Choose it once more");
        ensure!(self.waits().get(&take.id).is_some_and(|one| one.since.elapsed() < WAITS), is_closed());
        // What came the last time is settled with this one. And without room for the way back nothing comes at all.
        self.lock().store.write(|to| to.keep_own(BEFORE, &serde_json::to_vec(&Before::default())?))?;
        let waiting = self.waits().remove(&take.id).with_context(is_closed)?;
        let mut before = Before { taken: Taken { at: store::now(), ..Taken::default() }, ..Before::default() };
        let done = self.take_over(&waiting, take, &mut before);
        before.taken.parts.retain(|_, many| *many > 0);
        // Also when it has broken off in the middle: what has come until then can go again.
        if !before.is_empty()
            && let Err(why) = self.lock().store.write(|to| to.keep_own(BEFORE, &serde_json::to_vec(&before)?))
        {
            // It is all here, and whoever reads that it is not would take the file once more.
            before.taken.problems.push(say!(
                "Вернуть как было уже не получится: {}",
                "It cannot be put back as it was: {}",
                room::in_words(&why)
            ));
        }
        done.map(|()| before.taken)
    }

    fn take_over(self: &Arc<Self>, waiting: &Waiting, take: &Take, before: &mut Before) -> Result<()> {
        let Waiting { paper, skills, shown, .. } = waiting;
        let chosen = take.items.iter().filter(|item| shown.contains(*item));
        let chosen: HashSet<(Part, &str)> = chosen.map(|(part, id)| (*part, id.as_str())).collect();
        let has = |part: Part, id: &str| chosen.contains(&(part, id));
        let count = |before: &mut Before, part: Part| *before.taken.parts.entry(part).or_default() += 1;

        for skill in skills.iter().filter(|skill| has(Part::Skills, &skill.folder)) {
            let last = self.compare_skill(skill)?.map(|(last, _)| last);
            match self.unpack_skill(skill, word!("Из профиля", "From a profile")) {
                Ok((id, now)) => {
                    before.skills.push((id, last, now));
                    count(before, Part::Skills);
                }
                // The disk may say no to one of them, and the others are none the worse for it.
                Err(why) => before.taken.problems.push(format!("{}: {why:#}", skill.name)),
            }
        }

        let kept = self.lock().store.settings()?;
        let mut changes = Map::new();
        for (name, value) in paper.settings.iter().filter(|(name, _)| !APART.contains(&name.as_str())) {
            if let Some(part) = part_of(name).filter(|part| has(*part, name)) {
                changes.insert(name.clone(), value.clone());
                count(before, part);
            }
        }
        // Up to 0.15 a profile knew the usual model only beside whom the person takes most often.
        let knows_minds = kept.contains_key(mind::USUAL) || paper.settings.contains_key(mind::USUAL);
        if has(Part::Chats, "usual") && !knows_minds {
            let usual = paper.settings.get("usual").cloned().unwrap_or_default();
            let usual = serde_json::from_value::<Vec<Usual>>(usual).unwrap_or_default();
            let minds = mind::of_models(usual.into_iter().filter_map(|usual| Some((usual.provider, usual.model?))));
            changes.extend(minds.map(|minds| (mind::USUAL.to_owned(), minds)));
        }
        let mut join = |before: &mut Before, part: Part, name: &str, new: Vec<Value>| {
            if !new.is_empty() {
                before.taken.parts.entry(part).and_modify(|many| *many += new.len()).or_insert(new.len());
                let known = kept.get(name).and_then(Value::as_array).cloned().unwrap_or_default();
                let new = new.into_iter().filter(|one| !known.contains(one));
                changes.insert(name.to_owned(), known.iter().cloned().chain(new).collect());
            }
        };
        for (part, name) in [(Part::Phrases, "bubbles"), (Part::Folders, "folderHints"), (Part::Allowed, "allowed")] {
            let new = strings(paper.settings.get(name)).into_iter().filter(|one| has(part, one));
            join(before, part, name, new.map(Value::from).collect());
        }
        let new = ideas(paper.settings.get("clockIdeas")).into_iter().filter(|idea| has(Part::Clock, &idea.text));
        join(before, Part::Clock, "clockIdeas", new.map(|idea| json!(idea)).collect());
        self.set(&changes)?;
        before.settings = changes
            .iter()
            .map(|(name, value)| (name.clone(), kept.get(name).cloned().unwrap_or_default(), value.clone()))
            .collect();

        let said = paper.phrases.iter().filter(|one| has(Part::Phrases, &one.words)).cloned();
        let never = if has(Part::Phrases, NEVER) { paper.never.clone() } else { Vec::new() };
        let said: Vec<Phrase> = said.collect();
        *before.taken.parts.entry(Part::Phrases).or_default() += said.len();
        (before.phrases, before.never) = self.bring_phrases(said, never)?;

        for role in paper.roles.iter().filter(|role| has(Part::Roles, &role.name)) {
            let known = self.lock().store.roles()?.into_iter().find(|known| known.name == role.name);
            let kept =
                self.keep_role(known.as_ref().map(|known| known.id.as_str()), &role.name, &role.words, role.mode)?;
            before.roles.push((kept.id.clone(), known.as_ref().map(played), played(&kept)));
            count(before, Part::Roles);
        }
        Ok(())
    }

    fn before(&self) -> Result<Option<Before>> {
        let kept = self.lock().store.own(BEFORE)?;
        Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).filter(|before: &Before| !before.is_empty()))
    }

    /// Everything that the last one has brought goes again, as far as the person has not changed it since.
    pub fn put_profile_back(self: &Arc<Self>) -> Result<PutBack> {
        let before = self.before()?.context(word!("Возвращать нечего", "There is nothing to put back"))?;
        let mut done = PutBack::default();
        let mut note = |is_back: bool| if is_back { done.back += 1 } else { done.kept += 1 };

        let kept = self.lock().store.settings()?;
        let mut changes = Map::new();
        for (name, was, now) in &before.settings {
            let is_as_it_came = kept.get(name) == Some(now);
            if is_as_it_came {
                changes.insert(name.clone(), was.clone());
            }
            note(is_as_it_came);
        }
        self.set(&changes)?;
        self.drop_phrases(&before.phrases, &before.never)?;
        before.phrases.iter().for_each(|_| note(true));

        for (id, was, now) in &before.roles {
            let known = self.lock().store.role(id)?;
            let is_as_it_came = known.as_ref().map(played).as_ref() == Some(now);
            if is_as_it_came {
                match was {
                    Some(was) => drop(self.keep_role(Some(id), &was.name, &was.words, was.mode)?),
                    None => self.drop_role(id)?,
                }
            }
            note(is_as_it_came);
        }
        for (id, was, now) in &before.skills {
            let is_as_it_came = self.newest_of_skill(id)?.as_ref() == Some(now);
            let went = match was {
                _ if !is_as_it_came => Ok(()),
                Some(was) => self.restore_skill(id, was).map(drop),
                None => self.delete_skill(id),
            };
            if let Err(why) = &went {
                note!("a skill stays as it has come: {why:#}");
            }
            note(is_as_it_came && went.is_ok());
        }
        self.lock().store.write(|to| to.forget_own(BEFORE))?;
        Ok(done)
    }
}

/// Under this name stands how many phrases of the file are never to be offered.
const NEVER: &str = " never";

fn is_good_role(role: &Played) -> bool {
    let (name, words) = (role.name.trim(), role.words.trim());
    can_be_said(name) && name.chars().count() <= 40 && !words.is_empty() && words.chars().count() <= 8_000
}

/// What is said by the clock here, and what came along with a profile and was never used.
fn clock(store: &Store, kept: Option<&Value>) -> Result<Vec<Idea>> {
    let mut all: Vec<Idea> = Vec::new();
    let here = store.repeats()?.into_iter().map(|repeat| Idea { text: repeat.text, rule: repeat.rule });
    for idea in here.chain(ideas(kept)) {
        if !all.contains(&idea) {
            all.push(idea);
        }
    }
    Ok(all)
}

/// The names of the folders with context, never where they are.
fn folders(store: &Store, kept: Option<&Value>) -> Result<Vec<String>> {
    let mut paths = store.shared_sources()?;
    paths.extend(store.projects()?.into_iter().flat_map(|project| project.sources));
    let names = paths.iter().filter_map(|path| Some(Path::new(path).file_name()?.to_string_lossy().into_owned()));
    let mut all: Vec<String> = Vec::new();
    for name in names.chain(strings(kept)) {
        if !all.contains(&name) {
            all.push(name);
        }
    }
    Ok(all)
}

/// Whom the person takes most often, and with which model.
fn usual(store: &Store, kept: Option<&Value>) -> Result<Value> {
    let since = (Timestamp::now() - LATELY).to_string();
    let lately: HashSet<String> =
        store.chats()?.into_iter().filter(|chat| chat.updated >= since).map(|chat| chat.id).collect();
    let mut taken: BTreeMap<Provider, HashMap<Option<String>, usize>> = BTreeMap::new();
    for member in store.everyone()?.into_iter().filter(|member| lately.contains(&member.chat)) {
        *taken.entry(member.account.provider).or_default().entry(member.model).or_default() += 1;
    }
    let most = |models: &HashMap<Option<String>, usize>| {
        models.iter().max_by_key(|(model, times)| (**times, (*model).clone())).and_then(|(model, _)| model.clone())
    };
    let mut all: Vec<(usize, Usual)> = taken
        .iter()
        .map(|(provider, models)| (models.values().sum(), Usual { provider: *provider, model: most(models) }))
        .collect();
    all.sort_by_key(|(times, _)| std::cmp::Reverse(*times));
    // Whoever was tried once is not usual.
    let whole: usize = all.iter().map(|(times, _)| times).sum();
    all.retain(|(times, _)| times * 5 >= whole);
    let all: Vec<Usual> = all.into_iter().map(|(_, usual)| usual).collect();
    Ok(if all.is_empty() { kept.cloned().unwrap_or_default() } else { json!(all) })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whoever adds a setting says here whether it goes along with the person or stays with this Mac.
    #[test]
    fn every_setting_belongs_to_the_person_or_to_the_mac() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let known: HashSet<&str> =
            OF_THE_PERSON.iter().flat_map(|(_, names)| names.iter()).chain(OF_THIS_MAC).copied().collect();
        let mut files = vec![root.join("web/src"), root.join("crates/core/src"), root.join("apps")];
        let (mut seen, mut unknown) = (0, BTreeSet::new());
        while let Some(path) = files.pop() {
            if path.is_dir() {
                files.extend(std::fs::read_dir(path).unwrap().flatten().map(|entry| entry.path()));
                continue;
            }
            let name = path.to_string_lossy().into_owned();
            if ![".ts", ".tsx", ".rs"].iter().any(|end| name.ends_with(end)) || name.contains(".test.") {
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap();
            for setting in settings_in(source.split("\n#[cfg(test)]\n").next().unwrap()) {
                seen += 1;
                if !known.contains(setting.as_str()) {
                    unknown.insert(format!("{setting} in {name}"));
                }
            }
        }
        assert!(seen > 60, "only {seen} were found, so this test does not see them any more");
        assert!(unknown.is_empty(), "does it belong to the person or to this Mac? {unknown:#?}");
    }

    /// The names that a source reads or writes, also those that stand behind a constant of the same file.
    fn settings_in(source: &str) -> Vec<String> {
        let word = |text: &str| {
            text.chars().take_while(|letter| letter.is_ascii_alphanumeric() || *letter == '_').collect::<String>()
        };
        let constant = |name: &str| {
            let place = [format!("const {name} = \""), format!("const {name}: &str = \"")];
            place.iter().find_map(|begin| Some(word(&source[source.find(begin)? + begin.len()..])))
        };
        let mut found = Vec::new();
        for call in ["useSetting(", "setting(", "setSettings({ ", "setSettings({ ["] {
            for (place, _) in source.match_indices(call) {
                let rest = &source[place + call.len()..];
                let name = match rest.strip_prefix('"') {
                    Some(rest) => Some(word(rest)),
                    None if call.starts_with("setSettings({ ") && !rest.starts_with('[') && !call.ends_with('[') => {
                        Some(word(rest))
                    }
                    None => constant(&word(rest)),
                };
                found.extend(name.filter(|name| !name.is_empty() && name != "name"));
            }
        }
        found
    }
}
