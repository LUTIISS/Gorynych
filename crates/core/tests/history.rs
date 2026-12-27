//! The history of a project: what git has, with the branches, and the chat that has made a commit.

mod common;
#[path = "common/github.rs"]
mod github;

use common::{Desk, member};
use github::git;
use gorynych_core::history::{History, HistoryNameKind, HistoryStep};
use gorynych_core::model::*;
use tokio::test;

/// Two branches that come together again, one that goes on alone, and a tag.
fn repository(desk: &Desk) {
    let folder = &desk.folder;
    let commit = |name: &str, words: &str| {
        std::fs::write(folder.join(name), format!("{words}\nещё строка\n")).unwrap();
        git(folder, &["add", "."]);
        git(folder, &["commit", "-q", "-m", words]);
    };
    git(folder, &["init", "-q", "-b", "main"]);
    git(folder, &["config", "user.email", "test@example.invalid"]);
    commit("a.txt", "Первый");
    git(folder, &["switch", "-q", "-c", "feature"]);
    commit("b.txt", "Вход");
    git(folder, &["switch", "-q", "main"]);
    commit("a.txt", "Цены");
    git(folder, &["merge", "-q", "--no-ff", "-m", "Вход готов", "feature"]);
    git(folder, &["tag", "v1"]);
    git(folder, &["switch", "-q", "-c", "alone"]);
    commit("папка [1].txt", "Отдельно");
    git(folder, &["switch", "-q", "main"]);
}

impl Desk {
    async fn history(&self, most: usize) -> History {
        self.core.history(&self.project, most, false).await.unwrap()
    }
}

fn subjects(history: &History) -> Vec<&str> {
    history.commits.iter().map(|commit| commit.subject.as_str()).collect()
}

fn of<'a>(history: &'a History, subject: &str) -> &'a HistoryStep {
    history.commits.iter().find(|commit| commit.subject == subject).unwrap()
}

#[test(flavor = "multi_thread")]
async fn a_project_has_its_commits_with_what_they_came_out_of_and_the_branches_that_lead_there() {
    let desk = Desk::new().await;
    assert_eq!(desk.history(50).await, History::default(), "that is no repository");
    git(&desk.folder, &["init", "-q", "-b", "main"]);
    assert_eq!(desk.history(50).await, History::default(), "and here is nothing yet");
    std::fs::remove_dir_all(desk.folder.join(".git")).unwrap();
    repository(&desk);

    let whole = desk.history(50).await;
    assert_eq!(whole.commits.len(), 5);
    assert_eq!((subjects(&whole)[0], subjects(&whole)[1], subjects(&whole)[4]), ("Отдельно", "Вход готов", "Первый"));
    assert!(!whole.more && whole.commits.iter().all(|commit| commit.mine && commit.who == "Тест"));
    let merge = &whole.commits[1];
    let names: Vec<_> = merge.names.iter().map(|one| (one.kind, one.name.as_str())).collect();
    assert_eq!(names, [(HistoryNameKind::Branch, "main"), (HistoryNameKind::Tag, "v1")]);
    let parents = [of(&whole, "Цены"), of(&whole, "Вход")].map(|commit| commit.hash.clone());
    assert_eq!(merge.parents, parents, "the branch that it went into comes first");
    assert_eq!((whole.trunk.as_deref(), whole.tip.as_ref()), (Some("main"), Some(&merge.hash)));

    let newest = desk.history(2).await;
    assert!(newest.more);
    assert_eq!(subjects(&newest), ["Отдельно", "Вход готов"]);
}

#[test(flavor = "multi_thread")]
async fn whoever_looks_sees_what_no_server_has_yet_and_what_only_a_server_has() {
    let desk = Desk::new().await;
    repository(&desk);
    let folder = &desk.folder;
    let whole = desk.history(50).await;
    assert!(whole.commits.iter().all(|commit| !commit.alone), "without a server there is nothing to wait for");
    let step = desk.core.history_step(&desk.project, &of(&whole, "Цены").hash).await.unwrap();
    assert_eq!(step.url, None);

    // The server has the main branch as it was before the merge, and one that somebody else has pushed.
    git(folder, &["remote", "add", "origin", "https://github.com/example/site.git"]);
    git(folder, &["switch", "-q", "-c", "others", "main~1"]);
    std::fs::write(folder.join("c.txt"), "x").unwrap();
    git(folder, &["add", "."]);
    git(folder, &["commit", "-q", "-m", "Чужое"]);
    git(folder, &["switch", "-q", "main"]);
    git(folder, &["update-ref", "refs/remotes/origin/main", "main~1"]);
    git(folder, &["update-ref", "refs/remotes/origin/others", "others"]);
    git(folder, &["branch", "-q", "-D", "others"]);
    git(folder, &["branch", "-q", "--set-upstream-to=origin/main", "main"]);

    let whole = desk.history(50).await;
    let alone: Vec<_> =
        whole.commits.iter().filter(|commit| commit.alone).map(|commit| commit.subject.as_str()).collect();
    assert_eq!(alone, ["Отдельно", "Вход готов", "Вход"]);
    assert_eq!(whole.others, 1);
    assert!(!subjects(&whole).contains(&"Чужое"));
    assert_eq!(whole.tip.as_ref(), Some(&of(&whole, "Вход готов").hash), "it is further here than there");
    let there = of(&whole, "Цены");
    assert!(there.names.iter().any(|one| one.kind == HistoryNameKind::Remote && one.name == "origin/main"));
    let url = async |hash: &str| desk.core.history_step(&desk.project, hash).await.unwrap().url;
    assert_eq!(url(&there.hash).await, Some(format!("https://github.com/example/site/commit/{}", there.hash)));
    assert_eq!(url(&of(&whole, "Вход").hash).await, None, "nobody would find it there");

    let everybody = desk.core.history(&desk.project, 50, true).await.unwrap();
    assert!(subjects(&everybody).contains(&"Чужое"));
    assert_eq!(everybody.others, 0);
}

