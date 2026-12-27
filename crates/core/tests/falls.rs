//! What the app knows of its own falls after the next start. Nothing falls here: what the last run would have left is laid there.

mod common;

use std::time::Duration;

use common::{Desk, member};
use gorynych_core::falls::{Fall, FallKind};
use gorynych_core::model::*;
use tokio::test;

const COMMAND: &str = "${DOCKER:-docker compose} ps";

/// The app falls while it looks through this command.
fn falls_at(desk: &mut Desk, member: &str, command: &str) {
    let held = serde_json::json!([{ "words": command, "memberId": member }]);
    std::fs::write(desk.data.join("in-hand"), held.to_string()).unwrap();
    std::fs::write(desk.data.join("last-sign"), "").unwrap();
    desk.restart();
}

fn told(desk: &Desk) -> Option<Fall> {
    desk.core.state().unwrap().fall
}

#[test(flavor = "multi_thread")]
async fn a_command_at_which_the_app_has_fallen_is_asked_about_from_then_on() {
    let mut desk = Desk::new().await;
    let auto = NewMember { mode: Mode::Auto, ..member("claude/own") };
    let chat = desk.core.create_chat(&desk.project, &[auto], None).unwrap();
    let id = chat.members[0].id.clone();
    let runs = format!("выполни: {COMMAND}");
    desk.say(&chat, &runs);
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "nobody is asked about it");
    assert_eq!(std::fs::read(desk.data.join("in-hand")).unwrap(), b"", "and nothing is in hand any more");

    falls_at(&mut desk, &id, COMMAND);
    let fall = told(&desk).expect("the person hears of it");
    let hand = fall.hand.unwrap();
    assert_eq!((hand.words.as_str(), hand.chat_id.as_ref()), (COMMAND, Some(&chat.id)));
    assert_eq!((fall.kind, fall.times, fall.seen), (FallKind::Unknown, 1, false));
    desk.say(&chat, &runs);
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, true, None, Default::default()).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);

    // Within the hour it is the second one.
    falls_at(&mut desk, &id, "ls");
    assert_eq!(told(&desk).unwrap().times, 2);
    assert_eq!(desk.core.falls().unwrap().len(), 2);
}

#[test(flavor = "multi_thread")]
async fn whoever_has_looked_at_it_hears_no_more_of_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    falls_at(&mut desk, &chat.members[0].id, COMMAND);
    assert!(told(&desk).is_some());
    desk.core.have_seen_the_falls().unwrap();
    desk.until("the word that it was seen", |push| matches!(push, Push::Fall { fall: None }).then_some(())).await;
    assert_eq!(told(&desk), None);
    desk.restart();
    assert!(
        desk.core.falls().unwrap().iter().any(|fall| fall.hand.is_some()),
        "it is still there for whoever repairs it"
    );
}

#[test(flavor = "multi_thread")]
async fn a_model_explains_it_once_and_only_when_somebody_wants_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    falls_at(&mut desk, &chat.members[0].id, COMMAND);
    let at = told(&desk).unwrap().at;
    assert_eq!(told(&desk).unwrap().explained, None);
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("an account that is signed in", |push| {
        matches!(push, Push::Account { account } if account.status == AccountStatus::Ready).then_some(())
    })
    .await;
    let explained = desk.core.explain_the_fall(&at).await.unwrap();
    assert!(explained.contains("will not look through that command any more"), "{explained}");
    assert_eq!(told(&desk).unwrap().explained.as_ref(), Some(&explained));
    let before = std::time::Instant::now();
    assert_eq!(desk.core.explain_the_fall(&at).await.unwrap(), explained);
    assert!(before.elapsed() < Duration::from_millis(100), "nobody is asked twice");
    assert!(desk.core.explain_the_fall("2020-01-01T00:00:00Z").await.is_err());
}
