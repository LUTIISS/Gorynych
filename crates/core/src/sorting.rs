//! A project can be a whole home folder with a dozen different things in it, and then the chats about all of them stand in one list.
//! Which thing each of them is about is seen by where its agents have worked: the files they have written and read, the folders their
//! commands ran in, and what the person has named. No model is asked, and nothing moves by itself. This proposes, and the person says
//! yes to all of it at once.

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{DefaultHasher, Hasher as _};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Serialize};

use crate::bounds::{Bounds, Place};
use crate::core::Core;
use crate::model::Push;
use crate::moving::is_quiet;
use crate::names;
use crate::papers::WRITES;
use crate::store::ChatRow;
use crate::{note, word};

/// A project that is not one thing but a folder full of them, and what its chats are really about.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sorting {
    pub project_id: String,
    /// Those with the most chats first.
    pub places: Vec<Nook>,
    pub stays: Vec<Stay>,
}

/// A thing of its own inside of such a folder, and the chats about it.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Nook {
    pub path: String,
    pub name: String,
    /// Missing when it is no project yet.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// The latest first.
    pub chats: Vec<Reason>,
}

/// Why a chat belongs there. Without files the person has named the folder, or commands ran in it.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reason {
    pub chat_id: String,
    /// How many files its agents have written there, and how many they have only read.
    pub written: usize,
    pub read: usize,
    /// The working copy in which all of that was.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

/// A chat about several things, or about none. Nobody guesses.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stay {
    pub chat_id: String,
    /// The names of the things that it is about, a few of them, the one with the most work first.
    pub among: Vec<String>,
}

