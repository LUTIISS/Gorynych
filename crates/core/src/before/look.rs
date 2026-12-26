//! What stands in a folder at this moment, and what of it is another than at the last look. With git a look is one `git status`: the
//! files that are as in the last commit lie there already, so only the others are read. Without git every file is, once.
//!
//! git is only asked. Nothing is written into a repository, no lock is taken, and no filter of it is run.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read as _;
use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _};
use std::path::Path;
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result, bail};
use sha2::{Digest as _, Sha256};

use super::kept::pressed;
use crate::folder::is_furniture;
use crate::keys::holds_a_key;
use crate::kinds;
use crate::papers;
use crate::trees::{feed, git, say as ask_git};

/// Larger ones are only named. What people and agents write is far below it.
pub(super) const LARGEST: u64 = 5 * 1024 * 1024;
/// When more than this is another at once, somebody has gone to another branch, or unpacked something.
const MOST_CHANGED: usize = 2000;
/// So much is read at a look. Without git that is the whole folder, and with it only what is in no commit.
const MOST_FILES: usize = 5000;
const MOST_BYTES: u64 = 200 * 1024 * 1024;
/// Programs make them again, and without git nobody says that they are left out.
const MADE: &[&str] =
    &["node_modules", "__pycache__", "venv", "target", "build", "dist", "Pods", "DerivedData", "bower_components"];

/// How one file stood at a moment.
#[derive(Clone, PartialEq, Eq, Debug)]
pub(super) enum Stand {
    /// It was not there.
    Nothing,
    /// With the bytes that are kept under this sum. `runs`: it may be started as a program.
    File { sum: String, runs: bool },
    /// What stood in it is not kept, and why. The rest says in which version it was, as far as that is seen from outside.
    Closed(But, String),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum But {
    Large,
    Link,
    /// git hands it out through a program, as with Git LFS: what lies in the folder is not what lies in git.
    Filter,
    /// It tells programs what to do, or what an agent may do without asking.
    Order,
    /// There is a key in it, whatever it is called. It lies in its folder and nowhere else.
    Key,
    /// It lay there already, and nobody has looked at it: git left it out until its rules were changed.
    Unseen,
}

impl Stand {
    /// For the file of what is kept.
    pub fn written(&self) -> String {
        match self {
            Self::Nothing => "-".into(),
            Self::File { sum, runs: false } => format!("644 {sum}"),
            Self::File { sum, runs: true } => format!("755 {sum}"),
            Self::Closed(But::Large, version) => format!("large {version}"),
            Self::Closed(But::Link, version) => format!("link {version}"),
            Self::Closed(But::Filter, version) => format!("filter {version}"),
            Self::Closed(But::Order, version) => format!("order {version}"),
            Self::Closed(But::Key, version) => format!("key {version}"),
            Self::Closed(But::Unseen, version) => format!("unseen {version}"),
        }
    }

    pub fn read(written: &str) -> Self {
        let (kind, rest) = written.split_once(' ').unwrap_or((written, ""));
        let rest = rest.to_owned();
        match kind {
            "644" => Self::File { sum: rest, runs: false },
            "755" => Self::File { sum: rest, runs: true },
            "large" => Self::Closed(But::Large, rest),
            "link" => Self::Closed(But::Link, rest),
            "filter" => Self::Closed(But::Filter, rest),
            "order" => Self::Closed(But::Order, rest),
            "key" => Self::Closed(But::Key, rest),
            "unseen" => Self::Closed(But::Unseen, rest),
            _ => Self::Nothing,
        }
    }

    pub fn sum(&self) -> Option<&str> {
        if let Self::File { sum, .. } = self { Some(sum) } else { None }
    }
}

/// A file that was read, and how it is seen from outside: as long as that is the same, nobody reads it again.
#[derive(Clone, PartialEq, Debug)]
pub(super) struct Row {
    pub stand: Stand,
    pub outside: String,
}

/// What the last look has seen.
#[derive(Clone, PartialEq, Debug)]
pub(super) struct Last {
    /// When it began.
    pub at: SystemTime,
    pub git: bool,
    /// The commit. Missing without git, and before the first one.
    pub head: Option<String>,
    pub branch: Option<String>,
    /// With git only those that are not as in the commit, without git all of them. By their way from the folder.
    pub files: BTreeMap<String, Row>,
}

#[derive(Debug)]
pub(super) struct Change {
    pub path: String,
    pub was: Stand,
    pub now: Stand,
    /// When somebody has touched the file for the last time. Of one that is gone nobody can say it.
    pub at: Option<SystemTime>,
}

/// What a look has read, by its sum. Pressed at once: without git the first look may read some hundred megabytes.
#[derive(Debug, Default)]
pub(super) struct Pieces {
    pub all: HashMap<String, Piece>,
    size: u64,
}

#[derive(Debug)]
pub(super) struct Piece {
    pub size: u64,
    pub pressed: Vec<u8>,
}

impl Pieces {
    /// Gives the sum.
    pub fn take(&mut self, bytes: &[u8]) -> Result<String> {
        let sum = sum_of(bytes);
        if !self.all.contains_key(&sum) {
            let size = bytes.len() as u64;
            self.size += size;
            self.all.insert(sum.clone(), Piece { size, pressed: pressed(bytes)? });
        }
        Ok(sum)
    }
}

#[derive(Debug)]
pub(super) struct Seen {
    pub now: Last,
    /// Since the last look. Empty at the first one.
    pub changes: Vec<Change>,
    pub pieces: Pieces,
    /// Too much is another at once to say what, so nothing before this look can be compared with anything after it.
    pub breaks: bool,
}

/// Why nobody looks into this folder.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum No {
    /// It is the home folder, or a whole drive.
    Everything,
    TooMuch,
}

