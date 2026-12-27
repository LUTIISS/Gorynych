mod common;

use std::collections::BTreeMap;
use std::time::Duration;

use common::{Desk, member};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use serde_json::json;
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

#[test(flavor = "multi_thread")]
async fn every_subscription_answers() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&ALL);
    desk.say(&chat, "привет");
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    assert_eq!(desk.turns(&ids).await, vec![(TurnStatus::Done, None); 3]);
    for id in ids {
        assert_eq!(desk.said(&chat, id), ["Ты сказал: привет"]);
    }
}

#[test(flavor = "multi_thread")]
async fn two_subscriptions_write_at_the_same_time_in_one_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    desk.say(&chat, "медленно 12");
    let mut order = Vec::new();
    let mut ended = 0;
    desk.until("both answers", |push| {
        match push {
            Push::Live { member_id, .. } => order.push(member_id.clone()),
            Push::Event { event } if matches!(event.body, Body::Turn { .. }) => ended += 1,
            _ => {}
        }
        (ended == 2).then_some(())
    })
    .await;
    let changes = order.windows(2).filter(|pair| pair[0] != pair[1]).count();
    assert!(changes >= 6, "they took turns instead of writing together: {changes}");
}

#[test(flavor = "multi_thread")]
async fn one_that_is_slow_does_not_hold_up_the_other() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [slow, quick] = [&chat.members[0].id, &chat.members[1].id];
    desk.core.say(&chat.id, "медленно 60", std::slice::from_ref(slow)).unwrap();
    desk.core.say(&chat.id, "привет", std::slice::from_ref(quick)).unwrap();
    desk.turns(&[quick]).await;
    assert_ne!(desk.state_of(&chat, slow), MemberState::Idle);
}

#[test(flavor = "multi_thread")]
async fn each_hears_what_the_other_has_said() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    desk.say(&chat, "привет");
    desk.turns(&ids).await;
    desk.say(&chat, "что слышал");
    desk.turns(&ids).await;
    let claude = desk.said(&chat, ids[0]).pop().unwrap();
    assert!(claude.contains("[Codex]\n> Ты сказал: привет"), "{claude}");
    assert!(!claude.contains("[Claude]"), "its own words come back to it: {claude}");
    assert!(desk.said(&chat, ids[1]).pop().unwrap().contains("[Claude]\n> Ты сказал: привет"));
}

#[test(flavor = "multi_thread")]
async fn alone_in_a_chat_a_message_reaches_the_program_as_it_is() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "первая строка\nчто слышал");
    desk.turns(&[&chat.members[0].id]).await;
    assert_eq!(desk.said(&chat, &chat.members[0].id), ["первая строка\nчто слышал"]);
}

#[test(flavor = "multi_thread")]
async fn somebody_who_joins_later_hears_the_whole_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "привет");
    desk.turns(&[&chat.members[0].id]).await;
    let codex = desk.core.add_member(&chat.id, &member("codex/own")).unwrap();
    desk.core.say(&chat.id, "что слышал", std::slice::from_ref(&codex.id)).unwrap();
    desk.turns(&[&codex.id]).await;
    let heard = desk.said(&chat, &codex.id).pop().unwrap();
    assert!(
        heard.contains("[The person, to Claude]\n> привет") && heard.contains("[Claude]\n> Ты сказал: привет"),
        "{heard}"
    );
}

#[test(flavor = "multi_thread")]
async fn an_account_works_in_its_own_folder_and_nothing_foreign_comes_along() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "Рабочая").unwrap();
    desk.core.create_account(Provider::Codex, "work").unwrap();
    let chat = desk.chat(&["claude/Рабочая", "codex/work", "claude/own"]);
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    desk.say(&chat, "среда");
    desk.turns(&ids).await;
    let [claude, codex, own] = [0, 1, 2].map(|n| desk.said(&chat, ids[n]).pop().unwrap());
    let of = |name: &str| format!("={}", desk.data.join("accounts").join(name).display());
    assert!(claude.contains(&format!("CLAUDE_CONFIG_DIR{}", of("claude/Рабочая"))), "{claude}");
    assert!(
        codex.contains(&format!("CODEX_HOME{}", of("codex/work"))) && codex.contains("CLAUDE_CONFIG_DIR=нет"),
        "{codex}"
    );
    assert!(own.contains("CLAUDE_CONFIG_DIR=нет") && own.contains("DISABLE_AUTOUPDATER=1"), "{own}");
    for said in [claude, codex, own] {
        assert!(said.contains("CLAUDECODE=нет ANTHROPIC_API_KEY=нет OPENAI_API_KEY=нет"), "{said}");
        assert!(said.contains(&format!("папка={}", desk.folder.display())), "{said}");
    }
}

/// One letter of these turns all that follow around, and another one is not seen at all: the person would say yes to something else.
#[test(flavor = "multi_thread")]
async fn a_command_that_is_asked_about_looks_like_what_would_run() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "выполни: git push \u{202e}niam\u{202c} o\u{200b}ld # ёлка 👩\u{200d}💻");
        let (ask, body) = desk.ask().await;
        let Body::Ask { title, detail, .. } = body else { panic!() };
        let seen = "git push \\u{202e}niam\\u{202c} o\\u{200b}ld # ёлка 👩\\u{200d}💻";
        assert_eq!((title.as_str(), detail.lines().next()), (seen, Some(seen)), "{account}");
        // The program gets its own command back, letter by letter (the stand-in looks at that).
        desk.core.answer(&ask, true, None, Default::default()).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
    }
}

/// The companion on the desktop has only the question and not the chat around it, so the core says what may be allowed there.
#[test(flavor = "multi_thread")]
async fn a_question_says_whether_one_may_say_yes_to_it_from_far_away() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        for (command, expected) in [("git push origin fix-login", true), ("rm -rf ~/Documents", false)] {
            desk.say(&chat, &format!("выполни: {command}"));
            let (ask, body) = desk.ask().await;
            let Body::Ask { light, .. } = body else { panic!() };
            assert_eq!(light, expected, "{account}: {command}");
            desk.core.answer(&ask, false, None, Default::default()).unwrap();
            desk.turns(&[&id]).await;
        }
    }
}

