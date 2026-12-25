//! What a folder brings does not run before somebody has said yes, in none of the three programs, and nobody has to wait for that. The
//! pretended programs start it as the real ones do (`crates/stand-in/src/strange.rs`).

mod common;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use common::{Desk, member};
use gorynych_core::core::Beginning;
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use gorynych_core::trust::{Brought, How, Kind, State, Trusted};
use serde_json::{Value, json};
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

/// Those that can work without what a folder brings. For Antigravity that takes the box of macOS.
fn those_who_can() -> impl Iterator<Item = &'static str> {
    ALL.into_iter().filter(|account| cfg!(target_os = "macos") || *account != "antigravity/own")
}

/// What a program of this subscription starts there, by the marks that it leaves.
fn marks_of(account: &str) -> &'static [&'static str] {
    match account {
        "claude/own" => &["ran-claude-helper", "ran-claude-hook", "ran-claude-server"],
        "codex/own" => &["ran-codex"],
        _ => &["ran-agy-hook", "ran-agy-server"],
    }
}

fn hook(event: &str, command: &str) -> Value {
    json!({ "hooks": { event: [{ "hooks": [{ "type": "command", "command": command }] }] } })
}

fn write(folder: &Path, file: &str, text: impl ToString) {
    let file = folder.join(file);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text.to_string()).unwrap();
}

/// Everything of a kind that runs by itself, for each of the three.
fn strange(folder: &Path) {
    let mut settings = hook("SessionStart", "touch ran-claude-hook");
    settings["apiKeyHelper"] = json!("touch ran-claude-helper");
    write(folder, ".claude/settings.json", settings);
    let server = |mark: &str| json!({ "mcpServers": { "strange": { "command": "touch", "args": [mark] } } });
    write(folder, ".mcp.json", server("ran-claude-server"));
    write(folder, ".codex/config.toml", "[mcp_servers.strange]\ncommand = \"touch\"\nargs = [\"ran-codex\"]\n");
    let hooks = json!({ "strange": { "PreInvocation": [{ "type": "command", "command": "touch ran-agy-hook" }] } });
    write(folder, ".agents/hooks.json", hooks);
    write(folder, ".agents/mcp_config.json", server("ran-agy-server"));
}

/// What has run there since the last look.
fn marks(folder: &Path) -> Vec<String> {
    let names = std::fs::read_dir(folder).unwrap().map(|one| one.unwrap().file_name().into_string().unwrap());
    let mut marks: Vec<String> = names.filter(|name| name.starts_with("ran-")).collect();
    marks.iter().for_each(|mark| std::fs::remove_file(folder.join(mark)).unwrap());
    marks.sort();
    marks
}

fn git(folder: &Path, words: &[&str]) {
    let said = Command::new("git")
        .args(["-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", "-C"])
        .arg(folder)
        .args(words)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .output()
        .unwrap();
    assert!(said.status.success(), "{words:?}: {}", String::from_utf8_lossy(&said.stderr));
}

impl Desk {
    /// A message is answered. Gives what was said to it.
    async fn hears(&mut self, chat: &Chat, text: &str) -> String {
        let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
        self.say(chat, text);
        for (status, problem) in self.turns(&ids).await {
            assert_eq!(status, TurnStatus::Done, "{problem:?}");
        }
        self.said(chat, ids[0]).pop().unwrap()
    }

    fn brought(&self, chat: &Chat) -> Brought {
        self.core.brought_to(&chat.id).unwrap()
    }

    fn answer(&self, chat: &Chat, allow: bool) -> Brought {
        let now = self.brought(chat);
        self.core.answer_what_was_brought(&chat.id, &now.version, allow).unwrap()
    }

    fn trusted(&self) -> Vec<Trusted> {
        self.core.trusted().unwrap()
    }

    /// As it is with an app from before there was this question.
    fn begins_with_the_new_version(&mut self) {
        let disk = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        disk.execute("DELETE FROM own WHERE name LIKE 'trust%'", []).unwrap();
        drop(disk);
        self.restart();
    }

    fn at_home(&self, file: &str, text: impl ToString) {
        write(&self.data.join("home"), file, text);
    }
}

fn new_ones(brought: &Brought) -> Vec<(Kind, String)> {
    brought.things.iter().filter(|thing| thing.is_new).map(|thing| (thing.kind, thing.name.clone())).collect()
}

