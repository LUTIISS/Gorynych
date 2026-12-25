//! The person goes back in a chat, and nothing is lost by it.

mod common;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU32, Ordering};

use common::{Desk, member};
use gorynych_core::Fork;
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::core::Said;
use gorynych_core::model::*;
use serde_json::json;
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];
/// Says how many messages the conversation of a program has had.
const COUNT: &str = "который раз";

/// What stands in a chat: messages with the letter of the person, and answers with the place of their member. Its ends are left out.
fn read(chat: &Chat, events: &[ChatEvent]) -> Vec<String> {
    let of = |id: &Option<String>| {
        let place = chat.members.iter().position(|member| Some(&member.id) == id.as_ref());
        place.map_or("?".to_owned(), |place| place.to_string())
    };
    let line = |event: &ChatEvent| match &event.body {
        Body::User { text, .. } => Some(format!("> {text}")),
        Body::Answer { text } => Some(format!("{}: {text}", of(&event.member_id))),
        Body::Relay { .. } => Some(format!("relay {}", of(&event.member_id))),
        _ => None,
    };
    events.iter().filter_map(line).collect()
}

/// What a page sends when the person says something at another place than the end of the chat.
fn there(instead: Option<i64>, way: Option<&str>, text: &str, to: &[&str]) -> NewMessage {
    static KEYS: AtomicU32 = AtomicU32::new(0);
    NewMessage {
        key: format!("key-{}", KEYS.fetch_add(1, Ordering::Relaxed)),
        text: text.into(),
        to: to.iter().map(|id| id.to_string()).collect(),
        instead,
        way: way.map(str::to_owned),
        ..NewMessage::default()
    }
}

fn number(said: Said) -> i64 {
    if let Said::Seq(seq) = said { seq } else { panic!("it stands in the line") }
}

trait Back {
    fn now(&self, chat: &Chat) -> Chat;
    fn lines(&self, chat: &Chat) -> Vec<String>;
    /// The person's messages, by their numbers.
    fn asked(&self, chat: &Chat) -> Vec<i64>;
    /// Where nobody of them is at work.
    fn say_to(&self, chat: &Chat, text: &str, to: &[&str]) -> i64;
    /// Without waiting for the answer.
    async fn say_instead(&self, chat: &Chat, seq: i64, text: &str, to: &[&str]) -> i64;
    async fn change(&mut self, chat: &Chat, seq: i64, text: &str, to: &[&str]) -> i64;
    async fn begins(&mut self, member: &str);
    /// The conversation that a member goes on with.
    fn session(&self, member: &str) -> Option<String>;
}

impl Back for Desk {
    fn now(&self, chat: &Chat) -> Chat {
        self.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap()
    }

    fn lines(&self, chat: &Chat) -> Vec<String> {
        read(chat, &self.core.events(&chat.id, None, 500).unwrap().0)
    }

    fn asked(&self, chat: &Chat) -> Vec<i64> {
        let events = self.core.events(&chat.id, None, 500).unwrap().0;
        events.iter().filter(|event| matches!(event.body, Body::User { .. })).map(|event| event.seq).collect()
    }

    fn say_to(&self, chat: &Chat, text: &str, to: &[&str]) -> i64 {
        let to: Vec<String> = to.iter().map(|id| id.to_string()).collect();
        number(self.core.say(&chat.id, text, &to).unwrap())
    }

    async fn say_instead(&self, chat: &Chat, seq: i64, text: &str, to: &[&str]) -> i64 {
        number(self.core.say_there(&chat.id, &there(Some(seq), None, text, to)).await.unwrap())
    }

    async fn change(&mut self, chat: &Chat, seq: i64, text: &str, to: &[&str]) -> i64 {
        let new = self.say_instead(chat, seq, text, to).await;
        self.turns(to).await;
        new
    }

    async fn begins(&mut self, member: &str) {
        self.until("the first words", |push| {
            matches!(push, Push::Live { member_id, .. } if member_id == member).then_some(())
        })
        .await;
    }

    fn session(&self, member: &str) -> Option<String> {
        let store = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        store.query_row("SELECT session FROM member WHERE id = ?", [member], |row| row.get(0)).unwrap()
    }
}

fn ids(chat: &Chat) -> Vec<&str> {
    chat.members.iter().map(|member| member.id.as_str()).collect()
}

fn text(event: &ChatEvent) -> &str {
    if let Body::Answer { text } | Body::User { text, .. } = &event.body { text } else { "" }
}

