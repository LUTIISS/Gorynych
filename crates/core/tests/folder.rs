//! The folder of a project as a tree: what lies in it, what git says about it, and who has changed a file last.

mod common;

use std::os::unix::fs::symlink;
use std::path::Path;
use std::process::Command;

use common::Desk;
use gorynych_core::folder::{Folders, Item, State};
use gorynych_core::model::{Body, Chat};
use serde_json::json;
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

impl Desk {
    fn put(&self, way: &str, words: &str) {
        let path = self.folder.join(way);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, words).unwrap();
    }

    /// A project with a history, in which something has happened since the last commit.
    fn repository(&self) {
        for way in ["src/app.ts", "src/old.ts", "src/parts/10.ts", "src/parts/9.ts", "docs/план.md"] {
            self.put(way, "1");
        }
        self.put(".gitignore", "node_modules/\n*.log\n");
        git(&self.folder, &["init", "-q", "-b", "main"]);
        git(&self.folder, &["add", "-A"]);
        git(&self.folder, &["commit", "-q", "-m", "Первый шаг"]);
    }

    /// Asked until git has answered.
    async fn tree(&self, at: Option<&str>, open: &[&str]) -> Folders {
        self.tree_of(&self.project, at, open).await
    }

    async fn tree_of(&self, project: &str, at: Option<&str>, open: &[&str]) -> Folders {
        let open: Vec<String> = open.iter().map(|way| (*way).to_owned()).collect();
        loop {
            let folders = self.core.folders(project, at, &open, None).await.unwrap();
            if !folders.waits {
                return folders;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    }

    /// An agent has changed a file. `way` is as programs say it: from the folder of the chat.
    fn edit(&self, chat: &Chat, member: usize, way: &str) {
        self.write_down(chat, Some(&chat.members[member].id), way, false);
    }

    /// Without a member it was the person.
    fn write_down(&self, chat: &Chat, member: Option<&str>, way: &str, failed: bool) {
        let db = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        let (id, name) = ("t".into(), "Правка".into());
        let body = Body::Tool { id, name, title: way.into(), about: None, whole: None, detail: None, failed };
        let body = serde_json::to_string(&body).unwrap();
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, '2026-12-24T10:00:00Z', 'tool', ?)",
            rusqlite::params![chat.id, member, body],
        )
        .unwrap();
    }
}

fn names(folders: &Folders, way: &str) -> Vec<String> {
    folders.folders.as_ref().unwrap()[way].items.iter().map(|item| item.name.clone()).collect()
}

fn item<'a>(folders: &'a Folders, way: &str, name: &str) -> &'a Item {
    let all = &folders.folders.as_ref().unwrap()[way].items;
    all.iter().find(|item| item.name == name).unwrap_or_else(|| panic!("{name} in {all:?}"))
}

#[test(flavor = "multi_thread")]
async fn a_tree_opens_folder_by_folder_and_says_what_is_not_as_it_was() {
    let desk = Desk::new().await;
    desk.repository();
    let calm = desk.tree(None, &["src/parts"]).await;
    assert_eq!(calm.changed, Some(0));
    assert_eq!(names(&calm, ""), ["docs", "src", ".gitignore"], "folders first, and nothing of git itself");
    assert_eq!(names(&calm, "src/parts"), ["9.ts", "10.ts"], "as people count");
    assert!(!calm.folders.unwrap().contains_key("src"), "nobody has opened it");

    desk.put("src/app.ts", "2");
    std::fs::remove_file(desk.folder.join("src/old.ts")).unwrap();
    desk.put("docs/Новый файл.md", "1");
    desk.put(".env", "TOKEN=1");
    desk.put("node_modules/x/index.js", "1");
    tokio::time::sleep(std::time::Duration::from_millis(1300)).await;
    let now = desk.tree(None, &["src", "docs", "node_modules", "node_modules/x"]).await;
    assert_eq!(now.changed, Some(4));
    assert_eq!((item(&now, "", "src").holds, item(&now, "", "docs").holds), (2, 1));
    assert_eq!(item(&now, "src", "app.ts").state, Some(State::Changed));
    let gone = item(&now, "src", "old.ts");
    assert_eq!((gone.state, gone.size), (Some(State::Gone), None), "it is seen although it is gone");
    assert_eq!(item(&now, "docs", "Новый файл.md").state, Some(State::New));
    let key = item(&now, "", ".env");
    assert_eq!((key.secret, key.state), (true, Some(State::New)));
    // What git leaves out is quiet, all the way down.
    assert!(item(&now, "", "node_modules").quiet && item(&now, "node_modules/x", "index.js").quiet);
    assert!(!item(&now, "", "src").quiet);
}