impl std::fmt::Display for No {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(match self {
            Self::Everything => "the folder is the whole home folder or a drive",
            Self::TooMuch => "the folder has too much in it",
        })
    }
}

impl std::error::Error for No {}

pub(crate) fn sum_of(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().take(16).map(|byte| format!("{byte:02x}")).collect()
}

/// How a file is seen without opening it. A change of its name or of its rights is seen as well.
fn outside(about: &std::fs::Metadata) -> String {
    let (at, touched) = ((about.mtime(), about.mtime_nsec()), (about.ctime(), about.ctime_nsec()));
    format!("{} {} {}.{} {}.{}", about.ino(), about.len(), at.0, at.1, touched.0, touched.1)
}

/// iCloud has taken what is in it away, and whoever reads it waits until it is back.
#[cfg(target_os = "macos")]
fn is_away(about: &std::fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt as _;
    const DATALESS: u32 = 0x4000_0000;
    about.st_flags() & DATALESS != 0
}

#[cfg(not(target_os = "macos"))]
fn is_away(_: &std::fs::Metadata) -> bool {
    false
}

/// Written, moved here, or only looked at by somebody who leaves a mark on it, like the Finder and what copies a folder to other Macs.
fn touched(about: &std::fs::Metadata) -> Option<SystemTime> {
    let (seconds, rest) = (u64::try_from(about.ctime()).ok()?, u32::try_from(about.ctime_nsec()).ok()?);
    Some(SystemTime::UNIX_EPOCH + Duration::new(seconds, rest))
}

/// When a file has become what it is now. One that is older than the last look and still another was moved here, or may be started now.
fn changed_at(about: &std::fs::Metadata, last: SystemTime) -> Option<SystemTime> {
    about.modified().ok().filter(|written| *written >= last).or_else(|| touched(about))
}

