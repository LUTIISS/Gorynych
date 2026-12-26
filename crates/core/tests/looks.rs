//! Several agents begin in one folder at the same moment, and git needs its time there.

mod common;

use std::os::unix::fs::PermissionsExt as _;
use std::path::PathBuf;
use std::process::Command;

use common::Desk;
use gorynych_core::before::Point;
use gorynych_core::model::*;
use tokio::test;

#[test(flavor = "multi_thread")]
async fn all_who_begin_at_once_in_a_large_folder_have_a_way_back() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("a.txt"), "one").unwrap();
    for words in [&["init", "-q"][..], &["add", "-A"], &["commit", "-q", "-m", "Первый шаг"]] {
        let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
        let mut run = Command::new("git");
        assert!(run.arg("-C").arg(&desk.folder).args(me).args(words).status().unwrap().success());
    }
    // As with hundreds of thousands of files. In this process nobody else needs the usual one.
    let slow = PathBuf::from(std::env::var_os("GORYNYCH_PROGRAMS").unwrap()).join("git");
    let _ = std::fs::remove_file(&slow);
    let words = "#!/bin/sh\ncase \"$*\" in *status*) sleep 0.25;; esac\nexec /usr/bin/git \"$@\"\n";
    std::fs::write(&slow, words).unwrap();
    std::fs::set_permissions(&slow, std::fs::Permissions::from_mode(0o755)).unwrap();

    let chats: Vec<Chat> = (0..8).map(|_| desk.chat(&["claude/own"])).collect();
    // Each of them thinks for nearly a second and then writes a file of its own.
    let write = |(n, chat): (usize, &Chat)| desk.say_at_once(chat, &format!("пиши: note-{n}.txt слово"));
    let said: Vec<i64> = chats.iter().enumerate().map(write).collect();
    let ids: Vec<&str> = chats.iter().map(|chat| chat.members[0].id.as_str()).collect();
    desk.turns(&ids).await;
    for (n, (chat, seq)) in chats.iter().zip(said).enumerate() {
        let point = Point { seq: Some(seq), ..Point::default() };
        let found = desk.core.files_before(&chat.id, point).await.unwrap();
        let names: Vec<_> = found.files.iter().filter(|file| file.ours).map(|file| file.name.clone()).collect();
        assert_eq!((found.no, names), (None, vec![format!("note-{n}.txt")]), "the chat that was begun as number {n}");
    }
}
