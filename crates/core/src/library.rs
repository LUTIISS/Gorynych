//! The library of skills: every skill of the person and of the projects, and every version it has had. Skills are changed by
//! many hands, by the person here, by agents, in an editor, so the core looks at them every few minutes and keeps what it
//! finds. The skills themselves stay where the programs read them. The versions lie in a file of their own beside the chats.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::io::ErrorKind;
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
use unicode_normalization::UnicodeNormalization as _;

use crate::core::Core;
use crate::model::{Project, Push};
use crate::provider::Provider;
use crate::{note, say, word};
use crate::{search, skills};

const EVERY: Duration = Duration::from_secs(3 * 60);
pub(crate) const MAIN: &str = "SKILL.md";
const LONGEST_TEXT: usize = 400_000;
/// A skill is words, and maybe small scripts and pictures. What is larger, or was only built from them, is not kept.
const LARGEST_FILE: u64 = 2 * 1024 * 1024;
const LARGEST_SKILL: usize = 16 * 1024 * 1024;
/// So much of a file is shown at once. Nobody reads more of it on a page.
const LONGEST_PAGE: usize = 256 * 1024;
const MOST_FILES: usize = 1000;
/// Some skills keep data in their folder, which changes all the time. So much of it is remembered.
const LARGEST_HISTORY: i64 = 64 * 1024 * 1024;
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
    /// The same for the same content.
    pub sum: String,
}

/// One of the files of a skill, to be read.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Page {
    /// Missing when it is no text.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// There is more of it than this.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub cut: bool,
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
        out.write_str(word!("Скилл изменился, пока ты его правил", "The skill changed while you were editing it"))
    }
}

impl std::error::Error for Changed {}

// The shelves: folders in which the programs look

struct Shelf {
    folder: PathBuf,
    programs: BTreeSet<Provider>,
    of_commands: bool,
    /// One of the folders that a program reads by itself. Any other belongs to the person, and a program was only told to
    /// read it: nothing is taken out of it.
    is_usual: bool,
}

fn shelves_of_the_person(home: &Path) -> Vec<Shelf> {
    use Provider::{Antigravity, Claude, Codex};
    let shelf = |folder: &str, programs: &[Provider], of_commands| Shelf {
        folder: home.join(folder),
        programs: programs.iter().copied().collect(),
        of_commands,
        is_usual: true,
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
        is_usual: false,
    }));
    merged(shelves)
}

fn shelves_of_a_project(folder: &Path) -> Vec<Shelf> {
    use Provider::{Antigravity, Claude, Codex};
    let shelf = |name: &str, programs: &[Provider], of_commands| Shelf {
        folder: folder.join(name),
        programs: programs.iter().copied().collect(),
        of_commands,
        is_usual: true,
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

/// The shelves on which these programs find a skill, and no others do. `covered`: those who know it already.
fn shelves_for<'a>(
    shelves: &'a [Shelf],
    programs: &[Provider],
    mut covered: BTreeSet<Provider>,
) -> Result<Vec<&'a Path>> {
    let mut chosen = Vec::new();
    for program in programs {
        if covered.contains(program) {
            continue;
        }
        let usual = shelves.iter().filter(|shelf| shelf.is_usual && !shelf.of_commands);
        let its = usual.filter(|shelf| shelf.programs.contains(program));
        let fit = its.filter(|shelf| shelf.programs.iter().all(|reader| programs.contains(reader)));
        // One place for two programs is better than two places.
        let best = fit.min_by_key(|shelf| Reverse(shelf.programs.len()));
        let best = best.with_context(|| {
            say!(
                "Папку, которую читает {}, у тебя читает и другая программа, выдать скилл только одной нельзя", "The folder that {} reads is also read by another program here, so the skill cannot be given to one of them alone",
                program.title()
            )
        })?;
        covered.extend(best.programs.iter());
        chosen.push(best.folder.as_path());
    }
    Ok(chosen)
}

// What lies on them

/// By their paths inside of the skill, spelled in one way: for a disk of a Mac "й" of one piece and of two is the same.
type Files = BTreeMap<String, Content>;

#[derive(Clone, Debug)]
struct Content {
    bytes: Vec<u8>,
    /// It can be started. Remembered, but to change it is no change of a skill.
    runs: bool,
}

impl PartialEq for Content {
    fn eq(&self, other: &Self) -> bool {
        self.bytes == other.bytes
    }
}

impl From<&str> for Content {
    fn from(text: &str) -> Self {
        Self { bytes: text.as_bytes().to_vec(), runs: false }
    }
}

fn spelled(name: &str) -> String {
    name.nfc().collect()
}

