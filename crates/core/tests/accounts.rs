mod common;

use std::sync::Arc;
use std::time::Duration;

use common::{Desk, PATIENCE};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use tokio::test;

async fn checked(desk: &mut Desk, id: &str) -> Account {
    desk.core.refresh_account(id).unwrap();
    let id = id.to_owned();
    desk.until("the check", |push| match push {
        Push::Account { account } if account.id == id && account.status != AccountStatus::Checking => {
            Some(account.clone())
        }
        _ => None,
    })
    .await
}

async fn step(desk: &mut Desk, wanted: LoginStep) -> Login {
    desk.until("the sign-in", |push| match push {
        Push::Login { login } if login.step == wanted => Some(login.clone()),
        _ => None,
    })
    .await
}

#[test(flavor = "multi_thread")]
async fn every_program_tells_who_is_signed_in_and_what_is_left() {
    let mut desk = Desk::new().await;
    let claude = checked(&mut desk, "claude/own").await;
    assert_eq!((claude.status, claude.plan.as_deref()), (AccountStatus::Ready, Some("Max 20x")));
    assert_eq!(
        claude.limits.iter().map(|w| (w.label.as_str(), w.used)).collect::<Vec<_>>(),
        [("5 часов", 17.0), ("Неделя", 45.0)]
    );
    assert_eq!(claude.models[0].name, "Opus");
    assert!(claude.sign_in_ends.is_some());
    let codex = checked(&mut desk, "codex/own").await;
    assert_eq!((codex.plan.as_deref(), codex.limits[0].used, codex.models.len()), (Some("Plus"), 12.0, 1));
    let google = checked(&mut desk, "antigravity/own").await;
    assert_eq!(
        (google.email.as_deref(), google.limits[0].used.round(), google.models.len()),
        (Some("g@example.com"), 60.0, 2)
    );
}

#[test(flavor = "multi_thread")]
async fn a_new_account_is_signed_in_with_a_link_and_a_code() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "Вторая").unwrap();
    assert_eq!(checked_status(&desk, "claude/Вторая"), AccountStatus::SignedOut);
    let login = desk.core.start_login("claude/Вторая").unwrap();
    let open = step(&mut desk, LoginStep::OpenLink).await;
    assert_eq!((open.url.as_deref(), open.wants_code), (Some("https://claude.example/oauth/authorize?x=1"), true));
    // A code is often copied with a space or a line break.
    desk.core.give_code(&login.id, " good\n").unwrap();
    step(&mut desk, LoginStep::Done).await;
    assert_eq!(checked_status(&desk, "claude/Вторая"), AccountStatus::Ready);
    assert_eq!(checked_status(&desk, "claude/own"), AccountStatus::Checking, "the other account was touched");
}

#[test(flavor = "multi_thread")]
async fn a_wrong_code_is_said_to_be_wrong_and_can_be_tried_again() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let login = desk.core.start_login("claude/x").unwrap();
    step(&mut desk, LoginStep::OpenLink).await;
    desk.core.give_code(&login.id, "bad").unwrap();
    let failed = step(&mut desk, LoginStep::Failed).await;
    assert!(failed.problem.unwrap().contains("Invalid code"));
    assert!(desk.core.give_code(&login.id, "good").is_err());
    let again = desk.core.start_login("claude/x").unwrap();
    step(&mut desk, LoginStep::OpenLink).await;
    desk.core.give_code(&again.id, "good").unwrap();
    step(&mut desk, LoginStep::Done).await;
}

#[test(flavor = "multi_thread")]
async fn codex_gives_a_code_to_type_on_its_page() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Codex, "x").unwrap();
    desk.core.start_login("codex/x").unwrap();
    let shown = step(&mut desk, LoginStep::ShowCode).await;
    assert_eq!((shown.user_code.as_deref(), shown.wants_code), (Some("ABCD-1234"), false));
    step(&mut desk, LoginStep::Done).await;
    assert_eq!(checked_status(&desk, "codex/x"), AccountStatus::Ready);
}

#[test(flavor = "multi_thread")]
async fn an_account_at_work_cannot_be_removed() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let chat = desk.chat(&["claude/x"]);
    desk.say(&chat, "медленно 200");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert!(desk.core.remove_account("claude/x").is_err());
    desk.core.stop(&chat.members[0].id).unwrap();
    desk.turns(&[&chat.members[0].id]).await;
    desk.core.remove_account("claude/x").unwrap();
    assert!(desk.core.remove_account("claude/own").is_err());
}

fn checked_status(desk: &Desk, id: &str) -> AccountStatus {
    desk.core.state().unwrap().accounts.into_iter().find(|account| account.id == id).unwrap().status
}

/// A core that one of them kept would go on looking at folders and accounts for ever, beside the one that has come after it.
#[test(flavor = "multi_thread")]
async fn whoever_looks_again_and_again_ends_with_the_core() {
    let mut desk = Desk::new().await;
    desk.core.watch_terminals();
    desk.core.watch_skills();
    desk.core.keep_tidy();
    desk.core.keep_copies();
    desk.core.follow_the_clock();
    desk.core.watch_accounts();
    // It has looked at each of them once and waits now, minutes long.
    let mut unseen = vec!["claude/own", "codex/own", "antigravity/own"];
    desk.until("the first look at every account", |push| {
        if let Push::Account { account } = push
            && account.status != AccountStatus::Checking
        {
            unseen.retain(|id| *id != account.id);
        }
        unseen.is_empty().then_some(())
    })
    .await;
    let core = Arc::downgrade(&desk.core);
    drop(desk);
    let ends = async {
        while core.strong_count() > 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(PATIENCE, ends).await.expect("somebody holds it");
}
