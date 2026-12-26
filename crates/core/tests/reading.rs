//! A task that is read: what is written in it, what was said about it, and the pictures in both.

mod common;
#[path = "common/github.rs"]
mod github;

use common::{Desk, member};
use github::{address, written};
use gorynych_core::reading::{Changes, Comment, Verdict};
use serde_json::{Value, json};
use tokio::test;

fn said(id: &str, by: &str, at: &str, words: &str) -> Value {
    json!({ "id": id, "createdAt": at, "isMinimized": false, "body": words, "author": { "__typename": "User", "login": by } })
}

fn review(id: &str, by: &str, at: Value, state: &str, words: &str) -> Value {
    json!({ "id": id, "submittedAt": at, "state": state, "body": words, "author": { "__typename": "User", "login": by } })
}

/// An issue that was talked about, and the pull request that closes it.
fn world() -> Value {
    let mut bot = said("c2", "vercel", "2026-12-22T09:00:00Z", "Предпросмотр готов");
    bot["author"]["__typename"] = "Bot".into();
    let mut hidden = said("c3", "spam", "2026-12-22T10:00:00Z", "Купи дешевле");
    hidden["isMinimized"] = true.into();
    let mut gone = said("c1", "", "2026-12-21T10:00:00Z", "А телефон какой?");
    gone["author"] = Value::Null;
    json!({ "login": "me", "repositories": { "studio/site": {
        "issues": [written("studio/site", "issues", 12, json!({
            "title": "Подвал сайта", "body": "Добавить **телефон**", "createdAt": "2026-12-20T09:00:00Z",
            "author": { "__typename": "User", "login": "masha" }, "assignees": { "nodes": [{ "login": "me" }] },
            "closedByPullRequestsReferences": { "nodes": [{ "number": 41 }] },
            "comments": { "totalCount": 73, "nodes": [gone, bot, hidden, said("c4", "me", "2026-12-23T10:00:00Z", "Наш")] },
        }))],
        "pulls": [written("studio/site", "pull", 41, json!({
            "body": "", "additions": 82, "deletions": 4, "changedFiles": 3, "reviewers": ["me"],
            "author": { "__typename": "User", "login": "masha" },
            "comments": { "totalCount": 1, "nodes": [said("c5", "masha", "2026-12-23T12:00:00Z", "Поправила")] },
            "reviewThreads": { "totalCount": 6 },
            "reviews": { "nodes": [
                review("r1", "petya", "2026-12-23T11:00:00Z".into(), "CHANGES_REQUESTED", ""),
                review("r2", "petya", "2026-12-23T11:30:00Z".into(), "COMMENTED", ""),
                review("r3", "petya", "2026-12-23T13:00:00Z".into(), "APPROVED", "Теперь хорошо"),
                review("r4", "me", Value::Null, "PENDING", "Ещё не отправлено"),
            ] },
        }))],
    } } })
}

fn with(mut world: Value, name: &str, value: impl Into<Value>) -> Value {
    world[name] = value.into();
    world
}

fn comment(id: &str, author: Option<&str>, at: &str, body: &str) -> Comment {
    Comment {
        id: id.into(),
        author: author.map(str::to_owned),
        bot: false,
        at: at.into(),
        body: body.into(),
        verdict: None,
    }
}

