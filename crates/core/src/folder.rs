//! What lies in the folder of a project, or in one of its working copies: read folder by folder, as somebody opens them, so a
//! project with fifty thousand files opens as quickly as one with ten. Beside each file stands what git says about it, and which
//! agent has changed it last. Here files are only named. How one is opened, and which are never shown, is the business of
//! `papers.rs`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};
use serde::Serialize;
use unicode_normalization::UnicodeNormalization as _;

use crate::core::Core;
use crate::kinds::{self, Kind};
use crate::model::Body;
use crate::papers::{WRITES, is_secret};
use crate::trees;
use crate::word;

/// What git says of a file that is not as it was in the last commit.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Changed,
    New,
    Gone,
    Moved,
}

/// Who has changed a file last, as far as programs say so.
#[derive(Clone, PartialEq, Eq, Hash, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hand {
    pub chat_id: String,
    pub member_id: String,
    pub at: String,
}

#[derive(Clone, PartialEq, Hash, Debug, Serialize)]
pub struct Item {
    pub name: String,
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<State>,
    /// Of a folder: so many files in it are not as they were.
    #[serde(skip_serializing_if = "is_zero")]
    pub holds: usize,
    /// git was told to leave it out.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub quiet: bool,
    /// Keys and logins. It is there and never opened.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub secret: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Hand>,
}

fn is_zero(number: &usize) -> bool {
    *number == 0
}

/// What is in one folder.
#[derive(Clone, PartialEq, Hash, Debug, Default, Serialize)]
pub struct Shelf {
    pub items: Vec<Item>,
    /// So many are there as well.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<usize>,
}

/// The folders of a tree that somebody has open, each by its way from the uppermost one, which is "".
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
    /// The uppermost folder.
    pub at: String,
    /// Another one as soon as anything in it is another one.
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folders: Option<BTreeMap<String, Shelf>>,
    /// Files that are not as they were in the last commit. Missing without git.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed: Option<usize>,
    /// git has not answered yet. It is worth asking again soon.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub waits: bool,
}

/// A file somewhere below the uppermost folder.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Found {
    /// Its way from the uppermost folder.
    pub way: String,
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<State>,
    /// How it was called before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub secret: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Hand>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Finds {
    pub files: Vec<Found>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<usize>,
}

/// Longer lists nobody goes through.
const MOST_ITEMS: usize = 1000;
const MOST_OPEN: usize = 300;
/// Of all chats together. Reading them once must not hold anybody up.
const MOST_EVENTS: i64 = 100_000;
const MOST_FOUND: usize = 100;
const MOST_CHANGED: usize = 500;
/// Without git the folder is walked through, and then not for ever.
const MOST_WALKED: usize = 60_000;
/// What git has said a moment ago is still true.
const FRESH: Duration = Duration::from_millis(1200);
/// Longer than this nobody waits for the colours of a tree that is there already.
const PATIENCE: Duration = Duration::from_millis(350);
/// The names of all files are kept while somebody types.
const TYPING: Duration = Duration::from_secs(20);

/// What git has said about a whole folder.
#[derive(Default, PartialEq, Debug)]
pub(crate) struct Said {
    /// By the way from the uppermost folder.
    pub states: HashMap<String, State>,
    from: HashMap<String, String>,
    /// Files and folders that are left out. A folder ends with a slash.
    pub quiet: HashSet<String>,
    /// How many of them lie below each folder.
    holds: HashMap<String, usize>,
}

/// From `status --porcelain=v2 -z`. git names everything from the root of the repository, and a project may be only a part of it:
/// `start` is the way to that part.
fn heard(said: &str, start: &str) -> Said {
    let mut all = Said::default();
    let inside = |way: &str| way.strip_prefix(start).unwrap_or(way).to_owned();
    let mut lines = said.split('\0');
    while let Some(line) = lines.next() {
        let (kind, rest) = line.split_once(' ').unwrap_or_default();
        let (state, way) = match kind {
            "?" => (State::New, rest),
            "!" => {
                all.quiet.insert(inside(rest));
                continue;
            }
            // `XY sub mH mI mW hH hI way`, and one or two pieces more for those that were moved or are at odds.
            "1" | "2" | "u" => {
                let pieces = match kind {
                    "1" => 8,
                    "2" => 9,
                    _ => 10,
                };
                let Some(way) = rest.splitn(pieces, ' ').nth(pieces - 1) else { continue };
                let signs = rest.get(..2).unwrap_or_default();
                let state = if kind == "2" {
                    if let Some(before) = lines.next() {
                        all.from.insert(inside(way), inside(before));
                    }
                    State::Moved
                } else if signs.contains('D') && kind == "1" {
                    State::Gone
                } else if signs.starts_with('A') {
                    State::New
                } else {
                    State::Changed
                };
                (state, way)
            }
            _ => continue,
        };
        all.states.insert(inside(way), state);
    }
    for way in all.states.keys() {
        for (at, _) in way.match_indices('/') {
            *all.holds.entry(way[..at].to_owned()).or_default() += 1;
        }
    }
    all
}