#[test(flavor = "multi_thread")]
async fn a_command_waits_for_the_person_with_every_program() {
    let mut desk = Desk::new().await;
    for account in ALL {
        for allow in [true, false] {
            let chat = desk.chat(&[account]);
            let id = &chat.members[0].id;
            desk.say(&chat, "команда");
            let (ask, body) = desk.ask().await;
            let Body::Ask { tool, detail, .. } = body else { panic!() };
            assert_eq!((tool.as_str(), detail.as_str()), ("Команда", "rm -rf dist"), "{account}");
            assert_eq!(desk.state_of(&chat, id), MemberState::Waiting, "{account}");
            desk.core.answer(&ask, allow, None, BTreeMap::new()).unwrap();
            assert_eq!(desk.turns(&[id]).await[0].0, TurnStatus::Done, "{account}");
            let said = desk.said(&chat, id).pop().unwrap();
            assert_eq!(said == "Ответ был: да", allow, "{account}: {said}");
            if allow {
                let (events, _) = desk.core.events(&chat.id, None, 100).unwrap();
                let about = events.into_iter().find_map(|event| match event.body {
                    Body::Tool { title, about, .. } if title == "rm -rf dist" => Some(about),
                    _ => None,
                });
                let words = account.starts_with("claude").then(|| "Carry out the order".to_owned());
                assert_eq!(about, Some(words), "{account}: what an agent says of its command stands beside it");
            }
            assert!(desk.core.answer(&ask, true, None, BTreeMap::new()).is_err(), "the same button worked twice");
        }
    }
}

#[test(flavor = "multi_thread")]
async fn a_question_is_answered_with_a_choice() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own"] {
        let chat = desk.chat(&[account]);
        desk.say(&chat, "вопрос");
        let (ask, body) = desk.ask().await;
        let Body::Ask { questions: Some(questions), .. } = body else { panic!("{account}: {body:?}") };
        assert_eq!(questions[0].options[1].label, "Зелёный");
        let answers = BTreeMap::from([(questions[0].id.clone(), vec!["Зелёный".to_owned()])]);
        desk.core.answer(&ask, true, None, answers).unwrap();
        desk.turns(&[&chat.members[0].id]).await;
        assert_eq!(desk.said(&chat, &chat.members[0].id), ["Выбрано: Зелёный"], "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_stop_ends_the_answer_and_the_chat_goes_on() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "медленно 400");
        desk.until("the first words", |push| {
            matches!(push, Push::Live { member_id, .. } if *member_id == id).then_some(())
        })
        .await;
        desk.core.stop(&id).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped, "{account}");
        assert!(desk.said(&chat, &id)[0].starts_with("кусок0"), "what was written is lost");
        desk.say(&chat, "который раз");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2", "{account}: it is another conversation");
    }
}

#[test(flavor = "multi_thread")]
async fn one_that_does_not_hear_a_stop_is_ended_and_taken_up_again() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "глухо");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.core.stop(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2");
}

#[test(flavor = "multi_thread")]
async fn a_program_that_dies_says_so_and_the_conversation_is_not_lost() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "упади");
        let (status, problem) = desk.turns(&[&id]).await.remove(0);
        assert_eq!(status, TurnStatus::Failed, "{account}");
        assert!(problem.unwrap().contains("everything is lost"), "{account}");
        assert_eq!(desk.said(&chat, &id), ["Начал и "], "{account}");
        desk.say(&chat, "который раз");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_failure_is_explained_in_the_words_of_the_program() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        desk.say(&chat, "ошибка");
        let end = desk.turns(&[&chat.members[0].id]).await.remove(0);
        assert_eq!(end, (TurnStatus::Failed, Some("You've hit your limit".into())), "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn messages_wait_their_turn_and_keep_their_order() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 10");
    desk.say(&chat, "раз");
    desk.say(&chat, "два");
    let line = &desk.core.state().unwrap().chats[0].line;
    assert_eq!(line.iter().map(|one| one.text.as_str()).collect::<Vec<_>>(), ["раз", "два"]);
    for _ in 0..3 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.said(&chat, &id)[1..], ["Ты сказал: раз", "Ты сказал: два"]);
}

#[test(flavor = "multi_thread")]
async fn after_an_idle_time_the_program_is_closed_and_the_conversation_goes_on() {
    let mut desk = Desk::with_patience(Duration::from_millis(200)).await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "который раз");
        desk.turns(&[&id]).await;
        tokio::time::sleep(Duration::from_millis(700)).await;
        desk.say(&chat, "который раз");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id), ["раз 1", "раз 2"], "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_core_that_died_says_which_answers_were_cut_off() {
    let mut desk = Desk::new().await;
    // Whoever wants to say so by himself.
    desk.core.set(json!({ "goOn": false }).as_object().unwrap()).unwrap();
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    desk.core.say(&chat.id, "команда", &ids[..1]).unwrap();
    let (ask, _) = desk.ask().await;
    desk.restart();
    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert!(events.iter().any(|e| matches!(&e.body, Body::AskDone { id, withdrawn: true, .. } if *id == ask)));
    assert!(
        matches!(&events.last().unwrap().body, Body::Turn { status: TurnStatus::Failed, problem: Some(said), .. } if said.contains("оборвался"))
    );
    assert!(desk.core.answer(&ask, true, None, BTreeMap::new()).is_err());
    // The other one goes on as if nothing had happened, and the first takes its conversation up again.
    desk.say(&chat, "который раз");
    desk.turns(&[&ids[0], &ids[1]]).await;
    assert_eq!(desk.said(&chat, &ids[0]).pop().unwrap(), "раз 2");
    assert_eq!(desk.said(&chat, &ids[1]), ["раз 1"]);
}

fn questions(desk: &Desk, chat: &Chat) -> usize {
    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    events.iter().filter(|event| matches!(event.body, Body::User { .. })).count()
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_has_broken_off_goes_on_with_one_press() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "упади");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Failed, "{account}");
        desk.core.again(&id).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
        assert_eq!(desk.said(&chat, &id), ["Начал и ", "Продолжаю."], "{account}");
        assert_eq!(questions(&desk, &chat), 1, "{account}: nobody has asked twice");
        assert!(desk.core.again(&id).is_err(), "{account}: it came to its end");
        desk.say(&chat, "который раз");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 3", "{account}: it is the same conversation");
    }
}

