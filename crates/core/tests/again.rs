//! What becomes of an answer that breaks off together with the app.

mod common;

use std::time::{Duration, Instant, SystemTime};

use common::{Desk, PATIENCE};
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::brief::Cause;
use gorynych_core::ends::Leaving;
use gorynych_core::model::*;
use serde_json::json;
use tokio::test;

/// How the answers in a chat have ended, with the reason.
fn ends(desk: &Desk, chat: &Chat) -> Vec<String> {
    let events = desk.core.events(&chat.id, None, 100).unwrap().0.into_iter();
    let end = |event: ChatEvent| match event.body {
        Body::Turn { status, problem, .. } => Some(problem.unwrap_or_else(|| format!("{status:?}"))),
        _ => None,
    };
    events.filter_map(end).collect()
}

/// Waits until so many answers in a chat have ended, also when that was before anybody could listen.
async fn until_ended(desk: &Desk, chat: &Chat, many: usize) {
    let wait = async {
        while ends(desk, chat).len() < many {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(PATIENCE, wait)
        .await
        .unwrap_or_else(|_| panic!("only this has ended: {:?}", ends(desk, chat)));
}

/// A chat in the middle of an answer that would take a while.
async fn in_the_middle(desk: &mut Desk) -> (Chat, String) {
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 400");
    let of_it = id.clone();
    desk.until("the first words", |push| {
        matches!(push, Push::Live { member_id, at, .. } if *member_id == of_it && *at > 0).then_some(())
    })
    .await;
    // Every other second they are noted down. Of an answer without a word the same would be asked once more.
    tokio::time::sleep(Duration::from_millis(2300)).await;
    (chat, id)
}

/// The last sign of life was so many minutes ago.
fn long_ago(desk: &Desk, minutes: u64) {
    let sign = std::fs::File::options().write(true).open(desk.data.join("last-sign")).unwrap();
    sign.set_modified(SystemTime::now() - Duration::from_secs(60 * minutes)).unwrap();
}

/// Nobody has begun anything a moment after the start.
async fn is_quiet(desk: &Desk, chat: &Chat, member: &str) -> bool {
    tokio::time::sleep(Duration::from_millis(700)).await;
    desk.state_of(chat, member) == MemberState::Idle
}

#[test(flavor = "multi_thread")]
async fn after_a_sudden_end_the_answer_goes_on_by_itself_and_what_waited_comes_after_it() {
    let mut desk = Desk::new().await;
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.say(&chat, "который раз");
    desk.restart();
    until_ended(&desk, &chat, 3).await;
    let said = desk.said(&chat, &id);
    // Nobody had to write, and nothing was asked twice.
    let [.., goes_on, next] = &said[..] else { panic!("{said:?}") };
    assert!(goes_on == "Продолжаю." && next.starts_with("раз "), "{said:?}");
    assert_eq!(ends(&desk, &chat), ["Горыныч неожиданно закрылся. Продолжаю с того же места", "Done", "Done"]);
}

#[test(flavor = "multi_thread")]
async fn whatever_brings_the_app_down_does_not_do_so_again_and_again() {
    let mut desk = Desk::new().await;
    let (chat, id) = in_the_middle(&mut desk).await;
    std::fs::write(desk.folder.join("go-on-slowly"), "").unwrap();
    desk.restart();
    desk.until("the words that go on", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await, "the same question has gone on twice");
    assert_eq!(ends(&desk, &chat)[1], "Горыныч неожиданно закрылся, и ответ оборвался");
    // The person can still say so, and the next question goes on by itself again.
    std::fs::remove_file(desk.folder.join("go-on-slowly")).unwrap();
    desk.core.again(&id).unwrap();
    until_ended(&desk, &chat, 3).await;
    desk.say(&chat, "медленно 400");
    desk.until("the next words", |push| matches!(push, Push::Live { at, .. } if *at > 0).then_some(())).await;
    tokio::time::sleep(Duration::from_millis(2300)).await;
    desk.restart();
    until_ended(&desk, &chat, 5).await;
    assert_eq!(ends(&desk, &chat)[2..], ["Done", "Горыныч неожиданно закрылся. Продолжаю с того же места", "Done"]);
}

#[test(flavor = "multi_thread")]
async fn after_an_update_it_goes_on_however_long_that_took_and_after_the_person_has_closed_the_app_not() {
    let mut desk = Desk::new().await;
    let (chat, _) = in_the_middle(&mut desk).await;
    desk.core.leaves(Leaving::Renewed);
    desk.core.close().await;
    long_ago(&desk, 60 * 24);
    desk.restart();
    until_ended(&desk, &chat, 2).await;
    assert_eq!(ends(&desk, &chat), ["Горыныч обновился. Продолжаю с того же места", "Done"]);

    // The person has been told what breaks off, and has said yes.
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.core.leaves(Leaving::Closed);
    desk.core.close().await;
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await);
    assert_eq!(ends(&desk, &chat), ["Горыныч был закрыт, и ответ оборвался"]);
}

#[test(flavor = "multi_thread")]
async fn it_goes_on_after_each_update_also_after_the_first_one_that_knows_how() {
    let mut desk = Desk::new().await;
    let (chat, _) = in_the_middle(&mut desk).await;
    // An older version has left no word about its end.
    desk.core.close().await;
    std::fs::remove_file(desk.data.join("last-sign")).unwrap();
    std::fs::write(desk.folder.join("go-on-slowly"), "").unwrap();
    desk.restart();
    desk.until("the words that go on", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    // The second update comes in the middle of the same long answer.
    tokio::time::sleep(Duration::from_millis(2300)).await;
    desk.core.leaves(Leaving::Renewed);
    desk.core.close().await;
    std::fs::remove_file(desk.folder.join("go-on-slowly")).unwrap();
    desk.restart();
    until_ended(&desk, &chat, 3).await;
    let goes_on = "Горыныч обновился. Продолжаю с того же места";
    assert_eq!(ends(&desk, &chat), [goes_on, goes_on, "Done"]);
}

#[test(flavor = "multi_thread")]
async fn whoever_waits_for_the_turn_to_go_on_is_at_work_for_everybody_and_can_be_stopped() {
    let mut desk = Desk::new().await;
    let mut all = Vec::new();
    for _ in 0..3 {
        all.push(in_the_middle(&mut desk).await);
    }
    desk.restart();
    // No red mark and no button in the meantime, in no chat. On a busy Mac the first one may have finished by now.
    for (chat, id) in &all {
        let state = desk.state_of(chat, id);
        assert!(state != MemberState::Idle || ends(&desk, chat).len() == 2, "{:?}", ends(&desk, chat));
    }
    // They begin in the order of their chats, so the last one still has a while to wait.
    let (chat, id) = all.last().unwrap();
    desk.core.stop(id).unwrap();
    assert_eq!(desk.state_of(chat, id), MemberState::Idle);
    for (other, _) in all.iter().filter(|(_, other)| other != id) {
        until_ended(&desk, other, 2).await;
    }
    tokio::time::sleep(Duration::from_millis(900)).await;
    assert_eq!(ends(&desk, chat), ["Горыныч неожиданно закрылся. Продолжаю с того же места", "Stopped"]);
}

#[test(flavor = "multi_thread")]
async fn an_answer_does_not_go_on_in_a_version_of_the_chat_that_the_person_has_left() {
    let mut desk = Desk::new().await;
    let mut all = Vec::new();
    for _ in 0..3 {
        all.push(in_the_middle(&mut desk).await);
    }
    desk.restart();
    // The last one still has a while to wait for its turn, and the person says it in other words.
    let (chat, id) = all.pop().unwrap();
    let asked = desk.core.events(&chat.id, None, 100).unwrap().0[0].seq;
    let (key, to) = ("other".to_owned(), vec![id.clone()]);
    let other =
        NewMessage { key, text: "который раз".into(), to, instead: Some(asked), ..NewMessage::default() };
    desk.core.say_there(&chat.id, &other).await.unwrap();
    until_ended(&desk, &chat, 1).await;
    for (other, _) in &all {
        until_ended(&desk, other, 2).await;
    }
    tokio::time::sleep(Duration::from_millis(900)).await;
    assert_eq!((desk.said(&chat, &id), ends(&desk, &chat)), (vec!["раз 1".to_owned()], vec!["Done".to_owned()]));
    let versions = desk.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap().versions;
    let old = desk.core.look_at_way(&chat.id, versions[0].ways[0].as_ref().unwrap()).unwrap().events;
    let last = &old.last().unwrap().body;
    assert!(matches!(last, Body::Turn { status: TurnStatus::Stopped, .. }), "{last:?}");
}

#[test(flavor = "multi_thread")]
async fn after_more_than_an_hour_and_for_whoever_does_not_want_it_there_is_only_the_button() {
    let mut desk = Desk::new().await;
    let (chat, id) = in_the_middle(&mut desk).await;
    long_ago(&desk, 61);
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await, "the person has long gone on in another way");

    // Nobody works in the trash.
    let (chat, id) = in_the_middle(&mut desk).await;
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    disk.execute("UPDATE chat SET deleted = '2026-12-25T00:00:00Z' WHERE id = ?", [&chat.id]).unwrap();
    drop(disk);
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await);

    desk.core.set(json!({ "goOn": false }).as_object().unwrap()).unwrap();
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await);
    desk.core.again(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await, [(TurnStatus::Done, None)]);
}

