//! Quick replies that come from how the person talks.

mod common;

use std::time::Duration;

use common::Desk;
use gorynych_core::model::*;
use gorynych_core::replies::{By, Learning, Reply};
use tokio::test;

/// Days are not to be waited for, so what was said is made older in the store.
fn older(desk: &Desk, chat: &Chat, days: i64) {
    let store = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let ago = jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24 * days);
    store.execute("UPDATE event SET at = ? WHERE chat = ?", [&ago.to_string(), &chat.id]).unwrap();
}

fn words(replies: &[Reply]) -> Vec<&str> {
    replies.iter().map(|reply| reply.words.as_str()).collect()
}

/// Says it in a chat of its own, after an answer and so many days ago.
async fn said(desk: &mut Desk, days: i64, all: &[&str]) -> Chat {
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    for words in all {
        desk.say(&chat, words);
        desk.turns(&[&id]).await;
    }
    older(desk, &chat, days);
    chat
}

/// One of the quick replies, as it stands there.
fn press(desk: &Desk, chat: &Chat, text: &str) {
    let to = vec![chat.members[0].id.clone()];
    let message = NewMessage {
        key: format!("{} {text}", chat.id),
        text: text.into(),
        to,
        offered: true,
        ..NewMessage::default()
    };
    desk.core.say_once(&chat.id, &message).unwrap();
}

/// Everything is read anew, as after a night.
fn anew(desk: &mut Desk) {
    desk.restart();
}

