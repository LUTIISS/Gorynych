//! Everything from the terminal at once, and back again.

mod common;
#[path = "common/terminal.rs"]
mod terminal;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use common::Desk;
use gorynych_core::bring::{Bringing, Offer, SETTING, Stage, TakenBack, Wish};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use jiff::{SignedDuration, Timestamp};
use serde_json::json;
use terminal::{open, stand_in_home};
use tokio::test;

fn id(n: usize) -> String {
    format!("{n:08}-1111-4111-8111-111111111111")
}

const YES: (&str, &str) = ("assistant", "Готово");

/// Every file below a folder, with its content.
fn files(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut found = BTreeMap::new();
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            found.append(&mut files(&path));
        } else {
            found.insert(path.clone(), std::fs::read(path).unwrap());
        }
    }
    found
}

impl Desk {
    async fn ended(&mut self) -> Bringing {
        self.until("the end of it", |push| match push {
            Push::Bringing { bringing: Some(bringing) } if matches!(bringing.stage, Stage::Done | Stage::Stopped) => {
                Some(bringing.clone())
            }
            _ => None,
        })
        .await
    }

    async fn bring(&mut self, wish: Wish) -> Bringing {
        self.core.bring(wish, Mode::Auto).unwrap();
        self.ended().await
    }

    async fn offer(&self) -> Offer {
        self.core.sessions(None).await.unwrap().offer
    }

    /// By their titles.
    fn chats(&self) -> BTreeMap<String, Chat> {
        let chats = self.core.state().unwrap().chats.into_iter();
        chats.map(|chat| (chat.title.clone(), chat)).collect()
    }

    fn projects(&self) -> Vec<String> {
        self.core.state().unwrap().projects.into_iter().map(|project| project.name).collect()
    }

    /// The folder beside that of the project.
    fn beside(&self, name: &str) -> PathBuf {
        let folder = self.folder.with_file_name(name);
        std::fs::create_dir(&folder).unwrap();
        folder
    }
}

#[test(flavor = "multi_thread")]
async fn everything_from_the_terminal_is_added_and_stays_there_as_it_was() {
    let mut desk = Desk::new().await;
    let (here, site, old) = (desk.folder.clone(), desk.beside("Сайт"), desk.beside("Старое"));
    let gone = desk.folder.with_file_name("Нет папки");
    desk.talk_ago(1, &id(1), &here, &[("user", "Почини вход"), YES]);
    desk.talk_ago(3, &id(2), &site, &[("user", "Собери шапку"), YES]);
    desk.talk_ago(20, &id(3), &here, &[("user", "Придумай название"), YES]);
    desk.talk_ago(50, &id(4), &old, &[("user", "Перенеси базу"), YES]);
    desk.talk_ago(2, &id(5), &gone, &[("user", "Разбери архив"), YES]);
    // Two that were opened here one by one before, and one of them was thrown away again.
    desk.talk_ago(1, &id(6), &here, &[("user", "Уже здесь"), YES]);
    desk.talk_ago(1, &id(7), &here, &[("user", "Не нужен"), YES]);
    for (title, away) in [("Уже здесь", false), ("Не нужен", true)] {
        let session = desk.listed().await.into_iter().find(|one| one.title == title).unwrap();
        let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
        desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(away), ..ChatChange::default() }).unwrap();
    }
    let before = files(&desk.claude());

    let offer = desk.offer().await;
    assert_eq!((offer.total, offer.month, offer.here), (5, 4, 1));
    let places: Vec<(&str, usize)> =
        offer.places.iter().map(|place| (place.folder.rsplit('/').next().unwrap(), place.total)).collect();
    assert_eq!(places[0], ("Мой проект", 2), "the places with the most come first");
    assert!(places.len() == 4 && offer.places[0].project_id.as_ref() == Some(&desk.project), "{places:?}");
    let fifty_days_ago = (Timestamp::now() - SignedDuration::from_hours(49 * 24)).to_string();
    assert!(offer.since.unwrap() < fifty_days_ago);

    let ended = desk.bring(Wish::default()).await;
    assert_eq!((ended.stage, ended.total, ended.added, ended.archived), (Stage::Done, 5, 5, 3), "{ended:?}");
    assert_eq!((ended.failed, ended.problem), (0, None));
    let chats = desk.chats();
    let lies =
        |title: &str| (chats[title].archived, chats[title].place.as_deref().and_then(|place| place.rsplit('/').next()));
    assert_eq!(lies("Почини вход"), (false, None));
    assert_eq!(lies("Собери шапку"), (false, None));
    assert_eq!(lies("Придумай название"), (true, None), "nobody has touched it for weeks");
    assert_eq!(lies("Перенеси базу"), (true, Some("Старое")), "it says where it was");
    assert_eq!(lies("Разбери архив"), (true, Some("Нет папки")), "without its folder it can only be read");
    assert!(chats.values().all(|chat| !chat.unread), "nothing of it is news");
    let two_days_ago = (Timestamp::now() - SignedDuration::from_hours(48)).to_string();
    assert!(chats["Собери шапку"].updated_at < two_days_ago, "it stands where it belongs by its time");
    assert_eq!(chats["Почини вход"].members[0].mode, Mode::Auto);
    assert_eq!(desk.projects(), ["Мой проект", "Сайт"], "a folder with nothing new in it is no project");
    assert_eq!(
        desk.core.find("перенеси").unwrap().hits.len(),
        2,
        "the title and the words are found in the archive too"
    );
    assert_eq!(files(&desk.claude()), before, "in the terminal nothing has changed");

    // Taken out of the archive, one is among the others, and its folder is a project.
    let chat = desk
        .core
        .change_chat(&chats["Перенеси базу"].id, &ChatChange { archived: Some(false), ..ChatChange::default() })
        .unwrap();
    assert_eq!((chat.archived, chat.place, desk.projects().len()), (false, None, 3));

    // Asked again there is nothing to add, and what was thrown away stays away.
    let offer = desk.offer().await;
    assert_eq!((offer.total, offer.here), (0, 6));
    let again = desk.bring(Wish::default()).await;
    assert_eq!((again.stage, again.total, desk.core.state().unwrap().chats.len()), (Stage::Done, 0, 7));
}

