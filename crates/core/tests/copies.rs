//! Copies of the chats, and everything back from one.

mod common;
#[path = "common/terminal.rs"]
mod terminal;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use common::{Desk, member};
use gorynych_core::begun::NewBegun;
use gorynych_core::bounds::{Bounds, Finish, Place};
use gorynych_core::copies::Copies;
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use gorynych_core::replies::Learning;
use gorynych_core::{Core, Fork, Paths};
use jiff::tz::TimeZone;
use jiff::{SignedDuration, Timestamp, ZonedDateTime};
use serde_json::json;
use tokio::test;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n and the rest of a picture";

fn in_days(days: i64) -> ZonedDateTime {
    (Timestamp::now() + SignedDuration::from_hours(24 * days)).to_zoned_datetime(TimeZone::system())
}

/// Every file of a zip by its name.
fn unzip(packed: &Path) -> BTreeMap<String, Vec<u8>> {
    let dir = tempfile::tempdir().unwrap();
    let done = Command::new("unzip").arg("-qq").arg(packed).arg("-d").arg(dir.path()).status().unwrap();
    assert!(done.success());
    let mut found = BTreeMap::new();
    let mut left = vec![dir.path().to_owned()];
    while let Some(path) = left.pop() {
        if path.is_dir() {
            left.extend(std::fs::read_dir(path).unwrap().map(|entry| entry.unwrap().path()));
        } else {
            let name = path.strip_prefix(dir.path()).unwrap().to_str().unwrap().to_owned();
            found.insert(name, std::fs::read(path).unwrap());
        }
    }
    found
}

/// Begins something with the copies, and says how it has ended.
async fn ended(core: &Arc<Core>, begin: impl FnOnce()) -> Copies {
    let mut heard = core.subscribe(None).unwrap().1;
    begin();
    let wait = async {
        loop {
            if let Push::Copies { copies } = heard.recv().await.unwrap().as_ref()
                && copies.doing.is_none()
            {
                return copies.clone();
            }
        }
    };
    tokio::time::timeout(common::PATIENCE, wait).await.unwrap()
}

impl Desk {
    async fn copy(&self) -> Copies {
        ended(&self.core, || self.core.begin_copy()).await
    }

    fn folder_of_copies(&self) -> PathBuf {
        self.core.copies().unwrap().folder.into()
    }
}

/// Another Mac that finds the folder with the copies.
struct NewMac {
    core: Arc<Core>,
    dir: tempfile::TempDir,
}

impl NewMac {
    fn new(copies: PathBuf) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let paths = Paths { copies, home: dir.path().join("Дом"), ..Paths::new(dir.path().join("data")) };
        Self { core: Core::open(&paths).unwrap(), dir }
    }

    /// One that is there, by its whole name.
    fn folder(&self, name: &str) -> String {
        let folder = self.dir.path().canonicalize().unwrap().join(name);
        std::fs::create_dir_all(&folder).unwrap();
        folder.to_str().unwrap().to_owned()
    }

    async fn takes_back(&self, name: &str) -> Copies {
        ended(&self.core, || self.core.return_from_copy(name).unwrap()).await
    }
}

/// What a chat is for the person: without what belongs to a Mac.
fn shown(core: &Core, chat: &Chat) -> serde_json::Value {
    let (events, _) = core.events(&chat.id, None, 500).unwrap();
    // One that speaks of another by its number is shown with the words of that one.
    let named = |seq: &i64| match events.iter().find(|event| event.seq == *seq) {
        Some(event) => json!(event.body),
        None => json!("no such event"),
    };
    let body = |body: &Body| match body {
        Body::Read { of, during } => json!([named(of), during.as_ref().map(named)]),
        body => json!(body),
    };
    let events: Vec<_> = events.iter().map(|event| json!([event.at, event.member_id, body(&event.body)])).collect();
    let members: Vec<_> = chat.members.iter().map(|member| (&member.id, &member.account_id, &member.role)).collect();
    json!([chat.title, chat.created_at, chat.updated_at, chat.archived, chat.unread, members, events])
}

fn by_title(core: &Core) -> BTreeMap<String, Chat> {
    core.state().unwrap().chats.into_iter().map(|chat| (chat.title.clone(), chat)).collect()
}

#[test(flavor = "multi_thread")]
async fn no_sign_in_no_key_and_no_device_goes_into_a_copy() {
    let mut desk = Desk::new().await;
    desk.core.create_account(Provider::Claude, "Работа").unwrap();
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Обычные слова");
    desk.turns(&[&chat.members[0].id]).await;
    // Everything of the kind that lies in the data, with a word by which it is found again.
    std::fs::write(desk.data.join("accounts/claude/Работа/.credentials.json"), "ТАЙНА-1").unwrap();
    desk.core.keep_own("the key for news", "ТАЙНА-2".as_bytes()).unwrap();
    // The password and the codes that let somebody in from outside, under the name that the service has for them (book.rs).
    desk.core.keep_own("the entrance", "ТАЙНА-11".as_bytes()).unwrap();
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute_batch(
        "INSERT INTO device(id, name, token, created, seen, passkey, born) VALUES('d', 'ТАЙНА-3', 'ТАЙНА-4', '', '', 'ТАЙНА-5', 0);
         INSERT INTO passkey(id, key, counter) VALUES('ТАЙНА-6', x'd0a2d090d099d09dd0902d37', 0);
         INSERT INTO link(code, expires) VALUES('ТАЙНА-8', 0);
         INSERT INTO push(device, endpoint, key, secret) VALUES('d', 'ТАЙНА-9', x'00', x'00');
         INSERT INTO done(key, answer, at) VALUES('k', 'ТАЙНА-10', '');",
    )
    .unwrap();
    let copies = desk.copy().await;
    assert_eq!((copies.list.len(), copies.problem), (1, None));
    let packed = unzip(&desk.folder_of_copies().join(&copies.list[0].name));
    assert_eq!(packed.keys().collect::<Vec<_>>(), ["about.json", "chats.db"]);
    let has =
        |words: &str| packed.values().any(|bytes| bytes.windows(words.len()).any(|part| part == words.as_bytes()));
    assert!(has("Обычные слова"));
    assert!(!has("ТАЙНА"), "something that opens a door has got into the copy");
    // And nobody else on this Mac can read it.
    use std::os::unix::fs::PermissionsExt as _;
    let rights = |path: &Path| path.metadata().unwrap().permissions().mode() & 0o777;
    assert_eq!(rights(&desk.folder_of_copies()), 0o700);
    assert_eq!(rights(&desk.folder_of_copies().join(&copies.list[0].name)), 0o600);
}

