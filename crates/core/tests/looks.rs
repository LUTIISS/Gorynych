//! Several agents begin in one folder at the same moment, and git needs its time there.

mod common;

use std::os::unix::fs::PermissionsExt as _;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use common::{Desk, PATIENCE};
use gorynych_core::before::Point;
use gorynych_core::model::*;
use tokio::test;

const MANY: usize = 8;

#[test(flavor = "multi_thread")]
async fn all_who_begin_at_once_in_a_large_folder_are_seen_by_the_same_look() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("a.txt"), "one").unwrap();
    for words in [&["init", "-q"][..], &["add", "-A"], &["commit", "-q", "-m", "Первый шаг"]] {
        let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
        let mut run = Command::new("git");
        assert!(run.arg("-C").arg(&desk.folder).args(me).args(words).status().unwrap().success());
    }
    // As with hundreds of thousands of files git does not answer at once how things are, here until it may. In this process nobody else
    // needs the usual one.
    let signs = tempfile::tempdir().unwrap();
    let (looks, may) = (signs.path().join("looks"), signs.path().join("may"));
    let waits = format!("echo x >> '{}'; while [ ! -e '{}' ]; do sleep 0.05; done", looks.display(), may.display());
    let words = format!("#!/bin/sh\ncase \"$*\" in *status*) {waits};; esac\nexec /usr/bin/git \"$@\"\n");
    let slow = PathBuf::from(std::env::var_os("GORYNYCH_PROGRAMS").unwrap()).join("git");
    let _ = std::fs::remove_file(&slow);
    std::fs::write(&slow, words).unwrap();
    std::fs::set_permissions(&slow, std::fs::Permissions::from_mode(0o755)).unwrap();

    let chats: Vec<Chat> = (0..MANY).map(|_| desk.chat(&["claude/own"])).collect();
    // They only ask something and wait, so none of them is quicker than the look, however busy this Mac is.
    let said: Vec<i64> = chats.iter().map(|chat| desk.say_at_once(chat, "вопрос")).collect();
    for _ in &chats {
        desk.ask().await;
    }
    std::fs::write(&may, "").unwrap();
    let kept = rusqlite::Connection::open(desk.data.join("before.db")).unwrap();
    kept.busy_timeout(Duration::from_secs(5)).unwrap();
    let all = async {
        let many = || kept.query_row("SELECT count(*) FROM moment WHERE kind = 'before'", [], |row| row.get(0));
        while many().unwrap_or(0) < MANY as i64 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(PATIENCE, all).await.expect("not everybody has a moment to go back to");
    // One had begun before the others came, and the next one has seen all of them.
    let looks = std::fs::read_to_string(&looks).unwrap().lines().count();
    assert!(looks <= 3, "{looks} looks for {MANY} who have begun at once");
    for (chat, seq) in chats.iter().zip(said) {
        let point = Point { seq: Some(seq), ..Point::default() };
        assert_eq!(desk.core.files_before(&chat.id, point).await.unwrap().no, None);
    }
}
