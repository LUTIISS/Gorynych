//! The history of a project as git has it: which commit came out of which, which branches lead there, and which chat has made it. Nothing is changed
//! here, and git is asked through `trees.rs`, so nothing that only the folder itself names is started for it.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, MutexGuard, PoisonError};

use anyhow::{Context, Result, bail};
use serde::Serialize;

use crate::core::Core;
use crate::github;
use crate::model::ChatEvent;
use crate::traces;
use crate::trees;
use crate::word;
use crate::worktrees;

/// So many commits at most. Nobody goes further back line by line.
const MOST: usize = 2000;
/// Of what a commit has changed in one file, in letters.
const LONGEST: usize = 200_000;
/// Between the parts of a line, and at its end. Nobody types them into the message of a commit.
const PART: char = '\u{1f}';
const END: char = '\u{1e}';

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct History {
    /// The newest first, and never one before what came out of it.
    pub commits: Vec<HistoryStep>,
    /// There are older ones.
    pub more: bool,
    /// The branch in which everything comes together, and the commit at which it stands: here or on the server, whichever is further.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trunk: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tip: Option<String>,
    /// So many branches are only on a server, and were not asked for.
    pub others: usize,
}

/// One commit.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryStep {
    pub hash: String,
    pub parents: Vec<String>,
    pub subject: String,
    /// As git has it. Agents commit in the name of the person.
    pub who: String,
    /// By the address that the person has in git here.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mine: bool,
    /// When it came to be where it is. Of one that was moved this is later than the day on which it was written.
    pub at: String,
    /// No server has it yet, as far as git knows. Never said where there is no server at all.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub alone: bool,
    /// What leads right to it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub names: Vec<HistoryName>,
    /// The chat in which it was made, and the member who did it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct HistoryName {
    pub kind: HistoryNameKind,
    /// Without `refs/heads/` and its like. That of another place begins with the name of the place: `origin/main`.
    pub name: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HistoryNameKind {
    Branch,
    /// Where a branch stands elsewhere, as far as git has heard of it the last time.
    Remote,
    Tag,
}

/// What one commit has changed.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct HistoryChanges {
    /// What its message says below the first line, without the lines at its end that are for programs.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub body: String,
    pub files: Vec<HistoryFile>,
    /// On GitHub, if the project has a repository there and this commit is in it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct HistoryFile {
    pub path: String,
    /// Lines. Missing for what has no lines, like a picture.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub added: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed: Option<u32>,
}

/// A commit that a command in a chat has told of, by the beginning of its name.
#[derive(Clone)]
struct Made {
    hash: String,
    chat: String,
    member: Option<String>,
}

/// What was asked for the last time: of which project, how many, and whether with those that are only on a server. With it where every branch stood
/// then, and what git had said.
pub(crate) type Pasts = HashMap<(String, usize, bool), (String, History)>;

/// For each chat the last event that was looked at, and what was found up to there.
#[derive(Default)]
pub(crate) struct Makers(HashMap<String, (i64, Vec<Made>)>);

fn is_hash(word: &str) -> bool {
    (7..=64).contains(&word.len()) && word.bytes().all(|letter| letter.is_ascii_hexdigit())
}

/// `HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`.
fn names(said: &str) -> Vec<HistoryName> {
    let one = |word: &str| {
        let word = word.trim().trim_start_matches("HEAD -> ").trim_start_matches("tag: ");
        let kinds = [
            ("refs/heads/", HistoryNameKind::Branch),
            ("refs/remotes/", HistoryNameKind::Remote),
            ("refs/tags/", HistoryNameKind::Tag),
        ];
        let (name, kind) = kinds.iter().find_map(|(begin, kind)| Some((word.strip_prefix(begin)?, *kind)))?;
        // It only says which one is meant when nobody says which.
        (!name.ends_with("/HEAD")).then(|| HistoryName { kind, name: name.to_owned() })
    };
    said.split(',').filter_map(one).collect()
}