#[test(flavor = "multi_thread")]
async fn a_changed_message_is_answered_as_if_nothing_had_come_after_it() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.as_str();
        for _ in 0..3 {
            desk.say(&chat, COUNT);
            desk.turns(&[id]).await;
        }
        assert_eq!(
            desk.lines(&chat).iter().filter(|line| line.starts_with('0')).collect::<Vec<_>>(),
            ["0: раз 1", "0: раз 2", "0: раз 3"]
        );
        let second = desk.asked(&chat)[1];
        let new = desk.change(&chat, second, "иначе\nкоторый раз", &[id]).await;
        // The program goes on after its first answer, and does not know that there were others.
        assert_eq!(desk.lines(&chat), ["> который раз", "0: раз 1", "> иначе\nкоторый раз", "0: раз 2"], "{account}");
        let versions = desk.now(&chat).versions;
        assert_eq!((versions.len(), versions[0].seq, &versions[0].member_id), (1, new, &None), "{account}");
        let [Some(old), None] = versions[0].ways.as_slice() else { panic!("{account}: {versions:?}") };

        // The first way is still there, as a whole, and looking at it changes nothing.
        let view = desk.core.look_at_way(&chat.id, old).unwrap();
        assert_eq!(
            (view.from, read(&chat, &view.events)),
            (second, vec!["> который раз".into(), "0: раз 2".into(), "> который раз".into(), "0: раз 3".into()])
        );
        assert_eq!(view.versions[0].ways, [None, Some(String::new())], "{account}: the other one has no name yet");
        assert_eq!(desk.lines(&chat).len(), 4);
        assert_eq!(desk.now(&chat).versions, versions, "{account}: it was only looked at");

        // Whoever goes on with it has the agent back that remembers it.
        desk.core.go_on_with_way(&chat.id, old).await.unwrap();
        desk.say(&chat, COUNT);
        desk.turns(&[id]).await;
        assert_eq!(desk.lines(&chat).last().unwrap(), "0: раз 4", "{account}");
        let versions = desk.now(&chat).versions;
        assert_eq!(
            (versions[0].seq, versions[0].ways.iter().position(Option::is_none)),
            (second, Some(0)),
            "{account}"
        );
        // And once more to the other one. A request that is repeated does nothing.
        let other = versions[0].ways[1].clone().unwrap();
        desk.core.go_on_with_way(&chat.id, &other).await.unwrap();
        desk.core.go_on_with_way(&chat.id, &other).await.unwrap();
        desk.say(&chat, COUNT);
        desk.turns(&[id]).await;
        assert_eq!(
            desk.lines(&chat)[2..],
            ["> иначе\nкоторый раз", "0: раз 2", "> который раз", "0: раз 3"],
            "{account}"
        );
    }
}

#[test(flavor = "multi_thread")]
async fn the_first_message_can_be_changed_too_and_names_the_chat_anew() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    let first = desk.say_at_once(&chat, COUNT);
    desk.turns(&[id]).await;
    assert_eq!(desk.now(&chat).title, COUNT);
    desk.change(&chat, first, "Почини вход\nкоторый раз", &[id]).await;
    assert_eq!((desk.now(&chat).title, desk.said(&chat, id)), ("Почини вход".into(), vec!["раз 1".to_owned()]));
    // A name that the person has given stays.
    let named = ChatChange { title: Some("Моё".into()), ..Default::default() };
    desk.core.change_chat(&chat.id, &named).unwrap();
    let now = desk.asked(&chat)[0];
    desk.change(&chat, now, "Ещё иначе", &[id]).await;
    let chat = desk.now(&chat);
    assert_eq!((chat.title.as_str(), chat.versions[0].ways.len()), ("Моё", 3));
    assert!(chat.versions[0].ways[2].is_none(), "the newest stands last: {:?}", chat.versions);
}

#[test(flavor = "multi_thread")]
async fn whoever_has_heard_nothing_of_it_goes_on_undisturbed() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|place| chat.members[place].id.as_str());
    desk.say(&chat, "среда");
    desk.turns(&[claude, codex]).await;
    let number = |said: String| said.split("номер=").nth(1).unwrap().split(' ').next().unwrap().to_owned();
    let before = [claude, codex].map(|id| number(desk.said(&chat, id).pop().unwrap()));
    desk.say_to(&chat, "только тебе", &[claude]);
    desk.turns(&[claude]).await;
    let second = desk.asked(&chat)[1];
    desk.change(&chat, second, "среда", &[claude]).await;
    desk.say_to(&chat, "среда", &[codex]);
    desk.turns(&[codex]).await;
    let after = [claude, codex].map(|id| number(desk.said(&chat, id).pop().unwrap()));
    assert_ne!(before[0], after[0], "this one had to go back");
    assert_eq!(before[1], after[1], "and this one was closed for nothing");
}

#[test(flavor = "multi_thread")]
async fn whoever_went_on_in_both_ways_remembers_only_the_one_that_stands_there() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say(&chat, COUNT);
    desk.turns(&[&claude, &codex]).await;
    let seq = desk.say_to(&chat, "только тебе", &[&claude]);
    desk.turns(&[&claude]).await;
    // Codex has nothing to do with this, and answers in the new way as well as in the old one.
    desk.change(&chat, seq, "только тебе, иначе", &[&claude]).await;
    let ask = async |desk: &mut Desk| {
        desk.say_to(&chat, COUNT, &[&codex]);
        desk.turns(&[&codex]).await;
        desk.said(&chat, &codex).pop().unwrap()
    };
    assert_eq!(ask(&mut desk).await, "раз 2");
    let other = |desk: &Desk| desk.now(&chat).versions[0].ways.iter().flatten().next().unwrap().clone();
    for (n, said) in ["раз 2", "раз 3", "раз 3", "раз 4"].into_iter().enumerate() {
        desk.core.go_on_with_way(&chat.id, &other(&desk)).await.unwrap();
        assert_eq!(ask(&mut desk).await, said, "{n}");
    }
}

