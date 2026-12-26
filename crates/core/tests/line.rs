//! What is said while somebody is at work waits in a line.

mod common;

use std::time::Duration;

use common::Desk;
use gorynych_core::core::Said;
use gorynych_core::line::LineChange;
use gorynych_core::model::*;
use serde_json::json;
use tokio::test;

fn now(desk: &Desk, chat: &Chat) -> Chat {
    desk.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap()
}

fn line(desk: &Desk, chat: &Chat) -> Vec<String> {
    now(desk, chat).line.into_iter().map(|one| one.text).collect()
}

/// It has to wait, and this is its name there.
fn wait(desk: &Desk, chat: &Chat, text: &str, to: &[&str]) -> String {
    let to: Vec<String> = to.iter().map(|id| (*id).to_owned()).collect();
    match desk.core.say(&chat.id, text, &to).unwrap() {
        Said::Waits(id) => id,
        Said::Seq(_) => panic!("{text} was said at once"),
    }
}

/// What the person has said in this chat, in the order of the chat.
fn spoken(desk: &Desk, chat: &Chat) -> Vec<String> {
    let events = desk.core.events(&chat.id, None, 500).unwrap().0.into_iter();
    events.filter_map(|event| if let Body::User { text, .. } = event.body { Some(text) } else { None }).collect()
}

/// Until the first words are there, so that everything after it comes in the middle.
async fn at_work(desk: &mut Desk, chat: &Chat, pieces: u32) {
    desk.say(chat, &format!("медленно {pieces}"));
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
}

fn change(desk: &Desk, id: &str, change: LineChange) -> Chat {
    desk.core.change_waiting(id, &change).unwrap()
}

#[test(flavor = "multi_thread")]
async fn what_is_said_in_the_middle_waits_over_the_chat_and_goes_in_its_order_without_a_quiet_moment() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 12).await;
    for text in ["раз", "два"] {
        wait(&desk, &chat, text, &[&id]);
    }
    assert_eq!(
        (line(&desk, &chat), spoken(&desk, &chat)),
        (vec!["раз".into(), "два".into()], vec!["медленно 12".into()])
    );
    // Between two answers nobody sees a chat in which nothing happens and something waits.
    let mut ends = 0;
    desk.until("three answers", |push| {
        match push {
            Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } } => ends += 1,
            Push::Chat { chat } => {
                let member = &chat.members[0];
                let is_quiet = member.state == MemberState::Idle && member.queued == 0;
                assert!(!is_quiet || chat.line.is_empty(), "{chat:?}");
            }
            _ => {}
        }
        (ends == 3).then_some(())
    })
    .await;
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: раз", "Ты сказал: два"]);
    assert_eq!(
        (line(&desk, &chat), spoken(&desk, &chat)),
        (vec![], vec!["медленно 12".into(), "раз".into(), "два".into()])
    );
    assert!(now(&desk, &chat).unread, "whoever left them there has not seen the answers");
}

#[test(flavor = "multi_thread")]
async fn a_waiting_message_can_be_changed_moved_taken_away_and_brought_back() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 20).await;
    let [one, two, three] = ["раз", "два", "три"].map(|text| wait(&desk, &chat, text, &[&id]));
    change(&desk, &two, LineChange { text: Some(" два с половиной ".into()), ..LineChange::default() });
    let moved = change(&desk, &three, LineChange { before: Some(one.clone()), ..LineChange::default() });
    let texts = |chat: &Chat| chat.line.iter().map(|one| one.text.clone()).collect::<Vec<_>>();
    assert_eq!(texts(&moved), ["три", "раз", "два с половиной"]);
    let moved = change(&desk, &three, LineChange { before: Some(String::new()), ..LineChange::default() });
    assert_eq!(texts(&moved), ["раз", "два с половиной", "три"]);
    assert_eq!(texts(&desk.core.drop_waiting(&one).unwrap()), ["два с половиной", "три"]);
    assert!(desk.core.change_waiting(&two, &LineChange { text: Some(" ".into()), ..LineChange::default() }).is_err());
    let back = change(&desk, &one, LineChange { back: true, ..LineChange::default() });
    assert_eq!(texts(&back), ["раз", "два с половиной", "три"], "it comes back to its place");
    desk.core.drop_waiting(&one).unwrap();
    for _ in 0..3 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: два с половиной", "Ты сказал: три"]);
    let late = desk.core.change_waiting(&two, &LineChange { text: Some("поздно".into()), ..LineChange::default() });
    assert!(late.unwrap_err().to_string().contains("уже отправлено"));
}

