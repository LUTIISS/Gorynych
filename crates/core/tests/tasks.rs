//! Tasks from GitHub: those that are on the person, those of a project, and what lies on the Mac about each.

mod common;

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;

use common::{Desk, member};
use gorynych_core::model::{Login, LoginStep, Push};
use gorynych_core::tasks::{Checks, Lacks, Task, Tasks};
use serde_json::{Value, json};
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

/// As GitHub writes it, with `more` over the usual.
fn written(repository: &str, kind: &str, number: u64, more: Value) -> Value {
    let mut task = json!({
        "number": number, "title": format!("Задача {number}"), "updatedAt": "2026-12-23T10:00:00Z",
        "url": format!("https://github.com/{repository}/{kind}/{number}"),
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

fn to_me() -> Value {
    json!({ "nodes": [{ "login": "somebody" }, { "login": "me" }] })
}

fn on_board(column: &str) -> Value {
    let board =
        json!({ "id": "PVT_1", "title": "Сайт", "url": "https://github.com/orgs/studio/projects/1", "closed": false });
    let stand =
        json!({ "isArchived": false, "project": board, "fieldValueByName": { "name": column, "color": "PURPLE" } });
    json!({ "nodes": [stand] })
}

impl Desk {
    fn copy_of(&self, repository: &str) {
        git(&self.folder, &["init", "-q", "-b", "main"]);
        std::fs::write(self.folder.join("a.txt"), "one").unwrap();
        git(&self.folder, &["add", "-A"]);
        git(&self.folder, &["commit", "-q", "-m", "Первый шаг"]);
        git(&self.folder, &["remote", "add", "origin", &format!("git@github.com:{repository}.git")]);
    }

    /// What GitHub knows, for the program `gh`, which pretends.
    fn github(&self, world: &Value) {
        let place = self.data.join("quiet/.gh");
        std::fs::create_dir_all(&place).unwrap();
        std::fs::write(place.join("world.json"), world.to_string()).unwrap();
    }

    /// How many questions GitHub has got.
    fn questions(&self) -> usize {
        std::fs::read_to_string(self.data.join("quiet/.gh/asked")).unwrap_or_default().lines().count()
    }
}

fn by_number(tasks: &Tasks, number: u64) -> &Task {
    tasks.tasks.iter().find(|task| task.number == number).unwrap_or_else(|| panic!("no {number} in {tasks:?}"))
}

#[test(flavor = "multi_thread")]
async fn what_is_on_the_person_comes_from_everywhere_with_one_question() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    desk.github(&json!({ "login": "me", "repositories": {
        "studio/site": {
            "issues": [
                written("studio/site", "issues", 12, json!({ "assignees": to_me(), "projectItems": on_board("In review") })),
                written("studio/site", "issues", 7, json!({ "assignees": { "nodes": [{ "login": "somebody" }] } })),
            ],
            "pulls": [
                written("studio/site", "pull", 41, json!({ "author": { "login": "me" }, "statusCheckRollup": { "state": "FAILURE" } })),
                written("studio/site", "pull", 42, json!({ "reviewers": ["me"], "reviewDecision": "REVIEW_REQUIRED" })),
                written("studio/site", "pull", 43, json!({ "reviewers": ["me"], "assignees": to_me() })),
                written("studio/site", "pull", 44, json!({})),
            ],
        },
        "club/app": { "issues": [written("club/app", "issues", 3, json!({ "assignees": to_me() }))] },
    } }));
    let mine = desk.core.my_tasks(false).await.unwrap();
    assert_eq!((mine.problem.as_deref(), mine.me.as_deref(), desk.questions()), (None, Some("me"), 1));
    let mut numbers: Vec<u64> = mine.tasks.iter().map(|task| task.number).collect();
    numbers.sort_unstable();
    assert_eq!(numbers, [3, 12, 41, 42, 43], "each one once, and nothing of others");
    let flags = |number| (by_number(&mine, number).mine, by_number(&mine, number).asked);
    assert_eq!([12, 41, 42, 43].map(flags), [(true, false), (true, false), (false, true), (true, true)]);
    assert_eq!(by_number(&mine, 41).checks, Some(Checks::Bad));

    let review = by_number(&mine, 12);
    assert_eq!((review.repository.as_str(), review.project_id.as_ref()), ("studio/site", Some(&desk.project)));
    assert_eq!(
        (review.stands[0].column.as_deref(), review.stands[0].color.as_deref()),
        (Some("In review"), Some("purple"))
    );
    assert_eq!(
        (mine.boards.len(), &mine.boards[0].id, mine.boards[0].title.as_str()),
        (1, &review.stands[0].board, "Сайт")
    );
    // No folder here is a copy of it.
    let elsewhere = by_number(&mine, 3);
    assert_eq!((elsewhere.repository.as_str(), elsewhere.project_id.as_ref()), ("club/app", None));

    let said = format!("Возьми задачу #3\n{}", elsewhere.url);
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], Some(said.as_str())).unwrap();
    let mine = desk.core.my_tasks(false).await.unwrap();
    assert_eq!(by_number(&mine, 3).chats, [chat.id], "its address tells which chat is about it");
    assert_eq!(desk.questions(), 1, "what lies on the Mac is no question to GitHub");
}