#[test(flavor = "multi_thread")]
async fn a_task_is_read_with_everything_that_was_said_about_it() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    desk.github(&world());
    let url = address("studio/site", "issues", 12);
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], Some(url.as_str())).unwrap();
    // As it is copied out of a browser, with the comment that somebody has pointed at.
    let read = desk.core.read_task(&format!("{url}#issuecomment-1"), false).await.unwrap();
    assert_eq!((read.author.as_deref(), read.created_at.as_str()), (Some("masha"), "2026-12-20T09:00:00Z"));
    assert_eq!((read.body.as_str(), read.me.as_str()), ("Добавить **телефон**", "me"), "as it was written");
    assert_eq!(
        read.comments,
        [
            comment("c1", None, "2026-12-21T10:00:00Z", "А телефон какой?"),
            Comment {
                bot: true, ..comment("c2", Some("vercel"), "2026-12-22T09:00:00Z", "Предпросмотр готов")
            },
            comment("c4", Some("me"), "2026-12-23T10:00:00Z", "Наш"),
        ],
        "what GitHub hides is hidden here as well"
    );
    assert_eq!((read.earlier, read.changes), (69, None));
    let task = read.task;
    assert_eq!((task.number, task.title.as_str(), task.mine, task.with), (12, "Подвал сайта", true, vec![41]));
    assert_eq!(
        (task.project_id, task.chats),
        (Some(desk.project.clone()), vec![chat.id]),
        "with what lies on the Mac, also when nothing was asked before"
    );
}

#[test(flavor = "multi_thread")]
async fn a_pull_request_says_what_was_decided_about_it() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    desk.github(&world());
    desk.core.my_tasks(false).await.unwrap();
    let read = desk.core.read_task(&address("studio/site", "pull", 41), false).await.unwrap();
    let petya = |id, at, body, verdict| Comment { verdict: Some(verdict), ..comment(id, Some("petya"), at, body) };
    assert_eq!(
        read.comments,
        [
            petya("r1", "2026-12-23T11:00:00Z", "", Verdict::Changes),
            comment("c5", Some("masha"), "2026-12-23T12:00:00Z", "Поправила"),
            petya("r3", "2026-12-23T13:00:00Z", "Теперь хорошо", Verdict::Approved),
        ],
        "by time, without those that only stand for remarks in the code and without what nobody has sent"
    );
    assert_eq!(read.changes, Some(Changes { files: 3, added: 82, removed: 4, remarks: 6 }));
    assert!(read.task.asked, "it waits for the person, as its card says");
}

#[test(flavor = "multi_thread")]
async fn a_task_that_cannot_be_read_says_why() {
    let desk = Desk::new().await;
    desk.github(&world());
    let why = async |url: &str| desk.core.read_task(url, false).await.unwrap_err().to_string();
    let gone = "Этой задачи больше нет, или она тебе не видна";
    assert_eq!(why(&address("studio/site", "issues", 99)).await, gone);
    assert_eq!(why(&address("studio/secret", "issues", 1)).await, gone);
    let asked = desk.questions();
    for url in [
        "https://github.com/studio/site",
        "https://github.com/studio/site/issues/x",
        "https://github.com/studio/si te/issues/12",
        "https://github.com/-X/site/issues/12",
        "http://github.com/studio/site/issues/12",
        "javascript:alert(1)",
    ] {
        assert_eq!(why(url).await, "Это не адрес задачи", "{url}");
    }
    // It could have been written into a comment by anybody.
    let strange = why("https://github.example.com/studio/site/issues/12").await;
    assert_eq!(strange, "Ни один проект здесь не связан с этим GitHub");
    assert_eq!(desk.questions(), asked, "nobody was asked about these");

    let mut blind = world();
    blind["blind"] = true.into();
    desk.github(&blind);
    let read = desk.core.read_task(&address("studio/site", "issues", 12), false).await.unwrap();
    assert_eq!(
        (read.body.as_str(), read.task.stands.len()),
        ("Добавить **телефон**", 0),
        "without the right to read boards"
    );
}

#[test(flavor = "multi_thread")]
async fn it_is_asked_for_once_and_again_only_when_something_is_new() {
    let desk = Desk::new().await;
    desk.github(&world());
    let url = address("studio/site", "issues", 12);
    let (one, other) = tokio::join!(desk.core.read_task(&url, false), desk.core.read_task(&url, false));
    assert_eq!(one.unwrap(), other.unwrap());
    // The same task, however its address is written.
    desk.core.read_task("https://github.com/Studio/Site/issues/12", false).await.unwrap();
    assert_eq!(desk.questions(), 1);
    let mut newer = world();
    newer["repositories"]["studio/site"]["issues"][0]["body"] = "Добавить адрес".into();
    desk.github(&newer);
    assert_eq!(desk.core.read_task(&url, true).await.unwrap().body, "Добавить адрес", "asked for by the person");
}

