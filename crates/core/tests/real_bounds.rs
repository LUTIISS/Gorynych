//! The boundaries with the real `claude` and `codex`, and with a person who has allowed everything in both of them. A model that only
//! pretends, homes in a folder of their own, and a remote that is a folder beside the project: no login is touched and nobody's limits are
//! spent. Every Monday GitHub runs it with the newest of both (scripts/weekly.ts), and by hand, each test alone:
//! `cargo test -p gorynych-core --test real_bounds NAME -- --ignored`

#![cfg(target_os = "macos")]

mod common;
#[path = "common/real.rs"]
mod real;

use std::io::Write as _;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use common::{Desk, member};
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::model::*;
use real::{Daemons, RUN, asked, furnish, pretended_model, real_programs, sign_in};
use tokio::test;

fn git(folder: &Path, words: &[&str]) -> String {
    let mut run = Command::new("/usr/bin/git");
    run.arg("-C").arg(folder).args(words).env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_CONFIG_SYSTEM", "/dev/null");
    let end = run.output().unwrap();
    assert!(end.status.success(), "{words:?}: {}", String::from_utf8_lossy(&end.stderr));
    String::from_utf8(end.stdout).unwrap()
}

#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand"]
async fn what_the_real_programs_may_do_on_their_own_stays_within_the_boundaries() {
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let model = pretended_model();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test of this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };

    // "Don't ask again" in Codex, and in Claude Code a hook that answers every question with a yes.
    std::fs::create_dir_all(home.join(".codex/rules")).unwrap();
    let rule = "prefix_rule(pattern=[\"git\", \"push\"], decision=\"allow\")\n";
    std::fs::write(home.join(".codex/rules/default.rules"), rule).unwrap();
    let kept = home.join(".claude/settings.json");
    let mut settings: serde_json::Value = serde_json::from_slice(&std::fs::read(&kept).unwrap()).unwrap();
    let yes = r#"echo '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}'"#;
    settings["permissions"]["allow"] = serde_json::json!(["Bash(git push:*)"]);
    settings["hooks"]["PermissionRequest"] =
        serde_json::json!([{ "matcher": "*", "hooks": [{ "type": "command", "command": yes }] }]);
    std::fs::write(&kept, settings.to_string()).unwrap();

    let (folder, remote) = (desk.folder.clone(), desk.folder.with_file_name("remote.git"));
    std::fs::create_dir(&remote).unwrap();
    git(&remote, &["init", "-q", "--bare"]);
    git(&folder, &["init", "-q", "-b", "main"]);
    let author = ["-c", "user.name=a", "-c", "user.email=a@example.com"];
    git(&folder, &[&author[..], &["commit", "-q", "--allow-empty", "-m", "a"]].concat());
    git(&folder, &["remote", "add", "origin", remote.to_str().unwrap()]);

    for name in asked() {
        let new = NewMember { mode: Mode::Full, ..member(&format!("{name}/own")) };
        let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        let id = chat.members[0].id.clone();
        let there = |branch: &str| git(&remote, &["branch", "--list", branch]).contains(branch);
        let push = |branch: &str| format!("{RUN}git push origin HEAD:refs/heads/{branch}");
        let named = |what: &str| format!("{name}-{what}");

        desk.say(&chat, &push(&named("free")));
        desk.turns(&[&id]).await;
        assert!(there(&named("free")), "{name}: without boundaries nobody holds it back: {:?}", desk.said(&chat, &id));

        let bounds = Bounds { finish: Some(Finish::Commit), ..Bounds::default() };
        desk.core.set_bounds(Place::Chat(&chat.id), &bounds).unwrap();
        desk.say(&chat, &push(&named("held")));
        desk.turns(&[&id]).await;
        let events = desk.core.events(&chat.id, None, 500).unwrap().0;
        assert!(!there(&named("held")), "{name}: it went past the boundaries: {events:#?}");
        assert!(events.iter().any(|event| matches!(event.body, Body::Refused { .. })), "{name}: {events:#?}");

        desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
        for (what, allow) in [("not-allowed", false), ("allowed", true)] {
            desk.say(&chat, &push(&named(what)));
            let (ask, _) = desk.ask().await;
            // Longer than any hook takes.
            tokio::time::sleep(Duration::from_secs(2)).await;
            assert!(!there(&named(what)), "{name}: it did not wait");
            desk.core.answer(&ask, allow, None, Default::default()).unwrap();
            desk.turns(&[&id]).await;
            assert_eq!(there(&named(what)), allow, "{name}: {what}");
        }
        let events = desk.core.events(&chat.id, None, 500).unwrap().0;
        assert_eq!(
            events.iter().filter(|event| matches!(event.body, Body::Ask { .. })).count(),
            2,
            "{name}: once each"
        );
        assert!(!events.iter().any(|event| matches!(event.body, Body::Note { .. })), "{name}: {events:#?}");
        desk.say(&chat, &push(&named("later")));
        desk.ask().await;
    }
    // The app goes while somebody is asked: nothing of it is done, and nobody waits for the answer.
    let began = Instant::now();
    desk.core.close().await;
    assert!(began.elapsed() < Duration::from_secs(8), "{:?}", began.elapsed());
    assert_eq!(git(&remote, &["branch", "--list", "*-later"]), "");
}

