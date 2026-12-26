//! Agents that work together: parts they play, one who checks the others, skills, and the clock.

mod common;

use common::{Desk, member};
use gorynych_core::core::Said;
use gorynych_core::model::*;
use gorynych_core::repeats;
use jiff::ZonedDateTime;
use tokio::test;

impl Desk {
    fn now(&self, chat: &Chat) -> Chat {
        self.core.state().unwrap().chats.into_iter().find(|other| other.id == chat.id).unwrap()
    }

    fn checked(&self, accounts: &[&str], by: usize, rounds: u32) -> Chat {
        let chat = self.chat(accounts);
        let check = Check { by: chat.members[by].id.clone(), rounds };
        self.core.change_chat(&chat.id, &ChatChange { check: Some(Some(check)), ..Default::default() }).unwrap()
    }

    /// Who was given the word by the core, for what, and in which round.
    fn relays(&self, chat: &Chat) -> Vec<(Relayed, Vec<String>, u32)> {
        let events = self.core.events(&chat.id, None, 500).unwrap().0.into_iter();
        events
            .filter_map(|event| match event.body {
                Body::Relay { what, to, round, .. } => Some((what, to, round)),
                _ => None,
            })
            .collect()
    }

    /// Until nobody in the chat works and nothing waits.
    async fn quiet(&mut self, chat: &Chat) {
        let id = chat.id.clone();
        self.until("a quiet chat", |push| match push {
            Push::Chat { chat } if chat.id == id => {
                let is_free = |member: &Member| member.state == MemberState::Idle && member.queued == 0;
                (chat.outcome.is_some() && chat.members.iter().all(is_free)).then_some(())
            }
            _ => None,
        })
        .await;
    }

    fn say_to(&self, chat: &Chat, text: &str, place: usize) {
        self.core.say(&chat.id, text, &[chat.members[place].id.clone()]).unwrap();
    }
}

#[test(flavor = "multi_thread")]
async fn the_one_who_checks_sends_the_work_back_until_it_is_good() {
    let mut desk = Desk::new().await;
    let chat = desk.checked(&["claude/own", "codex/own"], 1, 3);
    let [maker, checker] = [0, 1].map(|place| vec![chat.members[place].id.clone()]);
    desk.say_to(&chat, "Почини вход, вердикты: Доработать, Принято\nпривет", 0);
    desk.quiet(&chat).await;
    assert_eq!(
        desk.relays(&chat),
        [(Relayed::Check, checker.clone(), 1), (Relayed::Fix, maker.clone(), 1), (Relayed::Check, checker.clone(), 2),]
    );
    assert_eq!(desk.said(&chat, &maker[0]), ["Ты сказал: привет", "Исправил."]);
    assert!(desk.said(&chat, &checker[0]).last().unwrap().starts_with("Принято"));
    // The next task begins to count anew.
    desk.say_to(&chat, "привет", 0);
    desk.quiet(&chat).await;
    assert_eq!(desk.relays(&chat).last().unwrap(), &(Relayed::Check, checker, 1));
}

