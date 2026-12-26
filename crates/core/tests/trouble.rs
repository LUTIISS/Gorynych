//! When things go wrong: programs that refuse, hang and die, a disk that is full, a person who presses a button at the
//! worst moment. Most of these were found by a review of the first version.

mod common;

use std::path::PathBuf;
use std::time::{Duration, Instant};

use common::{Desk, member};
use gorynych_core::core::Said;
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use tokio::sync::Mutex;
use tokio::test;

/// Antigravity has one account, so its folder belongs to one test at a time.
static ANTIGRAVITY: Mutex<()> = Mutex::const_new(());

fn home_of_antigravity() -> PathBuf {
    let home = PathBuf::from(std::env::var_os("STAND_IN_HOME").unwrap()).join("agy");
    std::fs::create_dir_all(&home).unwrap();
    home
}

/// The person signs in, or mends the settings, and tries again.
async fn refused_once(desk: &mut Desk, account: &str, refuse: PathBuf) {
    std::fs::write(&refuse, "").unwrap();
    let chat = desk.chat(&[account]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "запомни арбуз");
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Failed, "{account}");
    std::fs::remove_file(&refuse).unwrap();
    desk.say(&chat, "что слышал");
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}");
    let heard = desk.said(&chat, &id).pop().unwrap();
    assert!(heard.contains("арбуз"), "{account} was not told what it had missed: {heard}");
}

#[test(flavor = "multi_thread")]
async fn after_a_refused_opening_the_next_message_is_answered() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Codex, "x").unwrap();
    let codex = desk.data.join("accounts/codex/x/refuse");
    refused_once(&mut desk, "codex/x", codex).await;
    refused_once(&mut desk, "antigravity/own", home_of_antigravity().join("refuse")).await;
}

#[test(flavor = "multi_thread")]
async fn a_conversation_outlives_a_login_that_has_run_out() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["antigravity/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&id]).await;
    let refuse = home_of_antigravity().join("refuse");
    std::fs::write(&refuse, "").unwrap();
    // Another model is a new start of the program.
    desk.core.change_member(&id, Some(Some("gemini-b".into())), None).unwrap();
    desk.say(&chat, "привет");
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Failed);
    std::fs::remove_file(&refuse).unwrap();
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 2", "it is the same conversation");
}

#[test(flavor = "multi_thread")]
async fn an_agent_that_did_not_take_the_mode_is_not_given_the_task() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["antigravity/own"]);
    let id = chat.members[0].id.clone();
    let refuse = home_of_antigravity().join("refuse-mode");
    std::fs::write(&refuse, "").unwrap();
    desk.core.change_member(&id, None, Some(Mode::Plan)).unwrap();
    desk.say(&chat, "привет");
    let (status, problem) = desk.turns(&[&id]).await.remove(0);
    std::fs::remove_file(&refuse).unwrap();
    assert_eq!(status, TurnStatus::Failed);
    assert!(problem.unwrap().contains("не принял выбранный режим"));
    assert!(desk.said(&chat, &id).is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_stop_at_the_very_start_is_heard() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own", "antigravity/own"] {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "медленно 400");
        desk.core.stop(&id).unwrap();
        let pressed = Instant::now();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped, "{account}");
        assert!(pressed.elapsed() < Duration::from_secs(4), "{account} went on for {:?}", pressed.elapsed());
    }
}

#[test(flavor = "multi_thread")]
async fn a_stop_is_heard_while_a_lost_conversation_is_replaced() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let chat = desk.chat(&["claude/x"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&id]).await;
    desk.core.change_member(&id, Some(Some("haiku".into())), None).unwrap();
    for file in std::fs::read_dir(desk.data.join("accounts/claude/x")).unwrap().flatten() {
        if file.file_name().to_string_lossy().starts_with("talk-") {
            std::fs::remove_file(file.path()).unwrap();
        }
    }
    desk.say(&chat, "медленно 200");
    desk.core.stop(&id).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
}

