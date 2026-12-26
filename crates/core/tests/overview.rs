//! What a project looks like from above: working copies, tasks with everything that belongs to them, notes, the overview.

mod common;

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use common::{Desk, member};
use gorynych_core::digest::{Change, Digest, List};
use gorynych_core::model::*;
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

impl Desk {
    fn repository(&self) {
        git(&self.folder, &["init", "-q", "-b", "main"]);
        std::fs::write(self.folder.join("a.txt"), "one").unwrap();
        git(&self.folder, &["add", "-A"]);
        git(&self.folder, &["commit", "-q", "-m", "Первый шаг"]);
    }

    fn vault(&self) -> String {
        let vault = self.folder.with_file_name("Хранилище");
        std::fs::create_dir_all(vault.join("Созвоны")).unwrap();
        let call = "Решили: обмен контактами делаем через QR. Срок до пятницы.";
        std::fs::write(vault.join("Созвоны/2026-12-22 Команда.md"), call).unwrap();
        std::fs::write(vault.join("Идеи.md"), "Про задачу #7 вспомнить после праздников").unwrap();
        vault.to_string_lossy().into_owned()
    }

    /// The next one that is written to its end.
    async fn overview(&mut self) -> Digest {
        let mut making = false;
        self.until("an overview", |push| match push {
            Push::Digest { digest, .. } if digest.making => {
                making = true;
                None
            }
            Push::Digest { digest, .. } => making.then(|| digest.clone()),
            _ => None,
        })
        .await
    }
}

#[test(flavor = "multi_thread")]
async fn agents_work_in_a_copy_of_the_project_and_it_goes_when_it_is_clean() {
    let mut desk = Desk::new().await;
    assert!(desk.core.trees(&desk.project).await.unwrap().is_empty(), "no repository, nothing to show");
    desk.repository();
    assert!(desk.core.add_tree(&desk.project, "--force").await.is_err());
    assert!(desk.core.add_tree(&desk.project, "a..b").await.is_err());
    let tree = desk.core.add_tree(&desk.project, "feature/12-вход").await.unwrap();
    assert!(tree.path.ends_with("Мой проект-trees/feature-12-вход"), "{}", tree.path);
    let trees = desk.core.trees(&desk.project).await.unwrap();
    assert_eq!(
        trees.iter().map(|tree| tree.branch.as_deref().unwrap()).collect::<Vec<_>>(),
        ["main", "feature/12-вход"]
    );
    assert_eq!((trees[0].main, trees[0].subject.as_str(), trees[1].changed), (true, "Первый шаг", 0));

    let is_tree = desk.core.is_tree(&desk.project, &tree.path).await.unwrap();
    assert!(desk.core.is_tree(&desk.project, "/tmp").await.is_err());
    assert_eq!(desk.core.is_tree(&desk.project, desk.folder.to_str().unwrap()).await.unwrap(), None);
    let chat = desk.core.create_chat_in(&desk.project, is_tree.as_deref(), &[member("claude/own")], None, &[]).unwrap();
    assert_eq!(chat.folder.as_deref(), Some(tree.path.as_str()));
    desk.say(&chat, "среда");
    desk.turns(&[&chat.members[0].id]).await;
    let said = desk.said(&chat, &chat.members[0].id).pop().unwrap();
    assert!(said.contains(&format!("папка={}", tree.path)), "{said}");

    std::fs::write(Path::new(&tree.path).join("new.txt"), "x").unwrap();
    let problem = desk.core.drop_tree(&desk.project, &tree.path, &[]).await.unwrap_err().to_string();
    assert!(problem.contains("нет ни в одном коммите"), "{problem}");
    std::fs::remove_file(Path::new(&tree.path).join("new.txt")).unwrap();
    assert!(
        desk.core.drop_tree(&desk.project, desk.folder.to_str().unwrap(), &[]).await.is_err(),
        "never the project itself"
    );
    desk.core.drop_tree(&desk.project, &tree.path, &[]).await.unwrap();
    assert!(!Path::new(&tree.path).exists() && desk.folder.join("a.txt").exists());
}

#[test(flavor = "multi_thread")]
async fn notes_are_found_and_agents_know_where_they_lie() {
    let mut desk = Desk::new().await;
    let vault = desk.vault();
    assert!(desk.core.set_sources(&desk.project, &["/nowhere".into()]).is_err());
    assert!(desk.core.set_sources(&desk.project, &[desk.data.to_string_lossy().into_owned()]).is_err());
    desk.core.set_sources(&desk.project, std::slice::from_ref(&vault)).unwrap();
    assert_eq!(desk.core.state().unwrap().projects[0].sources.join(""), vault);
    let names = async |asked: &str| -> Vec<String> {
        desk.core.notes(&desk.project, asked).await.unwrap().into_iter().map(|note| note.name).collect()
    };
    assert_eq!(names("").await.len(), 2);
    assert_eq!(names("КОНТАКТ qr").await, ["2026-12-22 Команда"]);
    let note = desk.core.notes(&desk.project, "контакт").await.unwrap().remove(0);
    let [from, to] = note.marks[0];
    let marked: Vec<u16> = note.text.encode_utf16().skip(from).take(to - from).collect();
    assert_eq!(String::from_utf16(&marked).unwrap().to_lowercase(), "контакт");
    assert!(desk.core.is_note(&desk.project, &note.path).await.is_ok());
    assert!(desk.core.is_note(&desk.project, "/etc/hosts").await.is_err());
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    for told in [true, false] {
        desk.say(&chat, "что слышал");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap().contains(&vault), told, "once is enough");
    }
    desk.say(&chat, "среда");
    desk.turns(&[&id]).await;
    assert!(desk.said(&chat, &id).pop().unwrap().contains(&format!("--add-dir {vault}")));
}

