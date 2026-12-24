//! Tasks of a project on GitHub, as the program `gh` of this Mac sees them, and what belongs to each: branches with
//! working copies, chats, notes and calls. Nothing is changed there, and what is found together is only a proposal.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use serde::Serialize;
use serde_json::Value;

use crate::core::Core;
use crate::notes::{self, Note};
use crate::program;
use crate::trees::{Tree, trees_of};
use crate::{say, word};

const PATIENCE: Duration = Duration::from_secs(30);
const FRESH: Duration = Duration::from_secs(3 * 60);

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Issue,
    Pull,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Checks {
    Good,
    Bad,
    Going,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Found {
    pub path: String,
    pub name: String,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub kind: Kind,
    pub number: u64,
    pub title: String,
    pub url: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    pub updated_at: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub draft: bool,
    /// In the words of GitHub: `APPROVED`, `CHANGES_REQUESTED`, `REVIEW_REQUIRED`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checks: Option<Checks>,
    /// The branch of a pull request.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// Numbers of the pull requests that close this issue, or of the issues that this one closes.
    pub with: Vec<u64>,
    /// Working copies, by path.
    pub trees: Vec<String>,
    pub chats: Vec<String>,
    pub notes: Vec<Found>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tasks {
    pub at: String,
    /// Why there are none, in words for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    pub tasks: Vec<Task>,
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

fn names(value: &Value, key: &str) -> Vec<String> {
    value.as_array().into_iter().flatten().map(|one| text(&one[key])).filter(|name| !name.is_empty()).collect()
}

fn numbers(value: &Value) -> Vec<u64> {
    value.as_array().into_iter().flatten().filter_map(|one| one["number"].as_u64()).collect()
}

fn task(kind: Kind, of: &Value) -> Option<Task> {
    Some(Task {
        kind,
        number: of["number"].as_u64()?,
        title: text(&of["title"]),
        url: text(&of["url"]),
        labels: names(&of["labels"], "name"),
        assignees: names(&of["assignees"], "login"),
        updated_at: text(&of["updatedAt"]),
        draft: of["isDraft"] == true,
        review: Some(text(&of["reviewDecision"])).filter(|said| !said.is_empty()),
        checks: checks(&of["statusCheckRollup"]),
        branch: of["headRefName"].as_str().map(str::to_owned),
        with: numbers(
            &of[if kind == Kind::Issue { "closedByPullRequestsReferences" } else { "closingIssuesReferences" }],
        ),
        trees: Vec::new(),
        chats: Vec::new(),
        notes: Vec::new(),
    })
}

/// Of many checks the worst counts.
fn checks(list: &Value) -> Option<Checks> {
    let list = list.as_array().filter(|list| !list.is_empty())?;
    let ends: Vec<String> = list
        .iter()
        .map(|check| {
            // Two kinds of checks speak in two ways.
            let said = [&check["conclusion"], &check["state"], &check["status"]].map(text);
            said.into_iter().find(|said| !said.is_empty()).unwrap_or_default()
        })
        .collect();
    let any = |words: &[&str]| ends.iter().any(|end| words.contains(&end.as_str()));
    Some(if any(&["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]) {
        Checks::Bad
    } else if any(&["IN_PROGRESS", "QUEUED", "PENDING", "WAITING", "EXPECTED", "REQUESTED", ""]) {
        Checks::Going
    } else {
        Checks::Good
    })
}

/// `12-fix-login` and `feature/issue_12`, and not `v2.12`.
fn names_number(branch: &str, number: u64) -> bool {
    let is_part = |letter: char| !letter.is_ascii_digit() && letter != '.';
    branch.split(is_part).any(|part| part.parse() == Ok(number))
}

fn belong(task: &mut Task, trees: &[Tree], notes: &[Arc<Note>]) {
    let is_ours = |tree: &&Tree| {
        tree.branch.as_ref().is_some_and(|branch| {
            task.branch.as_ref() == Some(branch) || task.kind == Kind::Issue && names_number(branch, task.number)
        })
    };
    task.trees = trees.iter().filter(is_ours).map(|tree| tree.path.clone()).collect();
    let mut found: Vec<&Arc<Note>> =
        notes.iter().filter(|note| note.names_task(task.number, &task.url)).take(6).collect();
    for note in notes::about(&task.title, notes) {
        if !found.iter().any(|known| known.path == note.path) {
            found.push(note);
        }
    }
    task.notes = found
        .into_iter()
        .map(|note| Found { path: note.path.to_string_lossy().into_owned(), name: note.name() })
        .collect();
}

async fn ask_github(folder: &Path, what: &str, fields: &str) -> Result<Vec<Value>> {
    let program = program::find("gh").context(word!(
        "На этом Mac нет программы gh. Её ставят командой brew install gh",
        "The program gh is not on this Mac. Install it with brew install gh"
    ))?;
    let mut run = program::command(&program);
    run.args([what, "list", "--state", "open", "--limit", "80", "--json", fields]).current_dir(folder);
    let said = program::ask(run, PATIENCE).await?;
    if !said.status.success() {
        let problem = String::from_utf8_lossy(&said.stderr).into_owned();
        if problem.contains("gh auth login") {
            bail!(word!(
                "Программа gh не вошла в GitHub. Набери в Терминале: gh auth login",
                "The program gh is not signed in to GitHub. Type in Terminal: gh auth login"
            ));
        }
        if problem.contains("no git remotes") || problem.contains("not a git repository") {
            bail!(word!("У этого проекта нет репозитория на GitHub", "This project has no repository on GitHub"));
        }
        // A repository can live without issues.
        if problem.contains("has disabled issues") {
            return Ok(Vec::new());
        }
        bail!(say!(
            "GitHub не ответил: {}",
            "GitHub did not answer: {}",
            problem.lines().next().unwrap_or(word!("без причины", "no reason given"))
        ));
    }
    Ok(serde_json::from_slice(&said.stdout).unwrap_or_default())
}

/// What was heard the last time, by project.
pub type Heard = std::collections::HashMap<String, (Instant, Tasks)>;

impl Core {
    pub async fn tasks(self: &Arc<Self>, project: &str, anew: bool) -> Result<Tasks> {
        let folder = self.project_folder(project)?;
        let known = self.heard_tasks().get(project).filter(|(when, _)| !anew && when.elapsed() < FRESH).cloned();
        let mut tasks = match known {
            Some((_, tasks)) => tasks,
            None => {
                let issues = "number,title,url,labels,assignees,updatedAt,closedByPullRequestsReferences";
                let pulls = "number,title,url,labels,assignees,updatedAt,isDraft,reviewDecision,statusCheckRollup,headRefName,closingIssuesReferences";
                let (issues, pulls) =
                    tokio::join!(ask_github(&folder, "issue", issues), ask_github(&folder, "pr", pulls));
                let mut tasks = Tasks { at: crate::store::now(), ..Tasks::default() };
                for (kind, said) in [(Kind::Issue, issues), (Kind::Pull, pulls)] {
                    match said {
                        Ok(list) => tasks.tasks.extend(list.iter().filter_map(|one| task(kind, one))),
                        Err(problem) => tasks.problem = Some(format!("{problem:#}")),
                    }
                }
                self.heard_tasks().insert(project.to_owned(), (Instant::now(), tasks.clone()));
                tasks
            }
        };
        // What belongs to them changes all the time and lies on this Mac.
        let trees = trees_of(&folder).await.unwrap_or_default();
        let notes = self.all_notes(project).await.unwrap_or_default();
        for task in &mut tasks.tasks {
            belong(task, &trees, &notes);
            task.chats = self.lock().store.chats_about(project, task.number, &task.url)?;
        }
        Ok(tasks)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_task_is_read_as_github_writes_it() {
        let pull = json!({
            "number": 41, "title": "Вход по ссылке", "url": "https://github.com/a/b/pull/41", "isDraft": true,
            "labels": [{ "name": "ui" }], "assignees": [{ "login": "me" }], "updatedAt": "2026-12-23T10:00:00Z",
            "reviewDecision": "", "headRefName": "12-link", "closingIssuesReferences": [{ "number": 12 }],
            "statusCheckRollup": [
                { "__typename": "CheckRun", "status": "COMPLETED", "conclusion": "SUCCESS" },
                { "__typename": "StatusContext", "state": "PENDING" },
            ],
        });
        let task = task(Kind::Pull, &pull).unwrap();
        assert_eq!((task.number, task.draft, task.review, task.checks), (41, true, None, Some(Checks::Going)));
        assert_eq!(
            (task.with, task.branch.as_deref(), task.labels),
            (vec![12], Some("12-link"), vec!["ui".to_owned()])
        );
        for (list, worst) in [
            (
                json!([{ "conclusion": "SUCCESS" }, { "conclusion": "FAILURE" }, { "status": "QUEUED", "conclusion": "" }]),
                Some(Checks::Bad),
            ),
            (json!([{ "conclusion": "SUCCESS" }, { "conclusion": "SKIPPED" }]), Some(Checks::Good)),
            (json!([]), None),
        ] {
            assert_eq!(checks(&list), worst, "{list}");
        }
    }

    #[test]
    fn a_branch_belongs_to_the_task_whose_number_it_has() {
        for branch in ["12-link", "feature/12-link", "issue_12", "fix/#12", "12"] {
            assert!(names_number(branch, 12), "{branch}");
        }
        for branch in ["112-link", "v2.12", "release-1.12.0", "main", "feature/121"] {
            assert!(!names_number(branch, 12), "{branch}");
        }
    }
}