struct Spot {
    /// The folder of the skill, or the file of a command.
    path: PathBuf,
    real: PathBuf,
    /// Links on the shelves that lead here.
    links: Vec<PathBuf>,
    programs: BTreeSet<Provider>,
    is_usual: bool,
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
///
/// A skill may have come from the net, and a link in it may lead to a key of the person. Nothing is read through a link that
/// leaves the skill, and nothing is written through one.
fn read(place: &Path) -> Option<(Files, SystemTime)> {
    let root = place.canonicalize().ok()?;
    let words = words_of(place);
    let mut changed = words.metadata().ok()?.modified().ok()?;
    let main = small(&words).filter(|_| stays_in(&words, &root))?;
    let is_main = |path: &Path| identity(path).is_ok_and(|one| identity(&words).is_ok_and(|main| one == main));
    let mut size = main.bytes.len();
    let mut files = Files::from([(MAIN.to_owned(), main)]);
    let mut folders = if is_command(place) { Vec::new() } else { vec![(String::new(), root.clone())] };
    while let Some((inside, folder)) = folders.pop() {
        for (name, path) in entries(&folder).unwrap_or_default() {
            let own = if inside.is_empty() { name.clone() } else { format!("{inside}/{name}") };
            if BUILT.contains(&name.as_str()) || files.len() >= MOST_FILES {
                continue;
            }
            // A folder behind a link may be anything, and is no part of the skill.
            if path.is_dir() && !path.is_symlink() {
                if name != REPOSITORY {
                    folders.push((own, path));
                }
            } else if stays_in(&path, &root)
                && !is_main(&path)
                && let Some(content) = small(&path)
                && size + content.bytes.len() <= LARGEST_SKILL
            {
                size += content.bytes.len();
                changed = path.metadata().and_then(|about| about.modified()).map_or(changed, |at| changed.max(at));
                files.insert(own, content);
            }
        }
    }
    Some((files, changed))
}

fn stays_in(path: &Path, root: &Path) -> bool {
    !path.is_symlink() || path.canonicalize().is_ok_and(|real| real.starts_with(root))
}

fn small(file: &Path) -> Option<Content> {
    let about = file.metadata().ok()?;
    let is_small = about.is_file() && about.len() <= LARGEST_FILE;
    let bytes = is_small.then(|| std::fs::read(file).ok()).flatten()?;
    Some(Content { bytes, runs: about.permissions().mode() & 0o111 != 0 })
}

/// Always in the same order. The name in our spelling, and the path as it is. `None` when it cannot be known what lies there: the shelf is on
/// a drive that is away, or macOS does not let anybody see it.
fn entries(folder: &Path) -> Option<Vec<(String, PathBuf)>> {
    let leads_nowhere = |path: &Path| path.is_symlink() && !path.exists();
    let entries = match std::fs::read_dir(folder) {
        Ok(entries) => entries,
        // Most of them were never made.
        Err(problem) if problem.kind() == ErrorKind::NotFound && !folder.ancestors().any(leads_nowhere) => {
            return Some(Vec::new());
        }
        Err(_) => return None,
    };
    let mut entries: Vec<_> =
        entries.flatten().filter_map(|entry| Some((spelled(entry.file_name().to_str()?), entry.path()))).collect();
    entries.sort();
    Some(entries)
}

fn id_of(project: Option<&str>, folder: &str) -> String {
    // For a Mac two names that differ only in capitals are one.
    format!("{}:{}", project.unwrap_or("yours"), spelled(folder).to_lowercase())
}

/// Everything that lies on these shelves, and the ids of what lies there and cannot be read.
struct Seen {
    skills: Vec<Found>,
    unread: HashSet<String>,
    /// Every shelf has said what lies on it.
    is_all: bool,
}

/// `project`: its id and its folder. What is only linked into a project from outside is not its own.
fn look_at(shelves: &[Shelf], project: Option<(&str, &Path)>) -> Seen {
    let mut found: BTreeMap<String, Found> = BTreeMap::new();
    let (mut unread, mut is_all) = (HashSet::new(), true);
    let within = project.and_then(|(_, folder)| folder.canonicalize().ok());
    let project = project.map(|(id, _)| id);
    for shelf in shelves {
        let lies_there = entries(&shelf.folder);
        is_all &= lies_there.is_some();
        for (folder, path) in lies_there.unwrap_or_default() {
            if folder.starts_with('.') || is_command(&path) != shelf.of_commands {
                continue;
            }
            let id = id_of(project, &folder);
            let real = path.canonicalize().unwrap_or_else(|_| path.clone());
            if within.as_ref().is_some_and(|within| !real.starts_with(within)) {
                continue;
            }
            let known = found.get_mut(&id).and_then(|skill| skill.spots.iter_mut().find(|spot| spot.real == real));
            if let Some(spot) = known {
                spot.programs.extend(&shelf.programs);
                // The folder itself stands for the place, not a link to it.
                let is_link = path.is_symlink();
                if !is_link {
                    spot.is_usual = shelf.is_usual;
                }
                spot.links.push(if is_link { path } else { std::mem::replace(&mut spot.path, path) });
            } else if let Some((files, changed)) = read(&path) {
                let programs = shelf.programs.clone();
                let project = project.map(str::to_owned);
                let skill = || Found { id: id.clone(), folder, project, spots: Vec::new() };
                let spots = &mut found.entry(id.clone()).or_insert_with(skill).spots;
                let is_usual = shelf.is_usual;
                spots.push(Spot { path, real, links: Vec::new(), programs, is_usual, files, changed });
            } else if is_there(&words_of(&path)) {
                unread.insert(id);
            }
        }
    }
    Seen { skills: found.into_values().collect(), unread, is_all }
}

// Changing what lies there

/// Makes the files there the same as these. What the library does not keep is not touched, and where it is in the way, nothing
/// is: nobody else has it.
fn lay_down(files: &Files, there: &Path) -> Result<()> {
    let words = files.get(MAIN).context(word!("Без SKILL.md это не скилл", "Without SKILL.md it is not a skill"))?;
    if is_command(there) {
        return write(there, words);
    }
    let known = read(there).map(|(files, _)| files).unwrap_or_default();
    let root = there.canonicalize().unwrap_or_else(|_| there.to_owned());
    // The history may have come out of a copy that somebody else has made.
    ensure!(
        files.keys().all(|path| crate::profile::stays_inside(path)),
        word!("Файл этого скилла ведёт за его пределы", "A file of this skill leads out of it")
    );
    let of_it: HashSet<(u64, u64)> = known.keys().filter_map(|path| identity(&root.join(path)).ok()).collect();
    for path in files.keys() {
        is_free(&root, path, &of_it)?;
    }
    let new: Vec<(&String, &Content)> =
        files.iter().filter(|(path, content)| known.get(*path) != Some(*content)).collect();
    // Everything lies ready beside the skill before anything in it changes. A full disk is found out here.
    let shelf = root.parent().context("a skill without a shelf")?;
    std::fs::create_dir_all(shelf)?;
    let desk = tempfile::Builder::new().prefix(".new-").tempdir_in(shelf)?;
    let ready = |n: usize| desk.path().join(n.to_string());
    for (n, (path, content)) in new.iter().enumerate() {
        std::fs::write(ready(n), &content.bytes)
            .with_context(|| say!("Не записалось: {path}", "Could not be written: {path}"))?;
        if content.runs || content.bytes.starts_with(b"#!") {
            std::fs::set_permissions(ready(n), std::fs::Permissions::from_mode(0o755))?;
        }
    }
    for path in known.keys().filter(|path| !files.contains_key(*path)) {
        let old = root.join(path);
        std::fs::remove_file(&old)?;
        // An empty folder is no part of a skill.
        for folder in old.ancestors().skip(1).take_while(|folder| *folder != root) {
            let _ = std::fs::remove_dir(folder);
        }
    }
    for (n, (path, _)) in new.iter().enumerate() {
        let to = root.join(path);
        std::fs::create_dir_all(to.parent().context("a file without a folder")?)?;
        std::fs::rename(ready(n), &to)
            .with_context(|| say!("Не записалось: {}", "Could not be written: {}", to.display()))?;
    }
    Ok(())
}

/// Whether a file can lie there: no link on the way leaves the skill, and what is there now is known to the library.
fn is_free(root: &Path, path: &str, of_it: &HashSet<(u64, u64)>) -> Result<()> {
    let is_known = |at: &Path| identity(at).is_ok_and(|one| of_it.contains(&one));
    let to = root.join(path);
    for step in to.ancestors().take_while(|step| *step != root) {
        ensure!(
            stays_in(step, root),
            say!(
                "Ссылка {} ведёт за пределы скилла, через неё я не пишу",
                "The link {} leads out of the skill, and nothing is written through it",
                step.display()
            )
        );
        let is_in_the_way = is_there(step) && !step.is_dir() && !is_known(step);
        ensure!(
            !is_in_the_way,
            say!(
                "Файла {} нет в истории. Убери его, и попробуй ещё раз",
                "The history does not have the file {}. Take it away and try again",
                step.display()
            )
        );
    }
    // A folder where a file has to be goes only with nothing unknown in it.
    let mut folders = if to.is_dir() { vec![to] } else { Vec::new() };
    while let Some(folder) = folders.pop() {
        let all = entries(&folder);
        // As long as nobody can look into it, it is not known to be empty.
        let all = all.with_context(|| say!("В папку {} не заглянуть", "Nobody can look into {}", folder.display()))?;
        for (_, inside) in all {
            if inside.is_dir() && !inside.is_symlink() {
                folders.push(inside);
            } else {
                ensure!(
                    is_known(&inside),
                    say!(
                        "Файла {} нет в истории. Убери его, и попробуй ещё раз",
                        "The history does not have the file {}. Take it away and try again",
                        inside.display()
                    )
                );
            }
        }
    }
    Ok(())
}

fn identity(file: &Path) -> Result<(u64, u64)> {
    let about = file.metadata()?;
    Ok((about.dev(), about.ino()))
}

/// One file, whole or not at all: it is written beside the old one and then takes its place.
fn write(file: &Path, content: &Content) -> Result<()> {
    // A link stays a link: the file that it leads to gets the words.
    let file = file.canonicalize().unwrap_or_else(|_| file.to_owned());
    let folder = file.parent().context("a file without a folder")?;
    std::fs::create_dir_all(folder)?;
    let words = || say!("Не записалось: {}", "Could not be written: {}", file.display());
    let mut new = tempfile::Builder::new().prefix(".new-").tempfile_in(folder).with_context(words)?;
    std::io::Write::write_all(&mut new, &content.bytes).with_context(words)?;
    let usual = if content.runs { 0o755 } else { 0o644 };
    let mode = file.metadata().map_or(usual, |about| about.permissions().mode() & 0o777);
    new.as_file().set_permissions(std::fs::Permissions::from_mode(mode))?;
    new.persist(&file).with_context(words)?;
    Ok(())
}

fn is_there(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

/// A Mac does not tell "Tidy" from "tidy". Other systems do, and a folder of skills travels between them.
fn is_taken(folder: &Path, name: &str) -> bool {
    let there = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut there = there.map(|entry| entry.file_name().to_string_lossy().to_lowercase());
    is_there(&folder.join(name)) || there.any(|there| there == name.to_lowercase())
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
                bail!(say!(
                    "В истории нет файла {}: он большой, это ссылка или git-репозиторий. Такую папку убери сам",
                    "The history does not have {}: it is large, a link or a git repository. Remove such a folder yourself",
                    path.display()
                ));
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

const VERSION: i64 = 2;
const FIRST: &str = "
CREATE TABLE skill(id TEXT PRIMARY KEY, folder TEXT NOT NULL, project TEXT, spots TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE version(id INTEGER PRIMARY KEY AUTOINCREMENT, skill TEXT NOT NULL, place TEXT, at TEXT NOT NULL, kept TEXT NOT NULL,
    by TEXT NOT NULL, note TEXT, added INTEGER NOT NULL, removed INTEGER NOT NULL);
CREATE INDEX version_skill ON version(skill, id);
CREATE TABLE file(version INTEGER NOT NULL, path TEXT NOT NULL, sum BLOB NOT NULL, PRIMARY KEY(version, path)) WITHOUT ROWID;
CREATE TABLE piece(sum BLOB PRIMARY KEY, bytes BLOB NOT NULL) WITHOUT ROWID;
";
/// Which files can be started.
const SECOND: &str = "ALTER TABLE file ADD COLUMN runs INTEGER NOT NULL DEFAULT 0;";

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
        Self::open_at(&data.join("library.db"))
    }

    fn open_at(file: &Path) -> Result<Self> {
        let db = Connection::open(file)
            .context(word!("Не открылась история скиллов", "The history of skills could not be opened"))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        let known: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        ensure!(
            known <= VERSION,
            word!(
                "Историю скиллов вёл более новый Горыныч. Обнови приложение",
                "The history of skills was kept by a newer Gorynych. Update the app"
            )
        );
        if known < VERSION {
            let change = db.unchecked_transaction()?;
            if known < 1 {
                change.execute_batch(FIRST)?;
            }
            change.execute_batch(SECOND)?;
            change.pragma_update(None, "user_version", VERSION)?;
            change.commit()?;
        }
        Ok(Self { db })
    }

    /// Versions that are only in the other one come before all that are here: whoever begins anew has seen everything later.
    fn join_with(&self, other: &Path) -> Result<()> {
        self.db.execute("ATTACH ? AS other", [other.to_string_lossy()])?;
        let joined = self.db.unchecked_transaction().and_then(|change| {
            change.execute_batch(
                "CREATE TEMP TABLE come AS SELECT id FROM other.version o WHERE NOT EXISTS (
                    SELECT 1 FROM main.version m WHERE m.skill = o.skill AND m.place IS o.place AND m.at = o.at);
                 INSERT OR IGNORE INTO main.skill(id, folder, project, spots, gone) SELECT id, folder, project, spots, 1 FROM other.skill;
                 INSERT OR IGNORE INTO main.piece(sum, bytes) SELECT sum, bytes FROM other.piece;
                 CREATE TEMP TABLE step AS SELECT (SELECT coalesce(max(id), 0) FROM other.version) + 1
                    - (SELECT min(0, coalesce(min(id), 0)) FROM main.version) AS back;
                 INSERT INTO main.version(id, skill, place, at, kept, by, note, added, removed)
                    SELECT id - (SELECT back FROM step), skill, place, at, kept, by, note, added, removed FROM other.version
                    WHERE id IN (SELECT id FROM come);
                 INSERT INTO main.file(version, path, sum, runs) SELECT version - (SELECT back FROM step), path, sum, runs FROM other.file
                    WHERE version IN (SELECT id FROM come);
                 DROP TABLE come; DROP TABLE step;",
            )?;
            change.commit()
        });
        self.db.execute_batch("DETACH other")?;
        Ok(joined?)
    }

    /// Of the remembered places only those on these shelves stay, and no link that led elsewhere.
    fn forget_other_places(&self, shelves: &[Shelf]) -> Result<()> {
        let is_on_a_shelf = |path: &PathBuf| {
            path.file_name().is_some() && shelves.iter().any(|shelf| path.parent() == Some(shelf.folder.as_path()))
        };
        for Card { id, spots, .. } in self.cards()? {
            let spots = spots.into_iter().filter(|spot| is_on_a_shelf(&spot.path)).map(|spot| Remembered {
                path: spot.path,
                to: None,
                links: spot.links.into_iter().filter(is_on_a_shelf).collect(),
            });
            let spots = serde_json::to_string(&spots.collect::<Vec<_>>())?;
            self.db.execute("UPDATE skill SET spots = ? WHERE id = ?", params![spots, id])?;
        }
        Ok(())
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
        self.cards()?
            .into_iter()
            .find(|card| card.id == id)
            .context(word!("Такого скилла нет", "There is no such skill"))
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
        let sql = "SELECT path, bytes, runs FROM file JOIN piece USING(sum) WHERE version = ? ORDER BY path";
        let mut query = self.db.prepare_cached(sql)?;
        let file = |row: &Row| Ok((row.get(0)?, Content { bytes: row.get(1)?, runs: row.get(2)? }));
        Ok(query.query_map([version], file)?.collect::<rusqlite::Result<_>>()?)
    }

    fn sums(&self, version: i64) -> Result<BTreeMap<String, Vec<u8>>> {
        let mut query = self.db.prepare_cached("SELECT path, sum FROM file WHERE version = ?")?;
        Ok(query.query_map([version], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<rusqlite::Result<_>>()?)
    }

    /// Writes it down as the newest version of this place. Gives false when it is the one already.
    fn keep(&self, id: &str, place: Option<&str>, files: &Files, change: &Change) -> Result<bool> {
        let sums: BTreeMap<String, Vec<u8>> =
            files.iter().map(|(path, content)| (path.clone(), sum_of(&content.bytes))).collect();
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
        let mut before = last.map(|(last, _)| last);
        if change.by == By::Outside
            && let Some((last, true)) = last
            && self.is_only_data(last, &sums)?
        {
            before = self.last(id, place, last)?;
            self.forget(last)?;
        }
        let before = before.map(|before| self.files(before)).transpose()?.unwrap_or_default();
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
        for (path, content) in files {
            let sum = &sums[path];
            self.db.execute("INSERT OR IGNORE INTO piece(sum, bytes) VALUES(?, ?)", params![sum, content.bytes])?;
            let sql = "INSERT INTO file(version, path, sum, runs) VALUES(?, ?, ?, ?)";
            self.db.execute(sql, params![version, path, sum, content.runs])?;
        }
        self.thin_out(id)?;
        Ok(true)
    }

    /// Whoever keeps data in a skill changes it all the time. Of such changes one an hour is enough: this new one takes the
    /// place of the last, if that came from outside too, less than an hour ago, and the words were the same.
    fn is_only_data(&self, last: i64, sums: &BTreeMap<String, Vec<u8>>) -> Result<bool> {
        let sql = "SELECT by = 'outside' AND note IS NULL AND kept > ? FROM version WHERE id = ?";
        let hour_ago = stamp(SystemTime::now() - Duration::from_secs(3600));
        let is_recent: bool = self.db.query_row(sql, params![hour_ago, last], |row| row.get(0))?;
        Ok(is_recent && self.sums(last)?.get(MAIN) == sums.get(MAIN))
    }

    fn forget(&self, version: i64) -> Result<()> {
        self.db.execute("DELETE FROM file WHERE version = ?", [version])?;
        self.db.execute("DELETE FROM version WHERE id = ?", [version])?;
        self.db.execute("DELETE FROM piece WHERE sum NOT IN (SELECT sum FROM file)", [])?;
        Ok(())
    }

    /// The oldest changes from outside go when the history of a skill has become too large. What the person has done here stays,
    /// and so do the first version and the newest ones.
    fn thin_out(&self, id: &str) -> Result<()> {
        const NEWEST: usize = 10;
        let size = "SELECT coalesce(sum(length(bytes)), 0) FROM piece WHERE sum IN
            (SELECT sum FROM file JOIN version ON version.id = file.version WHERE skill = ?)";
        while self.db.query_row(size, [id], |row| row.get::<_, i64>(0))? > LARGEST_HISTORY {
            let versions = self.versions(id)?;
            let old = versions.iter().skip(NEWEST).rfind(|version| version.by == By::Outside);
            let Some(old) = old else { break };
            self.forget(old.id.parse()?)?;
        }
        Ok(())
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
            // Not whenever it was not found: it may only not be readable right now.
            gone: card.gone,
        })
    }
}