#[test(flavor = "multi_thread")]
async fn nobody_who_is_free_waits_for_somebody_who_is_busy_and_each_keeps_the_order() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [slow, quick] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.core.say(&chat.id, "медленно 20", std::slice::from_ref(&slow)).unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    // For both, and one of them can begin.
    assert!(matches!(desk.say(&chat, "раз"), Said::Seq(_)));
    desk.turns(&[&quick]).await;
    wait(&desk, &chat, "два", &[&slow]);
    // This one is free, and has nothing before it.
    assert!(matches!(desk.core.say(&chat.id, "мимо", std::slice::from_ref(&quick)).unwrap(), Said::Seq(_)));
    // And this one would go past "два".
    wait(&desk, &chat, "три", &[&slow, &quick]);
    assert_eq!(line(&desk, &chat), ["два", "три"]);
    for _ in 0..4 {
        desk.turns(&[&slow]).await;
    }
    assert_eq!(desk.said(&chat, &slow)[1..], ["Ты сказал: раз", "Ты сказал: два", "Ты сказал: три"]);
}

#[test(flavor = "multi_thread")]
async fn after_a_stop_or_an_error_the_line_stands_still_until_somebody_answers_well_again() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 200).await;
    for text in ["раз", "упади", "два", "три"] {
        wait(&desk, &chat, text, &[&id]);
    }
    desk.core.stop(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    let held = now(&desk, &chat).held.unwrap();
    assert_eq!((held.by, held.members, held.until), (HeldBy::Stopped, vec![id.clone()], None));
    // What is typed now is about what has just happened, so it goes at once, and then the line goes on.
    assert!(matches!(desk.say(&chat, "а теперь"), Said::Seq(_)));
    desk.turns(&[&id]).await;
    desk.turns(&[&id]).await;
    // The next one has failed, and nothing goes after it.
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Failed);
    assert_eq!(
        (now(&desk, &chat).held.unwrap().by, line(&desk, &chat)),
        (HeldBy::Failed, vec!["два".into(), "три".into()])
    );
    // One press: the answer that has broken off comes to its end, and then the others follow.
    desk.core.go_on_with_line(&chat.id, false).unwrap();
    for _ in 0..3 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(
        desk.said(&chat, &id)[1..],
        ["Ты сказал: а теперь", "Ты сказал: раз", "Начал и ", "Продолжаю.", "Ты сказал: два", "Ты сказал: три"]
    );
    assert_eq!(now(&desk, &chat).held, None);
}

#[test(flavor = "multi_thread")]
async fn the_work_is_stopped_for_one_of_them_and_the_others_follow_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 400).await;
    wait(&desk, &chat, "раз", &[&id]);
    let two = wait(&desk, &chat, "два", &[&id]);
    desk.core.begin_with(&two).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    for _ in 0..2 {
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    }
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: два", "Ты сказал: раз"]);
}

#[test(flavor = "multi_thread")]
async fn together_they_are_one_message_and_a_command_stays_alone() {
    let mut desk = Desk::new().await;
    desk.core.set(serde_json::json!({ "line": "together" }).as_object().unwrap()).unwrap();
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 12).await;
    let file = desk.core.keep_file("бриф.txt", "текст".as_bytes(), None).unwrap();
    wait(&desk, &chat, "раз", &[&id]);
    desk.core.say_with(&chat.id, "два", &[file.id], std::slice::from_ref(&id)).unwrap();
    wait(&desk, &chat, "/compact", &[&id]);
    wait(&desk, &chat, "три", &[&id]);
    for _ in 0..4 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(spoken(&desk, &chat)[1..], ["раз\n\nдва", "/compact", "три"]);
    let events = desk.core.events(&chat.id, None, 500).unwrap().0;
    let files = events.iter().find_map(|event| match &event.body {
        Body::User { text, files, .. } if text.starts_with("раз") => Some(files.len()),
        _ => None,
    });
    assert_eq!(files, Some(1));
}