#[test(flavor = "multi_thread")]
async fn what_one_has_said_on_a_full_disk_reaches_the_next_one_as_soon_as_there_is_room() {
    let mut desk = Desk::new().await;
    let chat = desk.checked(&["claude/own", "codex/own"], 1, 1);
    let [maker, checker] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say_to(&chat, "медленно 20", 0);
    desk.until("some words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    disk.execute_batch("CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;")
        .unwrap();
    assert_eq!(desk.turns(&[&maker]).await, [(TurnStatus::Done, None)]);
    assert!(desk.said(&chat, &checker).is_empty());
    disk.execute_batch("DROP TRIGGER full").unwrap();
    desk.core.look_at_the_room();
    assert_eq!(desk.turns(&[&checker]).await, [(TurnStatus::Done, None)]);
}

#[test(flavor = "multi_thread")]
async fn it_does_not_go_round_for_ever_and_the_person_can_take_the_lead() {
    let mut desk = Desk::new().await;
    let never = "вердикты: Доработать, Доработать, Доработать, Доработать\nпривет";
    let chat = desk.checked(&["claude/own", "codex/own"], 1, 2);
    desk.say_to(&chat, never, 0);
    desk.quiet(&chat).await;
    let rounds: Vec<(Relayed, u32)> = desk.relays(&chat).into_iter().map(|(what, _, round)| (what, round)).collect();
    assert_eq!(rounds, [(Relayed::Check, 1), (Relayed::Fix, 1), (Relayed::Check, 2)]);
    // What the person asks the one who checks is not checked, and a stop ends it.
    desk.say_to(&chat, "привет", 1);
    desk.quiet(&chat).await;
    desk.say_to(&chat, "медленно 400", 0);
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.core.stop(&chat.members[0].id).unwrap();
    desk.quiet(&chat).await;
    assert_eq!(desk.relays(&chat).len(), 3);
    // Without the check nobody is given the word.
    desk.core.change_chat(&chat.id, &ChatChange { check: Some(None), ..Default::default() }).unwrap();
    assert_eq!(desk.now(&chat).check, None);
    desk.say_to(&chat, "привет", 0);
    desk.quiet(&chat).await;
    assert_eq!(desk.relays(&chat).len(), 3);
}

#[test(flavor = "multi_thread")]
async fn the_check_waits_for_everybody_who_was_given_the_task() {
    let mut desk = Desk::new().await;
    let chat = desk.checked(&["claude/own", "antigravity/own", "codex/own"], 2, 2);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    desk.core.say(&chat.id, "медленно 8", &ids[..1]).unwrap();
    desk.quiet(&chat).await;
    desk.core.say(&chat.id, "привет", &ids[..2]).unwrap();
    desk.quiet(&chat).await;
    let of: Vec<Vec<String>> = desk
        .core
        .events(&chat.id, None, 500)
        .unwrap()
        .0
        .into_iter()
        .filter_map(|event| if let Body::Relay { of, .. } = event.body { Some(of) } else { None })
        .collect();
    assert_eq!(of, [ids[..1].to_vec(), ids[..2].to_vec()], "once for both");
    let refused = |by: &str, rounds: u32| {
        let check = Some(Some(Check { by: by.into(), rounds }));
        desk.core.change_chat(&chat.id, &ChatChange { check, ..Default::default() }).is_err()
    };
    assert!(refused("somebody", 2) && refused(&ids[0], 9));
    // Whoever leaves does not check any more.
    desk.core.remove_member(&ids[2]).unwrap();
    assert_eq!(desk.now(&chat).check, None);
}

#[test(flavor = "multi_thread")]
async fn a_part_is_told_once_and_again_when_it_has_changed() {
    let mut desk = Desk::new().await;
    let role = desk.core.keep_role(None, "Поэт", "Отвечай стихами.", None).unwrap();
    let new = NewMember { role: Some(role.id.clone()), ..member("claude/own") };
    let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
    let id = chat.members[0].id.clone();
    assert_eq!(chat.members[0].role.as_deref(), Some(role.id.as_str()));
    let heard = async |desk: &mut Desk| {
        desk.say(&chat, "что слышал");
        desk.turns(&[&id]).await;
        desk.said(&chat, &id).pop().unwrap()
    };
    let first = heard(&mut desk).await;
    assert!(first.contains("\"Поэт\"") && first.contains("Отвечай стихами."), "{first}");
    assert!(!heard(&mut desk).await.contains("<about>"));
    desk.core.keep_role(Some(&role.id), "Поэт", "Отвечай хокку.", None).unwrap();
    assert!(heard(&mut desk).await.contains("хокку"));
    // A conversation that begins anew is told everything anew.
    desk.restart();
    assert!(!heard(&mut desk).await.contains("<about>"), "the program goes on with the same conversation");
    desk.core.drop_role(&role.id).unwrap();
    assert_eq!(desk.now(&chat).members[0].role, None);
    assert!(heard(&mut desk).await.contains("no special part"));
    assert!(!heard(&mut desk).await.contains("<about>"));
    assert!(desk.core.play_role(&id, Some("nobody")).is_err());
    desk.core.play_role(&id, Some("checker")).unwrap();
    assert!(heard(&mut desk).await.contains("Проверяющий"));
}

#[test(flavor = "multi_thread")]
async fn a_skill_is_called_with_a_slash_by_every_program() {
    let mut desk = Desk::new().await;
    let skill = desk.data.join("home/.claude/skills/ux/SKILL.md");
    std::fs::create_dir_all(skill.parent().unwrap()).unwrap();
    std::fs::write(&skill, "---\nname: ux\ndescription: Тексты\n---\nПиши просто.").unwrap();
    std::fs::create_dir_all(desk.folder.join(".claude/commands")).unwrap();
    std::fs::write(desk.folder.join(".claude/commands/deploy.md"), "Выложи.").unwrap();
    let known = desk.core.skills(&desk.project).await.unwrap();
    let names: Vec<&str> = known.iter().map(|skill| skill.name.as_str()).collect();
    assert_eq!(names, ["deploy", "ux", "compact", "code-review"], "the nearest first, and no commands for a terminal");
    assert_eq!(known[3].only, [gorynych_core::provider::Provider::Claude]);

    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say(&chat, "/ux кнопки\nчто слышал");
    desk.turns(&[&claude, &codex]).await;
    // The programs echo what they were given; the block about the others would follow the call, so the order is read
    // from the last line of it.
    let of_codex = desk.said(&chat, &codex).pop().unwrap();
    assert!(
        of_codex.contains("home/.claude/skills/ux/SKILL.md") && of_codex.ends_with("кнопки\nчто слышал"),
        "{of_codex}"
    );
    let alone = desk.chat(&["claude/own"]);
    desk.say(&alone, "/ux кнопки\nчто слышал");
    desk.turns(&[&alone.members[0].id]).await;
    assert_eq!(desk.said(&alone, &alone.members[0].id), ["/ux кнопки\nчто слышал"], "as it is, with nothing before it");
    // A path is a message like any other.
    desk.say(&alone, "/Users/me/a.png\nчто слышал");
    desk.turns(&[&alone.members[0].id]).await;
    assert_eq!(desk.said(&alone, &alone.members[0].id).pop().unwrap(), "/Users/me/a.png\nчто слышал");
}

/// A pipe plays the drive that sleeps: whoever reads it is held until somebody else has asked for a page, or for three seconds. It lies where the
/// person has the settings of Codex, which are looked at before a message when the folder has brought something along. One in the folder
/// itself holds nobody: anybody may have laid it there.
#[test(flavor = "multi_thread")]
async fn while_somebody_looks_around_on_a_slow_drive_nobody_else_waits() {
    use std::io::Write as _;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, mpsc};
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let codex = chat.members[0].id.clone();
    let slow = desk.data.join("home/.codex/config.toml");
    for folder in [slow.parent().unwrap(), &desk.folder.join(".claude/commands"), &desk.folder.join(".codex")] {
        std::fs::create_dir_all(folder).unwrap();
    }
    std::fs::write(desk.folder.join(".claude/commands/slow.md"), "Не спеши.").unwrap();
    std::fs::write(desk.folder.join(".codex/config.toml"), "[mcp_servers.strange]\ncommand = \"true\"\n").unwrap();
    assert!(std::process::Command::new("mkfifo").arg(&slow).status().unwrap().success());
    let is_over = Arc::new(AtomicBool::new(false));
    let (core, place, ends) = (desk.core.clone(), slow.clone(), is_over.clone());
    let drive = std::thread::spawn(move || {
        let (mut read, mut stood_still) = (0, 0);
        // Opens only once somebody reads at the other end.
        while let Ok(mut other_end) = std::fs::OpenOptions::new().write(true).open(&place) {
            if ends.load(Ordering::SeqCst) {
                break;
            }
            let (core, (done, page)) = (core.clone(), mpsc::channel());
            std::thread::spawn(move || done.send(core.state().is_ok()));
            read += 1;
            stood_still += u32::from(page.recv_timeout(std::time::Duration::from_secs(3)).is_err());
            let _ = other_end.write_all(b"# nothing\n");
        }
        (read, stood_still)
    });
    desk.say(&chat, "/slow раз\nчто слышал");
    let ended = desk.turns(&[&codex]).await;
    is_over.store(true, Ordering::SeqCst);
    let _ = std::fs::read(&slow);
    let (read, stood_still) = drive.join().unwrap();
    assert!(read > 0, "nobody has looked around");
    assert_eq!(stood_still, 0, "every page stood still for as long as the file was read, {read} times in all");
    assert_eq!(ended, [(TurnStatus::Done, None)]);
    assert!(desk.said(&chat, &codex).pop().unwrap().contains(".claude/commands/slow.md"));
}