#[test(flavor = "multi_thread")]
async fn one_answers_anew_and_the_answers_of_the_others_stay() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&ALL);
    let all = ids(&chat);
    for _ in 0..2 {
        desk.say(&chat, COUNT);
        desk.turns(&all).await;
    }
    let last = desk.asked(&chat)[1];
    for (place, id) in all.iter().enumerate() {
        desk.core.answer_message(id, None, last).await.unwrap();
        desk.turns(&[id]).await;
        // The same number as before: it does not know its own first answer.
        assert_eq!(desk.said(&chat, id), ["раз 1", "раз 2"], "{place}");
        assert_eq!(desk.now(&chat).versions.len(), place + 1, "{place}: the others keep theirs");
    }
    let versions = desk.now(&chat).versions;
    assert!(versions.iter().all(|one| one.seq == last && one.ways.len() == 2 && one.ways[1].is_none()), "{versions:?}");
    assert_eq!(desk.asked(&chat).len(), 2, "nothing was said again");

    // The first answer of one of them comes back without touching the others.
    let of_codex = versions.iter().find(|one| one.member_id.as_deref() == Some(all[1])).unwrap();
    let before = desk.core.events(&chat.id, None, 500).unwrap().0;
    desk.core.go_on_with_way(&chat.id, of_codex.ways[0].as_ref().unwrap()).await.unwrap();
    let after = desk.core.events(&chat.id, None, 500).unwrap().0;
    let seqs = |events: &[ChatEvent], id: &str| {
        events.iter().filter(|event| event.member_id.as_deref() == Some(id)).map(|event| event.seq).collect::<Vec<_>>()
    };
    assert_ne!(seqs(&before, all[1]), seqs(&after, all[1]));
    assert_eq!((seqs(&before, all[0]), seqs(&before, all[2])), (seqs(&after, all[0]), seqs(&after, all[2])));
}

#[test(flavor = "multi_thread")]
async fn what_was_said_after_an_answer_comes_back_with_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let all = ids(&chat);
    let [claude, codex] = [all[0], all[1]];
    let first = desk.say_at_once(&chat, "первое\nкоторый раз");
    desk.turns(&all).await;
    // Both answer the first message twice, and then it goes on with the second answers.
    for id in [claude, codex] {
        desk.core.answer_message(id, None, first).await.unwrap();
        desk.turns(&[id]).await;
    }
    desk.say(&chat, "второе\nкоторый раз");
    desk.turns(&all).await;
    let whole = desk.lines(&chat);
    assert_eq!(whole.len(), 6);
    let way = |desk: &Desk, id: &str, place: usize| {
        let versions = desk.now(&chat).versions;
        let of = versions.iter().find(|one| one.member_id.as_deref() == Some(id)).unwrap();
        of.ways[place].clone().unwrap()
    };

    // With the first answer of Claude nothing has been said yet.
    desk.core.go_on_with_way(&chat.id, &way(&desk, claude, 0)).await.unwrap();
    assert_eq!(desk.lines(&chat).len(), 3);
    assert_eq!(desk.now(&chat).versions.len(), 2, "the second message hangs at the other answer");
    // It goes on from here in its own way.
    desk.say_to(&chat, "третье\nкоторый раз", &[claude]);
    desk.turns(&[claude]).await;
    assert_eq!(desk.lines(&chat)[3..], ["> третье\nкоторый раз", "0: раз 2"]);

    // The other answer has everything below it that it had, and this one as well.
    desk.core.go_on_with_way(&chat.id, &way(&desk, claude, 1)).await.unwrap();
    assert_eq!(desk.lines(&chat), whole);
    desk.core.go_on_with_way(&chat.id, &way(&desk, claude, 0)).await.unwrap();
    assert_eq!(desk.lines(&chat)[3..], ["> третье\nкоторый раз", "0: раз 2"]);

    // Two steps aside, and the way that is wanted then hangs at answers that do not stand there now. They come with it.
    desk.core.go_on_with_way(&chat.id, &way(&desk, codex, 0)).await.unwrap();
    assert_eq!(desk.lines(&chat).len(), 3);
    desk.core.go_on_with_way(&chat.id, &way(&desk, claude, 1)).await.unwrap();
    assert_eq!(desk.lines(&chat).len(), 3, "it was said after the other answer of Codex");
    desk.core.go_on_with_way(&chat.id, &way(&desk, codex, 1)).await.unwrap();
    assert_eq!(desk.lines(&chat), whole);
    // And everybody remembers what stands there.
    desk.say(&chat, COUNT);
    desk.turns(&all).await;
    assert_eq!(all.iter().map(|id| desk.said(&chat, id).pop().unwrap()).collect::<Vec<_>>(), ["раз 3", "раз 3"]);
}

#[test(flavor = "multi_thread")]
async fn versions_inside_of_a_version_are_found_again() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    for text in ["один", "два", "три"] {
        desk.say(&chat, text);
        desk.turns(&[id]).await;
    }
    let [_, second, third] = desk.asked(&chat)[..] else { panic!() };
    desk.change(&chat, third, "три иначе", &[id]).await;
    let inner = desk.now(&chat).versions[0].ways[0].clone().unwrap();
    desk.change(&chat, second, "два иначе", &[id]).await;
    let versions = desk.now(&chat).versions;
    assert_eq!(versions.len(), 1, "the versions of the third message have gone along: {versions:?}");
    let outer = versions[0].ways[0].clone().unwrap();
    let view = desk.core.look_at_way(&chat.id, &outer).unwrap();
    assert_eq!(read(&chat, &view.events)[2..], ["> три иначе", "0: Ты сказал: три иначе"]);
    let nested = view.versions.iter().find(|one| one.ways.contains(&Some(inner.clone())));
    assert_eq!(nested.unwrap().ways.len(), 2);
    // One press leads there, through the one that it is in.
    let view = desk.core.look_at_way(&chat.id, &inner).unwrap();
    assert_eq!(read(&chat, &view.events), ["> два", "0: Ты сказал: два", "> три", "0: Ты сказал: три"]);
    desk.core.go_on_with_way(&chat.id, &inner).await.unwrap();
    assert_eq!(
        desk.lines(&chat).iter().filter(|line| line.starts_with('>')).collect::<Vec<_>>(),
        ["> один", "> два", "> три"]
    );
    assert_eq!(desk.now(&chat).versions.len(), 2);
}

