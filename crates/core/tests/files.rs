mod common;

use common::{Desk, member};
use gorynych_core::begun::NewBegun;
use gorynych_core::model::*;
use tokio::test;

/// The beginning of a picture is enough: nobody here draws it.
fn png(bytes: usize) -> Vec<u8> {
    let mut picture = b"\x89PNG\r\n\x1a\n".to_vec();
    picture.resize(bytes, 0);
    picture
}

const SMALL: Option<Extent> = Some(Extent { width: 800, height: 600 });

#[test(flavor = "multi_thread")]
async fn every_program_sees_the_pictures_and_hears_where_everything_lies() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own", "antigravity/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    let names: Vec<&str> = ids.iter().map(String::as_str).collect();
    let first = desk.core.keep_file("макет.png", &png(100), SMALL).unwrap();
    let words = desk.core.keep_file("тексты.pdf", b"%PDF-1.7 ...", None).unwrap();
    let second = desk.core.keep_file("сетка.png", &png(200), SMALL).unwrap();
    assert_eq!((first.picture, words.picture), (SMALL, None));
    let files = [first.id.clone(), words.id.clone(), second.id];
    desk.core.say_with(&chat.id, "что видишь", &files, &ids).unwrap();
    desk.turns(&names).await;
    desk.core.say_with(&chat.id, "что слышал", &files[..2], &ids).unwrap();
    desk.turns(&names).await;
    for id in names {
        let said = desk.said(&chat, id);
        assert_eq!(said[0], "Вижу: PNG 100, PNG 200", "{said:?}");
        let place = desk.core.kept_file(&words.id, false).unwrap().path;
        assert_eq!(std::fs::read(&place).unwrap(), b"%PDF-1.7 ...");
        assert!(said[1].contains("макет.png (picture 1 of this message)\n"), "{}", said[1]);
        assert!(said[1].contains(&format!("- {}\n", place.display())), "{}", said[1]);
    }
    let (events, _) = desk.core.events(&chat.id, None, 100).unwrap();
    let Body::User { files, .. } = &events[0].body else { panic!("{:?}", events[0]) };
    assert_eq!(files[..2], [first, words]);
}

#[test(flavor = "multi_thread")]
async fn a_picture_alone_is_a_message_and_names_the_chat() {
    let mut desk = Desk::new().await;
    let picture = desk.core.keep_file("Снимок.png", &png(10), SMALL).unwrap().id;
    let project = desk.project.clone();
    let make = |files: &[String]| desk.core.create_chat_in(&project, None, &[member("claude/own")], None, files);
    // A file that is not there must not leave an empty chat behind.
    let gone = "00000000-0000-4000-8000-000000000000".to_owned();
    assert!(make(&[gone]).unwrap_err().to_string().contains("больше нет"));
    assert_eq!(desk.core.state().unwrap().chats.len(), 0);
    let chat = make(std::slice::from_ref(&picture)).unwrap();
    assert_eq!(chat.title, "Снимок.png");
    desk.turns(&[&chat.members[0].id]).await;
    // Another chat cannot take it: with its own chat it will be erased.
    let other = desk.chat(&["claude/own"]);
    let said = desk.core.say_with(&other.id, "и сюда", &[picture], std::slice::from_ref(&other.members[0].id));
    assert!(said.unwrap_err().to_string().contains("в другом чате"));
}

#[test(flavor = "multi_thread")]
async fn a_large_picture_is_seen_as_the_smaller_copy_and_lies_there_as_it_came() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    let large = desk.core.keep_file("фото.heic", &[7; 5000], Some(Extent { width: 4032, height: 3024 })).unwrap();
    assert_eq!(large.picture, None, "no program can read this");
    let extent = Extent { width: 2000, height: 1500 };
    assert!(desk.core.keep_copy(&large.id, b"<svg>", extent).is_err());
    let large = desk.core.keep_copy(&large.id, &png(300), extent).unwrap();
    assert_eq!((large.picture, large.size), (Some(extent), 5000));
    desk.core.say_with(&chat.id, "что видишь", std::slice::from_ref(&large.id), &ids).unwrap();
    desk.turns(&[&ids[0], &ids[1]]).await;
    for id in &ids {
        assert_eq!(desk.said(&chat, id), ["Вижу: PNG 300"]);
    }
    let [shown, whole] = [true, false].map(|small| desk.core.kept_file(&large.id, small).unwrap());
    assert_eq!((std::fs::read(shown.path).unwrap().len(), shown.media), (300, Some("image/png")));
    assert_eq!((std::fs::read(whole.path).unwrap().len(), whole.media), (5000, None));
    assert_eq!(whole.name, "фото.heic");
    // What was said cannot be changed afterwards.
    assert!(desk.core.keep_copy(&large.id, &png(301), extent).is_err());
    assert!(desk.core.drop_file(&large.id).is_err());
}

#[test(flavor = "multi_thread")]
async fn files_go_with_their_chat_and_what_was_never_sent_goes_after_a_day() {
    let mut desk = Desk::new().await;
    let [sent, taken_back, begun, old, beside] =
        ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"].map(|name| desk.core.keep_file(name, b"words", None).unwrap().id);
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.say_with(&chat.id, "вот", std::slice::from_ref(&sent), std::slice::from_ref(&id)).unwrap();
    desk.turns(&[&id]).await;
    desk.core.drop_file(&taken_back).unwrap();
    let yesterday = std::time::SystemTime::now() - std::time::Duration::from_secs(25 * 3600);
    for id in [&old, &beside] {
        let about = desk.core.data().join("files").join(id).with_extension("json");
        std::fs::File::options().write(true).open(about).unwrap().set_modified(yesterday).unwrap();
    }
    // It lies beside words that were begun yesterday and are still waiting.
    let version = Version { page: "page".into(), change: 1 };
    let waits = NewBegun { words: "вот".into(), files: vec![beside.clone()], version, ..NewBegun::default() };
    desk.core.keep_begun("one", &waits, "nobody").unwrap();
    let is_there = |id: &str| desk.core.kept_file(id, false).is_ok();
    assert!(is_there(&sent) && !is_there(&taken_back) && is_there(&begun) && is_there(&old));

    let throw_away = ChatChange { deleted: Some(true), ..ChatChange::default() };
    desk.core.change_chat(&chat.id, &throw_away).unwrap();
    assert!(is_there(&sent), "it can still be taken back");
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(!is_there(&sent) && is_there(&begun) && !is_there(&old) && is_there(&beside));
    let left = std::fs::read_dir(desk.core.data().join("files")).unwrap().count();
    assert_eq!(left, 4, "of each a folder and what is known about it");
}

#[test(flavor = "multi_thread")]
async fn a_file_is_asked_for_by_its_id_only() {
    let desk = Desk::new().await;
    for id in ["../gorynych.db", "..", "", "/etc/passwd", "gorynych"] {
        assert!(desk.core.kept_file(id, false).is_err(), "{id}");
        assert!(desk.core.drop_file(id).is_err(), "{id}");
    }
    assert!(desk.core.keep_file("пусто.txt", b"", None).is_err());
    let ids: Vec<String> = (0..11).map(|_| desk.core.keep_file("a", b"a", None).unwrap().id).collect();
    let chat = desk.chat(&["claude/own"]);
    let said = desk.core.say_with(&chat.id, "много", &ids, std::slice::from_ref(&chat.members[0].id));
    assert!(said.unwrap_err().to_string().contains("до 10 файлов"));
}