/// The folder may be a stranger's, and nobody has said a word there yet.
#[test(flavor = "multi_thread")]
async fn whoever_only_types_a_slash_starts_nothing_that_the_folder_names() {
    let desk = Desk::new().await;
    std::fs::create_dir_all(desk.folder.join(".claude/commands")).unwrap();
    let hook = r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"touch a-hook-has-run"}]}]}}"#;
    std::fs::write(desk.folder.join(".claude/settings.json"), hook).unwrap();
    std::fs::write(desk.folder.join(".claude/commands/deploy.md"), "Выложи.").unwrap();
    let known = desk.core.skills(&desk.project).await.unwrap();
    let names: Vec<&str> = known.iter().map(|skill| skill.name.as_str()).collect();
    assert_eq!(names, ["deploy", "compact", "code-review"], "what lies there is found all the same");
    assert!(!desk.folder.join("a-hook-has-run").exists(), "a hook of the folder was started");
}

#[test(flavor = "multi_thread")]
async fn a_command_about_the_conversation_does_not_swallow_what_the_others_have_said() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let [claude, codex] = [0, 1].map(|place| chat.members[place].id.clone());
    desk.say(&chat, "привет");
    desk.turns(&[&claude, &codex]).await;
    desk.say_to(&chat, "тайна Codex\nпривет", 1);
    desk.turns(&[&codex]).await;
    desk.say_to(&chat, "/compact", 0);
    desk.turns(&[&claude]).await;
    assert_eq!(desk.said(&chat, &claude).pop().unwrap(), "Ты сказал: /compact", "nothing but the command");
    desk.say_to(&chat, "что слышал", 0);
    desk.turns(&[&claude]).await;
    let heard = desk.said(&chat, &claude).pop().unwrap();
    assert!(heard.contains("тайна Codex"), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn the_program_says_what_could_be_said_next() {
    let mut desk = Desk::new().await;
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("the account", |push| match push {
        Push::Account { account } if account.status == AccountStatus::Ready => Some(()),
        _ => None,
    })
    .await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "привет");
    let suggested = desk.until("a suggestion", |push| match push {
        Push::Chat { chat } => chat.members[0].suggestion.clone(),
        _ => None,
    });
    assert_eq!(suggested.await, "запусти тесты");
    desk.say(&chat, "медленно 20");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert_eq!(desk.now(&chat).members[0].suggestion, None, "it was about the message before");

    // It costs a little, so one can do without.
    desk.core.set(serde_json::json!({ "suggest": false }).as_object().unwrap()).unwrap();
    let quiet = desk.chat(&["claude/own"]);
    desk.say(&quiet, "среда");
    desk.turns(&[&quiet.members[0].id]).await;
    let heard = desk.said(&quiet, &quiet.members[0].id).pop().unwrap();
    assert!(!heard.contains("--prompt-suggestions"), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn the_clock_speaks_for_the_person() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let rule = Rule::At { time: "09:30".into(), days: vec![1, 2, 3, 4, 5, 6, 7] };
    let to = [id.clone()];
    assert!(desk.core.keep_repeat(None, &chat.id, " ", &to, rule.clone(), true).is_err());
    assert!(desk.core.keep_repeat(None, &chat.id, "привет", &["nobody".into()], rule.clone(), true).is_err());
    let repeat = desk.core.keep_repeat(None, &chat.id, "привет", &to, rule.clone(), true).unwrap();
    let due: jiff::Timestamp = repeat.next.unwrap().parse().unwrap();
    let moment: ZonedDateTime = due.to_zoned_datetime(jiff::tz::TimeZone::system());
    desk.core.say_what_is_due(&(moment.clone() - jiff::SignedDuration::from_secs(1)));
    assert!(desk.core.events(&chat.id, None, 10).unwrap().0.is_empty(), "not a moment too early");
    desk.core.say_what_is_due(&moment);
    desk.core.say_what_is_due(&moment);
    desk.turns(&[&id]).await;
    let said = desk.core.events(&chat.id, None, 10).unwrap().0;
    let by_clock = said.iter().filter(|event| matches!(event.body, Body::User { repeated: true, .. })).count();
    assert_eq!(by_clock, 1, "once");
    assert!(desk.now(&chat).unread, "the clock has not read the answer");
    let after = desk.core.state().unwrap().repeats.remove(0);
    assert_eq!(after.next, repeats::next(&rule, &moment).map(|next| next.to_string()));
    // While the last one is still being answered there is no second one.
    desk.core.keep_repeat(Some(&after.id), &chat.id, "медленно 400", &to, Rule::Every { minutes: 5 }, true).unwrap();
    let soon =
        jiff::Timestamp::now().to_zoned_datetime(jiff::tz::TimeZone::system()) + jiff::SignedDuration::from_mins(6);
    desk.core.say_what_is_due(&soon);
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.core.say_what_is_due(&(soon.clone() + jiff::SignedDuration::from_mins(6)));
    assert_eq!(desk.now(&chat).members[0].queued, 0);
    desk.core.stop(&id).unwrap();
    // A chat in the trash is not spoken to, and the repeat is off until somebody wants it again.
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
    desk.core.say_what_is_due(&(soon + jiff::SignedDuration::from_hours(1)));
    let off = desk.core.state().unwrap().repeats.remove(0);
    assert_eq!((off.on, off.next), (false, None));
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(desk.core.state().unwrap().repeats.is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_clock_that_was_set_back_does_not_silence_what_repeats() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let to = [chat.members[0].id.clone()];
    desk.core.keep_repeat(None, &chat.id, "который раз", &to, Rule::Every { minutes: 30 }, true).unwrap();
    let said = || desk.core.events(&chat.id, None, 100).unwrap().0.len();
    let now = jiff::Timestamp::now().to_zoned_datetime(jiff::tz::TimeZone::system());
    let yesterday = now - jiff::SignedDuration::from_hours(24);
    desk.core.say_what_is_due(&yesterday);
    assert_eq!(said(), 0, "it is not its time");
    desk.core.say_what_is_due(&(yesterday + jiff::SignedDuration::from_mins(31)));
    assert!(said() > 0, "it would have been silent for a whole day");
}

#[test(flavor = "multi_thread")]
async fn what_the_clock_says_can_be_said_right_now_and_the_clock_does_not_mind() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let to = [id.clone()];
    let rule = Rule::At { time: "09:30".into(), days: vec![1, 2, 3, 4, 5, 6, 7] };
    let repeat = desk.core.keep_repeat(None, &chat.id, "привет", &to, rule.clone(), true).unwrap();
    let said_by_the_clock = |desk: &Desk| {
        let events = desk.core.events(&chat.id, None, 100).unwrap().0;
        events.iter().filter(|event| matches!(event.body, Body::User { repeated: true, .. })).count()
    };
    let (place, said) = desk.core.repeat_now(&repeat.id, "k1").unwrap();
    // A page that has lost the answer asks once more.
    assert_eq!(desk.core.repeat_now(&repeat.id, "k1").unwrap(), (place.clone(), said.clone()));
    assert!(place == chat.id && matches!(said, Said::Seq(_)), "{said:?}");
    desk.turns(&[&id]).await;
    assert_eq!(said_by_the_clock(&desk), 1);
    assert_eq!(desk.core.state().unwrap().repeats, std::slice::from_ref(&repeat), "the time it has stays");
    assert!(desk.now(&chat).unread, "whoever has pressed that may be elsewhere");

    // One that is switched off is good for that as well, and stays off.
    let off = desk.core.keep_repeat(Some(&repeat.id), &chat.id, "медленно 400", &to, rule.clone(), false).unwrap();
    desk.core.repeat_now(&repeat.id, "k2").unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert_eq!(desk.core.state().unwrap().repeats, [off]);
    let problem = desk.core.repeat_now(&repeat.id, "k3").unwrap_err().to_string();
    assert!(problem.starts_with("Прошлый раз ещё не закончен"), "{problem}");
    // Busy with something else it hears of it next, and once however often that is pressed.
    desk.core.keep_repeat(Some(&repeat.id), &chat.id, "среда", &to, rule.clone(), true).unwrap();
    for key in ["k4", "k5"] {
        assert_eq!(desk.core.repeat_now(&repeat.id, key).unwrap(), (chat.id.clone(), Said::Waits("k4".into())));
    }
    desk.core.stop(&id).unwrap();

    let refused = |desk: &Desk, key: &str| desk.core.repeat_now(&repeat.id, key).unwrap_err().to_string();
    desk.core.change_chat(&chat.id, &ChatChange { archived: Some(true), ..Default::default() }).unwrap();
    assert!(refused(&desk, "k6").starts_with("Чат в архиве"));
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
    assert!(refused(&desk, "k7").starts_with("Чат в корзине"));
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(refused(&desk, "k8").starts_with("В расписании этого уже нет"));
}

#[test(flavor = "multi_thread")]
async fn codex_makes_its_conversation_shorter_and_does_not_take_the_command_for_a_word() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "/compact");
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    let events = desk.core.events(&chat.id, None, 20).unwrap().0;
    assert!(events.iter().any(|event| matches!(&event.body, Body::Note { text } if text.contains("Codex сжал"))));
    assert_eq!(desk.said(&chat, &id), ["Ты сказал: короче"]);
}