/// Only macOS tells what runs, and for whom.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_program_that_still_writes_for_nobody_is_ended_before_its_conversation_goes_on() {
    let mut desk = Desk::new().await;
    let (_, id) = in_the_middle(&mut desk).await;
    let programs = || -> Vec<i32> {
        let all = gorynych_core::processes::all().into_iter();
        all.filter(|one| one.member.as_ref() == Some(&id)).map(|one| one.pid).collect()
    };
    let former = programs();
    assert_eq!(former.len(), 1);
    desk.restart();
    assert!(!programs().contains(&former[0]), "two of them write into the same conversation");
}

#[test(flavor = "multi_thread")]
async fn those_who_go_on_begin_one_after_another() {
    let mut desk = Desk::new().await;
    let mut all = Vec::new();
    for _ in 0..3 {
        all.push(in_the_middle(&mut desk).await.1);
    }
    desk.restart();
    let mut begun: Vec<(String, Instant)> = Vec::new();
    desk.until("everybody", |push| {
        if let Push::Chat { chat } = push {
            let member = &chat.members[0];
            if member.state != MemberState::Idle && !begun.iter().any(|(id, _)| *id == member.id) {
                begun.push((member.id.clone(), Instant::now()));
            }
        }
        (begun.len() == all.len()).then_some(())
    })
    .await;
    for pair in begun.windows(2) {
        let between = pair[1].1 - pair[0].1;
        assert!(between > Duration::from_millis(300), "two programs in the same moment: {between:?}");
    }
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_goes_on_keeps_to_how_far_it_may_go_in_its_chat() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("go-on-aloud"), "").unwrap();
    let line = |finish| Bounds { finish: Some(finish), ..Bounds::default() };
    desk.core.set_bounds(Place::Everywhere, &line(Finish::Commit)).unwrap();

    let (chat, id) = in_the_middle(&mut desk).await;
    desk.restart();
    until_ended(&desk, &chat, 2).await;
    let heard = desk.said(&chat, &id).pop().unwrap();
    assert!(heard.starts_with("<go_on>"), "its conversation knows where the work ends: {heard}");

    // It was at work when the person has thought better of it, and nobody has said a word since.
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.core.set_bounds(Place::Chat(&chat.id), &line(Finish::Files)).unwrap();
    desk.restart();
    until_ended(&desk, &chat, 2).await;
    let heard = desk.said(&chat, &id).pop().unwrap();
    assert!(heard.starts_with("<about>\nHow far you go") && heard.ends_with("</go_on>"), "{heard}");
    assert!(heard.contains("Finish line: changed files") && !heard.contains("Finish line: a commit"), "{heard}");
    desk.say(&chat, "что слышал");
    until_ended(&desk, &chat, 3).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "что слышал", "once is enough");
}

