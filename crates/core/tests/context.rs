//! Folders with context: calls, plans and notes that agents know beside the project.

mod common;

use std::collections::BTreeMap;
use std::path::PathBuf;

use common::Desk;
use gorynych_core::context::Access;
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

impl Desk {
    /// Notes of the person, beside the project.
    fn notes(&self) -> PathBuf {
        let notes = self.folder.with_file_name("Заметки");
        std::fs::create_dir_all(notes.join("Созвоны")).unwrap();
        std::fs::write(notes.join("Созвоны/2026-12-22 Команда.md"), "Решили: обмен контактами через QR.").unwrap();
        std::fs::write(notes.join("План.md"), "1. Вход\n2. Оплата").unwrap();
        notes
    }

    fn connect(&self, folder: &std::path::Path) {
        self.core.set_sources(&self.project, &[folder.to_string_lossy().into_owned()]).unwrap();
    }

    async fn heard(&mut self, chat: &Chat, words: &str) -> String {
        let id = chat.members[0].id.clone();
        self.say(chat, words);
        self.turns(&[&id]).await;
        self.said(chat, &id).pop().unwrap()
    }
}

#[test(flavor = "multi_thread")]
async fn a_folder_for_all_projects_is_known_in_each_of_them_until_one_says_no() {
    let mut desk = Desk::new().await;
    let notes = desk.notes().to_string_lossy().into_owned();
    desk.core.set_shared_sources(std::slice::from_ref(&notes)).unwrap();
    assert_eq!(desk.core.state().unwrap().sources, [notes.as_str()]);
    let chat = desk.chat(&["claude/own"]);
    let said = desk.heard(&chat, "что слышал").await;
    assert!(said.contains(&format!("- {notes} (2 notes, the newest: ")) && said.contains("\"План.md\""), "{said}");
    assert!(desk.heard(&chat, "среда").await.contains(&format!("--add-dir {notes}")));
    desk.core.set_unwanted(&desk.project, std::slice::from_ref(&notes)).unwrap();
    assert_eq!(desk.core.state().unwrap().projects[0].unwanted, [notes.as_str()]);
    let other = desk.chat(&["claude/own"]);
    assert!(!desk.heard(&other, "что слышал").await.contains(&notes));
    assert!(!desk.heard(&other, "среда").await.contains("--add-dir"));
}

#[test(flavor = "multi_thread")]
async fn a_call_that_comes_later_is_told_with_the_next_message_and_only_by_its_name() {
    let mut desk = Desk::new().await;
    let notes = desk.notes();
    desk.connect(&notes);
    for account in ALL {
        let chat = desk.chat(&[account]);
        assert!(desk.heard(&chat, "что слышал").await.contains("Folders with context"), "{account}");
        assert!(!desk.heard(&chat, "что слышал").await.contains("<about>"), "{account}: nothing has changed");
        std::fs::write(notes.join(format!("Созвоны/{}.md", account.replace('/', " "))), "Срок до пятницы").unwrap();
        let said = desk.heard(&chat, "что слышал").await;
        assert!(said.contains(&format!("\"Созвоны/{}.md\"", account.replace('/', " "))), "{account}: {said}");
        assert!(!said.contains("Folders with context") && !said.contains("пятницы"), "{account}: {said}");
    }
}

#[test(flavor = "multi_thread")]
async fn reading_there_needs_no_yes_and_changing_anything_does() {
    let mut desk = Desk::new().await;
    let notes = desk.notes();
    desk.connect(&notes);
    for (account, provider) in ALL.into_iter().zip([Provider::Claude, Provider::Codex, Provider::Antigravity]) {
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
        let place = notes.display();
        assert_eq!(desk.heard(&chat, &format!("выполни: rg -il qr '{place}'")).await, "Ответ был: да", "{account}");
        let known = desk.core.context(Some(&desk.project)).await.unwrap().remove(0);
        let read = known.read.unwrap();
        assert_eq!((read.provider, read.chat_id.as_str()), (provider, chat.id.as_str()), "one sees who has read there");
        for command in [format!("echo x >> '{place}/План.md'"), format!("echo x > '{place}/new.md'")] {
            desk.say(&chat, &format!("выполни: {command}"));
            let (ask, _) = desk.ask().await;
            desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
            desk.turns(&[&id]).await;
        }
    }
}

/// The shell of Claude Code stays in the folder that a command has gone to, as long as that is the project or a folder with context.
/// After `cd Notes && ls`, about which it does not ask at all, it asks about `rm plan.md` and does not say where. Tried with 2.1.332 on
/// 2026-12-25: with this word every command begins in the project again, and that is what `risk.rs` takes it for.
#[test(flavor = "multi_thread")]
async fn every_command_of_claude_begins_in_the_folder_that_it_is_judged_by() {
    let mut desk = Desk::new().await;
    let notes = desk.notes();
    desk.connect(&notes);
    let chat = desk.chat(&["claude/own"]);
    let said = desk.heard(&chat, "среда").await;
    assert!(said.contains("CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1"), "{said}");
}