#[test(flavor = "multi_thread")]
async fn the_overview_is_written_from_what_has_happened_and_the_person_has_the_last_word() {
    let mut desk = Desk::new().await;
    let project = desk.project.clone();
    desk.repository();
    std::fs::write(desk.folder.join("PLAN.md"), "1. Вход\n2. Оплата").unwrap();
    desk.core.set_sources(&project, &[desk.vault()]).unwrap();
    // Nobody is signed in as far as the core knows: it says so in words.
    desk.core.make_digest(&project, false).unwrap();
    assert!(desk.overview().await.problem.unwrap().contains("Некому написать"));
    desk.core.refresh_account("claude/own").unwrap();
    desk.until("the account", |push| match push {
        Push::Account { account } if account.status == AccountStatus::Ready => Some(()),
        _ => None,
    })
    .await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Почини вход");
    desk.turns(&[&chat.members[0].id]).await;
    let line = Change::Add { list: List::Next, text: "Позвонить в банк".into() };
    desk.core.change_digest(&project, line).unwrap();
    assert!(desk.core.make_digest(&project, true).unwrap().making, "something has happened");
    let digest = desk.overview().await;
    assert_eq!(digest.problem, None);
    assert_eq!(
        (digest.lately[0].text.as_str(), digest.lately[0].chat.as_deref()),
        ("Вход починен", Some(chat.id.as_str()))
    );
    assert_eq!(digest.plan.as_ref().unwrap().percent, 50);
    let next: Vec<&str> = digest.next.iter().map(|item| item.text.as_str()).collect();
    assert_eq!(
        next,
        ["Позвонить в банк", "Показано: [true, true, true, true, true]"],
        "everything was shown to the model"
    );
    assert!(!desk.core.make_digest(&project, true).unwrap().making, "nothing new, and it is fresh");
    let ticked = Change::Change { id: digest.next[0].id.clone(), text: None, done: Some(true) };
    assert!(desk.core.change_digest(&project, ticked).unwrap().next[0].done);
    // Nothing of the question stays among the chats or the conversations of the program.
    assert_eq!(desk.core.state().unwrap().chats.len(), 1);
    desk.restart();
    assert!(desk.core.digest(&project).unwrap().next[0].done);
}

/// It is read by whoever opens the other end, and until then the reader is held. There is one thread here, for everybody.
#[test]
async fn a_plan_on_a_drive_that_sleeps_holds_nobody_up_but_the_overview() {
    let desk = Desk::new().await;
    let plan = desk.folder.join("PLAN.md");
    assert!(Command::new("/usr/bin/mkfifo").arg(&plan).status().unwrap().success());
    desk.core.make_digest(&desk.project, false).unwrap();
    let wakes_up = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        std::fs::write(&plan, "# План").unwrap();
    });
    let mut longest = Duration::ZERO;
    while !wakes_up.is_finished() {
        let began = std::time::Instant::now();
        tokio::time::sleep(Duration::from_millis(10)).await;
        longest = longest.max(began.elapsed());
    }
    assert!(longest < Duration::from_millis(1500), "every page has waited for this drive: {longest:?}");
}

/// On one thread, so that nobody writes before the table has become as it is here for a moment: one that cannot be read.
#[test]
async fn what_the_person_has_written_down_does_not_go_with_an_overview_that_came_to_nothing() {
    let desk = Desk::new().await;
    let line = Change::Add { list: List::Remember, text: "Позвонить в банк".into() };
    desk.core.change_digest(&desk.project, line).unwrap();
    desk.core.make_digest(&desk.project, false).unwrap();
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let becomes = |kind: &str| disk.execute(&format!("UPDATE digest SET body = CAST(body AS {kind})"), []).unwrap();
    becomes("BLOB");
    tokio::time::sleep(Duration::from_millis(50)).await;
    becomes("TEXT");
    let digest = desk.core.digest(&desk.project).unwrap();
    let kept: Vec<&str> = digest.remember.iter().map(|item| item.text.as_str()).collect();
    assert_eq!((digest.making, kept), (false, vec!["Позвонить в банк"]));
}

#[test(flavor = "multi_thread")]
async fn limits_leave_a_line_behind_them() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "лимит");
    desk.turns(&[&chat.members[0].id]).await;
    let spent = desk.core.spent(7).unwrap();
    assert!(spent.iter().any(|one| one.account_id == "claude/own" && !one.points.is_empty()), "{spent:?}");
}
