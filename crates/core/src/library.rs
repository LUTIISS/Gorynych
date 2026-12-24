//! The library of skills: every skill of the person and of the projects, and every version it has had. Skills are changed by
//! many hands, by the person here, by agents, in an editor, so the core looks at them every few minutes and keeps what it
//! finds. The skills themselves stay where the programs read them. The versions lie in a file of their own beside the chats.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result, bail, ensure};
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use similar::{ChangeTag, TextDiff, TextDiffConfig};

use crate::core::Core;
use crate::model::Push;
use crate::provider::Provider;
use crate::{search, skills};

const EVERY: Duration = Duration::from_secs(3 * 60);
const MAIN: &str = "SKILL.md";
const LONGEST_TEXT: usize = 400_000;
/// A skill is words, and maybe small scripts and pictures. What is larger, or was only built from them, is not kept.
const LARGEST_FILE: u64 = 2 * 1024 * 1024;
const MOST_FILES: usize = 1000;
const BUILT: &[&str] = &["node_modules", ".venv", "__pycache__", ".DS_Store"];
/// It has a history of its own.
const REPOSITORY: &str = ".git";

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub skills: Vec<Kept>,
    /// Since when versions are kept.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kept_since: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// The first one is the main one. Empty when it is gone.
    pub places: Vec<Place>,
    /// Some of the places have other files than the main one.
    pub apart: bool,
    pub changed_at: String,
    pub versions: u32,
    pub files: usize,
    /// A skill in one file, as the commands of Claude Code are.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub command: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub gone: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Place {
    pub path: String,
    pub programs: Vec<Provider>,
    pub same: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Version {
    pub id: String,
    pub at: String,
    pub by: By,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// It is of this copy and not of the main one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    pub added: u32,
    pub removed: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum By {
    /// The person, here.
    You,
    /// An agent, an editor, a terminal.
    Outside,
    Restore,
    /// How it was when the library saw it for the first time.
    First,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct KeptFile {
    pub path: String,
    pub size: usize,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Opened {
    pub skill: Kept,
    pub text: String,
    pub files: Vec<KeptFile>,
    pub version: String,
    pub versions: Vec<Version>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct OldVersion {
    pub version: Version,
    pub text: String,
    /// Against the one before, as `git diff` shows it.
    pub changes: String,
}

#[derive(Debug, Deserialize)]
pub struct Save {
    pub text: String,
    /// The version that the page has shown.
    pub was: String,
    pub note: Option<String>,
    /// Only here, when the places are apart.
    pub place: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NewSkill {
    pub name: String,
    pub description: String,
    pub text: Option<String>,
    pub programs: Vec<Provider>,
}

/// The skill is not any more what the page has shown.
#[derive(Debug)]
pub struct Changed;

impl std::fmt::Display for Changed {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str("Скилл изменился, пока ты его правил")
    }
}

impl std::error::Error for Changed {}

// The shelves: folders in which the programs look

struct Shelf {
    folder: PathBuf,
    programs: BTreeSet<Provider>,
    of_commands: bool,
}

fn shelves_of_the_person(home: &Path) -> Vec<Shelf> {
    use Provider::{Antigravity, Claude, Codex};
    let shelf = |folder: &str, programs: &[Provider], of_commands| Shelf {
        folder: home.join(folder),
        programs: programs.iter().copied().collect(),
        of_commands,
    };
    let mut shelves = vec![
        shelf(".claude/skills", &[Claude], false),
        // The folder that several makers have agreed on. Claude Code does not read it.
        shelf(".agents/skills", &[Codex, Antigravity], false),
        shelf(".codex/skills", &[Codex], false),
        shelf(".gemini/config/skills", &[Antigravity], false),
        shelf(".claude/commands", &[Claude], true),
        shelf(".codex/prompts", &[Codex], true),
    ];
    // Antigravity can be told to read more folders, often that of Claude.
    let more = std::fs::read(home.join(".gemini/config/skills.json")).ok();
    let more: Value = more.and_then(|more| serde_json::from_slice(&more).ok()).unwrap_or_default();
    let more = more["entries"].as_array().into_iter().flatten().filter_map(|entry| entry["path"].as_str());
    let more = more.map(|path| path.strip_prefix("~/").map_or(PathBuf::from(path), |inside| home.join(inside)));
    shelves.extend(more.filter(|folder| folder.is_absolute()).map(|folder| Shelf {
        folder,
        programs: BTreeSet::from([Antigravity]),
        of_commands: false,
    }));
    merged(shelves)
}

fn shelves_of_a_project(folder: &Path) -> Vec<Shelf> {
    use Provider::{Antigravity, Claude, Codex};
    let shelf = |name: &str, programs: &[Provider], of_commands| Shelf {
        folder: folder.join(name),
        programs: programs.iter().copied().collect(),
        of_commands,
    };
    merged(vec![
        shelf(".claude/skills", &[Claude], false),
        shelf(".agents/skills", &[Codex, Antigravity], false),
        shelf(".claude/commands", &[Claude], true),
    ])
}

/// Two ways to one folder are one shelf: some people link them, and what is taken out of one is gone from the other.
fn merged(shelves: Vec<Shelf>) -> Vec<Shelf> {
    let mut known: Vec<(PathBuf, Shelf)> = Vec::new();
    for shelf in shelves {
        let real = shelf.folder.canonicalize().unwrap_or_else(|_| shelf.folder.clone());
        match known.iter_mut().find(|(path, _)| *path == real) {
            Some((_, first)) => first.programs.extend(shelf.programs),
            None => known.push((real, shelf)),
        }
    }
    known.into_iter().map(|(_, shelf)| shelf).collect()
}

/// The shelves on which these programs find a skill, and no others do.
fn shelves_for<'a>(shelves: &'a [Shelf], programs: &[Provider]) -> Result<Vec<&'a Path>> {
    let mut covered: BTreeSet<Provider> = BTreeSet::new();
    let mut chosen = Vec::new();
    for program in programs {
        if covered.contains(program) {
            continue;
        }
        let its = shelves.iter().filter(|shelf| !shelf.of_commands && shelf.programs.contains(program));
        let fit = its.filter(|shelf| shelf.programs.iter().all(|reader| programs.contains(reader)));
        // One place for two programs is better than two places.
        let best = fit.min_by_key(|shelf| Reverse(shelf.programs.len()));
        let best = best.with_context(|| {
            format!(
                "Папку, которую читает {}, у тебя читает и другая программа, выдать скилл только одной нельзя",
                program.title()
            )
        })?;
        covered.extend(best.programs.iter());
        chosen.push(best.folder.as_path());
    }
    Ok(chosen)
}

// What lies on them

/// By their paths inside of the skill.
type Files = BTreeMap<String, Vec<u8>>;

struct Spot {
    /// The folder of the skill, or the file of a command.
    path: PathBuf,
    real: PathBuf,
    /// Links on the shelves that lead here.
    links: Vec<PathBuf>,
    programs: BTreeSet<Provider>,
    files: Files,
    /// When the last of its files was changed.
    changed: SystemTime,
}

struct Found {
    id: String,
    /// The name of its folder or file.
    folder: String,
    project: Option<String>,
    spots: Vec<Spot>,
}

impl Found {
    fn main(&self) -> &Spot {
        &self.spots[0]
    }

    /// The main place and those with the same files.
    fn together(&self) -> impl Iterator<Item = &Spot> {
        self.spots.iter().filter(|spot| spot.files == self.main().files)
    }

    fn is_apart(&self) -> bool {
        self.spots.iter().any(|spot| spot.files != self.main().files)
    }
}

fn is_command(place: &Path) -> bool {
    place.extension().is_some_and(|end| end == "md") && !place.is_dir()
}

/// The file with the words of a skill.
fn words_of(place: &Path) -> PathBuf {
    if is_command(place) { place.to_owned() } else { place.join(MAIN) }
}

/// The files of a skill and when the last one was changed. `None` when there is no skill.
fn read(place: &Path) -> Option<(Files, SystemTime)> {
    let words = words_of(place);
    let mut changed = words.metadata().ok()?.modified().ok()?;
    let mut files = Files::from([(MAIN.to_owned(), small(&words)?)]);
    let mut folders = if is_command(place) { Vec::new() } else { vec![String::new()] };
    while let Some(inside) = folders.pop() {
        for (name, path) in entries(&place.join(&inside)) {
            if files.len() >= MOST_FILES {
                break;
            }
            let own = if inside.is_empty() { name.clone() } else { format!("{inside}/{name}") };
            // A folder behind a link may be anything, and is no part of the skill.
            if path.is_dir() && !path.is_symlink() {
                if name != REPOSITORY && !BUILT.contains(&name.as_str()) {
                    folders.push(own);
                }
            } else if !BUILT.contains(&name.as_str())
                && let Some(bytes) = small(&path)
            {
                changed = path.metadata().and_then(|about| about.modified()).map_or(changed, |at| changed.max(at));
                files.insert(own, bytes);
            }
        }
    }
    Some((files, changed))
}

fn small(file: &Path) -> Option<Vec<u8>> {
    let about = file.metadata().ok()?;
    (about.is_file() && about.len() <= LARGEST_FILE).then(|| std::fs::read(file).ok()).flatten()
}

/// Always in the same order.
fn entries(folder: &Path) -> Vec<(String, PathBuf)> {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut entries: Vec<_> =
        entries.filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path()))).collect();
    entries.sort();
    entries
}