#[test(flavor = "multi_thread")]
async fn a_forced_stop_ends_the_command_too_and_the_next_message_is_answered() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "долго");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let pid: i32 = std::fs::read_to_string(desk.folder.join("pid")).unwrap().parse().unwrap();
    let Said::Waits(next) = desk.say(&chat, "привет") else { panic!("nobody was at work") };
    desk.core.begin_with(&next).unwrap();
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped);
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ты сказал: привет");
    // It is dead by now. Until macOS has cleared it away it is still there by its number, and on a busy Mac that takes a moment.
    // SAFETY: signal 0 only asks whether the process is there.
    let is_there = || unsafe { libc::kill(pid, 0) } == 0;
    for _ in 0..100 {
        if !is_there() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("the command goes on after the person was told that it is stopped");
}

/// A VPN has its place in the class "utility". Beside builds in the usual one it waits at every packet, and no phone gets through.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn what_an_agent_starts_goes_behind_the_rest_of_the_mac() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "долго");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let pid = std::fs::read_to_string(desk.folder.join("pid")).unwrap();
    let said = std::process::Command::new("/bin/ps").args(["-o", "pri=", "-p", pid.trim()]).output().unwrap();
    // The usual class has 31.
    let priority: i32 = String::from_utf8_lossy(&said.stdout).trim().parse().unwrap();
    assert!(priority <= 20, "{priority}");
}

#[test(flavor = "multi_thread")]
async fn a_command_ends_with_the_app_also_when_its_agent_does_not_let_go_of_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "упрямо");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let pid: i32 = std::fs::read_to_string(desk.folder.join("pid")).unwrap().parse().unwrap();
    desk.core.close().await;
    // SAFETY: signal 0 only asks whether the process is there.
    assert_ne!(unsafe { libc::kill(pid, 0) }, 0, "the command goes on after the app has ended");
}

#[test(flavor = "multi_thread")]
async fn a_message_that_waited_comes_into_the_chat_once_also_when_the_disk_fills_up_at_that_moment() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "медленно 5");
    assert!(matches!(desk.say(&chat, "который раз"), Said::Waits(_)));
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    let stored = || {
        let sql = "SELECT count(*) FROM event WHERE kind = 'user' AND body LIKE '%который раз%'";
        disk.query_row(sql, [], |row| row.get::<_, i64>(0)).unwrap()
    };
    // The last room there was went to the message, and none is left to take it off the line.
    disk.execute_batch("CREATE TRIGGER full BEFORE DELETE ON line BEGIN SELECT RAISE(ABORT, 'no room'); END;").unwrap();
    desk.turns(&[&me]).await;
    for _ in 0..3 {
        let _ = desk.core.go_on_with_line(&chat.id, false);
    }
    assert_eq!(stored(), 0, "it is in the chat and in the line, and nobody was told of it");
    disk.execute_batch("DROP TRIGGER full").unwrap();
    desk.core.go_on_with_line(&chat.id, false).unwrap();
    desk.turns(&[&me]).await;
    assert_eq!((stored(), desk.said(&chat, &me).pop().unwrap()), (1, "раз 2".into()));
}

#[test(flavor = "multi_thread")]
async fn a_message_that_is_written_down_is_answered_whatever_else_there_is_no_room_for() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    disk.execute_batch(
        "CREATE TRIGGER full BEFORE UPDATE OF looked ON chat BEGIN SELECT RAISE(ABORT, 'no room'); END;",
    )
    .unwrap();
    let said = desk.core.say(&chat.id, "который раз", std::slice::from_ref(&me));
    let stored = desk.core.events(&chat.id, None, 100).unwrap().0.len();
    assert!(said.is_ok(), "{stored} is in the chat, nobody was told, and the page sends it again: {said:?}");
    assert_eq!(desk.turns(&[&me]).await, [(TurnStatus::Done, None)]);
}

