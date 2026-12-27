//! Working copies of a project: what `git worktree` knows about them, and how far each has got. Agents can work in one of
//! them instead of the folder of the project.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Output;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde::Serialize;
use tokio::process::Command;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::core::Core;
use crate::program;
use crate::word;

const PATIENCE: Duration = Duration::from_secs(20);
/// All files of a large project are laid down for a copy, and with it go packages and what was built, a hundred thousand of them. Ended halfway it
/// would be neither there nor gone.
const FOR_A_COPY: Duration = Duration::from_secs(20 * 60);

/// How long git has for this.
fn patience(words: &[&str]) -> Duration {
    if let ["worktree", "add" | "remove", ..] = words { FOR_A_COPY } else { PATIENCE }
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tree {
    pub path: String,
    /// Missing when no branch is checked out there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// The folder that all the others belong to.
    pub main: bool,
    /// Files that are changed or new and in no commit.
    pub changed: usize,
    /// Commits that the other side does not have, and the other way round. Missing without another side.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ahead: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub behind: Option<u32>,
    /// The commit at which it stands.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head: Option<String>,
    /// The first line of that commit.
    pub subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// git remembers it, but the folder is gone.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub gone: bool,
}

pub(crate) async fn git(folder: &Path, words: &[&str]) -> Result<Output> {
    git_with(folder, words, &[]).await
}

pub(crate) async fn git_with(folder: &Path, words: &[&str], variables: &[(&str, &OsStr)]) -> Result<Output> {
    let mut run = asking(folder, words).await?;
    run.envs(variables.iter().copied());
    program::ask(run, patience(words)).await
}

async fn asking(folder: &Path, words: &[&str]) -> Result<Command> {
    let program = program::find("git").context(word!("На этом Mac нет git", "git is not on this Mac"))?;
    let mut run = program::command(&program);
    // Agents work here at the same moment: looking must not take the lock of the index away from them. And no program is started
    // that only the folder itself names, because agents write there: nobody who watches it, no hook, nobody who checks signatures.
    let quiet = ["core.fsmonitor=false", "core.hooksPath=/dev/null", "log.showSignature=false"];
    run.arg("--no-optional-locks").args(quiet.into_iter().flat_map(|one| ["-c", one]));
    let (before, command, after) = parts(words);
    run.arg("-C").arg(folder).args(before).arg(command);
    // A repository inside of this one has a config of its own, and git would go into it to see what is new there: through its filters, and
    // with whoever it names to show a difference. That it stands at another commit is seen without that.
    run.args(match command {
        "diff" => &["--ignore-submodules=dirty", "--submodule=short"][..],
        "status" => &["--ignore-submodules=dirty"],
        _ => &[],
    });
    run.args(after);
    // What is missing would be fetched, and the folder names the way there as well. A new working copy needs its files, and the person
    // has asked for it.
    if !words.starts_with(&["worktree", "add"]) {
        run.env("GIT_NO_LAZY_FETCH", "1");
    }
    // Before git takes a copy away it looks whether something has changed in it.
    if ["diff", "status", "cat-file"].contains(&command) || (command, after.first()) == ("worktree", Some(&"remove")) {
        run.envs(without_filters(&program, folder).await?);
    }
    Ok(run)
}

/// What stands before the command, like `-c name=value`, the command itself, and the rest.
fn parts<'a, 'b>(words: &'a [&'b str]) -> (&'a [&'b str], &'b str, &'a [&'b str]) {
    let mut at = 0;
    while let Some(word) = words.get(at).filter(|word| word.starts_with('-')) {
        at += if *word == "-c" { 2 } else { 1 };
    }
    let (before, rest) = words.split_at(at.min(words.len()));
    rest.split_first().map_or((before, "", &[]), |(command, after)| (before, command, after))
}

fn why(said: &Output) -> String {
    let problem = String::from_utf8_lossy(&said.stderr);
    let last = problem.lines().rfind(|line| !line.is_empty()).unwrap_or(word!("не получилось", "that did not work"));
    format!("git: {}", last.trim_start_matches("fatal: "))
}