#[test(flavor = "multi_thread")]
async fn while_one_is_being_changed_nothing_goes_past_it_and_a_page_that_is_gone_holds_nobody_up() {
    let mut desk = Desk::with_patience(Duration::from_secs(2)).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 6).await;
    let one = wait(&desk, &chat, "раз", &[&id]);
    wait(&desk, &chat, "два", &[&id]);
    let editing = |on| LineChange { editing: Some(on), ..LineChange::default() };
    assert!(change(&desk, &one, editing(true)).line[0].editing);
    desk.turns(&[&id]).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(line(&desk, &chat), ["раз", "два"], "somebody is still writing");
    change(&desk, &one, LineChange { text: Some("раз и навсегда".into()), ..LineChange::default() });
    for _ in 0..2 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: раз и навсегда", "Ты сказал: два"]);
    // This page is closed in the middle.
    at_work(&mut desk, &chat, 6).await;
    let last = wait(&desk, &chat, "три", &[&id]);
    change(&desk, &last, editing(true));
    for _ in 0..2 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ты сказал: три");
}

#[test(flavor = "multi_thread")]
async fn after_a_restart_the_line_is_there_and_waits_for_the_person() {
    let mut desk = Desk::new().await;
    // Whoever wants to say so by himself: without that the answer goes on, and the line after it (again.rs).
    desk.core.set(json!({ "goOn": false }).as_object().unwrap()).unwrap();
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    // It asks before it has said a word.
    desk.say(&chat, "вопрос");
    let (before, _) = desk.ask().await;
    wait(&desk, &chat, "раз", &[&id]);
    wait(&desk, &chat, "два", &[&id]);
    desk.restart();
    let found = now(&desk, &chat);
    assert_eq!((found.held.unwrap().by, found.line.len()), (HeldBy::Failed, 2));
    desk.core.go_on_with_line(&chat.id, false).unwrap();
    let (ask, _) = desk.ask().await;
    assert_ne!(ask, before);
    // While it asks the line waits for the answer.
    assert_eq!(line(&desk, &chat), ["раз", "два"]);
    desk.core.answer(&ask, true, None, Answers::new()).unwrap();
    for _ in 0..3 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.said(&chat, &id).split_off(desk.said(&chat, &id).len() - 2), ["Ты сказал: раз", "Ты сказал: два"]);
}

#[test(flavor = "multi_thread")]
async fn when_the_limit_is_back_the_line_goes_on_by_itself() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 6).await;
    wait(&desk, &chat, "упади", &[&id]);
    wait(&desk, &chat, "раз", &[&id]);
    for _ in 0..2 {
        desk.turns(&[&id]).await;
    }
    assert!(desk.core.go_on_with_line(&chat.id, true).unwrap_err().to_string().contains("Неизвестно"));
    let store = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let later = |at: &str| store.execute("UPDATE chat SET goes_on = ? WHERE id = ?", [at, &chat.id]).unwrap();
    later("2099-01-01T00:00:00Z");
    desk.core.go_on_when_it_is_time();
    let held = now(&desk, &chat).held.unwrap();
    assert_eq!((held.goes_on, held.until.as_deref()), (true, Some("2099-01-01T00:00:00Z")));
    later("2020-01-01T00:00:00Z");
    desk.core.go_on_when_it_is_time();
    for _ in 0..2 {
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    }
    assert_eq!(desk.said(&chat, &id)[2..], ["Продолжаю.", "Ты сказал: раз"]);
    assert_eq!((now(&desk, &chat).held, line(&desk, &chat)), (None, vec![]));
}

#[test(flavor = "multi_thread")]
async fn it_is_known_when_a_limit_comes_back_and_the_line_can_be_told_to_wait_for_that() {
    for account in ["claude/own", "codex/own"] {
        let mut desk = Desk::new().await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        at_work(&mut desk, &chat, 6).await;
        wait(&desk, &chat, "лимит кончился", &[&id]);
        wait(&desk, &chat, "раз", &[&id]);
        for _ in 0..2 {
            desk.turns(&[&id]).await;
        }
        let held = now(&desk, &chat).held.unwrap();
        assert_eq!(
            (held.by, held.until.as_deref(), held.goes_on),
            (HeldBy::Failed, Some("2099-01-01T00:00:00Z"), false),
            "{account}"
        );
        let told = || desk.core.go_on_with_line(&chat.id, true).unwrap().held.unwrap().goes_on;
        assert_eq!((told(), told()), (true, false), "{account}: the same again takes it back");
    }
}