#[test(flavor = "multi_thread")]
async fn a_task_brings_its_branch_its_chat_and_its_calls() {
    let desk = Desk::new().await;
    let without = desk.core.tasks(&desk.project, false).await.unwrap();
    assert!(without.tasks.is_empty() && without.problem.unwrap().contains("нет репозитория на GitHub"));
    assert_eq!((without.lacks, desk.questions()), (None, 0));
    desk.copy_of("a/b");
    desk.github(&json!({ "login": "me", "repositories": { "a/b": {
        "issues": [
            written("a/b", "issues", 12, json!({ "title": "Обмен контактами участников", "labels": { "nodes": [{ "name": "ui" }] }, "closedByPullRequestsReferences": { "nodes": [{ "number": 41 }] } })),
            written("a/b", "issues", 7, json!({ "title": "Новый логотип", "assignees": to_me() })),
        ],
        "pulls": [written("a/b", "pull", 41, json!({
            "title": "Контакты через QR", "headRefName": "contacts", "reviewDecision": "APPROVED", "reviewers": ["me"],
            "statusCheckRollup": { "state": "SUCCESS" }, "closingIssuesReferences": { "nodes": [{ "number": 12 }] },
        }))],
    } } }));
    let vault = desk.folder.with_file_name("Хранилище");
    std::fs::create_dir_all(vault.join("Созвоны")).unwrap();
    let call = "Решили: обмен контактами делаем через QR. Срок до пятницы.";
    std::fs::write(vault.join("Созвоны/2026-12-22 Команда.md"), call).unwrap();
    std::fs::write(vault.join("Идеи.md"), "Про задачу #7 вспомнить после праздников").unwrap();
    desk.core.set_sources(&desk.project, &[vault.to_string_lossy().into_owned()]).unwrap();
    let by_branch = desk.core.add_tree(&desk.project, "12-contacts").await.unwrap();
    let by_name = desk.core.add_tree(&desk.project, "contacts").await.unwrap();
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], Some("Возьми #12 и сделай")).unwrap();
    desk.core.create_chat(&desk.project, &[member("claude/own")], Some("Возьми #123")).unwrap();
    let on_branch = |tree: &str, words: &str| {
        desk.core.create_chat_in(&desk.project, Some(tree), &[member("claude/own")], Some(words), &[]).unwrap().id
    };
    let [silent, twice] = [on_branch(&by_name.path, "Сделай красиво"), on_branch(&by_branch.path, "Доделай #12")];
    // Asked a moment ago and without a repository then; now it is asked anew.
    let known = desk.core.tasks(&desk.project, true).await.unwrap();
    assert_eq!((known.problem.as_ref(), known.tasks.len()), (None, 3));
    let [contacts, logo, pull] = [12, 7, 41].map(|number| by_number(&known, number));
    assert_eq!(
        (&contacts.trees, &contacts.with, &contacts.labels),
        (&vec![by_branch.path], &vec![41], &vec!["ui".to_owned()])
    );
    let of = |chats: &[String]| chats.iter().cloned().collect::<BTreeSet<_>>();
    assert_eq!((contacts.chats.len(), of(&contacts.chats)), (2, of(&[twice, chat.id])), "each of them once");
    assert_eq!(pull.chats, [silent], "it works on the branch, and nobody has named the number");
    assert_eq!(contacts.notes.iter().map(|note| note.name.as_str()).collect::<Vec<_>>(), ["2026-12-22 Команда"]);
    assert_eq!(logo.notes.iter().map(|note| note.name.as_str()).collect::<Vec<_>>(), ["Идеи"], "by its number");
    assert_eq!((pull.trees.as_slice(), pull.review.as_deref()), (&[by_name.path][..], Some("APPROVED")));
    let whose = |task: &Task| (task.mine, task.asked, task.project_id.clone());
    let here = Some(desk.project.clone());
    assert_eq!(
        [contacts, logo, pull].map(whose),
        [(false, false, here.clone()), (true, false, here.clone()), (false, true, here)]
    );
}