/// Hands git something to read, and gives every byte of its answer.
pub(crate) async fn feed(folder: &Path, words: &[&str], input: Vec<u8>) -> Result<Vec<u8>> {
    let said = program::ask_with(asking(folder, words).await?, input, PATIENCE).await?;
    if !said.status.success() {
        bail!(why(&said));
    }
    Ok(said.stdout)
}

/// A file that has changed goes through a filter before it is compared or handed out, and that is a program. Those of the person stay, and
/// those that only the folder itself names are emptied: then git takes the file as it is. As long as it is not known which there are, nothing
/// is asked at all.
async fn without_filters(program: &Path, folder: &Path) -> Result<Vec<(String, String)>> {
    let mut ask = program::command(program);
    ask.arg("-C").arg(folder);
    ask.args(["config", "-z", "--show-scope", "--name-only", "--get-regexp", r"^filter\."]);
    let said = program::ask(ask, PATIENCE).await?;
    // With 1 it says that there are none.
    if !matches!(said.status.code(), Some(0 | 1)) {
        bail!(why(&said));
    }
    let said = String::from_utf8_lossy(&said.stdout);
    let (mut parts, mut names) = (said.split('\0'), BTreeSet::new());
    while let (Some(scope), Some(key)) = (parts.next(), parts.next()) {
        names.extend(key.rsplit_once('.').filter(|_| ["local", "worktree"].contains(&scope)).map(|(name, _)| name));
    }
    let emptied = [("clean", ""), ("smudge", ""), ("process", ""), ("required", "false")];
    let all = names.into_iter().flat_map(|name| emptied.map(|(key, value)| (format!("{name}.{key}"), value)));
    let mut variables = Vec::new();
    for (place, (key, value)) in all.enumerate() {
        variables.push((format!("GIT_CONFIG_KEY_{place}"), key));
        variables.push((format!("GIT_CONFIG_VALUE_{place}"), value.to_owned()));
    }
    // Not with `-c`: a name may have any letters in it.
    variables.push(("GIT_CONFIG_COUNT".into(), (variables.len() / 2).to_string()));
    Ok(variables)
}

/// What git says, or why it does not.
pub(crate) async fn say(folder: &Path, words: &[&str]) -> Result<String> {
    let said = git(folder, words).await?;
    if !said.status.success() {
        bail!(why(&said));
    }
    Ok(String::from_utf8_lossy(&said.stdout).into_owned())
}

fn listed(said: &str) -> Vec<Tree> {
    let blocks = said.split("\n\n").filter(|block| !block.trim().is_empty());
    let trees = blocks.enumerate().filter_map(|(place, block)| {
        let line = |name: &str| block.lines().find_map(|line| line.strip_prefix(name));
        // A bare one has nothing to work in.
        if block.lines().any(|line| line == "bare") {
            return None;
        }
        Some(Tree {
            path: line("worktree ")?.to_owned(),
            branch: line("branch refs/heads/").map(str::to_owned),
            // Before the first commit git says zeros.
            head: line("HEAD ").filter(|hash| hash.bytes().any(|letter| letter != b'0')).map(str::to_owned),
            main: place == 0,
            gone: line("prunable").is_some(),
            ..Tree::default()
        })
    });
    trees.collect()
}

/// From `status --porcelain=v2 --branch`.
fn look(said: &str, tree: &mut Tree) {
    tree.changed = said.lines().filter(|line| !line.starts_with('#')).count();
    let ahead_behind =
        said.lines().find_map(|line| line.strip_prefix("# branch.ab ")).and_then(|both| both.split_once(' '));
    if let Some((ahead, behind)) = ahead_behind {
        tree.ahead = ahead.trim_start_matches('+').parse().ok();
        tree.behind = behind.trim_start_matches('-').parse().ok();
    }
}