#[test(flavor = "multi_thread")]
async fn whoever_is_in_the_middle_of_the_old_message_is_stopped_first() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account, "claude/own"]);
        let [slow, other] = [0, 1].map(|place| chat.members[place].id.as_str());
        desk.say_to(&chat, COUNT, &[slow]);
        desk.turns(&[slow]).await;
        let seq = desk.say_to(&chat, "медленно 400", &[slow]);
        desk.begins(slow).await;
        let new = desk.say_instead(&chat, seq, COUNT, &[slow, other]).await;
        // The stop of the old one, and the end of the new one.
        assert_eq!(desk.turns(&[slow]).await[0].0, TurnStatus::Stopped, "{account}");
        desk.turns(&[slow, other]).await;
        assert_eq!(
            (desk.asked(&chat).last(), desk.said(&chat, slow)),
            (Some(&new), vec!["раз 1".to_owned(), "раз 2".into()]),
            "{account}"
        );
        let old = desk.now(&chat).versions[0].ways[0].clone().unwrap();
        let view = desk.core.look_at_way(&chat.id, &old).unwrap();
        assert!(
            view.events.iter().any(|event| text(event).starts_with("кусок0")),
            "{account}: what there was of it is kept"
        );
        assert_eq!(desk.now(&chat).held, None, "{account}: nobody was stopped in the chat as it is now");
    }
}

fn stopped(events: &[ChatEvent]) -> usize {
    events.iter().filter(|event| matches!(event.body, Body::Turn { status: TurnStatus::Stopped, .. })).count()
}

#[test(flavor = "multi_thread")]
async fn a_message_that_only_one_has_answered_yet_ends_with_the_way_it_belongs_to() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [slow, quick] = [0, 1].map(|place| chat.members[place].id.clone());
    let seq = desk.say_to(&chat, "медленно 400", &[&slow]);
    desk.begins(&slow).await;
    // The quick one begins with it at once, and for the other one it waits in the chat.
    desk.say_to(&chat, "обоим", &[&slow, &quick]);
    desk.turns(&[&quick]).await;
    desk.say_instead(&chat, seq, "лучше так", &[&slow]).await;
    desk.until("the new answer", |push| {
        matches!(push, Push::Event { event } if text(event) == "Ты сказал: лучше так").then_some(())
    })
    .await;
    desk.turns(&[&slow]).await;
    let old = desk.now(&chat).versions[0].ways[0].clone().unwrap();
    assert_eq!(stopped(&desk.core.look_at_way(&chat.id, &old).unwrap().events), 2);
    // Back there the next answer stands under its own message, and nothing begins by itself.
    desk.core.go_on_with_way(&chat.id, &old).await.unwrap();
    let last = desk.say_to(&chat, COUNT, &[&slow]);
    desk.turns(&[&slow]).await;
    assert_eq!(desk.lines(&chat)[desk.lines(&chat).len() - 2..], ["> который раз", "0: раз 2"]);
    assert!(!desk.lines(&chat).iter().any(|line| line == "0: Ты сказал: обоим"));
    // And from before this message it goes on with everything that it knew then.
    desk.change(&chat, last, COUNT, &[&slow]).await;
    assert_eq!(desk.lines(&chat).last().unwrap(), "0: раз 2");
}

#[test(flavor = "multi_thread")]
async fn what_waits_in_the_line_goes_on_after_the_place_the_person_has_gone_to() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let to = [id.clone()];
    let seq = desk.say_to(&chat, "медленно 400", &[&id]);
    desk.begins(&id).await;
    assert!(matches!(desk.core.say(&chat.id, "потом это", &to).unwrap(), Said::Waits(_)));
    desk.say_instead(&chat, seq, "лучше так", &[&id]).await;
    // The stop, and then two answers without a press in between.
    for status in [TurnStatus::Stopped, TurnStatus::Done, TurnStatus::Done] {
        assert_eq!(desk.turns(&[&id]).await[0].0, status);
    }
    let lines = desk.lines(&chat);
    assert_eq!(lines, ["> лучше так", "0: Ты сказал: лучше так", "> потом это", "0: Ты сказал: потом это"]);

    // Whoever writes in an old version is heard there before what was waiting.
    desk.say(&chat, "медленно 400");
    desk.begins(&id).await;
    assert!(matches!(desk.core.say(&chat.id, "и ещё", &to).unwrap(), Said::Waits(_)));
    let old = desk.now(&chat).versions[0].ways[0].clone().unwrap();
    desk.core.say_there(&chat.id, &there(None, Some(&old), "здесь", &[&id])).await.unwrap();
    for status in [TurnStatus::Stopped, TurnStatus::Done, TurnStatus::Done] {
        assert_eq!(desk.turns(&[&id]).await[0].0, status);
    }
    let lines = desk.lines(&chat);
    assert_eq!(lines[lines.len() - 4..], ["> здесь", "0: Ты сказал: здесь", "> и ещё", "0: Ты сказал: и ещё"]);
    assert_eq!(desk.now(&chat).line, []);

    // Whoever only goes back to a version says nothing there, and nothing else would tell the line that it may go on.
    let last = *desk.asked(&chat).last().unwrap();
    let new = desk.say_instead(&chat, last, "медленно 400", &[&id]).await;
    desk.begins(&id).await;
    assert!(matches!(desk.core.say(&chat.id, "и это", &to).unwrap(), Said::Waits(_)));
    let versions = desk.now(&chat).versions.into_iter().find(|one| one.seq == new).unwrap();
    desk.core.go_on_with_way(&chat.id, versions.ways[0].as_ref().unwrap()).await.unwrap();
    for status in [TurnStatus::Stopped, TurnStatus::Done] {
        assert_eq!(desk.turns(&[&id]).await[0].0, status);
    }
    let lines = desk.lines(&chat);
    assert_eq!(lines[lines.len() - 4..], ["> и ещё", "0: Ты сказал: и ещё", "> и это", "0: Ты сказал: и это"]);
}

