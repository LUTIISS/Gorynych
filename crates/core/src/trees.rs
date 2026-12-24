//! Working copies of a project: what `git worktree` knows about them, and how far each has got. Agents can work in one of
//! them instead of the folder of the project.

use std::path::{Path, PathBuf};
use std::process::Output;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde::Serialize;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::core::Core;
use crate::program;
use crate::word;

const PATIENCE: Duration = Duration::from_secs(20);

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
    /// The last commit.
    pub subject: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// git remembers it, but the folder is gone.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub gone: bool,
}

pub(crate) async fn git(folder: &Path, words: &[&str]) -> Result<Output> {
    let program = program::find("git").context(word!("На этом Mac нет git", "git is not on this Mac"))?;
    let mut run = program::command(&program);
    // Agents work here at the same moment: looking must not take the lock of the index away from them.
    run.arg("--no-optional-locks").arg("-C").arg(folder).args(words);
    program::ask(run, PATIENCE).await
}

/// What git says, or why it does not.
pub(crate) async fn say(folder: &Path, words: &[&str]) -> Result<String> {
    let said = git(folder, words).await?;
    if !said.status.success() {
        let problem = String::from_utf8_lossy(&said.stderr);
        bail!(
            "git: {}",
            problem
                .lines()
                .rfind(|line| !line.is_empty())
                .unwrap_or(word!("не получилось", "that did not work"))
                .trim_start_matches("fatal: ")
        );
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

pub async fn trees_of(folder: &Path) -> Result<Vec<Tree>> {
    if !folder.join(".git").exists() && git(folder, &["rev-parse"]).await.is_ok_and(|said| !said.status.success()) {
        return Ok(Vec::new());
    }
    let mut trees = listed(&say(folder, &["worktree", "list", "--porcelain"]).await?);
    let few = Arc::new(Semaphore::new(6));
    let mut looking = JoinSet::new();
    for (place, tree) in trees.iter().enumerate().filter(|(_, tree)| !tree.gone) {
        let (few, mut tree) = (few.clone(), tree.clone());
        looking.spawn(async move {
            let _one = few.acquire_owned().await;
            let path = PathBuf::from(&tree.path);
            if let Ok(said) = say(&path, &["status", "--porcelain=v2", "--branch"]).await {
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
        if branch.starts_with('-') || say(&folder, &["check-ref-format", "--branch", branch]).await.is_err() {
            bail!(word!("Так ветку назвать нельзя", "A branch cannot have this name"));
        }
        let main = trees_of(&folder)
            .await?
            .into_iter()
            .next()
            .context(word!("Это не репозиторий git", "That is not a git repository"))?;
        let main = PathBuf::from(main.path);
        let name = main.file_name().context("no name")?.to_string_lossy().into_owned();
        let place = main.with_file_name(format!("{name}-trees")).join(branch.replace('/', "-"));
        let place = place.to_string_lossy().into_owned();
        let known = say(&folder, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).await.is_ok();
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

    /// Only one without unsaved work: git itself refuses to drop the others, and nobody insists.
    pub async fn drop_tree(&self, project: &str, path: &str) -> Result<()> {
        let folder = self.project_folder(project)?;
        let tree = trees_of(&folder).await?.into_iter().find(|tree| tree.path == path && !tree.main);
        let tree = tree.context(word!("Такой рабочей копии нет", "There is no such working copy"))?;
        if self.lock().store.works_in(&tree.path)? {
            bail!(word!(
                "В этой рабочей копии сейчас отвечает агент",
                "An agent is answering in this working copy right now"
            ));
        }
        if tree.changed > 0 {
            bail!(word!(
                "В ней есть изменения, которых нет ни в одном коммите. Сначала сохрани или убери их",
                "It has changes that are in no commit. Save or remove them first"
            ));
        }
        say(&folder, &["worktree", "remove", &tree.path]).await.map(drop)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