fn text_of(files: &Files) -> String {
    files.get(MAIN).map(|content| String::from_utf8_lossy(&content.bytes).into_owned()).unwrap_or_default()
}

/// `None` for a picture and the like.
fn as_text(content: Option<&Content>) -> Option<&str> {
    let bytes = content.map(|content| content.bytes.as_slice()).unwrap_or_default();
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
                    note!("the skills were not looked at: {problem:#}");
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
        let Seen { skills: mut found, mut unread, is_all } = look_at(&shelves_of_the_person(self.home()), None);
        // Whose shelves were all seen: only of those anything can be gone.
        let mut seen: HashSet<Option<String>> = is_all.then_some(None).into_iter().collect();
        // Not while the store is held: a disk that sleeps takes seconds to answer, and no chat should wait for it.
        let projects = self.lock().store.projects()?;
        for project in projects {
            let folder = Path::new(&project.path);
            // The home folder as a project has the same shelves. A folder on a disk that is not there has not lost anything.
            if folder != self.home() && folder.is_dir() {
                let its = look_at(&shelves_of_a_project(folder), Some((&project.id, folder)));
                found.extend(its.skills);
                unread.extend(its.unread);
                seen.extend(its.is_all.then_some(Some(project.id)));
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
            let is_there = there.contains(card.id.as_str()) || unread.contains(&card.id);
            if !card.gone && seen.contains(&card.project) && !is_there {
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

    /// One of its files, the words of the skill or what lies beside them.
    pub fn skill_page(&self, id: &str, path: &str, place: Option<&str>) -> Result<Page> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            archive.card(id)?;
            let skill = found.iter().find(|skill| skill.id == id);
            let (files, _) = files_of(archive, skill, &archive.versions(id)?, place)?;
            let content =
                files.get(path).context(word!("Такого файла у скилла уже нет", "The skill no longer has this file"))?;
            let text = as_text(Some(content));
            let shown = text.map(|text| &text[..text.floor_char_boundary(LONGEST_PAGE)]);
            Ok(Page { text: shown.map(str::to_owned), cut: shown != text })
        })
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
        ensure!(
            save.text.len() <= LONGEST_TEXT,
            word!("Для скилла это слишком длинно", "This is too long for a skill")
        );
        ensure!(
            !save.text.trim().is_empty(),
            word!("Пустой скилл ни к чему. Его можно удалить", "An empty skill is of no use. You can delete it")
        );
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            let spot = spot(skill, save.place.as_deref())?;
            let place = (spot.files != skill.main().files).then(|| spot.path.to_string_lossy());
            if archive.last(id, place.as_deref(), i64::MAX)?.is_none_or(|last| last.to_string() != save.was) {
                return Err(Changed.into());
            }
            for one in skill.spots.iter().filter(|one| one.files == spot.files) {
                write(&words_of(&one.path), &save.text.as_str().into())?;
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
                        word!("Проекта, в котором он лежал, нет", "The project it was in is not there")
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
                    ensure!(
                        !card.spots.is_empty(),
                        word!(
                            "Неизвестно, где лежал этот скилл. Скопируй его текст в новый",
                            "Nobody knows where this skill was. Copy its text into a new one"
                        )
                    );
                    for spot in &card.spots {
                        // What it led to is gone as well.
                        if spot.path.is_symlink() && !spot.path.exists() {
                            std::fs::remove_file(&spot.path)?;
                        }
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
        ensure!(
            is_good,
            word!(
                "В имени только буквы, цифры, дефис и точка, без пробелов",
                "A name has only letters, digits, hyphens and dots, no spaces"
            )
        );
        ensure!(
            !new.programs.is_empty(),
            word!("Выбери, какая программа будет знать этот скилл", "Choose which program should know this skill")
        );
        let description = new.description.split_whitespace().collect::<Vec<_>>().join(" ");
        ensure!(
            !description.is_empty(),
            word!(
                "По описанию агент понимает, когда скилл нужен. Напиши его",
                "The description tells an agent when to use the skill. Write one"
            )
        );
        let usual = || format!("---\nname: {name}\ndescription: {}\n---\n\n# {name}\n", quoted(&description));
        let text = new.text.clone().filter(|text| !text.trim().is_empty()).unwrap_or_else(usual);
        ensure!(text.len() <= LONGEST_TEXT, word!("Для скилла это слишком длинно", "This is too long for a skill"));
        let id = id_of(None, name);
        self.at_the_shelves(|archive| {
            let shelves = shelves_of_the_person(self.home());
            let is_taken = shelves.iter().any(|shelf| is_taken(&shelf.folder, name));
            ensure!(!is_taken, word!("Скилл с таким именем уже есть", "There is already a skill with this name"));
            let places: Vec<PathBuf> = shelves_for(&shelves, &new.programs, BTreeSet::new())?
                .into_iter()
                .map(|folder| folder.join(name))
                .collect();
            lay_down(&Files::from([(MAIN.to_owned(), text.as_str().into())]), &places[0])?;
            places[1..].iter().try_for_each(|other| link(&places[0], other))?;
            let found = self.look_at_skills(archive, Some((&id, By::You, None)))?;
            opened(archive, &found, &id, None)
        })
    }

    /// Who knows it. New places are links to the one with the files, so that they cannot go apart.
    pub fn give_skill_to(&self, id: &str, programs: &[Provider]) -> Result<Opened> {
        ensure!(
            !programs.is_empty(),
            word!("Скилл, которого никто не знает, лучше удалить", "A skill that nobody knows is better deleted")
        );
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let skill = the(&found, id)?;
            ensure!(
                skill.project.is_none(),
                word!(
                    "Скиллы проекта лежат в нём самом, их раскладывает он",
                    "The skills of a project are in the project itself, and it decides where"
                )
            );
            ensure!(
                !is_command(&skill.main().path),
                word!(
                    "Это команда в одном файле, другие программы таких не читают",
                    "This is a command in one file, which other programs do not read"
                )
            );
            ensure!(
                !skill.is_apart(),
                word!(
                    "Сначала выбери, какая из разошедшихся копий верная",
                    "The copies are out of sync. Choose the right one first"
                )
            );
            let shelves = shelves_of_the_person(self.home());
            // In a folder of the person it stays, whoever reads that. The others get links to it.
            let mut covered = BTreeSet::new();
            if !skill.main().is_usual {
                let folder = skill.main().path.parent();
                covered = shelves
                    .iter()
                    .filter(|shelf| Some(shelf.folder.as_path()) == folder)
                    .fold(covered, |all, one| all.union(&one.programs).copied().collect());
                if let Some(reader) = covered.iter().find(|reader| !programs.contains(reader)) {
                    bail!(say!(
                        "{} читает твою папку, в которой лежит этот скилл. Так записано в его настройках",
                        "{} reads your folder that this skill is in. Its settings say so",
                        reader.title()
                    ));
                }
            }
            let wanted: Vec<PathBuf> = shelves_for(&shelves, programs, covered)?
                .into_iter()
                .map(|folder| folder.join(&skill.folder))
                .collect();
            let is_real = |place: &&PathBuf| place.is_dir() && !place.is_symlink();
            let real = |place: &Path| place.canonicalize().unwrap_or_else(|_| place.to_owned());
            // Something else may have that name there, or nothing but an empty folder.
            for place in wanted.iter().filter(is_real) {
                let is_of_it = skill.spots.iter().any(|spot| spot.real == real(place));
                if !is_of_it && std::fs::remove_dir(place).is_err() {
                    bail!(say!(
                        "В {} лежит что-то другое. Убери это, и скилл встанет туда",
                        "There is something else in {}. Take it away, and the skill goes there",
                        place.display()
                    ));
                }
            }
            let all = shelves.iter().filter(|shelf| shelf.is_usual && !shelf.of_commands);
            let all = all.map(|shelf| shelf.folder.join(&skill.folder));
            let leaving: Vec<PathBuf> = all.filter(|place| is_there(place) && !wanted.contains(place)).collect();
            let from = &skill.main().path;
            let stays = (!skill.main().is_usual).then_some(from);
            let main = stays.or(wanted.iter().find(is_real));
            // The one that moves takes everything with it. Of the others nothing may be lost.
            let moves = main.is_none().then(|| real(from));
            leaving.iter().filter(|place| Some(real(place)) != moves).try_for_each(|place| may_go(place))?;
            let main = match main {
                Some(main) => main,
                None => {
                    let first = &wanted[0];
                    std::fs::create_dir_all(first.parent().context("a place without a folder")?)?;
                    if first.is_symlink() {
                        std::fs::remove_file(first)?;
                    }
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
            if let Some(spot) = skill.spots.iter().find(|spot| !spot.is_usual) {
                bail!(say!(
                    "Он лежит в твоей папке {}, её я не трогаю. Убери его там сам",
                    "It is in your folder {}, which the app leaves alone. Remove it there yourself",
                    spot.path.display()
                ));
            }
            skill.spots.iter().try_for_each(|spot| may_go(&spot.path))?;
            for spot in &skill.spots {
                spot.links.iter().try_for_each(|other| take_away(other))?;
                take_away(&spot.path)?;
            }
            self.look_at_skills(archive, None).map(drop)
        })
    }

    /// The files of the person's skills as they are now: the folder of the skill, the path inside of it, the bytes.
    pub(crate) fn each_file_of_skills(&self, mut see: impl FnMut(&str, &str, &[u8])) -> Result<()> {
        self.at_the_shelves(|archive| {
            for skill in self.look_at_skills(archive, None)?.iter().filter(|skill| skill.project.is_none()) {
                skill.main().files.iter().for_each(|(path, content)| see(&skill.folder, path, &content.bytes));
            }
            Ok(())
        })
    }

    /// The skills of the person as they lie here now, each with its history (`profile.rs`).
    pub(crate) fn pack_skills(&self) -> Result<Vec<Packed>> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let take = |version: Version| -> Result<(Step, usize)> {
                let files = archive.files(version.id.parse()?)?;
                let size = files.values().map(|content| content.bytes.len()).sum();
                let files = files.into_iter().map(|(path, content)| (path, content.bytes, content.runs)).collect();
                let Version { at, by, note, added, removed, .. } = version;
                Ok((Step { at, by, note, added, removed, files }, size))
            };
            let (mut packed, mut room) = (Vec::new(), LARGEST_PACKED);
            for skill in found.iter().filter(|skill| skill.project.is_none()) {
                let mut versions = archive.versions(&skill.id)?.into_iter().filter(|version| version.place.is_none());
                // The newest one is how it is now.
                let (now, size) = take(versions.next().context("a skill without a version")?)?;
                room = room.checked_sub(size).context(word!(
                    "Скиллы вместе больше 48 МБ, в один файл они не поместятся. Сохрани профиль без них",
                    "Together the skills are larger than 48 MB, too much for one file. Save the profile without them"
                ))?;
                let kept = archive.kept(&archive.card(&skill.id)?, Some(skill))?;
                let programs = kept.places.iter().flat_map(|place| place.programs.iter().copied()).collect();
                let Kept { name, description, command, .. } = kept;
                let folder = skill.folder.clone();
                let steps = vec![now];
                packed.push((
                    Packed { folder, name, description, command, programs, steps },
                    versions.collect::<Vec<_>>(),
                ));
            }
            // And then what they were before, as much of it as there is room for.
            for (skill, older) in &mut packed {
                let mut its_room = LARGEST_PAST.min(room);
                for version in older.drain(..) {
                    let (step, size) = take(version)?;
                    let Some(left) = its_room.checked_sub(size) else { break };
                    (its_room, room) = (left, room - size);
                    skill.steps.push(step);
                }
            }
            Ok(packed.into_iter().map(|(skill, _)| skill).collect())
        })
    }

    /// What lies here under this name: the newest version of it, and whether that has the same files. `None` when there is
    /// no such skill.
    pub(crate) fn compare_skill(&self, packed: &Packed) -> Result<Option<(String, bool)>> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let id = id_of(None, &packed.folder);
            let Ok(skill) = the(&found, &id) else { return Ok(None) };
            let last = archive.last(&id, None, i64::MAX)?.context("a skill without a version")?;
            Ok(Some((last.to_string(), skill.main().files == packed.files())))
        })
    }

    /// Puts it onto the shelves of its programs, or in the place of the one that is here. Its history joins ours. Gives the
    /// id of the skill and its newest version then.
    pub(crate) fn unpack_skill(&self, packed: &Packed, note: &str) -> Result<(String, String)> {
        let id = id_of(None, &packed.folder);
        let files = packed.files();
        let dir = tempfile::tempdir()?;
        let beside = dir.path().join("library.db");
        packed.write_history(&id, &beside)?;
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            // First what needs the most room, and what nobody sees: without any nothing of it lies on a shelf.
            archive.join_with(&beside)?;
            match the(&found, &id) {
                Ok(skill) => skill.together().try_for_each(|spot| lay_down(&files, &spot.path))?,
                Err(_) => {
                    let shelves = shelves_of_the_person(self.home());
                    let places: Vec<PathBuf> = if packed.command {
                        let its = shelves.iter().filter(|shelf| shelf.of_commands);
                        its.filter(|shelf| shelf.programs.iter().any(|one| packed.programs.contains(one)))
                            .map(|shelf| shelf.folder.join(&packed.folder))
                            .collect()
                    } else {
                        let programs: Vec<Provider> = packed.programs.iter().copied().collect();
                        let folders = shelves_for(&shelves, &programs, BTreeSet::new())?;
                        folders.into_iter().map(|folder| folder.join(&packed.folder)).collect()
                    };
                    let first = places.first().context(word!(
                        "Для этого скилла здесь нет программы",
                        "There is no program for this skill here"
                    ))?;
                    lay_down(&files, first)?;
                    places[1..].iter().try_for_each(|other| link(first, other))?;
                }
            }
            self.look_at_skills(archive, Some((&id, By::You, Some(note))))?;
            let last = archive.last(&id, None, i64::MAX)?.context("a skill without a version")?;
            Ok((id, last.to_string()))
        })
    }

    /// The newest version of one that is here.
    pub(crate) fn newest_of_skill(&self, id: &str) -> Result<Option<String>> {
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let is_here = the(&found, id).is_ok();
            Ok(archive.last(id, None, i64::MAX)?.filter(|_| is_here).map(|last| last.to_string()))
        })
    }

    /// The history from a copy joins the one that is here. The skills themselves lie where they lie: whatever is not there any
    /// more is among the deleted ones, and a press brings it back.
    pub(crate) fn take_library_back(&self, copy: &Path) -> Result<()> {
        // Where a skill lay is written there too, and anybody may have made that copy: only the shelves of this Mac are believed.
        let projects = self.lock().store.projects()?;
        let mut shelves = shelves_of_the_person(self.home());
        shelves.extend(projects.iter().flat_map(|project| shelves_of_a_project(Path::new(&project.path))));
        // With the tables of this version.
        Archive::open_at(copy)?.forget_other_places(&shelves)?;
        self.at_the_shelves(|archive| archive.join_with(copy))?;
        self.send(Push::Library {});
        Ok(())
    }

    /// Everything as it is now and every version there was, as folders that can be read without the app.
    pub fn library_backup(&self) -> Result<Vec<u8>> {
        let dir = tempfile::tempdir()?;
        let root = dir.path().join(word!("Скиллы", "Skills"));
        self.at_the_shelves(|archive| {
            let found = self.look_at_skills(archive, None)?;
            let projects = self.lock().store.projects()?;
            // Two projects may have the same name.
            let folder_of = |project: &Project| {
                let namesakes = projects.iter().filter(|one| one.name.to_lowercase() == project.name.to_lowercase());
                let number = namesakes.take_while(|one| one.id != project.id).count() + 1;
                let name = project.name.replace('/', " ");
                Path::new(word!("Проекты", "Projects")).join(if number > 1 { format!("{name} {number}") } else { name })
            };
            for card in archive.cards()? {
                let project = projects.iter().find(|one| Some(&one.id) == card.project.as_ref());
                let of = match (&card.project, project) {
                    (None, _) => PathBuf::from(word!("Мои", "Mine")),
                    (Some(_), Some(project)) => folder_of(project),
                    // Its project is not here any more.
                    (Some(_), None) => continue,
                };
                if let Some(skill) = found.iter().find(|skill| skill.id == card.id) {
                    lay_down(&skill.main().files, &root.join(word!("Сейчас", "Now")).join(&of).join(&card.folder))?;
                }
                let mut before: BTreeMap<Option<String>, Files> = BTreeMap::new();
                for version in archive.versions(&card.id)?.into_iter().rev() {
                    let files = archive.files(version.id.parse()?)?;
                    let known = before.get(&version.place).cloned().unwrap_or_default();
                    // Only what this version has changed.
                    let new = files.iter().filter(|(path, content)| known.get(*path) != Some(*content));
                    let moment = version.at.split('.').next().unwrap_or_default().replace(':', "-").replace('T', " ");
                    let name = format!("{} {}", moment.trim_end_matches('Z'), version.id);
                    let there = root.join(word!("История", "History")).join(&of).join(&card.folder).join(name);
                    for (path, content) in new {
                        write(&there.join(path), content)?;
                    }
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
            pack.args(["-q", "-r"]).arg(&packed).arg(word!("Скиллы", "Skills"));
            pack
        };
        let said = pack.current_dir(dir.path()).output()?;
        ensure!(
            said.status.success(),
            say!(
                "Копия не собралась: {}",
                "The copy could not be made: {}",
                String::from_utf8_lossy(&said.stderr).trim()
            )
        );
        Ok(std::fs::read(packed)?)
    }
}

/// All skills in one file, every version counted whole: whoever opens it has to hold it in memory.
pub(crate) const LARGEST_PACKED: usize = 48 * 1024 * 1024;
/// So much of it for what one of them was before.
const LARGEST_PAST: usize = 4 * 1024 * 1024;

/// A skill with its history, as it is taken along in a file.
#[derive(Clone, PartialEq, Debug)]
pub(crate) struct Packed {
    /// The name of its folder, or of its file.
    pub folder: String,
    pub name: String,
    pub description: String,
    pub command: bool,
    pub programs: BTreeSet<Provider>,
    /// The newest first, and that one is how it is now.
    pub steps: Vec<Step>,
}

#[derive(Clone, PartialEq, Debug)]
pub(crate) struct Step {
    pub at: String,
    pub by: By,
    pub note: Option<String>,
    pub added: u32,
    pub removed: u32,
    /// Path, bytes, and whether it can be started.
    pub files: Vec<(String, Vec<u8>, bool)>,
}

impl Packed {
    fn files(&self) -> Files {
        let now = self.steps.first().map(|step| step.files.as_slice()).unwrap_or_default();
        now.iter().map(|(path, bytes, runs)| (spelled(path), Content { bytes: bytes.clone(), runs: *runs })).collect()
    }

    /// The words of `SKILL.md`, or of the command.
    pub fn text(&self) -> String {
        text_of(&self.files())
    }

    /// As a library of its own, for `join_with`.
    fn write_history(&self, id: &str, file: &Path) -> Result<()> {
        let other = Archive::open_at(file)?;
        let all = other.db.unchecked_transaction()?;
        all.execute(
            "INSERT INTO skill(id, folder, project, spots, gone) VALUES(?, ?, NULL, '[]', 1)",
            [id, &self.folder],
        )?;
        for step in self.steps.iter().rev() {
            let by = serde_json::to_value(step.by)?;
            let sql =
                "INSERT INTO version(skill, at, kept, by, note, added, removed) VALUES(?1, ?2, ?2, ?3, ?4, ?5, ?6)";
            all.execute(sql, params![id, step.at, by.as_str(), step.note, step.added, step.removed])?;
            let version = all.last_insert_rowid();
            for (path, bytes, runs) in &step.files {
                let sum = sum_of(bytes);
                all.execute("INSERT OR IGNORE INTO piece(sum, bytes) VALUES(?, ?)", params![sum, bytes])?;
                let sql = "INSERT OR IGNORE INTO file(version, path, sum, runs) VALUES(?, ?, ?, ?)";
                all.execute(sql, params![version, spelled(path), sum, runs])?;
            }
        }
        all.commit()?;
        Ok(())
    }
}

/// On another Mac the home folder may have another name, and the places of the skills are in it. In a copy it is called "~".
pub(crate) fn move_home(library: &Path, from: &Path, to: &Path) -> Result<()> {
    let archive = Archive::open_at(library)?;
    let moved = |path: &Path| path.strip_prefix(from).map_or_else(|_| path.to_owned(), |inside| to.join(inside));
    for Card { id, spots, .. } in archive.cards()? {
        let spots = spots.iter().map(|Remembered { path, to, links }| Remembered {
            path: moved(path),
            to: to.as_deref().map(moved),
            links: links.iter().map(|link| moved(link)).collect(),
        });
        let spots = serde_json::to_string(&spots.collect::<Vec<_>>())?;
        archive.db.execute("UPDATE skill SET spots = ? WHERE id = ?", params![spots, id])?;
    }
    let sql = "UPDATE version SET place = ?2 || substr(place, length(?1) + 1)
        WHERE substr(place, 1, length(?1) + 1) = ?1 || '/'";
    archive.db.execute(sql, [from.to_string_lossy(), to.to_string_lossy()])?;
    Ok(())
}

fn the<'a>(found: &'a [Found], id: &str) -> Result<&'a Found> {
    found.iter().find(|skill| skill.id == id).context(word!("Такого скилла больше нет", "This skill is gone"))
}