fn read(said: &str, me: &str) -> Vec<HistoryStep> {
    let one = |line: &str| {
        let mut parts = line.trim_start_matches('\n').split(PART);
        let mut next = || parts.next().unwrap_or_default().to_owned();
        let (hash, parents, who, mail, at, leads, subject) = (next(), next(), next(), next(), next(), next(), next());
        is_hash(&hash).then(|| HistoryStep {
            hash,
            parents: parents.split_whitespace().map(str::to_owned).collect(),
            subject,
            who,
            mine: !me.is_empty() && mail.eq_ignore_ascii_case(me),
            at,
            names: names(&leads),
            ..HistoryStep::default()
        })
    };
    said.split(END).filter_map(one).collect()
}

/// `12<tab>3<tab>path`, with `-` for what has no lines. With `-z` a file that has moved comes in three pieces: nothing, its old name, its new one.
fn files(said: &str) -> Vec<HistoryFile> {
    let mut found = Vec::new();
    let mut pieces = said.split('\0');
    while let Some(piece) = pieces.next() {
        let mut parts = piece.trim_start_matches('\n').splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (parts.next(), parts.next(), parts.next()) else { continue };
        let path = if path.is_empty() {
            let _before = pieces.next();
            pieces.next().unwrap_or_default()
        } else {
            path
        };
        found.push(HistoryFile { path: path.to_owned(), added: added.parse().ok(), removed: removed.parse().ok() });
    }
    found
}

/// As git shows it itself, without a program that the folder names for it.
const PLAIN: [&str; 4] = ["--no-color", "--no-ext-diff", "--no-textconv", "-M"];

/// What a commit is compared with: the one it came out of, of a merge the one that it went into, and of the very first one nothing at all.
async fn before(folder: &Path, hash: &str) -> Result<String> {
    match commit_at(folder, &format!("{hash}^1")).await {
        Some(parent) => Ok(parent),
        None => Ok(trees::say(folder, &["hash-object", "-t", "tree", "/dev/null"]).await?.trim().to_owned()),
    }
}

/// Where a history begins beside the branches of this Mac: their other sides, and whoever stands at a commit without a branch.
async fn ends(folder: &Path) -> Vec<String> {
    let above = trees::say(folder, &["for-each-ref", "--format=%(upstream)", "refs/heads"]).await.unwrap_or_default();
    let above = above.lines().filter(|name| name.starts_with("refs/remotes/")).map(str::to_owned);
    let copies = trees::listed_in(folder).await.unwrap_or_default();
    let alone = copies.into_iter().filter(|tree| tree.branch.is_none()).filter_map(|tree| tree.head);
    let mut there = Vec::new();
    for end in above.chain(alone) {
        // One that is remembered and gone would end the whole question.
        if !there.contains(&end) && commit_at(folder, &end).await.is_some() {
            there.push(end);
        }
    }
    there
}

async fn commit_at(folder: &Path, name: &str) -> Option<String> {
    let said = trees::git(folder, &["rev-parse", "--verify", "--quiet", &format!("{name}^{{commit}}")]).await.ok()?;
    said.status.success().then(|| String::from_utf8_lossy(&said.stdout).trim().to_owned())
}

