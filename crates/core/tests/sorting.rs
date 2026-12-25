//! A project that is a whole home folder with a dozen different things in it: each chat finds the one that it is about.

mod common;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use common::{Desk, member};
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::model::{Body, Chat};
use gorynych_core::sorting::{Move, Sorting};
use gorynych_core::{Core, Paths};
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

fn write(file: &Path) {
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, "1").unwrap();
}

/// A repository with a file in it.
fn thing(folder: PathBuf) -> PathBuf {
    write(&folder.join("src/app.ts"));
    git(&folder, &["init", "-q", "-b", "main"]);
    git(&folder, &["add", "-A"]);
    git(&folder, &["commit", "-q", "-m", "Первый шаг"]);
    folder
}

/// Something that an agent has done in a chat. Without a name the person has said it. Each a minute after the one before.
fn deed(data: &Path, chat: &Chat, name: &str, about: &str) {
    let tool = |name: &str, failed: bool| Body::Tool {
        id: "t".into(),
        name: name.into(),
        title: about.into(),
        about: None,
        whole: None,
        detail: Some("вывод".into()),
        failed,
    };
    let (kind, body) = match name {
        "" => {
            let (text, to) = (about.into(), vec![]);
            ("user", Body::User { text, to, files: vec![], repeated: false, offered: false })
        }
        "Сорвалось" => ("tool", tool("Правка", true)),
        _ => ("tool", tool(name, false)),
    };
    let db = rusqlite::Connection::open(data.join("gorynych.db")).unwrap();
    let count: i64 = db.query_row("SELECT count(*) FROM event", [], |row| row.get(0)).unwrap();
    let at = format!("2030-01-01T{:02}:{:02}:00Z", count / 60, count % 60);
    let body = serde_json::to_string(&body).unwrap();
    let sql = "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)";
    db.execute(sql, rusqlite::params![chat.id, chat.members[0].id, at, kind, body]).unwrap();
    db.execute("UPDATE chat SET updated = ? WHERE id = ?", [&at, &chat.id]).unwrap();
}

async fn sorting(core: &Arc<Core>, project: &str) -> Option<Sorting> {
    core.sorting().await.unwrap().into_iter().find(|one| one.project_id == project)
}

/// Every place by its name, whether it is a project already, and how many chats belong there.
fn places(sorting: &Sorting) -> Vec<(&str, bool, usize)> {
    sorting.places.iter().map(|place| (place.name.as_str(), place.project_id.is_some(), place.chats.len())).collect()
}

fn to(chat: &Chat, path: &Path) -> Move {
    Move { chat_id: chat.id.clone(), path: Some(path.to_str().unwrap().into()), ..Move::default() }
}

fn now(core: &Core, chat: &Chat) -> Chat {
    core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap()
}

/// The folder of the project in which a chat is.
fn home_of(core: &Core, chat: &Chat) -> String {
    let project = now(core, chat).project_id;
    core.state().unwrap().projects.into_iter().find(|one| one.id == project).unwrap().path
}