#[test(flavor = "multi_thread")]
async fn a_project_that_is_only_a_part_of_a_repository_has_its_own_colours() {
    let desk = Desk::new().await;
    desk.repository();
    desk.put("src/app.ts", "2");
    desk.put("src/parts/11.ts", "1");
    desk.put("docs/план.md", "2");
    let part = desk.core.add_project(desk.folder.join("src").to_str().unwrap()).unwrap().id;
    let tree = desk.tree_of(&part, None, &["parts"]).await;
    assert_eq!((item(&tree, "", "app.ts").state, tree.changed), (Some(State::Changed), Some(2)));
    assert_eq!((item(&tree, "parts", "11.ts").state, item(&tree, "", "parts").holds), (Some(State::New), 1));
    let found = desk.core.find_files(&part, None, "11").await.unwrap();
    assert_eq!((found.files[0].way.as_str(), found.files[0].state), ("parts/11.ts", Some(State::New)));
}

#[test(flavor = "multi_thread")]
async fn no_folder_outside_is_opened_whatever_way_leads_there() {
    let desk = Desk::new().await;
    let beside = desk.folder.with_file_name("Личное");
    std::fs::create_dir(&beside).unwrap();
    std::fs::write(beside.join("дневник.md"), "1").unwrap();
    symlink(&beside, desk.folder.join("ссылка")).unwrap();
    desk.put("a/b.md", "1");
    let tree = desk.tree(None, &["ссылка", "../Личное", "a/../../Личное", beside.to_str().unwrap(), "a", "нет"]).await;
    let open: Vec<_> = tree.folders.as_ref().unwrap().keys().cloned().collect();
    assert_eq!(open, ["", "a"]);
    // Only the project and its working copies are trees.
    let elsewhere = beside.to_str();
    assert!(desk.core.folders(&desk.project, elsewhere, &[], None).await.is_err());
    assert!(desk.core.find_files(&desk.project, elsewhere, "дневник").await.is_err());
}

#[test(flavor = "multi_thread")]
async fn a_page_that_has_the_tree_already_is_told_nothing_twice() {
    let desk = Desk::new().await;
    desk.put("a.md", "1");
    let first = desk.tree(None, &[]).await;
    assert_eq!(first.changed, None, "no git looks after it");
    let again = desk.core.folders(&desk.project, None, &[], Some(&first.version)).await.unwrap();
    assert_eq!((again.folders, &again.version), (None, &first.version));
    desk.put("b.md", "1");
    let news = desk.core.folders(&desk.project, None, &[], Some(&first.version)).await.unwrap();
    assert_eq!(names(&news, ""), ["a.md", "b.md"]);
}