#[test(flavor = "multi_thread")]
async fn only_the_last_month_or_only_one_place_comes_when_that_is_wanted() {
    let mut desk = Desk::new().await;
    let (here, site) = (desk.folder.clone(), desk.beside("Сайт"));
    // In a folder of the project it is the project all the same.
    let inside = here.join("app");
    std::fs::create_dir(&inside).unwrap();
    desk.talk_ago(1, &id(11), &here, &[("user", "Раз"), YES]);
    desk.talk_ago(40, &id(12), &inside, &[("user", "Два"), YES]);
    desk.talk_ago(2, &id(13), &site, &[("user", "Три"), YES]);
    desk.talk_ago(60, &id(14), &site, &[("user", "Четыре"), YES]);
    let of = |folder: &Path| Some(folder.to_str().unwrap().to_owned());

    desk.bring(Wish { month: true, folder: of(&site) }).await;
    assert_eq!(desk.chats().into_keys().collect::<Vec<_>>(), ["Три"]);
    desk.bring(Wish { month: false, folder: of(&here) }).await;
    assert_eq!(desk.chats().into_keys().collect::<Vec<_>>(), ["Два", "Раз", "Три"]);
    let left = desk.offer().await;
    assert_eq!((left.total, left.month, left.here), (1, 0, 3));
}