#[test(flavor = "multi_thread")]
async fn every_chat_finds_the_folder_in_which_its_agents_have_really_worked() {
    let desk = Desk::new().await;
    let site = thing(desk.folder.join("github/site"));
    let shop = thing(desk.folder.join("Проекты/магазин"));
    // No git looks after this one, and it says by a file that it is a thing of its own.
    write(&desk.folder.join("Документы/книга/README.md"));
    write(&desk.folder.join("Документы/книга/главы/1.md"));
    write(&desk.folder.join("Документы/заметка.md"));
    // Somebody else's code inside of a repository is a part of it, and a repository inside of a folder with a note is not.
    thing(site.join("vendor/lib"));
    thing(desk.folder.join("Документы/книга/код/печать"));
    let copy = desk.folder.join("github/site-trees/one");
    git(&site, &["worktree", "add", "-q", "-b", "one", copy.to_str().unwrap()]);
    let known = desk.core.add_project(shop.to_str().unwrap()).unwrap().id;

    let chats: Vec<Chat> = (0..11).map(|_| desk.chat(&["claude/own"])).collect();
    let [edits, reads, book, print, inside, both, none, once, asked, failed, away] = &chats[..] else { unreachable!() };
    let deed = |chat: &Chat, name: &str, about: &str| deed(&desk.data, chat, name, about);
    deed(edits, "Правка", "github/site/src/app.ts, github/site/src/new.ts, github/site/vendor/lib/src/app.ts");
    deed(edits, "Правка", "Документы/заметка.md");
    deed(edits, "Чтение", site.join("src/app.ts").to_str().unwrap());
    deed(edits, "Чтение", site.join("package.json").to_str().unwrap());
    deed(reads, "Чтение", shop.join("src/app.ts").to_str().unwrap());
    deed(reads, "Команда", &format!("cd \"{}\" && npm test", shop.display()));
    deed(reads, "Command", &format!("ls \"{}/src\"", shop.display()));
    deed(book, "Новый файл", "Документы/книга/главы/2.md");
    deed(print, "Новый файл", "Документы/книга/код/печать/src/b.ts");
    deed(inside, "Edit", copy.join("src/app.ts").to_str().unwrap());
    deed(both, "Правка", "github/site/src/app.ts, github/site/src/new.ts");
    deed(both, "Правка", "Проекты/магазин/src/app.ts, Проекты/магазин/src/new.ts");
    deed(none, "Правка", "Документы/заметка.md");
    deed(once, "Команда", &format!("ls \"{}\"", site.display()));
    deed(asked, "", &format!("Посмотри {} и скажи, что в {}/src/app.ts", site.display(), site.display()));
    deed(failed, "Сорвалось", "github/site/src/app.ts");
    deed(away, "Правка", "github/site/src/app.ts");
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.execute("UPDATE chat SET archived = 1 WHERE id = ?", [&away.id]).unwrap();

    let found = sorting(&desk.core, &desk.project).await.unwrap();
    assert_eq!(places(&found), [("site", false, 3), ("книга", false, 1), ("магазин", true, 1), ("печать", false, 1)]);
    let ids = |place: usize| -> Vec<&String> { found.places[place].chats.iter().map(|chat| &chat.chat_id).collect() };
    assert_eq!(ids(0), [&asked.id, &inside.id, &edits.id], "the latest first");
    assert_eq!((ids(1), ids(2), ids(3)), (vec![&book.id], vec![&reads.id], vec![&print.id]));
    assert_eq!(found.places[0].path, site.to_str().unwrap());
    assert_eq!(found.places[2].project_id.as_ref(), Some(&known));
    let reason = |place: usize, chat: usize| {
        let one = &found.places[place].chats[chat];
        (one.written, one.read, one.folder.as_deref())
    };
    assert_eq!(reason(0, 0), (0, 0, None), "the person has named it");
    assert_eq!(reason(0, 1), (1, 0, copy.to_str()), "it goes to the project and stays in its copy");
    assert_eq!(reason(0, 2), (3, 0, None), "a file is told once, and one that is not there was not read");
    assert_eq!(reason(2, 0), (0, 1, None));

    let stays: Vec<(&String, String)> = found.stays.iter().map(|stay| (&stay.chat_id, stay.among.join(", "))).collect();
    let expected = [(once, "site"), (none, ""), (both, "site, магазин"), (failed, "")];
    for (chat, among) in expected {
        assert!(stays.contains(&(&chat.id, among.to_owned())), "{among:?} is not in {stays:?}");
    }
    assert_eq!(stays.len(), expected.len());

    // A chat that has found its place is not told of any more, and a project that is one thing is not there at all.
    desk.core.move_chats(&[to(edits, &site)]).await.unwrap();
    let all = desk.core.sorting().await.unwrap();
    assert_eq!(all.iter().map(|one| &one.project_id).collect::<Vec<_>>(), [&desk.project]);
    assert_eq!(places(&all[0])[0], ("site", true, 2));
}