#[test(flavor = "multi_thread")]
async fn whoever_may_not_read_boards_gets_the_tasks_all_the_same() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    let issue =
        written("studio/site", "issues", 12, json!({ "assignees": to_me(), "projectItems": on_board("Ready") }));
    let mut world = json!({ "login": "me", "blind": true, "repositories": { "studio/site": { "issues": [issue] } } });
    desk.github(&world);
    for blind in [desk.core.my_tasks(false).await.unwrap(), desk.core.tasks(&desk.project, false).await.unwrap()] {
        assert_eq!((blind.tasks.len(), blind.tasks[0].stands.len(), blind.lacks), (1, 0, Some(Lacks::Boards)));
        assert_eq!(blind.repair.unwrap(), "gh auth refresh --scopes read:project");
        assert_eq!(blind.problem.unwrap(), "Статусы не видны: у программы gh нет права читать доски");
    }
    world["blind"] = false.into();
    desk.github(&world);
    let seeing = desk.core.my_tasks(true).await.unwrap();
    assert_eq!((seeing.lacks, seeing.problem, seeing.tasks[0].stands.len()), (None, None, 1));
}

#[test(flavor = "multi_thread")]
async fn what_is_missing_is_told_only_to_whoever_has_something_from_github() {
    let desk = Desk::new().await;
    // Nobody is signed in, and no project here comes from there.
    let nothing = desk.core.my_tasks(false).await.unwrap();
    assert_eq!((nothing.quiet, nothing.lacks, nothing.tasks.len()), (true, Some(Lacks::Login), 0));
    desk.copy_of("studio/site");
    for lacking in [desk.core.my_tasks(true).await.unwrap(), desk.core.tasks(&desk.project, true).await.unwrap()] {
        assert!(!lacking.quiet);
        assert_eq!(lacking.problem.unwrap(), "Программа gh не вошла в GitHub");
        assert_eq!(
            (lacking.lacks, lacking.repair.as_deref()),
            (Some(Lacks::Login), Some("gh auth login --scopes read:project"))
        );
    }
    desk.github(&json!({ "login": "me", "repositories": {} }));
    let hidden = desk.core.tasks(&desk.project, true).await.unwrap();
    assert_eq!(hidden.problem.unwrap(), "Аккаунт me не видит репозиторий studio/site");
    let mine = desk.core.my_tasks(true).await.unwrap();
    assert_eq!(
        (mine.problem, mine.tasks.len()),
        (None, 0),
        "somebody else's repository is no trouble for what is mine"
    );
}

#[test(flavor = "multi_thread")]
async fn without_a_connection_the_last_tasks_stay_with_a_word_about_it() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    let issue = written("studio/site", "issues", 12, json!({ "assignees": to_me() }));
    let mut world = json!({ "login": "me", "repositories": { "studio/site": { "issues": [issue] } } });
    desk.github(&world);
    let known = desk.core.my_tasks(false).await.unwrap();
    for (trouble, words) in [
        ("offline", "Нет связи с GitHub"),
        ("slow", "GitHub не успел ответить"),
        ("limit", "GitHub просит подождать: за этот час его спросили слишком много раз"),
    ] {
        world["trouble"] = trouble.into();
        desk.github(&world);
        let kept = desk.core.my_tasks(true).await.unwrap();
        assert_eq!((kept.problem.as_deref(), &kept.at, kept.tasks.len()), (Some(words), &known.at, 1), "{trouble}");
    }
    // Signed out: then nobody wants to see them any more.
    world["trouble"] = "forgotten".into();
    desk.github(&world);
    let gone = desk.core.my_tasks(true).await.unwrap();
    assert_eq!((gone.lacks, gone.tasks.len(), gone.me), (Some(Lacks::Login), 0, None));
    world["trouble"] = Value::Null;
    desk.github(&world);
    let back = desk.core.my_tasks(true).await.unwrap();
    assert_eq!((back.problem, back.tasks.len()), (None, 1));
}

#[test(flavor = "multi_thread")]
async fn github_is_not_asked_more_often_than_needed() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    desk.github(&json!({ "login": "me", "repositories": { "studio/site": {} } }));
    for _ in 0..3 {
        desk.core.my_tasks(false).await.unwrap();
        desk.core.tasks(&desk.project, false).await.unwrap();
    }
    assert_eq!(desk.questions(), 2, "one for each, and the rest is known");
    // Two devices press at the same moment.
    let (one, other) = tokio::join!(desk.core.my_tasks(true), desk.core.my_tasks(true));
    assert_eq!((one.unwrap().at, desk.questions()), (other.unwrap().at, 3));
}