#[test(flavor = "multi_thread")]
async fn a_copy_that_was_made_while_the_clock_was_wrong_does_not_stop_all_others() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    assert!(desk.core.copy_if_due(&in_days(0)).await.unwrap());
    // The Mac believed that it was ten years later.
    let folder = PathBuf::from(desk.core.copies().unwrap().folder);
    let zips = std::fs::read_dir(&folder).unwrap().map(|entry| entry.unwrap().path());
    for zip in zips.filter(|path| path.extension().is_some_and(|end| end == "zip")) {
        let name = zip.file_name().unwrap().to_string_lossy().into_owned();
        std::fs::rename(&zip, folder.join(format!("203{}", &name[3..]))).unwrap();
    }
    let title = ChatChange { title: Some("Другое имя".into()), ..ChatChange::default() };
    desk.core.change_chat(&chat.id, &title).unwrap();
    assert!(desk.core.copy_if_due(&in_days(0)).await.unwrap(), "there would be no other copy for ten years");
    assert!(!desk.core.copy_if_due(&in_days(0)).await.unwrap(), "and still one a day is enough");
}

#[test(flavor = "multi_thread")]
async fn a_day_has_one_copy_while_nobody_works_and_only_when_something_is_new() {
    let mut desk = Desk::new().await;
    let core = desk.core.clone();
    let due = async |days: i64| core.copy_if_due(&in_days(days)).await.unwrap();
    assert!(!due(0).await, "there is nothing to keep yet");
    let chat = desk.chat(&["claude/own"]);
    let mine = chat.members[0].id.clone();
    desk.say(&chat, "Раз");
    desk.turns(&[&mine]).await;
    assert!(due(0).await);
    // By tomorrow nobody has changed anything. How the limits were spent does not count.
    assert!(!due(1).await);
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute("INSERT INTO spent(account, key, used, at) VALUES('claude/own', 'five_hour', 50, 1)", []).unwrap();
    assert!(!due(1).await);
    desk.core.change_chat(&chat.id, &ChatChange { title: Some("Другое имя".into()), ..ChatChange::default() }).unwrap();
    let tonight = in_days(0).with().hour(23).minute(59).second(59).build().unwrap();
    assert!(!core.copy_if_due(&tonight).await.unwrap(), "there is one of today, and the rest can wait until tomorrow");
    // Somebody is at work, and the copy waits. But not for ever.
    desk.say(&chat, "глухо");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    assert!(!due(1).await);
    assert!(due(4).await);
    let copies = desk.core.copies().unwrap();
    assert_eq!(copies.list.len(), 2);
    // Somebody has thrown them away. Nothing is new, and still there has to be one.
    std::fs::remove_dir_all(copies.folder).unwrap();
    assert!(due(5).await);
}

#[test(flavor = "multi_thread")]
async fn half_an_hour_of_writing_is_worth_a_copy_too() {
    let desk = Desk::new().await;
    desk.chat(&["claude/own"]);
    let due = async |days: i64| desk.core.copy_if_due(&in_days(days)).await.unwrap();
    assert!(due(0).await && !due(1).await);
    let version = Version { page: "page".into(), change: 1 };
    let begun = NewBegun { words: "Полчаса я собирал это".into(), version, ..NewBegun::default() };
    desk.core.keep_begun("one", &begun, "nobody").unwrap();
    assert!(due(1).await);
}

