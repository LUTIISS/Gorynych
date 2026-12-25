//! A chat that has begun in the wrong folder goes to another project, and nobody in it forgets anything.

mod common;

use std::io::Write as _;
use std::path::{Path, PathBuf};

use common::Desk;
use gorynych_core::model::*;
use tokio::test;

impl Desk {
    fn now(&self, chat: &Chat) -> Chat {
        self.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap()
    }
}

/// The folder of a second project, and its id.
fn other_project(desk: &Desk, name: &str) -> (PathBuf, String) {
    let folder = desk.folder.with_file_name(name);
    std::fs::create_dir(&folder).unwrap();
    let id = desk.core.add_project(folder.to_str().unwrap()).unwrap().id;
    (folder, id)
}

/// Where Claude Code keeps the conversations that were begun in a folder. The pretended one looks nowhere else from now on.
fn drawer(desk: &Desk, folder: &Path) -> PathBuf {
    let drawers = desk.data.join("home/.claude/projects");
    let home = PathBuf::from(std::env::var_os("STAND_IN_HOME").unwrap()).join("claude");
    std::fs::create_dir_all(&home).unwrap();
    // The other tests are here at the same moment, each with drawers of its own.
    let mut all = std::fs::File::options().create(true).append(true).open(home.join("drawers")).unwrap();
    all.write_all(format!("{}\n", drawers.display()).as_bytes()).unwrap();
    let name = folder.to_str().unwrap().chars().map(|letter| if letter.is_ascii_alphanumeric() { letter } else { '-' });
    drawers.join(name.collect::<String>())
}

/// What a program would have written down by itself.
fn write_down(desk: &Desk, folder: &Path, member: &str) -> PathBuf {
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let sql = "SELECT session FROM member WHERE id = ?";
    let session: String = db.query_row(sql, [member], |row| row.get(0)).unwrap();
    let drawer = drawer(desk, folder);
    std::fs::create_dir_all(&drawer).unwrap();
    let file = drawer.join(format!("{session}.jsonl"));
    std::fs::write(&file, "{}\n").unwrap();
    file
}

async fn asked(desk: &mut Desk, chat: &Chat, words: &str) -> Vec<String> {
    let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
    desk.say(chat, words);
    desk.turns(&ids).await;
    ids.into_iter().map(|id| desk.said(chat, id).pop().unwrap()).collect()
}

#[test(flavor = "multi_thread")]
async fn a_chat_moves_to_another_project_and_everybody_goes_on_there_with_their_memory() {
    let mut desk = Desk::new().await;
    let (folder, project) = other_project(&desk, "Другой проект");
    let chat = desk.chat(&["claude/own", "codex/own"]);
    asked(&mut desk, &chat, "привет").await;
    let first = write_down(&desk, &desk.folder, &chat.members[0].id);

    let moved = desk.core.move_chat(&chat.id, &project, None).await.unwrap();
    assert_eq!((moved.project_id.as_str(), &moved.folder, moved.title.as_str()), (project.as_str(), &None, "привет"));
    let heard = asked(&mut desk, &chat, "что слышал").await;
    for words in &heard {
        assert!(words.starts_with("<moved>") && words.contains(&format!("work in {}.", folder.display())), "{words}");
        assert!(words.contains(desk.folder.to_str().unwrap()), "where it was before");
    }
    // It is said once, and it is the same conversation. What the other one has repeated stands further down.
    assert!(asked(&mut desk, &chat, "что слышал").await.iter().all(|words| !words.starts_with("<moved>")));
    assert_eq!(asked(&mut desk, &chat, "который раз").await, ["раз 4", "раз 4"]);
    assert!(asked(&mut desk, &chat, "среда").await[0].contains(&format!("папка={}", folder.display())));
    // The conversation in the old folder stays as it was, for whoever goes on with it in a terminal.
    assert!(first.exists());

    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    let moves: Vec<_> = events
        .into_iter()
        .filter_map(|event| match event.body {
            Body::Moved { from, to } => Some((from.name, to.name, to.folder)),
            _ => None,
        })
        .collect();
    assert_eq!(moves, [("Мой проект".into(), "Другой проект".into(), folder.to_str().unwrap().to_owned())]);
}

#[test(flavor = "multi_thread")]
async fn an_older_version_of_the_chat_goes_on_in_the_new_folder_too_and_remembers_what_was_said() {
    let mut desk = Desk::new().await;
    let (folder, project) = other_project(&desk, "Другой проект");
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    let there = |text: &str, instead: Option<i64>, way: Option<String>| {
        let (key, to) = (format!("{text} {instead:?}"), vec![id.clone()]);
        NewMessage { key, text: text.into(), to, instead, way, ..NewMessage::default() }
    };
    asked(&mut desk, &chat, "Шапку делаем синей").await;
    let second = desk.say_at_once(&chat, "второе");
    desk.turns(&[&id]).await;
    write_down(&desk, &desk.folder, &id);
    // From here on there are two conversations, and the chat moves with the newer one.
    desk.core.say_there(&chat.id, &there("иначе", Some(second), None)).await.unwrap();
    desk.turns(&[&id]).await;
    write_down(&desk, &desk.folder, &id);
    desk.core.move_chat(&chat.id, &project, None).await.unwrap();

    let old = desk.now(&chat).versions[0].ways[0].clone();
    desk.core.say_there(&chat.id, &there("что слышал", None, old)).await.unwrap();
    desk.turns(&[&id]).await;
    let heard = desk.said(&chat, &id).pop().unwrap();
    assert!(heard.starts_with("<moved>") && heard.contains(&format!("work in {}.", folder.display())), "{heard}");
    assert!(!heard.contains("Шапку делаем синей"), "it remembers that by itself: {heard}");
    // The move belongs to the chat and not to one version of it.
    let events = desk.core.events(&chat.id, None, 100).unwrap().0;
    assert_eq!(events.iter().filter(|event| matches!(event.body, Body::Moved { .. })).count(), 1);
    assert_eq!(desk.now(&chat).project_id, project);
}