fn id_of(project: Option<&str>, folder: &str) -> String {
    // For a Mac two names that differ only in capitals are one.
    format!("{}:{}", project.unwrap_or("yours"), folder.to_lowercase())
}

fn look_at(shelves: &[Shelf], project: Option<&str>) -> Vec<Found> {
    let mut found: BTreeMap<String, Found> = BTreeMap::new();
    for shelf in shelves {
        for (folder, path) in entries(&shelf.folder) {
            if folder.starts_with('.') || is_command(&path) != shelf.of_commands {
                continue;
            }
            let id = id_of(project, &folder);
            let real = path.canonicalize().unwrap_or_else(|_| path.clone());
            let known = found.get_mut(&id).and_then(|skill| skill.spots.iter_mut().find(|spot| spot.real == real));
            if let Some(spot) = known {
                spot.programs.extend(&shelf.programs);
                // The folder itself stands for the place, not a link to it.
                let is_link = path.is_symlink();
                spot.links.push(if is_link { path } else { std::mem::replace(&mut spot.path, path) });
            } else if let Some((files, changed)) = read(&path) {
                let programs = shelf.programs.clone();
                let project = project.map(str::to_owned);
                let skill = || Found { id: id.clone(), folder, project, spots: Vec::new() };
                let spots = &mut found.entry(id.clone()).or_insert_with(skill).spots;
                spots.push(Spot { path, real, links: Vec::new(), programs, files, changed });
            }
        }
    }
    found.into_values().collect()
}