#[test(flavor = "multi_thread")]
async fn what_was_stopped_by_the_person_can_go_on_as_well() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 100");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert!(desk.core.again(&id).is_err(), "it is still answering");
    desk.core.stop(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    desk.core.again(&id).unwrap();
    // Twice in the same moment, from two devices.
    let _ = desk.core.again(&id);
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Продолжаю.");
    let answers = desk.said(&chat, &id).into_iter().filter(|said| said == "Продолжаю.").count();
    assert_eq!(answers, 1);
    desk.core.stop(&id).unwrap();
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    assert!(desk.core.again(&id).is_err(), "nobody works in the trash");
}

#[test(flavor = "multi_thread")]
async fn after_a_restart_the_same_is_asked_once_more_where_nothing_had_been_done() {
    let mut desk = Desk::new().await;
    // Whoever wants to say so by himself.
    desk.core.set(json!({ "goOn": false }).as_object().unwrap()).unwrap();
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    // It asks to choose before it has said a word.
    desk.core.say(&chat.id, "вопрос", &ids[..1]).unwrap();
    let (before, _) = desk.ask().await;
    desk.restart();
    assert!(desk.core.again(&ids[1]).is_err(), "this one was not asked");
    desk.core.again(&ids[0]).unwrap();
    let (ask, _) = desk.ask().await;
    assert_ne!(ask, before);
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    assert_eq!(desk.turns(&[&ids[0]]).await[0].0, TurnStatus::Done);
    assert_eq!(questions(&desk, &chat), 1);
}

#[test(flavor = "multi_thread")]
async fn whoever_has_lost_the_conversation_as_well_hears_the_message_and_that_it_had_begun() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let chat = desk.chat(&["claude/x"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "упади");
    desk.turns(&[&id]).await;
    for file in std::fs::read_dir(desk.data.join("accounts/claude/x")).unwrap().flatten() {
        if file.file_name().to_string_lossy().starts_with("talk-") {
            std::fs::remove_file(file.path()).unwrap();
        }
    }
    desk.core.again(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "\"упади\" was not the last word it has heard");
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Продолжаю.");
}

#[test(flavor = "multi_thread")]
async fn a_conversation_the_program_has_lost_is_told_again() {
    let mut desk = Desk::new().await;
    for (account, place) in [("claude/x", "claude/x"), ("codex/x", "codex/x")] {
        let provider = if account.starts_with("claude") { Provider::Claude } else { Provider::Codex };
        desk.core.create_account(provider, "x").unwrap();
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "запомни слово арбуз");
        desk.turns(&[&id]).await;
        desk.falls(&chat).await;
        for file in std::fs::read_dir(desk.data.join("accounts").join(place)).unwrap().flatten() {
            if file.file_name().to_string_lossy().starts_with("talk-") {
                std::fs::remove_file(file.path()).unwrap();
            }
        }
        desk.say(&chat, "что слышал");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
        let heard = desk.said(&chat, &id).pop().unwrap();
        assert!(
            heard.contains("[The person, to you]\n> запомни слово арбуз") && heard.contains("[You, earlier]"),
            "{account}: {heard}"
        );
        let events = desk.core.events(&chat.id, None, 100).unwrap().0;
        assert!(events.iter().any(|event| matches!(&event.body, Body::Note { .. })), "{account}: nobody was told");
    }
}

#[test(flavor = "multi_thread")]
async fn a_new_mode_counts_from_the_next_answer() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "среда");
    desk.turns(&[&id]).await;
    assert!(!desk.said(&chat, &id)[0].contains("--permission-mode"));
    // Its program has ended meanwhile, and the conversation is taken up.
    desk.falls(&chat).await;
    desk.core.change_member(&id, Some(Some("opus".into())), Some(Mode::Plan)).unwrap();
    desk.say(&chat, "среда");
    desk.turns(&[&id]).await;
    let said = desk.said(&chat, &id).pop().unwrap();
    assert!(
        said.contains("--model opus") && said.contains("--permission-mode plan") && said.contains("--resume"),
        "{said}"
    );
}

#[test(flavor = "multi_thread")]
async fn limits_are_renewed_by_every_answer() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "лимит");
    let used = desk
        .until("the limit", |push| match push {
            Push::Account { account } if !account.limits.is_empty() => Some(account.limits[0].used),
            _ => None,
        })
        .await;
    assert_eq!(used.round(), 93.0);
}

#[test(flavor = "multi_thread")]
async fn a_core_that_is_closed_lets_the_programs_finish() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&ALL);
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    desk.say(&chat, "привет");
    desk.turns(&ids).await;
    let begun = std::time::Instant::now();
    desk.core.close().await;
    assert!(begun.elapsed() < Duration::from_secs(5), "a program did not hear that it is over");
}

#[test(flavor = "multi_thread")]
async fn a_page_that_was_away_gets_what_it_missed_and_the_half_written_answer() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&id]).await;
    let had = desk.core.events(&chat.id, None, 100).unwrap().0[1].seq;
    desk.say(&chat, "медленно 30");
    desk.until("some words", |push| matches!(push, Push::Live { at, .. } if *at > 30).then_some(())).await;
    let (first, mut rest) = desk.core.subscribe(Some(had)).unwrap();
    let Push::Snapshot { live, last_seq, .. } = &first[0] else { panic!() };
    let missed: Vec<i64> =
        first[1..].iter().map(|push| if let Push::Event { event } = push { event.seq } else { panic!() }).collect();
    assert_eq!(missed, (had + 1..=*last_seq).collect::<Vec<_>>());
    // The pieces that follow fit the snapshot exactly.
    let mut text = live[0].text.clone();
    let whole = loop {
        match &*tokio::time::timeout(common::PATIENCE, rest.recv()).await.unwrap().unwrap() {
            Push::Live { at, text: piece, block, .. } => {
                assert_eq!((*at, *block), (text.encode_utf16().count(), live[0].block));
                text.push_str(piece);
            }
            Push::Event { event } => {
                if let Body::Answer { text } = &event.body {
                    break text.clone();
                }
            }
            _ => {}
        }
    };
    assert_eq!(text, whole);
}

#[test(flavor = "multi_thread")]
async fn the_same_request_twice_is_one_message() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let send = || desk.core.once("key-1", || desk.core.say(&chat.id, "привет", std::slice::from_ref(&id))).unwrap();
    assert_eq!(send(), send());
    desk.turns(&[&id]).await;
    let messages = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert_eq!(messages.iter().filter(|event| matches!(event.body, Body::User { .. })).count(), 1);
}