#[test(flavor = "multi_thread")]
async fn a_picture_comes_through_gh_and_only_from_github() {
    let desk = Desk::new().await;
    desk.github(&world());
    let pictures = desk.data.join("quiet/.gh/pictures");
    std::fs::create_dir_all(&pictures).unwrap();
    std::fs::write(pictures.join("a-1"), b"\x89PNG\r\n\x1a\nthe rest").unwrap();
    std::fs::write(pictures.join("b-2"), b"<svg onload='alert(1)'/>").unwrap();
    let new = "https://github.com/user-attachments/assets";
    let (bytes, media) = desk.core.task_picture(&format!("{new}/a-1")).await.unwrap();
    assert_eq!((bytes.as_slice(), media), (&b"\x89PNG\r\n\x1a\nthe rest"[..], "image/png"));
    let older = "https://github.com/studio/site/assets/42/a-1";
    assert_eq!(desk.core.task_picture(older).await.unwrap().1, "image/png");
    let why = async |url: &str| desk.core.task_picture(url).await.unwrap_err().to_string();
    assert_eq!(why(&format!("{new}/b-2")).await, "Это не картинка");
    assert!(why(&format!("{new}/c-3")).await.contains("404"), "it is gone");
    let asked = desk.questions();
    for url in [
        "https://example.com/user-attachments/assets/a-1",
        "https://github.com/user-attachments/assets/../../settings",
        "https://github.com/settings/tokens",
        "https://api.github.com/user",
    ] {
        why(url).await;
    }
    assert_eq!(desk.questions(), asked, "the login goes nowhere else");
}

#[test(flavor = "multi_thread")]
async fn a_task_that_the_person_takes_is_on_them_for_the_whole_team_and_can_be_given_back() {
    let desk = Desk::new().await;
    desk.copy_of("studio/site");
    let mut world = world();
    world["repositories"]["studio/site"]["issues"][0]["assignees"] = json!({ "nodes": [{ "login": "masha" }] });
    desk.github(&world);
    let url = address("studio/site", "issues", 12);
    let is_mine = async || {
        let read = desk.core.read_task(&url, false).await.unwrap();
        let listed = desk.core.my_tasks(false).await.unwrap().tasks.iter().any(|task| task.number == 12);
        (read.task.mine, read.task.assignees, listed)
    };
    assert_eq!(is_mine().await, (false, vec!["masha".to_owned()], false));
    desk.core.take_task(&url, true).await.unwrap();
    assert_eq!(
        is_mine().await,
        (true, vec!["masha".to_owned(), "me".into()], true),
        "at once, and nobody else is put off it"
    );
    desk.core.take_task(&url, false).await.unwrap();
    assert_eq!(is_mine().await, (false, vec!["masha".to_owned()], false));

    // The line breaks before GitHub can say that it is done.
    desk.github(&with(desk.world(), "trouble", "lost"));
    desk.core.take_task(&url, true).await.unwrap_err();
    desk.github(&with(desk.world(), "trouble", Value::Null));
    assert!(is_mine().await.0, "it is on them for the whole team, and here for minutes on somebody else");
    desk.core.take_task(&url, false).await.unwrap();

    let gone = desk.core.take_task(&address("studio/site", "issues", 99), true).await.unwrap_err().to_string();
    assert_eq!(gone, "Этой задачи больше нет, или она тебе не видна");
    let mut stranger = desk.world();
    stranger["mayTake"] = false.into();
    desk.github(&stranger);
    let refused = desk.core.take_task(&url, true).await.unwrap_err().to_string();
    assert!(refused.contains("does not have the correct permissions"), "{refused}");
}