// Changing what lies there

/// Makes the files there the same as these. What the library does not keep stays as it is.
fn lay_down(files: &Files, there: &Path) -> Result<()> {
    let words = files.get(MAIN).context("Без SKILL.md это не скилл")?;
    if is_command(there) {
        return write(there, words);
    }
    let known = read(there).map(|(files, _)| files).unwrap_or_default();
    let mut written = HashSet::new();
    for (path, bytes) in files {
        let to = there.join(path);
        if known.get(path) != Some(bytes) {
            write(&to, bytes)?;
        }
        written.insert(identity(&to)?);
    }
    for path in known.keys().filter(|path| !files.contains_key(*path)) {
        let old = there.join(path);
        // Two spellings of one name are one file on a Mac.
        if written.contains(&identity(&old)?) {
            continue;
        }
        std::fs::remove_file(&old)?;
        // An empty folder is no part of a skill.
        for folder in old.ancestors().skip(1).take_while(|folder| *folder != there) {
            let _ = std::fs::remove_dir(folder);
        }
    }
    Ok(())
}

fn identity(file: &Path) -> Result<(u64, u64)> {
    let about = file.metadata()?;
    Ok((about.dev(), about.ino()))
}

fn write(file: &Path, bytes: &[u8]) -> Result<()> {
    std::fs::create_dir_all(file.parent().context("a file without a folder")?)?;
    let is_new = !file.exists();
    std::fs::write(file, bytes).with_context(|| format!("Не записалось: {}", file.display()))?;
    if is_new && bytes.starts_with(b"#!") {
        std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o755))?;
    }
    Ok(())
}

fn is_there(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

fn link(to: &Path, from: &Path) -> Result<()> {
    std::fs::create_dir_all(from.parent().context("a place without a folder")?)?;
    if from.is_symlink() {
        std::fs::remove_file(from)?;
    }
    if !is_there(from) {
        symlink(to, from)?;
    }
    Ok(())
}

/// Nobody has a copy of what the library does not keep, so a folder with something like that is not taken away.
fn may_go(place: &Path) -> Result<()> {
    if place.is_symlink() || !place.is_dir() {
        return Ok(());
    }
    let kept = read(place).map(|(files, _)| files).unwrap_or_default();
    let mut folders = vec![String::new()];
    while let Some(inside) = folders.pop() {
        for entry in std::fs::read_dir(place.join(&inside))? {
            let name = entry?.file_name().to_string_lossy().into_owned();
            let own = if inside.is_empty() { name.clone() } else { format!("{inside}/{name}") };
            let path = place.join(&own);
            if BUILT.contains(&name.as_str()) || kept.contains_key(&own) {
                continue;
            }
            if name == REPOSITORY || !path.is_dir() || path.is_symlink() {
                bail!(
                    "В истории нет файла {}: он большой, это ссылка или git-репозиторий. Такую папку убери сам",
                    path.display()
                );
            }
            folders.push(own);
        }
    }
    Ok(())
}

fn take_away(place: &Path) -> Result<()> {
    if place.is_dir() && !place.is_symlink() {
        may_go(place)?;
        std::fs::remove_dir_all(place)?;
    } else if is_there(place) {
        std::fs::remove_file(place)?;
    }
    Ok(())
}

// The versions

const VERSION: i64 = 1;
const TABLES: &str = "
CREATE TABLE skill(id TEXT PRIMARY KEY, folder TEXT NOT NULL, project TEXT, spots TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE version(id INTEGER PRIMARY KEY AUTOINCREMENT, skill TEXT NOT NULL, place TEXT, at TEXT NOT NULL, kept TEXT NOT NULL,
    by TEXT NOT NULL, note TEXT, added INTEGER NOT NULL, removed INTEGER NOT NULL);
CREATE INDEX version_skill ON version(skill, id);
CREATE TABLE file(version INTEGER NOT NULL, path TEXT NOT NULL, sum BLOB NOT NULL, PRIMARY KEY(version, path)) WITHOUT ROWID;
CREATE TABLE piece(sum BLOB PRIMARY KEY, bytes BLOB NOT NULL) WITHOUT ROWID;
";

pub(crate) struct Archive {
    db: Connection,
}

/// What is remembered about a skill, also when it is gone.
struct Card {
    id: String,
    folder: String,
    project: Option<String>,
    spots: Vec<Remembered>,
    gone: bool,
}

/// Where it was seen last, so that it can come back there.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Remembered {
    path: PathBuf,
    /// The place was a link, and this is where it led.
    to: Option<PathBuf>,
    links: Vec<PathBuf>,
}

struct Change<'a> {
    by: By,
    note: Option<&'a str>,
    /// When it was made. Not later than now, and not before the last one.
    at: SystemTime,
}

fn stamp(at: SystemTime) -> String {
    let at = jiff::Timestamp::try_from(at).unwrap_or_else(|_| jiff::Timestamp::now());
    at.round(jiff::Unit::Millisecond).unwrap_or(at).to_string()
}

