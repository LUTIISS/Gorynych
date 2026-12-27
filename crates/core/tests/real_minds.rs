//! What the person has chosen reaches the real `claude` and the real `codex`, and what they say is what they ask their model for. That model only
//! pretends: no login is touched and nobody's limits are spent. Every Monday GitHub runs it with the newest of both (scripts/weekly.ts), and by
//! hand: `cargo test -p gorynych-core --test real_minds -- --ignored`

#![cfg(target_os = "macos")]

mod common;
#[path = "common/real.rs"]
mod real;

use common::{Desk, member};
use gorynych_core::mind::MindChange;
use gorynych_core::model::*;
use real::{Asked, Daemons, asked, furnish, pretended_model_that_notes, real_programs};
use serde_json::json;
use tokio::test;

/// Says something, and gives what its model was asked for and what stands at the answer.
async fn says(desk: &mut Desk, chat: &Chat, asked: &Asked, words: &str) -> ((String, String), Option<String>) {
    let id = chat.members[0].id.clone();
    desk.say(chat, words);
    let end = desk.turns(&[&id]).await.remove(0);
    assert_eq!(end.0, TurnStatus::Done, "{words}: {end:?}");
    let last = desk.core.events(&chat.id, None, 100).unwrap().0.into_iter().next_back().unwrap();
    let Body::Turn { works, .. } = last.body else { panic!("{last:?}") };
    let effort = works.and_then(|works| works.effort);
    (asked.lock().unwrap().last().cloned().unwrap(), effort)
}

#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand"]
async fn the_real_programs_take_what_was_chosen_with_the_next_message_and_say_what_works() {
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let (model, asked_for) = pretended_model_that_notes();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test of this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };

    for name in asked() {
        let account = format!("{name}/own");
        let (first, second) =
            if name == "claude" { ("claude-opus-5-5", "claude-sonnet-5-5") } else { ("gpt-6-sol", "gpt-6-luna") };
        let new =
            NewMember { model: Some(first.into()), effort: Some("low".into()), mode: Mode::Full, ..member(&account) };
        let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        let id = chat.members[0].id.clone();
        let is =
            |model: &str, effort: &str, words: &str| ((model.to_owned(), effort.to_owned()), Some(words.to_owned()));
        assert_eq!(says(&mut desk, &chat, &asked_for, "один").await, is(first, "low", "Low"), "{account}, a new one");

        // The same program goes on, and the message right behind it has it already.
        let change = MindChange { model: None, effort: Some(Some("max".into())) };
        desk.core.change_mind(&id, &change).unwrap();
        assert_eq!(
            says(&mut desk, &chat, &asked_for, "два").await,
            is(first, "max", "Max"),
            "{account}, another effort"
        );
        let change = MindChange { model: Some(Some(second.into())), effort: Some(Some("medium".into())) };
        desk.core.change_mind(&id, &change).unwrap();
        assert_eq!(says(&mut desk, &chat, &asked_for, "три").await, is(second, "medium", "Medium"), "{account}, both");

        // Another model becomes usual, here and in the settings of the program. That is for new chats: a conversation keeps the one that it has, whether
        // anybody has ever named it or not, and takes the effort along. A program that is started anew hears the same.
        let mut silent = Vec::new();
        for mode in [Mode::Full, Mode::Program] {
            let new = NewMember { mode, ..member(&account) };
            let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
            let its_own = says(&mut desk, &chat, &asked_for, "сам").await.0.0;
            assert_ne!(its_own, first, "{account}: or this would say nothing");
            silent.push((chat, its_own));
        }
        let usual = json!({ name: { "model": first, "effort": "low" } });
        desk.core.set(&[("minds".to_owned(), usual)].into_iter().collect()).unwrap();
        let (file, now) = match name {
            "claude" => (home.join(".claude/settings.json"), "\"model\":\"claude-haiku-4-5\""),
            _ => (home.join(".codex/config.toml"), "model = \"pretended\""),
        };
        let settings = std::fs::read_to_string(&file).unwrap();
        assert!(settings.contains(now), "{settings}");
        std::fs::write(
            &file,
            settings.replace(now, &now.replace("claude-haiku-4-5", first).replace("pretended", first)),
        )
        .unwrap();
        desk.core.change_mind(&id, &MindChange { model: Some(None), effort: Some(None) }).unwrap();
        for when in ["with the program that is there", "after a new start"] {
            let now = says(&mut desk, &chat, &asked_for, "четыре").await;
            assert_eq!(now, is(second, "low", "Low"), "{account}, {when}");
            for (chat, its_own) in &silent {
                // These have no steps to choose from.
                let now = says(&mut desk, chat, &asked_for, "и ты").await.0.0;
                assert_eq!(now, *its_own, "{account}, {when}, {:?}", chat.members[0].mode);
            }
            desk.restart();
        }
        println!("{account}: {:?}", asked_for.lock().unwrap());
    }
}