/// The working copies that git knows, without a look into any of them. None where there is no git.
pub(crate) async fn listed_in(folder: &Path) -> Result<Vec<Tree>> {
    if !folder.join(".git").exists() && git(folder, &["rev-parse"]).await.is_ok_and(|said| !said.status.success()) {
        return Ok(Vec::new());
    }
    Ok(listed(&say(folder, &["worktree", "list", "--porcelain"]).await?))
}

pub async fn trees_of(folder: &Path) -> Result<Vec<Tree>> {
    let mut trees = listed_in(folder).await?;
    let few = Arc::new(Semaphore::new(6));
    let mut looking = JoinSet::new();
    for (place, tree) in trees.iter().enumerate().filter(|(_, tree)| !tree.gone) {
        let (few, mut tree) = (few.clone(), tree.clone());
        looking.spawn(async move {
            let _one = few.acquire_owned().await;
            let path = PathBuf::from(&tree.path);
            if let Ok(said) = say(&path, &["status", "--porcelain=v2", "--branch", "--untracked-files=all"]).await {
                look(&said, &mut tree);
            }
            if let Ok(said) = say(&path, &["log", "-1", "--format=%cI%x09%s"]).await
                && let Some((at, subject)) = said.trim_end().split_once('\t')
            {
                (tree.at, tree.subject) = (Some(at.to_owned()), subject.to_owned());
            }
            (place, tree)
        });
    }
    while let Some(Ok((place, tree))) = looking.join_next().await {
        trees[place] = tree;
    }
    Ok(trees)
}

impl Core {
    pub async fn trees(&self, project: &str) -> Result<Vec<Tree>> {
        trees_of(&self.project_folder(project)?).await
    }

    /// The working copy that a new chat is to work in, if git knows it. `None` for the folder of the project itself.
    pub async fn is_tree(&self, project: &str, path: &str) -> Result<Option<String>> {
        if Path::new(path) == self.project_folder(project)? {
            return Ok(None);
        }
        let tree = self.trees(project).await?.into_iter().find(|tree| tree.path == path && !tree.gone);
        Ok(Some(tree.context(word!("Такой рабочей копии у проекта нет", "The project has no such working copy"))?.path))
    }