#[test(flavor = "multi_thread")]
async fn a_new_mac_gets_everything_back_and_goes_on_from_there() {
    let mut desk = Desk::new().await;
    // It is erased again, and from here on every event has another number than it gets on a new Mac.
    let erased = desk.chat(&["claude/own"]);
    desk.say(&erased, "Лишнее");
    desk.turns(&[&erased.members[0].id]).await;
    desk.core.change_chat(&erased.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&erased.id).unwrap();
    let work = desk.core.create_account(Provider::Codex, "Работа").unwrap();
    let checker = desk.core.state().unwrap().roles[1].id.clone();
    let members = vec![NewMember { role: Some(checker), ..member("claude/own") }, member(&work.id)];
    let chat = desk.core.create_chat(&desk.project, &members, None).unwrap();
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    let picture = desk.core.keep_file("Снимок экрана.png", PNG, Some(Extent { width: 9, height: 9 })).unwrap();
    desk.core.say_with(&chat.id, "Кодовое слово: сова", std::slice::from_ref(&picture.id), &ids).unwrap();
    desk.turns(&[&ids[0], &ids[1]]).await;
    let old = desk.chat(&["claude/own"]);
    desk.say(&old, "Давнее дело");
    desk.turns(&[&old.members[0].id]).await;
    desk.core.change_chat(&old.id, &ChatChange { archived: Some(true), ..ChatChange::default() }).unwrap();
    let thrown = desk.chat(&["claude/own"]);
    desk.core.change_chat(&thrown.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    // How far agents go by themselves is said anew on another Mac: whoever has made a copy must not decide that for whoever opens it.
    let settings = json!({ "theme": "dark", "mode": "full", "allowed": ["figma/use_figma"] });
    desk.core.set(&serde_json::from_value(settings).unwrap()).unwrap();
    desk.core.keep_repeat(None, &chat.id, "Утро", &ids, Rule::Every { minutes: 60 }, true).unwrap();
    // A message that was read in the middle of an answer, and an overview that knows everything there is.
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute_batch(
        "INSERT INTO event(chat, member, at, kind, body)
            SELECT chat, NULL, at, 'read', json_object('kind', 'read', 'of', seq, 'during', seq + 1) FROM event
            WHERE kind = 'user'",
    )
    .unwrap();
    db.execute_batch("INSERT INTO digest SELECT id, json_object('seq', (SELECT max(seq) FROM event)) FROM project")
        .unwrap();
    drop(db);
    desk.core.change_learned(Learning::Never { words: "Запушь".into() }).unwrap();
    let copies = desk.copy().await;

    let mac = NewMac::new(desk.folder_of_copies());
    mac.core.learned().unwrap();
    let found = mac.core.copies().unwrap();
    assert_eq!((found.list.as_slice(), found.is_usual), (copies.list.as_slice(), true), "it finds what is there");
    let inside = mac.core.look_into_copy(&found.list[0].name).unwrap();
    assert_eq!((inside.chats, inside.missing), (2, 2));
    let after = mac.takes_back(&found.list[0].name).await;
    let returned = after.returned.unwrap();
    assert_eq!((after.problem, returned.chats, returned.asks_again), (None, 2, true));
    assert_eq!(json!(returned)["asksAgain"], true, "the page reads it under this name and tells the person");

    let (before, now) = (by_title(&desk.core), by_title(&mac.core));
    assert_eq!(now.len(), 2, "what was in the trash is not wanted back");
    for (title, chat) in &now {
        let (there, here) = (shown(&desk.core, &before[title]), shown(&mac.core, chat));
        assert_eq!(here, there, "{title}");
        assert!(!here.to_string().contains("no such event"), "{here}");
    }
    assert_eq!(mac.core.find("кодовое").unwrap().hits.len(), desk.core.find("кодовое").unwrap().hits.len());
    let state = mac.core.state().unwrap();
    assert_eq!((state.projects.len(), state.settings["theme"].as_str()), (1, Some("dark")));
    assert_eq!((state.settings.get("mode"), state.settings.get("allowed")), (None, None));
    assert!(state.repeats.len() == 1 && !state.repeats[0].on, "nothing begins to speak by itself");
    // The subscription is there by its name, and waits for the person to sign in.
    let account = state.accounts.iter().find(|account| account.id == work.id).unwrap();
    assert_eq!(account.status, AccountStatus::SignedOut);
    assert_eq!(std::fs::read(mac.core.kept_file(&picture.id, false).unwrap().path).unwrap(), PNG);

    // Nothing was said since the overview was written, and the first word makes it old.
    let overview = |project: &str| mac.core.digest(project).unwrap().seq;
    let all = now.values().flat_map(|chat| mac.core.events(&chat.id, None, 500).unwrap().0);
    // That somebody has read a message is no word.
    let words = all.filter(|event| !matches!(event.body, Body::Read { .. }));
    assert_eq!(Some(overview(&state.projects[0].id)), words.map(|event| event.seq).max());

    // What was not wanted there is not offered here either.
    mac.core.change_learned(Learning::Never { words: "Проверь".into() }).unwrap();
    let kept: serde_json::Value = serde_json::from_slice(&mac.core.own("replies").unwrap().unwrap()).unwrap();
    assert_eq!(kept["never"], json!(["Запушь", "Проверь"]));

    // Somebody can go on with it at once, and what comes next is kept as well.
    let chat = &now["Кодовое слово: сова"];
    let mut heard = mac.core.subscribe(None).unwrap().1;
    mac.core.say(&chat.id, "что слышал", &[chat.members[0].id.clone()]).unwrap();
    let answered = async {
        while !matches!(
            heard.recv().await.unwrap().as_ref(),
            Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } }
        ) {}
    };
    tokio::time::timeout(common::PATIENCE, answered).await.unwrap();
    assert!(mac.core.copy_if_due(&in_days(1)).await.unwrap());
}

#[test(flavor = "multi_thread")]
async fn the_overview_of_a_chat_comes_back_with_it_and_its_lines_still_lead_to_their_messages() {
    let mut desk = Desk::new().await;
    let (other, chat) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    for (chat, words) in [(&other, "Другое"), (&chat, "Вход без пароля")] {
        desk.say(chat, words);
        desk.turns(&[&chat.members[0].id]).await;
    }
    // It is erased, so every event has another number here than it gets on a new Mac.
    desk.core.change_chat(&other.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&other.id).unwrap();
    let numbers = |core: &Core| {
        let (events, _) = core.events(&chat.id, None, 100).unwrap();
        let asked = events.iter().find(|event| matches!(event.body, Body::User { .. })).unwrap().seq;
        (asked, events.last().unwrap().seq)
    };
    let (asked, last) = numbers(&desk.core);
    let brief = json!({ "at": "2026-12-24T10:00:00.000Z", "about": "Вход", "stands": "Осталось проверить", "seq": last,
        "left": [{ "id": "a", "text": "Проверить на iPhone", "done": false, "byHand": true, "from": asked }] });
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute("INSERT INTO digest(project, body) VALUES(?, ?)", [&chat.id, &brief.to_string()]).unwrap();
    drop(db);
    let copies = desk.copy().await;

    let mac = NewMac::new(desk.folder_of_copies());
    mac.takes_back(&copies.list[0].name).await;
    let back = mac.core.brief(&chat.id).unwrap();
    let (now, end) = numbers(&mac.core);
    assert_ne!((now, end), (asked, last), "the test needs other numbers");
    assert_eq!((back.left[0].from, back.seq), (Some(now), end));
    assert_eq!((back.left[0].text.as_str(), back.left[0].by_hand), ("Проверить на iPhone", true));
    assert_eq!(by_title(&mac.core)["Вход без пароля"].stands.as_deref(), Some("Осталось проверить"));
}

