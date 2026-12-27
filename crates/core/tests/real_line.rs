//! A message goes into the running answer of the real `claude` and the real `codex`, with a model that only pretends: no login is
//! touched and nobody's limits are spent. Every Monday GitHub runs it with the newest of both (scripts/weekly.ts), and by hand:
//! `cargo test -p gorynych-core --test real_line -- --ignored`

#![cfg(target_os = "macos")]

mod common;
#[path = "common/real.rs"]
mod real;

use std::time::Duration;

use common::Desk;
use gorynych_core::core::Said;
use gorynych_core::model::*;
use real::{Daemons, MORE, WORK, asked, furnish, pretended_model, real_programs};
use tokio::test;

/// It works, and hears this in the middle.
async fn give(desk: &mut Desk, chat: &Chat, words: &str) {
    desk.say(chat, WORK);
    desk.until("its command", |push| matches!(push, Push::LiveTool { tool: Some(_), .. }).then_some(())).await;
    let Said::Waits(name) = desk.say(chat, words) else { panic!("nobody is at work") };
    let told = desk.core.say_now(&name).unwrap();
    assert_eq!(told.line[0].now, Some(IntoWork::Given));
}

#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand"]
async fn the_real_programs_read_a_message_in_the_middle_and_give_it_back_after_a_stop() {
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let model = pretended_model();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test of this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };

    for account in asked().into_iter().map(|name| format!("{name}/own")) {
        let member = NewMember { account_id: account.clone(), model: None, effort: None, mode: Mode::Full, role: None };
        let chat = desk.core.create_chat(&desk.project, &[member], None).unwrap();
        let id = chat.members[0].id.clone();

        give(&mut desk, &chat, MORE).await;
        let end = desk.turns(&[&id]).await.remove(0);
        let events = desk.core.events(&chat.id, None, 100).unwrap().0;
        println!("{account}: {events:#?}");
        assert_eq!(end.0, TurnStatus::Done, "{account}: {end:?}");
        let kinds: Vec<&str> = events
            .iter()
            .map(|event| match &event.body {
                Body::User { text, .. } => text,
                Body::Tool { .. } => "command",
                Body::Read { during: Some(_), .. } => "reads",
                Body::Answer { text } if text.contains(MORE) => "answers to both",
                Body::Turn { .. } => "end",
                _ => "something else",
            })
            .collect();
        assert_eq!(kinds, [WORK, "command", MORE, "reads", "answers to both", "end"], "{account}");

        give(&mut desk, &chat, "передумал").await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        desk.core.stop(&id).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped, "{account}");
        // It would have begun with it by now.
        tokio::time::sleep(Duration::from_secs(2)).await;
        let after = desk.core.chat(&chat.id).unwrap();
        let line: Vec<_> = after.line.iter().map(|one| (one.text.as_str(), one.now)).collect();
        assert_eq!((line, after.members[0].state), (vec![("передумал", None)], MemberState::Idle), "{account}");
    }
}