/// A file as it stands there now, and what is in it when it had to be read. `None` for a folder, which is a repository of its own.
pub(super) fn read(folder: &Path, path: &str, known: Option<&Row>) -> Result<Option<(Row, Option<Vec<u8>>)>> {
    let bare = |row| Ok(Some((row, None)));
    let whole = folder.join(path);
    // A folder on the way to it may be a link by now, and then what stands there is a file of somewhere else.
    let is_link = |above: &Path| folder.join(above).symlink_metadata().is_ok_and(|about| about.is_symlink());
    if Path::new(path).ancestors().skip(1).any(is_link) {
        return bare(Row { stand: Stand::Nothing, outside: String::new() });
    }
    let about = match whole.symlink_metadata() {
        Ok(about) => about,
        // A folder on the way to it may have become a file.
        Err(problem) if matches!(problem.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory) => {
            return bare(Row { stand: Stand::Nothing, outside: String::new() });
        }
        Err(problem) => return Err(problem.into()),
    };
    if about.is_dir() {
        return Ok(None);
    }
    let outside = outside(&about);
    if let Some(known) = known.filter(|known| known.outside == outside) {
        return bare(known.clone());
    }
    let closed = |but| bare(Row { stand: Stand::Closed(but, outside.clone()), outside: outside.clone() });
    if !about.is_file() {
        return closed(But::Link);
    }
    if crate::orders::is_among_orders(Path::new(path)) {
        return closed(But::Order);
    }
    if about.len() > LARGEST || is_away(&about) {
        return closed(But::Large);
    }
    let mut bytes = Vec::with_capacity(usize::try_from(about.len())?);
    std::fs::File::open(&whole)?.take(LARGEST + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LARGEST {
        return closed(But::Large);
    }
    if holds_a_key(path, &bytes) {
        return closed(But::Key);
    }
    let runs = about.permissions().mode() & 0o100 != 0;
    Ok(Some((Row { stand: Stand::File { sum: sum_of(&bytes), runs }, outside }, Some(bytes))))
}

/// `status --porcelain=v2 --branch -z`: the commit, the branch, and the files that are not as there.
fn heard(said: &str, start: &str) -> (Option<String>, Option<String>, Vec<String>) {
    let (mut head, mut branch, mut files) = (None, None, Vec::new());
    let named = |word: &str| Some(word.to_owned()).filter(|word| !word.starts_with('('));
    for line in said.split('\0') {
        let (kind, rest) = line.split_once(' ').unwrap_or_default();
        let way = match kind {
            "#" => {
                if let Some(oid) = rest.strip_prefix("branch.oid ") {
                    head = named(oid);
                } else if let Some(name) = rest.strip_prefix("branch.head ") {
                    branch = named(name);
                }
                continue;
            }
            "?" => rest,
            // `XY sub mH mI mW hH hI way`, and `XY sub m1 m2 m3 mW h1 h2 h3 way` for what is at odds. The third word begins with
            // an S when it is a repository of its own.
            "1" | "u" if !rest.get(3..).is_some_and(|sub| sub.starts_with('S')) => {
                let pieces = if kind == "1" { 8 } else { 10 };
                let Some(way) = rest.splitn(pieces, ' ').nth(pieces - 1) else { continue };
                way
            }
            _ => continue,
        };
        // One that ends with a slash is a repository of its own.
        if let Some(way) = way.strip_prefix(start).filter(|way| !way.is_empty() && !way.ends_with('/')) {
            files.push(way.to_owned());
        }
    }
    (head, branch, files)
}

/// The names that can be handed on and that may be read at all.
fn is_ours(folder: &Path, path: &str) -> bool {
    !path.contains(['\n', '\u{fffd}']) && !papers::is_secret(&folder.join(path))
}

/// Everything below a folder that no git looks after. What programs make by themselves is left out.
fn walk(folder: &Path) -> Result<Vec<String>> {
    folder.metadata()?;
    let mut all = Vec::new();
    let mut waiting = vec![String::new()];
    while let Some(way) = waiting.pop() {
        for entry in std::fs::read_dir(folder.join(&way)).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            let path = if way.is_empty() { name.clone() } else { format!("{way}/{name}") };
            if kind.is_dir() {
                let is_left_out = MADE.contains(&name.as_str()) || is_furniture(&name) || kinds::is_package(&name);
                // `.github` and the like are written by people, `.venv` and `.next` by programs.
                let is_hidden = name.starts_with('.') && name != ".github";
                if !is_left_out && !is_hidden && !entry.path().join(".git").exists() {
                    waiting.push(path);
                }
            } else if !is_furniture(&name) {
                all.push(path);
            }
        }
        if all.len() > MOST_FILES {
            bail!(No::TooMuch);
        }
    }
    Ok(all)
}

/// Looks at the folder, and compares it with what was seen the last time.
pub(super) async fn look(folder: &Path, last: Option<Last>) -> Result<Seen> {
    let at = SystemTime::now();
    let home = std::env::home_dir().unwrap_or_default();
    let is_drive = folder.parent().is_none_or(|above| above == Path::new("/") || above == Path::new("/Volumes"));
    if is_drive || home.starts_with(folder) {
        bail!(No::Everything);
    }
    let words = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--no-renames", "--", "."];
    let (said, start) = tokio::join!(ask_git(folder, &words), ask_git(folder, &["rev-parse", "--show-prefix"]));
    let (said, start) = match said.and_then(|said| Ok((said, start?))) {
        Ok(both) => both,
        // A repository that git cannot read at this moment is not a folder without one: all of it would be copied.
        Err(problem) if folder.ancestors().any(|one| one.join(".git").exists()) => return Err(problem),
        Err(_) => {
            let here = folder.to_owned();
            let files = tokio::task::spawn_blocking(move || walk(&here)).await??;
            let files = files.into_iter().filter(|path| is_ours(folder, path)).collect();
            let now = Last { at, git: false, head: None, branch: None, files: BTreeMap::new() };
            return compare(folder, last, now, files).await;
        }
    };
    let (head, branch, files) = heard(&said, start.trim_end_matches('\n'));
    let files = files.into_iter().filter(|path| is_ours(folder, path)).collect();
    compare(folder, last, Last { at, git: true, head, branch, files: BTreeMap::new() }, files).await
}