#[test(flavor = "multi_thread")]
async fn what_is_here_stays_as_it_is_when_something_comes_back() {
    let mut desk = Desk::new().await;
    let chats = [desk.chat(&["claude/own"]), desk.chat(&["claude/own"])];
    for (chat, words) in chats.iter().zip(["Раз", "Два"]) {
        desk.say(chat, words);
        desk.turns(&[&chat.members[0].id]).await;
        desk.core.saw(&chat.id, desk.core.events(&chat.id, None, 100).unwrap().0.last().unwrap().seq).unwrap();
    }
    let first = desk.copy().await.list.remove(0);
    let change = |id: &str, change: ChatChange| desk.core.change_chat(id, &change).unwrap();
    change(&chats[0].id, ChatChange { deleted: Some(true), ..ChatChange::default() });
    desk.core.erase_chat(&chats[0].id).unwrap();
    change(&chats[1].id, ChatChange { title: Some("Два, по-новому".into()), ..ChatChange::default() });
    let third = desk.chat(&["claude/own"]);
    desk.say(&third, "Три");
    desk.turns(&[&third.members[0].id]).await;
    let last = desk.core.events(&third.id, None, 100).unwrap().0.last().unwrap().seq;

    assert_eq!(desk.core.look_into_copy(&first.name).unwrap().missing, 1);
    let begin = || {
        desk.core.return_from_copy(&first.name).unwrap();
        assert!(desk.core.return_from_copy(&first.name).is_err(), "one after another");
    };
    let after = ended(&desk.core, begin).await;
    assert_eq!(after.returned.as_ref().unwrap().chats, 1);
    assert_eq!(after.list.len(), 2, "first what was here was kept as well, under a name of its own: {:?}", after.list);
    assert_eq!(by_title(&desk.core).into_keys().collect::<Vec<_>>(), ["Два, по-новому", "Раз", "Три"]);
    let back = by_title(&desk.core).remove("Раз").unwrap();
    let events = desk.core.events(&back.id, None, 100).unwrap().0;
    assert!(events[0].seq > last, "no number means two things for a page that is open");
    assert!(!back.unread && events.len() == 3, "what was read then is read now");
    // Once more there is nothing to bring.
    assert_eq!(desk.core.look_into_copy(&first.name).unwrap().missing, 0);
}

/// Says something in a chat at another place than its end, and waits for the answer. Gives the words of it.
async fn answered(core: &Arc<Core>, chat: &Chat, instead: i64, text: &str) -> String {
    let (member, mut heard) = (chat.members[0].id.clone(), core.subscribe(None).unwrap().1);
    let (key, to) = (format!("{} {instead}", chat.id), vec![member]);
    let message = NewMessage { key, text: text.into(), to, instead: Some(instead), ..NewMessage::default() };
    core.say_there(&chat.id, &message).await.unwrap();
    let wait = async {
        let mut words = String::new();
        loop {
            let push = heard.recv().await.unwrap();
            let Push::Event { event } = push.as_ref() else { continue };
            match &event.body {
                Body::Answer { text } => words.clone_from(text),
                Body::Turn { .. } => return words,
                _ => {}
            }
        }
    };
    tokio::time::timeout(common::PATIENCE, wait).await.unwrap()
}

#[test(flavor = "multi_thread")]
async fn every_version_of_a_chat_comes_back_and_a_branch_leads_to_the_same_place() {
    const COUNT: &str = "который раз";
    let mut desk = Desk::new().await;
    // It is erased again, so every event has another number on the new Mac.
    let erased = desk.chat(&["claude/own"]);
    for text in ["Лишнее", "И это"] {
        desk.say(&erased, text);
        desk.turns(&[&erased.members[0].id]).await;
    }
    desk.core.change_chat(&erased.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&erased.id).unwrap();
    let chat = desk.chat(&["claude/own"]);
    let mut asked = Vec::new();
    for _ in 0..3 {
        asked.push(desk.say_at_once(&chat, COUNT));
        desk.turns(&[&chat.members[0].id]).await;
    }
    // The second message is another one now, and the first way has the third.
    assert_eq!(answered(&desk.core, &chat, asked[1], "иначе\nкоторый раз").await, "раз 2");
    let from = Fork { way: None, seq: asked[0], with_answers: true, only: None };
    let own = desk.core.fork(&chat.id, &from).unwrap();
    desk.core.change_chat(&own.id, &ChatChange { title: Some("Ветка".into()), ..ChatChange::default() }).unwrap();
    let copy = desk.copy().await.list.remove(0);

    let mac = NewMac::new(desk.folder_of_copies());
    let after = mac.takes_back(&copy.name).await;
    assert_eq!((after.problem, after.returned.unwrap().chats), (None, 2));
    let (before, now) = (by_title(&desk.core), by_title(&mac.core));
    for (title, chat) in &now {
        assert_eq!(shown(&mac.core, chat), shown(&desk.core, &before[title]), "{title}");
    }
    let words = |core: &Core, chat: &Chat| {
        let old = chat.versions[0].ways[0].clone().unwrap();
        let events = core.look_at_way(&chat.id, &old).unwrap().events;
        events.into_iter().map(|event| (event.at, json!(event.body))).collect::<Vec<_>>()
    };
    let (there, here) = (&before[COUNT], &now[COUNT]);
    assert_eq!((here.versions[0].ways.len(), words(&mac.core, here)), (2, words(&desk.core, there)));
    assert_ne!(here.versions[0].seq, there.versions[0].seq, "the test needs other numbers");
    // It leads to the message that was changed, and the branch to the one before.
    let text = |core: &Core, chat: &Chat, seq: i64| {
        let events = core.events(&chat.id, None, 100).unwrap().0;
        events.into_iter().find(|event| event.seq == seq).map(|event| (event.at, json!(event.body)))
    };
    let place = text(&mac.core, here, here.versions[0].seq);
    assert!(place.is_some() && place == text(&desk.core, there, there.versions[0].seq));
    let (branch, first) = (now["Ветка"].branch.clone().unwrap(), before["Ветка"].branch.clone().unwrap());
    assert_eq!(branch.chat_id, chat.id);
    let place = text(&mac.core, here, branch.seq);
    assert!(place.is_some() && place == text(&desk.core, there, first.seq));
    assert_eq!(text(&mac.core, &now["Ветка"], branch.end), text(&desk.core, &before["Ветка"], first.end));

    // And whoever goes back there has an agent that remembers what was said until then.
    let old = here.versions[0].ways[0].clone().unwrap();
    mac.core.go_on_with_way(&chat.id, &old).await.unwrap();
    let events = mac.core.events(&chat.id, None, 100).unwrap().0;
    let last = events.iter().rfind(|event| matches!(event.body, Body::User { .. })).unwrap().seq;
    assert_eq!(answered(&mac.core, here, last, COUNT).await, "раз 3");
}