#[test(flavor = "multi_thread")]
async fn a_message_that_was_read_in_the_middle_of_an_answer_can_be_changed_and_the_answer_ends_there() {
    let mut desk = Desk::new().await;
    // Only Claude can say where it was before it has read a message in the middle. The others are told in words.
    for (account, next) in [("claude/own", "раз 3"), ("codex/own", "раз 1"), ("antigravity/own", "раз 1")] {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.as_str();
        desk.say(&chat, COUNT);
        desk.turns(&[id]).await;
        let long = desk.say_to(&chat, "медленно 40", &[id]);
        desk.begins(id).await;
        let more = NewMessage { now: true, ..there(None, None, "и это", &[id]) };
        assert!(matches!(desk.core.say_once(&chat.id, &more).unwrap(), Said::Waits(_)), "{account}");
        desk.turns(&[id]).await;
        let whole = desk.lines(&chat);
        assert!(whole.iter().any(|line| line == "0: Учёл: и это"), "{account}: {whole:?}");
        let read = desk.asked(&chat)[2];

        let new = desk.change(&chat, read, COUNT, &[id]).await;
        let lines = desk.lines(&chat);
        assert!(lines[3].starts_with("0: кусок0"), "{account}: what it had said before that stays, {lines:?}");
        assert_eq!(lines[4..], ["> который раз".to_owned(), format!("0: {next}")], "{account}");
        let versions = desk.now(&chat).versions;
        assert_eq!((versions.len(), versions[0].seq, versions[0].ways.len()), (1, new, 2), "{account}");

        // A chat of its own with the first part of the answer. There it is a whole one.
        let own = desk.core.fork(&chat.id, &Fork { with_answers: true, ..from(long) }).unwrap();
        assert_eq!(desk.lines(&own), lines[..4], "{account}");
        assert!(
            desk.core
                .events(&own.id, None, 500)
                .unwrap()
                .0
                .iter()
                .all(|event| !matches!(event.body, Body::Read { .. }))
        );
        desk.say(&own, COUNT);
        desk.turns(&[&own.members[0].id]).await;
        assert_eq!(desk.said(&own, &own.members[0].id).pop().unwrap(), next, "{account}");

        // And the answer as it was, with everybody who remembers it.
        desk.core.go_on_with_way(&chat.id, versions[0].ways[0].as_ref().unwrap()).await.unwrap();
        assert_eq!(desk.lines(&chat), whole, "{account}");
        desk.say(&chat, COUNT);
        desk.turns(&[id]).await;
        assert_eq!(desk.said(&chat, id).pop().unwrap(), "раз 4", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn whoever_goes_on_from_a_first_answer_remembers_that_one_and_not_the_second() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    let first = desk.say_at_once(&chat, "привет");
    desk.turns(&[id]).await;
    let session = desk.session(id).unwrap();
    desk.core.answer_message(id, None, first).await.unwrap();
    desk.turns(&[id]).await;
    assert_ne!(desk.session(id).unwrap(), session);
    let old = desk.now(&chat).versions[0].ways[0].clone().unwrap();
    desk.core.go_on_with_way(&chat.id, &old).await.unwrap();
    assert_eq!(desk.session(id).unwrap(), session);
    let second = desk.say_at_once(&chat, "дальше");
    desk.turns(&[id]).await;
    // The name of a copy says whose it is.
    desk.change(&chat, second, "дальше иначе", &[id]).await;
    let copy = desk.session(id).unwrap();
    assert!(copy != session && copy[8..] == session[8..], "{copy} is no copy of {session}");
}

#[test(flavor = "multi_thread")]
async fn somebody_who_was_not_asked_gives_a_second_opinion_without_hearing_the_first() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say_to(&chat, "привет", &[&claude]);
    desk.turns(&[&claude]).await;
    let seq = desk.say_to(&chat, "что слышал", &[&claude]);
    desk.turns(&[&claude]).await;
    desk.core.answer_message(&codex, None, seq).await.unwrap();
    desk.turns(&[&codex]).await;
    let heard = desk.said(&chat, &codex).pop().unwrap();
    assert!(heard.contains("[Claude]\n> Ты сказал: привет") && !heard.contains("> что слышал"), "{heard}");
    assert_eq!(desk.asked(&chat).len(), 2, "the question stands there once");

    // Also one that has only come for this. Whoever has heard more since then is not asked about the old one.
    let new = desk.core.add_member(&chat.id, &member("antigravity/own")).unwrap();
    desk.core.answer_message(&new.id, None, seq).await.unwrap();
    desk.turns(&[&new.id]).await;
    let events = desk.core.events(&chat.id, None, 500).unwrap().0;
    let asked = events.iter().find(|event| event.seq == seq).unwrap();
    assert!(
        matches!(&asked.body, Body::User { to, .. } if to[..] == [claude.clone(), codex.clone(), new.id.clone()]),
        "{asked:?}"
    );
    let first = desk.asked(&chat)[0];
    let refused = desk.core.answer_message(&codex, None, first).await.unwrap_err().to_string();
    assert!(refused.contains("Отправь сообщение ещё раз"), "{refused}");
}

#[test(flavor = "multi_thread")]
async fn what_the_other_way_has_done_to_the_files_is_told_to_everybody_once() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let all = ids(&chat);
    let seq = desk.say_to(&chat, "выполни: touch a", &all[..1]);
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    desk.turns(&[all[0]]).await;
    desk.change(&chat, seq, "что слышал", &all).await;
    for id in &all {
        let heard = desk.said(&chat, id).pop().unwrap();
        assert!(heard.contains("<went_back>") && heard.contains("\nCommands were run there too"), "{heard}");
    }
    // The answers of the others are quoted, and there they repeat what they were told.
    let is_told = |heard: &str| heard.lines().any(|line| line.starts_with("Commands were run there too"));
    desk.say(&chat, "что слышал");
    desk.turns(&all).await;
    for id in &all {
        let heard = desk.said(&chat, id).pop().unwrap();
        assert!(!is_told(&heard), "told a second time: {heard}");
    }
    // Where nobody has done anything there is nothing to tell.
    let last = *desk.asked(&chat).last().unwrap();
    desk.change(&chat, last, "ещё раз\nчто слышал", &all[..1]).await;
    let heard = desk.said(&chat, all[0]).pop().unwrap();
    assert!(!is_told(&heard), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn the_overview_of_a_chat_forgets_what_came_from_the_part_that_was_left() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    for text in ["первое", "второе"] {
        desk.say(&chat, text);
        desk.turns(&[id]).await;
    }
    let asked = desk.asked(&chat);
    let line = |text: &str, from: i64| json!({ "id": text, "text": text, "done": false, "from": from });
    let brief = json!({ "at": "2026-12-25T10:00:00.000Z", "about": "Вход", "stands": "Готово", "seq": asked[1] + 2,
        "done": [line("ссылка", asked[0]), line("вход", asked[1])] });
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute("INSERT INTO digest(project, body) VALUES(?, ?)", [&chat.id, &brief.to_string()]).unwrap();
    assert_eq!(desk.now(&chat).stands.as_deref(), Some("Готово"));

    desk.change(&chat, asked[1], "иначе", &[id]).await;
    let left = desk.core.brief(&chat.id).unwrap().done;
    assert_eq!(left.iter().map(|item| item.text.as_str()).collect::<Vec<_>>(), ["ссылка"]);
    assert_eq!(desk.now(&chat).stands, None, "nobody has said yet where the other version stands");
}

#[test(flavor = "multi_thread")]
async fn a_chat_from_before_places_were_kept_is_told_in_words() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.as_str();
        for text in ["первое", "второе", "третье"] {
            desk.say(&chat, text);
            desk.turns(&[id]).await;
        }
        let file = std::fs::read_dir(&desk.data).unwrap().flatten().map(|file| file.path());
        let file = file.into_iter().find(|file| file.extension().is_some_and(|end| end == "db")).unwrap();
        rusqlite::Connection::open(file).unwrap().execute("DELETE FROM turn", []).unwrap();
        let third = desk.asked(&chat)[2];
        desk.change(&chat, third, "что слышал", &[id]).await;
        let heard = desk.said(&chat, id).pop().unwrap();
        assert!(
            heard.contains("[You, earlier]\n> Ты сказал: второе") && !heard.contains("третье"),
            "{account}: {heard}"
        );
        // From now on there is a place again.
        desk.say(&chat, COUNT);
        desk.turns(&[id]).await;
        let last = *desk.asked(&chat).last().unwrap();
        desk.change(&chat, last, COUNT, &[id]).await;
        assert_eq!(desk.said(&chat, id).pop().unwrap(), "раз 2", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_program_that_does_not_find_the_place_is_told_in_words_as_well() {
    let mut desk = Desk::new().await;
    for (account, program) in [("claude/own", "claude"), ("codex/own", "codex"), ("antigravity/own", "agy")] {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.as_str();
        for text in ["первое", "второе"] {
            desk.say(&chat, text);
            desk.turns(&[id]).await;
        }
        // It has been shortened: what is left has fewer answers than the place that is wanted.
        let homes = std::path::PathBuf::from(std::env::var_os("STAND_IN_HOME").unwrap());
        let talk = homes.join(program).join(format!("talk-{}", desk.session(id).unwrap()));
        assert!(talk.exists(), "{program}");
        std::fs::write(talk, "").unwrap();
        let second = desk.asked(&chat)[1];
        desk.change(&chat, second, "что слышал", &[id]).await;
        let heard = desk.said(&chat, id).pop().unwrap();
        assert!(
            heard.contains("[You, earlier]\n> Ты сказал: первое") && !heard.contains("второе"),
            "{program}: {heard}"
        );
    }
}

#[test(flavor = "multi_thread")]
async fn a_check_ends_with_the_task_it_was_about_and_begins_with_the_new_one() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [author, checker] = [0, 1].map(|place| chat.members[place].id.clone());
    let check = ChatChange { check: Some(Some(Check { by: checker.clone(), rounds: 2 })), ..Default::default() };
    desk.core.change_chat(&chat.id, &check).unwrap();
    let seq = desk.say_to(&chat, "сделай", &[&author]);
    desk.turns(&[&checker]).await;
    assert!(desk.lines(&chat).iter().any(|line| line.starts_with("relay")));
    desk.say_instead(&chat, seq, "сделай иначе", &[&author]).await;
    desk.turns(&[&checker]).await;
    let lines = desk.lines(&chat);
    assert_eq!(
        (lines.iter().filter(|line| line.starts_with("relay")).count(), lines[0].as_str()),
        (1, "> сделай иначе")
    );
    // Of the one who checks another word can be had, and of the one who did the work too. The check follows then.
    desk.core.answer_message(&author, None, *desk.asked(&chat).last().unwrap()).await.unwrap();
    desk.turns(&[&author, &checker]).await;
    assert_eq!(desk.lines(&chat).iter().filter(|line| line.starts_with("relay")).count(), 1);
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_waited_for_room_on_the_disk_is_a_place_to_go_back_to_as_well() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    desk.say(&chat, COUNT);
    desk.turns(&[id]).await;
    let second = desk.say_at_once(&chat, "медленно 20");
    desk.begins(id).await;
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    let full = "CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;";
    disk.execute_batch(full).unwrap();
    desk.turns(&[id]).await;
    // What is only in memory cannot be put aside, so nobody goes back over it, and nothing is lost.
    let before = desk.lines(&chat);
    assert!(desk.core.say_there(&chat.id, &there(Some(second), None, "иначе", &[id])).await.is_err());
    assert_eq!(desk.lines(&chat), before);

    // With room again it goes aside together with the message that it answers.
    disk.execute_batch("DROP TRIGGER full").unwrap();
    desk.change(&chat, second, COUNT, &[id]).await;
    assert_eq!(desk.lines(&chat)[2..], ["> который раз", "0: раз 2"]);
    let old = desk.now(&chat).versions[0].ways[0].clone().unwrap();
    desk.core.go_on_with_way(&chat.id, &old).await.unwrap();
    assert_eq!(desk.lines(&chat), before);
    // Its place was kept under a number that had only been promised to the end of that answer.
    let third = desk.say_at_once(&chat, COUNT);
    desk.turns(&[id]).await;
    desk.change(&chat, third, COUNT, &[id]).await;
    assert_eq!(desk.said(&chat, id).pop().unwrap(), "раз 3");
}

#[test(flavor = "multi_thread")]
async fn a_chat_is_erased_with_everything_that_was_put_aside() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    let seq = desk.say_at_once(&chat, "секретное слово");
    desk.turns(&[id]).await;
    desk.change(&chat, seq, "другое", &[id]).await;
    let thrown = |deleted| ChatChange { deleted: Some(deleted), ..Default::default() };
    desk.core.change_chat(&chat.id, &thrown(true)).unwrap();
    let refused = desk.core.say_there(&chat.id, &there(Some(seq), None, "а?", &[id])).await;
    assert!(refused.unwrap_err().to_string().contains("в корзине"));
    desk.core.erase_chat(&chat.id).unwrap();
    let file = desk.data.join("gorynych.db");
    let db = rusqlite::Connection::open(file).unwrap();
    for table in ["event", "words", "turn", "way", "member"] {
        let left: i64 = db.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| row.get(0)).unwrap();
        assert_eq!(left, 0, "{table}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_message_that_is_refused_changes_nothing_and_one_that_is_sent_twice_is_said_once() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let seq = desk.say_at_once(&chat, "привет");
    desk.turns(&[&id]).await;
    let before = (desk.lines(&chat), desk.now(&chat).turned);
    let long = "я".repeat(200_001);
    for (seq, text, to) in [
        (seq, "  ", &[id.as_str()][..]),
        (seq, "а?", &["nobody"]),
        (seq, "а?", &[]),
        (seq, &long, &[&id]),
        // An answer, and nothing at all.
        (seq + 1, "а?", &[&id]),
        (9999, "а?", &[&id]),
    ] {
        assert!(desk.core.say_there(&chat.id, &there(Some(seq), None, text, to)).await.is_err());
    }
    assert!(desk.core.answer_message(&id, None, 9999).await.is_err());
    assert!(desk.core.look_at_way(&chat.id, "nothing").is_err());
    assert_eq!((desk.lines(&chat), desk.now(&chat).turned), before);
    // And the agent goes on as if nobody had tried.
    desk.say(&chat, COUNT);
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2");

    // The page has not heard the answer to its request.
    let new = there(Some(seq), None, "другое", &[&id]);
    let [first, second] =
        [desk.core.say_there(&chat.id, &new).await.unwrap(), desk.core.say_there(&chat.id, &new).await.unwrap()];
    assert_eq!((first, desk.now(&chat).versions[0].ways.len()), (second, 2));
}

fn from(seq: i64) -> Fork<'static> {
    Fork { way: None, seq, with_answers: false, only: None }
}

