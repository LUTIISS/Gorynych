//! The working copies of a project, each with everything that has to be known before it may go: what of it is nowhere else, by name, how
//! far it is from the main branch, how much room it takes, and when somebody did something there last. `trees.rs` only lists them, and
//! that often. This is asked for by whoever tidies up, and by whoever wants to see how all of it hangs together.

use std::collections::{HashMap, HashSet};
use std::fs::Metadata;
use std::os::unix::fs::MetadataExt as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail};
use jiff::Timestamp;
use serde::Serialize;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::core::Core;
use crate::moving::is_quiet;
use crate::trees::{self, Tree};
use crate::{folder, say, word};

/// A working copy, and what would go with it.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    #[serde(flatten)]
    pub tree: Tree,
    /// Files that are in no commit, a few of them by name. `Tree::changed` counts all.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    /// The first lines of the commits that are only here, the newest first, a few of them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub commits: Vec<String>,
    /// How many of those there are: neither on a server nor in the main branch.
    #[serde(skip_serializing_if = "is_zero")]
    pub alone: usize,
    /// They belong to no branch either, so they would go with the copy.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub adrift: bool,
    /// Files and folders that git leaves out and that are nowhere else, like a `.env` of its own. A folder ends with a slash.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub unknown: Vec<String>,
    /// Commits that the main branch does not have, and those of the main branch that are missing here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_main: Option<(u32, u32)>,
    /// Something was done here, and the main branch has all of it, in whatever commits.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub merged: bool,
    /// git was too slow or has failed, so it is not known what would go with the copy. That is not the same as nothing.
    #[serde(skip)]
    pub unsure: bool,
    /// On the disk, in bytes. Missing until it is counted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    /// When somebody has done something there last.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub touched: Option<String>,
}

/// A branch that lies in no folder.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Branch {
    pub name: String,
    /// Its last commit.
    pub at: String,
    pub subject: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub merged: bool,
    /// It has commits that are only on this Mac.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub alone: bool,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Worktrees {
    /// The branch in which everything comes together.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main: Option<String>,
    /// The project has a server, so what is only here can be told from what is safe.
    pub server: bool,
    pub copies: Vec<Worktree>,
    pub branches: Vec<Branch>,
    /// The sizes are still being counted.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub counting: bool,
}

fn is_zero(number: &usize) -> bool {
    *number == 0
}

/// So many names are told of files and commits.
const MOST_NAMES: usize = 12;
/// More commits of one copy nobody counts.
const MOST_COMMITS: &str = "--max-count=1000";
const MOST_BRANCHES: &str = "--count=200";
const AT_ONCE: usize = 4;
/// Counting the files of a copy takes seconds, and its size does not matter to the byte.
const SIZE_KEPT: Duration = Duration::from_secs(600);
/// Packages and what was built are a hundred thousand files. Stopped halfway, a copy would be neither there nor gone.
const TO_REMOVE: Duration = Duration::from_secs(1200);
/// Larger files and folders are not compared, they are named.
const LARGE: u64 = 20_000_000;
const MANY: usize = 300;

/// Folders that programs fill, and fill again when they are gone.
const MADE: &str = "node_modules bower_components Pods vendor dist build out target DerivedData coverage test-results \
    playwright-report blob-report storybook-static venv __pycache__ .venv .tox .next .nuxt .output .svelte-kit .astro .vite .turbo \
    .cache .parcel-cache .nyc_output .pytest_cache .mypy_cache .ruff_cache .gradle .kotlin .build .swiftpm .dart_tool .expo \
    .vercel .wrangler .terraform .idea .vs";

/// How large the working copies are, as far as they were counted.
#[derive(Default)]
pub(crate) struct Sizes(Mutex<HashMap<PathBuf, Size>>);

#[derive(Clone, Copy)]
struct Size {
    asked: Instant,
    bytes: Option<u64>,
}

impl Sizes {
    fn all(&self) -> std::sync::MutexGuard<'_, HashMap<PathBuf, Size>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// `true`: somebody has to count it now.
    fn ask(&self, folder: &Path) -> (Option<u64>, bool) {
        let mut all = self.all();
        let bytes = match all.get(folder) {
            Some(known) if known.asked.elapsed() < SIZE_KEPT => return (known.bytes, false),
            known => known.and_then(|known| known.bytes),
        };
        all.insert(folder.to_owned(), Size { asked: Instant::now(), bytes });
        (bytes, true)
    }