/// `files`: those that have to be read to know how the folder stands.
async fn compare(folder: &Path, last: Option<Last>, mut now: Last, files: Vec<String>) -> Result<Seen> {
    if files.len() > MOST_FILES {
        bail!(No::TooMuch);
    }
    // With git from today on, or without it, it is another folder.
    if last.as_ref().is_some_and(|last| last.git != now.git) {
        return begin_anew(folder, now, files).await;
    }
    // Between two commits also those that are as in the commit before and after may be others.
    let between = match last.as_ref().map(|last| (&last.head, &now.head)) {
        Some((Some(before), Some(after))) if before != after => between(folder, before, after).await,
        Some((None, Some(after))) => between(folder, EMPTY, after).await,
        _ => Ok(Vec::new()),
    };
    let Ok(between) = between else { return begin_anew(folder, now, files).await };
    let known = last.as_ref().map(|last| last.files.clone()).unwrap_or_default();
    let here = folder.to_owned();
    let read_all = move || -> Result<_> {
        let (mut pieces, mut rows) = (Pieces::default(), BTreeMap::new());
        let mut look = |path: &String, rows: &mut BTreeMap<String, Row>| -> Result<()> {
            if let Some((row, bytes)) = read(&here, path, known.get(path))? {
                bytes.map(|bytes| pieces.take(&bytes)).transpose()?;
                rows.insert(path.clone(), row);
            }
            if pieces.size > MOST_BYTES { Err(No::TooMuch.into()) } else { Ok(()) }
        };
        files.iter().try_for_each(|path| look(path, &mut rows))?;
        // Not among them any more: committed, taken back, or gone.
        let others: HashSet<&String> = known.keys().chain(&between).filter(|path| !rows.contains_key(*path)).collect();
        let others: Vec<String> = others.into_iter().filter(|path| is_ours(&here, path)).cloned().collect();
        let mut quiet = BTreeMap::new();
        let is_much = others.len() > MOST_CHANGED;
        if !is_much {
            others.iter().try_for_each(|path| look(path, &mut quiet))?;
        }
        Ok((rows, (!is_much).then_some(quiet), pieces))
    };
    let (rows, quiet, mut pieces) = tokio::task::spawn_blocking(read_all).await??;
    let Some(last) = last else {
        now.files = rows;
        return Ok(Seen { now, changes: Vec::new(), pieces, breaks: false });
    };
    // How those stood before that were as in the commit then.
    let unknown = |quiet: &BTreeMap<String, Row>| -> Vec<String> {
        rows.keys().chain(quiet.keys()).filter(|path| !last.files.contains_key(*path)).cloned().collect()
    };
    let known = quiet.map(|quiet| (unknown(&quiet), quiet)).filter(|(unknown, _)| unknown.len() <= MOST_CHANGED);
    let Some((unknown, quiet)) = known else {
        now.files = rows;
        return Ok(Seen { now, changes: Vec::new(), pieces, breaks: true });
    };
    let then = match &last.head {
        Some(head) if !unknown.is_empty() => committed(folder, head, &unknown, &mut pieces).await,
        _ => Ok(HashMap::new()),
    };
    let Ok(then) = then else {
        now.files = rows;
        return Ok(Seen { now, changes: Vec::new(), pieces, breaks: true });
    };
    let was = |path: &String| last.files.get(path).map(|row| &row.stand).or_else(|| then.get(path)).cloned();
    let has_other_rules =
        rows.iter().chain(&quiet).any(|(path, row)| is_rule(path) && was(path) != Some(row.stand.clone()));
    let mut changes = Vec::new();
    for (path, row) in rows.iter().chain(&quiet) {
        let about = folder.join(path).symlink_metadata().ok();
        let was = was(path).unwrap_or_else(|| match &about {
            Some(about) if lay_there(about, last.at, has_other_rules) => Stand::Closed(But::Unseen, String::new()),
            _ => Stand::Nothing,
        });
        if was != row.stand {
            let at = about.as_ref().and_then(|about| changed_at(about, last.at));
            changes.push(Change { path: path.clone(), was, now: row.stand.clone(), at });
        }
    }
    now.files = rows;
    Ok(Seen { now, changes, pieces, breaks: false })
}

/// What git leaves out stands in it.
fn is_rule(path: &str) -> bool {
    path == ".gitignore" || path.ends_with("/.gitignore")
}

/// A file that the last look has not told of may have been there all the same, left out by git until its rules became others. Whoever
/// took it for a new one would throw it away. One that has come from elsewhere is old as well, but it was touched by that.
fn lay_there(about: &std::fs::Metadata, last: SystemTime, has_other_rules: bool) -> bool {
    let was_born = about.created().is_ok_and(|born| born < last);
    touched(about).is_some_and(|touched| touched < last) || was_born && has_other_rules
}

/// The commit of the last look is not there any more. What was before it cannot be compared.
async fn begin_anew(folder: &Path, now: Last, files: Vec<String>) -> Result<Seen> {
    let seen = Box::pin(compare(folder, None, now, files)).await?;
    Ok(Seen { breaks: true, ..seen })
}

/// The tree with nothing in it, which every repository knows.
const EMPTY: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// The files that are not the same in two commits.
async fn between(folder: &Path, before: &str, after: &str) -> Result<Vec<String>> {
    let words = ["diff-tree", "-r", "-z", "--name-only", "--no-renames", "--relative", before, after, "--", "."];
    let said = ask_git(folder, &words).await?;
    let names: Vec<String> = said.split('\0').filter(|name| !name.is_empty()).map(str::to_owned).collect();
    if names.len() > MOST_CHANGED {
        bail!("too much is another");
    }
    Ok(names)
}

