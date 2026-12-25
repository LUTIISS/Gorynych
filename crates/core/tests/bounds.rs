//! How far agents go by themselves: where that is set, and what they are told about it.

mod common;

use common::{Desk, member};
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::core::Beginning;
use gorynych_core::model::*;
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

fn line(finish: Finish) -> Bounds {
    Bounds { finish: Some(finish), ..Bounds::default() }
}

fn own(words: &str) -> Bounds {
    Bounds { words: Some(words.into()), ..Bounds::default() }
}

impl Desk {
    /// The whole message as one member of the chat was given it.
    async fn given(&mut self, chat: &Chat, place: usize) -> String {
        let id = chat.members[place].id.clone();
        self.core.say(&chat.id, "что слышал", std::slice::from_ref(&id)).unwrap();
        self.turns(&[&id]).await;
        self.said(chat, &id).pop().unwrap()
    }

    fn set(&self, place: Place, bounds: Bounds) {
        self.core.set_bounds(place, &bounds).unwrap();
    }
}

#[test(flavor = "multi_thread")]
async fn every_program_is_told_once_where_the_work_ends_and_again_when_that_has_changed() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}: nothing is set, and nothing is said");
        desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        let said = desk.given(&chat, 0).await;
        assert!(said.starts_with("<about>\nHow far you go") && said.ends_with("</about>\n\nчто слышал"), "{said}");
        assert!(said.contains("Finish line: a draft pull request") && said.contains("CLAUDE.md"), "{account}: {said}");
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}: once is enough");
        desk.set(Place::Chat(&chat.id), line(Finish::Files));
        assert!(desk.given(&chat, 0).await.contains("Finish line: changed files"), "{account}");
        desk.set(Place::Chat(&chat.id), Bounds::default());
        assert!(desk.given(&chat, 0).await.contains("not set any more"), "{account}");
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_chat_goes_before_its_project_and_the_words_of_all_places_add_up() {
    let mut desk = Desk::new().await;
    let project = desk.project.clone();
    let [chat, other] = [0, 1].map(|_| desk.chat(&["claude/own"]));
    desk.set(
        Place::Everywhere,
        Bounds { finish: Some(Finish::Commit), words: Some("  Коммиты на английском \n".into()) },
    );
    desk.set(Place::Project(&project), own("Миграции не трогай"));
    desk.set(Place::Chat(&chat.id), Bounds { finish: Some(Finish::Task), words: Some("Макеты не удаляй".into()) });

    let said = desk.given(&chat, 0).await;
    let places =
        ["For everything:\n> Коммиты на английском", "For this project:\n> Миграции", "For this chat:\n> Макеты"];
    let found: Vec<Option<usize>> = places.iter().map(|words| said.find(words)).collect();
    assert!(found.iter().all(Option::is_some) && found.is_sorted(), "{found:?} {said}");
    assert!(said.contains("No finish line is set"), "the chat does not want the line from above: {said}");
    let said = desk.given(&other, 0).await;
    assert!(said.contains("Finish line: a commit") && !said.contains("Макеты"), "{said}");

    // What nobody has set is not kept, and a project of its own does not hear of the others.
    desk.set(Place::Everywhere, Bounds { finish: None, words: Some(" ".into()) });
    let bounds = desk.core.state().unwrap().bounds;
    assert_eq!((bounds.everywhere, bounds.projects.len(), bounds.chats.len()), (Bounds::default(), 1, 1));
    let folder = desk.folder.with_file_name("Другой");
    std::fs::create_dir(&folder).unwrap();
    let elsewhere = desk.core.add_project(folder.to_str().unwrap()).unwrap();
    let alone = desk.core.create_chat(&elsewhere.id, &[member("codex/own")], None).unwrap();
    assert_eq!(desk.given(&alone, 0).await, "что слышал");
}

#[test(flavor = "multi_thread")]
async fn a_new_chat_is_told_with_its_very_first_message() {
    let mut desk = Desk::new().await;
    let begin = |desk: &Desk, words: Option<String>| {
        let bounds = Bounds { finish: Some(Finish::Branch), words };
        let with = Beginning { text: Some("что слышал"), bounds, ..Beginning::default() };
        desk.core.begin_chat(&desk.project, &[member("claude/own")], &with)
    };
    let chat = begin(&desk, None).unwrap();
    let id = chat.members[0].id.clone();
    desk.turns(&[&id]).await;
    assert!(desk.said(&chat, &id)[0].contains("Finish line: the branch on GitHub"));
    // What is refused leaves no empty chat behind.
    let problem = begin(&desk, Some("я".repeat(4001))).unwrap_err().to_string();
    assert!(problem.contains("4000"), "{problem}");
    assert_eq!(desk.core.state().unwrap().chats.len(), 1);
}

#[test(flavor = "multi_thread")]
async fn whoever_checks_the_others_is_not_sent_to_the_finish_line() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let check = Check { by: chat.members[1].id.clone(), rounds: 1 };
    desk.core.change_chat(&chat.id, &ChatChange { check: Some(Some(check)), ..Default::default() }).unwrap();
    desk.set(Place::Everywhere, line(Finish::Ready));
    assert!(desk.given(&chat, 1).await.contains("nothing for you to finish"));
    // After its own part it is told what the other one has said.
    let maker = desk.given(&chat, 0).await;
    let own = maker.split("</about>").next().unwrap();
    assert!(own.contains("ready for review") && !own.contains("nothing for you"), "{own}");
}

#[test(flavor = "multi_thread")]
async fn they_outlive_a_restart_and_go_with_their_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.set(Place::Chat(&chat.id), line(Finish::Commit));
    let heard = desk.until("the change", |push| match push {
        Push::Bounds { bounds } => Some(bounds.chats[&chat.id].clone()),
        _ => None,
    });
    assert_eq!(heard.await, line(Finish::Commit), "every page hears of it");
    desk.restart();
    assert_eq!(desk.core.state().unwrap().bounds.chats[&chat.id].finish, Some(Finish::Commit));
    for nowhere in [Place::Chat("nobody"), Place::Project("nowhere")] {
        assert!(desk.core.set_bounds(nowhere, &line(Finish::Commit)).is_err(), "{nowhere:?}");
    }
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
    assert_eq!(desk.core.state().unwrap().bounds.chats.len(), 1, "it may come back out of the trash");
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(desk.core.state().unwrap().bounds.chats.is_empty());
}