#[test(flavor = "multi_thread")]
async fn one_whose_answer_has_broken_off_holds_the_others_up_only_until_it_goes_on() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [first, second] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.core.say(&chat.id, "медленно 400", std::slice::from_ref(&first)).unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    wait(&desk, &chat, "только первому", &[&first]);
    wait(&desk, &chat, "обоим", &[&first, &second]);
    desk.core.stop(&first).unwrap();
    desk.turns(&[&first]).await;
    let both = now(&desk, &chat).line[0].id.clone();
    desk.core.drop_waiting(&both).unwrap();
    assert_eq!(line(&desk, &chat), ["обоим"], "it is for the one that was stopped as well");
    desk.core.go_on_with_line(&chat.id, false).unwrap();
    let mut ends = 0;
    desk.until("three answers", |push| {
        let is_end = matches!(push, Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } });
        ends += usize::from(is_end);
        (ends == 3).then_some(())
    })
    .await;
    assert_eq!(desk.said(&chat, &first)[1..], ["Продолжаю.", "Ты сказал: обоим"]);
    assert_eq!(desk.said(&chat, &second), ["Ты сказал: обоим"]);
}

#[test(flavor = "multi_thread")]
async fn a_check_is_a_part_of_the_work_and_the_line_waits_for_the_end_of_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [author, checker] = [0, 1].map(|place| chat.members[place].id.clone());
    let check = Check { by: checker.clone(), rounds: 2 };
    desk.core.change_chat(&chat.id, &ChatChange { check: Some(Some(check)), ..ChatChange::default() }).unwrap();
    desk.core.say(&chat.id, "вердикты: Доработать, Принято\nмедленно 6", std::slice::from_ref(&author)).unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    wait(&desk, &chat, "дальше", &[&author]);
    // The answer, the first look, the correction, the second look, and only then what has waited.
    desk.turns(&[&checker]).await;
    assert_eq!(line(&desk, &chat), ["дальше"]);
    desk.turns(&[&checker]).await;
    desk.turns(&[&author]).await;
    assert_eq!(desk.said(&chat, &author)[1..], ["Исправил.", "Ты сказал: дальше"]);
}

#[test(flavor = "multi_thread")]
async fn a_repeat_stands_there_once_and_what_is_thrown_away_takes_its_line_along() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [first, second] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say(&chat, "медленно 400");
    let mut begun = std::collections::HashSet::new();
    desk.until("both at work", |push| {
        if let Push::Live { member_id, .. } = push {
            begun.insert(member_id.clone());
        }
        (begun.len() == 2).then_some(())
    })
    .await;
    let (rule, everybody) = (Rule::Every { minutes: 5 }, [first, second.clone()]);
    desk.core.keep_repeat(None, &chat.id, "проверь почту", &everybody, rule, true).unwrap();
    let now_here = jiff::Timestamp::now().to_zoned_datetime(jiff::tz::TimeZone::system());
    for hours in [1, 2, 3] {
        desk.core.say_what_is_due(&(now_here.clone() + jiff::SignedDuration::from_hours(hours)));
    }
    let found = now(&desk, &chat).line;
    assert_eq!((found.len(), found[0].repeated), (1, true));
    // Somebody leaves: what was for this one only goes along, and the rest is for those who are here.
    wait(&desk, &chat, "только второму", &[&second]);
    desk.core.stop(&second).unwrap();
    desk.turns(&[&second]).await;
    desk.core.remove_member(&second).unwrap();
    let left = now(&desk, &chat).line;
    assert_eq!(left.iter().map(|one| (one.text.as_str(), one.to.len())).collect::<Vec<_>>(), [("проверь почту", 1)]);
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    let back = desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(false), ..ChatChange::default() }).unwrap();
    assert!(back.line.is_empty());
}

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