#[test(flavor = "multi_thread")]
async fn it_goes_back_as_easily_and_what_was_said_meanwhile_goes_along() {
    let mut desk = Desk::new().await;
    let (folder, project) = other_project(&desk, "Другой");
    let chat = desk.chat(&["claude/own"]);
    asked(&mut desk, &chat, "привет").await;
    write_down(&desk, &desk.folder, &chat.members[0].id);
    desk.core.move_chat(&chat.id, &project, None).await.unwrap();
    let there = write_down(&desk, &folder, &chat.members[0].id);
    std::fs::write(&there, "{}\n{}\n").unwrap();
    let back = desk.core.move_chat(&chat.id, &desk.project, None).await.unwrap();
    assert_eq!(back.project_id, desk.project);
    let here = drawer(&desk, &desk.folder).join(there.file_name().unwrap());
    assert_eq!(std::fs::read_to_string(here).unwrap(), "{}\n{}\n", "the longer one goes on");
    // Two moves that lead nowhere are nothing to talk about.
    let heard = asked(&mut desk, &chat, "что слышал").await;
    assert!(!heard[0].contains("<moved>"), "{heard:?}");
    // To where it is already.
    let count = desk.core.events(&chat.id, None, 100).unwrap().0.len();
    desk.core.move_chat(&chat.id, &desk.project, None).await.unwrap();
    assert_eq!(desk.core.events(&chat.id, None, 100).unwrap().0.len(), count);
}

#[test(flavor = "multi_thread")]
async fn whoever_does_not_find_their_memory_in_the_new_folder_is_told_everything() {
    let mut desk = Desk::new().await;
    let (folder, project) = other_project(&desk, "Без памяти");
    let chat = desk.chat(&["claude/own"]);
    drawer(&desk, &desk.folder);
    asked(&mut desk, &chat, "Шапку делаем синей").await;
    // Its file is gone, so nothing can be brought along.
    desk.core.move_chat(&chat.id, &project, None).await.unwrap();
    let heard = asked(&mut desk, &chat, "что слышал").await.remove(0);
    assert!(heard.contains("Шапку делаем синей") && heard.contains(folder.to_str().unwrap()), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn while_somebody_answers_a_chat_stays_where_it_is() {
    let mut desk = Desk::new().await;
    let (_, project) = other_project(&desk, "Другой");
    let chat = desk.chat(&["codex/own"]);
    desk.say(&chat, "медленно 9000");
    let problem = desk.core.move_chat(&chat.id, &project, None).await.unwrap_err().to_string();
    assert!(problem.contains("Сейчас в чате отвечают"), "{problem}");
    assert_eq!(desk.now(&chat).project_id, desk.project);
    desk.core.stop(&chat.members[0].id).unwrap();
    desk.turns(&[&chat.members[0].id]).await;
    assert!(desk.core.move_chat(&chat.id, "nowhere", None).await.is_err());
    desk.core.move_chat(&chat.id, &project, None).await.unwrap();
}

#[test(flavor = "multi_thread")]
async fn files_that_were_named_before_are_still_found_where_they_were() {
    let mut desk = Desk::new().await;
    let (folder, project) = other_project(&desk, "Другой");
    for (place, name) in [(&desk.folder, "old.md"), (&desk.folder, "beside.md"), (&folder, "new.md")] {
        std::fs::write(place.join(name), "1").unwrap();
    }
    let chat = desk.chat(&["codex/own"]);
    let seq = desk.say_at_once(&chat, "Посмотри old.md");
    desk.turns(&[&chat.members[0].id]).await;
    desk.core.move_chat(&chat.id, &project, None).await.unwrap();
    let old = desk.folder.join("old.md");
    let papers = desk.core.papers(&chat.id, &[seq]).await.unwrap();
    assert_eq!(papers[&seq].iter().map(|paper| Path::new(&paper.path)).collect::<Vec<_>>(), [old.as_path()]);
    let text =
        async |path: PathBuf| desk.core.paper_text(&chat.id, path.to_str().unwrap()).await.map(|words| words.text);
    assert_eq!(text(old).await.unwrap(), "1");
    assert_eq!(text(folder.join("new.md")).await.unwrap(), "1");
    // The rest of the old folder belongs to another project now.
    assert!(text(desk.folder.join("beside.md")).await.is_err());
}
