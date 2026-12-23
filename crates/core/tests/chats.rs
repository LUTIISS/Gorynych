mod common;

use std::collections::BTreeMap;
use std::time::Duration;

use common::{Desk, member};
use shtab_core::model::*;
use shtab_core::provider::Provider;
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
    let queued = desk.core.state().unwrap().chats[0].members[0].queued;
    assert!((2..=3).contains(&queued), "{queued}");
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
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    desk.core.say(&chat.id, "команда", &ids[..1]).unwrap();
    let (ask, _) = desk.ask().await;
    desk.restart();
    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert!(events.iter().any(|e| matches!(&e.body, Body::AskDone { id, withdrawn: true, .. } if *id == ask)));
    assert!(
        matches!(&events.last().unwrap().body, Body::Turn { status: TurnStatus::Failed, problem: Some(said) } if said.contains("перезапустился"))
    );
    assert!(desk.core.answer(&ask, true, None, BTreeMap::new()).is_err());
    // The other one goes on as if nothing had happened, and the first takes its conversation up again.
    desk.say(&chat, "который раз");
    desk.turns(&[&ids[0], &ids[1]]).await;
    assert_eq!(desk.said(&chat, &ids[0]).pop().unwrap(), "раз 2");
    assert_eq!(desk.said(&chat, &ids[1]), ["раз 1"]);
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
        desk.core.change_member(&id, None, Some(Mode::Ask)).unwrap();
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
async fn agents_are_not_given_the_home_folder_or_the_cores_own() {
    let desk = Desk::new().await;
    let home = std::env::home_dir().unwrap();
    for path in [
        "/",
        home.to_str().unwrap(),
        desk.data.to_str().unwrap(),
        desk.data.parent().unwrap().to_str().unwrap(),
        "/nowhere",
    ] {
        assert!(desk.core.add_project(path).is_err(), "{path}");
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