#[test(flavor = "multi_thread")]
async fn what_one_often_says_is_offered_where_it_is_said_and_forgotten_with_its_chats() {
    let mut desk = Desk::new().await;
    let first = said(&mut desk, 9, &["Начнём", "Ну давай дальше", "сначала план"]).await;
    let second = said(&mut desk, 5, &["Сначала план, пожалуйста", "дальше"]).await;
    let third = said(&mut desk, 2, &["давай сначала план", "Дальше!", "Дальше."]).await;
    anew(&mut desk);

    let replies = desk.core.replies(&third.id).unwrap();
    assert_eq!(words(&replies), ["Дальше"]);
    assert_eq!((replies[0].by, replies[0].times, replies[0].concept), (By::Said, Some(4), Some("continue")));
    assert_eq!(
        words(&desk.core.first_replies(&desk.project).unwrap()),
        ["Сначала план"],
        "at the beginning something else"
    );
    assert_eq!(words(&desk.core.learned().unwrap()), ["Дальше", "Сначала план"]);

    // The person has it in their own set, in other words, and this is its moment.
    let own = serde_json::json!({ "bubbles": ["Продолжай"] });
    desk.core.set(own.as_object().unwrap()).unwrap();
    let replies = desk.core.replies(&third.id).unwrap();
    assert_eq!((words(&replies), replies[0].by), (vec!["Продолжай"], By::Own));
    assert_eq!(words(&desk.core.learned().unwrap()), ["Сначала план"]);
    desk.core.set(serde_json::json!({ "bubbles": null }).as_object().unwrap()).unwrap();

    // Nobody wants proposals.
    desk.core.set(serde_json::json!({ "suggest": false }).as_object().unwrap()).unwrap();
    assert!(
        desk.core.replies(&third.id).unwrap().is_empty() && desk.core.first_replies(&desk.project).unwrap().is_empty()
    );
    desk.core.set(serde_json::json!({ "suggest": null }).as_object().unwrap()).unwrap();

    // What was put away does not count any more, and what was taken back does.
    let archive = |chat: &Chat, archived| {
        desk.core.change_chat(&chat.id, &ChatChange { archived: Some(archived), ..ChatChange::default() }).unwrap();
    };
    archive(&first, true);
    assert_eq!(words(&desk.core.learned().unwrap()), ["Дальше"], "a plan was asked for only twice now");
    assert!(desk.core.replies(&first.id).unwrap().is_empty());
    archive(&first, false);
    assert_eq!(desk.core.learned().unwrap().len(), 2);
    for chat in [&second, &third] {
        desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    }
    assert!(desk.core.learned().unwrap().is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_reply_that_is_not_wanted_never_comes_back_and_everything_can_be_forgotten() {
    let mut desk = Desk::new().await;
    for days in [9, 5, 2] {
        said(&mut desk, days, &["Сначала план", "дальше", "проверь на телефоне"]).await;
    }
    anew(&mut desk);
    let all = ["Дальше", "Проверь на телефоне", "Сначала план"];
    assert_eq!(words(&desk.core.learned().unwrap()), all);
    let left = desk.core.change_learned(Learning::Never { words: "Дальше".into() }).unwrap();
    assert_eq!(words(&left), all[1..]);
    // Also in other words, and after the core was started anew.
    said(&mut desk, 1, &["Ещё раз", "продолжай", "давай дальше", "go on"]).await;
    anew(&mut desk);
    assert_eq!(words(&desk.core.learned().unwrap()), all[1..]);

    assert!(desk.core.change_learned(Learning::Forget).unwrap().is_empty());
    assert_eq!(words(&desk.core.change_learned(Learning::Back).unwrap()), all[1..], "a press by mistake is taken back");
    desk.core.change_learned(Learning::Forget).unwrap();
    anew(&mut desk);
    assert!(desk.core.learned().unwrap().is_empty());
}

/// A row that cannot be read for a moment, some way behind the words that count.
#[test(flavor = "multi_thread")]
async fn what_was_said_before_something_that_could_not_be_read_is_heard_when_it_can_be() {
    let mut desk = Desk::new().await;
    let mut last = None;
    for days in [9, 5, 2] {
        last = Some(said(&mut desk, days, &["Начнём", "дальше"]).await);
    }
    anew(&mut desk);
    let store = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let (chat, at) = (last.unwrap().id, (jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24)).to_string());
    let add = |kind: &str, body: &str| {
        let row = [&chat, &at, kind, body];
        store.execute("INSERT INTO event(chat, at, kind, body) VALUES(?, ?, ?, ?)", row).unwrap();
        store.last_insert_rowid()
    };
    for _ in 0..50 {
        add("note", r#"{"kind":"note","text":""}"#);
    }
    let broken = add("tool", "{");
    desk.core.learned().unwrap_err();
    store.execute("DELETE FROM event WHERE seq = ?", [broken]).unwrap();
    let known = desk.core.learned().unwrap();
    assert_eq!(words(&known), ["Дальше", "Начнём"], "they were said on three days, and one of these is forgotten");
}

/// What the core keeps for itself about it.
fn kept(desk: &Desk) -> String {
    let store = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let kept = store.query_row("SELECT value FROM own WHERE name = 'replies'", [], |row| row.get::<_, Vec<u8>>(0));
    kept.map(|kept| String::from_utf8(kept).unwrap()).unwrap_or_default()
}

#[test(flavor = "multi_thread")]
async fn when_the_chats_are_erased_nothing_that_was_said_is_kept_anywhere_else() {
    let mut desk = Desk::new().await;
    let mut chats = Vec::new();
    for days in [9, 5, 2] {
        chats.push(said(&mut desk, days, &["Начнём", "Проверь на телефоне"]).await);
    }
    anew(&mut desk);
    let last = chats.last().unwrap();
    let id = last.members[0].id.clone();
    assert_eq!(words(&desk.core.replies(&last.id).unwrap()), ["Проверь на телефоне"]);
    press(&desk, last, "Проверь на телефоне");
    desk.turns(&[&id]).await;
    assert_eq!(desk.core.learned().unwrap()[0].times, Some(4));
    assert!(kept(&desk).contains("телефоне"), "it is known that this one is pressed");
    for chat in chats {
        desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
        desk.core.erase_chat(&chat.id).unwrap();
    }
    assert!(desk.core.learned().unwrap().is_empty());
    assert!(!kept(&desk).contains("телефоне"), "{}", kept(&desk));
}

#[test(flavor = "multi_thread")]
async fn a_program_proposes_in_the_words_of_the_person_and_nothing_that_they_do_not_want() {
    let mut desk = Desk::new().await;
    for days in [9, 5, 2] {
        said(&mut desk, days, &["Начнём", "Прогони тесты"]).await;
    }
    anew(&mut desk);
    signed_in(&mut desk).await;
    let chat = desk.chat(&["claude/own"]);
    // After every answer the pretend Claude proposes "запусти тесты".
    assert_eq!(words(&desk.core.learned().unwrap()), ["Начнём", "Прогони тесты"]);
    assert_eq!(proposed(&mut desk, &chat).await.as_deref(), Some("Прогони тесты"));
    desk.core.change_learned(Learning::Never { words: "Прогони тесты".into() }).unwrap();
    assert_eq!(proposed(&mut desk, &chat).await, None);
}

/// What the program proposes after an answer. It comes a moment after its end, and is dropped when the next one has begun.
async fn proposed(desk: &mut Desk, chat: &Chat) -> Option<String> {
    // With a path in it, so that it is no reply that could be said again.
    desk.say(chat, "Открой src/main.rs");
    desk.turns(&[&chat.members[0].id]).await;
    let words = desk.until("a proposal", |push| match push {
        Push::Chat { chat } => chat.members[0].suggestion.clone(),
        _ => None,
    });
    tokio::time::timeout(Duration::from_secs(3), words).await.ok()
}

async fn signed_in(desk: &mut Desk) {
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("the sign-in", |push| match push {
        Push::Account { account } if account.status == AccountStatus::Ready => Some(()),
        _ => None,
    })
    .await;
}

#[test(flavor = "multi_thread")]
async fn a_press_is_marked_and_is_no_habit() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    press(&desk, &chat, "Продолжай");
    desk.turns(&[&id]).await;
    let events = desk.core.events(&chat.id, None, 10).unwrap().0;
    assert!(matches!(&events[0].body, Body::User { offered: true, repeated: false, .. }), "{:?}", events[0]);
    for days in [9, 5, 2] {
        let chat = desk.chat(&["claude/own"]);
        let id = chat.members[0].id.clone();
        press(&desk, &chat, "Продолжай");
        desk.turns(&[&id]).await;
        older(&desk, &chat, days);
    }
    anew(&mut desk);
    assert!(desk.core.learned().unwrap().is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_model_writes_a_few_more_once_there_is_enough_to_read_and_nobody_is_at_work() {
    let mut desk = Desk::new().await;
    signed_in(&mut desk).await;
    let few = ["Покороче, пожалуйста", "слишком длинно, сократи", "Скинь это Антону"];
    let own = serde_json::json!({ "bubbles": ["Напиши Антону"] });
    desk.core.set(own.as_object().unwrap()).unwrap();
    said(&mut desk, 3, &few).await;
    assert!(!desk.core.learn().await.unwrap(), "three messages are not enough");
    let more: Vec<String> = (0..20).map(|place| format!("Поправь отступы {place}")).collect();
    let more: Vec<&str> = more.iter().map(String::as_str).collect();
    let chat = said(&mut desk, 2, &more).await;

    // Somebody is at work.
    let slow = desk.chat(&["claude/own"]);
    desk.say(&slow, "медленно 60");
    desk.until("a piece", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert!(!desk.core.learn().await.unwrap());
    desk.turns(&[&slow.members[0].id]).await;

    assert!(desk.core.learn().await.unwrap());
    let learned = desk.core.learned().unwrap();
    // The stand-in has written three, and one of them has the name of somebody in it.
    assert_eq!(words(&learned), ["Сделай короче", "Сверь с макетом"], "{learned:?}");
    assert_eq!((learned[0].by, learned[0].times), (By::Meant, None));
    assert_eq!(words(&desk.core.replies(&chat.id).unwrap()), ["Сделай короче"], "after a plain answer");
    said(&mut desk, 0, &more).await;
    assert!(!desk.core.learn().await.unwrap(), "once a day is enough");
}