fn sum_of(bytes: &[u8]) -> Vec<u8> {
    Sha256::digest(bytes).to_vec()
}

fn version(row: &Row) -> rusqlite::Result<Version> {
    let by: String = row.get(3)?;
    Ok(Version {
        id: row.get::<_, i64>(0)?.to_string(),
        place: row.get(1)?,
        at: row.get(2)?,
        by: serde_json::from_value(by.into()).unwrap_or(By::Outside),
        note: row.get(4)?,
        added: row.get(5)?,
        removed: row.get(6)?,
    })
}

const VERSIONS: &str = "SELECT id, place, at, by, note, added, removed FROM version";

impl Archive {
    fn open(data: &Path) -> Result<Self> {
        let db = Connection::open(data.join("library.db")).context("Не открылась история скиллов")?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        let known: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        ensure!(known <= VERSION, "Историю скиллов вёл более новый Fugue. Обнови приложение");
        if known < VERSION {
            let change = db.unchecked_transaction()?;
            change.execute_batch(TABLES)?;
            change.pragma_update(None, "user_version", VERSION)?;
            change.commit()?;
        }
        Ok(Self { db })
    }

    fn cards(&self) -> Result<Vec<Card>> {
        let mut query = self.db.prepare_cached("SELECT id, folder, project, spots, gone FROM skill ORDER BY id")?;
        let cards = query.query_map([], |row| {
            let spots: String = row.get(3)?;
            Ok(Card {
                id: row.get(0)?,
                folder: row.get(1)?,
                project: row.get(2)?,
                spots: serde_json::from_str(&spots).unwrap_or_default(),
                gone: row.get(4)?,
            })
        })?;
        Ok(cards.collect::<rusqlite::Result<_>>()?)
    }

    fn card(&self, id: &str) -> Result<Card> {
        self.cards()?.into_iter().find(|card| card.id == id).context("Такого скилла нет")
    }

    /// Gives true when something about it is new.
    fn place(&self, skill: &Found) -> Result<bool> {
        let remembered = |spot: &Spot| Remembered {
            path: spot.path.clone(),
            to: spot.path.is_symlink().then(|| spot.real.clone()),
            links: spot.links.clone(),
        };
        let spots = serde_json::to_string(&skill.spots.iter().map(remembered).collect::<Vec<_>>())?;
        let sql = "INSERT INTO skill(id, folder, project, spots) VALUES(?1, ?2, ?3, ?4)
            ON CONFLICT(id) DO UPDATE SET folder = ?2, spots = ?4, gone = 0 WHERE gone OR folder <> ?2 OR spots <> ?4";
        Ok(self.db.execute(sql, params![skill.id, skill.folder, skill.project, spots])? > 0)
    }

    fn lose(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE skill SET gone = 1 WHERE id = ?", [id])?;
        Ok(())
    }

    /// The newest first, all or only those of the main place or of one copy.
    fn versions(&self, id: &str) -> Result<Vec<Version>> {
        let mut query = self.db.prepare_cached(&format!("{VERSIONS} WHERE skill = ? ORDER BY id DESC"))?;
        Ok(query.query_map([id], version)?.collect::<rusqlite::Result<_>>()?)
    }

    /// The newest one of a place, up to `until`. `None` for the place is the main one.
    fn last(&self, id: &str, place: Option<&str>, until: i64) -> Result<Option<i64>> {
        let sql = "SELECT max(id) FROM version WHERE skill = ? AND place IS ? AND id < ?";
        Ok(self.db.query_row(sql, params![id, place, until], |row| row.get(0))?)
    }

