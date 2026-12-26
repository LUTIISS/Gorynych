//! A page that has heard no answer asks once more with the same key. What it wants is done once, also when the power goes in the middle.

mod common;

use std::time::Duration;

use common::{Desk, member};
use gorynych_core::core::Beginning;
use gorynych_core::model::*;
use tokio::test;

/// Nothing can be written into this table as long as this goes on, as if the power had gone right before it.
fn without<T>(desk: &Desk, table: &str, act: impl FnOnce() -> T) -> T {
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    let gone = "BEGIN SELECT RAISE(ABORT, 'the power is gone'); END";
    db.execute_batch(&format!("CREATE TRIGGER gone BEFORE INSERT ON {table} {gone}")).unwrap();
    let done = act();
    db.execute_batch("DROP TRIGGER gone").unwrap();
    done
}

fn spoken(desk: &Desk, chat: &Chat) -> Vec<String> {
    let events = desk.core.events(&chat.id, None, 500).unwrap().0.into_iter();
    events.filter_map(|event| if let Body::User { text, .. } = event.body { Some(text) } else { None }).collect()
}

#[test(flavor = "multi_thread")]
async fn a_chat_is_there_with_its_first_message_and_its_key_or_not_at_all() {
    let mut desk = Desk::new().await;
    // Its files are given to it before anything else is written.
    let files = [desk.core.keep_file("заметки.txt", b"one", None).unwrap().id];
    let (members, project) = ([member("claude/own")], desk.project.clone());
    let with = Beginning { key: "a", text: Some("который раз"), files: &files, ..Beginning::default() };
    let begin = |desk: &Desk| desk.core.once("a", || desk.core.begin_chat(&project, &members, &with));
    for table in ["member", "event", "done"] {
        assert!(without(&desk, table, || begin(&desk)).is_err(), "{table}");
        assert!(desk.core.state().unwrap().chats.is_empty(), "half of it is there without {table}");
    }
    let made = begin(&desk).unwrap();
    assert_eq!(begin(&desk).unwrap(), made, "however often it is asked for");
    let chat = desk.core.state().unwrap().chats.remove(0);
    assert_eq!((desk.core.state().unwrap().chats.len(), spoken(&desk, &chat)), (1, vec!["который раз".into()]));
    assert_eq!(desk.turns(&[&chat.members[0].id]).await[0].0, TurnStatus::Done);
}

#[test(flavor = "multi_thread")]
async fn a_message_is_there_with_its_key_or_not_at_all() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let line = |desk: &Desk| desk.core.chat(&chat.id).unwrap().line.into_iter().map(|one| one.text).collect::<Vec<_>>();
    // The first one is said at once, and the second one has to wait in the line.
    for (key, text) in [("a", "медленно 30"), ("b", "потом")] {
        let message = NewMessage { key: key.into(), text: text.into(), to: vec![id.clone()], ..NewMessage::default() };
        let say = |desk: &Desk| desk.core.say_once(&chat.id, &message);
        assert!(without(&desk, "done", || say(&desk)).is_err());
        assert!(!spoken(&desk, &chat).contains(&message.text) && !line(&desk).contains(&message.text), "{text}");
        let said = say(&desk).unwrap();
        assert_eq!(say(&desk).unwrap(), said, "however often it is asked for");
        if key == "a" {
            desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
        }
    }
    assert_eq!((spoken(&desk, &chat), line(&desk)), (vec!["медленно 30".into()], vec!["потом".into()]));
}