/// Claude Code has a mode for this, in which it would accept its changes in every folder that it was given.
#[test(flavor = "multi_thread")]
async fn whoever_edits_the_project_by_himself_asks_before_he_edits_a_note() {
    let mut desk = Desk::new().await;
    let notes = desk.notes();
    desk.connect(&notes);
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.change_member(&id, None, Some(Mode::Edits)).unwrap();
    let own = desk.folder.join("a.ts");
    assert_eq!(desk.heard(&chat, &format!("правь: {}", own.display())).await, "Ответ был: да");
    desk.say(&chat, &format!("правь: {}", notes.join("План.md").display()));
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, false, None, BTreeMap::new()).unwrap();
    desk.turns(&[&id]).await;
}

#[test(flavor = "multi_thread")]
async fn a_folder_that_is_gone_is_said_to_be_gone_and_keeps_its_place() {
    let mut desk = Desk::new().await;
    let notes = desk.notes();
    let other = desk.folder.with_file_name("Ещё");
    std::fs::create_dir(&other).unwrap();
    desk.connect(&notes);
    let away = notes.with_file_name("Увезли");
    std::fs::rename(&notes, &away).unwrap();
    let paths = [&notes, &other].map(|path| path.to_string_lossy().into_owned());
    // Another one can be connected all the same.
    desk.core.set_sources(&desk.project, &paths).unwrap();
    let known = desk.core.context(Some(&desk.project)).await.unwrap();
    assert_eq!(known.iter().map(|folder| folder.access).collect::<Vec<_>>(), [Access::Gone, Access::There]);
    let chat = desk.chat(&["codex/own"]);
    assert!(desk.heard(&chat, "что слышал").await.contains("(not there at the moment)"));
    std::fs::rename(&away, &notes).unwrap();
    let known = desk.core.context(None).await.unwrap();
    assert_eq!((known[0].access, known[0].notes, known[1].notes), (Access::There, 2, 0));
    assert!(known[0].changed.is_some() && known[0].read.is_none());
}

#[test(flavor = "multi_thread")]
async fn only_folders_that_help_can_be_connected() {
    let desk = Desk::new().await;
    let connect = |path: &str| desk.core.set_sources(&desk.project, &[path.to_owned()]).err().map(|e| e.to_string());
    let home = std::env::home_dir().unwrap();
    for (path, says) in [
        (desk.folder.to_str().unwrap(), "самого проекта"),
        (desk.data.to_str().unwrap(), "подключить нельзя"),
        (home.to_str().unwrap(), "домашняя папка"),
        ("/", "нельзя"),
        ("/nowhere", "нет"),
    ] {
        let problem = connect(path).unwrap_or_else(|| panic!("{path} was taken"));
        assert!(problem.contains(says), "{path}: {problem}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_chat_opens_what_lies_in_a_folder_that_its_project_knows() {
    let desk = Desk::new().await;
    let notes = desk.notes();
    let chat = desk.chat(&["claude/own"]);
    let knows = async |path: &std::path::Path| desk.core.paper(&chat.id, path.to_str().unwrap()).await.is_ok();
    assert!(!knows(&notes.join("План.md")).await, "nobody has connected it yet");
    desk.core.set_shared_sources(&[notes.to_string_lossy().into_owned()]).unwrap();
    std::fs::write(desk.folder.join("a.txt"), "").unwrap();
    std::os::unix::fs::symlink("/etc", notes.join("elsewhere")).unwrap();
    assert!(knows(&notes.join("План.md")).await && knows(&desk.folder.join("a.txt")).await);
    assert!(!knows(&notes.join("elsewhere/hosts")).await, "a link leads out");
    assert!(!knows(&notes.join("../Мой проект/../data")).await && !knows(&notes.join("нет такой.md")).await);
    desk.core.set_unwanted(&desk.project, &[notes.to_string_lossy().into_owned()]).unwrap();
    assert!(!knows(&notes.join("План.md")).await);
}

#[test(flavor = "multi_thread")]
async fn the_plan_beside_the_calls_is_the_plan_of_the_overview() {
    let mut desk = Desk::new().await;
    desk.connect(&desk.notes());
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("the account", |push| match push {
        Push::Account { account } if account.status == AccountStatus::Ready => Some(()),
        _ => None,
    })
    .await;
    let chat = desk.chat(&["claude/own"]);
    desk.heard(&chat, "Почини вход").await;
    desk.core.make_digest(&desk.project, true).unwrap();
    let title = desk
        .until("an overview", |push| match push {
            Push::Digest { digest, .. } if !digest.making => digest.plan.as_ref().map(|plan| plan.title.clone()),
            _ => None,
        })
        .await;
    assert_eq!(title, "Из заметок");
}
