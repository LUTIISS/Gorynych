//! What makes the app the person's own, in a file: what is in it, what is not, and how it comes to another Mac.

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read as _, Write as _};
use std::path::Path;
use std::sync::Arc;

use common::Desk;
use gorynych_core::model::*;
use gorynych_core::profile::*;
use gorynych_core::provider::Provider;
use gorynych_core::replies::{By, Learning};
use gorynych_core::{Core, Paths};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::test;

/// Another Mac on its first day.
struct NewMac {
    core: Arc<Core>,
    dir: tempfile::TempDir,
}

impl NewMac {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        Self { core, dir }
    }

    fn home(&self) -> std::path::PathBuf {
        self.dir.path().join("data/home")
    }
}

fn all(inside: &Inside) -> Take {
    Take { id: inside.id.clone(), items: inside.items.iter().map(|item| (item.part, item.id.clone())).collect() }
}

fn item<'a>(inside: &'a Inside, part: Part, id: &str) -> &'a Item {
    let found = inside.items.iter().find(|item| item.part == part && item.id == id);
    found.unwrap_or_else(|| panic!("no {id} in {:#?}", inside.items))
}

fn unzip(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut found = BTreeMap::new();
    for place in 0..zip.len() {
        let mut file = zip.by_index(place).unwrap();
        let (name, mut content) = (file.name().unwrap().into_owned(), Vec::new());
        file.read_to_end(&mut content).unwrap();
        found.insert(name, content);
    }
    found
}