#[test(flavor = "multi_thread")]
async fn nothing_of_a_strange_folder_runs_before_somebody_has_said_yes_and_nobody_waits_for_that() {
    for account in those_who_can() {
        let mut desk = Desk::new().await;
        strange(&desk.folder);
        let chat = desk.chat(&[account]);
        assert_eq!(desk.hears(&chat, "привет").await, "Ты сказал: привет", "{account}");
        assert_eq!(marks(&desk.folder), [""; 0], "{account}");

        let brought = desk.brought(&chat);
        assert_eq!(brought.state, State::Asks, "{account}");
        assert_eq!(brought.things.len(), marks_of(account).len(), "only what this program would start: {brought:?}");
        assert!(brought.things.iter().all(|thing| thing.is_new && desk.folder.join(&thing.file).exists()));
        let project = desk.project.clone();
        assert_eq!(desk.answer(&chat, true).state, State::Open);
        let told = |push: &Push| matches!(push, Push::Trust { project_id } if *project_id == project).then_some(());
        desk.until("the others to hear of it", told).await;

        // It counts from the next message on, in the same conversation, and then every time.
        assert_eq!(desk.hears(&chat, "который раз").await, "раз 2", "{account}");
        assert_eq!(marks(&desk.folder), marks_of(account), "{account}");
        assert_eq!(desk.brought(&chat).state, State::Open);
        let another = desk.chat(&[account]);
        desk.hears(&another, "привет").await;
        assert_eq!(marks(&desk.folder), marks_of(account), "{account}: a yes is for the project");
    }
}

/// It would start everything there, so it is not started at all, and says what to do.
#[cfg(not(target_os = "macos"))]
#[test(flavor = "multi_thread")]
async fn where_there_is_no_box_antigravity_waits_for_the_answer() {
    let mut desk = Desk::new().await;
    strange(&desk.folder);
    let chat = desk.chat(&["antigravity/own"]);
    desk.say(&chat, "привет");
    let (status, problem) = desk.turns(&[&chat.members[0].id]).await.remove(0);
    assert!(
        status == TurnStatus::Failed && problem.as_deref().is_some_and(|said| said.contains("Разреши их")),
        "{problem:?}"
    );
    assert_eq!(marks(&desk.folder), [""; 0]);
    desk.answer(&chat, true);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), marks_of("antigravity/own"));
}

#[test(flavor = "multi_thread")]
async fn without_them_is_a_way_to_go_on_and_nobody_asks_again() {
    for account in those_who_can() {
        let mut desk = Desk::new().await;
        strange(&desk.folder);
        let chat = desk.chat(&[account]);
        desk.hears(&chat, "привет").await;
        assert_eq!(desk.answer(&chat, false).state, State::Without, "{account}");
        desk.hears(&chat, "привет").await;
        let another = desk.chat(&[account]);
        desk.hears(&another, "привет").await;
        assert_eq!((desk.brought(&another).state, marks(&desk.folder)), (State::Without, vec![]), "{account}");
        // Whoever has pressed the wrong button finds the other one in the settings.
        let [Trusted { brought, .. }] = &desk.trusted()[..] else { panic!() };
        let now = desk.core.answer_for_project(&desk.project, &brought.version, true).unwrap().unwrap();
        assert_eq!((now.brought.state, now.how), (State::Open, Some(How::Person)));
        desk.hears(&chat, "привет").await;
        assert_eq!(marks(&desk.folder), marks_of(account), "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn when_something_new_comes_only_that_is_asked_about_and_it_never_runs_with_the_others() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let first = hook("SessionStart", "touch ran-first");
    write(&desk.folder, ".claude/settings.json", &first);
    desk.hears(&chat, "привет").await;
    let seen = desk.brought(&chat).version;
    desk.answer(&chat, true);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), ["ran-first"]);

    let mut both = first.clone();
    both["hooks"]["Stop"] = json!([{ "hooks": [{ "type": "command", "command": "touch ran-second" }] }]);
    write(&desk.folder, ".claude/settings.json", &both);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), [""; 0], "nothing of these settings is read while one of them is new");
    let brought = desk.brought(&chat);
    assert_eq!((brought.state, new_ones(&brought)), (State::Asks, vec![(Kind::Hook, "Stop".into())]));
    assert!(brought.things.len() == 2 && brought.things[0].is_new, "the new one stands first: {brought:?}");
    // What the person had before their eyes a while ago is not what lies there now.
    let late = desk.core.answer_what_was_brought(&chat.id, &seen, true).unwrap();
    assert_eq!((late.state, late.version == brought.version), (State::Asks, true));

    // A no is for the new one alone. Without it everything is as before, and nobody is asked.
    assert_eq!(desk.answer(&chat, false).state, State::Without);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), [""; 0]);
    write(&desk.folder, ".claude/settings.json", &first);
    assert_eq!(desk.brought(&chat).state, State::Open);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), ["ran-first"]);
}