/// How files stand in a folder when they are as in this commit. Those that are not in it are left out.
async fn committed(folder: &Path, head: &str, paths: &[String], pieces: &mut Pieces) -> Result<HashMap<String, Stand>> {
    let mut found = HashMap::new();
    let mut plain: Vec<(String, String, bool)> = Vec::new();
    for paths in paths.chunks(200) {
        let words: Vec<&str> = ["--literal-pathspecs", "ls-tree", "-z", head, "--"]
            .into_iter()
            .chain(paths.iter().map(String::as_str))
            .collect();
        for line in ask_git(folder, &words).await?.split('\0') {
            // `100644 blob 1a2b<tab>way`
            let Some((about, way)) = line.split_once('\t') else { continue };
            let mut words = about.split(' ');
            let (mode, id) = (words.next().unwrap_or_default(), words.nth(1).unwrap_or_default());
            match mode {
                "100644" | "100755" => plain.push((way.to_owned(), id.to_owned(), mode == "100755")),
                "120000" => _ = found.insert(way.to_owned(), Stand::Closed(But::Link, String::new())),
                _ => {}
            }
        }
    }
    let rules = rules_for(folder, plain.iter().map(|(way, ..)| way.as_str())).await?;
    let (mut alone, mut together) = (Vec::new(), Vec::new());
    for one in plain {
        match rules.get(&one.0) {
            Some(Rule::Filter) => _ = found.insert(one.0, Stand::Closed(But::Filter, String::new())),
            Some(Rule::Letters) => alone.push(one),
            None => together.push(one),
        }
    }
    let mut keep = |way: String, runs: bool, bytes: &[u8]| -> Result<()> {
        let stand = if bytes.len() as u64 > LARGEST {
            Stand::Closed(But::Large, String::new())
        } else if holds_a_key(&way, bytes) {
            Stand::Closed(But::Key, String::new())
        } else {
            Stand::File { sum: pieces.take(bytes)?, runs }
        };
        found.insert(way, stand);
        Ok(())
    };
    // Here a path begins at the top of the repository, wherever git is asked, and what stands there under the same name has other rules.
    let start = if alone.is_empty() { String::new() } else { ask_git(folder, &["rev-parse", "--show-prefix"]).await? };
    let start = start.trim_end_matches('\n');
    // Lines that end otherwise in the folder than in git. There are never many of them.
    for (way, id, runs) in alone {
        let said = git(folder, &["cat-file", "--filters", &format!("--path={start}{way}"), &id]).await?;
        if !said.status.success() {
            bail!("git does not know a file any more");
        }
        keep(way, runs, &said.stdout)?;
    }
    if !together.is_empty() {
        let wanted: String = together.iter().map(|(_, id, _)| format!("{id}\n")).collect();
        let said = feed(folder, &["cat-file", "--batch"], wanted.into_bytes()).await?;
        let mut rest = &said[..];
        for (way, _, runs) in together {
            keep(way, runs, next_object(&mut rest).context("git does not know a file any more")?)?;
        }
    }
    Ok(found)
}

/// `1a2b blob 12`, a line end, twelve bytes and another line end.
fn next_object<'a>(said: &mut &'a [u8]) -> Option<&'a [u8]> {
    let (head, rest) = said.split_at_checked(said.iter().position(|byte| *byte == b'\n')?)?;
    let size: usize = std::str::from_utf8(head).ok()?.split(' ').nth(2)?.parse().ok()?;
    let bytes = rest.get(1..=size)?;
    *said = rest.get(size + 2..).unwrap_or_default();
    Some(bytes)
}

enum Rule {
    /// Another program stands between git and the folder.
    Filter,
    /// git itself writes it with other letters or other ends of the lines.
    Letters,
}