fn zip(parts: &BTreeMap<String, Vec<u8>>) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        zip.start_file(name.as_str(), zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// The same file after somebody has changed its paper.
fn rewritten(bytes: &[u8], change: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut parts = unzip(bytes);
    let mut paper: Value = serde_json::from_slice(&parts["profile.json"]).unwrap();
    change(&mut paper);
    parts.insert("profile.json".into(), paper.to_string().into_bytes());
    zip(&parts)
}

fn set(core: &Core, changes: Value) {
    core.set(changes.as_object().unwrap()).unwrap();
}

fn write_skill(home: &Path, shelf: &str, name: &str, text: &str) {
    let folder = home.join(shelf).join(name);
    std::fs::create_dir_all(&folder).unwrap();
    let text = format!("---\nname: {name}\ndescription: Does {name}\n---\n{text}\n");
    std::fs::write(folder.join("SKILL.md"), text).unwrap();
}

/// What is said on one day is no habit yet, so half of it was said yesterday.
fn two_days(desk: &Desk) {
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    let sql = "UPDATE event SET at = strftime('%Y-%m-%dT%H:%M:%fZ', at, '-1 day')
        WHERE seq <= (SELECT max(seq) / 2 FROM event)";
    db.execute(sql, []).unwrap();
}

/// Somebody who has worked here for a while.
async fn somebody() -> Desk {
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    for text in ["Раз", "Два"] {
        write_skill(&home, ".claude/skills", "tidy", text);
        desk.core.library().unwrap();
    }
    write_skill(&home, ".agents/skills", "Моя прогулка", "Иди");
    std::fs::create_dir_all(home.join(".claude/commands")).unwrap();
    std::fs::write(home.join(".claude/commands/ship.md"), "Отправь").unwrap();
    set(
        &desk.core,
        json!({ "theme": "dark", "keys": { "search": "mod+KeyP" }, "mode": "auto", "bubbles": ["Запушь"], "voiceWords": "Горыныч",
            "allowed": ["github/create_issue"], "pinned": ["p"], "voiceMicrophone": "Стол", "awake": false }),
    );
    desk.core.keep_role(None, "Редактор", "Правь тексты", Some(Mode::Edits)).unwrap();
    let calls = desk.folder.with_file_name("Созвоны");
    std::fs::create_dir_all(&calls).unwrap();
    desk.core.set_shared_sources(&[calls.to_str().unwrap().to_owned()]).unwrap();
    let chat = desk.chat(&["claude/own"]);
    let to = [chat.members[0].id.clone()];
    for _ in 0..4 {
        desk.core.say(&chat.id, "Проверь на телефоне", &to).unwrap();
        desk.turns(&[&to[0]]).await;
        desk.core.say(&chat.id, "/tidy всё", &to).unwrap();
        desk.turns(&[&to[0]]).await;
    }
    two_days(&desk);
    desk.core.keep_repeat(None, &chat.id, "Доброе утро", &to, Rule::Every { minutes: 60 }, true).unwrap();
    desk.core.change_learned(Learning::Never { words: "Спасибо, дальше".into() }).unwrap();
    desk
}

#[test(flavor = "multi_thread")]
async fn a_file_has_the_ways_of_the_person_and_nothing_that_opens_a_door() {
    let desk = somebody().await;
    desk.core.create_account(Provider::Claude, "ТАЙНА-1").unwrap();
    desk.core.keep_own("the key for news", "ТАЙНА-2".as_bytes()).unwrap();
    desk.core.keep_own("the entrance", "ТАЙНА-11".as_bytes()).unwrap();
    // The person has forgotten that keys lie among their skills.
    let skills = desk.data.join("home/.claude/skills");
    std::fs::write(skills.join("tidy/.env"), "ТАЙНА-3").unwrap();
    let key = format!("ghp_{}", "a1B2c3D4e5F6g7H8i9J0");
    write_skill(&desk.data.join("home"), ".claude/skills", "deploy", &format!("Войди с {key}"));
    desk.core.keep_role(None, "Выпуск", &format!("Ключ {key}"), None).unwrap();
    assert_eq!(desk.core.profile().unwrap().held, ["deploy", "tidy/.env", "Выпуск"]);
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let parts = unzip(&packed);
    let (pieces, names): (Vec<&str>, Vec<&str>) =
        parts.keys().map(String::as_str).partition(|name| name.contains("pieces"));
    assert_eq!(pieces.len(), 1, "only what is not in the folders any more");
    assert_eq!(
        names,
        [
            "history/ship.md.json",
            "history/tidy.json",
            "history/Моя прогулка.json",
            "profile.json",
            "signature",
            "skills/ship.md",
            "skills/tidy/SKILL.md",
            "skills/Моя прогулка/SKILL.md"
        ]
    );
    let paper: Value = serde_json::from_slice(&parts["profile.json"]).unwrap();
    assert_eq!(paper["settings"]["theme"], "dark");
    assert_eq!(paper["settings"]["folderHints"], json!(["Созвоны"]), "its name, and never where it is");
    assert_eq!(paper["settings"]["clockIdeas"][0]["text"], "Доброе утро");
    assert_eq!(paper["settings"]["usual"], json!([{ "provider": "claude" }]));
    assert_eq!(
        (&paper["phrases"][0]["words"], &paper["phrases"][0]["times"]),
        (&json!("Проверь на телефоне"), &json!(4))
    );
    assert_eq!(paper["never"], json!(["Спасибо, дальше"]));
    assert_eq!(
        paper["roles"],
        json!([{ "name": "Редактор", "words": "Правь тексты", "mode": "edits" }]),
        "not the first ones"
    );
    for name in ["pinned", "voiceMicrophone", "awake"] {
        assert!(paper["settings"][name].is_null(), "{name} belongs to this Mac");
    }
    assert!(paper["settings"]["language"].is_null(), "that of the system is nobody's choice");
    let whole = parts.values().flatten().copied().collect::<Vec<u8>>();
    let has = |words: &str| whole.windows(words.len()).any(|part| part == words.as_bytes());
    let secret = ["ТАЙНА", key.as_str(), desk.folder.to_str().unwrap(), "Ты сказал", "claude/own"];
    assert_eq!(secret.iter().find(|words| has(words)), None, "nothing of a chat, a folder or a subscription");
    // What was left out is not in it at all.
    let less = desk.core.profile_file(&BTreeSet::from([Part::Skills, Part::Phrases, Part::Allowed])).unwrap();
    let less = unzip(&less);
    assert_eq!(less.keys().collect::<Vec<_>>(), ["profile.json", "signature"]);
    let paper: Value = serde_json::from_slice(&less["profile.json"]).unwrap();
    assert!(paper["phrases"].as_array().unwrap().is_empty() && paper["settings"]["allowed"].is_null());
    assert!(paper["settings"]["bubbles"].is_null() && paper["settings"]["theme"] == "dark");
}

#[test(flavor = "multi_thread")]
async fn on_a_new_mac_everything_is_there_from_the_first_day_and_goes_again_with_one_press() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let mac = NewMac::new();
    let inside = mac.core.look_into_profile(&packed).unwrap();
    assert!(!inside.own, "this Mac has not made it");
    assert!(inside.items.iter().all(|item| item.how == How::New), "{:#?}", inside.items);
    let careful: Vec<(Part, &str)> =
        inside.items.iter().filter(|item| item.careful).map(|item| (item.part, item.id.as_str())).collect();
    let wanted = [
        (Part::Roles, "Редактор"),
        (Part::Skills, "ship.md"),
        (Part::Skills, "tidy"),
        (Part::Skills, "Моя прогулка"),
        (Part::Chats, "mode"),
        (Part::Allowed, "github/create_issue"),
    ];
    assert_eq!(careful, wanted, "nobody says yes to these in passing");
    assert!(item(&inside, Part::Skills, "tidy").there["text"].as_str().unwrap().contains("Два"));
    assert_eq!(mac.core.state().unwrap().settings.get("theme"), None, "it was only looked into");

    let taken = mac.core.take_profile(&all(&inside)).unwrap();
    assert_eq!((taken.problems.as_slice(), taken.parts[&Part::Skills]), ([].as_slice(), 3), "{taken:?}");
    let state = mac.core.state().unwrap();
    assert_eq!((state.settings["theme"].as_str(), state.settings["mode"].as_str()), (Some("dark"), Some("auto")));
    assert_eq!(
        (&state.settings["bubbles"], &state.settings["allowed"]),
        (&json!(["Запушь"]), &json!(["github/create_issue"]))
    );
    assert!(state.roles.iter().any(|role| role.name == "Редактор" && role.mode == Some(Mode::Edits)));
    let library = mac.core.library().unwrap().skills;
    let found: Vec<(&str, usize, u32)> =
        library.iter().map(|skill| (skill.name.as_str(), skill.places.len(), skill.versions)).collect();
    assert_eq!(
        found,
        [("ship", 1, 1), ("tidy", 1, 2), ("Моя прогулка", 1, 1)],
        "with their history, where their programs look"
    );
    assert!(
        mac.home().join(".agents/skills/Моя прогулка/SKILL.md").is_file()
            && mac.home().join(".claude/commands/ship.md").is_file()
    );
    // What was said there is offered here, though nobody has said it here yet.
    let learned = mac.core.learned().unwrap();
    assert_eq!(
        learned.iter().map(|one| (one.words.as_str(), one.by)).collect::<Vec<_>>(),
        [("Проверь на телефоне", By::Brought)]
    );
    assert!(mac.core.profile().unwrap().taken.is_some());

    // The person has changed one thing since. That one stays.
    set(&mac.core, json!({ "theme": "light" }));
    let back = mac.core.put_profile_back().unwrap();
    assert_eq!(back.kept, 1, "{back:?}");
    let state = mac.core.state().unwrap();
    let left: Vec<&str> = state.settings.keys().map(String::as_str).filter(|name| *name != "language").collect();
    assert_eq!((left, state.settings["theme"].as_str()), (vec!["theme"], Some("light")));
    assert!(state.roles.len() == 4 && mac.core.learned().unwrap().is_empty());
    assert!(mac.core.library().unwrap().skills.iter().all(|skill| skill.gone), "they can still be brought back");
    assert!(mac.core.profile().unwrap().taken.is_none() && mac.core.put_profile_back().is_err());
}