#[test(flavor = "multi_thread")]
async fn a_folder_that_is_gone_is_said_in_words() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    std::fs::remove_dir(&desk.folder).unwrap();
    desk.say(&chat, "привет");
    let (status, problem) = desk.turns(&[&chat.members[0].id]).await.remove(0);
    assert_eq!(status, TurnStatus::Failed);
    assert!(problem.unwrap().contains("больше нет"));
}

#[test(flavor = "multi_thread")]
async fn any_folder_can_be_a_project_but_not_the_whole_disk_and_not_the_cores_own() {
    let desk = Desk::new().await;
    for path in ["/", desk.data.to_str().unwrap(), desk.data.join("accounts").to_str().unwrap(), "/nowhere"] {
        assert!(desk.core.add_project(path).is_err(), "{path}");
    }
    let home = std::env::home_dir().unwrap();
    for path in [home.to_str().unwrap(), desk.data.parent().unwrap().to_str().unwrap()] {
        assert_eq!(desk.core.add_project(path).unwrap().path, path);
    }
}

#[test(flavor = "multi_thread")]
async fn somebody_who_has_left_does_not_answer_but_is_still_quoted() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    desk.say(&chat, "привет");
    desk.turns(&ids).await;
    desk.core.remove_member(ids[1]).unwrap();
    assert!(desk.core.say(&chat.id, "привет", &[ids[1].to_owned()]).is_err());
    desk.core.say(&chat.id, "что слышал", &[ids[0].to_owned()]).unwrap();
    desk.turns(&ids[..1]).await;
    assert!(desk.said(&chat, ids[0]).pop().unwrap().contains("[Codex]\n> Ты сказал: привет"));
}

/// Codex and Antigravity count their asks from zero after every start.
#[test(flavor = "multi_thread")]
async fn a_question_is_never_taken_for_an_old_one_that_was_answered() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own", "antigravity/own"] {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        let mut names = Vec::new();
        for _ in 0..2 {
            desk.say(&chat, "команда");
            let (ask, _) = desk.ask().await;
            desk.core.answer(&ask, true, None, Answers::new()).unwrap();
            assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
            // The program goes away after a while, and the next one starts from the beginning.
            desk.restart();
            names.push(ask);
        }
        assert_ne!(names[0], names[1], "{account}");
        assert!(desk.core.answer(&names[0], true, None, Answers::new()).is_err(), "{account}");
    }
}

/// The same chat comes to a page as an answer to its request and through the stream, and the older one may come last.
#[test(flavor = "multi_thread")]
async fn of_two_states_of_a_chat_the_newer_one_is_known() {
    let mut desk = Desk::new().await;
    let answer = desk.chat(&["codex/own"]);
    desk.say(&answer, "медленно 5");
    let mut seen = answer.rev;
    for wanted in [MemberState::Working, MemberState::Idle] {
        let rev = desk
            .until("a state of the member", |push| match push {
                Push::Chat { chat } if chat.rev > seen && chat.members[0].state == wanted => Some(chat.rev),
                _ => None,
            })
            .await;
        assert!(rev > seen);
        seen = rev;
    }
    desk.restart();
    assert!(desk.core.state().unwrap().chats[0].rev > seen, "a core that starts again goes on counting");
}

#[test(flavor = "multi_thread")]
async fn a_mode_counts_in_the_middle_of_an_answer_or_the_page_says_that_it_does_not() {
    let mut desk = Desk::new().await;
    for (account, before, after, at_once, rights) in [
        ("claude/own", Mode::Program, Mode::Auto, true, "default"),
        ("claude/own", Mode::Auto, Mode::Ask, true, "default"),
        ("claude/own", Mode::Auto, Mode::Program, false, "как настроено"),
        ("antigravity/own", Mode::Edits, Mode::Plan, true, "plan"),
        // Codex cannot change it, but it asks: wider rights count at once, narrower ones with the next answer.
        ("codex/own", Mode::Program, Mode::Auto, true, "user workspace-write"),
        ("codex/own", Mode::Ask, Mode::Full, true, "user workspace-write"),
        ("codex/own", Mode::Auto, Mode::Ask, false, "user read-only"),
    ] {
        let what = format!("{account} from {before:?} to {after:?}");
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.core.change_member(&id, None, Some(before)).unwrap();
        desk.say(&chat, "медленно 30");
        desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
        let changed = desk.core.change_member(&id, None, Some(after)).unwrap();
        assert_eq!(changed.later, !at_once, "{what}");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{what}: the answer goes on");
        desk.say(&chat, "права");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), rights, "{what}");
        let now = desk.core.state().unwrap().chats.into_iter().find(|other| other.id == chat.id).unwrap();
        assert!(!now.members[0].later, "{what}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_mode_that_the_program_refuses_is_said_and_does_not_count() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    std::fs::write(desk.data.join("accounts/claude/x/refuse-mode"), "").unwrap();
    let chat = desk.chat(&["claude/x"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 30");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
    let said = desk.until("a word about it", |push| match push {
        Push::Event { event } => match &event.body {
            Body::Note { text } => Some(text.clone()),
            _ => None,
        },
        _ => None,
    });
    assert!(said.await.contains("не принял этот режим"));
    let now = desk.core.state().unwrap().chats.remove(0);
    assert!(now.members[0].later, "the page has to know that it does not count yet");
}

#[test(flavor = "multi_thread")]
async fn after_the_plan_everybody_goes_on_as_before_it() {
    let mut desk = Desk::new().await;
    let mode = |desk: &Desk, chat: &Chat| {
        let chat = desk.core.state().unwrap().chats.into_iter().find(|other| other.id == chat.id).unwrap();
        chat.members[0].mode
    };
    for (before, after, rights) in [
        (Some(Mode::Edits), Mode::Edits, "default"),
        (Some(Mode::Full), Mode::Full, "default"),
        (Some(Mode::Program), Mode::Ask, "default"),
        // The chat has begun with the plan: whoever approves it wants it done.
        (None, Mode::Auto, "default"),
    ] {
        let member = NewMember { mode: before.unwrap_or(Mode::Plan), ..common::member("claude/own") };
        let chat = desk.core.create_chat(&desk.project, &[member], None).unwrap();
        let id = chat.members[0].id.clone();
        desk.core.change_member(&id, None, Some(Mode::Plan)).unwrap();
        // It is not forgotten with a restart.
        desk.restart();
        desk.say(&chat, "план");
        let (ask, _) = desk.ask().await;
        desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
        desk.turns(&[&id]).await;
        assert_eq!(mode(&desk, &chat), after, "{before:?}");
        desk.say(&chat, "права");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), rights, "{before:?}");
    }
}

