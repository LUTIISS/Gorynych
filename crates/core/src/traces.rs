//! What a chat has left behind, counted and not written by a model: commits, what is in no commit yet, a pull request, and how
//! long somebody was at work. Several chats work in one folder, so what git knows of the folder does not say who it was. What the
//! commands of the chat have printed does.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;
use jiff::Timestamp;
use serde::Serialize;

use crate::core::Core;
use crate::made::How;
use crate::model::{Body, ChatEvent};
use crate::trees;

/// What a command is called, in both languages.
const COMMANDS: [&str; 2] = ["Команда", "Command"];
/// More paths do not go to git at once.
const PATHS: usize = 200;

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Traces {
    /// Of the folder that the chat works in. Missing without git.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// Those that were made here, the newest first.
    pub commits: Vec<Commit>,
    /// How many files that were changed here are in no commit.
    pub loose: usize,
    /// The last one that was opened from here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pull: Option<Pull>,
    /// How long somebody was at work, in seconds, without waiting for the person.
    pub worked: i64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Commit {
    pub hash: String,
    pub subject: String,
    pub at: String,
    /// The event it is from.
    pub seq: i64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Pull {
    pub number: u64,
    pub url: String,
}

/// The command of an action and what it has printed.
fn command(event: &ChatEvent) -> Option<(&str, &str)> {
    match &event.body {
        Body::Tool { name, title, whole, detail: Some(detail), failed: false, .. }
            if COMMANDS.contains(&name.as_str()) =>
        {
            Some((whole.as_deref().unwrap_or(title), detail))
        }
        _ => None,
    }
}

/// What `git commit` says of itself: "[main 1a2b3c4] Fix the sign-in", the first one of all with "(root-commit)" in it.
fn commit_in(line: &str) -> Option<(&str, &str)> {
    let (place, subject) = line.trim().strip_prefix('[')?.split_once("] ")?;
    let (_, hash) = place.rsplit_once(' ')?;
    let is_hash = (7..=40).contains(&hash.len()) && hash.bytes().all(|letter| letter.is_ascii_hexdigit());
    (is_hash && !subject.is_empty()).then_some((hash, subject))
}

/// Every commit that this event tells of, and who has made it. Also those that were made anew later: then nobody finds the old one.
pub(crate) fn hashes_in(event: &ChatEvent) -> Vec<(String, Option<String>)> {
    let Some((_, printed)) = command(event).filter(|(command, _)| command.contains("commit")) else {
        return Vec::new();
    };
    printed.lines().filter_map(commit_in).map(|(hash, _)| (hash.to_owned(), event.member_id.clone())).collect()
}

/// The newest first. One that was made anew with the same words is there once.
pub(crate) fn commits_in(events: &[ChatEvent]) -> Vec<Commit> {
    let mut commits: Vec<Commit> = Vec::new();
    for event in events {
        let Some((_, printed)) = command(event).filter(|(command, _)| command.contains("commit")) else { continue };
        for (hash, subject) in printed.lines().filter_map(commit_in) {
            commits.retain(|known| known.subject != subject);
            let (hash, subject) = (hash.to_owned(), subject.to_owned());
            commits.push(Commit { hash, subject, at: event.at.clone(), seq: event.seq });
        }
    }
    commits.reverse();
    commits
}

/// The address that `gh pr create` prints.
fn pull_in(events: &[ChatEvent]) -> Option<Pull> {
    events.iter().rev().filter_map(command).filter(|(command, _)| command.contains("pr create")).find_map(
        |(_, printed)| {
            printed.split_whitespace().rev().find_map(|word| {
                let (repository, number) = word.strip_prefix("https://github.com/")?.split_once("/pull/")?;
                let number = number.split(|letter: char| !letter.is_ascii_digit()).next()?.parse().ok()?;
                let url = format!("https://github.com/{repository}/pull/{number}");
                Some(Pull { number, url })
            })
        },
    )
}

/// How long somebody was at work: from a message to the end of the answer to it, without the time in which the person was asked
/// something. What several did at once counts once.
fn worked(events: &[ChatEvent]) -> i64 {
    let mut since: HashMap<&str, i64> = HashMap::new();
    let mut spans: Vec<(i64, i64)> = Vec::new();
    for event in events {
        let Ok(at) = event.at.parse::<Timestamp>().map(Timestamp::as_second) else { continue };
        let who = event.member_id.as_deref().unwrap_or_default();
        match &event.body {
            Body::User { to, .. } | Body::Relay { to, .. } => {
                for member in to {
                    since.entry(member).or_insert(at);
                }
            }
            Body::Ask { .. } | Body::Turn { .. } => spans.extend(since.remove(who).map(|from| (from, at))),
            // Another question may still be open, and then this is not true. It is only a little time.
            Body::AskDone { .. } => _ = since.entry(who).or_insert(at),
            _ => {}
        }
    }
    spans.sort_unstable();
    let (mut sum, mut end) = (0, i64::MIN);
    for (from, to) in spans {
        sum += (to - from.max(end)).max(0);
        end = end.max(to);
    }
    sum
}

impl Core {
    pub async fn traces(self: &Arc<Self>, chat: &str) -> Result<Traces> {
        let (folder, marks, printed) = {
            let inner = self.lock();
            inner.chat(chat)?;
            let mut printed = inner.store.with_words(chat, "commit", 0)?;
            printed.extend(inner.store.with_words(chat, "/pull/", 0)?);
            printed.sort_by_key(|event| event.seq);
            printed.dedup_by_key(|event| event.seq);
            (inner.store.folder_of(chat)?, inner.store.marks(chat)?, printed)
        };
        let mut traces = Traces {
            commits: commits_in(&printed),
            pull: pull_in(&printed),
            worked: worked(&marks),
            ..Traces::default()
        };
        let Some(folder) = folder else { return Ok(traces) };
        let folder = Path::new(&folder);
        let branch = trees::say(folder, &["branch", "--show-current"]).await;
        traces.branch = branch.ok().map(|name| name.trim().to_owned()).filter(|name| !name.is_empty());
        if traces.branch.is_some() {
            let made = self.papers_of_chat(chat).await?;
            let changed =
                made.iter().filter(|made| made.how != How::Given && Path::new(&made.path).starts_with(folder));
            let mut words = vec!["status", "--porcelain", "--untracked-files=all", "--"];
            words.extend(changed.take(PATHS).map(|made| made.path.as_str()));
            // Without a path git would speak of everything there is.
            if words.len() > 4 {
                traces.loose = trees::say(folder, &words).await.map_or(0, |said| said.lines().count());
            }
        }
        Ok(traces)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::TurnStatus;

    fn event(seq: i64, member: Option<&str>, at: &str, body: Body) -> ChatEvent {
        let at = format!("2026-12-24T{at}:00Z");
        ChatEvent { seq, chat_id: "c".into(), member_id: member.map(str::to_owned), at, body }
    }

    fn ran(seq: i64, command: &str, printed: &str) -> ChatEvent {
        let body = Body::Tool {
            id: seq.to_string(),
            name: "Command".into(),
            title: command.into(),
            about: None,
            whole: None,
            detail: Some(printed.into()),
            failed: false,
        };
        event(seq, Some("a"), "10:00", body)
    }

    #[test]
    fn commits_of_a_chat_are_read_from_what_its_commands_have_printed() {
        let events = [
            ran(1, "git commit -m x", "[main (root-commit) 1a2b3c4] Первый шаг\n 1 file changed"),
            ran(2, "git add -A && git commit", "[feature/12-вход 2b3c4d5] Fix [the] sign-in\n 2 files changed"),
            ran(3, "git commit --amend", "[feature/12-вход 3c4d5e6] Fix [the] sign-in"),
            ran(4, "cat notes.txt", "[main 9999999] about a commit"),
            ran(5, "git commit -m y", "[ERROR] it did not work\n[main nothexad] No"),
        ];
        let commits = commits_in(&events);
        let found: Vec<(&str, &str)> = commits.iter().map(|one| (one.hash.as_str(), one.subject.as_str())).collect();
        assert_eq!(found, [("3c4d5e6", "Fix [the] sign-in"), ("1a2b3c4", "Первый шаг")]);
    }

    #[test]
    fn only_a_pull_request_that_was_opened_here_belongs_to_the_chat() {
        let link = "https://github.com/studio/site/pull/41";
        let opened = ran(1, "gh pr create --fill", &format!("Creating pull request\n\n{link}\n"));
        let looked = ran(2, "gh pr view 7", "https://github.com/studio/site/pull/7");
        assert_eq!(pull_in(&[opened, looked.clone()]), Some(Pull { number: 41, url: link.into() }));
        assert_eq!(pull_in(&[looked]), None);
    }

    #[test]
    fn time_at_work_is_without_the_night_in_which_an_agent_waited_for_an_answer() {
        let user = |to: &[&str]| Body::User {
            text: String::new(),
            to: to.iter().map(|id| (*id).to_owned()).collect(),
            files: Vec::new(),
            repeated: false,
            offered: false,
        };
        let ask = Body::Ask {
            id: "q".into(),
            tool: String::new(),
            title: String::new(),
            detail: String::new(),
            questions: None,
            always: None,
            beyond: Vec::new(),
            light: false,
        };
        let done = Body::AskDone { id: "q".into(), allowed: true, answers: None, withdrawn: false, auto: false };
        let turn = || Body::Turn { status: TurnStatus::Done, problem: None, works: None };
        let events = [
            event(1, None, "10:00", user(&["a", "b"])),
            // Both work at the same time.
            event(2, Some("b"), "10:05", turn()),
            event(3, Some("a"), "10:10", ask),
            event(4, Some("a"), "20:00", done),
            event(5, Some("a"), "20:02", turn()),
            event(6, None, "21:00", user(&["b"])),
            event(7, Some("b"), "21:01", turn()),
            // Nobody has asked for this one.
            event(8, Some("b"), "22:00", turn()),
        ];
        assert_eq!(worked(&events), (10 + 2 + 1) * 60);
        assert_eq!(worked(&[]), 0);
    }
}
