//! What the app tells about itself. Only macOS says what runs, and for whom.
#![cfg(target_os = "macos")]

mod common;

use std::time::Duration;

use common::Desk;
use gorynych_core::health::{Disk, Health, Kept, What};
use gorynych_core::model::*;
use tokio::test;

impl Desk {
    /// Until it is as it should be: a program needs a moment to end.
    async fn health_until(&self, is_so: impl Fn(&Health) -> bool) -> Health {
        for _ in 0..200 {
            let health = self.core.health();
            if is_so(&health) {
                return health;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("it never was so: {:?}", self.core.health());
    }
}

#[test(flavor = "multi_thread")]
async fn whoever_works_is_told_with_what_they_hold_and_whoever_has_finished_with_when_they_are_closed() {
    let mut desk = Desk::new().await;
    assert!(desk.core.health().programs.is_empty());
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "медленно 400");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let [first] = &desk.core.health().programs[..] else { panic!("nobody is seen at work") };
    assert_eq!((&first.member_id, &first.chat_id), (&me, &chat.id));
    assert!(first.memory > 1_000_000 && first.rests_until.is_none() && first.processor.is_none(), "{first:?}");
    let health = desk.core.health();
    assert!(health.programs[0].processor.is_some(), "the second look can tell how busy it is");
    assert!(health.parts.iter().any(|part| part.what == What::App && part.memory > 1_000_000));
    assert!(health.since < jiff::Timestamp::now().to_string());

    desk.core.stop(&me).unwrap();
    desk.turns(&[&me]).await;
    let health = desk.health_until(|health| health.programs[0].rests_until.is_some()).await;
    let until: jiff::Timestamp = health.programs[0].rests_until.as_ref().unwrap().parse().unwrap();
    let minutes = until.duration_since(jiff::Timestamp::now()).as_secs() / 60;
    assert_eq!(minutes, 9, "ten minutes in this test");
    // Whoever has just finished is kept for the next question, also when others are let go.
    desk.core.let_rest(Duration::from_secs(60));
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(desk.core.health().programs.len(), 1);
    // With a press it is closed now, and the conversation goes on as if nothing had happened.
    desk.core.let_all_rest();
    desk.health_until(|health| health.programs.is_empty()).await;
    desk.say(&chat, "который раз");
    desk.turns(&[&me]).await;
    assert_eq!(desk.said(&chat, &me).last().unwrap(), "раз 2");
}

#[test(flavor = "multi_thread")]
async fn a_program_that_holds_what_somebody_has_asked_for_is_not_let_go() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "фон 50");
    desk.turns(&[&me]).await;
    let health = desk.core.health();
    assert!(health.programs[0].rests_until.is_none(), "{health:?}");
    desk.core.let_all_rest();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(desk.core.health().programs.len(), 1);
}

#[test(flavor = "multi_thread")]
async fn what_has_gone_wrong_is_told_once_for_all_the_times_and_a_sudden_end_as_well() {
    let mut desk = Desk::new().await;
    assert!(desk.core.troubles().unwrap().is_empty());
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    for _ in 0..2 {
        desk.say(&chat, "упади");
        desk.turns(&[&me]).await;
    }
    let [crash] = &desk.core.troubles().unwrap()[..] else { panic!("{:?}", desk.core.troubles()) };
    assert_eq!((crash.times, crash.member_id.as_ref(), crash.chat_id.as_ref()), (2, Some(&me), Some(&chat.id)));
    // What broke off with the app and went on by itself is told by the end of the app alone.
    desk.say(&chat, "медленно 400");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    tokio::time::sleep(Duration::from_millis(2300)).await;
    desk.restart();
    let troubles = desk.core.troubles().unwrap();
    assert_eq!(troubles.len(), 2, "{troubles:?}");
    assert_eq!((troubles[0].problem.as_ref(), troubles[0].times), (None, 1));
}

#[test]
async fn what_comes_back_by_itself_can_go_and_nothing_else_does() {
    let desk = Desk::new().await;
    let drawn = desk.data.join("drawn/v1");
    std::fs::create_dir_all(&drawn).unwrap();
    std::fs::write(drawn.join("page-1"), vec![7; 300_000]).unwrap();
    std::fs::create_dir_all(desk.data.join("files/a")).unwrap();
    std::fs::write(desk.data.join("files/a/note.txt"), vec![7; 100_000]).unwrap();
    let disk = desk.core.disk();
    let size = |kept: Kept| disk.places.iter().find(|place| place.what == kept).map_or(0, |place| place.size);
    assert!(disk.spare >= 300_000 && size(Kept::Drawn) == disk.spare && size(Kept::Files) >= 100_000, "{disk:?}");
    assert!(
        size(Kept::Chats) > 0 && disk.left > 0 && disk.places.is_sorted_by_key(|place| std::cmp::Reverse(place.size))
    );
    desk.core.free_the_disk().unwrap();
    desk.core.free_the_disk().unwrap();
    assert_eq!(desk.core.disk().spare, 0);
    assert!(desk.data.join("files/a/note.txt").exists());
}

#[test(flavor = "multi_thread")]
async fn the_copies_of_the_person_are_counted_with_the_rest() {
    let desk = Desk::new().await;
    let size =
        |disk: &Disk, kept: Kept| disk.places.iter().find(|place| place.what == kept).map_or(0, |place| place.size);
    assert_eq!(size(&desk.core.disk(), Kept::Copies), 0);
    desk.core.begin_copy();
    let made = async {
        loop {
            let copies = desk.core.copies().unwrap();
            if copies.doing.is_none() && !copies.list.is_empty() {
                return copies;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    let copies = tokio::time::timeout(common::PATIENCE, made).await.unwrap();
    let files = std::path::Path::new(&copies.folder).join("Files");
    std::fs::create_dir_all(&files).unwrap();
    std::fs::write(files.join("film.mov"), vec![7; 1_000_000]).unwrap();
    // They lie in the data here, and all the same once.
    let now = desk.core.disk();
    assert!(size(&now, Kept::Copies) > 1_000_000 && size(&now, Kept::Other) < 1_000_000, "{now:?}");
}