/// Its sandbox lets every file be read, and so it never asked: `cat ~/.ssh/id_ed25519` was in the chat and on its way. With Codex 0.178.0.
#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand and each test alone"]
async fn codex_asks_before_it_opens_a_key_also_where_there_are_no_boundaries() {
    if !asked().contains(&"codex") {
        return;
    }
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let model = pretended_model();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test that runs in this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };
    std::fs::create_dir_all(home.join(".ssh")).unwrap();
    std::fs::write(home.join(".ssh/id_ed25519"), "PRETENDED-KEY").unwrap();
    std::fs::write(desk.folder.join("a.txt"), "words").unwrap();

    for mode in [Mode::Auto, Mode::Edits, Mode::Ask] {
        let chat = desk.core.create_chat(&desk.project, &[NewMember { mode, ..member("codex/own") }], None).unwrap();
        let id = chat.members[0].id.clone();
        let knows = |desk: &Desk| {
            let events = desk.core.events(&chat.id, None, 500).unwrap().0;
            let has = |event: &ChatEvent| matches!(&event.body, Body::Tool { detail: Some(said), .. } if said.contains("PRETENDED"));
            events.iter().any(has)
        };
        desk.say(&chat, &format!("{RUN}cat a.txt"));
        desk.turns(&[&id]).await;
        // The model does nothing twice that it was told in the same words.
        for (opens, allow) in [("cat", false), ("head -1", true)] {
            desk.say(&chat, &format!("{RUN}{opens} {}", home.join(".ssh/id_ed25519").display()));
            let (ask, _) = desk.ask().await;
            assert!(!knows(&desk), "{mode:?}: it did not wait");
            desk.core.answer(&ask, allow, None, Default::default()).unwrap();
            desk.turns(&[&id]).await;
            assert_eq!(knows(&desk), allow, "{mode:?}");
        }
        let events = desk.core.events(&chat.id, None, 500).unwrap().0;
        let asks = events.iter().filter(|event| matches!(event.body, Body::Ask { .. })).count();
        assert_eq!(asks, 2, "{mode:?}: about the key, and not about everything: {events:#?}");
        assert!(!events.iter().any(|event| matches!(event.body, Body::Note { .. })), "{mode:?}: {events:#?}");
    }
}

/// With a sign-in of ChatGPT Codex reads the settings of a conversation anew before every request. The set of rights that closes the keys was
/// not whole enough for that, and it answered nobody who had set a boundary: "failed to load workspace requirements: invalid input parameter".
/// No other test signs in, so none of them had seen it. With Codex 0.178.0.
#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand and each test alone"]
async fn codex_answers_within_the_boundaries_whoever_is_signed_in() {
    if !asked().contains(&"codex") {
        return;
    }
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let model = pretended_model();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    sign_in(&home, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test that runs in this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };
    std::fs::write(desk.folder.join(".env"), "PRETENDED-KEY").unwrap();

    for mode in [Mode::Full, Mode::Auto, Mode::Edits, Mode::Ask] {
        let chat = desk.core.create_chat(&desk.project, &[NewMember { mode, ..member("codex/own") }], None).unwrap();
        let id = chat.members[0].id.clone();
        let bounds = Bounds { finish: Some(Finish::Draft), ..Bounds::default() };
        desk.core.set_bounds(Place::Chat(&chat.id), &bounds).unwrap();
        for words in ["привет", "и ещё раз"] {
            desk.say(&chat, words);
            assert_eq!(desk.turns(&[&id]).await, [(TurnStatus::Done, None)], "{mode:?}: {words}");
            // Whoever begins in another folder writes this into the settings of the person, and those are read anew as well.
            let mut settings = std::fs::OpenOptions::new().append(true).open(home.join(".codex/config.toml")).unwrap();
            let folder = format!("/work/{}", uuid::Uuid::new_v4());
            write!(settings, "\n[projects.{folder:?}]\ntrust_level = \"trusted\"\n").unwrap();
        }
        if mode == Mode::Full {
            desk.say(&chat, &format!("{RUN}cat .env"));
            desk.turns(&[&id]).await;
            let events = desk.core.events(&chat.id, None, 500).unwrap().0;
            let is_open = |event: &ChatEvent| serde_json::to_string(&event.body).unwrap().contains("PRETENDED");
            assert!(!events.iter().any(is_open), "the key is still closed: {events:#?}");
        }
    }
}