    fn keep(&self, folder: &Path, bytes: Option<u64>) {
        let mut all = self.all();
        match bytes {
            Some(_) => all.insert(folder.to_owned(), Size { asked: Instant::now(), bytes }),
            None => all.remove(folder),
        };
    }
}

/// What a folder takes on the disk. Links count for nothing, and neither does a file that lies elsewhere as well under another name.
/// `None`: nobody needs to know any more.
fn weigh(folder: &Path, is_wanted: impl Fn() -> bool) -> Option<u64> {
    let mut bytes = 0;
    let mut waiting = vec![folder.to_owned()];
    while let Some(folder) = waiting.pop() {
        if !is_wanted() {
            return None;
        }
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let Ok(about) = entry.metadata() else { continue };
            if about.is_dir() {
                waiting.push(entry.path());
            } else if about.nlink() == 1 {
                bytes += about.blocks() * 512;
            }
        }
    }
    Some(bytes)
}

/// The branch in which everything comes together. Whoever has not pulled or not pushed yet has two states of it, here and on the server.
struct Trunk {
    name: String,
    /// The one that is further comes first.
    states: Vec<String>,
}

/// The branch as it is on the server and as it is here, as far as there is one.
async fn states_of(folder: &Path, name: &str) -> Vec<String> {
    let mut states = Vec::new();
    for state in [format!("refs/remotes/origin/{name}"), format!("refs/heads/{name}")] {
        if trees::say(folder, &["rev-parse", "--verify", "--quiet", &state]).await.is_ok() {
            states.push(state);
        }
    }
    states
}

async fn trunk_of(folder: &Path, own: Option<&str>) -> Option<Trunk> {
    let server = trees::say(folder, &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).await.unwrap_or_default();
    let server = server.trim().split_once('/').map(|(_, name)| name);
    for name in server.into_iter().chain(["main", "master"]).chain(own) {
        let mut states = states_of(folder, name).await;
        if let [there, here] = states.as_slice()
            && let Some((0, 1..)) = apart(folder, there, here).await
        {
            states.reverse();
        }
        if !states.is_empty() {
            return Some(Trunk { name: name.to_owned(), states });
        }
    }
    None
}

/// How many commits only the one has, and how many only the other.
async fn apart(folder: &Path, one: &str, other: &str) -> Option<(u32, u32)> {
    let said = trees::say(folder, &["rev-list", "--left-right", "--count", &format!("{one}...{other}")]).await.ok()?;
    let mut numbers = said.split_whitespace().map(|number| number.parse().ok());
    numbers.next().flatten().zip(numbers.next().flatten())
}

/// Whether merging it would change nothing there: also when its commits have become a single other one. Only looked at: whatever git
/// writes for this goes into a folder of ours.
async fn is_in(main: &str, copy: &Path) -> bool {
    let Ok(place) = tempfile::tempdir() else { return false };
    let objects = trees::say(copy, &["rev-parse", "--path-format=absolute", "--git-path", "objects"]).await;
    let Ok(objects) = objects else { return false };
    let own = [
        ("GIT_OBJECT_DIRECTORY", place.path().as_os_str()),
        ("GIT_ALTERNATE_OBJECT_DIRECTORIES", objects.trim().as_ref()),
    ];
    let merged = trees::git_with(copy, &["merge-tree", "--write-tree", main, "HEAD"], &own).await;
    let merged = merged.ok().filter(|said| said.status.success());
    let merged = merged.and_then(|said| String::from_utf8(said.stdout).ok());
    let there = trees::say(copy, &["rev-parse", &format!("{main}^{{tree}}")]).await.ok();
    merged.zip(there).is_some_and(|(merged, there)| merged.lines().next() == Some(there.trim()))
}

/// The same bytes lie in both places. They are only compared, and nobody is told what they are.
fn is_same(one: &Path, other: &Path) -> bool {
    let (Ok(about), Ok(there)) = (one.symlink_metadata(), other.symlink_metadata()) else { return false };
    if about.is_symlink() || there.is_symlink() {
        return std::fs::read_link(one).ok().is_some_and(|to| std::fs::read_link(other).ok() == Some(to));
    }
    let is_as_long = about.is_file() && there.is_file() && about.len() == there.len() && about.len() <= LARGE;
    is_as_long && std::fs::read(one).ok().is_some_and(|bytes| std::fs::read(other).ok() == Some(bytes))
}