/// Where a chat is to go: to a project, or to a folder that becomes one.
#[derive(Clone, PartialEq, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Move {
    pub chat_id: String,
    pub project_id: Option<String>,
    pub path: Option<String>,
    /// A working copy of that project.
    pub folder: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Moves {
    /// Where the chats were that have moved. The same request with these takes it back.
    pub back: Vec<Back>,
    /// Somebody answers there. They go as soon as that is over.
    pub waits: Vec<String>,
    pub stayed: Vec<Stayed>,
    /// Projects that were made for it.
    pub made: Vec<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Back {
    pub chat_id: String,
    pub project_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stayed {
    pub chat_id: String,
    pub problem: String,
}

const READS: [&str; 2] = ["Чтение", "Read"];
const COMMANDS: [&str; 2] = ["Команда", "Command"];
/// Whatever is built as a whole has one of these.
const BUILT: [&str; 6] = ["package.json", "Cargo.toml", "pyproject.toml", "go.mod", "Package.swift", "index.html"];
/// And these say what a folder is about. They also lie over many things, as rules for all of them.
const TOLD: [&str; 3] = ["README.md", "CLAUDE.md", "AGENTS.md"];
/// The folders that every home has. Things lie in them, and none of them is one.
const OF_EVERY_HOME: [&str; 8] =
    ["Applications", "Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures", "Public"];
/// So many of the latest things in a chat say enough about it.
const MOST_DEEDS: usize = 600;
/// Whoever has only looked into a folder once has not worked there.
const LEAST: u32 = 3;
/// In a hundred. With less than that a chat is about several things.
const MOST_OF_IT: u32 = 60;
/// More names are not read in one line.
const FEW: usize = 3;
const LOOKS_AGAIN: Duration = Duration::from_secs(2);

/// What each chat is about, as far as it was looked at. Drives sleep, and a chat in which nothing was said since is about the same.
#[derive(Default)]
pub(crate) struct Sorted {
    known: Mutex<Known>,
    leaving: Mutex<HashMap<String, Goal>>,
}

/// Where a chat goes as soon as nobody answers in it.
#[derive(Clone)]
struct Goal {
    project: String,
    folder: Option<String>,
}

#[derive(Default)]
struct Known {
    /// By project, with what it was then. `None`: it is one thing.
    projects: HashMap<String, (u64, Option<Sorting>)>,
    chats: HashMap<String, (u64, About)>,
}

impl Sorted {
    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn leaving(&self) -> MutexGuard<'_, HashMap<String, Goal>> {
        self.leaving.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[derive(Clone)]
enum About {
    One(PathBuf, Reason),
    /// Their names. None at all: nothing was done in any of them.
    Several(Vec<String>),
}

/// A thing of its own.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Root {
    main: PathBuf,
    /// One of its working copies, in which something was done.
    copy: Option<PathBuf>,
    /// The person has made it a project, or git looks after it. Otherwise only a file in it says so.
    is_sure: bool,
}

/// Knows which thing a folder belongs to. The disk is asked once for each path.
struct Map<'a> {
    top: &'a Path,
    home: &'a Path,
    projects: &'a BTreeMap<PathBuf, String>,
    roots: HashMap<PathBuf, Option<Root>>,
    there: HashMap<PathBuf, bool>,
}

impl<'a> Map<'a> {
    fn new(top: &'a Path, home: &'a Path, projects: &'a BTreeMap<PathBuf, String>) -> Self {
        Self { top, home, projects, roots: HashMap::new(), there: HashMap::new() }
    }

    /// Nothing outside is looked at.
    fn is_there(&mut self, path: &Path) -> bool {
        path.starts_with(self.top) && *self.there.entry(path.to_owned()).or_insert_with(|| path.exists())
    }

    /// The project that the person has made, else the outermost repository, else the outermost folder that says so by a file in it.
    fn root_of(&mut self, folder: &Path) -> Option<Root> {
        if folder == self.top || !folder.starts_with(self.top) {
            return None;
        }
        if let Some(known) = self.roots.get(folder) {
            return known.clone();
        }
        let around = folder.parent().and_then(|parent| self.root_of(parent));
        let found = match around {
            Some(around) if around.is_sure && !self.projects.contains_key(folder) => Some(around),
            around => self.thing(folder).filter(|own| own.is_sure || around.is_none()).or(around),
        };
        self.roots.insert(folder.to_owned(), found.clone());
        found
    }

    /// What this one folder is by itself.
    fn thing(&mut self, folder: &Path) -> Option<Root> {
        let own = |is_sure: bool| Root { main: folder.to_owned(), copy: None, is_sure };
        if self.projects.contains_key(folder) {
            return Some(own(true));
        }
        // A copy lies beside its project, or anywhere else: some programs keep theirs among their own things.
        let is_known = |main: &PathBuf| main.starts_with(self.top) || self.projects.contains_key(main);
        if let Some(main) = main_of(folder).filter(|main| is_known(main) && !is_of_programs(main, self.home)) {
            // Of a project that holds several things it is no copy, and the chat goes there all the same.
            let around = self.root_of(&main).filter(|root| root.main != main);
            return around.or_else(|| Some(Root { main, copy: Some(folder.to_owned()), is_sure: true }));
        }
        if is_of_programs(folder, self.home) || is_of_every_home(folder, self.home) && !folder.join(".git").exists() {
            return None;
        }
        if folder.join(".git").exists() {
            return Some(own(true));
        }
        (has(folder, &BUILT) || has(folder, &TOLD) && !holds_repositories(folder)).then(|| own(false))
    }
}

/// What programs keep for themselves in a home folder is nobody's thing, whatever lies in it.
fn is_of_programs(folder: &Path, home: &Path) -> bool {
    let first = folder.strip_prefix(home).ok().and_then(|rest| rest.components().next());
    first.is_some_and(|first| {
        let name = first.as_os_str().to_string_lossy();
        name.starts_with('.') || name == "Library"
    })
}

/// Like `/tmp`: work about anything is done there, so it says nothing about what a chat is about.
fn is_passing(path: &Path, home: &Path) -> bool {
    ["Library/Caches", ".cache"].iter().any(|folder| path.starts_with(home.join(folder)))
}

fn is_of_every_home(folder: &Path, home: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default();
    folder.parent() == Some(home) && OF_EVERY_HOME.iter().any(|one| name == *one)
}

/// Then it is a shelf, and what is written there is about all of them.
fn holds_repositories(folder: &Path) -> bool {
    let is_one = |one: std::io::Result<std::fs::DirEntry>| one.is_ok_and(|one| one.path().join(".git").exists());
    std::fs::read_dir(folder).is_ok_and(|mut inside| inside.any(is_one))
}

fn has(folder: &Path, marks: &[&str]) -> bool {
    marks.iter().any(|mark| folder.join(mark).exists())
}

/// Not one thing but a folder full of them: the home folder and what every home has, whatever lies there, and any other that no git looks
/// after and that is not built as a whole.
fn is_shelf(top: &Path, home: &Path) -> bool {
    let is_in_git = || top.ancestors().take_while(|one| *one != home).any(|one| one.join(".git").exists());
    top == home || top.is_dir() && !is_in_git() && (is_of_every_home(top, home) || !has(top, &BUILT))
}

/// Of a working copy, the folder that it belongs to: its `.git` is a file that says so.
fn main_of(copy: &Path) -> Option<PathBuf> {
    let file = copy.join(".git");
    if !file.is_file() {
        return None;
    }
    let said = std::fs::read_to_string(file).ok()?;
    let (main, _) = said.trim().strip_prefix("gitdir: ")?.split_once("/.git/worktrees/")?;
    Some(PathBuf::from(main)).filter(|main| main.is_dir())
}

/// Something that was done in a chat, or that the person has said: then it has no name.
pub(crate) struct Deed {
    pub name: Option<String>,
    pub about: String,
}

const WROTE: u32 = 3;
const SAID: u32 = 2;
const LOOKED: u32 = 1;

/// The paths in it, and how much each says about what the chat is about.
fn named(deed: &Deed, map: &mut Map<'_>) -> Vec<(PathBuf, u32)> {
    let (top, home) = (map.top, map.home);
    let whole = |path: &str| path.strip_prefix("~/").map_or_else(|| top.join(path), |rest| home.join(rest));
    let name = deed.name.as_deref();
    let is_one_of = |names: &[&str]| name.is_some_and(|name| names.contains(&name));
    let weight = if name.is_none() {
        SAID
    } else if is_one_of(&WRITES) {
        WROTE
    } else {
        LOOKED
    };
    if is_one_of(&WRITES) || is_one_of(&READS) {
        return deed.about.split(", ").map(|path| (whole(path), weight)).collect();
    }
    let places = names::in_words(&deed.about).into_iter();
    // Of the readings the first one that is there is what is meant.
    let meant = |place: names::Place| place.readings.iter().map(|one| whole(&one.path)).find(|path| map.is_there(path));
    places.filter_map(meant).map(|path| (path, weight)).collect()
}

#[derive(Default)]
struct Weight {
    sum: u32,
    written: HashSet<PathBuf>,
    read: HashSet<PathBuf>,
    copies: HashSet<Option<PathBuf>>,
}

fn about(deeds: &[Deed], map: &mut Map<'_>) -> About {
    let (mut weights, mut elsewhere) = (HashMap::<PathBuf, Weight>::new(), 0);
    for deed in deeds {
        for (path, weight) in named(deed, map) {
            // The folder itself says nothing about what lies in it.
            if !path.starts_with(map.top) || path == map.top {
                continue;
            }
            // What is gone was still a part of whatever is left around it.
            let Some(there) = path.ancestors().find(|one| one.is_dir()) else { continue };
            let Some(root) = map.root_of(there) else {
                if (there == path || path.parent() == Some(there)) && !is_passing(&path, map.home) {
                    elsewhere += weight;
                }
                continue;
            };
            let own = weights.entry(root.main).or_default();
            own.sum += weight;
            own.copies.insert(root.copy);
            match weight {
                WROTE => own.written.insert(path),
                LOOKED if path.is_file() => own.read.insert(path),
                _ => false,
            };
        }
    }
    let all = weights.values().map(|one| one.sum).sum::<u32>() + elsewhere;
    let mut weights: Vec<(PathBuf, Weight)> = weights.into_iter().collect();
    weights.sort_by(|(path, one), (other, two)| two.sum.cmp(&one.sum).then_with(|| path.cmp(other)));
    match weights.first() {
        Some((path, most)) if most.sum >= LEAST && most.sum * 100 >= all * MOST_OF_IT => {
            let copy = most.copies.iter().next().filter(|_| most.copies.len() == 1).cloned().flatten();
            let reason = Reason {
                chat_id: String::new(),
                written: most.written.len(),
                read: most.read.difference(&most.written).count(),
                folder: copy.map(|copy| copy.to_string_lossy().into_owned()),
            };
            About::One(path.clone(), reason)
        }
        _ => About::Several(weights.iter().take(FEW).map(|(path, _)| name_of(path)).collect()),
    }
}

fn name_of(folder: &Path) -> String {
    folder.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

fn sum_of(parts: impl std::hash::Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    parts.hash(&mut hasher);
    hasher.finish()
}

impl Core {
    /// Every project that is a folder full of different things, with the chats that are really about one of them.
    pub async fn sorting(self: &Arc<Self>) -> Result<Vec<Sorting>> {
        let core = self.clone();
        tokio::task::spawn_blocking(move || core.look_into_shelves()).await?
    }

    fn look_into_shelves(&self) -> Result<Vec<Sorting>> {
        // Whoever asks meanwhile waits, and has it for nothing then.
        let mut known = self.sorted().known();
        let all = self.lock().store.projects()?;
        let projects: BTreeMap<PathBuf, String> = all.into_iter().map(|one| (one.path.into(), one.id)).collect();
        let (mut fresh, mut found) = (Known::default(), Vec::new());
        for (top, id) in &projects {
            let chats: Vec<ChatRow> = self.lock().store.chats_of(id, "")?;
            // One that works in a copy has found its place.
            let chats: Vec<ChatRow> =
                chats.into_iter().filter(|chat| !chat.archived && chat.folder.is_none()).collect();
            let lines: Vec<(&str, &str)> = chats.iter().map(|chat| (chat.id.as_str(), chat.updated.as_str())).collect();
            let now = sum_of((&projects, lines));
            let before = known.projects.remove(id).filter(|(then, _)| *then == now);
            let sorting = match before {
                Some((_, sorting)) => {
                    for chat in &chats {
                        if let Some(one) = known.chats.remove(&chat.id) {
                            fresh.chats.insert(chat.id.clone(), one);
                        }
                    }
                    sorting
                }
                None if !chats.is_empty() && is_shelf(top, self.home()) => {
                    let mut map = Map::new(top, self.home(), &projects);
                    let mut said = Vec::new();
                    for chat in &chats {
                        let now = sum_of((&projects, &chat.updated));
                        let before = known.chats.remove(&chat.id).filter(|(then, _)| *then == now);
                        let one = match before {
                            Some((_, one)) => one,
                            None => {
                                let deeds = self.lock().store.deeds(&chat.id, &deeds_that_say_where(), MOST_DEEDS)?;
                                about(&deeds, &mut map)
                            }
                        };
                        fresh.chats.insert(chat.id.clone(), (now, one.clone()));
                        said.push((chat.id.clone(), one));
                    }
                    Some(laid_out(id, said, &projects))
                }
                None => None,
            };
            fresh.projects.insert(id.clone(), (now, sorting.clone()));
            found.extend(sorting);
        }
        *known = fresh;
        Ok(found)
    }

    /// Many chats at once. Each goes by itself: one that cannot go holds up nobody, and one in which somebody answers follows as soon as
    /// that is over.
    pub async fn move_chats(self: &Arc<Self>, moves: &[Move]) -> Result<Moves> {
        let mut done = Moves::default();
        for one in moves {
            self.sorted().leaving().remove(&one.chat_id);
            if let Err(error) = self.move_one(one, &mut done).await {
                done.stayed.push(Stayed { chat_id: one.chat_id.clone(), problem: error.to_string() });
            }
        }
        Ok(done)
    }

    async fn move_one(self: &Arc<Self>, one: &Move, done: &mut Moves) -> Result<()> {
        let chat = self.lock().chat(&one.chat_id)?;
        let project = match (&one.project_id, &one.path) {
            (Some(project), _) => project.clone(),
            (None, Some(path)) => self.project_at(&chat.project_id, path, done)?,
            (None, None) => bail!(word!("Не сказано, куда перенести чат", "It is not said where the chat should go")),
        };
        // It has only waited to go somewhere else.
        if chat.project_id == project && chat.folder == one.folder {
            return Ok(());
        }
        if !is_quiet(&chat) {
            let goal = Goal { project, folder: one.folder.clone() };
            let is_first = {
                let mut leaving = self.sorted().leaving();
                leaving.insert(chat.id.clone(), goal);
                leaving.len() == 1
            };
            if is_first {
                self.watch_leaving();
            }
            done.waits.push(chat.id);
            return Ok(());
        }
        self.move_chat(&chat.id, &project, one.folder.as_deref()).await?;
        done.back.push(Back { chat_id: chat.id, project_id: chat.project_id, folder: chat.folder });
        Ok(())
    }

    /// The project of a folder, which becomes one if it is none yet. Only a folder inside of the project that the chat is in: agents work
    /// there already, so nothing is opened that was closed before.
    fn project_at(&self, project: &str, path: &str, done: &mut Moves) -> Result<String> {
        let gone = || word!("Такой папки нет", "There is no such folder");
        let path = Path::new(path).canonicalize().with_context(gone)?;
        let top = self.project_folder(project)?.canonicalize().with_context(gone)?;
        if !path.starts_with(&top) || !path.is_dir() {
            bail!(word!("Эта папка лежит не в проекте чата", "This folder is not inside of the project of the chat"));
        }
        let known = self.lock().store.projects()?.into_iter().find(|one| Path::new(&one.path) == path);
        if let Some(known) = known {
            return Ok(known.id);
        }
        let made = self.add_project(&path.to_string_lossy())?.id;
        self.pass_on(project, &made)?;
        done.made.push(made.clone());
        Ok(made)
    }

    /// A folder that was a part of a project until now is not another world: how far agents go there and what they know beside it stays as
    /// the person has set it. What they have once set for this folder itself comes first.
    fn pass_on(&self, from: &str, made: &str) -> Result<()> {
        let inner = self.lock();
        inner.store.write(|to| {
            let bounds = inner.bounds_at(Place::Project(from))?;
            if bounds != Bounds::default() && inner.bounds_at(Place::Project(made))? == Bounds::default() {
                inner.keep_bounds(to, Place::Project(made), &bounds)?;
            }
            if to.sources(made)?.is_empty() && to.unwanted(made)?.is_empty() {
                to.set_sources(made, &to.sources(from)?)?;
                to.set_unwanted(made, &to.unwanted(from)?)?;
                to.tell(Push::Projects { projects: to.projects()? });
            }
            inner.pass_trust_on(to, from, made)
        })
    }

    /// Looks every now and then whether they can go, for as long as any of them waits.
    fn watch_leaving(self: &Arc<Self>) {
        let core: Weak<Self> = Arc::downgrade(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(LOOKS_AGAIN).await;
                let Some(core) = core.upgrade().filter(|core| !core.is_closing()) else { return };
                let waiting = core.sorted().leaving().clone();
                for id in waiting.into_keys() {
                    let is_ready = core.lock().chat(&id).map_or(true, |chat| is_quiet(&chat));
                    // It may have been taken back meanwhile, or sent somewhere else.
                    let goal = is_ready.then(|| core.sorted().leaving().remove(&id)).flatten();
                    if let Some(Goal { project, folder }) = goal {
                        // The person still has it in the list where it was.
                        if core.move_chat(&id, &project, folder.as_deref()).await.is_err() {
                            note!("a chat that has waited until it could move has not moved");
                        }
                    }
                }
                if core.sorted().leaving().is_empty() {
                    return;
                }
            }
        });
    }
}

fn deeds_that_say_where() -> Vec<&'static str> {
    [&WRITES[..], &READS, &COMMANDS].concat()
}

fn laid_out(project: &str, said: Vec<(String, About)>, projects: &BTreeMap<PathBuf, String>) -> Sorting {
    let mut places: BTreeMap<PathBuf, Vec<Reason>> = BTreeMap::new();
    let mut stays = Vec::new();
    for (chat_id, about) in said {
        match about {
            About::One(path, reason) => places.entry(path).or_default().push(Reason { chat_id, ..reason }),
            About::Several(among) => stays.push(Stay { chat_id, among }),
        }
    }
    let nook = |(path, chats): (PathBuf, Vec<Reason>)| Nook {
        name: name_of(&path),
        project_id: projects.get(&path).cloned(),
        path: path.to_string_lossy().into_owned(),
        chats,
    };
    let mut places: Vec<Nook> = places.into_iter().map(nook).collect();
    places.sort_by_cached_key(|place| (Reverse(place.chats.len()), place.name.to_lowercase()));
    Sorting { project_id: project.to_owned(), places, stays }
}
