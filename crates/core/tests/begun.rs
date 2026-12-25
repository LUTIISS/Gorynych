//! What somebody has begun to write waits on the Mac until it is sent or thrown away.

mod common;

use common::Desk;
use gorynych_core::begun::{Late, NewBegun};
use gorynych_core::model::*;
use serde_json::json;
use tokio::test;

fn version(page: &str, change: u64) -> Version {
    Version { page: page.into(), change }
}

fn words(chat: &Chat, words: &str, version: Version) -> NewBegun {
    NewBegun { chat_id: Some(chat.id.clone()), words: words.into(), version, ..NewBegun::default() }
}

fn begun(desk: &Desk) -> Vec<(String, String)> {
    desk.core.state().unwrap().begun.into_iter().map(|one| (one.id, one.words)).collect()
}

fn late(result: anyhow::Result<Begun>) -> Late {
    *result.unwrap_err().downcast_ref::<Late>().expect("another problem")
}

#[test(flavor = "multi_thread")]
async fn what_was_typed_is_there_after_the_mac_was_killed_with_everything_chosen_beside_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let file = desk.core.keep_file("сетка.txt", b"12", None).unwrap();
    let choice = json!({ "kind": "words", "once": [chat.members[0].id] });
    let new = NewBegun {
        files: vec![file.id.clone(), "gone".into()],
        choice: choice.clone(),
        ..words(&chat, "Полчаса я собирал это зада", version("phone", 7))
    };
    desk.core.keep_begun("one", &new, "nobody").unwrap();
    let of_a_new_chat = NewBegun { words: "Новый".into(), version: version("mac", 1), ..NewBegun::default() };
    desk.core.keep_begun("two", &of_a_new_chat, "nobody").unwrap();
    desk.restart();
    let state = desk.core.state().unwrap().begun;
    let [first, second] = &state[..] else { panic!("{state:?}") };
    assert_eq!(
        (first.words.as_str(), &first.files, &first.choice),
        ("Полчаса я собирал это зада", &vec![file], &choice)
    );
    assert_eq!((first.chat_id.as_ref(), &first.version), (Some(&chat.id), &version("phone", 7)));
    assert_eq!((second.chat_id.as_ref(), second.words.as_str()), (None, "Новый"));
}

#[test(flavor = "multi_thread")]
async fn whoever_has_seen_it_goes_on_with_it_and_of_two_at_once_neither_is_lost() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let keep = |id: &str, new: &NewBegun| desk.core.keep_begun(id, new, "nobody");
    keep("one", &words(&chat, "На телефоне", version("phone", 1))).unwrap();
    let on = NewBegun {
        seen: Some(version("phone", 1)), ..words(&chat, "На телефоне и на Mac", version("mac", 1))
    };
    keep("one", &on).unwrap();
    // The phone has not heard of that, and goes on where it was.
    let blind = NewBegun {
        seen: Some(version("phone", 1)), ..words(&chat, "На телефоне дальше", version("phone", 2))
    };
    assert_eq!(late(keep("one", &blind)), Late::Elsewhere);
    keep("two", &NewBegun { seen: None, ..blind }).unwrap();
    let both = [("one", "На телефоне и на Mac"), ("two", "На телефоне дальше")];
    assert_eq!(begun(&desk), both.map(|(id, words)| (id.to_owned(), words.to_owned())));
}

#[test(flavor = "multi_thread")]
async fn a_slow_request_brings_nothing_back_that_is_over() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let to = vec![chat.members[0].id.clone()];
    let keep = |desk: &Desk, id: &str, new: NewBegun| desk.core.keep_begun(id, &new, "nobody");
    keep(&desk, "one", words(&chat, "Почини вкладку", version("page", 3))).unwrap();
    // The one from before was longer on its way.
    keep(&desk, "one", words(&chat, "Почини", version("page", 2))).unwrap();
    assert_eq!(begun(&desk), [("one".to_owned(), "Почини вкладку".to_owned())]);

    let message = NewMessage {
        key: "k".into(),
        text: "Почини вкладку".into(),
        to,
        begun: Some("one".into()),
        ..NewMessage::default()
    };
    desk.core.say_once(&chat.id, &message).unwrap();
    desk.until("that it is over", |push| matches!(push, Push::BegunGone { id } if id == "one").then_some(())).await;
    assert_eq!(late(keep(&desk, "one", words(&chat, "Почини вкладку", version("page", 4)))), Late::Over);
    keep(&desk, "two", words(&chat, "Не нужно", version("page", 5))).unwrap();
    desk.core.end_begun("two").unwrap();
    assert_eq!(late(keep(&desk, "two", words(&chat, "Не нужно", version("page", 6)))), Late::Over);
    assert!(begun(&desk).is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_message_that_had_not_arrived_waits_under_its_own_name_until_it_is_said() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let to = vec![chat.members[0].id.clone()];
    let unsent =
        NewBegun { choice: json!({ "kind": "unsent", "to": to }), ..words(&chat, "привет", version("phone", 1)) };
    desk.core.keep_begun("k", &unsent, "nobody").unwrap();
    desk.restart();
    assert_eq!(begun(&desk), [("k".to_owned(), "привет".to_owned())]);
    let message = NewMessage { key: "k".into(), text: "привет".into(), to, ..NewMessage::default() };
    desk.core.say_once(&chat.id, &message).unwrap();
    desk.core.say_once(&chat.id, &message).unwrap();
    assert!(begun(&desk).is_empty());
    // The page of the phone was put away at that moment, and its last word comes behind the message.
    assert_eq!(late(desk.core.keep_begun("k", &unsent, "nobody")), Late::Over);
    let said = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert_eq!(said.iter().filter(|event| matches!(event.body, Body::User { .. })).count(), 1);
}

#[test(flavor = "multi_thread")]
async fn it_waits_with_its_chat_in_the_trash_and_goes_when_that_is_erased() {
    let mut desk = Desk::new().await;
    let [chat, other] = [(); 2].map(|()| desk.chat(&["claude/own"]));
    desk.core.keep_begun("one", &words(&chat, "Начал", version("page", 1)), "nobody").unwrap();
    desk.core.keep_begun("two", &words(&other, "И здесь", version("page", 2)), "nobody").unwrap();
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    assert_eq!(begun(&desk).len(), 2);
    desk.core.erase_chat(&chat.id).unwrap();
    desk.until("that it is gone", |push| matches!(push, Push::BegunGone { id } if id == "one").then_some(())).await;
    assert_eq!(begun(&desk), [("two".to_owned(), "И здесь".to_owned())]);
    assert!(desk.core.keep_begun("three", &words(&chat, "Поздно", version("page", 3)), "nobody").is_err());
}

#[test(flavor = "multi_thread")]
async fn it_is_for_the_person_alone() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    desk.core.keep_begun("one", &words(&chat, "Секретный черновик", version("page", 1)), "nobody").unwrap();
    assert!(desk.core.find("секретный").unwrap().hits.is_empty(), "the search does not know it");
    desk.say_at_once(&chat, "что ты знаешь");
    desk.turns(&[&ids[0], &ids[1]]).await;
    let heard = ids.iter().flat_map(|id| desk.said(&chat, id)).collect::<String>();
    assert!(!heard.contains("Секретный"), "{heard}");
}