#[test(flavor = "multi_thread")]
async fn a_chat_of_its_own_begins_with_agents_that_remember_what_was_said_up_to_there() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.as_str();
        for _ in 0..3 {
            desk.say(&chat, COUNT);
            desk.turns(&[id]).await;
        }
        let second = desk.asked(&chat)[1];
        let own = desk.core.fork(&chat.id, &Fork { with_answers: true, ..from(second) }).unwrap();
        assert_eq!(desk.lines(&own), ["> который раз", "0: раз 1", "> который раз", "0: раз 2"], "{account}");
        assert_eq!((own.title.as_str(), own.unread, own.members[0].state), ("Новый чат", false, MemberState::Idle));
        let branch = own.branch.clone().unwrap();
        let last = desk.core.events(&own.id, None, 500).unwrap().0.last().unwrap().seq;
        assert_eq!((&branch.chat_id, branch.seq, branch.end), (&chat.id, second, last), "{account}");
        // Both go on, and neither hears of the other.
        for (one, said) in [(&own, "раз 3"), (&chat, "раз 4"), (&own, "раз 4"), (&chat, "раз 5")] {
            desk.say(one, COUNT);
            let id = one.members[0].id.as_str();
            desk.turns(&[id]).await;
            assert_eq!(desk.said(one, id).pop().unwrap(), said, "{account}");
        }
        // In the new one the person can go back as well, also before the place where it began.
        let first = desk.asked(&own)[1];
        desk.change(&own, first, COUNT, &[&own.members[0].id]).await;
        assert_eq!(desk.lines(&own)[2..], ["> который раз", "0: раз 2"], "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_chat_that_begins_before_a_message_waits_for_the_person_and_takes_its_name_from_them() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let all = ids(&chat);
    desk.say(&chat, "первое");
    desk.turns(&all).await;
    let file = desk.core.keep_file("бриф.txt", b"text", None).unwrap();
    let everybody: Vec<String> = all.iter().map(|id| id.to_string()).collect();
    let said = number(desk.core.say_with(&chat.id, "второе", std::slice::from_ref(&file.id), &everybody).unwrap());
    desk.turns(&all).await;
    let own = desk.core.fork(&chat.id, &from(said)).unwrap();
    assert_eq!(desk.lines(&own).len(), 3);
    assert_eq!(own.members.len(), 2);
    // The message goes back into the field, with its file, which belongs to both now.
    let members: Vec<String> = own.members.iter().map(|member| member.id.clone()).collect();
    desk.core.say_with(&own.id, "что слышал", std::slice::from_ref(&file.id), &members).unwrap();
    desk.turns(&[&members[0], &members[1]]).await;
    let heard = desk.said(&own, &members[0]).pop().unwrap();
    assert!(heard.contains("[Codex]\n> Ты сказал: первое") && !heard.contains("второе"), "{heard}");
    assert_eq!(desk.now(&own).title, "что слышал");
    for deleted in [&chat, &own] {
        assert!(desk.core.kept_file(&file.id, false).is_ok(), "one of them still has it");
        desk.core.change_chat(&deleted.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
        desk.core.erase_chat(&deleted.id).unwrap();
    }
    assert!(desk.core.kept_file(&file.id, false).is_err());
}

#[test(flavor = "multi_thread")]
async fn one_agent_can_be_taken_along_alone_and_what_the_others_said_stays_under_their_names() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let all = ids(&chat);
    let first = desk.say_at_once(&chat, "привет");
    desk.turns(&all).await;
    let own = desk.core.fork(&chat.id, &Fork { with_answers: true, only: Some(all[1]), ..from(first) }).unwrap();
    let [codex] = own.members.as_slice() else { panic!("{:?}", own.members) };
    assert_eq!((codex.provider.key(), own.former.len()), ("codex", 1));
    let events = desk.core.events(&own.id, None, 500).unwrap().0;
    assert!(events.iter().any(|event| event.member_id.as_ref() == Some(&own.former[0].id)));
    desk.say_to(&own, "что слышал", &[&codex.id]);
    desk.turns(&[&codex.id]).await;
    let heard = desk.said(&own, &codex.id).pop().unwrap();
    assert!(heard.contains("[Claude]\n> Ты сказал: привет"), "{heard}");
    assert!(desk.core.fork(&chat.id, &Fork { only: Some("nobody"), ..from(first) }).is_err());
}