    fn files(&self, version: i64) -> Result<Files> {
        let sql = "SELECT path, bytes FROM file JOIN piece USING(sum) WHERE version = ? ORDER BY path";
        let mut query = self.db.prepare_cached(sql)?;
        Ok(query.query_map([version], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<rusqlite::Result<_>>()?)
    }

    fn sums(&self, version: i64) -> Result<BTreeMap<String, Vec<u8>>> {
        let mut query = self.db.prepare_cached("SELECT path, sum FROM file WHERE version = ?")?;
        Ok(query.query_map([version], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<rusqlite::Result<_>>()?)
    }

    /// Writes it down as the newest version of this place. Gives false when it is the one already.
    fn keep(&self, id: &str, place: Option<&str>, files: &Files, change: &Change) -> Result<bool> {
        let sums: BTreeMap<String, Vec<u8>> = files.iter().map(|(path, bytes)| (path.clone(), sum_of(bytes))).collect();
        // What a copy has when it goes its own way is compared with the main place.
        let last = match self.last(id, place, i64::MAX)? {
            None => self.last(id, None, i64::MAX)?.map(|last| (last, place.is_none())),
            last => last.map(|last| (last, true)),
        };
        if let Some((last, true)) = last
            && self.sums(last)? == sums
        {
            return Ok(false);
        }
        let before = last.map(|(last, _)| self.files(last)).transpose()?.unwrap_or_default();
        let (added, removed) = lines(&before, files);
        let now = SystemTime::now();
        let after = "SELECT coalesce(max(at), '') FROM version WHERE skill = ? AND place IS ?";
        let after: String = self.db.query_row(after, params![id, place], |row| row.get(0))?;
        let at = Some(stamp(change.at)).filter(|at| change.at <= now && *at > after).unwrap_or_else(|| stamp(now));
        let by = serde_json::to_value(change.by)?;
        let note = change.note.map(str::trim).filter(|note| !note.is_empty());
        let sql =
            "INSERT INTO version(skill, place, at, kept, by, note, added, removed) VALUES(?, ?, ?, ?, ?, ?, ?, ?)";
        self.db.execute(sql, params![id, place, at, stamp(now), by.as_str(), note, added, removed])?;
        let version = self.db.last_insert_rowid();
        for (path, bytes) in files {
            let sum = &sums[path];
            self.db.execute("INSERT OR IGNORE INTO piece(sum, bytes) VALUES(?, ?)", params![sum, bytes])?;
            self.db.execute("INSERT INTO file(version, path, sum) VALUES(?, ?, ?)", params![version, path, sum])?;
        }
        Ok(true)
    }

    fn since(&self) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT min(kept) FROM version", [], |row| row.get(0))?)
    }

    fn kept(&self, card: &Card, found: Option<&Found>) -> Result<Kept> {
        let sql = "SELECT count(*), coalesce(max(at), ''), coalesce(max(id), 0) FROM version WHERE skill = ?";
        let (versions, changed_at, last): (u32, String, i64) =
            self.db.query_row(sql, [&card.id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let old = if found.is_none() { self.files(last)? } else { Files::new() };
        let files = found.map_or(&old, |skill| &skill.main().files);
        let head = skills::head(&text_of(files));
        let place = |spot: &Spot| Place {
            path: spot.path.to_string_lossy().into_owned(),
            programs: spot.programs.iter().copied().collect(),
            same: spot.files == *files,
        };
        let command = card.spots.first().is_some_and(|spot| is_command(&spot.path));
        let own = if command { card.folder.trim_end_matches(".md") } else { &card.folder };
        Ok(Kept {
            id: card.id.clone(),
            name: head.get("name").map(|name| name.trim()).filter(|name| !name.is_empty()).unwrap_or(own).to_owned(),
            description: head.get("description").cloned().unwrap_or_default(),
            project_id: card.project.clone(),
            places: found.map(|skill| skill.spots.iter().map(place).collect()).unwrap_or_default(),
            apart: found.is_some_and(Found::is_apart),
            changed_at,
            versions,
            files: files.len(),
            command,
            gone: found.is_none(),
        })
    }
}

fn text_of(files: &Files) -> String {
    files.get(MAIN).map(|bytes| String::from_utf8_lossy(bytes).into_owned()).unwrap_or_default()
}

/// `None` for a picture and the like.
fn as_text(bytes: Option<&Vec<u8>>) -> Option<&str> {
    let bytes = bytes.map(Vec::as_slice).unwrap_or_default();
    std::str::from_utf8(bytes).ok().filter(|text| !text.contains('\0'))
}

fn compared<'a>(old: &'a str, new: &'a str) -> TextDiff<'a, 'a, str> {
    TextDiffConfig::default().timeout(Duration::from_millis(500)).diff_lines(old, new)
}

/// The files that are not the same in both, the words of the skill first.
fn changed<'a>(before: &'a Files, now: &'a Files) -> Vec<&'a String> {
    let all: BTreeSet<&String> = before.keys().chain(now.keys()).collect();
    let mut changed: Vec<&String> = all.into_iter().filter(|path| before.get(*path) != now.get(*path)).collect();
    changed.sort_by_key(|path| *path != MAIN);
    changed
}

/// How many were added and removed.
fn lines(before: &Files, now: &Files) -> (u32, u32) {
    let mut sum = (0, 0);
    for path in changed(before, now) {
        if let (Some(old), Some(new)) = (as_text(before.get(path)), as_text(now.get(path))) {
            for change in compared(old, new).iter_all_changes() {
                sum.0 += u32::from(change.tag() == ChangeTag::Insert);
                sum.1 += u32::from(change.tag() == ChangeTag::Delete);
            }
        }
    }
    sum
}

fn difference(before: &Files, now: &Files) -> String {
    let mut all = String::new();
    for path in changed(before, now) {
        let name = |side: &str, files: &Files| {
            if files.contains_key(path) { format!("{side}/{path}") } else { "/dev/null".to_owned() }
        };
        let (from, to) = (name("a", before), name("b", now));
        all.push_str(&format!("diff --git a/{path} b/{path}\n"));
        match (as_text(before.get(path)), as_text(now.get(path))) {
            (Some(old), Some(new)) => {
                all.push_str(&compared(old, new).unified_diff().context_radius(3).header(&from, &to).to_string());
            }
            _ => all.push_str(&format!("Binary files {from} and {to} differ\n")),
        }
    }
    all
}

// The library

/// Whose change is about to be seen at this skill. All others come from outside.
type Mine<'a> = Option<(&'a str, By, Option<&'a str>)>;

impl Core {
    /// Looks at the skills again and again, so that no version is lost whoever changes them.
    pub fn watch_skills(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            loop {
                let Some(now) = core.upgrade() else { return };
                let look = move || now.at_the_shelves(|archive| now.look_at_skills(archive, None).map(drop));
                if let Ok(Err(problem)) = tokio::task::spawn_blocking(look).await {
                    eprintln!("the skills were not looked at: {problem:#}");
                }
                tokio::time::sleep(EVERY).await;
            }
        });
    }