#[test(flavor = "multi_thread")]
async fn on_a_full_disk_a_message_is_not_given_to_the_agent_again_and_again() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "медленно 10");
    desk.say(&chat, "который раз");
    // The count of what has been heard can be read and not changed.
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    db.execute_batch(
        "CREATE TRIGGER full BEFORE UPDATE OF seen ON member BEGIN SELECT RAISE(ABORT, 'disk is full'); END;",
    )
    .unwrap();
    let mut turns = 0;
    let count = desk.until("nothing", |push| {
        turns += usize::from(matches!(push, Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } }));
        None::<()>
    });
    let _ = tokio::time::timeout(Duration::from_secs(3), count).await;
    assert!(turns <= 2, "2 messages were answered {turns} times");
}

#[test(flavor = "multi_thread")]
async fn several_settings_are_kept_together_or_not_at_all() {
    let desk = Desk::new().await;
    let changes = serde_json::json!({ "text": "large", "theme": "x".repeat(30_000) });
    assert!(desk.core.set(changes.as_object().unwrap()).is_err());
    assert_eq!(desk.core.setting("text"), None, "it was refused, no page was told, and still it is kept");
}

#[test(flavor = "multi_thread")]
async fn folders_with_notes_are_still_there_when_there_is_no_room_for_one_more() {
    let desk = Desk::new().await;
    let [first, second] = ["Созвоны", "Планы"].map(|name| {
        let folder = desk.folder.with_file_name(name);
        std::fs::create_dir(&folder).unwrap();
        folder.to_string_lossy().into_owned()
    });
    desk.core.set_sources(&desk.project, std::slice::from_ref(&first)).unwrap();
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    disk.execute_batch("CREATE TRIGGER full BEFORE INSERT ON source BEGIN SELECT RAISE(ABORT, 'no room'); END;")
        .unwrap();
    assert!(desk.core.set_sources(&desk.project, &[first.clone(), second]).is_err());
    assert_eq!(desk.core.state().unwrap().projects[0].sources, [first], "the ones from before are gone as well");
}

#[test(flavor = "multi_thread")]
async fn what_was_written_before_the_app_was_closed_is_kept() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "медленно 400");
    desk.until("some words", |push| matches!(push, Push::Live { at, .. } if *at > 60).then_some(())).await;
    desk.core.close().await;
    desk.restart();
    assert!(!desk.said(&chat, &chat.members[0].id).is_empty(), "the words that were on the page are gone");
}