/// The page asks twice a minute, and to put a million commits in order takes git seconds.
#[test(flavor = "multi_thread")]
async fn git_is_only_asked_for_the_order_of_all_commits_again_when_a_branch_has_moved() {
    let desk = Desk::new().await;
    repository(&desk);
    let before = desk.history(50).await;
    let away = desk.folder.join("away");
    let head = desk.folder.join(".git/objects").join(&of(&before, "Первый").hash[..2]);
    // The very first commit is gone from the disk, and nobody has noticed: only whoever goes through all of them would.
    std::fs::rename(&head, &away).unwrap();
    assert_eq!(desk.history(50).await, before);
    std::fs::rename(&away, &head).unwrap();

    git(&desk.folder, &["commit", "-q", "--allow-empty", "-m", "Новый"]);
    assert_eq!(subjects(&desk.history(50).await)[0], "Новый");
    git(&desk.folder, &["branch", "-q", "-m", "alone", "together"]);
    let names: Vec<_> =
        desk.history(50).await.commits.into_iter().flat_map(|commit| commit.names).map(|name| name.name).collect();
    assert!(names.contains(&"together".to_owned()) && !names.contains(&"alone".to_owned()), "{names:?}");
}

#[test(flavor = "multi_thread")]
async fn a_commit_tells_what_it_has_changed_and_a_merge_what_it_has_brought() {
    let desk = Desk::new().await;
    repository(&desk);
    let words = "Письма\n\nПочему: их никто не читал.\n\nCo-Authored-By: Anna <anna@example.invalid>";
    git(&desk.folder, &["commit", "-q", "--allow-empty", "-m", words]);
    let whole = desk.history(50).await;
    let step = async |subject: &str| desk.core.history_step(&desk.project, &of(&whole, subject).hash).await.unwrap();
    let files = async |subject: &str| {
        step(subject).await.files.into_iter().map(|file| (file.path, file.added, file.removed)).collect::<Vec<_>>()
    };
    assert_eq!(files("Первый").await, [("a.txt".to_owned(), Some(2), Some(0))], "also the very first one");
    assert_eq!(files("Вход готов").await, [("b.txt".to_owned(), Some(2), Some(0))]);
    assert_eq!(files("Цены").await, [("a.txt".to_owned(), Some(1), Some(1))]);
    assert_eq!((step("Письма").await.body.as_str(), files("Письма").await.len()), ("Почему: их никто не читал.", 0));
    assert_eq!(step("Цены").await.body, "");

    let odd = "папка [1].txt";
    assert_eq!(files("Отдельно").await[0].0, odd);
    let hash = &of(&whole, "Отдельно").hash;
    let change = desk.core.history_change(&desk.project, hash, odd).await.unwrap();
    assert!(change.contains("+Отдельно"), "{change}");
    assert!(desk.core.history_change(&desk.project, hash, "a.txt").await.is_err(), "that one was not changed there");
    for no_commit in ["--output=/tmp/x", "HEAD", "0000000", ""] {
        assert!(desk.core.history_step(&desk.project, no_commit).await.is_err(), "{no_commit}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_commit_leads_to_the_chat_and_to_whoever_has_made_it() {
    let desk = Desk::new().await;
    repository(&desk);
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], None).unwrap();
    let whole = desk.history(50).await;
    assert!(whole.commits.iter().all(|commit| commit.chat_id.is_none()));
    let id = chat.members[0].id.clone();
    let commits = |subject: &str| Body::Tool {
        id: "1".into(),
        name: "Команда".into(),
        title: "git commit".into(),
        about: None,
        whole: None,
        detail: Some(format!("[main {}] {subject}\n 1 file changed", &of(&whole, subject).hash[..7])),
        failed: false,
    };
    let made = async || {
        let whole = desk.history(50).await;
        let made = whole.commits.into_iter().filter(|commit| commit.chat_id.is_some());
        made.map(|commit| (commit.subject, commit.chat_id.unwrap(), commit.member_id)).collect::<Vec<_>>()
    };
    desk.happened(&chat, "2026-12-27T10:05:00.000Z", Some(&id), commits("Цены"));
    assert_eq!(made().await, [("Цены".to_owned(), chat.id.clone(), Some(id.clone()))]);
    // What was read once is not read again, and what comes after it is.
    desk.happened(&chat, "2026-12-27T10:09:00.000Z", Some(&id), commits("Отдельно"));
    assert_eq!(made().await.into_iter().map(|(subject, ..)| subject).collect::<Vec<_>>(), ["Отдельно", "Цены"]);
}