#[test(flavor = "multi_thread")]
async fn an_approved_plan_ends_the_mode_of_planning() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.change_member(&id, None, Some(Mode::Plan)).unwrap();
    desk.say(&chat, "план");
    let (ask, body) = desk.ask().await;
    assert!(matches!(body, Body::Ask { detail, .. } if detail.contains("Сначала тест")));
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    desk.turns(&[&id]).await;
    let mode = |desk: &Desk| desk.core.state().unwrap().chats[0].members[0].mode;
    assert_eq!(mode(&desk), Mode::Ask, "the page must not say \"only a plan\" of an agent that works");
    desk.say(&chat, "права");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "default");
}

fn put_away(deleted: bool) -> ChatChange {
    ChatChange { deleted: Some(deleted), ..ChatChange::default() }
}

#[test(flavor = "multi_thread")]
async fn a_chat_in_the_trash_stops_and_comes_back_as_it_was() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 400");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.say(&chat, "этого уже не надо");
    let away = desk.core.change_chat(&chat.id, &put_away(true)).unwrap();
    assert!(away.deleted_at.is_some());
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    let everyone = [id.clone()];
    assert!(desk.core.say(&chat.id, "привет", &everyone).unwrap_err().to_string().contains("в корзине"));
    let back = desk.core.change_chat(&chat.id, &put_away(false)).unwrap();
    assert!(back.deleted_at.is_none() && back.members[0].queued == 0);
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2", "the same conversation, without what had waited");
}

#[test(flavor = "multi_thread")]
async fn after_the_trash_everybody_still_hears_what_the_others_have_said() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|n| chat.members[n].id.clone());
    desk.say(&chat, "привет");
    desk.turns(&[&claude, &codex]).await;
    desk.core.say(&chat.id, "решение: берём синий", std::slice::from_ref(&codex)).unwrap();
    desk.turns(&[&codex]).await;
    desk.core.change_chat(&chat.id, &put_away(true)).unwrap();
    desk.core.change_chat(&chat.id, &put_away(false)).unwrap();
    desk.core.say(&chat.id, "что слышал", std::slice::from_ref(&claude)).unwrap();
    desk.turns(&[&claude]).await;
    let heard = desk.said(&chat, &claude).pop().unwrap();
    assert!(heard.contains("берём синий"), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn a_chat_is_erased_only_out_of_the_trash_and_then_for_good() {
    let mut desk = Desk::new().await;
    let [keep, throw] = [desk.chat(&["claude/own"]), desk.chat(&["codex/own"])];
    desk.say(&throw, "тайное слово арбуз");
    desk.turns(&[&throw.members[0].id]).await;
    assert!(desk.core.erase_chat(&throw.id).is_err(), "not from the list itself");
    desk.core.change_chat(&throw.id, &put_away(true)).unwrap();
    desk.core.erase_chat(&throw.id).unwrap();
    let gone = desk.until("the news", |push| match push {
        Push::ChatGone { id } => Some(id.clone()),
        _ => None,
    });
    assert_eq!(gone.await, throw.id);
    let chats = desk.core.state().unwrap().chats;
    assert_eq!(chats.iter().map(|chat| chat.id.as_str()).collect::<Vec<_>>(), [keep.id.as_str()]);
    desk.core.close().await;
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    for table in ["event", "member", "words", "chat"] {
        let sql = format!("SELECT count(*) FROM {table} WHERE {} = ?", if table == "chat" { "id" } else { "chat" });
        let left: i64 = db.query_row(&sql, [&throw.id], |row| row.get(0)).unwrap();
        assert_eq!(left, 0, "{table}");
    }
    // Where its conversation lies on the disk is written under the name of its member.
    let about = |id: &str| -> i64 {
        db.query_row("SELECT count(*) FROM own WHERE instr(name, ?) > 0", [id], |row| row.get(0)).unwrap()
    };
    assert_eq!((about(&throw.members[0].id), about(&throw.id)), (0, 0));
}

#[test(flavor = "multi_thread")]
async fn the_trash_empties_itself_after_a_month() {
    let mut desk = Desk::new().await;
    let [old, fresh] = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    for chat in [&old, &fresh] {
        desk.core.change_chat(&chat.id, &put_away(true)).unwrap();
    }
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    db.execute("UPDATE chat SET deleted = '2026-01-01T00:00:00Z' WHERE id = ?", [&old.id]).unwrap();
    desk.core.keep_tidy();
    let gone = desk.until("the news", |push| match push {
        Push::ChatGone { id } => Some(id.clone()),
        _ => None,
    });
    assert_eq!(gone.await, old.id);
    assert_eq!(desk.core.state().unwrap().chats[0].id, fresh.id);
    desk.core.empty_trash().unwrap();
    assert!(desk.core.state().unwrap().chats.is_empty());
}

#[test(flavor = "multi_thread")]
async fn pages_that_come_together_get_one_picture_until_something_is_told() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    // Whoever looks at a chat anew gives it another number.
    let page = || desk.core.state().unwrap().chats.remove(0);
    let first = page();
    assert_eq!((page().rev, page().rev), (first.rev, first.rev), "it was made anew for each of them");
    let title = ChatChange { title: Some("Другое имя".into()), ..ChatChange::default() };
    desk.core.change_chat(&chat.id, &title).unwrap();
    let after = page();
    assert_eq!(after.title, "Другое имя");
    assert!(after.rev > first.rev && page().rev == after.rev);
}

#[test(flavor = "multi_thread")]
async fn a_project_that_stands_in_the_list_is_not_told_again_with_all_of_its_chats() {
    let desk = Desk::new().await;
    let _chats = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    let folder = desk.folder.to_str().unwrap();
    let (_, mut pushes) = desk.core.subscribe(None).unwrap();
    let mut told = || {
        let mut chats = 0;
        while let Ok(push) = pushes.try_recv() {
            chats += usize::from(matches!(*push, Push::Chat { .. }));
        }
        chats
    };
    // As with every conversation out of a terminal.
    assert_eq!(desk.core.add_project(folder).unwrap().id, desk.project);
    assert_eq!(told(), 0, "nothing has changed for anybody");
    desk.core.remove_project(&desk.project).unwrap();
    assert_eq!(told(), 2, "they say where they live now");
    assert_eq!(desk.core.add_project(folder).unwrap().id, desk.project);
    assert_eq!(told(), 2, "and that they need not say it any more");
}