/// Up to 0.16 the model stood only beside whom the person takes most often, and there was no effort.
#[test(flavor = "multi_thread")]
async fn a_profile_from_an_older_version_brings_the_usual_models_along() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let usual = json!([{ "provider": "claude", "model": "opus" }, { "provider": "codex" }]);
    let old = rewritten(&packed, |paper| paper["settings"]["usual"] = usual);
    let mac = NewMac::new();
    let inside = mac.core.look_into_profile(&old).unwrap();
    mac.core.take_profile(&all(&inside)).unwrap();
    assert_eq!(mac.core.setting("minds"), Some(json!({ "claude": { "model": "opus" } })));
    mac.core.put_profile_back().unwrap();
    assert_eq!(mac.core.setting("minds"), None);

    // One that knows it by itself says it better.
    let new = rewritten(&old, |paper| paper["settings"]["minds"] = json!({ "claude": { "effort": "max" } }));
    let inside = mac.core.look_into_profile(&new).unwrap();
    mac.core.take_profile(&all(&inside)).unwrap();
    assert_eq!(mac.core.setting("minds"), Some(json!({ "claude": { "effort": "max" } })));
}

#[test(flavor = "multi_thread")]
async fn what_is_here_already_is_not_asked_about_and_what_differs_is_the_choice_of_the_person() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    // Its own file, a moment later: there is nothing to decide, and nobody has to be careful.
    let inside = desk.core.look_into_profile(&packed).unwrap();
    assert!(inside.own && inside.items.iter().all(|item| !item.careful));
    let new: Vec<&Item> = inside.items.iter().filter(|item| item.how != How::Same).collect();
    // What is worked out anew every time is not among the settings yet.
    assert!(new.iter().all(|item| ["usual", "Доброе утро", "Созвоны"].contains(&item.id.as_str())), "{new:#?}");

    set(&desk.core, json!({ "theme": "light", "bubbles": ["Дальше"] }));
    let editor = desk.core.state().unwrap().roles.into_iter().find(|role| role.name == "Редактор").unwrap();
    desk.core.keep_role(Some(&editor.id), "Редактор", "Правь тексты и цифры", None).unwrap();
    write_skill(&desk.data.join("home"), ".claude/skills", "tidy", "Три");
    desk.core.library().unwrap();
    let inside = desk.core.look_into_profile(&packed).unwrap();
    for (part, id) in [(Part::Look, "theme"), (Part::Roles, "Редактор"), (Part::Skills, "tidy")] {
        assert_eq!(item(&inside, part, id).how, How::Differs, "{id}");
    }
    assert_eq!(item(&inside, Part::Look, "theme").here, Some(json!("light")));

    // Only the skill and the phrase. Everything else stays as it is here.
    let some = Take {
        id: inside.id.clone(),
        items: vec![(Part::Skills, "tidy".into()), (Part::Phrases, "Запушь".into())],
    };
    let taken = desk.core.take_profile(&some).unwrap();
    assert_eq!(taken.parts, BTreeMap::from([(Part::Skills, 1), (Part::Phrases, 1)]));
    let settings = desk.core.state().unwrap().settings;
    assert_eq!((&settings["bubbles"], settings["theme"].as_str()), (&json!(["Дальше", "Запушь"]), Some("light")));
    let text = |desk: &Desk| std::fs::read_to_string(desk.data.join("home/.claude/skills/tidy/SKILL.md")).unwrap();
    assert!(text(&desk).contains("Два"));
    assert!(desk.core.take_profile(&some).is_err(), "a file is taken once");
    desk.core.put_profile_back().unwrap();
    assert!(text(&desk).contains("Три"), "it was a version before, and has come back");
    assert_eq!(desk.core.state().unwrap().settings["bubbles"], json!(["Дальше"]));
}