/// As everybody writes a name who looks for it.
fn small(text: &str) -> String {
    text.nfc().flat_map(char::to_lowercase).map(|letter| if letter == 'ё' { 'е' } else { letter }).collect()
}

/// Numbers in a name are compared as numbers, and folders come first.
fn in_order(name: &str, is_folder: bool) -> (bool, Vec<(u64, String)>) {
    let mut parts = vec![(0, String::new())];
    let mut digits = String::new();
    for letter in small(name).chars().chain(['\0']) {
        if letter.is_ascii_digit() {
            digits.push(letter);
            continue;
        }
        if !digits.is_empty() {
            parts.push((std::mem::take(&mut digits).parse().unwrap_or(u64::MAX), String::new()));
        }
        if let Some((_, words)) = parts.last_mut() {
            words.push(letter);
        }
    }
    (!is_folder, parts)
}

/// What macOS and git keep there for themselves.
pub(crate) fn is_furniture(name: &str) -> bool {
    [".git", ".DS_Store", ".localized"].contains(&name) || name.starts_with("._")
}

/// A file that git leaves out and that somebody has written, like `.env`. What programs make again by themselves is none.
pub(crate) fn is_of_somebody(way: &str) -> bool {
    const MADE: &[&str] = &["log", "tsbuildinfo", "pyc", "tmp", "pid", "swp"];
    let name = way.rsplit('/').next().unwrap_or_default();
    !name.is_empty() && !is_furniture(name) && !MADE.contains(&kinds::end_of(name).as_str())
}

/// Everything that is known of a tree beside what lies in it.
struct Known<'a> {
    top: &'a Path,
    said: Option<&'a Said>,
    hands: &'a Hands,
}

impl Known<'_> {
    fn item(&self, folder: &str, name: String, is_folder: bool, size: Option<u64>) -> Item {
        let way = joined(folder, &name);
        let path = self.top.join(&way);
        let is_folder = is_folder && !kinds::is_package(&name);
        let state = self.said.and_then(|said| said.states.get(&way).copied());
        // A folder that is new as a whole is told as one line, with a slash at its end.
        let state = state.or_else(|| self.said.and_then(|said| said.states.get(&format!("{way}/")).copied()));
        let is_quiet =
            self.said.is_some_and(|said| said.quiet.contains(&way) || said.quiet.contains(&format!("{way}/")));
        Item {
            kind: if is_folder { Kind::Folder } else { kinds::by_name(&name) },
            size,
            state,
            holds: if is_folder {
                self.said.and_then(|said| said.holds.get(&way).copied()).unwrap_or_default()
            } else {
                0
            },
            quiet: is_quiet || self.is_in_quiet(folder),
            secret: !is_folder && is_secret(&path),
            by: self.hands.get(&path).cloned(),
            name,
        }
    }

    /// Everything in a folder that is left out is left out as well.
    fn is_in_quiet(&self, folder: &str) -> bool {
        let Some(said) = self.said else { return false };
        let ends = folder.match_indices('/').map(|(at, _)| at).chain([folder.len()]);
        !folder.is_empty() && ends.into_iter().any(|end| said.quiet.contains(&format!("{}/", &folder[..end])))
    }

    fn shelf(&self, folder: &str) -> std::io::Result<Shelf> {
        let place = self.top.join(folder);
        // Only the names, because the disk tells them at once also when there are a hundred thousand. What is a link is what it leads to.
        let mut names: Vec<(String, bool)> = std::fs::read_dir(&place)?
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                let kind = entry.file_type().ok().filter(|_| !is_furniture(&name))?;
                let is_folder =
                    if kind.is_symlink() { std::fs::metadata(entry.path()).ok()?.is_dir() } else { kind.is_dir() };
                Some((name, is_folder))
            })
            .collect();
        // What is gone since the last commit is a change like any other.
        let start = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        let gone: Vec<(String, bool)> = {
            let there: HashSet<&str> = names.iter().map(|(name, _)| name.as_str()).collect();
            let gone = self.said.iter().flat_map(|said| &said.states).filter(|(_, state)| **state == State::Gone);
            let gone = gone.filter_map(|(way, _)| way.strip_prefix(&start).filter(|name| !name.contains('/')));
            gone.filter(|name| !there.contains(name)).map(|name| (name.to_owned(), false)).collect()
        };
        names.extend(gone);
        names.sort_by_cached_key(|(name, is_folder)| in_order(name, *is_folder && !kinds::is_package(name)));
        let more = names.len().checked_sub(MOST_ITEMS).filter(|more| *more > 0);
        names.truncate(MOST_ITEMS);
        let items = names.into_iter().map(|(name, is_folder)| {
            let about = std::fs::metadata(place.join(&name)).ok();
            let size = about.filter(|about| about.is_file()).map(|about| about.len());
            self.item(folder, name, is_folder, size)
        });
        Ok(Shelf { items: items.collect(), more })
    }

    fn found(&self, way: &str) -> Found {
        let path = self.top.join(way);
        Found {
            way: way.to_owned(),
            kind: kinds::by_name(way),
            state: self.said.and_then(|said| said.states.get(way).copied()),
            from: self.said.and_then(|said| said.from.get(way).cloned()),
            secret: is_secret(&path),
            by: self.hands.get(&path).cloned(),
        }
    }
}