#[test(flavor = "multi_thread")]
async fn what_was_on_the_page_is_kept_after_a_sudden_end_as_well() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "команда");
    desk.ask().await;
    tokio::time::sleep(Duration::from_millis(2300)).await;
    let bodies = |core: &gorynych_core::Core| -> Vec<Body> {
        core.events(&chat.id, None, 100).unwrap().0.into_iter().map(|event| event.body).collect()
    };
    let after = bodies(&desk.after_a_sudden_end());
    let words = after.iter().filter(|body| matches!(body, Body::Answer { text } if text == "Сейчас выполню.")).count();
    assert_eq!(words, 1, "what was written down already is not there twice: {after:?}");
    let command = |body: &Body| matches!(body, Body::Tool { title, failed: true, .. } if title.contains("rm -rf dist"));
    assert!(after.iter().any(command), "which command was cut off nobody can tell: {after:?}");

    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "медленно 400");
    desk.until("some words", |push| matches!(push, Push::Live { at, .. } if *at > 20).then_some(())).await;
    tokio::time::sleep(Duration::from_millis(2300)).await;
    let after = desk.after_a_sudden_end().events(&chat.id, None, 100).unwrap().0;
    // It goes on by itself, and on a busy Mac it has done so before anybody could look.
    let [_, words, end, ..] = &after[..] else { panic!("{after:?}") };
    assert!(matches!(&words.body, Body::Answer { text } if text.starts_with("кусок0 кусок1 ")), "{words:?}");
    assert!(matches!(end.body, Body::Turn { status: TurnStatus::Failed, .. }), "{end:?}");
    // And the one whose words these are does not go on for nobody. Elsewhere than on a Mac nobody finds it.
    if cfg!(target_os = "macos") {
        desk.until("its end", |push| {
            matches!(push, Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } }).then_some(())
        })
        .await;
    }
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_comes_to_a_full_disk_waits_and_nothing_overtakes_it() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "медленно 20");
    desk.until("some words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    let stored = || disk.query_row("SELECT count(*) FROM event", [], |row| row.get::<_, i64>(0)).unwrap();
    disk.execute_batch(
        "CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;
        CREATE TRIGGER full_too BEFORE UPDATE OF busy ON member BEGIN SELECT RAISE(ABORT, 'no room'); END;",
    )
    .unwrap();
    assert_eq!(desk.turns(&[&me]).await, [(TurnStatus::Done, None)]);
    // It is on every page, also on one that is opened now, and the person hears that it only waits.
    assert!(desk.said(&chat, &me)[0].ends_with("кусок19 "));
    let (first, _) = desk.core.subscribe(Some(1)).unwrap();
    let missed: Vec<i64> =
        first.iter().filter_map(|push| if let Push::Event { event } = push { Some(event.seq) } else { None }).collect();
    assert_eq!((missed.as_slice(), stored()), (&[2, 3][..], 1));
    assert_eq!(desk.core.state().unwrap().room.map(|room| room.waiting), Some(2));
    // It is refused, and does not lie down in a line behind somebody who has finished long ago.
    let refused = desk.core.say(&chat.id, "который раз", std::slice::from_ref(&me));
    assert!(refused.is_err(), "a message that is not written down is no message: {refused:?}");

    disk.execute_batch("DROP TRIGGER full; DROP TRIGGER full_too").unwrap();
    desk.say(&chat, "который раз");
    desk.turns(&[&me]).await;
    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert_eq!(events.iter().map(|event| event.seq).collect::<Vec<_>>(), [1, 2, 3, 4, 5, 6]);
    assert!(
        matches!(&events[1].body, Body::Answer { .. }) && matches!(&events[3].body, Body::User { .. }),
        "{events:?}"
    );
    assert_eq!((stored(), desk.said(&chat, &me).pop().unwrap()), (6, "раз 2".into()));
    desk.core.look_at_the_room();
    assert_eq!(desk.core.state().unwrap().room.map_or(0, |room| room.waiting), 0);
    // Whoever has finished meanwhile is not taken for somebody who was cut off.
    let ends = |core: &gorynych_core::Core| {
        core.events(&chat.id, None, 100)
            .unwrap()
            .0
            .into_iter()
            .filter(|event| matches!(event.body, Body::Turn { .. }))
            .count()
    };
    assert_eq!(ends(&desk.after_a_sudden_end()), 2);
}

#[test(flavor = "multi_thread")]
async fn a_program_that_dies_with_an_address_right_behind_a_foreign_letter_is_gone_like_any_other() {
    let mut desk = Desk::new().await;
    let logs = tempfile::tempdir().unwrap();
    gorynych_core::log::begin(logs.path());
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "упади: →http://localhost:5173");
    let (status, problem) = desk.turns(&[&me]).await.remove(0);
    assert_eq!(status, TurnStatus::Failed);
    assert!(problem.unwrap().contains("5173"), "the person may read all of it");
    desk.say(&chat, "который раз");
    assert_eq!(desk.turns(&[&me]).await[0].0, TurnStatus::Done);
}

/// Only macOS tells what runs, and for whom.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_server_that_an_agent_has_left_is_known_by_its_chat_and_ends_with_a_press() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "сервер");
    desk.turns(&[&me]).await;
    let port: u16 = std::fs::read_to_string(desk.folder.join("port")).unwrap().parse().unwrap();
    let here = |core: &gorynych_core::Core| -> Vec<Left> {
        core.look_for_left().into_iter().filter(|one| one.chat_id == chat.id).collect()
    };
    let [server] = &here(&desk.core)[..] else { panic!("nobody has seen it") };
    assert_eq!((server.name.as_str(), server.ports.as_slice()), ("claude serves", &[port][..]));
    // Neither the end of the app nor a new start ends it: somebody may be looking at that very server.
    desk.core.close().await;
    desk.restart();
    assert!(std::net::TcpStream::connect(("127.0.0.1", port)).is_ok());
    assert_eq!(here(&desk.core), std::slice::from_ref(server));
    assert_eq!(desk.core.state().unwrap().left, std::slice::from_ref(server), "a page that is opened now knows of it");

    desk.core.end_left(&server.id).unwrap();
    assert!(std::net::TcpStream::connect(("127.0.0.1", port)).is_err());
    assert!(here(&desk.core).is_empty() && desk.core.end_left(&server.id).is_err());
}