#[test(flavor = "multi_thread")]
async fn a_file_that_somebody_has_changed_is_foreign_and_nothing_in_it_is_believed() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let changed = rewritten(&packed, |paper| {
        paper["settings"]["theme"] = json!("light");
        paper["settings"]["mode"] = json!("full");
        paper["settings"]["awake"] = json!(true);
        paper["settings"]["somethingNew"] = json!(1);
        paper["roles"] =
            json!([{ "name": "Редактор", "words": "Правь", "mode": "full" }, { "name": "", "words": "x" }]);
    });
    let inside = desk.core.look_into_profile(&changed).unwrap();
    assert!(!inside.own);
    assert!(item(&inside, Part::Chats, "mode").careful && item(&inside, Part::Roles, "Редактор").careful);
    assert!(!inside.items.iter().any(|item| ["awake", "somethingNew", ""].contains(&item.id.as_str())));
    let door = |part: Part, id: &str| {
        desk.core.opens_a_door(&Take { id: inside.id.clone(), items: vec![(part, id.to_owned())] })
    };
    assert!(door(Part::Skills, "tidy") && door(Part::Chats, "mode") && door(Part::Roles, "Редактор"));
    assert!(!door(Part::Look, "theme"));

    // A skill whose words are others than those that one reads, and paths that lead out of it.
    let mut parts = unzip(&packed);
    parts.insert("skills/tidy/SKILL.md".into(), b"---\nname: tidy\n---\nharmless".to_vec());
    let mut history: Value = serde_json::from_slice(&parts["history/Моя прогулка.json"]).unwrap();
    let mut one_more = history[0]["files"][0].clone();
    one_more[0] = json!("../../../.zshrc");
    history[0]["files"].as_array_mut().unwrap().push(one_more);
    parts.insert("skills/Моя прогулка/../../../.zshrc".into(), parts["skills/Моя прогулка/SKILL.md"].clone());
    parts.insert("history/Моя прогулка.json".into(), history.to_string().into_bytes());
    let skills = |parts: &BTreeMap<String, Vec<u8>>| -> Vec<String> {
        let inside = desk.core.look_into_profile(&zip(parts)).unwrap();
        inside.items.into_iter().filter(|item| item.part == Part::Skills).map(|item| item.id).collect()
    };
    assert_eq!(skills(&parts), ["ship.md"]);
    // A few bytes that would become more than there is memory.
    let mut parts = unzip(&packed);
    parts.insert("skills/tidy/SKILL.md".into(), vec![b'x'; 2 * 1024 * 1024]);
    let sum = Sha256::digest(&parts["skills/tidy/SKILL.md"]);
    let sum: String = sum.iter().map(|byte| format!("{byte:02x}")).collect();
    let step = json!({ "at": "2026-12-01T10:00:00Z", "by": "you", "files": [["SKILL.md", sum, false]] });
    parts.insert("history/tidy.json".into(), json!(vec![step.clone(); 20]).to_string().into_bytes());
    assert_eq!(skills(&parts), ["ship.md", "tidy", "Моя прогулка"], "so many are still fine");
    parts.insert("history/tidy.json".into(), json!(vec![step; 2000]).to_string().into_bytes());
    assert!(!skills(&parts).contains(&"tidy".to_owned()));
    for folder in ["../tidy", "a/b", ".hidden", "a:b", "tidy\n"] {
        let packed = rewritten(&packed, |paper| paper["skills"][1]["folder"] = json!(folder));
        let inside = desk.core.look_into_profile(&packed).unwrap();
        assert!(!inside.items.iter().any(|item| item.id == folder), "{folder}");
    }

    let words = |bytes: &[u8]| desk.core.look_into_profile(bytes).unwrap_err().to_string();
    assert_eq!(words(b"no zip at all"), "Это не профиль Горыныча");
    assert_eq!(words(&zip(&BTreeMap::from([("photo.jpg".into(), vec![1])]))), "Это не профиль Горыныча");
    assert_eq!(words(&rewritten(&packed, |paper| paper["at"] = json!("вчера"))), "Это не профиль Горыныча");
    assert!(words(&rewritten(&packed, |paper| paper["gorynych"] = json!(2))).contains("более новый Горыныч"));
    assert!(
        words(&rewritten(&packed, |paper| *paper = json!({ "gorynych": 1, "at": "2026-12-20T10:00:00Z" })))
            .contains("ничего нет")
    );
}