#[test(flavor = "multi_thread")]
async fn nobody_waits_until_the_whole_trash_is_empty() {
    let desk = Desk::new().await;
    let keep = desk.chat(&["claude/own"]);
    let project = desk.core.state().unwrap().projects[0].id.clone();
    {
        // Three hundred answers in each of sixty chats that were thrown away.
        let mut db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
        db.busy_timeout(Duration::from_secs(5)).unwrap();
        let all = db.transaction().unwrap();
        for chat in 0..60 {
            let row = "INSERT INTO chat(id, project, title, created, updated, deleted) VALUES('c' || ?1, ?2, '', '', '', '2026-12-01')";
            all.execute(row, rusqlite::params![chat, project]).unwrap();
            for n in 0..300 {
                let body = format!("{{\"kind\":\"answer\",\"text\":\"слово {n} и ещё {chat}\"}}");
                let row = "INSERT INTO event(chat, at, kind, body) VALUES('c' || ?, '', 'answer', ?)";
                all.execute(row, rusqlite::params![chat, body]).unwrap();
                let row = "INSERT INTO words(rowid, text, chat) VALUES(last_insert_rowid(), ?, 'c' || ?)";
                all.execute(row, rusqlite::params![body, chat]).unwrap();
            }
        }
        all.commit().unwrap();
    }
    let large = desk.data.join("gorynych.db").metadata().unwrap().len();
    let (began, core) = (std::time::Instant::now(), desk.core.clone());
    let empties = std::thread::spawn(move || core.empty_trash().unwrap());
    let mut longest = Duration::ZERO;
    while !empties.is_finished() {
        let asked = std::time::Instant::now();
        desk.core.chat(&keep.id).unwrap();
        longest = longest.max(asked.elapsed());
    }
    let whole = began.elapsed();
    assert_eq!(desk.core.state().unwrap().chats.len(), 1);
    // Whoever does it because the disk is full gains something by it. Two megabytes are left for what comes next.
    let after = desk.data.join("gorynych.db").metadata().unwrap().len();
    assert!(after + 1_000_000 < large, "{large} bytes before, {after} after");
    assert!(longest * 4 < whole, "somebody has waited for {longest:?} of {whole:?}");
}

#[test(flavor = "multi_thread")]
async fn what_was_said_is_found_by_its_words() {
    let mut desk = Desk::new().await;
    let [tree, other] = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    for (chat, text) in [(&tree, "Поставь ёлку в углу"), (&other, "Почини \"вход\" 100%")] {
        desk.say(chat, text);
        desk.turns(&[&chat.members[0].id]).await;
    }
    let places = |desk: &Desk, asked: &str| -> Vec<(String, bool, bool)> {
        let found = desk.core.find(asked).unwrap();
        found.hits.into_iter().map(|hit| (hit.chat_id, hit.seq.is_some(), hit.member_id.is_some())).collect()
    };
    let of = |chat: &Chat| (chat.id.clone(), false, false);
    // The title, the answer and the message, the newest first.
    let everywhere = [of(&tree), (tree.id.clone(), true, true), (tree.id.clone(), true, false)];
    for asked in ["елку", "ЁЛКУ", "поставь угл", "в елку", "сказал ёлк"] {
        let expected = if asked.starts_with("сказал") { &everywhere[1..2] } else { &everywhere[..] };
        assert_eq!(places(&desk, asked), expected, "{asked}");
    }
    for asked in ["\"вход\"", "100%", "вх"] {
        assert_eq!(places(&desk, asked).len(), 3, "{asked}");
    }
    for asked in ["", "  ", "нет такого", "* OR", "елку вход"] {
        assert!(places(&desk, asked).is_empty(), "{asked}");
    }
    // Whoever has deleted a chat by mistake looks for its words as well. It comes after everything that was not deleted.
    desk.say(&other, "И ёлку");
    desk.turns(&[&other.members[0].id]).await;
    desk.core.change_chat(&tree.id, &put_away(true)).unwrap();
    let found: Vec<String> =
        places(&desk, "елку").into_iter().filter(|(_, is_said, _)| *is_said).map(|(chat, ..)| chat).collect();
    assert_eq!(found, [&other.id, &other.id, &tree.id, &tree.id].map(Clone::clone));
}

#[test(flavor = "multi_thread")]
async fn in_one_chat_every_message_with_the_words_is_found() {
    let mut desk = Desk::new().await;
    let [chat, other] = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    for text in ["Поставь ёлку", "Ёлку в угол", "Убери", "Ёлку на балкон"] {
        desk.say(&chat, text);
        desk.turns(&[&chat.members[0].id]).await;
    }
    desk.say(&other, "Поставь ёлку");
    desk.turns(&[&other.members[0].id]).await;
    let seqs = |desk: &Desk, asked: &str| -> Vec<i64> {
        let found = desk.core.find_in_chat(&chat.id, asked).unwrap();
        assert!(!found.more && found.hits.iter().all(|hit| hit.chat_id == chat.id));
        // Without a title, which is no place in the chat.
        found.hits.iter().map(|hit| hit.seq.unwrap()).collect()
    };
    // Three questions, and what the stand-in has answered to them: more than the three that the search in all chats gives.
    let found = seqs(&desk, "елку");
    assert_eq!(found.len(), 6);
    assert!(found.windows(2).all(|pair| pair[0] > pair[1]), "the newest first: {found:?}");
    assert_eq!(seqs(&desk, "уг").len(), 2, "two letters are enough");
    assert!(seqs(&desk, "крыша").is_empty() && seqs(&desk, " ").is_empty());
    desk.core.change_chat(&chat.id, &put_away(true)).unwrap();
    assert_eq!(seqs(&desk, "елку").len(), 6, "whoever has opened it in the trash finds it there");
}

#[test(flavor = "multi_thread")]
async fn somebody_who_has_left_keeps_the_name() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    desk.say(&chat, "привет");
    desk.turns(&[&chat.members[0].id, &chat.members[1].id]).await;
    desk.core.remove_member(&chat.members[1].id).unwrap();
    desk.restart();
    let now = desk.core.state().unwrap().chats.remove(0);
    assert_eq!(
        (now.members.len(), now.former[0].id.as_str(), now.former[0].provider),
        (1, chat.members[1].id.as_str(), Provider::Codex)
    );
}