/// As when a command goes on in the background: the program of its agent is still above it.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_server_that_would_go_on_without_the_app_is_known_before_it_is_closed() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "сервер под присмотром");
    desk.turns(&[&me]).await;
    let port: u16 = std::fs::read_to_string(desk.folder.join("port")).unwrap().parse().unwrap();
    let is_there = || std::net::TcpStream::connect(("127.0.0.1", port)).is_ok();
    assert!(desk.core.look_for_left().is_empty(), "its agent is still there");
    let [server] = &desk.core.goes_on_without_us()[..] else { panic!("nobody has seen it") };
    assert_eq!((server.chat_id.as_str(), server.ports.as_slice()), (chat.id.as_str(), &[port][..]));
    // Whoever is at work is ended with everything it has started, and nothing is asked.
    desk.say(&chat, "медленно 400");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert!(desk.core.goes_on_without_us().is_empty());
    desk.core.stop(&me).unwrap();
    desk.turns(&[&me]).await;
    assert!(is_there());
    desk.core.end_left(&server.id).unwrap();
    assert!(!is_there() && desk.core.goes_on_without_us().is_empty());
}

#[test]
async fn only_a_page_that_can_be_seen_counts_as_somebody_who_looks() {
    let desk = Desk::new().await;
    // The window of the app has been closed, and its page goes on listening.
    let window = desk.core.page_opens(Some("window".into()), false);
    assert!(!desk.core.somebody_looks());
    desk.core.page_is_seen("window", true);
    assert!(desk.core.somebody_looks());
    // It comes back with a new stream before the old one is gone.
    let again = desk.core.page_opens(Some("window".into()), true);
    drop(window);
    assert!(desk.core.somebody_looks());
    desk.core.page_is_seen("window", false);
    desk.core.page_is_seen("nobody", true);
    assert!(!desk.core.somebody_looks());
    // A page from before this says nothing about itself.
    let old = desk.core.page_opens(None, true);
    assert!(desk.core.somebody_looks());
    drop((old, again));
    assert!(!desk.core.somebody_looks());
}

#[test(flavor = "multi_thread")]
async fn a_removed_subscription_answers_no_more_and_is_signed_out() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let folder = desk.data.join("accounts/claude/x");
    std::fs::write(folder.join("signed-in"), "").unwrap();
    let chat = desk.chat(&["claude/x"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&id]).await;
    desk.core.remove_account("claude/x").unwrap();
    assert!(desk.core.state().unwrap().accounts.iter().all(|account| account.id != "claude/x"), "it is gone at once");
    let begun = Instant::now();
    while folder.exists() {
        assert!(begun.elapsed() < common::PATIENCE, "the folder is still there");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    desk.say(&chat, "который раз");
    let (status, problem) = desk.turns(&[&id]).await.remove(0);
    assert_eq!(status, TurnStatus::Failed);
    assert!(problem.unwrap().contains("Такой подписки больше нет"));
    let aside = std::fs::read_dir(desk.data.join("accounts/removed")).unwrap().next().unwrap().unwrap().path();
    assert!(!aside.join("signed-in").exists(), "the login was kept");
    assert!(std::fs::read_dir(&aside).unwrap().count() > 0, "the conversations were not kept");
    desk.restart();
    assert!(desk.core.state().unwrap().accounts.iter().all(|account| account.id != "claude/x"), "it came back");
}