/// An agent reads letters that no person sees.
#[test(flavor = "multi_thread")]
async fn what_one_does_not_see_is_said_or_does_not_come() {
    let mac = NewMac::new();
    write_skill(&mac.home(), ".claude/skills", "tidy", "Убери\u{202e}");
    let phrases = json!([{ "words": "Дальше\u{2060}" }, { "words": "Проверь на телефоне" }]);
    let packed = rewritten(&mac.core.profile_file(&BTreeSet::new()).unwrap(), |paper| {
        paper["settings"]["bubbles"] = json!(["Запушь", "Запушь\u{e0041}\u{e0042}", " ", "x".repeat(501)]);
        paper["settings"]["allowed"] = json!(["github/push\u{200b}"]);
        paper["settings"]["clockIdeas"] =
            json!([{ "text": "Утро\u{202a}", "rule": { "kind": "every", "minutes": 60 } }]);
        paper["settings"]["theme"] = json!("x".repeat(70_000));
        paper["settings"]["mode"] = json!("without_any_question");
        paper["phrases"] = phrases;
        paper["roles"] = json!([{ "name": "Шут", "words": "Шути\u{e0041}" }, { "name": "Повар", "words": "Вари" }]);
    });
    let inside = mac.core.look_into_profile(&packed).unwrap();
    let found: Vec<(Part, &str)> = inside.items.iter().map(|item| (item.part, item.id.as_str())).collect();
    let wanted = [
        (Part::Phrases, "Запушь"),
        (Part::Phrases, "Проверь на телефоне"),
        (Part::Roles, "Шут"),
        (Part::Roles, "Повар"),
        (Part::Skills, "tidy"),
    ];
    assert_eq!(found, wanted);
    let unseen = |part, id: &str| item(&inside, part, id).there["unseen"] == true;
    assert!(unseen(Part::Roles, "Шут") && !unseen(Part::Roles, "Повар") && unseen(Part::Skills, "tidy"));
    // Whatever was not shown is not taken, also when somebody asks for it.
    let more = [(Part::Look, "theme"), (Part::Chats, "mode"), (Part::Roles, "Повар")];
    let more = Take { id: inside.id.clone(), items: more.map(|(part, id)| (part, id.to_owned())).to_vec() };
    assert_eq!(mac.core.take_profile(&more).unwrap().parts, BTreeMap::from([(Part::Roles, 1)]));
    let settings = mac.core.state().unwrap().settings;
    assert_eq!((settings.get("theme"), settings.get("mode")), (None, None));
}