/// What has happened in a chat, in short.
fn events(desk: &Desk, chat: &Chat) -> Vec<String> {
    let all = desk.core.events(&chat.id, None, 500).unwrap().0;
    let place = |seq: i64| all.iter().position(|event| event.seq == seq).unwrap();
    let told = all.iter().map(|event| match &event.body {
        Body::User { text, .. } => format!("> {text}"),
        Body::Answer { text } if text.starts_with("кусок") => "куски".into(),
        Body::Answer { text } => text.clone(),
        Body::Read { of, during: Some(during) } => format!("читает {} посреди {}", place(*of), place(*during)),
        Body::Read { of, during: None } => format!("начинает с {}", place(*of)),
        Body::Tool { title, .. } => format!("$ {title}"),
        Body::Turn { status, .. } => format!("{status:?}"),
        other => format!("{other:?}"),
    });
    told.collect()
}

async fn until_read(desk: &mut Desk) {
    let is_read =
        |push: &Push| matches!(push, Push::Event { event: ChatEvent { body: Body::Read { .. }, .. } }).then_some(());
    desk.until("somebody to read it", is_read).await;
}

#[test(flavor = "multi_thread")]
async fn what_is_said_into_the_work_is_read_in_the_middle_and_stops_nothing() {
    for account in ALL {
        let mut desk = Desk::new().await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        at_work(&mut desk, &chat, 30).await;
        wait(&desk, &chat, "потом", &[&id]);
        let file = desk.core.keep_file("бриф.txt", "текст".as_bytes(), None).unwrap();
        desk.core.say_with(&chat.id, "и ещё тест", &[file.id], std::slice::from_ref(&id)).unwrap();
        let now = now(&desk, &chat).line[1].id.clone();
        let told = desk.core.say_now(&now).unwrap();
        assert_eq!(
            told.line.iter().map(|one| (one.text.as_str(), one.now)).collect::<Vec<_>>(),
            [("и ещё тест", Some(IntoWork::Given)), ("потом", None)],
            "{account}: until it is read it stands in the line"
        );
        for _ in 0..2 {
            desk.turns(&[&id]).await;
        }
        assert_eq!(
            events(&desk, &chat),
            [
                "> медленно 30",
                "куски",
                "> и ещё тест",
                "читает 2 посреди 0",
                "Учёл: и ещё тест и файл",
                "куски",
                "Done",
                "> потом",
                "Ты сказал: потом",
                "Done"
            ],
            "{account}"
        );
    }
}

#[test(flavor = "multi_thread")]
async fn until_it_is_read_it_belongs_to_the_agent_and_a_stop_gives_it_back() {
    for account in &ALL[..2] {
        let mut desk = Desk::new().await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        let begins = |push: &Push| matches!(push, Push::LiveTool { tool: Some(_), .. }).then_some(());
        desk.say(&chat, "работай 400");
        desk.until("the command", begins).await;
        let one = wait(&desk, &chat, "сначала тест", &[&id]);
        desk.core.say_now(&one).unwrap();
        // The program has it for a moment before the stop comes.
        tokio::time::sleep(Duration::from_millis(300)).await;
        let change = LineChange { text: Some("поздно".into()), ..LineChange::default() };
        assert!(desk.core.change_waiting(&one, &change).unwrap_err().to_string().contains("уже у агента"), "{account}");
        assert!(desk.core.drop_waiting(&one).is_err());
        desk.core.stop(&id).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
        tokio::time::sleep(Duration::from_millis(300)).await;
        let after = now(&desk, &chat);
        assert_eq!((after.line[0].text.as_str(), after.line[0].now), ("сначала тест", None), "{account}");
        assert_eq!(after.held.unwrap().by, HeldBy::Stopped, "{account}: nothing goes by itself after a stop");
        // It is the person's again, and can be what follows the next stop.
        desk.core.begin_with(&one).unwrap();
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ты сказал: сначала тест", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn one_that_was_given_already_can_be_what_follows_a_stop() {
    for account in &ALL[..2] {
        let mut desk = Desk::new().await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "работай 400");
        desk.until("the command", |push| matches!(push, Push::LiveTool { tool: Some(_), .. }).then_some(())).await;
        wait(&desk, &chat, "раз", &[&id]);
        let two = wait(&desk, &chat, "два", &[&id]);
        desk.core.say_now(&two).unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        desk.core.begin_with(&two).unwrap();
        for _ in 0..3 {
            desk.turns(&[&id]).await;
        }
        assert_eq!(
            events(&desk, &chat)[1..],
            ["$ cargo test", "Stopped", "> два", "Ты сказал: два", "Done", "> раз", "Ты сказал: раз", "Done"],
            "{account}"
        );
    }
}