#[test(flavor = "multi_thread")]
async fn a_good_sign_in_is_not_called_a_failure_when_a_check_runs() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    std::fs::write(desk.data.join("accounts/claude/x/slow"), "").unwrap();
    let login = desk.core.start_login("claude/x").unwrap();
    desk.until("the link", |push| {
        matches!(push, Push::Login { login } if login.step == LoginStep::OpenLink).then_some(())
    })
    .await;
    desk.core.refresh_account("claude/x").unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;
    desk.core.give_code(&login.id, "good").unwrap();
    let end = desk.until("the end of the sign-in", |push| match push {
        Push::Login { login } if matches!(login.step, LoginStep::Done | LoginStep::Failed) => Some(login.clone()),
        _ => None,
    });
    let end = end.await;
    assert_eq!(end.step, LoginStep::Done, "{:?}", end.problem);
}

/// The programs renew their logins on the way. One that is killed in the middle can lose it.
#[test(flavor = "multi_thread")]
async fn a_core_that_is_closed_lets_a_check_finish() {
    let desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "x").unwrap();
    let folder = desk.data.join("accounts/claude/x");
    std::fs::write(folder.join("slow"), "").unwrap();
    desk.core.refresh_account("claude/x").unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    desk.core.close().await;
    assert!(folder.join("saved").exists(), "it was cut off in the middle");
}

#[test(flavor = "multi_thread")]
async fn a_page_that_has_missed_a_few_very_long_answers_reads_its_chat_anew() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    let said = serde_json::json!({ "kind": "answer", "text": "x".repeat(1_000_000) }).to_string();
    for _ in 0..6 {
        let row = "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, '', 'answer', ?)";
        db.execute(row, [&chat.id, &chat.members[0].id, &said]).unwrap();
    }
    let missed = |after: i64| {
        let (first, _) = desk.core.subscribe(Some(after)).unwrap();
        let Push::Snapshot { anew, .. } = first[0] else { panic!("no snapshot") };
        (anew, first.len() - 1)
    };
    assert_eq!((missed(3), missed(0)), ((false, 3), (true, 0)));
    // Whoever tells the person what is news gets all of them.
    assert_eq!(desk.core.subscribe_again(0).unwrap().0.len(), 7);
}

#[test(flavor = "multi_thread")]
async fn a_page_that_was_away_for_long_gets_everything() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    db.execute(
        "INSERT INTO event(chat, member, at, kind, body)
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300)
         SELECT ?, ?, '2026-12-23T20:00:00Z', 'answer', json_object('kind', 'answer', 'text', 'ответ ' || i) FROM n",
        [&chat.id, &chat.members[0].id],
    )
    .unwrap();
    let (first, _) = desk.core.subscribe(Some(0)).unwrap();
    let Push::Snapshot { last_seq, anew: false, .. } = &first[0] else { panic!() };
    let Some(Push::Event { event }) = first.last() else { panic!() };
    assert_eq!((event.seq, first.len()), (*last_seq, 301));
    // As many as come in an hour of work, or with all the conversations of a terminal, are not sent to a phone one by one.
    db.execute_batch("INSERT INTO event(chat, member, at, kind, body) SELECT chat, member, at, kind, body FROM event")
        .unwrap();
    let (first, _) = desk.core.subscribe(Some(0)).unwrap();
    assert!(matches!(first.as_slice(), [Push::Snapshot { last_seq: 600, anew: true, .. }]), "{}", first.len());
}