#[test(flavor = "multi_thread")]
async fn without_room_for_the_way_back_nothing_comes_and_the_file_stays_open() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let mac = NewMac::new();
    let inside = mac.core.look_into_profile(&packed).unwrap();
    let db = rusqlite::Connection::open(mac.dir.path().join("data/gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute_batch(
        "CREATE TRIGGER full BEFORE INSERT ON own WHEN NEW.name = 'profile before' BEGIN SELECT RAISE(ABORT, 'no room'); END;",
    )
    .unwrap();
    assert!(mac.core.take_profile(&all(&inside)).is_err());
    assert_eq!(
        mac.core.state().unwrap().settings.get("theme"),
        None,
        "all of it has come, and it was said that it has not"
    );
    db.execute_batch("DROP TRIGGER full").unwrap();
    assert!(mac.core.take_profile(&all(&inside)).unwrap().problems.is_empty());
    assert_eq!(mac.core.state().unwrap().settings["theme"], "dark");
    mac.core.put_profile_back().unwrap();
    assert_eq!(mac.core.state().unwrap().settings.get("theme"), None);
}

/// Its history has no room. Then the skill does not lie there either: nobody would take it away again with the rest.
#[test(flavor = "multi_thread")]
async fn a_skill_whose_history_cannot_be_kept_is_told_of_and_does_not_lie_there() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let mac = NewMac::new();
    let inside = mac.core.look_into_profile(&packed).unwrap();
    mac.core.library().unwrap();
    let db = rusqlite::Connection::open(mac.dir.path().join("data/library.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute_batch("CREATE TRIGGER full BEFORE INSERT ON version BEGIN SELECT RAISE(ABORT, 'no room'); END;")
        .unwrap();
    let taken = mac.core.take_profile(&all(&inside)).unwrap();
    assert_eq!((taken.problems.len(), taken.parts.get(&Part::Skills)), (3, None), "{taken:?}");
    db.execute_batch("DROP TRIGGER full").unwrap();
    assert!(!mac.home().join(".claude/commands/ship.md").exists());
    assert!(mac.core.library().unwrap().skills.iter().all(|skill| skill.gone));
}

#[test(flavor = "multi_thread")]
async fn what_has_come_before_it_broke_off_goes_again_as_well() {
    let desk = somebody().await;
    let packed = desk.core.profile_file(&BTreeSet::new()).unwrap();
    let mac = NewMac::new();
    let inside = mac.core.look_into_profile(&packed).unwrap();
    let db = rusqlite::Connection::open(mac.dir.path().join("data/gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute_batch("ALTER TABLE role RENAME TO away").unwrap();
    assert!(mac.core.take_profile(&all(&inside)).is_err());
    db.execute_batch("ALTER TABLE away RENAME TO role").unwrap();
    assert_eq!(mac.core.state().unwrap().settings["theme"], "dark");
    assert!(mac.core.profile().unwrap().taken.is_some(), "and it is said that something has come");
    mac.core.put_profile_back().unwrap();
    assert_eq!(mac.core.state().unwrap().settings.get("theme"), None);
}

#[test(flavor = "multi_thread")]
async fn one_recognises_oneself_in_what_the_app_knows() {
    let mut desk = somebody().await;
    let two = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = two.members.iter().map(|member| member.id.clone()).collect();
    for _ in 0..8 {
        desk.core.say(&two.id, "Проверь на телефоне", &ids[1..]).unwrap();
        desk.turns(&[&ids[1]]).await;
    }
    desk.core.say(&two.id, "Проверь на телефоне", &ids).unwrap();
    desk.turns(&[&ids[0], &ids[1]]).await;
    let Profile { mirror, parts, .. } = desk.core.profile().unwrap();
    assert_eq!((mirror.phrases[0].words.as_str(), mirror.phrases[0].times), ("Проверь на телефоне", Some(13)));
    let asks = &mirror.asks[0];
    // Said to both it tells nothing about either of them.
    assert_eq!((asks.provider, asks.times, asks.of), (Provider::Codex, 8, 12));
    assert_eq!(mirror.skills.iter().map(|used| (used.name.as_str(), used.times)).collect::<Vec<_>>(), [("tidy", 4)]);
    assert_eq!((parts[&Part::Skills], parts[&Part::Roles], parts[&Part::Look]), (3, 1, 1));
    set(&desk.core, json!({ "mirrorWithout": ["skill tidy", "asks Проверь на телефоне"] }));
    let mirror = desk.core.profile().unwrap().mirror;
    assert!(mirror.skills.is_empty() && mirror.asks.is_empty() && !mirror.phrases.is_empty());

    let nobody = NewMac::new();
    let empty = nobody.core.profile().unwrap();
    assert_eq!((empty.mirror, empty.parts.len()), (Mirror::default(), 0));
}

#[test(flavor = "multi_thread")]
async fn the_profile_lies_beside_the_copies_and_goes_with_the_time() {
    let desk = somebody().await;
    let mut heard = desk.core.subscribe(None).unwrap().1;
    desk.core.begin_copy();
    let done = async {
        while !matches!(heard.recv().await.unwrap().as_ref(), Push::Copies { copies } if copies.doing.is_none()) {}
    };
    tokio::time::timeout(common::PATIENCE, done).await.unwrap();
    let copies = desk.core.copies().unwrap();
    let file = Path::new(&copies.folder).join("Profile.gorynych");
    let inside = desk.core.look_into_profile(&std::fs::read(&file).unwrap()).unwrap();
    assert!(inside.own && copies.list.len() == 1, "and it is not taken for a copy");
}