#[test(flavor = "multi_thread")]
async fn a_folder_full_of_things_is_none_itself() {
    let desk = Desk::new().await;
    let home = desk.folder.join("Дом");
    let data = desk.folder.join("Данные");
    // Dotfiles in git, and what a careless `npm init` has left there.
    write(&home.join("package.json"));
    git(&home, &["init", "-q"]);
    let paths = Paths { home: home.clone(), ..Paths::new(data.clone()) };
    let core = Core::open(&paths).unwrap();
    let project = core.add_project(home.to_str().unwrap()).unwrap().id;
    let chat = |name: &str, about: &str| {
        let chat = core.create_chat(&project, &[member("claude/own")], None).unwrap();
        deed(&data, &chat, name, about);
        chat
    };
    // Rules for all of them lie over the repositories, and a note over everything on the desktop.
    let site = thing(home.join("Projects/site"));
    write(&home.join("Projects/CLAUDE.md"));
    write(&home.join("Projects/draft/a.txt"));
    write(&home.join("Desktop/README.md"));
    write(&home.join("Desktop/index.html"));
    write(&home.join("Desktop/смета/README.md"));
    write(&home.join(".config/tool/README.md"));
    write(&home.join("Library/tool/README.md"));
    chat("Правка", "Projects/site/src/app.ts");
    chat("Правка", "Projects/draft/a.txt");
    chat("Правка", "Desktop/a.txt");
    chat("Правка", "Desktop/смета/1.txt");
    chat("Правка", ".config/tool/a.txt");
    chat("Правка", "Library/tool/a.txt");
    // What a program has put away for a while says nothing, and a copy that it keeps among its own things is still a copy.
    write(&home.join("Library/Caches/work/a.txt"));
    let passing = chat("Правка", "Library/Caches/work/a.txt");
    deed(&data, &passing, "Правка", "Projects/site/src/app.ts");
    let half = chat("Правка", ".config/tool/a.txt");
    deed(&data, &half, "Правка", "Projects/site/src/app.ts");
    let kept = home.join(".codex/worktrees/7/site");
    git(&site, &["worktree", "add", "-q", "-b", "seven", kept.to_str().unwrap()]);
    let copied = chat("Правка", kept.join("src/app.ts").to_str().unwrap());
    // A folder that is gone was a part of whatever is left around it, and a copy that is gone says nothing.
    chat("Правка", "Projects/site/src/old/deep/a.ts");
    let gone = chat("Правка", "Projects/site-trees/one/src/app.ts");
    deed(&data, &gone, "Чтение", "Projects/site/src/app.ts, Projects/site/src/b.ts, Projects/site/src/c.ts");

    let found = sorting(&core, &project).await.unwrap();
    assert_eq!(places(&found), [("site", false, 5), ("смета", false, 1)]);
    assert_eq!(found.places[0].path, site.to_str().unwrap());
    let copy = found.places[0].chats.iter().find(|chat| chat.chat_id == copied.id).unwrap();
    assert_eq!(copy.folder.as_deref(), kept.to_str());
    assert_eq!((found.stays.len(), found.stays.iter().filter(|stay| stay.among.is_empty()).count()), (5, 4));

    // A project that the person has made themselves is a thing, whatever lies in it.
    core.add_project(home.join("Projects").to_str().unwrap()).unwrap();
    assert_eq!(places(&sorting(&core, &project).await.unwrap()), [("Projects", true, 6), ("смета", false, 1)]);

    // The desktop is a shelf as well, also with a page of its own.
    let desktop = core.add_project(home.join("Desktop").to_str().unwrap()).unwrap().id;
    let told = core.create_chat(&desktop, &[member("claude/own")], None).unwrap();
    deed(&data, &told, "Правка", home.join("Desktop/смета/1.txt").to_str().unwrap());
    assert_eq!(places(&sorting(&core, &desktop).await.unwrap()), [("смета", false, 1)]);

    // One that is built as a whole is one thing, and so is a part of a repository.
    write(&home.join("whole/package.json"));
    let inner = thing(home.join("whole/parts/one"));
    for (folder, file) in [("whole", inner.join("src/app.ts")), ("Projects/site/src", site.join("src/app.ts"))] {
        let one = core.add_project(home.join(folder).to_str().unwrap()).unwrap().id;
        let chat = core.create_chat(&one, &[member("claude/own")], None).unwrap();
        deed(&data, &chat, "Правка", file.to_str().unwrap());
        assert_eq!(sorting(&core, &one).await, None, "{folder}");
    }
}