/// What of a folder that git leaves out would be gone for good.
fn is_lost(copy: &Path, main: &Path, way: &str) -> bool {
    let Some(folder) = way.strip_suffix('/') else {
        return folder::is_of_somebody(way) && !is_same(&copy.join(way), &main.join(way));
    };
    let name = folder.rsplit('/').next().unwrap_or_default();
    if MADE.split(' ').any(|made| made == name) || copy.join(folder).join("CACHEDIR.TAG").exists() {
        return false;
    }
    let files = files_below(&copy.join(folder));
    files.is_none_or(|files| {
        let ways = files.iter().filter_map(|file| file.strip_prefix(copy).ok());
        ways.into_iter()
            .any(|way| folder::is_of_somebody(&way.to_string_lossy()) && !is_same(&copy.join(way), &main.join(way)))
    })
}

/// Every file below a folder, or nothing when there are too many.
fn files_below(folder: &Path) -> Option<Vec<PathBuf>> {
    let mut files = Vec::new();
    let mut waiting = vec![folder.to_owned()];
    while let Some(folder) = waiting.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => waiting.push(entry.path()),
                _ => files.push(entry.path()),
            }
            if files.len() + waiting.len() > MANY {
                return None;
            }
        }
    }
    Some(files)
}

fn few(all: impl Iterator<Item = String>) -> Vec<String> {
    all.take(MOST_NAMES).collect()
}

/// The newest of these moments: when the copy has got its last commit or was made, and when a file changed that is in none.
fn latest(tree: &Tree, log: Option<&Path>, changed: &[String]) -> Option<String> {
    let at = |about: Metadata| about.modified().ok();
    let files = changed.iter().filter_map(|way| Path::new(&tree.path).join(way).metadata().ok()).filter_map(at);
    let moves = log.and_then(|log| log.metadata().ok()).and_then(at);
    let last: Option<SystemTime> = files.chain(moves).max();
    last.and_then(|at| Timestamp::try_from(at).ok()).map(|at| at.to_string()).or_else(|| tree.at.clone())
}

/// What is known of the project before one looks into its copies.
struct Around {
    main: PathBuf,
    trunk: Option<Trunk>,
    server: bool,
    /// git merges here without help. A repository may name programs for that, and agents can write there as well, so where one is named
    /// nothing is merged for a try.
    merges_alone: bool,
}

async fn look(mut tree: Tree, around: &Around) -> Worktree {
    let path = PathBuf::from(&tree.path);
    if tree.gone {
        return Worktree { tree, ..Worktree::default() };
    }
    let said = folder::ask(&path).await.ok().flatten();
    let mut unsure = said.is_none();
    let said = said.unwrap_or_default();
    let mut changed: Vec<String> = said.states.keys().cloned().collect();
    changed.sort();
    tree.changed = changed.len();
    let log = trees::say(&path, &["rev-parse", "--path-format=absolute", "--git-path", "logs/HEAD"]).await.ok();
    let log = log.map(|log| PathBuf::from(log.trim()));
    let touched = latest(&tree, log.as_deref(), &changed);
    let mut copy = Worktree { files: few(changed.into_iter()), touched, ..Worktree::default() };

    let is_trunk = |trunk: &Trunk| tree.branch.as_ref() == Some(&trunk.name);
    let trunk = around.trunk.as_ref().filter(|trunk| !is_trunk(trunk));
    if let Some(trunk) = trunk {
        copy.from_main = apart(&path, "HEAD", &trunk.states[0]).await;
        copy.merged = match copy.from_main {
            // It is new, or everything is there. What was committed here tells the one from the other.
            Some((0, _)) => {
                log.is_some_and(|log| std::fs::read_to_string(log).is_ok_and(|log| log.contains("\tcommit")))
            }
            Some(_) if !around.merges_alone => false,
            Some(_) => {
                let mut merged = false;
                for state in &trunk.states {
                    merged = merged || is_in(state, &path).await;
                }
                merged
            }
            None => false,
        };
    }
    // Without a server, all commits of the main branch would be only here, and that is nothing to be told.
    if around.server || trunk.is_some() {
        let mut words = vec!["log", "--format=%s", MOST_COMMITS, "HEAD", "--not", "--remotes"];
        words.extend(trunk.iter().flat_map(|trunk| &trunk.states).map(String::as_str));
        let only_here = trees::say(&path, &words).await;
        // On a branch nothing is lost with the copy, and one that has no commit yet has nothing to be told.
        unsure |= tree.branch.is_none() && only_here.is_err();
        let only_here = only_here.unwrap_or_default();
        copy.alone = only_here.lines().count();
        copy.commits = few(only_here.lines().map(str::to_owned));
    }
    if tree.branch.is_none() && copy.alone > 0 {
        let branches = trees::say(&path, &["for-each-ref", "--count=1", "--contains", "HEAD", "refs/heads"]).await;
        unsure |= branches.is_err();
        copy.adrift = branches.is_ok_and(|branches| branches.trim().is_empty());
    }
    if !tree.main {
        let main = around.main.clone();
        let lost = tokio::task::spawn_blocking(move || {
            let mut lost: Vec<_> = said.quiet.into_iter().filter(|way| is_lost(&path, &main, way)).collect();
            lost.sort();
            lost
        });
        let lost = lost.await;
        unsure |= lost.is_err();
        copy.unknown = lost.unwrap_or_default();
    }
    (copy.tree, copy.unsure) = (tree, unsure);
    copy
}

