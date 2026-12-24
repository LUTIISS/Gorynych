//! What a project looks like from above: working copies, tasks with everything that belongs to them, notes, the overview.

mod common;

use std::path::Path;
use std::process::Command;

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

    /// Answers of the program `gh`, which pretends.
    fn github(&self, issues: &str, pulls: &str) {
        std::fs::create_dir_all(self.folder.join(".gh")).unwrap();
        std::fs::write(self.folder.join(".gh/issue.json"), issues).unwrap();
        std::fs::write(self.folder.join(".gh/pr.json"), pulls).unwrap();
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
    let problem = desk.core.drop_tree(&desk.project, &tree.path).await.unwrap_err().to_string();
    assert!(problem.contains("нет ни в одном коммите"), "{problem}");
    std::fs::remove_file(Path::new(&tree.path).join("new.txt")).unwrap();
    assert!(
        desk.core.drop_tree(&desk.project, desk.folder.to_str().unwrap()).await.is_err(),
        "never the project itself"
    );
    desk.core.drop_tree(&desk.project, &tree.path).await.unwrap();
    assert!(!Path::new(&tree.path).exists() && desk.folder.join("a.txt").exists());
}

#[test(flavor = "multi_thread")]
async fn a_task_brings_its_branch_its_chat_and_its_calls() {
    let desk = Desk::new().await;
    let without = desk.core.tasks(&desk.project, false).await.unwrap();
    assert!(without.tasks.is_empty() && without.problem.unwrap().contains("нет репозитория на GitHub"));
    desk.repository();
    desk.github(
        r#"[{"number":12,"title":"Обмен контактами участников","url":"https://github.com/a/b/issues/12","labels":[{"name":"ui"}],"assignees":[],"updatedAt":"2026-12-23T10:00:00Z","closedByPullRequestsReferences":[{"number":41}]},
            {"number":7,"title":"Новый логотип","url":"https://github.com/a/b/issues/7","labels":[],"assignees":[],"updatedAt":"2026-12-20T10:00:00Z"}]"#,
        r#"[{"number":41,"title":"Контакты через QR","url":"https://github.com/a/b/pull/41","headRefName":"contacts","isDraft":false,"reviewDecision":"APPROVED","updatedAt":"2026-12-23T11:00:00Z","statusCheckRollup":[{"conclusion":"SUCCESS"}],"closingIssuesReferences":[{"number":12}]}]"#,
    );
    desk.core.set_sources(&desk.project, &[desk.vault()]).unwrap();
    let by_number = desk.core.add_tree(&desk.project, "12-contacts").await.unwrap();
    let by_name = desk.core.add_tree(&desk.project, "contacts").await.unwrap();
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], Some("Возьми #12 и сделай")).unwrap();
    desk.core.create_chat(&desk.project, &[member("claude/own")], Some("Возьми #123")).unwrap();
    // Asked a moment ago and without answers then; now it is asked anew.
    let known = desk.core.tasks(&desk.project, true).await.unwrap();
    assert_eq!(known.problem, None);
    let [contacts, logo, pull] = known.tasks.as_slice() else { panic!("{known:?}") };
    assert_eq!((&contacts.trees, &contacts.with), (&vec![by_number.path], &vec![41]));
    assert_eq!(contacts.chats, [chat.id]);
    assert_eq!(contacts.notes.iter().map(|note| note.name.as_str()).collect::<Vec<_>>(), ["2026-12-22 Команда"]);
    assert_eq!(logo.notes.iter().map(|note| note.name.as_str()).collect::<Vec<_>>(), ["Идеи"], "by its number");
    assert_eq!((pull.trees.as_slice(), pull.review.as_deref()), (&[by_name.path][..], Some("APPROVED")));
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

#[test(flavor = "multi_thread")]
async fn limits_leave_a_line_behind_them() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "лимит");
    desk.turns(&[&chat.members[0].id]).await;
    let spent = desk.core.spent(7).unwrap();
    assert!(spent.iter().any(|one| one.account_id == "claude/own" && !one.points.is_empty()), "{spent:?}");
}