/// Those that do not lie in the folder as they lie in git.
async fn rules_for<'a>(folder: &Path, paths: impl Iterator<Item = &'a str>) -> Result<HashMap<String, Rule>> {
    let asked: Vec<u8> = paths.flat_map(|path| [path.as_bytes(), b"\0"].concat()).collect();
    if asked.is_empty() {
        return Ok(HashMap::new());
    }
    let words = ["check-attr", "-z", "--stdin", "filter", "eol", "ident", "working-tree-encoding"];
    let said = feed(folder, &words, asked).await?;
    let said = String::from_utf8_lossy(&said).into_owned();
    // Somebody may have told git to do it with every text.
    let usual = git(folder, &["config", "--get-regexp", r"^core\.(autocrlf|eol)$"]).await?;
    let usual = String::from_utf8_lossy(&usual.stdout).to_lowercase();
    let is_usual = usual.lines().any(|line| ["core.autocrlf true", "core.eol crlf"].contains(&line));
    let mut rules = HashMap::new();
    let words: Vec<&str> = said.split('\0').collect();
    for [way, name, value] in words.as_chunks().0 {
        let is_set = !["unspecified", "unset"].contains(value);
        if *name == "filter" && is_set {
            rules.insert((*way).to_owned(), Rule::Filter);
        } else if (is_set && *value != "lf" || is_usual) && !rules.contains_key(*way) {
            rules.insert((*way).to_owned(), Rule::Letters);
        }
    }
    Ok(rules)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::process::Command;

    use super::*;

    struct Folder {
        path: PathBuf,
        _dir: tempfile::TempDir,
    }

    impl Folder {
        fn bare() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().canonicalize().unwrap().join("project");
            std::fs::create_dir(&path).unwrap();
            Self { path, _dir: dir }
        }

        fn new(files: &[(&str, &str)]) -> Self {
            let here = Self::bare();
            here.git(&["init", "-q", "-b", "main"]);
            files.iter().for_each(|(path, text)| here.write(path, text));
            here.commit();
            here
        }

        fn git(&self, words: &[&str]) {
            let me = ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null"];
            let mut run = Command::new("git");
            let run = run.env("GIT_CONFIG_GLOBAL", "/dev/null").arg("-C").arg(&self.path).args(me).args(words);
            let done = run.output().unwrap();
            assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
        }

        fn commit(&self) {
            self.git(&["add", "-A"]);
            self.git(&["commit", "-q", "--allow-empty", "-m", "x"]);
        }

        fn write(&self, path: &str, text: &str) {
            let path = self.path.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }

        fn remove(&self, path: &str) {
            std::fs::remove_file(self.path.join(path)).unwrap();
        }

        async fn look(&self, last: &Seen) -> Seen {
            look(&self.path, Some(last.now.clone())).await.unwrap()
        }
    }

    /// Each change in words: `a.ts: one, two`, with a word in place of what is not a file.
    fn told(seen: &Seen, before: &[&Seen]) -> Vec<String> {
        let pieces = || before.iter().copied().chain([seen]);
        let text = |stand: &Stand| match stand {
            Stand::Nothing => "nothing".to_owned(),
            Stand::Closed(but, _) => format!("{but:?}"),
            Stand::File { sum, runs } => {
                let pressed = &pieces().find_map(|seen| seen.pieces.all.get(sum)).expect("it is kept").pressed;
                let mut text = String::new();
                flate2::read::ZlibDecoder::new(&pressed[..]).read_to_string(&mut text).unwrap();
                format!("{text:?}{}", if *runs { " runs" } else { "" })
            }
        };
        assert!(!seen.breaks);
        seen.changes.iter().map(|one| format!("{}: {}, {}", one.path, text(&one.was), text(&one.now))).collect()
    }

    #[tokio::test]
    async fn only_what_is_not_as_in_the_commit_is_read_and_each_change_knows_what_stood_there() {
        let here = Folder::new(&[("a.txt", "one"), ("b.txt", "two"), ("src/c.txt", "three")]);
        here.write("mine.txt", "not in git");
        let first = look(&here.path, None).await.unwrap();
        assert_eq!(first.now.files.keys().collect::<Vec<_>>(), ["mine.txt"]);
        assert!(first.changes.is_empty() && !first.breaks && first.now.branch.as_deref() == Some("main"));

        here.write("a.txt", "ONE");
        here.remove("b.txt");
        here.write("новая папка/d.txt", "four");
        std::fs::set_permissions(here.path.join("src/c.txt"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let second = here.look(&first).await;
        let changes = [
            r#"a.txt: "one", "ONE""#,
            r#"b.txt: "two", nothing"#,
            r#"src/c.txt: "three", "three" runs"#,
            r#"новая папка/d.txt: nothing, "four""#,
        ];
        assert_eq!(told(&second, &[&first]), changes);
        assert!(
            second.changes[0].at.is_some() && second.changes[1].at.is_none(),
            "of one that is gone nobody knows when"
        );
        assert!(here.look(&second).await.changes.is_empty(), "nothing has happened since");

        // As in the commit again: that is a change as well.
        here.git(&["checkout", "-q", "--", "a.txt"]);
        let third = here.look(&second).await;
        assert_eq!(told(&third, &[&first, &second]), [r#"a.txt: "ONE", "one""#]);
    }

    #[tokio::test]
    async fn what_was_committed_is_no_change_and_what_came_with_a_commit_is_one() {
        let here = Folder::new(&[("a.txt", "one"), ("b.txt", "two")]);
        here.write("a.txt", "ONE");
        let first = look(&here.path, None).await.unwrap();
        here.commit();
        let second = here.look(&first).await;
        assert!(second.changes.is_empty() && second.now.head != first.now.head && second.now.files.is_empty());

        here.write("b.txt", "TWO");
        here.commit();
        let third = here.look(&second).await;
        assert_eq!(
            told(&third, &[&first, &second]),
            [r#"b.txt: "two", "TWO""#],
            "somebody has changed and committed it"
        );
        here.git(&["reset", "-q", "--hard", "HEAD~2"]);
        let fourth = here.look(&third).await;
        assert_eq!(told(&fourth, &[&first, &second, &third]), [r#"a.txt: "ONE", "one""#, r#"b.txt: "TWO", "two""#]);
    }

    #[tokio::test]
    async fn a_repository_before_its_first_commit_and_a_folder_inside_of_one_are_looked_at_too() {
        let here = Folder::bare();
        here.git(&["init", "-q", "-b", "main"]);
        here.write("a.txt", "one");
        let first = look(&here.path, None).await.unwrap();
        assert!(first.now.git && first.now.head.is_none() && first.now.files.len() == 1);
        here.commit();
        here.write("sub/b.txt", "two");
        let second = here.look(&first).await;
        assert_eq!(told(&second, &[&first]), [r#"sub/b.txt: nothing, "two""#]);

        let sub = here.path.join("sub");
        let first = look(&sub, None).await.unwrap();
        assert_eq!(first.now.files.keys().collect::<Vec<_>>(), ["b.txt"], "named from there on, and nothing beside it");
        here.write("a.txt", "ONE");
        here.write("sub/b.txt", "TWO");
        let second = look(&sub, Some(first.now.clone())).await.unwrap();
        assert_eq!(told(&second, &[&first]), [r#"b.txt: "two", "TWO""#]);
    }

    #[tokio::test]
    async fn keys_are_not_read_at_all_and_orders_links_and_large_files_are_only_named() {
        let here = Folder::new(&[("a.txt", "one")]);
        let first = look(&here.path, None).await.unwrap();
        here.write(".env", "TOKEN=1");
        here.write(".claude/settings.json", "{}");
        here.write("large.bin", &"x".repeat(usize::try_from(LARGEST).unwrap() + 1));
        std::os::unix::fs::symlink("/etc/hosts", here.path.join("link")).unwrap();
        let second = here.look(&first).await;
        assert_eq!(
            told(&second, &[]),
            [".claude/settings.json: nothing, Order", "large.bin: nothing, Large", "link: nothing, Link"]
        );
        assert!(second.pieces.all.is_empty());
    }

    /// Somebody puts it down in their notes, takes it out a minute later, and nobody thinks of us.
    #[tokio::test]
    async fn a_key_in_a_file_with_any_name_is_kept_nowhere() {
        // Put together here, so that nobody who looks for keys in this repository finds one.
        let key = format!("for the server: glpat-{}", "a1B2c3D4e5F6g7H8i9J0");
        let here = Folder::new(&[("a.txt", "one"), ("old.md", &key)]);
        let first = look(&here.path, None).await.unwrap();
        here.write("notes.txt", &key);
        here.write("old.md", "nothing any more");
        let second = here.look(&first).await;
        assert_eq!(told(&second, &[&first]), ["notes.txt: nothing, Key", r#"old.md: Key, "nothing any more""#]);
        // What was committed is read out of git and would be kept as well.
        assert_eq!(second.pieces.all.len(), 1, "only what stands there without the key");
    }

    #[tokio::test]
    async fn a_file_that_git_had_left_out_is_never_taken_for_a_new_one() {
        let here = Folder::new(&[(".gitignore", "data/\n"), ("data/mine.csv", "years of work")]);
        let first = look(&here.path, None).await.unwrap();
        here.write(".gitignore", "");
        here.write("new.txt", "new");
        let second = here.look(&first).await;
        let changes =
            [r#".gitignore: "data/\n", """#, r#"data/mine.csv: Unseen, "years of work""#, r#"new.txt: nothing, "new""#];
        assert_eq!(told(&second, &[&first]), changes);
        // Also when it was changed together with the rules.
        let here = Folder::new(&[(".gitignore", "data/\n"), ("data/mine.csv", "years of work")]);
        let first = look(&here.path, None).await.unwrap();
        here.write(".gitignore", "");
        std::fs::OpenOptions::new().append(true).open(here.path.join("data/mine.csv")).unwrap();
        std::fs::set_permissions(here.path.join("data/mine.csv"), std::fs::Permissions::from_mode(0o600)).unwrap();
        let second = here.look(&first).await;
        assert!(told(&second, &[&first]).contains(&r#"data/mine.csv: Unseen, "years of work""#.to_owned()));
    }

    #[tokio::test]
    async fn what_stands_behind_a_folder_that_has_become_a_link_is_not_read() {
        let here = Folder::new(&[("a.txt", "one")]);
        here.write("src/notes.txt", "mine");
        let first = look(&here.path, None).await.unwrap();
        let elsewhere = here.path.parent().unwrap().join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        std::fs::write(elsewhere.join("notes.txt"), "of somebody else").unwrap();
        std::fs::remove_dir_all(here.path.join("src")).unwrap();
        std::os::unix::fs::symlink(&elsewhere, here.path.join("src")).unwrap();
        let second = here.look(&first).await;
        assert_eq!(told(&second, &[&first]), ["src: nothing, Link", r#"src/notes.txt: "mine", nothing"#]);
    }

    #[tokio::test]
    async fn a_file_that_was_moved_is_gone_there_and_new_here() {
        let here = Folder::new(&[("a.txt", "one")]);
        std::thread::sleep(Duration::from_millis(20));
        let first = look(&here.path, None).await.unwrap();
        std::fs::rename(here.path.join("a.txt"), here.path.join("b.txt")).unwrap();
        let second = here.look(&first).await;
        assert_eq!(told(&second, &[&first]), [r#"a.txt: "one", nothing"#, r#"b.txt: nothing, "one""#]);
    }

    /// The Finder does, and so does what copies a folder to other Macs.
    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn whoever_only_leaves_a_mark_on_a_file_has_not_changed_it() {
        let here = Folder::new(&[("a.txt", "one"), ("old.txt", "x")]);
        std::thread::sleep(Duration::from_millis(20));
        let first = look(&here.path, None).await.unwrap();
        here.write("a.txt", "ONE");
        let written = here.path.join("a.txt").metadata().unwrap().modified().unwrap();
        std::thread::sleep(Duration::from_millis(20));
        let mark = Command::new("/usr/bin/xattr").args(["-w", "seen", "1"]).arg(here.path.join("a.txt")).status();
        assert!(mark.unwrap().success());
        std::fs::rename(here.path.join("old.txt"), here.path.join("new.txt")).unwrap();
        let second = here.look(&first).await;
        let at = |path: &str| second.changes.iter().find(|change| change.path == path).unwrap().at.unwrap();
        assert_eq!(at("a.txt"), written);
        assert!(at("new.txt") > written, "an old file that has come just now");
    }

    #[tokio::test]
    async fn what_git_hands_out_in_another_shape_is_known_as_it_lies_in_the_folder() {
        let here = Folder::new(&[
            (".gitattributes", "*.bat text eol=crlf\n*.psd filter=lfs\n"),
            ("run.bat", "echo\r\n"),
            ("face.psd", "the picture itself"),
        ]);
        let first = look(&here.path, None).await.unwrap();
        assert!(first.now.files.is_empty(), "{:?}", first.now.files);
        here.write("run.bat", "exit\r\n");
        here.write("face.psd", "another picture");
        let second = here.look(&first).await;
        assert_eq!(
            told(&second, &[&first]),
            [r#"face.psd: Filter, "another picture""#, r#"run.bat: "echo\r\n", "exit\r\n""#]
        );
    }

    /// The rules for `web/a.txt` are asked for, and not those for a file with the same name beside `web`: that one may name a program.
    #[tokio::test]
    async fn in_a_folder_of_a_repository_a_file_is_handed_out_by_its_own_rules_and_no_program_is_run() {
        let here = Folder::new(&[
            (".gitattributes", "/a.txt filter=mine\n"),
            ("a.txt", "beside it"),
            ("web/.gitattributes", "a.txt text eol=crlf\n"),
            ("web/a.txt", "one\r\n"),
        ]);
        let caught = here.path.join(".git/caught");
        here.git(&["config", "filter.mine.smudge", &format!("touch '{}'; cat", caught.display())]);
        let web = here.path.join("web");
        let first = look(&web, None).await.unwrap();
        here.write("web/a.txt", "two\r\n");
        let second = look(&web, Some(first.now.clone())).await.unwrap();
        assert!(!caught.exists(), "a program that the folder names has run");
        assert_eq!(told(&second, &[&first]), [r#"a.txt: "one\r\n", "two\r\n""#]);
    }

    #[tokio::test]
    async fn without_git_all_of_it_is_read_but_what_programs_make_by_themselves() {
        let here = Folder::bare();
        here.write("план.md", "one");
        here.write("node_modules/x/index.js", "theirs");
        here.write(".venv/lib.py", "theirs");
        here.write(".DS_Store", "x");
        let first = look(&here.path, None).await.unwrap();
        assert!(!first.now.git);
        assert_eq!(first.now.files.keys().collect::<Vec<_>>(), ["план.md"]);
        here.write("план.md", "two");
        here.write("node_modules/x/index.js", "again");
        let second = here.look(&first).await;
        assert_eq!(told(&second, &[&first]), [r#"план.md: "one", "two""#]);

        // With git from today on the old ones cannot be told apart from the new ones.
        here.git(&["init", "-q"]);
        assert!(here.look(&second).await.breaks);
    }

    #[tokio::test]
    async fn the_home_folder_a_drive_and_too_much_are_left_alone() {
        let home = std::env::home_dir().unwrap();
        for folder in [Path::new("/"), &home, home.parent().unwrap(), Path::new("/Volumes/Drive")] {
            let no = look(folder, None).await.unwrap_err();
            assert_eq!(no.downcast_ref(), Some(&No::Everything), "{}", folder.display());
        }
        let here = Folder::bare();
        (0..=MOST_FILES).for_each(|n| std::fs::write(here.path.join(n.to_string()), "").unwrap());
        assert_eq!(look(&here.path, None).await.unwrap_err().downcast_ref(), Some(&No::TooMuch));
    }
}