#[test(flavor = "multi_thread")]
async fn whoever_has_changed_a_file_last_stands_beside_it() {
    let desk = Desk::new().await;
    desk.repository();
    let (claude, codex) = (desk.chat(&["claude/own"]), desk.chat(&["codex/own"]));
    desk.edit(&claude, 0, "src/app.ts, docs/план.md");
    desk.edit(&codex, 0, "src/app.ts");
    // It has only tried to.
    desk.write_down(&claude, Some(&claude.members[0].id), "src/app.ts", true);
    let tree = desk.tree(None, &["src", "docs"]).await;
    let by = |tree: &Folders, way: &str, name: &str| item(tree, way, name).by.as_ref().map(|by| by.chat_id.clone());
    assert_eq!(by(&tree, "src", "app.ts"), Some(codex.id.clone()));
    assert_eq!(by(&tree, "docs", "план.md"), Some(claude.id.clone()));
    assert_eq!(by(&tree, "src", "old.ts"), None);
    // The person has gone on with it by hand, so it is the work of an agent no more, until one goes on with it again.
    desk.write_down(&codex, None, "docs/план.md", false);
    assert_eq!(by(&desk.tree(None, &["docs"]).await, "docs", "план.md"), None);
    desk.edit(&codex, 0, "docs/план.md");
    assert_eq!(by(&desk.tree(None, &["docs"]).await, "docs", "план.md"), Some(codex.id.clone()));

    // In a working copy it is another file, although its way is the same.
    let copy = desk.core.add_tree(&desk.project, "feature/one").await.unwrap();
    let there = desk.tree(Some(&copy.path), &["src"]).await;
    assert_eq!((by(&there, "src", "app.ts"), there.at.as_str()), (None, copy.path.as_str()));
    let member = common::member("claude/own");
    let chat = desk.core.create_chat_in(&desk.project, Some(&copy.path), &[member], None, &[]).unwrap();
    desk.edit(&chat, 0, "src/app.ts");
    desk.put("src/app.ts", "2");
    assert_eq!(by(&desk.tree(Some(&copy.path), &["src"]).await, "src", "app.ts"), Some(chat.id.clone()));
    assert_eq!(by(&desk.tree(None, &["src"]).await, "src", "app.ts"), Some(codex.id.clone()));

    // What a chat has done before it moved was done in the other folder.
    desk.edit(&chat, 0, "src/old.ts");
    desk.core.move_chat(&chat.id, &desk.project, None).await.unwrap();
    desk.edit(&chat, 0, "docs/план.md");
    let tree = desk.tree(None, &["src", "docs"]).await;
    assert_eq!((by(&tree, "src", "old.ts"), by(&tree, "docs", "план.md")), (None, Some(chat.id.clone())));
    assert_eq!(by(&desk.tree(Some(&copy.path), &["src"]).await, "src", "old.ts"), Some(chat.id));
}

#[test(flavor = "multi_thread")]
async fn a_name_is_found_in_the_whole_folder_and_what_is_left_out_is_not() {
    let desk = Desk::new().await;
    desk.repository();
    desk.put("src/app-bar.tsx", "1");
    desk.put("node_modules/app.ts", "1");
    let find = async |words: &str| {
        let finds = desk.core.find_files(&desk.project, None, words).await.unwrap();
        finds.files.into_iter().map(|file| (file.way, file.state)).collect::<Vec<_>>()
    };
    assert_eq!(find("APP").await, [("src/app.ts".to_owned(), None), ("src/app-bar.tsx".to_owned(), Some(State::New))]);
    assert_eq!(find("план docs").await[0].0, "docs/план.md");
    assert_eq!((find("нет такого").await.len(), find("  ").await.len()), (0, 0));

    // Without git as well.
    let other = desk.folder.with_file_name("Без git");
    std::fs::create_dir_all(other.join("Черновики/node_modules")).unwrap();
    std::fs::write(other.join("Черновики/Отчёт.md"), "1").unwrap();
    std::fs::write(other.join("Черновики/node_modules/Отчёт.js"), "1").unwrap();
    let project = desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    let finds = desk.core.find_files(&project, None, "отчет").await.unwrap();
    assert_eq!(finds.files.iter().map(|file| file.way.as_str()).collect::<Vec<_>>(), ["Черновики/Отчёт.md"]);
}

#[test(flavor = "multi_thread")]
async fn what_nobody_has_committed_is_one_list_and_the_latest_work_of_agents_comes_first() {
    let desk = Desk::new().await;
    desk.repository();
    let chat = desk.chat(&["claude/own"]);
    for way in ["a.md", "src/app.ts"] {
        desk.put(way, "2");
    }
    git(&desk.folder, &["mv", "docs/план.md", "docs/план работ.md"]);
    desk.edit(&chat, 0, "src/app.ts");
    let changed = desk.core.changed_files(&desk.project, None).await.unwrap();
    let seen: Vec<_> = changed.files.iter().map(|file| json!([file.way, file.state, file.from])).collect();
    assert_eq!(
        seen,
        [
            json!(["src/app.ts", "changed", null]),
            json!(["a.md", "new", null]),
            json!(["docs/план работ.md", "moved", "docs/план.md"]),
        ]
    );
    assert_eq!(changed.files[0].by.as_ref().unwrap().member_id, chat.members[0].id);
}