#[test(flavor = "multi_thread")]
async fn what_comes_too_late_for_an_answer_begins_the_next_one_and_is_answered_once() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "не отвлекаясь 12");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    wait(&desk, &chat, "раз", &[&id]);
    let two = wait(&desk, &chat, "два", &[&id]);
    desk.core.say_now(&two).unwrap();
    for _ in 0..3 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(
        events(&desk, &chat)[1..],
        ["куски", "Done", "> два", "начинает с 3", "Ты сказал: два", "Done", "> раз", "Ты сказал: раз", "Done"]
    );
    assert_eq!(now(&desk, &chat).members[0].queued, 0);
}

/// Something of its own goes on beside it, so it is not put to rest either, and nobody would find out by that.
#[test(flavor = "multi_thread")]
async fn a_message_that_a_program_has_lost_in_the_middle_is_said_to_it_again() {
    let mut desk = Desk::with_patience(Duration::from_secs(2)).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "забывчиво 10");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let one = wait(&desk, &chat, "раз", &[&id]);
    wait(&desk, &chat, "два", &[&id]);
    desk.core.say_now(&one).unwrap();
    for _ in 0..3 {
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    }
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: раз", "Ты сказал: два"]);
    assert!(line(&desk, &chat).is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_program_that_takes_nothing_in_the_middle_gets_it_first_after_its_answer() {
    for account in ALL {
        let mut desk = Desk::new().await;
        std::fs::write(desk.folder.join("deaf"), "").unwrap();
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        at_work(&mut desk, &chat, 20).await;
        wait(&desk, &chat, "раз", &[&id]);
        let two = wait(&desk, &chat, "два", &[&id]);
        desk.core.say_now(&two).unwrap();
        let refused = desk
            .until("a no", |push| match push {
                Push::Chat { chat } if chat.line.first()?.now == Some(IntoWork::Refused) => Some(chat.line.clone()),
                _ => None,
            })
            .await;
        assert_eq!(refused.iter().map(|one| one.text.as_str()).collect::<Vec<_>>(), ["два", "раз"], "{account}");
        for _ in 0..3 {
            assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}: nobody was stopped");
        }
        assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: два", "Ты сказал: раз"], "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn of_several_the_free_one_begins_and_the_busy_one_reads_the_same_message_in_the_middle() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [busy, free] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.core.say(&chat.id, "медленно 40", std::slice::from_ref(&busy)).unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    wait(&desk, &chat, "только тебе", &[&busy]);
    let both = NewMessage {
        key: "both".into(),
        text: "вы оба".into(),
        to: vec![busy.clone(), free.clone()],
        now: true,
        ..NewMessage::default()
    };
    // It would go past "только тебе", so it stood in the line for a moment.
    assert_eq!(desk.core.say_once(&chat.id, &both).unwrap(), Said::Waits("both".into()));
    until_read(&mut desk).await;
    assert_eq!(line(&desk, &chat), ["только тебе"]);
    desk.turns(&[&busy]).await;
    desk.turns(&[&busy]).await;
    assert_eq!(spoken(&desk, &chat), ["медленно 40", "вы оба", "только тебе"], "it is one message for both");
    let said = desk.said(&chat, &busy);
    assert_eq!((said[1].as_str(), said.last().unwrap().as_str()), ("Учёл: вы оба", "Ты сказал: только тебе"));
    assert_eq!(desk.said(&chat, &free), ["Ты сказал: вы оба"]);
}

#[test(flavor = "multi_thread")]
async fn a_command_does_not_go_into_an_answer_and_after_a_mistake_one_can_go_at_once() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let id = chat.members[0].id.clone();
    at_work(&mut desk, &chat, 200).await;
    wait(&desk, &chat, "раз", &[&id]);
    let call = wait(&desk, &chat, "/compact", &[&id]);
    assert_eq!(desk.core.say_now(&call).unwrap().line[0].now, Some(IntoWork::Refused));
    desk.core.stop(&id).unwrap();
    desk.turns(&[&id]).await;
    // Nobody works, and it goes in spite of the stop. The other one waits for a good end.
    let one = now(&desk, &chat).line[1].id.clone();
    desk.core.say_now(&one).unwrap();
    for _ in 0..2 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(spoken(&desk, &chat)[1..], ["раз", "/compact"]);
}