#[test(flavor = "multi_thread")]
async fn a_tool_of_a_server_is_allowed_for_good_with_one_press_for_everybody_who_waits() {
    let mut desk = Desk::new().await;
    let [first, second] = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    let ids = [&first, &second].map(|chat| chat.members[0].id.clone());
    // Deciding by itself is not enough: nobody knows what a tool of a server does.
    ids.iter().for_each(|id| drop(desk.core.change_member(id, None, Some(Mode::Auto)).unwrap()));
    desk.say(&first, "инструмент");
    let (ask, body) = desk.ask().await;
    let Body::Ask { title, always, .. } = body else { panic!() };
    assert_eq!((title.as_str(), always.as_deref()), ("figma: use_figma", Some("figma/use_figma")));
    desk.say(&second, "инструмент");
    desk.ask().await;
    desk.core.allow_for_good(&ask).unwrap();
    assert_eq!(desk.turns(&[&ids[0], &ids[1]]).await, vec![(TurnStatus::Done, None); 2]);
    assert_eq!(desk.core.setting("allowed"), Some(serde_json::json!(["figma/use_figma"])));
    // Also one who asks about everything else is not asked about this any more. Only a plan stays a plan.
    desk.core.change_member(&ids[0], None, Some(Mode::Ask)).unwrap();
    desk.say(&first, "инструмент");
    desk.turns(&[&ids[0]]).await;
    assert_eq!(desk.said(&first, &ids[0]).pop().unwrap(), "Ответ был: да");
    desk.core.change_member(&ids[0], None, Some(Mode::Plan)).unwrap();
    desk.say(&first, "инструмент");
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
    desk.turns(&[&ids[0]]).await;
    // The person takes it back, and a command cannot be had this way at all.
    desk.core.set(&serde_json::from_str(r#"{"allowed":[]}"#).unwrap()).unwrap();
    desk.say(&second, "инструмент");
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
    desk.turns(&[&ids[1]]).await;
    desk.say(&second, "опасная команда");
    let (ask, body) = desk.ask().await;
    assert!(matches!(body, Body::Ask { always: None, .. }), "{body:?}");
    assert!(desk.core.allow_for_good(&ask).is_err());
    desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
    desk.turns(&[&ids[1]]).await;
}

/// The complaint about the first version: the mode was switched, and the agent went on asking.
#[test(flavor = "multi_thread")]
async fn whoever_decides_by_himself_does_not_ask_and_what_was_asked_before_is_answered() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "команда");
        let (ask, _) = desk.ask().await;
        // The question is open, and the person changes the mode instead of answering.
        let member = desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
        assert!(!member.later, "{account}");
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ответ был: да", "{account}");
        assert!(desk.core.answer(&ask, true, None, BTreeMap::new()).is_err(), "{account}: answered already");
        // From now on nothing is asked, and the chat never waits.
        desk.say(&chat, "команда");
        let mut waited = false;
        desk.until("the end", |push| {
            waited |= matches!(push, Push::Chat { chat } if chat.members[0].state == MemberState::Waiting);
            matches!(push, Push::Event { event } if matches!(event.body, Body::Turn { .. })).then_some(())
        })
        .await;
        assert!(!waited, "{account} waited for the person");
        let events = desk.core.events(&chat.id, None, 100).unwrap().0;
        let by_mode = |event: &&ChatEvent| matches!(event.body, Body::AskDone { allowed: true, auto: true, .. });
        assert_eq!(events.iter().filter(by_mode).count(), 1, "{account}: the chat says that nobody was asked");
        let asks = events.iter().filter(|event| matches!(event.body, Body::Ask { .. })).count();
        assert_eq!(asks, 1, "{account}: what the mode allows at once is not even told");
    }
}

#[test(flavor = "multi_thread")]
async fn what_could_do_harm_is_asked_about_even_then() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
        desk.say(&chat, "опасная команда");
        let (ask, body) = desk.ask().await;
        assert!(matches!(body, Body::Ask { detail, .. } if detail.contains("git push")), "{account}");
        assert_eq!(desk.state_of(&chat, &id), MemberState::Waiting, "{account}");
        desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
        desk.turns(&[&id]).await;
        // With all rights nobody is asked about anything.
        desk.core.change_member(&id, None, Some(Mode::Full)).unwrap();
        desk.say(&chat, "опасная команда");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ответ был: да", "{account}");
        // And the rights can be taken back.
        desk.core.change_member(&id, None, Some(Mode::Ask)).unwrap();
        desk.say(&chat, "команда");
        let (ask, _) = desk.ask().await;
        desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
        desk.turns(&[&id]).await;
    }
}

#[test(flavor = "multi_thread")]
async fn a_question_can_be_answered_however_much_the_mode_has_answered_meanwhile() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.change_member(&id, None, Some(Mode::Ask)).unwrap();
    desk.say(&chat, "помощники 120");
    let (ask, body) = desk.ask().await;
    assert!(matches!(body, Body::Ask { questions: Some(_), .. }));
    for _ in 0..120 {
        desk.ask().await;
    }
    desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
    let mut done = 0;
    desk.until("all the commands", |push| {
        let is_done = matches!(push, Push::Event { event } if matches!(event.body, Body::AskDone { auto: true, .. }));
        done += usize::from(is_done);
        (done == 120).then_some(())
    })
    .await;
    desk.core.answer(&ask, true, None, [("0".to_owned(), vec!["Синий".to_owned()])].into()).unwrap();
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Выбрано: Синий");
}

/// The first choice has not been heard yet when the second one is made: the program starts, or is busy.
#[test(flavor = "multi_thread")]
async fn of_two_modes_chosen_one_after_another_the_last_one_counts() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.change_member(&id, None, Some(Mode::Ask)).unwrap();
    // It is busy with its end for two seconds, and then goes on by itself.
    desk.say(&chat, "фон 20");
    desk.turns(&[&id]).await;
    desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    desk.core.change_member(&id, None, Some(Mode::Plan)).unwrap();
    desk.turns(&[&id]).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(desk.core.state().unwrap().chats[0].members[0].mode, Mode::Plan);
}

#[test(flavor = "multi_thread")]
async fn no_mode_answers_a_question_for_the_person() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own"] {
        let chat = desk.chat(&[account]);
        desk.core.change_member(&chat.members[0].id, None, Some(Mode::Full)).unwrap();
        desk.say(&chat, "вопрос");
        let (ask, _) = desk.ask().await;
        assert_eq!(desk.state_of(&chat, &chat.members[0].id), MemberState::Waiting, "{account}");
        desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
        desk.turns(&[&chat.members[0].id]).await;
    }
}