    /// A working copy beside the project, on a branch of its own. An old branch is taken as it is.
    pub async fn add_tree(&self, project: &str, branch: &str) -> Result<Tree> {
        let folder = self.project_folder(project)?;
        let branch = branch.trim();
        // The first, so that whatever is wrong with the folder is not told as a mistake in the name.
        let main = trees_of(&folder)
            .await?
            .into_iter()
            .next()
            .context(word!("Это не репозиторий git", "That is not a git repository"))?;
        // Only a no counts as one, and not that git has said nothing for a while.
        let says_yes = async |words: &[&str]| anyhow::Ok(git(&folder, words).await?.status.success());
        if branch.starts_with('-') || !says_yes(&["check-ref-format", "--branch", branch]).await? {
            bail!(word!("Так ветку назвать нельзя", "A branch cannot have this name"));
        }
        let main = PathBuf::from(main.path);
        let name = main.file_name().context("no name")?.to_string_lossy().into_owned();
        let place = main.with_file_name(format!("{name}-trees")).join(branch.replace('/', "-"));
        let place = place.to_string_lossy().into_owned();
        let known = says_yes(&["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).await?;
        let words: &[&str] =
            if known { &["worktree", "add", &place, branch] } else { &["worktree", "add", "-b", branch, &place] };
        say(&folder, words).await?;
        // The disk may know it under another name: /tmp is a link.
        let is_it = |tree: &Tree| tree.branch.as_deref() == Some(branch);
        trees_of(&folder)
            .await?
            .into_iter()
            .find(is_it)
            .context(word!("Рабочая копия не появилась", "The working copy did not appear"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// git asks by itself whether something has changed in a copy before it takes it away.
    #[tokio::test]
    async fn a_copy_goes_without_the_programs_that_the_folder_names() {
        let dir = tempfile::tempdir().unwrap();
        let [folder, copy] = ["site", "copy"].map(|name| dir.path().canonicalize().unwrap().join(name));
        std::fs::create_dir(&folder).unwrap();
        let git = |words: &[&str]| {
            let me = ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null"];
            let mut run = std::process::Command::new("git");
            let run = run.env("GIT_CONFIG_GLOBAL", "/dev/null").arg("-C").arg(&folder).args(me).args(words);
            assert!(run.output().unwrap().status.success(), "{words:?}");
        };
        std::fs::write(folder.join(".gitattributes"), "* filter=mine\n").unwrap();
        std::fs::write(folder.join("a.txt"), "one").unwrap();
        git(&["init", "-q"]);
        git(&["add", "-A"]);
        git(&["commit", "-q", "-m", "x"]);
        git(&["worktree", "add", "-q", copy.to_str().unwrap()]);
        let caught = folder.join(".git/caught");
        git(&["config", "filter.mine.clean", &format!("touch '{}'; cat", caught.display())]);
        // The same words and another time: git has to look into it.
        std::fs::write(copy.join("a.txt"), "one").unwrap();
        say(&folder, &["worktree", "remove", copy.to_str().unwrap()]).await.unwrap();
        assert_eq!((copy.exists(), caught.exists()), (false, false));
    }

    /// A folder that names a program for its files, and git that does not say so: it takes too long, or it has fallen over.
    #[tokio::test]
    async fn as_long_as_it_is_not_known_which_programs_a_folder_names_git_is_not_asked() {
        let dir = tempfile::tempdir().unwrap();
        let git = dir.path().join("git");
        for (script, is_known) in
            [("exit 1", true), ("printf 'local\\0filter.mine.clean\\0'", true), ("exit 128", false)]
        {
            std::fs::write(&git, format!("#!/bin/sh\n{script}\n")).unwrap();
            std::fs::set_permissions(&git, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            let said = without_filters(&git, dir.path()).await;
            assert_eq!(said.is_ok(), is_known, "{script}: {said:?}");
        }
    }

    #[test]
    fn a_copy_of_a_large_project_has_time_to_come_and_to_go() {
        let [comes, goes, looks] =
            [&["worktree", "add", "-b", "x", "/x"][..], &["worktree", "remove", "/x"], &["worktree", "list"]]
                .map(patience);
        assert_eq!((comes, looks), (goes, PATIENCE));
        assert!(comes >= Duration::from_secs(600), "twenty seconds were not enough for the files of a large project");
    }

    #[test]
    fn what_git_lists_is_read_line_by_line() {
        let said = "worktree /p/site\nHEAD abc\nbranch refs/heads/main\n\nworktree /p/site-trees/fix one\nHEAD def\nbranch refs/heads/feature/fix\n\nworktree /p/old\nHEAD fff\ndetached\nprunable gitdir file points to non-existent location\n\n";
        let trees = listed(said);
        assert_eq!(
            trees.iter().map(|tree| tree.path.as_str()).collect::<Vec<_>>(),
            ["/p/site", "/p/site-trees/fix one", "/p/old"]
        );
        assert_eq!((trees[0].main, trees[1].main), (true, false));
        assert_eq!(
            (trees[1].branch.as_deref(), trees[2].branch.as_deref(), trees[2].gone),
            (Some("feature/fix"), None, true)
        );
        assert_eq!(trees[1].head.as_deref(), Some("def"));
        assert_eq!(listed("worktree /p/new\nHEAD 0000000\nbranch refs/heads/main\n\n")[0].head, None);
        assert!(listed("worktree /p/bare\nbare\n\n").is_empty());
        let mut tree = Tree::default();
        look(
            "# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... a.ts\n? new.ts\n",
            &mut tree,
        );
        assert_eq!((tree.changed, tree.ahead, tree.behind), (2, Some(2), Some(1)));
        look("# branch.oid abc\n# branch.head main\n", &mut tree);
        assert_eq!(tree.changed, 0);
    }
}