fn spot<'a>(skill: &'a Found, place: Option<&str>) -> Result<&'a Spot> {
    let Some(place) = place else { return Ok(skill.main()) };
    let spot = skill.spots.iter().find(|spot| spot.path.to_string_lossy() == place);
    spot.context(word!("Такого места у этого скилла нет", "This skill has no such place"))
}

/// A version of this very skill, with its files.
fn of(archive: &Archive, id: &str, version: &str) -> Result<(Version, Files)> {
    let known = archive.versions(id)?.into_iter().find(|known| known.id == version);
    let known = known.context(word!("Такой версии нет", "There is no such version"))?;
    let files = archive.files(known.id.parse()?)?;
    Ok((known, files))
}

fn opened(archive: &Archive, found: &[Found], id: &str, place: Option<&str>) -> Result<Opened> {
    let card = archive.card(id)?;
    let skill = found.iter().find(|skill| skill.id == id);
    let versions = archive.versions(id)?;
    let (files, newest) = files_of(archive, skill, &versions, place)?;
    let file = |(path, content): (&String, &Content)| KeptFile {
        path: path.clone(),
        size: content.bytes.len(),
        sum: sum_of(&content.bytes).iter().take(8).map(|byte| format!("{byte:02x}")).collect(),
    };
    Ok(Opened {
        skill: archive.kept(&card, skill)?,
        text: text_of(&files),
        files: files.iter().map(file).collect(),
        version: newest.map(|newest| newest.id.clone()).unwrap_or_default(),
        versions,
    })
}