#[test(flavor = "multi_thread")]
async fn a_message_that_was_perhaps_never_heard_is_told_with_all_that_belongs_to_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [me, other] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.core.set_bounds(Place::Everywhere, &Bounds { finish: Some(Finish::Commit), ..Bounds::default() }).unwrap();
    desk.core.say(&chat.id, "который раз", &[me.clone(), other.clone()]).unwrap();
    desk.turns(&[&me, &other]).await;
    // It has got the message, and before its first word the app is gone.
    let thinks = desk.folder.join("lost-in-thought");
    std::fs::write(&thinks, "").unwrap();
    desk.core.say(&chat.id, "что слышал", std::slice::from_ref(&me)).unwrap();
    while thinks.exists() {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    desk.restart();
    let wait = async {
        while desk.said(&chat, &me).len() < 2 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(PATIENCE, wait).await.unwrap();
    let heard = desk.said(&chat, &me).pop().unwrap();
    assert!(heard.contains("Finish line: a commit") && heard.ends_with("что слышал"), "{heard}");
    assert!(heard.contains("раз 1"), "what the other one has said belongs to it as well: {heard}");
}

#[test(flavor = "multi_thread")]
async fn work_that_was_cut_off_is_not_over_for_whoever_looks_from_above() {
    let mut desk = Desk::new().await;
    desk.core.set(json!({ "briefs": true }).as_object().unwrap()).unwrap();
    let outcome = |desk: &Desk, chat: &Chat| {
        desk.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap().outcome
    };
    // It goes on, so nobody writes an overview of one half of it, also not when a page asks for one.
    std::fs::write(desk.folder.join("go-on-slowly"), "").unwrap();
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.restart();
    desk.core.write_briefs(std::slice::from_ref(&chat.id), Cause::Seen).unwrap();
    tokio::time::sleep(Duration::from_millis(700)).await;
    let brief = desk.core.brief(&chat.id).unwrap();
    assert!(!brief.making && brief.at.is_none() && brief.problem.is_none(), "{brief:?}");
    assert_ne!((desk.state_of(&chat, &id), outcome(&desk, &chat)), (MemberState::Idle, Some(TurnStatus::Done)));
    desk.core.stop(&id).unwrap();
    desk.turns(&[&id]).await;

    // It does not go on, and still it has not come to its end: on the board it is to be done, and not done.
    desk.core.set(json!({ "goOn": false }).as_object().unwrap()).unwrap();
    let (chat, id) = in_the_middle(&mut desk).await;
    desk.restart();
    assert!(is_quiet(&desk, &chat, &id).await);
    assert_eq!(outcome(&desk, &chat), Some(TurnStatus::Failed));
    assert!(desk.core.brief(&chat.id).unwrap().at.is_none(), "nobody has asked for it");
}