#[test(flavor = "multi_thread")]
async fn nobody_goes_further_by_themselves_in_a_chat_that_branches_off() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let words = Some("Миграции не трогай".into());
    let bounds = Bounds { finish: Some(Finish::Files), words, ..Bounds::default() };
    desk.core.set_bounds(Place::Chat(&chat.id), &bounds).unwrap();
    let seq = desk.say_at_once(&chat, "привет");
    desk.turns(&[&chat.members[0].id]).await;
    let own = desk.core.fork(&chat.id, &Fork { way: None, seq, with_answers: true, only: None }).unwrap();
    assert_eq!(desk.core.state().unwrap().bounds.chats[&own.id], bounds);
    // Its agent has been told that already.
    let id = own.members[0].id.as_str();
    desk.say(&own, "что слышал");
    desk.turns(&[id]).await;
    assert_eq!(desk.said(&own, id).pop().unwrap(), "что слышал");
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_is_still_being_written_stays_in_the_first_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let id = chat.members[0].id.as_str();
    desk.say_to(&chat, "привет", &[id]);
    desk.turns(&[id]).await;
    // It has said its first words already, and now it asks the person.
    let seq = desk.say_to(&chat, "выполни: touch a", &[id]);
    let (ask, _) = desk.ask().await;
    assert_eq!(desk.lines(&chat).last().unwrap(), "0: Сейчас выполню.");
    let own = desk.core.fork(&chat.id, &Fork { with_answers: true, ..from(seq) }).unwrap();
    assert!(own.members.iter().all(|member| member.state == MemberState::Idle && member.queued == 0), "{own:?}");
    assert_eq!(desk.lines(&own), ["> привет", "0: Ты сказал: привет", "> выполни: touch a"]);
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    assert_eq!(desk.turns(&[id]).await[0].0, TurnStatus::Done, "nobody was stopped for it");
    // Nothing of it is known there, and nothing of it is waited for.
    desk.say_to(&own, COUNT, &[&own.members[0].id]);
    desk.turns(&[&own.members[0].id]).await;
    assert_eq!(desk.said(&own, &own.members[0].id).pop().unwrap(), "раз 2");
}

#[test(flavor = "multi_thread")]
async fn a_chat_can_branch_off_from_a_version_that_was_put_aside() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.as_str();
    desk.say(&chat, COUNT);
    desk.turns(&[id]).await;
    let old = desk.say_at_once(&chat, "по-старому\nкоторый раз");
    desk.turns(&[id]).await;
    desk.change(&chat, old, "по-новому\nкоторый раз", &[id]).await;
    let before = (desk.lines(&chat), desk.now(&chat).versions);
    let way = before.1[0].ways[0].clone().unwrap();
    let own = desk.core.fork(&chat.id, &Fork { way: Some(&way), with_answers: true, ..from(old) }).unwrap();
    assert_eq!(desk.lines(&own)[2..], ["> по-старому\nкоторый раз", "0: раз 2"]);
    assert_eq!((desk.lines(&chat), desk.now(&chat).versions), before, "it was only read");
    desk.say(&own, COUNT);
    desk.turns(&[&own.members[0].id]).await;
    assert_eq!(desk.said(&own, &own.members[0].id).pop().unwrap(), "раз 3");
}