#[test(flavor = "multi_thread")]
async fn a_repository_that_has_moved_is_known_by_its_old_name() {
    let desk = Desk::new().await;
    desk.copy_of("Studio/Site");
    let issue = written("club/site", "issues", 12, json!({ "assignees": to_me() }));
    desk.github(
        &json!({ "login": "me", "repositories": { "studio/site": { "now": "club/site", "issues": [issue] } } }),
    );
    let mine = desk.core.my_tasks(false).await.unwrap();
    assert_eq!(
        (mine.tasks[0].repository.as_str(), mine.tasks[0].project_id.as_ref()),
        ("club/site", Some(&desk.project))
    );
}

impl Desk {
    /// The next step of the sign-in for the tasks.
    async fn sign_in_is(&mut self, step: LoginStep) -> Login {
        self.until("a step of the sign-in", |push| match push {
            Push::Login { login } if login.account_id == "tasks" && login.step == step => Some(login.clone()),
            _ => None,
        })
        .await
    }

    fn say_to_gh(&self, word: &str) {
        std::fs::write(self.data.join("quiet/.gh").join(word), "").unwrap();
    }

    fn signing(&self) -> String {
        std::fs::read_to_string(self.data.join("quiet/.gh/signing")).unwrap()
    }
}

#[test(flavor = "multi_thread")]
async fn gh_is_signed_in_with_a_code_from_any_device_and_the_clipboard_is_left_alone() {
    let mut desk = Desk::new().await;
    desk.copy_of("studio/site");
    let issue = written("studio/site", "issues", 12, json!({ "assignees": to_me() }));
    assert_eq!(desk.core.my_tasks(false).await.unwrap().lacks, Some(Lacks::Login));
    desk.core.start_task_login().unwrap();
    let shown = desk.sign_in_is(LoginStep::ShowCode).await;
    assert_eq!(
        (shown.user_code.as_deref(), shown.url.as_deref()),
        (Some("ABCD-1234"), Some("https://github.com/login/device"))
    );
    assert_eq!(desk.signing(), "auth login --web --hostname github.com --scopes read:project --clipboard=false");
    let world = json!({ "login": "me", "repositories": { "studio/site": { "issues": [issue] } } });
    std::fs::write(desk.data.join("quiet/.gh/next.json"), world.to_string()).unwrap();
    desk.say_to_gh("typed");
    desk.sign_in_is(LoginStep::Done).await;
    let mine = desk.core.my_tasks(false).await.unwrap();
    assert_eq!((mine.lacks, mine.tasks.len()), (None, 1), "and the tasks are there at once");
}

#[test(flavor = "multi_thread")]
async fn whoever_is_signed_in_only_adds_the_right_to_read_boards() {
    let mut desk = Desk::new().await;
    desk.copy_of("studio/site");
    let issue =
        written("studio/site", "issues", 12, json!({ "assignees": to_me(), "projectItems": on_board("Ready") }));
    desk.github(&json!({ "login": "me", "blind": true, "repositories": { "studio/site": { "issues": [issue] } } }));
    desk.core.my_tasks(false).await.unwrap();
    // An older `gh` does not know every word.
    desk.say_to_gh("old");
    desk.core.start_task_login().unwrap();
    desk.sign_in_is(LoginStep::ShowCode).await;
    assert_eq!(desk.signing(), "auth refresh --hostname github.com --scopes read:project");
    desk.say_to_gh("refused");
    let failed = desk.sign_in_is(LoginStep::Failed).await;
    assert!(failed.problem.as_ref().unwrap().contains("access_denied"), "{failed:?}");

    desk.core.start_task_login().unwrap();
    desk.sign_in_is(LoginStep::ShowCode).await;
    desk.say_to_gh("typed");
    desk.sign_in_is(LoginStep::Done).await;
    let mine = desk.core.my_tasks(false).await.unwrap();
    assert_eq!((mine.lacks, mine.tasks[0].stands.len()), (None, 1));

    let login = desk.core.start_task_login().unwrap();
    desk.sign_in_is(LoginStep::ShowCode).await;
    desk.core.cancel_login(&login.id);
    let id = login.id;
    desk.until("the end of the sign-in", |push| {
        matches!(push, Push::LoginGone { id: gone } if *gone == id).then_some(())
    })
    .await;
}