#[test(flavor = "multi_thread")]
async fn what_was_begun_and_not_sent_comes_back_with_its_chat_and_its_files() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let file = desk.core.keep_file("смета.txt", b"12", None).unwrap();
    let version = Version { page: "page".into(), change: 1 };
    let in_chat = NewBegun {
        chat_id: Some(chat.id.clone()),
        words: "Проверь итог".into(),
        files: vec![file.id.clone()],
        version: version.clone(),
        ..NewBegun::default()
    };
    desk.core.keep_begun("one", &in_chat, "nobody").unwrap();
    let in_none = NewBegun { words: "Новая задача".into(), version, ..NewBegun::default() };
    desk.core.keep_begun("two", &in_none, "nobody").unwrap();
    let copy = desk.copy().await.list.remove(0).name;
    let begun = |core: &Core| {
        let mut all: Vec<_> = core.state().unwrap().begun.into_iter().map(|one| (one.words, one.files.len())).collect();
        all.sort();
        all
    };

    let mac = NewMac::new(desk.folder_of_copies());
    let mut heard = mac.core.subscribe(None).unwrap().1;
    mac.takes_back(&copy).await;
    let both = [("Новая задача".to_owned(), 0), ("Проверь итог".to_owned(), 1)];
    assert_eq!(begun(&mac.core), both);
    assert_eq!(std::fs::read(mac.core.kept_file(&file.id, false).unwrap().path).unwrap(), b"12");
    let told = std::iter::from_fn(|| heard.try_recv().ok()).filter(|push| matches!(**push, Push::Begun { .. })).count();
    assert_eq!(told, 2, "a page that is open hears of it");

    // Here the task has become a chat since, and the chat was erased.
    desk.core.end_begun("two").unwrap();
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(begun(&desk.core).is_empty());
    ended(&desk.core, || desk.core.return_from_copy(&copy).unwrap()).await;
    assert_eq!(begun(&desk.core), both[1..], "only with its chat, and not what is over");
}

/// Somebody has changed a few things since the copy, and wants only an old chat back.
#[test(flavor = "multi_thread")]
async fn with_a_chat_comes_what_it_needs_and_no_old_setting() {
    let mut desk = Desk::new().await;
    let core = desk.core.clone();
    let set = |changes: serde_json::Value| core.set(changes.as_object().unwrap()).unwrap();
    let [calls, notes, other] = ["Созвоны", "Заметки", "Другой проект"].map(|name| {
        let folder = desk.folder.with_file_name(name);
        std::fs::create_dir_all(&folder).unwrap();
        folder.to_str().unwrap().to_owned()
    });
    let roles: Vec<String> =
        ["Редактор", "Лишняя"].map(|name| core.keep_role(None, name, "Правь тексты", None).unwrap().id).into();
    set(json!({"mode":"program"}));
    desk.chat(&["claude/own"]);
    core.set_shared_sources(std::slice::from_ref(&calls)).unwrap();
    core.set_sources(&desk.project, std::slice::from_ref(&notes)).unwrap();
    let away = core.add_project(&other).unwrap();
    core.set_sources(&away.id, std::slice::from_ref(&notes)).unwrap();
    let written = NewMember { role: Some(roles[0].clone()), ..member("claude/own") };
    let chat = core.create_chat(&away.id, &[written], None).unwrap();
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);

    core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    core.erase_chat(&chat.id).unwrap();
    for role in &roles {
        core.drop_role(role).unwrap();
    }
    set(json!({"mode":null}));
    core.set_shared_sources(&[]).unwrap();
    core.set_sources(&desk.project, &[]).unwrap();
    ended(&core, || core.return_from_copy(&copy.name).unwrap()).await;
    let state = core.state().unwrap();
    let back = state.chats.iter().find(|back| back.id == chat.id).unwrap();
    assert_eq!(back.members[0].role.as_ref(), Some(&roles[0]), "who it was is known again");
    let has = |role: &String| state.roles.iter().any(|known| known.id == *role);
    assert!(has(&roles[0]) && !has(&roles[1]), "and nobody else comes along");
    assert_eq!(state.settings.get("mode"), None, "no agent has more rights than before");
    let sources: Vec<_> = state.projects.iter().map(|project| (project.id == desk.project, &project.sources)).collect();
    assert!(sources.contains(&(true, &vec![])) && state.sources.is_empty(), "{sources:?} {:?}", state.sources);
}

/// Otherwise an agent would go further on the new Mac than it was let on the old one.
#[test(flavor = "multi_thread")]
async fn how_far_agents_go_comes_back_with_everything_else() {
    let mut desk = Desk::new().await;
    let line = |finish| Bounds { finish: Some(finish), ..Bounds::default() };
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let due = async |days: i64| desk.core.copy_if_due(&in_days(days)).await.unwrap();
    assert!(due(0).await && !due(1).await);
    desk.core.set_bounds(Place::Everywhere, &line(Finish::Commit)).unwrap();
    desk.core.set_bounds(Place::Project(&desk.project), &line(Finish::Draft)).unwrap();
    desk.core.set_bounds(Place::Chat(&chat.id), &line(Finish::Files)).unwrap();
    assert!(due(1).await, "it is worth a copy");
    let copy = desk.copy().await.list.remove(0);

    let mac = NewMac::new(desk.folder_of_copies());
    mac.takes_back(&copy.name).await;
    let state = mac.core.state().unwrap();
    let of_project = &state.bounds.projects[&state.projects[0].id];
    let found = (&state.bounds.everywhere, of_project, &state.bounds.chats[&chat.id]);
    assert_eq!(found, (&line(Finish::Commit), &line(Finish::Draft), &line(Finish::Files)));

    // Where somebody is at work already only the chat has what it had.
    desk.chat(&["claude/own"]);
    desk.core.set_bounds(Place::Everywhere, &Bounds::default()).unwrap();
    desk.core.set_bounds(Place::Project(&desk.project), &line(Finish::Ready)).unwrap();
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&chat.id).unwrap();
    ended(&desk.core, || desk.core.return_from_copy(&copy.name).unwrap()).await;
    let bounds = desk.core.state().unwrap().bounds;
    let found = (&bounds.everywhere, &bounds.projects[&desk.project], &bounds.chats[&chat.id]);
    assert_eq!(found, (&Bounds::default(), &line(Finish::Ready), &line(Finish::Files)));
}