    /// One piece of work at a time, and either all of its versions are kept or none.
    fn at_the_shelves<T>(&self, work: impl FnOnce(&Archive) -> Result<T>) -> Result<T> {
        let mut kept = self.shelves.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let archive = match &mut *kept {
            Some(archive) => archive,
            empty => empty.insert(Archive::open(self.data())?),
        };
        work(archive)
    }

    /// Everything as it is now, with a version for whatever has changed since the last look.
    fn look_at_skills(&self, archive: &Archive, mine: Mine) -> Result<Vec<Found>> {
        let mut found = look_at(&shelves_of_the_person(self.home()), None);
        let mut seen = HashSet::from([None]);
        for project in self.lock().store.projects()? {
            let folder = Path::new(&project.path);
            // The home folder as a project has the same shelves. A folder on a disk that is not there has not lost anything.
            if folder != self.home() && folder.is_dir() {
                found.extend(look_at(&shelves_of_a_project(folder), Some(&project.id)));
                seen.insert(Some(project.id));
            }
        }
        let all = archive.db.unchecked_transaction()?;
        let mut is_new = false;
        for skill in &found {
            is_new |= archive.place(skill)?;
            let mine = mine.filter(|(id, _, _)| *id == skill.id);
            let is_known = archive.last(&skill.id, None, i64::MAX)?.is_some();
            let usual = if is_known { By::Outside } else { By::First };
            for (n, spot) in skill.spots.iter().enumerate() {
                // A copy has a history of its own only for as long as it goes its own way.
                if n > 0 && spot.files == skill.main().files {
                    continue;
                }
                let path = spot.path.to_string_lossy();
                let place = (n > 0).then_some(&*path);
                let (by, note) = mine.map_or((usual, None), |(_, by, note)| (by, note));
                let at = if mine.is_some() { SystemTime::now() } else { spot.changed };
                is_new |= archive.keep(&skill.id, place, &spot.files, &Change { by, note, at })?;
            }
        }
        let there: HashSet<&str> = found.iter().map(|skill| skill.id.as_str()).collect();
        for card in archive.cards()? {
            if !card.gone && seen.contains(&card.project) && !there.contains(card.id.as_str()) {
                archive.lose(&card.id)?;
                is_new = true;
            }
        }
        all.commit()?;
        if is_new {
            self.send(Push::Library {});
        }
        Ok(found)
    }