async fn read_past(folder: &Path, most: usize, everybody: bool) -> Result<History> {
    let ends = ends(folder).await;
    let mut from = vec!["HEAD", "--branches"];
    if everybody {
        from.push("--remotes");
    }
    from.extend(ends.iter().map(String::as_str));
    let me = trees::say(folder, &["config", "user.email"]).await.unwrap_or_default();
    let format = format!("--format=%H{PART}%P{PART}%an{PART}%ae{PART}%cI{PART}%D{PART}%s{END}");
    let count = format!("--max-count={}", most + 1);
    let ask = [&["log", "--date-order", "--decorate=full", &count, &format][..], &from, &["--"]].concat();
    let mut commits = read(&trees::say(folder, &ask).await?, me.trim());
    let more = commits.len() > most;
    commits.truncate(most);

    let servers = trees::say(folder, &["for-each-ref", "--format=%(refname)", "refs/remotes"]).await?;
    let servers: Vec<_> = servers.lines().filter(|name| !name.ends_with("/HEAD")).collect();
    let others = if everybody { 0 } else { servers.iter().filter(|name| !ends.iter().any(|end| end == *name)).count() };
    let alone = if servers.is_empty() {
        String::new()
    } else {
        trees::say(folder, &[&["rev-list", &count][..], &from, &["--not", "--remotes", "--"]].concat()).await?
    };
    let alone: HashSet<&str> = alone.lines().collect();
    for step in &mut commits {
        step.alone = alone.contains(step.hash.as_str());
    }
    let own = trees::say(folder, &["symbolic-ref", "--short", "--quiet", "HEAD"]).await.unwrap_or_default();
    let trunk = worktrees::trunk_of(folder, Some(own.trim()).filter(|own| !own.is_empty())).await;
    let tip = match trunk.as_ref().and_then(|trunk| trunk.states.first()) {
        Some(state) => commit_at(folder, state).await,
        None => None,
    };
    Ok(History { commits, more, trunk: trunk.map(|trunk| trunk.name), tip, others })
}

impl Core {
    /// The newest `most` of them. `everybody`: with the branches that are only on a server.
    pub async fn history(self: &Arc<Self>, project: &str, most: usize, everybody: bool) -> Result<History> {
        let folder = self.project_folder(project)?;
        if commit_at(&folder, "HEAD").await.is_none() {
            return Ok(History::default());
        }
        let most = most.clamp(1, MOST);
        let mut history = self.past_of(&folder, project, most, everybody).await?;
        let core = self.clone();
        let project = project.to_owned();
        let makers = tokio::task::spawn_blocking(move || core.makers(&project)).await??;
        for step in &mut history.commits {
            if let Some(Made { chat, member, .. }) = makers.iter().find(|made| step.hash.starts_with(&made.hash)) {
                (step.chat_id, step.member_id) = (Some(chat.clone()), member.clone());
            }
        }
        Ok(history)
    }

    /// As git has it. The page asks twice a minute, and in a project with a million commits git needs seconds to put them in order. So it is only asked
    /// again when some branch stands elsewhere than the last time.
    async fn past_of(&self, folder: &Path, project: &str, most: usize, everybody: bool) -> Result<History> {
        let refs = trees::say(folder, &["for-each-ref", "--format=%(objectname) %(refname) %(upstream)"]).await?;
        let copies = trees::say(folder, &["worktree", "list", "--porcelain"]).await.unwrap_or_default();
        let (asked, state) = ((project.to_owned(), most, everybody), format!("{refs}{copies}"));
        if let Some((known, history)) = self.pasts().get(&asked)
            && *known == state
        {
            return Ok(history.clone());
        }
        let history = read_past(folder, most, everybody).await?;
        self.pasts().insert(asked, (state, history.clone()));
        Ok(history)
    }

    fn pasts(&self) -> MutexGuard<'_, Pasts> {
        self.pasts.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Every commit that a command in a chat of this project has told of. Each chat is read once, and then only what is new in it. The core is held for one
    /// chat after the other, and not for all of them.
    fn makers(&self, project: &str) -> Result<Vec<Made>> {
        let chats: Vec<String> = {
            let inner = self.lock();
            inner.store.chats()?.into_iter().filter(|chat| chat.project == project).map(|chat| chat.id).collect()
        };
        let mut made = Vec::new();
        for chat in chats {
            let mut known = self.makers.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let (last, commits) = known.0.entry(chat.clone()).or_default();
            let events: Vec<ChatEvent> = self.lock().store.with_words(&chat, "commit", *last)?;
            *last = events.iter().map(|event| event.seq).max().unwrap_or(*last);
            let told = events.iter().flat_map(traces::hashes_in);
            commits.extend(told.map(|(hash, member)| Made { hash, chat: chat.clone(), member }));
            made.extend(commits.iter().cloned());
        }
        Ok(made)
    }