#[test(flavor = "multi_thread")]
async fn on_a_mac_with_another_home_folder_the_projects_lie_where_they_lie_there() {
    let desk = Desk::new().await;
    let outside = desk.folder.to_str().unwrap();
    let inside = |mac: &NewMac| mac.folder("Дом/Проекты/сайт");
    let old = NewMac::new(desk.folder_of_copies());
    let projects = [inside(&old).as_str(), outside].map(|folder| old.core.add_project(folder).unwrap().id);
    let chat_in = |project: &String| old.core.create_chat(project, &[member("claude/own")], None).unwrap().id;
    let ids = projects.each_ref().map(chat_in);
    let moved = chat_in(&projects[0]);
    old.core.move_chat(&moved, &projects[1], None).await.unwrap();
    old.core.set_shared_sources(&[inside(&old)]).unwrap();
    let copy = ended(&old.core, || old.core.begin_copy()).await.list.remove(0);

    let new = NewMac::new(desk.folder_of_copies());
    // It has been added there already, by hand.
    let known = new.core.add_project(&inside(&new)).unwrap();
    new.takes_back(&copy.name).await;
    let state = new.core.state().unwrap();
    let of = |id: &String| {
        let chat = state.chats.iter().find(|chat| chat.id == *id).unwrap();
        state.projects.iter().find(|project| project.id == chat.project_id).unwrap()
    };
    assert_eq!(of(&ids[0]).id, known.id);
    assert_eq!(of(&ids[1]).path, outside, "what lies elsewhere is where it was");
    assert_eq!(state.sources, [inside(&new)]);
    // One that has moved still knows from where, because what was said before means files over there.
    assert_eq!(of(&moved).path, outside);
    let (events, _) = new.core.events(&moved, None, 10).unwrap();
    let Body::Moved { from, to } = &events[0].body else { panic!("{events:?}") };
    assert_eq!((&from.project_id, &from.folder, &to.folder), (&known.id, &inside(&new), &outside.to_owned()));
}

#[test(flavor = "multi_thread")]
async fn a_chat_of_the_terminal_comes_back_and_still_knows_what_it_has_seen() {
    let desk = Desk::new().await;
    let id = "91111111-1111-4111-8111-111111111111";
    desk.talk_ago(1, id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Да")]);
    let session = desk.listed().await.remove(0);
    let chat = desk.core.open_session(&terminal::open(&session, vec![])).await.unwrap();
    let copy = desk.copy().await.list.remove(0);
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&chat.id).unwrap();
    ended(&desk.core, || desk.core.return_from_copy(&copy.name).unwrap()).await;
    desk.core.catch_up(&chat.id);
    assert_eq!(desk.shown(&chat), ["я: Раз", "он: Да", "Done"], "nothing comes from the terminal a second time");
    desk.talk_now(id, &[("user", "Два, там"), ("assistant", "Да")]);
    desk.core.catch_up(&chat.id);
    assert_eq!(desk.shown(&chat)[3..], ["я: Два, там", "он: Да", "Done"], "and it goes on");
    assert_eq!(desk.listed().await[0].chat_id.as_ref(), Some(&chat.id));
}

#[test(flavor = "multi_thread")]
async fn a_picture_lies_once_beside_all_copies_and_goes_with_the_last_one() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let to = [chat.members[0].id.clone()];
    let picture = desk.core.keep_file("Снимок.png", PNG, Some(Extent { width: 9, height: 9 })).unwrap();
    desk.core.say_with(&chat.id, "Вот", std::slice::from_ref(&picture.id), &to).unwrap();
    desk.turns(&[&to[0]]).await;
    desk.copy().await;
    let copies = desk.copy().await;
    let folder = desk.folder_of_copies();
    let files = || std::fs::read_dir(folder.join("Files")).map_or(0, |all| all.count());
    assert_eq!((copies.list.len(), files()), (2, 2), "the picture and what is known about it");
    assert!(copies.files >= PNG.len() as u64);
    // Both copies are old by now, the chat was erased, and many days have passed.
    let kept = folder.join(&copies.list[0].name);
    for day in 10..13 {
        std::fs::copy(&kept, folder.join(format!("2026-08-{day} 10.00.zip"))).unwrap();
    }
    for copy in &copies.list {
        std::fs::remove_file(folder.join(&copy.name)).unwrap();
    }
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&chat.id).unwrap();
    let other = desk.chat(&["claude/own"]);
    desk.say(&other, "Другое");
    desk.turns(&[&other.members[0].id]).await;
    let of_now = desk.copy().await.list.remove(0);
    assert_eq!(files(), 2, "an older copy still needs it");
    for month in 9..=11 {
        for day in [3, 10, 17, 24] {
            std::fs::copy(folder.join(&of_now.name), folder.join(format!("2026-{month:02}-{day:02} 10.00.zip")))
                .unwrap();
        }
    }
    let unread = folder.join("2026-12-01 10.00.zip");
    std::fs::write(&unread, "still on its way from the cloud").unwrap();
    let left = desk.copy().await;
    assert!(left.list.iter().all(|copy| !copy.name.starts_with("2026-08")), "{:?}", left.list);
    assert_eq!(files(), 2, "nobody knows what the one needs that cannot be read");
    std::fs::remove_file(unread).unwrap();
    desk.copy().await;
    assert_eq!(files(), 0, "nobody has a copy of that chat any more");
}