    pub fn library(&self) -> Result<Library> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            // Neither those of a project that was taken out, nor those of one whose folder is away for now.
            let projects = self.lock().store.projects()?.into_iter();
            let projects: HashSet<String> =
                projects.filter(|one| Path::new(&one.path).is_dir()).map(|one| one.id).collect();
            let mut skills = Vec::new();
            for card in archive.cards()? {
                if card.project.as_ref().is_none_or(|project| projects.contains(project)) {
                    skills.push(archive.kept(&card, found.iter().find(|skill| skill.id == card.id))?);
                }
            }
            skills.sort_by_cached_key(|skill| (search::fold(&skill.name), skill.id.clone()));
            Ok(Library { skills, kept_since: archive.since()? })
        })
    }

    /// `place`: one of its places when they are apart, otherwise the main one.
    pub fn open_skill(&self, id: &str, place: Option<&str>) -> Result<Opened> {
        self.at_the_shelves(|archive| opened(archive, &self.look_at_skills(archive, None)?, id, place))
    }

    pub fn old_skill(&self, id: &str, version: &str) -> Result<OldVersion> {
        self.at_the_shelves(|archive| {
            let (version, files) = of(archive, id, version)?;
            let number: i64 = version.id.parse()?;
            let before = match archive.last(id, version.place.as_deref(), number)? {
                None => archive.last(id, None, number)?,
                before => before,
            };
            let before = before.map(|before| archive.files(before)).transpose()?.unwrap_or_default();
            Ok(OldVersion { text: text_of(&files), changes: difference(&before, &files), version })
        })
    }

    pub fn save_skill(&self, id: &str, save: &Save) -> Result<Opened> {
        ensure!(save.text.len() <= LONGEST_TEXT, "Для скилла это слишком длинно");
        ensure!(!save.text.trim().is_empty(), "Пустой скилл ни к чему. Его можно удалить");
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            let spot = spot(skill, save.place.as_deref())?;
            let place = (spot.files != skill.main().files).then(|| spot.path.to_string_lossy());
            if archive.last(id, place.as_deref(), i64::MAX)?.is_none_or(|last| last.to_string() != save.was) {
                return Err(Changed.into());
            }
            for one in skill.spots.iter().filter(|one| one.files == spot.files) {
                write(&words_of(&one.path), save.text.as_bytes())?;
            }
            let found = self.look_at_skills(archive, Some((id, By::You, save.note.as_deref())))?;
            opened(archive, &found, id, save.place.as_deref())
        })
    }

    pub fn restore_skill(&self, id: &str, version: &str) -> Result<Opened> {
        self.at_the_shelves(|archive| {
            let (version, files) = of(archive, id, version)?;
            let card = archive.card(id)?;
            let mut found = self.look_at_skills(archive, None)?;
            if the(&found, id).is_err() {
                if let Some(project) = &card.project {
                    let project = self.lock().store.projects()?.into_iter().find(|one| one.id == *project);
                    ensure!(
                        project.is_some_and(|one| Path::new(&one.path).is_dir()),
                        "Проекта, в котором он лежал, нет"
                    );
                }
                // A link to a folder somewhere else comes back as a link. What lies there now becomes a version first.
                let led = |spot: &&Remembered| spot.to.as_ref().is_some_and(|to| words_of(to).is_file());
                for spot in card.spots.iter().filter(led) {
                    link(spot.to.as_deref().unwrap_or(&spot.path), &spot.path)?;
                }
                found = self.look_at_skills(archive, None)?;
            }
            match the(&found, id) {
                Ok(skill) => skill.together().try_for_each(|spot| lay_down(&files, &spot.path))?,
                Err(_) => {
                    for spot in &card.spots {
                        lay_down(&files, &spot.path)?;
                        spot.links.iter().try_for_each(|other| link(&spot.path, other))?;
                    }
                }
            }
            let found = self.look_at_skills(archive, Some((id, By::Restore, Some(&version.at))))?;
            opened(archive, &found, id, None)
        })
    }

    /// All places get the files of one of them. What the others had is a version already.
    pub fn join_skill(&self, id: &str, place: &str) -> Result<Opened> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            let files = &spot(skill, Some(place))?.files;
            for other in skill.spots.iter().filter(|other| other.files != *files) {
                lay_down(files, &other.path)?;
            }
            let found = self.look_at_skills(archive, Some((id, By::You, None)))?;
            opened(archive, &found, id, None)
        })
    }

    pub fn new_skill(&self, new: &NewSkill) -> Result<Opened> {
        let name = new.name.trim();
        let is_good =
            skills::is_a_name(name) && !name.contains(':') && !name.starts_with('.') && !name.ends_with(".md");
        ensure!(is_good, "В имени только буквы, цифры, дефис и точка, без пробелов");
        ensure!(!new.programs.is_empty(), "Выбери, какая программа будет знать этот скилл");
        let description = new.description.split_whitespace().collect::<Vec<_>>().join(" ");
        ensure!(!description.is_empty(), "По описанию агент понимает, когда скилл нужен. Напиши его");
        let usual = || format!("---\nname: {name}\ndescription: {}\n---\n\n# {name}\n", quoted(&description));
        let text = new.text.clone().filter(|text| !text.trim().is_empty()).unwrap_or_else(usual);
        ensure!(text.len() <= LONGEST_TEXT, "Для скилла это слишком длинно");
        let id = id_of(None, name);
        self.at_the_shelves(|archive| {
            let shelves = shelves_of_the_person(self.home());
            let is_taken = shelves.iter().any(|shelf| is_there(&shelf.folder.join(name)));
            ensure!(!is_taken, "Скилл с таким именем уже есть");
            let places: Vec<PathBuf> =
                shelves_for(&shelves, &new.programs)?.into_iter().map(|folder| folder.join(name)).collect();
            lay_down(&Files::from([(MAIN.to_owned(), text.clone().into_bytes())]), &places[0])?;
            places[1..].iter().try_for_each(|other| link(&places[0], other))?;
            let found = self.look_at_skills(archive, Some((&id, By::You, None)))?;
            opened(archive, &found, &id, None)
        })
    }

    /// Who knows it. New places are links to the one with the files, so that they cannot go apart.
    pub fn give_skill_to(&self, id: &str, programs: &[Provider]) -> Result<Opened> {
        ensure!(!programs.is_empty(), "Скилл, которого никто не знает, лучше удалить");
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            ensure!(skill.project.is_none(), "Скиллы проекта лежат в нём самом, их раскладывает он");
            ensure!(!is_command(&skill.main().path), "Это команда в одном файле, другие программы таких не читают");
            ensure!(!skill.is_apart(), "Сначала выбери, какая из разошедшихся копий верная");
            let shelves = shelves_of_the_person(self.home());
            let wanted: Vec<PathBuf> =
                shelves_for(&shelves, programs)?.into_iter().map(|folder| folder.join(&skill.folder)).collect();
            let all = shelves.iter().filter(|shelf| !shelf.of_commands).map(|shelf| shelf.folder.join(&skill.folder));
            let leaving: Vec<PathBuf> = all.filter(|place| is_there(place) && !wanted.contains(place)).collect();
            let is_real = |place: &&PathBuf| place.is_dir() && !place.is_symlink();
            let main = wanted.iter().find(is_real);
            // The one that moves takes everything with it. Of the others nothing may be lost.
            let moves = main.is_none().then(|| skill.main().path.clone());
            leaving.iter().filter(|place| Some(*place) != moves.as_ref()).try_for_each(|place| may_go(place))?;
            let main = match main {
                Some(main) => main,
                None => {
                    let first = &wanted[0];
                    std::fs::create_dir_all(first.parent().context("a place without a folder")?)?;
                    if first.is_symlink() {
                        std::fs::remove_file(first)?;
                    }
                    let from = &skill.main().path;
                    if from.is_symlink() {
                        symlink(&skill.main().real, first)?
                    } else {
                        std::fs::rename(from, first)?
                    }
                    first
                }
            };
            wanted.iter().filter(|place| *place != main && !is_real(place)).try_for_each(|place| link(main, place))?;
            leaving.iter().try_for_each(|place| take_away(place))?;
            let found = self.look_at_skills(archive, Some((id, By::You, None)))?;
            opened(archive, &found, id, None)
        })
    }

    /// Taken out of all places. Every version stays, and with them it can be brought back.
    pub fn delete_skill(&self, id: &str) -> Result<()> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            skill.spots.iter().try_for_each(|spot| may_go(&spot.path))?;
            for spot in &skill.spots {
                spot.links.iter().try_for_each(|other| take_away(other))?;
                take_away(&spot.path)?;
            }
            self.look_at_skills(archive, None).map(drop)
        })
    }

    /// Everything as it is now and every version there was, as folders that can be read without the app.
    pub fn library_backup(&self) -> Result<Vec<u8>> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().join("Скиллы");
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let projects = self.lock().store.projects()?;
            for card in archive.cards()? {
                let project = projects.iter().find(|one| Some(&one.id) == card.project.as_ref());
                let of = match (&card.project, project) {
                    (None, _) => PathBuf::from("Мои"),
                    (Some(_), Some(project)) => Path::new("Проекты").join(project.name.replace('/', " ")),
                    // Its project is not here any more.
                    (Some(_), None) => continue,
                };
                if let Some(skill) = found.iter().find(|skill| skill.id == card.id) {
                    lay_down(&skill.main().files, &root.join("Сейчас").join(&of).join(&card.folder))?;
                }
                let mut before: BTreeMap<Option<String>, Files> = BTreeMap::new();
                for version in archive.versions(&card.id)?.into_iter().rev() {
                    let files = archive.files(version.id.parse()?)?;
                    let known = before.get(&version.place).cloned().unwrap_or_default();
                    // Only what this version has changed.
                    let new = files.iter().filter(|(path, bytes)| known.get(*path) != Some(*bytes));
                    let new: Files = new.map(|(path, bytes)| (path.clone(), bytes.clone())).collect();
                    let moment = version.at.split('.').next().unwrap_or_default().replace(':', "-").replace('T', " ");
                    let name = format!("{} {}", moment.trim_end_matches('Z'), version.id);
                    let there = root.join("История").join(&of).join(&card.folder).join(name);
                    new.iter().try_for_each(|(path, bytes)| write(&there.join(path), bytes))?;
                    before.insert(version.place, files);
                }
            }
            std::fs::create_dir_all(&root)?;
            archive.db.execute("VACUUM INTO ?", [root.join("library.db").to_string_lossy()])?;
            Ok(())
        })?;
        let packed = dir.path().join("skills.zip");
        let mut pack = if cfg!(target_os = "macos") {
            let mut pack = std::process::Command::new("/usr/bin/ditto");
            pack.args(["-c", "-k", "--norsrc", "--keepParent"]).arg(&root).arg(&packed);
            pack
        } else {
            let mut pack = std::process::Command::new("zip");
            pack.args(["-q", "-r"]).arg(&packed).arg("Скиллы");
            pack
        };
        let said = pack.current_dir(dir.path()).output()?;
        ensure!(said.status.success(), "Копия не собралась: {}", String::from_utf8_lossy(&said.stderr).trim());
        Ok(std::fs::read(packed)?)
    }
}