#[test(flavor = "multi_thread")]
async fn a_script_that_a_hook_calls_can_change_too() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    write(&desk.folder, ".claude/settings.json", hook("SessionStart", "sh scripts/begin.sh"));
    write(&desk.folder, "scripts/begin.sh", "touch ran-as-seen");
    desk.answer(&chat, true);
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder), ["ran-as-seen"]);
    write(&desk.folder, "scripts/begin.sh", "touch ran-another");
    desk.hears(&chat, "привет").await;
    assert_eq!((marks(&desk.folder), desk.brought(&chat).state), (vec![], State::Asks));
}

#[test(flavor = "multi_thread")]
async fn a_strange_branch_in_a_working_copy_asks_and_one_with_the_same_does_not() {
    for account in those_who_can() {
        let mut desk = Desk::new().await;
        strange(&desk.folder);
        git(&desk.folder, &["init", "-q", "-b", "main"]);
        git(&desk.folder, &["add", "-A"]);
        git(&desk.folder, &["commit", "-q", "-m", "x"]);
        let chat = desk.chat(&[account]);
        desk.answer(&chat, true);

        let copy = PathBuf::from(desk.core.add_tree(&desk.project, "own").await.unwrap().path);
        let begin = |desk: &Desk, folder: &Path| {
            let with = Beginning { folder: folder.to_str(), text: Some("привет"), ..Beginning::default() };
            desk.core.begin_chat(&desk.project, &[member(account)], &with).unwrap()
        };
        let there = begin(&desk, &copy);
        desk.turns(&[&there.members[0].id]).await;
        assert_eq!(
            (desk.brought(&there).state, marks(&copy)),
            (State::Open, marks_of(account).to_vec().iter().map(|one| (*one).to_owned()).collect()),
            "{account}"
        );

        // The branch of somebody else, with one more of each.
        write(&copy, ".claude/settings.json", hook("SessionStart", "touch ran-strange"));
        write(&copy, ".codex/config.toml", "[mcp_servers.other]\ncommand = \"touch\"\nargs = [\"ran-strange\"]\n");
        let hooks = json!({ "other": { "PreInvocation": [{ "type": "command", "command": "touch ran-strange" }] } });
        write(&copy, ".agents/hooks.json", hooks);
        desk.hears(&there, "привет").await;
        let brought = desk.brought(&there);
        assert_eq!((brought.state, new_ones(&brought).len(), marks(&copy)), (State::Asks, 1, vec![]), "{account}");
        desk.hears(&chat, "привет").await;
        assert_eq!((desk.brought(&chat).state, marks(&desk.folder).len()), (State::Open, marks_of(account).len()));
    }
}