#[test(flavor = "multi_thread")]
async fn what_was_looked_at_is_known_until_something_is_said() {
    let desk = Desk::new().await;
    let (site, shop) = (thing(desk.folder.join("site")), thing(desk.folder.join("shop")));
    let (first, second) = (desk.chat(&["codex/own"]), desk.chat(&["codex/own"]));
    deed(&desk.data, &first, "Правка", "site/src/app.ts");
    deed(&desk.data, &second, "Правка", "shop/src/app.ts");
    let seen = async || {
        let found = sorting(&desk.core, &desk.project).await.unwrap();
        places(&found).iter().map(|(name, _, count)| format!("{name} {count}")).collect::<Vec<_>>().join(", ")
    };
    assert_eq!(seen().await, "shop 1, site 1");
    // The drive is not asked again as long as nobody has said anything, or it would never sleep.
    std::fs::rename(&site, desk.folder.join("away")).unwrap();
    write(&desk.folder.join("package.json"));
    assert_eq!(seen().await, "shop 1, site 1");
    // And when somebody has, only this one chat is looked at.
    std::fs::remove_file(desk.folder.join("package.json")).unwrap();
    std::fs::rename(&shop, desk.folder.join("gone")).unwrap();
    deed(&desk.data, &first, "Правка", "away/src/app.ts, away/src/b.ts");
    assert_eq!(seen().await, "away 1, shop 1");
}