/// Branches that lie in no folder, the newest first.
async fn branches_of(folder: &Path, trunk: Option<&Trunk>, trees: &[Tree]) -> Vec<Branch> {
    const FORMAT: &str =
        "--format=%(objectname)%09%(refname:short)%09%(committerdate:iso-strict)%09%(contents:subject)";
    let Ok(all) =
        trees::say(folder, &["for-each-ref", "--sort=-committerdate", MOST_BRANCHES, FORMAT, "refs/heads"]).await
    else {
        return Vec::new();
    };
    let states: Vec<&str> = trunk.iter().flat_map(|trunk| &trunk.states).map(String::as_str).collect();
    let mut merged = HashSet::new();
    for state in &states {
        let said =
            trees::say(folder, &["for-each-ref", "--format=%(refname:short)", "--merged", state, "refs/heads"]).await;
        merged.extend(said.unwrap_or_default().lines().map(str::to_owned));
    }
    // The last commit of a branch is here only when any of them is.
    let words: Vec<&str> = ["rev-list", "--branches", "--not", "--remotes"].into_iter().chain(states).collect();
    let alone = trees::say(folder, &words).await.unwrap_or_default();
    let alone: HashSet<&str> = alone.lines().collect();
    let taken: HashSet<&str> = trees.iter().filter_map(|tree| tree.branch.as_deref()).collect();
    let branches = all.lines().filter_map(|line| {
        let mut pieces = line.splitn(4, '\t');
        let (tip, name, at) = (pieces.next()?, pieces.next()?, pieces.next()?);
        let subject = pieces.next().unwrap_or_default().to_owned();
        let is_free = !taken.contains(name) && trunk.is_none_or(|trunk| trunk.name != name);
        is_free.then(|| Branch {
            merged: merged.contains(name),
            alone: alone.contains(tip),
            name: name.to_owned(),
            at: at.to_owned(),
            subject,
        })
    });
    branches.collect()
}

impl Core {
    /// Every working copy of a project with what would go with it, and the branches beside them. The sizes come a little later: ask again
    /// while `counting`.
    pub async fn worktrees(self: &Arc<Self>, project: &str) -> Result<Worktrees> {
        let folder = self.project_folder(project)?;
        let trees = trees::trees_of(&folder).await?;
        let Some(around) = around(&folder, &trees).await else { return Ok(Worktrees::default()) };
        let branches = branches_of(&folder, around.trunk.as_ref(), &trees).await;
        let around = Arc::new(around);
        let few = Arc::new(Semaphore::new(AT_ONCE));
        let mut looking = JoinSet::new();
        for (place, tree) in trees.into_iter().enumerate() {
            let (few, around) = (few.clone(), around.clone());
            looking.spawn(async move {
                let _one = few.acquire_owned().await;
                (place, look(tree, &around).await)
            });
        }
        let mut copies: Vec<(usize, Worktree)> = Vec::new();
        while let Some(one) = looking.join_next().await {
            copies.push(one?);
        }
        copies.sort_by_key(|(place, _)| *place);
        let mut copies: Vec<Worktree> = copies.into_iter().map(|(_, copy)| copy).collect();
        let counting = self.count(&mut copies);
        let main = around.trunk.as_ref().map(|trunk| trunk.name.clone());
        Ok(Worktrees { main, server: around.server, copies, branches, counting })
    }

