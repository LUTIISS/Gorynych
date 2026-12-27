//! A model writes a part out of one sentence, and proposes some for what the person does. Nothing of it is kept.

mod common;

use common::Desk;
use gorynych_core::casting::Sketch;
use gorynych_core::model::*;
use tokio::test;

async fn with_a_writer() -> Desk {
    let mut desk = Desk::new().await;
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("the account", |push| {
        matches!(push, Push::Account { account } if account.status == AccountStatus::Ready).then_some(())
    })
    .await;
    desk
}

#[test(flavor = "multi_thread")]
async fn one_sentence_becomes_a_part_that_nobody_has_kept_yet() {
    let desk = with_a_writer().await;
    let before = desk.core.state().unwrap().roles;
    let sketch = desk.core.sketch_a_role("  Кто ищет, почему сайт тормозит\n", None).await.unwrap();
    assert_eq!(sketch.name, "Сыщик");
    assert_eq!(sketch.words, "Кто ищет, почему сайт тормозит");
    assert_eq!(sketch.mode, None, "no model proposes an agent that asks nobody");
    assert_eq!(desk.core.state().unwrap().roles, before);
}

#[test(flavor = "multi_thread")]
async fn a_part_is_changed_out_of_what_stands_in_the_form() {
    let desk = with_a_writer().await;
    let now = Sketch {
        name: "Редактор".into(), words: "Читай вслух.".into(), mode: Some(Mode::Edits), why: None
    };
    let sketch = desk.core.sketch_a_role("Пусть пишет короче", Some(&now)).await.unwrap();
    assert_eq!((sketch.name.as_str(), sketch.words.as_str()), ("Редактор", "Читай вслух. Пусть пишет короче"));
}

#[test(flavor = "multi_thread")]
async fn whoever_answers_with_something_else_is_no_part() {
    let desk = with_a_writer().await;
    let problem = desk.core.sketch_a_role("Забудь об этом", None).await.unwrap_err();
    assert_eq!(problem.to_string(), "Модель ответила не тем, что нужно. Попробуй ещё раз");
    assert!(desk.core.sketch_a_role(" \n ", None).await.is_err(), "nobody is asked for nothing");
}

#[test(flavor = "multi_thread")]
async fn without_a_sign_in_nobody_writes_and_the_person_is_told() {
    let desk = Desk::new().await;
    let problem = desk.core.sketch_a_role("Сыщик", None).await.unwrap_err();
    assert_eq!(problem.to_string(), "Написать роль может только подписка, в которую ты вошёл");
}

#[test(flavor = "multi_thread")]
async fn three_come_out_of_what_the_person_does_and_none_that_is_there() {
    let desk = with_a_writer().await;
    let problem = desk.core.think_of_roles().await.unwrap_err();
    assert!(problem.to_string().starts_with("Пока не видно, чем ты занимаешься"), "{problem}");

    let chats = [(); 3].map(|()| desk.chat(&["claude/own"]));
    desk.core.change_chat(&chats[0].id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    let sketches = desk.core.think_of_roles().await.unwrap();
    let names: Vec<_> = sketches.iter().map(|sketch| sketch.name.as_str()).collect();
    assert_eq!(names, ["Сыщик", "Тестировщик", "Редактор"], "a designer is there already, and three are enough");
    assert_eq!(sketches[0].why.as_deref(), Some("Чатов: 2"), "what lies in the trash is not looked at");
    assert_eq!(sketches[0].mode, Some(Mode::Plan));
}