#[test(flavor = "multi_thread")]
async fn many_chats_move_at_once_and_all_of_it_can_be_taken_back() {
    let mut desk = Desk::new().await;
    let (site, shop) = (thing(desk.folder.join("github/site")), thing(desk.folder.join("shop")));
    let chats = [desk.chat(&["codex/own"]), desk.chat(&["codex/own"]), desk.chat(&["codex/own"])];
    let [first, second, busy] = &chats;
    // Of all that move at once nobody becomes the latest: nothing was said there.
    let when = |core: &Core, chat: &Chat| now(core, chat).updated_at;
    let before = (when(&desk.core, first), when(&desk.core, second));
    tokio::time::sleep(Duration::from_millis(5)).await;
    desk.say(busy, "медленно 9000");
    let done = desk.core.move_chats(&[to(first, &site), to(second, &shop), to(busy, &site)]).await.unwrap();
    assert_eq!((done.back.len(), done.made.len(), done.stayed.len()), (2, 2, 0));
    assert_eq!(done.waits, [busy.id.as_str()]);
    assert_eq!(home_of(&desk.core, first), site.to_str().unwrap());
    assert_eq!(home_of(&desk.core, second), shop.to_str().unwrap());
    assert_eq!((when(&desk.core, first), when(&desk.core, second)), before);
    assert_eq!(now(&desk.core, busy).project_id, desk.project, "nobody is pushed aside in the middle of an answer");

    // As soon as it is over it follows by itself.
    desk.core.stop(&busy.members[0].id).unwrap();
    desk.turns(&[&busy.members[0].id]).await;
    for _ in 0..200 {
        if now(&desk.core, busy).project_id != desk.project {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(home_of(&desk.core, busy), site.to_str().unwrap());

    let back: Vec<Move> = [first, second, busy]
        .map(|chat| Move { chat_id: chat.id.clone(), project_id: Some(desk.project.clone()), ..Move::default() })
        .to_vec();
    let again = desk.core.move_chats(&back).await.unwrap();
    assert_eq!((again.back.len(), again.made.len(), again.stayed.len()), (3, 0, 0));
    assert!(chats.iter().all(|chat| now(&desk.core, chat).project_id == desk.project));
    // Once more is no move.
    assert_eq!(desk.core.move_chats(&back).await.unwrap(), Default::default());
}

#[test(flavor = "multi_thread")]
async fn what_was_set_for_the_whole_folder_holds_for_the_part_that_becomes_a_project() {
    let desk = Desk::new().await;
    let (site, shop) = (thing(desk.folder.join("site")), thing(desk.folder.join("shop")));
    let calls = desk.folder.with_file_name("Созвоны");
    std::fs::create_dir(&calls).unwrap();
    let line = |finish: Finish| Bounds { finish: Some(finish), ..Bounds::default() };
    desk.core.set_bounds(Place::Project(&desk.project), &line(Finish::Commit)).unwrap();
    desk.core.set_sources(&desk.project, &[calls.to_str().unwrap().into()]).unwrap();
    // The person has said something about this one before, and has taken it out of the list.
    let known = desk.core.add_project(shop.to_str().unwrap()).unwrap().id;
    desk.core.set_bounds(Place::Project(&known), &line(Finish::Files)).unwrap();
    desk.core.remove_project(&known).unwrap();

    let (first, second) = (desk.chat(&["codex/own"]), desk.chat(&["codex/own"]));
    let done = desk.core.move_chats(&[to(&first, &site), to(&second, &shop)]).await.unwrap();
    assert_eq!((done.back.len(), done.made.len()), (2, 2));
    let state = desk.core.state().unwrap();
    let finish_of = |chat: &Chat| state.bounds.projects[&now(&desk.core, chat).project_id].finish;
    assert_eq!((finish_of(&first), finish_of(&second)), (Some(Finish::Commit), Some(Finish::Files)));
    let new = state.projects.iter().find(|one| one.path == site.to_str().unwrap()).unwrap();
    assert_eq!(new.sources, [calls.to_str().unwrap()]);
}

#[test(flavor = "multi_thread")]
async fn one_that_waits_to_go_can_be_told_to_stay() {
    let mut desk = Desk::new().await;
    let site = thing(desk.folder.join("site"));
    let busy = desk.chat(&["codex/own"]);
    desk.say(&busy, "медленно 9000");
    assert_eq!(desk.core.move_chats(&[to(&busy, &site)]).await.unwrap().waits, [busy.id.as_str()]);
    let stay = Move { chat_id: busy.id.clone(), project_id: Some(desk.project.clone()), ..Move::default() };
    assert_eq!(desk.core.move_chats(&[stay]).await.unwrap(), Default::default());
    desk.core.stop(&busy.members[0].id).unwrap();
    desk.turns(&[&busy.members[0].id]).await;
    // Longer than it takes to look again.
    tokio::time::sleep(Duration::from_secs(5)).await;
    assert_eq!(now(&desk.core, &busy).project_id, desk.project);
}

#[test(flavor = "multi_thread")]
async fn one_that_cannot_go_holds_up_nobody_and_no_folder_outside_becomes_a_project() {
    let desk = Desk::new().await;
    let site = thing(desk.folder.join("site"));
    let outside = desk.folder.with_file_name("Чужое");
    std::fs::create_dir(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, desk.folder.join("ссылка")).unwrap();
    let chats: Vec<Chat> = (0..3).map(|_| desk.chat(&["codex/own"])).collect();
    let nowhere =
        Move { chat_id: "нет такого".into(), project_id: Some(desk.project.clone()), ..Move::default() };
    let moves = [nowhere, to(&chats[0], &outside), to(&chats[1], &desk.folder.join("ссылка")), to(&chats[2], &site)];
    let done = desk.core.move_chats(&moves).await.unwrap();
    assert_eq!((done.back.len(), done.stayed.len()), (1, 3));
    for stayed in &done.stayed[1..] {
        assert!(stayed.problem.contains("лежит не в проекте чата"), "{}", stayed.problem);
    }
    assert!(chats[..2].iter().all(|chat| now(&desk.core, chat).project_id == desk.project));
    assert!(desk.core.state().unwrap().projects.iter().all(|one| one.path != outside.to_str().unwrap()));
}