fn joined(folder: &str, name: &str) -> String {
    if folder.is_empty() { name.to_owned() } else { format!("{folder}/{name}") }
}

/// A way that somebody has asked for, if it cannot lead anywhere else.
fn plain(way: &str) -> Option<String> {
    let is_plain = Path::new(way).components().all(|part| matches!(part, Component::Normal(_)));
    (is_plain && !way.ends_with('/')).then(|| way.to_owned())
}

/// The better a name fits, the smaller the number. All words have to be somewhere in the way to it.
fn fit(way: &str, words: &[String]) -> Option<(usize, usize)> {
    let name = way.rsplit('/').next().unwrap_or_default();
    let place = words.iter().try_fold(0, |worst, word| {
        let place = match name.find(word.as_str()) {
            Some(0) => 0,
            Some(at) if !name[..at].ends_with(char::is_alphanumeric) => 1,
            Some(_) => 2,
            None if way.contains(word.as_str()) => 3,
            None => return None,
        };
        Some(worst.max(place))
    });
    place.map(|place| (place, way.len()))
}

/// Everything below a folder that no git looks after.
fn walked(top: &Path) -> Vec<String> {
    let mut all = Vec::new();
    let mut waiting = std::collections::VecDeque::from([String::new()]);
    while let Some(folder) = waiting.pop_front() {
        for entry in std::fs::read_dir(top.join(&folder)).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            if all.len() + waiting.len() >= MOST_WALKED {
                return all;
            }
            if kind.is_dir() && !name.starts_with('.') && name != "node_modules" && !kinds::is_package(&name) {
                waiting.push_back(joined(&folder, &name));
            } else if !kind.is_dir() && !is_furniture(&name) {
                all.push(joined(&folder, &name));
            }
        }
    }
    all
}

/// Something about a folder, and when it was found out.
type Kept<T> = Mutex<HashMap<PathBuf, (Instant, Arc<T>)>>;
/// By the whole path of a file.
type Hands = HashMap<PathBuf, Hand>;

/// What is known of the folders that somebody looks at, for a moment.
#[derive(Default)]
pub(crate) struct Trees {
    said: Kept<Said>,
    /// One question to git for each folder at a time.
    asking: Mutex<HashMap<PathBuf, Arc<tokio::sync::Mutex<()>>>>,
    /// Every file below a folder, as it is called and in small letters.
    names: Kept<Vec<(String, String)>>,
    /// The working copies of a project.
    copies: Mutex<HashMap<String, (Instant, Vec<PathBuf>)>>,
    /// Who has changed what in a project, as far as its events were read.
    hands: Mutex<HashMap<String, (i64, Arc<Hands>)>>,
}

