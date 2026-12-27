//! A small GitHub for the program `gh`, which only pretends (`crates/stand-in/src/github.rs`).

// Not every test file that has it needs all of it.
#![allow(dead_code)]

use std::path::Path;
use std::process::Command;

use gorynych_core::model::{Login, LoginStep, Push};
use serde_json::{Value, json};

use crate::common::Desk;

pub fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

pub fn address(repository: &str, kind: &str, number: u64) -> String {
    format!("https://github.com/{repository}/{kind}/{number}")
}

/// A task as GitHub writes it, with `more` over the usual. `kind` is `issues` or `pull`.
pub fn written(repository: &str, kind: &str, number: u64, more: Value) -> Value {
    let mut task = json!({
        "number": number, "title": format!("Задача {number}"), "updatedAt": "2026-12-23T10:00:00Z",
        "url": address(repository, kind, number),
        "labels": { "nodes": [] }, "assignees": { "nodes": [] }, "projectItems": { "nodes": [] },
    });
    if kind == "pull" {
        task["author"] = json!({ "login": "somebody" });
        task["headRefName"] = format!("branch-{number}").into();
        task["closingIssuesReferences"] = json!({ "nodes": [] });
    } else {
        task["closedByPullRequestsReferences"] = json!({ "nodes": [] });
    }
    for (name, value) in more.as_object().unwrap() {
        task[name] = value.clone();
    }
    task
}

impl Desk {
    /// The project of the desk is a copy of this repository.
    pub fn copy_of(&self, repository: &str) {
        git(&self.folder, &["init", "-q", "-b", "main"]);
        std::fs::write(self.folder.join("a.txt"), "one").unwrap();
        git(&self.folder, &["add", "-A"]);
        git(&self.folder, &["commit", "-q", "-m", "Первый шаг"]);
        git(&self.folder, &["remote", "add", "origin", &format!("git@github.com:{repository}.git")]);
    }

    /// What GitHub knows.
    pub fn github(&self, world: &Value) {
        let place = self.data.join("quiet/.gh");
        std::fs::create_dir_all(&place).unwrap();
        std::fs::write(place.join("world.json"), world.to_string()).unwrap();
    }

    pub fn world(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.data.join("quiet/.gh/world.json")).unwrap()).unwrap()
    }

    /// How many questions it has got.
    pub fn questions(&self) -> usize {
        std::fs::read_to_string(self.data.join("quiet/.gh/asked")).unwrap_or_default().lines().count()
    }

    /// The next step of the sign-in for the tasks.
    pub async fn sign_in_is(&mut self, step: LoginStep) -> Login {
        self.until("a step of the sign-in", |push| match push {
            Push::Login { login } if login.account_id == "tasks" && login.step == step => Some(login.clone()),
            _ => None,
        })
        .await
    }

    pub fn say_to_gh(&self, word: &str) {
        std::fs::write(self.data.join("quiet/.gh").join(word), "").unwrap();
    }

    /// With which words it was last told to sign in.
    pub fn signing(&self) -> String {
        std::fs::read_to_string(self.data.join("quiet/.gh/signing")).unwrap()
    }
}