    /// Puts in the sizes that are known, and begins to count the others, one after another.
    fn count(self: &Arc<Self>, copies: &mut [Worktree]) -> bool {
        let mut waiting = Vec::new();
        for copy in copies.iter_mut().filter(|copy| !copy.tree.gone) {
            let path = PathBuf::from(&copy.tree.path);
            let (bytes, is_wanted) = self.sizes().ask(&path);
            copy.size = bytes;
            if is_wanted {
                waiting.push(path);
            }
        }
        if !waiting.is_empty() {
            // An app that ends does not wait for this.
            let core: Weak<Self> = Arc::downgrade(self);
            tokio::task::spawn_blocking(move || {
                for path in waiting {
                    let bytes = weigh(&path, || core.strong_count() > 0);
                    let Some(core) = core.upgrade() else { return };
                    core.sizes().keep(&path, bytes);
                }
            });
        }
        copies.iter().any(|copy| !copy.tree.gone && copy.size.is_none())
    }

    /// Removes a working copy, and only what can be found again: git keeps the branch, and what is in no commit makes it refuse. `lose`
    /// are the files and folders that git leaves out and that the person has seen by name. Whoever has worked there goes on in the folder
    /// of their project.
    pub async fn drop_tree(self: &Arc<Self>, project: &str, path: &str, lose: &[String]) -> Result<()> {
        let folder = self.project_folder(project)?;
        let trees = trees::trees_of(&folder).await?;
        let around = around(&folder, &trees).await;
        let tree = trees.into_iter().find(|tree| tree.path == path && !tree.main);
        let (tree, around) =
            tree.zip(around).context(word!("Такой рабочей копии нет", "There is no such working copy"))?;
        let chats = {
            let inner = self.lock();
            if inner.store.is_project(&tree.path)? {
                bail!(word!(
                    "Эта папка сама добавлена как проект. Сначала убери его из списка",
                    "This folder is a project of its own. Remove that one from the list first"
                ));
            }
            inner.store.chats_in(&tree.path)?.iter().map(|chat| inner.chat(chat)).collect::<Result<Vec<_>>>()?
        };
        if !chats.iter().all(is_quiet) {
            bail!(word!(
                "В этой рабочей копии сейчас отвечает агент",
                "An agent is answering in this working copy right now"
            ));
        }
        let copy = look(tree, &around).await;
        if copy.unsure {
            bail!(word!(
                "git не ответил, и неизвестно, что пропало бы вместе с ней. Попробуй ещё раз",
                "git did not answer, so it is not known what would be lost with it. Try again"
            ));
        }
        if copy.tree.changed > 0 {
            bail!(word!(
                "В ней есть изменения, которых нет ни в одном коммите. Сначала сохрани или убери их",
                "It has changes that are in no commit. Save or remove them first"
            ));
        }
        if copy.adrift {
            bail!(word!(
                "В ней есть коммиты, которых нет ни в одной ветке. Сначала сделай для них ветку",
                "It has commits that are in no branch. Make a branch for them first"
            ));
        }
        let unseen: Vec<&str> =
            copy.unknown.iter().filter(|way| !lose.contains(way)).map(|way| way.trim_end_matches('/')).collect();
        if !unseen.is_empty() {
            let names = unseen.join(", ");
            bail!(say!(
                "Вместе с ней пропало бы то, чего больше нигде нет: {names}",
                "This would be lost with it and is nowhere else: {names}"
            ));
        }
        let core = self.clone();
        // Whoever has asked may go away meanwhile, and half a copy would be left.
        let removing = tokio::spawn(async move {
            trees::say_for(&folder, &["worktree", "remove", &copy.tree.path], TO_REMOVE).await?;
            core.sizes().keep(Path::new(&copy.tree.path), None);
            for chat in chats {
                // It can be moved by hand as well, and the copy is gone in any case.
                let _ = core.move_chat(&chat.id, &chat.project_id, None).await;
            }
            Ok(())
        });
        removing.await?
    }
}

/// `None` where there is no git.
async fn around(folder: &Path, trees: &[Tree]) -> Option<Around> {
    let main = trees.first()?;
    let server = trees::git(folder, &["remote"]).await.is_ok_and(|said| !said.stdout.is_empty());
    let trunk = trunk_of(folder, main.branch.as_deref()).await;
    let drivers = trees::git(folder, &["config", "--get-regexp", r"^merge\..*\.driver$"]).await;
    let merges_alone = drivers.is_ok_and(|said| said.stdout.is_empty());
    Some(Around { main: PathBuf::from(&main.path), trunk, server, merges_alone })
}