fn lock<T>(what: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    what.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Trees {
    fn latest(&self, top: &Path) -> Option<(Instant, Arc<Said>)> {
        lock(&self.said).get(top).cloned()
    }
}

/// `None`: no git looks after this folder.
pub(crate) async fn ask(top: &Path) -> Result<Option<Said>> {
    let words = ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignored=matching", "--", "."];
    let (said, start) = tokio::join!(trees::git(top, &words), trees::git(top, &["rev-parse", "--show-prefix"]));
    let (said, start) = (said?, String::from_utf8_lossy(&start?.stdout).trim_end_matches('\n').to_owned());
    Ok(said.status.success().then(|| heard(&String::from_utf8_lossy(&said.stdout), &start)))
}

impl Core {
    /// The uppermost folder of a tree: that of the project, or one of its working copies.
    async fn top(&self, project: &str, at: Option<&str>) -> Result<PathBuf> {
        let folder = self.project_folder(project)?;
        let top = match at.filter(|at| Path::new(at) != folder) {
            None => folder,
            Some(at) => self.copy_of(project, Path::new(at)).await?,
        };
        // git and the disk know it without links. The drive may be asleep, and nobody else waits for it.
        tokio::fs::canonicalize(&top).await.with_context(|| {
            let gone = word!("Этой папки нет на месте", "This folder is not there");
            format!("{gone}: {}", top.display())
        })
    }

    pub(crate) async fn copy_of(&self, project: &str, at: &Path) -> Result<PathBuf> {
        // One that was made a moment ago is not known yet.
        for anew in [false, true] {
            if anew {
                lock(&self.trees_of_projects().copies).remove(project);
            }
            if let Some(copy) = self.copies_of(project).await?.into_iter().find(|copy| copy == at) {
                return Ok(copy);
            }
        }
        Err(anyhow::anyhow!(word!("Такой рабочей копии у проекта нет", "The project has no such working copy")))
    }

    /// The working copies of a project that are there. Asked again and again while somebody reads, and git answers once in a while.
    pub(crate) async fn copies_of(&self, project: &str) -> Result<Vec<PathBuf>> {
        if let Some((at, copies)) = lock(&self.trees_of_projects().copies).get(project)
            && at.elapsed() < TYPING
        {
            return Ok(copies.clone());
        }
        let trees = trees::listed_in(&self.project_folder(project)?).await?;
        let copies: Vec<PathBuf> = trees.into_iter().filter(|tree| !tree.gone).map(|tree| tree.path.into()).collect();
        lock(&self.trees_of_projects().copies).insert(project.to_owned(), (Instant::now(), copies.clone()));
        Ok(copies)
    }

    /// What git says, fresh if it is quick, and otherwise from before. `true`: it has not answered yet.
    async fn said(self: &Arc<Self>, top: &Path) -> (Option<Arc<Said>>, bool) {
        let known = self.trees_of_projects().latest(top);
        if let Some((at, said)) = &known
            && at.elapsed() < FRESH
        {
            return (Some(said.clone()), false);
        }
        let one = lock(&self.trees_of_projects().asking).entry(top.to_owned()).or_default().clone();
        let (core, folder) = (self.clone(), top.to_owned());
        let asked = tokio::spawn(async move {
            let _one = one.lock().await;
            if let Some((at, said)) = core.trees_of_projects().latest(&folder)
                && at.elapsed() < FRESH
            {
                return Some(said);
            }
            let said = Arc::new(ask(&folder).await.ok()??);
            let mut all = lock(&core.trees_of_projects().said);
            all.retain(|_, (at, _)| at.elapsed() < TYPING * 30);
            all.insert(folder, (Instant::now(), said.clone()));
            Some(said)
        });
        match tokio::time::timeout(PATIENCE, asked).await {
            Ok(said) => (said.ok().flatten(), false),
            Err(_) => (known.map(|(_, said)| said), true),
        }
    }

    /// The last hand on every file, in all chats of a project.
    fn hands(&self, project: &str) -> Result<Arc<Hands>> {
        let (read, before) = lock(&self.trees_of_projects().hands).get(project).cloned().unwrap_or_default();
        let (events, folders) = {
            let inner = self.lock();
            // Whose hand it was matters while the work is young.
            let read = read.max(inner.store.last_seq()? - MOST_EVENTS);
            let events = inner.store.edits_in(project, read, &WRITES)?;
            let chats: HashSet<&String> = events.iter().map(|event| &event.chat_id).collect();
            // A chat may have moved, and before that a name meant another folder.
            let folders_of = |chat: &String| {
                let now = inner.store.folder_of(chat)?.map(|folder| (i64::MAX, folder));
                Ok((chat.clone(), inner.store.former_folders(chat)?.into_iter().chain(now).collect::<Vec<_>>()))
            };
            let folders = chats.into_iter().map(folders_of).collect::<Result<HashMap<_, _>>>()?;
            (events, folders)
        };
        let Some(last) = events.last().map(|event| event.seq) else { return Ok(before) };
        let mut hands = (*before).clone();
        for event in events {
            let Body::Tool { title, failed: false, .. } = &event.body else { continue };
            let then = |(until, _): &&(i64, String)| event.seq < *until;
            let Some((_, folder)) = folders.get(&event.chat_id).and_then(|all| all.iter().find(then)) else { continue };
            let folder = Path::new(folder);
            let folder = folder.canonicalize().unwrap_or_else(|_| folder.to_owned());
            // One program names several files at once.
            for path in title.split(", ").map(|way| folder.join(way)) {
                let (chat_id, at) = (event.chat_id.clone(), event.at.clone());
                // What the person has changed by hand is the work of no agent any more.
                match event.member_id.clone() {
                    Some(member_id) => hands.insert(path, Hand { chat_id, member_id, at }),
                    None => hands.remove(&path),
                };
            }
        }
        let hands = Arc::new(hands);
        lock(&self.trees_of_projects().hands).insert(project.to_owned(), (last, hands.clone()));
        Ok(hands)
    }

    /// What lies in the folders of a tree that are open. With `known`, the version that a page has already, nothing is told twice.
    pub async fn folders(
        self: &Arc<Self>,
        project: &str,
        at: Option<&str>,
        open: &[String],
        known: Option<&str>,
    ) -> Result<Folders> {
        let top = self.top(project, at).await?;
        let shown = at.map_or_else(
            || self.project_folder(project).map(|folder| folder.to_string_lossy().into_owned()),
            |at| Ok(at.to_owned()),
        )?;
        let (said, waits) = self.said(&top).await;
        let hands = self.hands(project)?;
        let changed = said.as_ref().map(|said| said.states.len());
        let open: Vec<String> =
            std::iter::once(String::new()).chain(open.iter().filter_map(|way| plain(way))).take(MOST_OPEN).collect();
        let read = move || {
            let known = Known { top: &top, said: said.as_deref(), hands: &hands };
            // One that has gone meanwhile is only missing.
            open.into_iter()
                .filter(|way| top.join(way).canonicalize().is_ok_and(|real| real.starts_with(&top)))
                .filter_map(|way| known.shelf(&way).ok().map(|shelf| (way, shelf)))
                .collect::<BTreeMap<_, _>>()
        };
        let folders = tokio::task::spawn_blocking(read).await?;
        let mut hash = DefaultHasher::new();
        (&folders, changed).hash(&mut hash);
        let version = format!("{:016x}", hash.finish());
        let folders = (known != Some(&version)).then_some(folders);
        Ok(Folders { at: shown, version, folders, changed, waits })
    }

    /// All files that are not as they were in the last commit. Those that were changed last come first, if anybody knows that.
    pub async fn changed_files(self: &Arc<Self>, project: &str, at: Option<&str>) -> Result<Finds> {
        let top = self.top(project, at).await?;
        let said = ask(&top).await?.unwrap_or_default();
        let hands = self.hands(project)?;
        let known = Known { top: &top, said: Some(&said), hands: &hands };
        let mut files: Vec<Found> = said.states.keys().map(|way| known.found(way)).collect();
        files.sort_by(|one, other| {
            let at = |file: &Found| file.by.as_ref().map(|by| by.at.clone());
            at(other).cmp(&at(one)).then_with(|| one.way.cmp(&other.way))
        });
        let more = files.len().checked_sub(MOST_CHANGED).filter(|more| *more > 0);
        files.truncate(MOST_CHANGED);
        Ok(Finds { files, more })
    }

    /// Files by their names, the ones that fit best first.
    pub async fn find_files(self: &Arc<Self>, project: &str, at: Option<&str>, words: &str) -> Result<Finds> {
        let words: Vec<String> = small(words).split_whitespace().map(str::to_owned).collect();
        if words.is_empty() {
            return Ok(Finds::default());
        }
        let top = self.top(project, at).await?;
        let names = self.names_below(&top).await?;
        let (said, _) = self.said(&top).await;
        let hands = self.hands(project)?;
        let find = move || {
            let mut fits: Vec<_> =
                names.iter().filter_map(|(way, small)| fit(small, &words).map(|fit| (fit, way))).collect();
            fits.sort();
            let known = Known { top: &top, said: said.as_deref(), hands: &hands };
            let more = fits.len().checked_sub(MOST_FOUND).filter(|more| *more > 0);
            Finds { files: fits.iter().take(MOST_FOUND).map(|(_, way)| known.found(way)).collect(), more }
        };
        Ok(tokio::task::spawn_blocking(find).await?)
    }

    /// Every file below a folder that is not left out, and the same in small letters.
    async fn names_below(&self, top: &Path) -> Result<Arc<Vec<(String, String)>>> {
        if let Some((at, names)) = lock(&self.trees_of_projects().names).get(top)
            && at.elapsed() < TYPING
        {
            return Ok(names.clone());
        }
        let said = trees::git(top, &["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).await?;
        let folder = top.to_owned();
        let read = move || {
            let names: Vec<String> = if said.status.success() {
                let said = String::from_utf8_lossy(&said.stdout);
                said.split('\0').filter(|way| !way.is_empty()).map(str::to_owned).collect()
            } else {
                walked(&folder)
            };
            names.into_iter().map(|way| (small(&way), way)).map(|(small, way)| (way, small)).collect::<Vec<_>>()
        };
        let names = Arc::new(tokio::task::spawn_blocking(read).await?);
        let mut all = lock(&self.trees_of_projects().names);
        all.retain(|_, (at, _)| at.elapsed() < TYPING);
        all.insert(top.to_owned(), (Instant::now(), names.clone()));
        Ok(names)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_git_says_of_a_folder_is_heard_file_by_file() {
        let said = heard(
            "1 .M N... 100644 100644 100644 a b src/два слова.ts\0? новый.md\0\
             1 .D N... 100644 100644 000000 a b src/old.ts\0\
             2 R. N... 100644 100644 100644 a b R100 src/app/new name.ts\0src/old name.ts\0\
             1 A. N... 000000 100644 100644 a b src/app/added.ts\0! node_modules/\0! .env\0\
             u UU N... 100644 100644 100644 100644 a b c src/both.ts\0",
            "",
        );
        let state = |way: &str| said.states.get(way).copied();
        assert_eq!(state("src/два слова.ts"), Some(State::Changed));
        assert_eq!((state("новый.md"), state("src/app/added.ts")), (Some(State::New), Some(State::New)));
        assert_eq!((state("src/old.ts"), state("src/both.ts")), (Some(State::Gone), Some(State::Changed)));
        assert_eq!(state("src/app/new name.ts"), Some(State::Moved));
        assert_eq!(said.from["src/app/new name.ts"], "src/old name.ts");
        assert_eq!((said.holds["src"], said.holds["src/app"], said.states.len()), (5, 2, 6));
        assert!(said.quiet.contains("node_modules/") && said.quiet.contains(".env"));
        assert_eq!(heard("", ""), Said::default());
        let part = heard("? apps/web/new.md\0! apps/web/dist/\0", "apps/web/");
        assert_eq!(part.states.keys().collect::<Vec<_>>(), ["new.md"]);
        assert!(part.quiet.contains("dist/"));
    }

    #[test]
    fn the_name_that_fits_best_comes_first() {
        let words = |text: &str| small(text).split_whitespace().map(str::to_owned).collect::<Vec<_>>();
        let first = |text: &str, ways: &[&str]| {
            let words = words(text);
            let mut fits: Vec<_> =
                ways.iter().filter_map(|way| fit(&small(way), &words).map(|fit| (fit, *way))).collect();
            fits.sort();
            fits.into_iter().map(|(_, way)| way.to_owned()).collect::<Vec<_>>()
        };
        let ways = ["src/shell/app-bar.tsx", "src/app.tsx", "app/index.html", "src/wrapper.ts", "docs/map.md"];
        assert_eq!(first("app", &ways), ["src/app.tsx", "src/shell/app-bar.tsx", "src/wrapper.ts", "app/index.html"]);
        assert_eq!(first("shell app", &ways), ["src/shell/app-bar.tsx"]);
        assert_eq!(first("ОТЧЕТ", &["Отчёт за неделю.md"]), ["Отчёт за неделю.md"]);
        assert!(first("нет", &ways).is_empty());
    }

    #[test]
    fn no_way_leads_out_of_the_folder() {
        assert_eq!(plain("src/app").as_deref(), Some("src/app"));
        for way in ["..", "src/../..", "/etc", "./src", "src/"] {
            assert_eq!(plain(way), None, "{way}");
        }
    }
}