    pub async fn history_step(&self, project: &str, hash: &str) -> Result<HistoryChanges> {
        let folder = self.project_folder(project)?;
        let hash = self.step_of(&folder, hash).await?;
        let form = format!("--format=%b{PART}%(trailers:only=false)");
        let said = trees::say(&folder, &["show", "--no-patch", &form, &hash]).await?;
        let (body, trailers) = said.split_once(PART).unwrap_or((&said, ""));
        let body = body.trim();
        let body = body.strip_suffix(trailers.trim()).unwrap_or(body).trim_end().to_owned();
        let before = before(&folder, &hash).await?;
        let ask = [&["diff"][..], &PLAIN, &["-z", "--numstat", &before, &hash]].concat();
        let files = files(&trees::say(&folder, &ask).await?);
        let there = ["for-each-ref", "--count=1", "--format=%(refname)", "--contains", &hash, "refs/remotes"];
        let is_there = !trees::say(&folder, &there).await?.trim().is_empty();
        let repository = if is_there { github::repository_of(&folder).await } else { None };
        let url = repository.map(|one| format!("https://{}/{}/commit/{hash}", one.host, one.name));
        Ok(HistoryChanges { body, files, url })
    }

    /// What it has changed in one file, as git writes it.
    pub async fn history_change(&self, project: &str, hash: &str, path: &str) -> Result<String> {
        let folder = self.project_folder(project)?;
        let hash = self.step_of(&folder, hash).await?;
        let known: HashSet<String> =
            self.history_step(project, &hash).await?.files.into_iter().map(|file| file.path).collect();
        if !known.contains(path) {
            bail!(word!("В этом коммите такого файла нет", "This commit has no such file"));
        }
        // Letter by letter: a name may have signs in it that git reads as a pattern.
        let only = format!(":(top,literal){path}");
        let before = before(&folder, &hash).await?;
        let ask = [&["diff"][..], &PLAIN, &[&before, &hash, "--", &only]].concat();
        Ok(trees::say(&folder, &ask).await?.chars().take(LONGEST).collect())
    }

    async fn step_of(&self, folder: &Path, hash: &str) -> Result<String> {
        let known = if is_hash(hash) { commit_at(folder, hash).await } else { None };
        known.context(word!("Такого коммита нет", "There is no such commit"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_leads_to_a_commit_is_called_as_people_call_it() {
        let said =
            names("HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1.0");
        let said: Vec<_> = said.iter().map(|one| (one.kind, one.name.as_str())).collect();
        assert_eq!(
            said,
            [
                (HistoryNameKind::Branch, "main"),
                (HistoryNameKind::Remote, "origin/main"),
                (HistoryNameKind::Tag, "v1.0")
            ]
        );
        assert_eq!(names(""), []);
    }

    #[test]
    fn a_commit_is_read_whole_whatever_stands_in_its_words() {
        let hash = "a".repeat(40);
        let line = |subject: &str| {
            [
                &hash,
                "b1b1b1b1 c2c2c2c2",
                "Anna",
                "Anna@Example.com",
                "2026-12-27T10:00:00+03:00",
                "refs/heads/x",
                subject,
            ]
            .join("\u{1f}")
        };
        let said = format!("{}\u{1e}\n{}\u{1e}\n", line("fix: a | b\t\"c\""), line(""));
        let steps = read(&said, "anna@example.com");
        assert_eq!(steps.len(), 2);
        assert_eq!((steps[0].subject.as_str(), steps[0].parents.len(), steps[0].mine), ("fix: a | b\t\"c\"", 2, true));
        assert!(!read(&said, "")[0].mine, "whoever has no address in git is nobody here");
        assert!(read("no commit at all\u{1e}", "").is_empty());
    }

    #[test]
    fn files_that_have_moved_stand_under_their_new_name_and_a_picture_has_no_lines() {
        let said = "3\t1\tsrc/a b.ts\u{0}1\t0\t\0old.ts\0new.ts\0-\t-\tlogo.png\0";
        let files = files(said);
        let said: Vec<_> = files.iter().map(|file| (file.path.as_str(), file.added, file.removed)).collect();
        assert_eq!(said, [("src/a b.ts", Some(3), Some(1)), ("new.ts", Some(1), Some(0)), ("logo.png", None, None)]);
    }
}