#[test(flavor = "multi_thread")]
async fn it_can_be_stopped_goes_on_from_there_and_is_taken_back_as_a_whole() {
    let mut desk = Desk::new().await;
    let site = desk.beside("Сайт");
    for n in 0..80 {
        desk.talk_ago(1, &id(100 + n), &site, &[("user", &format!("Дело {n}")), YES]);
    }
    let begun = desk.core.bring(Wish::default(), Mode::Program).unwrap();
    assert!(desk.core.bring(Wish::default(), Mode::Program).is_err(), "two at once would only be in each other's way");
    assert!(desk.core.take_back().is_err());
    desk.until("the first of them", |push| match push {
        Push::Bringing { bringing: Some(now) } if now.stage == Stage::Working && now.added > 0 => Some(()),
        _ => None,
    })
    .await;
    desk.core.stop_bringing();
    let stopped = desk.ended().await;
    assert!(stopped.stage == Stage::Stopped && stopped.added < 80 && stopped.total == 80, "{stopped:?}");
    assert_eq!(desk.core.state().unwrap().chats.len(), stopped.added);

    let done = desk.bring(Wish::default()).await;
    assert_eq!((done.stage, done.total, done.added, &done.id), (Stage::Done, 80, 80, &begun.id));
    assert_eq!(desk.chats().len(), 80, "none is there twice");

    // In one something was said since, and it stays with its project. The others can still be found in the trash.
    let one = desk.chats().remove("Дело 7").unwrap();
    desk.say(&one, "среда");
    let member = one.members[0].id.clone();
    desk.turns(&[&member]).await;
    desk.core.saw_bringing();
    assert!(desk.core.state().unwrap().bringing.unwrap().seen, "that it was read does not take the way back away");
    assert_eq!(desk.core.take_back().unwrap(), TakenBack { gone: 79, kept: 1 });
    let (away, left): (Vec<Chat>, Vec<Chat>) = desk.chats().into_values().partition(|chat| chat.deleted_at.is_some());
    assert_eq!((away.len(), left.len(), left[0].title.as_str()), (79, 1, "Дело 7"));
    assert_eq!((desk.projects().len(), desk.core.state().unwrap().bringing), (2, None));
    let offer = desk.offer().await;
    assert_eq!((offer.total, offer.here), (79, 1), "they can come once more");
}

#[test(flavor = "multi_thread")]
async fn a_project_that_came_along_goes_with_its_chats() {
    let mut desk = Desk::new().await;
    let site = desk.beside("Сайт");
    desk.talk_ago(1, &id(21), &site, &[("user", "Раз"), YES]);
    desk.talk_ago(1, &id(22), &desk.folder.clone(), &[("user", "Два"), YES]);
    desk.bring(Wish::default()).await;
    assert_eq!(desk.projects(), ["Мой проект", "Сайт"]);
    desk.core.take_back().unwrap();
    assert_eq!(desk.projects(), ["Мой проект"], "the one of the person stays");
}

#[test(flavor = "multi_thread")]
async fn what_is_open_in_a_terminal_is_left_to_it_and_a_copy_goes_on_here() {
    let mut desk = Desk::new().await;
    desk.talk_ago(0, &id(31), &desk.folder.clone(), &[("user", "Раз"), YES]);
    desk.open_there(&id(31), Some("idle"));
    desk.bring(Wish::default()).await;
    let chat = desk.chats().remove("Раз").unwrap();
    // Until something is said here the chat shows what is said there.
    desk.talk_now(&id(31), &[("user", "Из терминала"), YES]);
    desk.core.follow(&chat.id).unwrap();
    assert!(desk.shown(&chat).contains(&"я: Из терминала".to_owned()));
    desk.say(&chat, "среда");
    let member = chat.members[0].id.clone();
    assert!(desk.hears(&member, "папка=").await.contains(&format!("--resume {} --fork-session", id(31))));
    // Another one was open when all of them came, and is closed by the time that somebody writes here.
    desk.talk_ago(0, &id(32), &desk.folder.clone(), &[("user", "Два"), YES]);
    desk.open_there(&id(32), Some("idle"));
    desk.bring(Wish::default()).await;
    desk.open_there(&id(32), None);
    let chat = desk.chats().remove("Два").unwrap();
    desk.say(&chat, "среда");
    let heard = desk.hears(&chat.members[0].id, "папка=").await;
    assert!(heard.contains(&format!("--resume {}", id(32))) && !heard.contains("--fork-session"), "{heard}");
}