#[test(flavor = "multi_thread")]
async fn copies_of_another_mac_are_not_thrown_away() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);
    let folder = desk.folder_of_copies();
    for day in 1..=9 {
        std::fs::copy(folder.join(&copy.name), folder.join(format!("2025-01-0{day} 10.00.zip"))).unwrap();
    }
    // Somebody begins anew and has not taken anything back yet.
    let mac = NewMac::new(folder.clone());
    let project = mac.core.add_project(desk.folder.to_str().unwrap()).unwrap();
    mac.core.create_chat(&project.id, &[member("claude/own")], None).unwrap();
    assert!(mac.core.copy_if_due(&in_days(1)).await.unwrap());
    assert_eq!(mac.core.copies().unwrap().list.len(), 11);
}

#[test(flavor = "multi_thread")]
async fn the_folder_can_be_another_one_but_not_one_that_goes_with_the_app() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let before = desk.copy().await;
    let cloud = desk.folder.with_file_name("Облако");
    std::fs::create_dir(&cloud).unwrap();
    let copies = desk.core.set_copies_folder(cloud.to_str()).await.unwrap();
    // Between other things of the person it gets a place of its own.
    assert_eq!((copies.folder.as_str(), copies.is_usual), (cloud.join("Gorynych Backups").to_str().unwrap(), false));
    assert!(copies.list.is_empty());
    assert!(desk.core.copy_if_due(&in_days(0)).await.unwrap(), "there is none in the new place yet");
    let inside = desk.data.join("files");
    std::fs::create_dir_all(&inside).unwrap();
    let refused = desk.core.set_copies_folder(inside.to_str()).await.unwrap_err().to_string();
    assert!(refused.contains("пропадёт вместе с приложением"), "{refused}");
    // The same folder chosen once more, and back to the usual one, where the old copies still are.
    let again = desk.core.set_copies_folder(Some(&copies.folder)).await.unwrap();
    assert_eq!((again.folder.as_str(), again.list.len()), (copies.folder.as_str(), 1));
    let usual = desk.core.set_copies_folder(None).await.unwrap();
    assert_eq!((usual.is_usual, usual.list), (true, before.list));
    // One that is not there any more is said, and does not stand in the way of the next one.
    desk.core.set_copies_folder(cloud.to_str()).await.unwrap();
    std::fs::remove_dir_all(&cloud).unwrap();
    std::fs::write(&cloud, "a file").unwrap();
    let failed = desk.copy().await;
    assert!(failed.problem.as_ref().is_some_and(|problem| problem.contains("Не удалось создать")), "{failed:?}");
    desk.core.set_copies_folder(None).await.unwrap();
    assert_eq!(desk.copy().await.problem, None);
}

#[test(flavor = "multi_thread")]
async fn a_copy_that_cannot_be_read_is_refused_in_words() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);
    let folder = desk.folder_of_copies();
    std::fs::write(folder.join("2026-01-01 10.00.zip"), "no zip at all").unwrap();
    let words = |name: &str| desk.core.look_into_copy(name).unwrap_err().to_string();
    assert_eq!(words("2026-01-01 10.00.zip"), "Эта копия не читается");
    assert_eq!(words("2026-01-02 10.00.zip"), "Такой копии больше нет");
    assert_eq!(words("../../gorynych.db"), "Такой копии нет");
    // One that a newer app has written.
    let dir = tempfile::tempdir().unwrap();
    let unpacked =
        Command::new("unzip").arg("-qq").arg(folder.join(&copy.name)).arg("-d").arg(dir.path()).status().unwrap();
    assert!(unpacked.success());
    let db = rusqlite::Connection::open(dir.path().join("chats.db")).unwrap();
    db.pragma_update(None, "user_version", 1000).unwrap();
    drop(db);
    let newer = folder.join("2027-01-01 10.00.zip");
    let packed = Command::new("zip").args(["-q", "-r"]).arg(&newer).arg(".").current_dir(dir.path()).status().unwrap();
    assert!(packed.success());
    assert!(words("2027-01-01 10.00.zip").contains("более новый Горыныч"));
    // A problem while something comes back is told, and what is here is as it was.
    let after = ended(&desk.core, || desk.core.return_from_copy("2026-01-01 10.00.zip").unwrap()).await;
    assert_eq!((after.problem.as_deref(), after.returned), (Some("Эта копия не читается"), None));
    assert_eq!(by_title(&desk.core).len(), 1);
}

#[test(flavor = "multi_thread")]
async fn the_history_of_the_skills_comes_back_beside_what_is_there() {
    let mut desk = Desk::new().await;
    let file = desk.data.join("home/.claude/skills/tidy/SKILL.md");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let words = |text: &str| format!("---\nname: tidy\ndescription: Tidies up\n---\n{text}\n");
    for text in ["Раз", "Два"] {
        std::fs::write(&file, words(text)).unwrap();
        desk.core.library().unwrap();
    }
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);

    let mac = NewMac::new(desk.folder_of_copies());
    mac.takes_back(&copy.name).await;
    let kept = mac.core.library().unwrap().skills;
    let [skill] = kept.as_slice() else { panic!("{kept:?}") };
    assert!(skill.places.is_empty(), "on this Mac it does not lie yet, and it is among the deleted ones: {skill:?}");
    let opened = mac.core.open_skill(&skill.id, None).unwrap();
    assert_eq!(opened.versions.len(), 2);
    // Back once more nothing is there twice.
    mac.takes_back(&copy.name).await;
    assert_eq!(mac.core.open_skill(&skill.id, None).unwrap().versions.len(), 2);
    // A press brings it back to where it was, which here is another home.
    mac.core.restore_skill(&skill.id, &opened.versions[1].id).unwrap();
    let there = mac.dir.path().join("Дом/.claude/skills/tidy/SKILL.md");
    assert!(std::fs::read_to_string(there).unwrap().contains("Раз"));
}