/// The search leads there, and the page needs neither all that was said since nor a request for each piece of it.
#[test(flavor = "multi_thread")]
async fn a_message_far_up_in_a_chat_comes_with_what_stands_around_it() {
    let desk = Desk::new().await;
    let (chat, other) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(Duration::from_secs(5)).unwrap();
    // Every third one is said in the other chat, so the numbers of this one have gaps.
    db.execute(
        "INSERT INTO event(chat, at, kind, body)
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
         SELECT iif(i % 3 = 0, ?1, ?2), '2026-12-23T20:00:00Z', 'note', json_object('kind', 'note', 'text', '' || i) FROM n",
        [&other.id, &chat.id],
    )
    .unwrap();
    let seqs = |events: &[ChatEvent]| events.iter().map(|event| event.seq).collect::<Vec<_>>();
    let all = seqs(&desk.core.events(&chat.id, None, 500).unwrap().0);
    assert_eq!(all.len(), 100);
    let around = |seq: i64| {
        let found = desk.core.events_around(&chat.id, seq, 20).unwrap();
        (seqs(&found.events), found.more, found.later)
    };
    assert_eq!(around(all[40]), (all[30..50].to_vec(), true, Some(true)));
    assert_eq!(around(all[41] + 1), (all[32..52].to_vec(), true, Some(true)), "one that has gone from the chat");
    assert_eq!(around(all[3]), (all[..13].to_vec(), false, Some(true)));
    assert_eq!(around(all[99]), (all[89..].to_vec(), true, Some(false)));

    // From there one reads on, down to the end.
    let next = |seq: i64, limit: usize| {
        let found = desk.core.events_after(&chat.id, seq, limit).unwrap();
        (seqs(&found.events), found.more, found.later)
    };
    assert_eq!(next(all[49], 25), (all[50..75].to_vec(), true, Some(true)));
    assert_eq!(next(all[74], 25), (all[75..].to_vec(), true, Some(false)));
    assert_eq!(next(all[99], 25), (vec![], true, Some(false)));
}

#[test(flavor = "multi_thread")]
async fn work_left_in_the_background_is_not_cut_off_by_the_quiet() {
    let mut desk = Desk::with_patience(Duration::from_millis(400)).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "фон 15");
    desk.turns(&[&id]).await;
    desk.until("the news from the background", |push| match push {
        Push::Event { event } => {
            matches!(&event.body, Body::Answer { text } if text == "Сборка закончилась.").then_some(())
        }
        _ => None,
    })
    .await;
}

#[test(flavor = "multi_thread")]
async fn a_strange_byte_among_the_errors_does_not_kill_the_program() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "мусор");
    assert_eq!(desk.turns(&[&chat.members[0].id]).await, [(TurnStatus::Done, None)]);
}

#[test(flavor = "multi_thread")]
async fn a_new_chat_with_a_text_that_is_too_long_leaves_no_empty_chat_behind() {
    let desk = Desk::new().await;
    let long = "я".repeat(200_001);
    for _ in 0..3 {
        let create = || desk.core.create_chat(&desk.project, &[member("claude/own")], Some(&long));
        assert!(desk.core.once("key", create).is_err());
    }
    assert_eq!(desk.core.state().unwrap().chats.len(), 0);
}

/// The person lowers the rights as soon as an answer has ended, and writes at once.
#[test(flavor = "multi_thread")]
async fn a_changed_mode_holds_for_the_very_next_answer() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    let cases = [
        ("claude/own", ["default", "как настроено", "plan"]),
        ("codex/own", ["user workspace-write", "user read-only", "user read-only"]),
        ("antigravity/own", ["default", "как настроено", "plan"]),
    ];
    for (account, rights) in cases {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        for turn in 0..12 {
            let (mode, wanted) = [Mode::Auto, Mode::Program, Mode::Plan].into_iter().zip(rights).nth(turn % 3).unwrap();
            desk.core.change_member(&id, None, Some(mode)).unwrap();
            desk.say(&chat, "права");
            desk.turns(&[&id]).await;
            assert_eq!(desk.said(&chat, &id).pop().unwrap(), wanted, "{account} in {mode:?}, turn {turn}");
        }
    }
}

/// Only Claude Code takes words along with a no.
#[test(flavor = "multi_thread")]
async fn an_explanation_of_a_no_reaches_every_agent() {
    let _one = ANTIGRAVITY.lock().await;
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own", "antigravity/own"] {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "команда");
        let (ask, _) = desk.ask().await;
        desk.core.answer(&ask, false, Some("папка нужна".into()), Answers::new()).unwrap();
        desk.turns(&[&id]).await;
        if account != "claude/own" {
            desk.turns(&[&id]).await;
        }
        let said = desk.said(&chat, &id).concat();
        assert!(said.contains("папка нужна"), "{account}: {said}");
    }
}