/// Claude Code does that by itself after a month.
#[test(flavor = "multi_thread")]
async fn a_conversation_that_its_program_has_erased_goes_on_here_and_it_is_said() {
    let mut desk = Desk::new().await;
    desk.talk_ago(1, &id(41), &desk.folder.clone(), &[("user", "Кодовое слово: сова"), YES]);
    desk.bring(Wish::default()).await;
    let chat = desk.chats().remove("Кодовое слово: сова").unwrap();
    let member = chat.members[0].id.clone();
    std::fs::remove_file(desk.claude().join(format!("projects/-some-folder/{}.jsonl", id(41)))).unwrap();
    std::fs::remove_file(stand_in_home("claude").join(format!("talk-{}", id(41)))).unwrap();

    let refused = desk.core.command_for_terminal(&member).unwrap_err().to_string();
    assert!(refused.contains("уже стёр этот разговор") && refused.contains("Здесь он цел"), "{refused}");
    desk.say(&chat, "что слышал");
    let heard = desk.hears(&member, "что слышал").await;
    assert!(heard.contains("> Кодовое слово: сова") && heard.contains("> Готово"), "{heard}");
    let shown = desk.shown(&chat);
    assert_eq!(shown[..3], ["я: Кодовое слово: сова", "он: Готово", "Done"], "nothing of it is lost here");
    assert!(shown[4].contains("Прежний разговор не нашёлся"), "{shown:?}");
    // From now on it is a conversation like any other.
    desk.say(&chat, "который раз");
    desk.turns(&[&member]).await;
    assert_eq!(desk.said(&chat, &member).pop().unwrap(), "раз 2");
}

#[test(flavor = "multi_thread")]
async fn one_that_cannot_be_read_does_not_stop_the_others() {
    let mut desk = Desk::new().await;
    let codex = desk.core.create_account(Provider::Codex, "Работа").unwrap();
    let home = desk.data.join("accounts/codex/Работа");
    let folder = desk.folder.to_str().unwrap().to_owned();
    let yesterday = Timestamp::now().as_second() - 24 * 3600;
    let thread = |id: &str, title: &str| json!({"id":id,"name":title,"preview":title,"cwd":folder,"createdAt":yesterday,"updatedAt":yesterday + 60,"turns":[]});
    let listed = ["a", "b", "c"].map(|id| thread(id, &format!("Дело {id}")));
    std::fs::write(home.join("thread-list.json"), json!({"data":listed,"nextCursor":null}).to_string()).unwrap();
    for id in ["a", "c"] {
        let mut whole = thread(id, &format!("Дело {id}"));
        // More of them than it tells at once.
        let turns: Vec<_> = (0..45).map(|n| {
            json!({"id":format!("{id}{n}"),"status":"completed","startedAt":yesterday + n,"completedAt":yesterday + n,"items":[
                {"type":"userMessage","id":"1","clientId":null,"content":[{"type":"text","text":format!("Слово {n}")}]},
                {"type":"agentMessage","id":"2","text":format!("Да {n}")}]})
        }).collect();
        whole["turns"] = json!(turns);
        std::fs::write(home.join(format!("thread-read-{id}.json")), json!({"thread":whole}).to_string()).unwrap();
    }
    let ended = desk.bring(Wish::default()).await;
    assert_eq!((ended.stage, ended.total, ended.added, ended.failed), (Stage::Done, 3, 2, 1));
    assert!(ended.problem.as_ref().is_some_and(|problem| problem.contains("Дело b")), "{ended:?}");
    let chats = desk.chats();
    assert_eq!(chats["Дело a"].members[0].account_id, codex.id);
    let (events, _) = desk.core.events(&chats["Дело c"].id, None, 500).unwrap();
    let words = |event: &ChatEvent| match &event.body {
        Body::User { text, .. } => Some(text.clone()),
        _ => None,
    };
    let said: Vec<String> = events.iter().filter_map(words).collect();
    assert_eq!(said, (0..45).map(|n| format!("Слово {n}")).collect::<Vec<_>>(), "all of it, in its order");
    // Asked again only that one is left.
    assert_eq!(desk.offer().await.total, 1);
}

#[test(flavor = "multi_thread")]
async fn new_ones_come_by_themselves_when_the_person_wants_it() {
    let desk = Desk::new().await;
    let here = desk.folder.clone();
    let hours_ago = |hours: i64| Timestamp::now() - SignedDuration::from_hours(hours);
    desk.talk_ago(1, &id(51), &here, &[("user", "Вчера"), YES]);
    desk.talk_ago(0, &id(52), &here, &[("user", "Сегодня"), YES]);
    let soon = || Timestamp::now() + SignedDuration::from_secs(60);
    desk.core.look_for_new_ones(false, soon()).await.unwrap();
    assert!(desk.chats().is_empty(), "nobody has asked for it");

    let wanted = serde_json::from_value(json!({ SETTING: hours_ago(3).to_string() })).unwrap();
    desk.core.set(&wanted).unwrap();
    desk.core.look_for_new_ones(false, hours_ago(1)).await.unwrap();
    assert!(desk.chats().is_empty(), "somebody is still talking there");
    desk.core.look_for_new_ones(false, soon()).await.unwrap();
    assert_eq!(desk.chats().into_keys().collect::<Vec<_>>(), ["Сегодня"], "and what was before stays where it is");
    assert_eq!(desk.core.state().unwrap().bringing, None, "that is no news either");

    // What is said there later is here as well, before the program throws it away.
    desk.talk_now(&id(52), &[("user", "И ещё"), YES]);
    desk.core.look_for_new_ones(false, soon()).await.unwrap();
    let chat = desk.chats().remove("Сегодня").unwrap();
    assert!(desk.shown(&chat).contains(&"я: И ещё".to_owned()) && !chat.unread);
}