#[test(flavor = "multi_thread")]
async fn all_chats_can_be_taken_away_as_files_that_anybody_can_read() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    let picture = desk.core.keep_file("Снимок: экран/1.png", PNG, Some(Extent { width: 9, height: 9 })).unwrap();
    desk.core.say_with(&chat.id, "Почини вход: a/b", std::slice::from_ref(&picture.id), &ids[..1]).unwrap();
    desk.turns(&[&ids[0]]).await;
    desk.core.say(&chat.id, "ошибка", &ids[1..]).unwrap();
    desk.turns(&[&ids[1]]).await;
    let other = desk.folder.with_file_name("Другой");
    std::fs::create_dir(&other).unwrap();
    let other = desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    desk.core.move_chat(&chat.id, &other, None).await.unwrap();
    desk.core.move_chat(&chat.id, &desk.project, None).await.unwrap();
    // Otherwise both would be of the same millisecond.
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    let same = desk.chat(&["claude/own"]);
    desk.core
        .change_chat(
            &same.id,
            &ChatChange {
                title: Some("Почини вход: a/b".into()), archived: Some(true), ..ChatChange::default()
            },
        )
        .unwrap();
    let thrown = desk.chat(&["claude/own"]);
    desk.core
        .change_chat(
            &thrown.id,
            &ChatChange { title: Some("Лишний".into()), deleted: Some(true), ..ChatChange::default() },
        )
        .unwrap();

    let exported = desk.core.export_chats().unwrap();
    let files = unzip(&exported.file);
    let day = in_days(0).date();
    // Two chats of one name get a number, the archive comes along, and the trash does not. The later one keeps its name.
    let name = format!("Чаты Горыныча/Мой проект/{day} Почини вход a b");
    let of_the_first = format!("{day} Почини вход a b 2");
    let beside = format!("Чаты Горыныча/Мой проект/Файлы {of_the_first}/{} {}", &picture.id[..8], picture.name);
    assert_eq!(files.keys().collect::<Vec<_>>(), [&format!("{name} 2.md"), &format!("{name}.md"), &beside]);
    assert_eq!(files[&beside], PNG);
    let text = String::from_utf8(files[&format!("{name} 2.md")].clone()).unwrap();
    let picture = format!("![{0}](<Файлы {of_the_first}/{1} {0}>)", picture.name, &picture.id[..8]);
    for part in [
        "# Почини вход: a/b\n",
        "- Кто отвечал: Claude, Codex\n",
        "### Я, ",
        &format!("_Кому: Claude_\n\nПочини вход: a/b\n\n{picture}"),
        "### Claude, ",
        "Ты сказал: Почини вход: a/b",
        "_Codex: ответ оборвался. You've hit your limit_",
        "_Чат переехал из Другой, теперь он в ",
    ] {
        assert!(text.contains(part), "{part} is not in {text}");
    }
    assert!(text.find("Ты сказал").unwrap() < text.find("ответ оборвался").unwrap());
}

#[test(flavor = "multi_thread")]
async fn after_a_return_that_has_failed_the_next_one_brings_everything_back() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "который раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list[0].name.clone();
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&chat.id).unwrap();
    // No room for what comes first, and then somebody has emptied the trash of the Mac.
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(common::PATIENCE).unwrap();
    let full = "CREATE TRIGGER full BEFORE INSERT ON setting BEGIN SELECT RAISE(ABORT, 'no room'); END;";
    disk.execute_batch(full).unwrap();
    let copies = ended(&desk.core, || desk.core.return_from_copy(&copy).unwrap()).await;
    assert!(copies.problem.is_some());
    disk.execute_batch("DROP TRIGGER full").unwrap();
    let copies = ended(&desk.core, || desk.core.return_from_copy(&copy).unwrap()).await;
    assert_eq!(copies.problem, None);
    assert_eq!(desk.core.chat(&chat.id).unwrap().title, "который раз");
}

/// Anybody may have packed it. What stands there under our names is looked at only when it is a plain file.
#[test(flavor = "multi_thread")]
async fn a_part_of_a_copy_that_is_a_link_is_not_followed() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);
    let packed = desk.folder_of_copies().join(&copy.name);
    let dir = tempfile::tempdir().unwrap();
    let done = |command: &mut Command| assert!(command.status().unwrap().success());
    done(Command::new("unzip").arg("-qq").arg(&packed).arg("-d").arg(dir.path()));
    let [part, other] = ["chats.db", "other.db"].map(|name| dir.path().join(name));
    std::fs::rename(&part, &other).unwrap();
    std::os::unix::fs::symlink(&other, &part).unwrap();
    std::fs::remove_file(&packed).unwrap();
    done(Command::new("zip").arg("-qy").arg(&packed).args(["about.json", "chats.db"]).current_dir(dir.path()));
    let refused = desk.core.look_into_copy(&copy.name).map(|inside| inside.chats).unwrap_err().to_string();
    assert!(refused.contains("не читается"), "{refused}");
}

/// `zip` writes like this by itself as soon as something in a copy has more than four gigabytes.
#[test(flavor = "multi_thread")]
async fn a_very_large_copy_is_packed_in_another_way_and_opens_as_well() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.say(&chat, "Раз");
    desk.turns(&[&chat.members[0].id]).await;
    let copy = desk.copy().await.list.remove(0);
    let packed = desk.folder_of_copies().join(&copy.name);
    let dir = tempfile::tempdir().unwrap();
    let done = |command: &mut Command| assert!(command.status().unwrap().success());
    done(Command::new("unzip").arg("-qq").arg(&packed).arg("-d").arg(dir.path()));
    std::fs::remove_file(&packed).unwrap();
    done(Command::new("zip").args(["-q", "-fz"]).arg(&packed).args(["about.json", "chats.db"]).current_dir(dir.path()));
    assert_eq!(desk.core.look_into_copy(&copy.name).unwrap().chats, 1);
}