#[test(flavor = "multi_thread")]
async fn what_has_ended_or_was_asked_is_marked_until_somebody_looks() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let now = |desk: &Desk| {
        let chat = desk.core.state().unwrap().chats.into_iter().find(|other| other.id == chat.id).unwrap();
        (chat.unread, chat.outcome)
    };
    let last = |desk: &Desk| desk.core.events(&chat.id, None, 1).unwrap().0[0].seq;
    assert_eq!(now(&desk), (false, None));
    desk.say(&chat, "команда");
    let (ask, _) = desk.ask().await;
    assert_eq!(now(&desk), (true, None), "it asks");
    let told = desk.until("the chat with the question", |push| match push {
        Push::Chat { chat } if chat.unread => Some(chat.members[0].state),
        _ => None,
    });
    assert_eq!(told.await, MemberState::Waiting, "every open page hears that there is something new");
    desk.core.saw(&chat.id, last(&desk)).unwrap();
    assert_eq!(now(&desk), (false, None));
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    desk.turns(&[&id]).await;
    assert_eq!(now(&desk), (true, Some(TurnStatus::Done)));
    // A late word about an older event changes nothing, and neither does a restart.
    desk.core.saw(&chat.id, 1).unwrap();
    assert!(now(&desk).0);
    let seq = last(&desk);
    desk.core.saw(&chat.id, seq).unwrap();
    let heard = desk.until("the news", |push| match push {
        Push::Chat { chat } if !chat.unread => Some(chat.outcome),
        _ => None,
    });
    assert_eq!(heard.await, Some(TurnStatus::Done), "every open page hears that it was read");
    // Slowly, or the answer may be there before anybody has looked.
    desk.say(&chat, "медленно 20");
    assert!(!now(&desk).0, "whoever writes has read");
    desk.turns(&[&id]).await;
    desk.say(&chat, "ошибка");
    desk.turns(&[&id]).await;
    desk.restart();
    assert_eq!(now(&desk), (true, Some(TurnStatus::Failed)));
}

#[test(flavor = "multi_thread")]
async fn settings_are_the_same_on_every_device_and_after_a_restart() {
    let mut desk = Desk::new().await;
    let set = |desk: &Desk, changes: serde_json::Value| desk.core.set(changes.as_object().unwrap());
    set(&desk, serde_json::json!({ "palette": "plum", "groups": ["a", "b"] })).unwrap();
    let heard = desk.until("the settings", |push| match push {
        Push::Settings { settings, .. } => Some(settings.len()),
        _ => None,
    });
    assert_eq!(heard.await, 3, "the language is one from the beginning");
    set(&desk, serde_json::json!({ "palette": null, "voice": { "language": "ru" } })).unwrap();
    assert!(set(&desk, serde_json::json!({ "long": "x".repeat(30_000) })).is_err());
    assert!(set(&desk, serde_json::json!({ "": 1 })).is_err());
    desk.restart();
    let settings = serde_json::Value::Object(desk.core.state().unwrap().settings);
    assert_eq!(
        settings,
        serde_json::json!({ "groups": ["a", "b"], "language": "system", "voice": { "language": "ru" } })
    );
}

#[test(flavor = "multi_thread")]
async fn a_word_without_a_name_goes_to_those_who_were_spoken_to_last() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    let heard = |desk: &Desk| {
        let last = desk.core.events(&chat.id, None, 500).unwrap().0.into_iter().rev();
        last.filter_map(|event| if let Body::User { to, .. } = event.body { Some(to) } else { None }).next().unwrap()
    };
    desk.core.say_again(&chat.id, "привет").unwrap();
    desk.turns(&[&ids[0], &ids[1]]).await;
    assert_eq!(heard(&desk), ids, "nobody was spoken to yet, so it is for everybody");
    desk.core.say(&chat.id, "привет", &ids[1..]).unwrap();
    desk.turns(&[&ids[1]]).await;
    desk.core.say_again(&chat.id, "дальше").unwrap();
    desk.turns(&[&ids[1]]).await;
    assert_eq!(heard(&desk), ids[1..]);
}

#[test(flavor = "multi_thread")]
async fn what_the_mode_has_answered_is_no_news() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
    desk.say(&chat, "команда");
    let mut unread = false;
    desk.until("the end", |push| {
        if let Push::Chat { chat } = push {
            unread |= chat.unread && chat.members[0].state != MemberState::Idle;
        }
        matches!(push, Push::Event { event } if matches!(event.body, Body::Turn { .. })).then_some(())
    })
    .await;
    assert!(!unread, "nobody has to look before it is done");
}

/// The answer has come to its end, and the press was on its way already.
#[test(flavor = "multi_thread")]
async fn a_stop_that_comes_a_moment_too_late_stops_nothing_that_comes_after_it() {
    use gorynych_core::agent::{self, In, Launch, Out};
    let programs = gorynych_stand_in::install();
    for provider in Provider::ALL {
        let dir = tempfile::tempdir().unwrap();
        let mut run = tokio::process::Command::new(programs.join(provider.program()));
        for home in ["CLAUDE_CONFIG_DIR", "CODEX_HOME"] {
            run.env(home, dir.path());
        }
        let mut agent = agent::start(Launch {
            provider,
            run,
            folder: dir.path().into(),
            more: Vec::new(),
            mind: Default::default(),
            mode: Mode::Auto,
            fence: Default::default(),
            gate: None,
            session: None,
            copies: false,
            place: None,
            suggests: false,
            is_bare: false,
            running: Default::default(),
            agents: Default::default(),
            trust: Default::default(),
        });
        for stops in [true, false] {
            agent.input.send(In::Say("который раз".to_owned().into())).unwrap();
            let end = tokio::time::timeout(common::PATIENCE, async {
                loop {
                    match agent.output.recv().await {
                        Some(Out::Turn(status, _)) => return status,
                        Some(_) => {}
                        None => panic!("{provider:?} is gone"),
                    }
                }
            });
            assert_eq!(end.await.unwrap(), TurnStatus::Done, "{provider:?}, after a late stop: {}", !stops);
            if stops {
                agent.input.send(In::Stop).unwrap();
            }
        }
    }
}