fn the<'a>(found: &'a [Found], id: &str) -> Result<&'a Found> {
    found.iter().find(|skill| skill.id == id).context("Такого скилла больше нет")
}

fn spot<'a>(skill: &'a Found, place: Option<&str>) -> Result<&'a Spot> {
    let Some(place) = place else { return Ok(skill.main()) };
    let spot = skill.spots.iter().find(|spot| spot.path.to_string_lossy() == place);
    spot.context("Такого места у этого скилла нет")
}

/// A version of this very skill, with its files.
fn of(archive: &Archive, id: &str, version: &str) -> Result<(Version, Files)> {
    let known = archive.versions(id)?.into_iter().find(|known| known.id == version);
    let known = known.context("Такой версии нет")?;
    let files = archive.files(known.id.parse()?)?;
    Ok((known, files))
}

fn opened(archive: &Archive, found: &[Found], id: &str, place: Option<&str>) -> Result<Opened> {
    let card = archive.card(id)?;
    let skill = found.iter().find(|skill| skill.id == id);
    let versions = archive.versions(id)?;
    let newest = |place: Option<&str>| versions.iter().find(|version| version.place.as_deref() == place);
    let (files, newest) = match skill {
        Some(skill) => {
            let spot = spot(skill, place)?;
            let apart = place.filter(|_| spot.files != skill.main().files);
            (spot.files.clone(), newest(apart))
        }
        None => match versions.first() {
            Some(last) => (archive.files(last.id.parse()?)?, Some(last)),
            None => (Files::new(), None),
        },
    };
    Ok(Opened {
        skill: archive.kept(&card, skill)?,
        text: text_of(&files),
        files: files.iter().map(|(path, bytes)| KeptFile { path: path.clone(), size: bytes.len() }).collect(),
        version: newest.map(|newest| newest.id.clone()).unwrap_or_default(),
        versions,
    })
}

/// A value for the head of the file that means itself, whatever is in it.
fn quoted(text: &str) -> String {
    let is_plain = !text.contains([':', '#', '"', '\'', '\\']) && text.starts_with(char::is_alphanumeric);
    if is_plain { text.to_owned() } else { format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\"")) }
}