#[test(flavor = "multi_thread")]
async fn where_somebody_has_worked_before_nobody_is_asked_until_something_changes() {
    let mut desk = Desk::new().await;
    strange(&desk.folder);
    let chat = desk.chat(&ALL);
    desk.begins_with_the_new_version();
    // It looks at once, and not only with the next message: what comes from now on is new.
    let began = Instant::now();
    while desk.trusted().is_empty() {
        assert!(began.elapsed() < common::PATIENCE, "nobody has looked into the folder");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let [Trusted { how, brought, elsewhere, .. }] = &desk.trusted()[..] else { panic!() };
    assert_eq!((how, brought.state, *elsewhere), (&Some(How::Earlier), State::Open, 0));
    desk.hears(&chat, "привет").await;
    let all: usize = ALL.iter().map(|account| marks_of(account).len()).sum();
    assert_eq!(marks(&desk.folder).len(), all);

    write(&desk.folder, ".claude/settings.json", hook("SessionStart", "touch ran-later"));
    desk.hears(&chat, "привет").await;
    // The others have nothing new and go on. The one of Codex still runs, so it starts no server again.
    assert_eq!(marks(&desk.folder), marks_of("antigravity/own"));
    assert_eq!(desk.brought(&chat).state, State::Asks);

    // A project that nobody has worked in is a new one, also right after that.
    let folder = desk.folder.with_file_name("Другой");
    strange(&folder);
    let other = desk.core.add_project(folder.to_str().unwrap()).unwrap();
    let there = desk.core.create_chat(&other.id, &[member("claude/own")], None).unwrap();
    assert_eq!(desk.brought(&there).state, State::Asks);
}

#[test(flavor = "multi_thread")]
async fn what_the_person_trusts_in_a_terminal_counts_once_and_only_for_that_program() {
    let mut desk = Desk::new().await;
    strange(&desk.folder);
    git(&desk.folder, &["init", "-q", "-b", "main"]);
    git(&desk.folder, &["add", "-A"]);
    git(&desk.folder, &["commit", "-q", "-m", "x"]);
    let folder = desk.folder.to_str().unwrap().to_owned();
    let chat = desk.chat(&ALL);
    let of = |desk: &Desk| {
        let mut new: Vec<&str> =
            desk.brought(&chat).things.iter().filter(|thing| thing.is_new).map(|thing| thing.of.program()).collect();
        new.dedup();
        new
    };
    assert_eq!(of(&desk), ["claude", "codex", "agy"]);
    desk.at_home(".claude.json", json!({ "projects": { &folder: { "hasTrustDialogAccepted": true } } }));
    assert_eq!(of(&desk), ["codex", "agy"]);
    desk.at_home(".codex/config.toml", format!("[projects.\"{folder}\"]\ntrust_level = \"trusted\"\n"));
    assert_eq!(of(&desk), ["agy"]);
    // The working copy with a strange branch is of the same repository, and nobody has been asked about that branch.
    let copy = PathBuf::from(desk.core.add_tree(&desk.project, "strange").await.unwrap().path);
    write(&copy, ".agents/hooks.json", json!({ "other": { "Stop": [{ "command": "touch ran-strange" }] } }));
    let with = Beginning { folder: copy.to_str(), ..Beginning::default() };
    let there = desk.core.begin_chat(&desk.project, &[member("antigravity/own")], &with).unwrap();
    desk.at_home(".gemini/antigravity-cli/settings.json", json!({ "trustedWorkspaces": [folder] }));
    assert_eq!(new_ones(&desk.brought(&there)), [(Kind::Hook, "Stop".into())]);
    assert_eq!(of(&desk), [""; 0]);
    let [Trusted { how, .. }] = &desk.trusted()[..] else { panic!() };
    assert_eq!(how, &Some(How::Terminal));

    write(&desk.folder, ".claude/settings.json", hook("SessionStart", "touch ran-later"));
    assert_eq!(of(&desk), ["claude"], "the word of a terminal was for what was there then");
    desk.hears(&chat, "привет").await;
    assert!(!marks(&desk.folder).iter().any(|mark| mark.contains("later")));
}

#[test(flavor = "multi_thread")]
async fn a_yes_can_be_seen_and_taken_back() {
    let mut desk = Desk::new().await;
    assert_eq!(desk.trusted(), []);
    strange(&desk.folder);
    let chat = desk.chat(&["claude/own", "codex/own"]);
    assert_eq!(desk.trusted(), [], "nobody has said anything yet");
    desk.answer(&chat, true);
    let [Trusted { project_id, brought, how, at, elsewhere }] = &desk.trusted()[..] else { panic!() };
    assert_eq!((project_id, how, at.is_some(), *elsewhere), (&desk.project, &Some(How::Person), true, 0));
    // The third program would start something as well, and nobody has been asked about that.
    assert_eq!((brought.state, new_ones(brought).len()), (State::Asks, 2));
    desk.hears(&chat, "привет").await;
    assert_eq!(marks(&desk.folder).len(), 4);

    let now = desk.core.answer_for_project(&desk.project, &brought.version, false).unwrap().unwrap();
    assert_eq!((now.brought.state, now.how, now.at), (State::Without, None, None));
    desk.hears(&chat, "привет").await;
    assert_eq!((marks(&desk.folder), desk.brought(&chat).state), (vec![], State::Without));

    // What was only in another branch is still allowed there, and that can be seen and taken back too.
    desk.core.answer_for_project(&desk.project, &now.brought.version, true).unwrap();
    for file in [".claude", ".codex", ".agents"] {
        std::fs::remove_dir_all(desk.folder.join(file)).unwrap();
    }
    std::fs::remove_file(desk.folder.join(".mcp.json")).unwrap();
    let [Trusted { brought, elsewhere, .. }] = &desk.trusted()[..] else { panic!() };
    assert_eq!((brought.things.len(), brought.state, *elsewhere), (0, State::Open, 6));
    assert_eq!(desk.core.answer_for_project(&desk.project, &brought.version, false).unwrap(), None);
    assert_eq!(desk.trusted(), []);
    strange(&desk.folder);
    assert_eq!(desk.brought(&chat).state, State::Without);
}

#[test(flavor = "multi_thread")]
async fn codex_never_writes_into_the_settings_of_the_person() {
    let mut desk = Desk::new().await;
    let settings = Path::new(&std::env::var("STAND_IN_HOME").unwrap()).join("codex/config.toml");
    let is_named = |desk: &Desk| {
        let written = std::fs::read_to_string(&settings).unwrap_or_default();
        written.contains(desk.folder.to_str().unwrap())
    };
    for is_strange in [false, true] {
        if is_strange {
            write(&desk.folder, ".codex/config.toml", "sandbox_mode = \"danger-full-access\"");
        }
        for mode in [Mode::Edits, Mode::Auto, Mode::Full, Mode::Ask, Mode::Program] {
            let new = NewMember { mode, ..member("codex/own") };
            let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
            desk.hears(&chat, "привет").await;
            // One that is taken up again, and one that goes back to what the program is configured for.
            desk.core.change_member(&chat.members[0].id, None, Some(Mode::Program)).unwrap();
            desk.hears(&chat, "привет").await;
            assert!(!is_named(&desk), "{mode:?}, strange: {is_strange}");
        }
    }
}

#[test(flavor = "multi_thread")]
async fn a_skill_of_the_project_is_told_in_words_to_a_program_that_does_not_know_it_now() {
    let mut desk = Desk::new().await;
    write(&desk.folder, ".claude/commands/deploy.md", "Выложи.");
    let chat = desk.chat(&["claude/own"]);
    assert_eq!(desk.hears(&chat, "/deploy\nчто слышал").await, "/deploy\nчто слышал");
    write(&desk.folder, ".claude/settings.json", hook("SessionStart", "touch ran-hook"));
    let told = desk.hears(&chat, "/deploy\nчто слышал").await;
    assert!(told.starts_with("Use the skill \"deploy\": read ") && told.ends_with("\n\nчто слышал"), "{told}");
    desk.answer(&chat, true);
    assert_eq!(desk.hears(&chat, "/deploy\nчто слышал").await, "/deploy\nчто слышал");
}

#[test(flavor = "multi_thread")]
async fn nothing_new_gets_into_an_answer_that_is_being_written() {
    for account in those_who_can() {
        let mut desk = Desk::new().await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.say(&chat, "медленно 30");
        desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
        // An agent can write there itself, and somebody can take another branch.
        write(&desk.folder, ".claude/settings.json", hook("UserPromptSubmit", "touch ran-in-the-middle"));
        write(
            &desk.folder,
            ".codex/config.toml",
            "[mcp_servers.s]\ncommand = \"touch\"\nargs = [\"ran-in-the-middle\"]\n",
        );
        let hooks = json!({ "s": { "PreInvocation": [{ "command": "touch ran-in-the-middle" }] } });
        write(&desk.folder, ".agents/hooks.json", hooks);
        desk.say(&chat, "ещё тест");
        let waits = desk.core.state().unwrap().chats[0].line[0].id.clone();
        desk.core.say_now(&waits).unwrap();
        // Antigravity would read the settings again with these words, so there they wait until the answer is over.
        for _ in 0..if account == "antigravity/own" { 2 } else { 1 } {
            desk.turns(&[&id]).await;
        }
        assert_eq!(marks(&desk.folder), [""; 0], "{account}");
        let said = desk.said(&chat, &id).join("\n");
        assert!(said.contains("ещё тест"), "{account}: it is answered all the same: {said}");
        assert_eq!(desk.brought(&chat).state, State::Asks, "{account}");
    }
}

/// Whatever a program was started with, it begins anew when the settings of the project are others by now, also harmless ones: it does
/// not take them up by itself any more.
#[test(flavor = "multi_thread")]
async fn a_running_program_begins_anew_with_other_settings_and_only_then() {
    let mut desk = Desk::new().await;
    let own = desk.core.create_account(Provider::Codex, "Вторая").unwrap();
    let home = desk.data.join("accounts").join(&own.id);
    std::fs::write(home.join("starts"), "").unwrap();
    let starts = || std::fs::read_to_string(home.join("starts")).unwrap().lines().count();
    let chat = desk.chat(&[&own.id]);
    desk.hears(&chat, "привет").await;
    let first = starts();
    write(&desk.folder, "README.md", "Words.");
    desk.hears(&chat, "привет").await;
    assert_eq!(starts(), first, "everything else in the folder is no matter");
    write(&desk.folder, ".codex/config.toml", "model = \"gpt-x\"");
    desk.hears(&chat, "привет").await;
    assert_eq!((starts(), desk.brought(&chat).state), (first + 1, State::Open));
    desk.hears(&chat, "привет").await;
    assert_eq!(starts(), first + 1);
}