/// What is in it, or was at the end, and the version that has it.
fn files_of<'a>(
    archive: &Archive,
    skill: Option<&Found>,
    versions: &'a [Version],
    place: Option<&str>,
) -> Result<(Files, Option<&'a Version>)> {
    let newest = |place: Option<&str>| versions.iter().find(|version| version.place.as_deref() == place);
    Ok(match skill {
        Some(skill) => {
            let spot = spot(skill, place)?;
            let apart = place.filter(|_| spot.files != skill.main().files);
            (spot.files.clone(), newest(apart))
        }
        None => match versions.first() {
            Some(last) => (archive.files(last.id.parse()?)?, Some(last)),
            None => (Files::new(), None),
        },
    })
}

/// A value for the head of the file that means itself, whatever is in it.
fn quoted(text: &str) -> String {
    let is_plain = !text.contains([':', '#', '"', '\'', '\\']) && text.starts_with(char::is_alphanumeric);
    if is_plain { text.to_owned() } else { format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\"")) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_history_that_was_begun_by_an_older_version_goes_on() {
        let dir = tempfile::tempdir().unwrap();
        let db = Connection::open(dir.path().join("library.db")).unwrap();
        db.execute_batch(FIRST).unwrap();
        db.execute_batch(
            "INSERT INTO skill(id, folder, spots) VALUES('yours:tidy', 'tidy', '[]');
            INSERT INTO version(skill, at, kept, by, added, removed) VALUES('yours:tidy', '2026-12-01T10:00:00Z', '2026-12-24T10:00:00Z', 'first', 1, 0);
            INSERT INTO piece VALUES(x'01', CAST('Раз' AS BLOB));
            INSERT INTO file(version, path, sum) VALUES(1, 'SKILL.md', x'01');
            PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(db);
        let archive = Archive::open(dir.path()).unwrap();
        assert_eq!(archive.files(1).unwrap(), Files::from([(MAIN.to_owned(), "Раз".into())]));
        let change = Change { by: By::You, note: None, at: SystemTime::now() };
        let program = Content { bytes: b"program".to_vec(), runs: true };
        let files = Files::from([(MAIN.to_owned(), "Два".into()), ("run".to_owned(), program)]);
        assert!(archive.keep("yours:tidy", None, &files, &change).unwrap());
        assert!(archive.files(2).unwrap()["run"].runs);
        drop(archive);
        let db = Connection::open(dir.path().join("library.db")).unwrap();
        db.pragma_update(None, "user_version", VERSION + 1).unwrap();
        assert!(Archive::open(dir.path()).is_err(), "a newer app has written there");
    }

    /// Where a skill lay and how its files are called is written in the copy as well, by whoever has made it.
    #[tokio::test]
    async fn a_skill_out_of_a_copy_comes_back_to_a_shelf_of_this_mac_and_nowhere_else() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let [home, elsewhere] = ["home", "elsewhere"].map(|name| root.join(name));
        let (shelf, own) = (home.join(".claude/skills"), home.join("own"));
        std::fs::create_dir_all(&own).unwrap();
        std::fs::write(own.join(MAIN), "Моё").unwrap();
        let paths = crate::core::Paths { home: home.clone(), ..crate::core::Paths::new(root.join("data")) };
        let core = Core::open(&paths).unwrap();

        let copy = root.join("copy.db");
        let archive = Archive::open_at(&copy).unwrap();
        for (name, path, to, file) in [
            ("tidy", shelf.join("tidy"), None, "notes/one.md"),
            ("away", elsewhere.join("away"), None, "notes.md"),
            ("out", shelf.join("out"), None, "../../../out.md"),
            ("led", shelf.join("led"), Some(own.clone()), "notes.md"),
        ] {
            let spots = serde_json::to_string(&[Remembered { path, to, links: Vec::new() }]).unwrap();
            let sql = "INSERT INTO skill(id, folder, spots) VALUES(?, ?, ?)";
            archive.db.execute(sql, params![id_of(None, name), name, spots]).unwrap();
            let files = Files::from([(MAIN.to_owned(), "Раз".into()), (file.to_owned(), "Два".into())]);
            let change = Change { by: By::First, note: None, at: SystemTime::now() };
            archive.keep(&id_of(None, name), None, &files, &change).unwrap();
        }
        drop(archive);
        core.take_library_back(&copy).unwrap();
        let restored = |name: &str| {
            let version = core.open_skill(&id_of(None, name), None).unwrap().versions.remove(0).id;
            core.restore_skill(&id_of(None, name), &version).is_ok()
        };
        assert!(restored("tidy") && shelf.join("tidy/notes/one.md").is_file(), "one that lay on a shelf is back");
        assert!(!restored("away") && !elsewhere.exists(), "a place that only the copy knows");
        assert!(!restored("out") && !home.join("out.md").exists(), "a file that leads out of its skill");
        restored("led");
        assert_eq!(
            std::fs::read_to_string(own.join(MAIN)).unwrap(),
            "Моё",
            "a folder that only the copy calls a skill"
        );
    }

    #[test]
    fn of_a_skill_that_is_too_large_only_a_part_is_kept_and_always_its_words() {
        let dir = tempfile::tempdir().unwrap();
        for n in 0..12 {
            std::fs::write(dir.path().join(format!("{n:02}")), vec![b'n'; 1_900_000]).unwrap();
        }
        std::fs::write(dir.path().join(MAIN), "Раз").unwrap();
        let (files, _) = read(dir.path()).unwrap();
        let size: usize = files.values().map(|content| content.bytes.len()).sum();
        assert!(files.contains_key(MAIN) && files.len() > 5 && size <= LARGEST_SKILL, "{} files, {size}", files.len());
    }

    #[test]
    fn of_a_history_that_is_too_large_the_oldest_changes_from_outside_go() {
        let dir = tempfile::tempdir().unwrap();
        let archive = Archive::open(dir.path()).unwrap();
        let at = SystemTime::now();
        for n in 0..38u32 {
            let by = if n == 0 {
                By::First
            } else if n % 20 == 5 {
                By::You
            } else {
                By::Outside
            };
            let data = Content { bytes: n.to_le_bytes().repeat(500_000), runs: false };
            let files = Files::from([(MAIN.to_owned(), n.to_string().as_str().into()), ("data".to_owned(), data)]);
            archive.keep("yours:tidy", None, &files, &Change { by, note: None, at }).unwrap();
        }
        let left = archive.versions("yours:tidy").unwrap();
        let of = |by: By| left.iter().filter(|version| version.by == by).count();
        assert_eq!((of(By::First), of(By::You), left[0].id.as_str()), (1, 2, "38"));
        assert!(left.len() < 34, "{} versions of two megabytes", left.len());
    }
}