/// How long it takes, and how much memory, for somebody who has kept everything for years:
/// `cargo test --release -p gorynych-core --test bring -- --ignored --nocapture`
#[test(flavor = "multi_thread")]
#[ignore = "writes hundreds of megabytes, by hand"]
async fn thousands_come_in_a_minute_and_a_huge_one_does_not_fill_the_memory() {
    let desk = Desk::new().await;
    let folders: Vec<PathBuf> = (0..40).map(|n| desk.beside(&format!("Проект {n}"))).collect();
    let answer = "Готово, проверил запуском: всё собирается, тесты проходят. ".repeat(12);
    for n in 0..3000 {
        let words: Vec<(&str, &str)> = (0..40)
            .map(|n| {
                if n % 2 == 0 {
                    ("user", "Почини вход и проверь")
                } else {
                    ("assistant", answer.as_str())
                }
            })
            .collect();
        desk.talk_ago(n as i64 % 90, &id(1000 + n), &folders[n % 40], &words);
    }
    // What a command has printed is by far the most of a large one, and nobody needs it here.
    let huge = desk.claude().join(format!("projects/-some-folder/{}.jsonl", id(1000)));
    let mut lines = std::fs::OpenOptions::new().append(true).open(&huge).unwrap();
    let printed = "x".repeat(100_000);
    for n in 0..2000 {
        let line = json!({"type":"user","uuid":format!("r{n}"),"parentUuid":if n == 0 { format!("{}-39", id(1000)) } else { format!("r{}", n - 1) },"isSidechain":false,
            "timestamp":"2026-12-24T10:00:00Z","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":printed}]}});
        std::io::Write::write_all(&mut lines, (line.to_string() + "\n").as_bytes()).unwrap();
    }
    let memory = || {
        // SAFETY: it is only written to, and all zeros is a value of it.
        let mut used: libc::rusage = unsafe { std::mem::zeroed() };
        // SAFETY: it only writes into that struct.
        unsafe { libc::getrusage(libc::RUSAGE_SELF, &raw mut used) };
        used.ru_maxrss / 1_000_000
    };
    let before = memory();
    let clock = |what: &str, since: std::time::Instant| {
        println!("{what}: {:?}, {} MB more", since.elapsed(), memory() - before)
    };
    let since = std::time::Instant::now();
    assert_eq!(desk.offer().await.total, 3000);
    clock("the first look", since);
    let since = std::time::Instant::now();
    desk.offer().await;
    clock("the second look", since);
    let since = std::time::Instant::now();
    let mut heard = desk.core.subscribe(None).unwrap().1;
    desk.core.bring(Wish::default(), Mode::Program).unwrap();
    loop {
        match heard.recv().await.as_deref() {
            Ok(Push::Bringing { bringing: Some(now) }) if matches!(now.stage, Stage::Done | Stage::Stopped) => break,
            _ => {}
        }
    }
    clock("all of them", since);
    let since = std::time::Instant::now();
    let state = desk.core.state().unwrap();
    clock("the state", since);
    let size = serde_json::to_string(&state).unwrap().len();
    println!(
        "{} chats, {} KB for a page, {} MB on the disk",
        state.chats.len(),
        size / 1000,
        desk.data.join("gorynych.db").metadata().unwrap().len() / 1_000_000
    );
    let since = std::time::Instant::now();
    println!("found: {}", desk.core.find("почини вход").unwrap().hits.len());
    clock("a search", since);
    assert!(memory() - before < 700, "{} MB", memory() - before);
}
