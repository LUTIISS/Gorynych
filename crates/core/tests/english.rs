//! The app in English. All other tests are written in Russian, and the language is one for the whole process, so this file has
//! one process and one test at a time.

mod common;

use common::Desk;
use gorynych_core::language::{self, Language};
use gorynych_core::model::*;
use serde_json::{Value, json};
use tokio::test;

fn is_russian(text: &str) -> bool {
    text.chars().any(|letter| ('а'..='я').contains(&letter.to_lowercase().next().unwrap()) || "ёЁ".contains(letter))
}

fn choose(desk: &Desk, language: Value) {
    desk.core.set(json!({ "language": language }).as_object().unwrap()).unwrap();
}

/// Every sentence stands in the source with its other half beside it (`word!`, `say!`). Whoever adds one in a single language
/// hears of it here.
#[std::prelude::v1::test]
fn no_sentence_has_only_one_language() {
    // Parts of the grammar, tables with a column for each language, and what is only compared.
    const APART: &[(&str, &[&str])] = &[
        ("store.rs", &["е", "Е"]),
        ("relay.rs", &["принято", "доработать", "Принято", "Доработать"]),
        ("core.rs", &["Новый чат"]),
        ("digest.rs", &["план", "дорожная карта"]),
        ("papers.rs", &["ЂЃ", "Чтение"]),
        ("tools.rs", &["Правка", "Новый файл", "Команда", "Файл для тебя"]),
        ("news.rs", &["План"]),
        ("traces.rs", &["Команда"]),
        ("sorting.rs", &["Чтение", "Команда"]),
        ("brief.rs", &["План"]),
        ("page.rs", &["Горыныч", "Mac отвечает медленно", "Что сломалось", "Разговор с несколькими агентами сразу"]),
        ("main.rs", &["Горыныч: чаты с агентами"]),
        // All of it is words of the person to be told apart, and none of it is shown.
        ("habits.rs", &[""]),
        ("chronicle.rs", &[""]),
        (
            "roles.rs",
            &["Исполнитель", "Доводи", "Проверяющий", "Проверяй", "Планировщик", "Разбирайся", "Дизайнер", "Отвечай"],
        ),
    ];
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let (mut seen, mut alone) = (0, Vec::new());
    for folder in ["crates/core/src", "apps/server/src", "apps/mac/src"] {
        for file in sources(&root.join(folder)) {
            let name = file.file_name().unwrap().to_string_lossy().into_owned();
            // Tests that have a file of their own, and drawings with their names in both languages.
            if name == "tests.rs" || file.ends_with("companion/look.rs") || !name.ends_with(".rs") {
                continue;
            }
            let source = std::fs::read_to_string(&file).unwrap();
            let source = source.split("\n#[cfg(test)]\n").next().unwrap();
            for (before, text) in strings(source) {
                let is_a_half = |word: &str| before.trim_end().ends_with(word);
                let is_apart =
                    APART.iter().any(|(of, words)| *of == name && words.iter().any(|word| text.starts_with(word)));
                if !is_russian(text) || is_apart {
                    continue;
                }
                seen += 1;
                if !is_a_half("word!(") && !is_a_half("say!(") {
                    alone.push(format!("{name}: {text}"));
                }
            }
        }
    }
    assert!(seen > 300, "only {seen} were found, so this test does not see them any more");
    assert!(alone.is_empty(), "{alone:#?}");
}

/// All files in a folder, and in those inside of it.
fn sources(folder: &std::path::Path) -> Vec<std::path::PathBuf> {
    let entries = std::fs::read_dir(folder).unwrap().flatten().map(|entry| entry.path());
    entries.flat_map(|path| if path.is_dir() { sources(&path) } else { vec![path] }).collect()
}

/// The strings of a source file with everything that stands before each.
fn strings(source: &str) -> Vec<(&str, &str)> {
    let (mut found, mut place, bytes) = (Vec::new(), 0, source.as_bytes());
    while place < bytes.len() {
        match bytes[place] {
            b'/' if bytes.get(place + 1) == Some(&b'/') => {
                place += source[place..].find('\n').unwrap_or(source.len() - place)
            }
            b'\'' if source[place + 1..].chars().nth(1) == Some('\'') || source[place..].starts_with("'\\") => {
                let inside = if source[place..].starts_with("'\\") { 2 } else { 1 };
                place += inside + source[place + inside..].find('\'').unwrap() + 1;
            }
            b'"' => {
                let begin = place + 1;
                place = begin;
                while bytes[place] != b'"' {
                    place += if bytes[place] == b'\\' { 2 } else { 1 };
                }
                found.push((&source[..begin - 1], &source[begin..place]));
                place += 1;
            }
            _ => place += 1,
        }
    }
    found
}

#[test(flavor = "multi_thread")]
async fn whoever_chooses_english_hears_english_and_can_go_back() {
    let mut desk = Desk::new().await;
    assert_eq!(desk.core.state().unwrap().language, Language::Ru, "the tests have a Mac that speaks Russian");
    let own = desk.core.keep_role(Some("planner"), "Штурман", "Веди нас", None).unwrap();
    choose(&desk, json!("en"));
    let heard = desk.until("the settings", |push| match push {
        Push::Settings { settings, language } => Some((settings["language"].clone(), *language)),
        _ => None,
    });
    assert_eq!(heard.await, (json!("en"), Language::En));
    let state = desk.core.state().unwrap();
    let names: Vec<&str> = state.roles.iter().map(|role| role.name.as_str()).collect();
    assert_eq!(names, ["Builder", "Reviewer", "Штурман", "Designer"], "what the person has written stays");
    assert!(state.roles.iter().filter(|role| role.id != own.id).all(|role| !is_russian(&role.words)));

    // A new chat has no name of its own until its first message, and what the agent does has an English one.
    let chat = desk.chat(&["claude/own"]);
    assert_eq!(chat.title, "New chat");
    desk.say(&chat, "Clean it up\nкоманда");
    let (_, asked) = desk.ask().await;
    assert!(matches!(&asked, Body::Ask { tool, .. } if tool == "Command"), "{asked:?}");
    assert_eq!(desk.core.state().unwrap().chats[0].title, "Clean it up");
    for problem in [
        desk.core.say(&chat.id, "", &[]).unwrap_err(),
        desk.core.add_project("/nowhere/at/all").unwrap_err(),
        desk.core.keep_role(None, "", "x", None).unwrap_err(),
        desk.core.open_skill("yours:none", None).unwrap_err(),
    ] {
        assert!(!is_russian(&format!("{problem:#}")), "{problem:#}");
    }

    choose(&desk, json!("ru"));
    let names: Vec<String> = desk.core.state().unwrap().roles.into_iter().map(|role| role.name).collect();
    assert_eq!(names, ["Исполнитель", "Проверяющий", "Штурман", "Дизайнер"]);
    choose(&desk, json!("en"));
    desk.restart();
    assert_eq!((desk.core.state().unwrap().language, language::now()), (Language::En, Language::En));
    // As the Mac has it, which in tests is Russian.
    choose(&desk, json!("system"));
    assert_eq!(desk.core.state().unwrap().language, Language::Ru);

    // Data from before there was a choice.
    choose(&desk, json!("en"));
    choose(&desk, Value::Null);
    assert_eq!(desk.core.state().unwrap().language, Language::Ru);

    // The one who checks is asked for a verdict in the language of the app, and both are understood.
    choose(&desk, json!("en"));
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let by = chat.members[1].id.clone();
    let check = ChatChange { check: Some(Some(Check { by, rounds: 1 })), ..Default::default() };
    desk.core.change_chat(&chat.id, &check).unwrap();
    desk.core.say(&chat.id, "Repair the sign-in\nпривет", &[chat.members[0].id.clone()]).unwrap();
    let told = desk.until("the review", |push| match push {
        Push::Event { event: ChatEvent { body: Body::Relay { text, .. }, .. } } => Some(text.clone()),
        _ => None,
    });
    let told = told.await;
    assert!(told.contains("\"Approved\" or \"Changes requested\"") && !is_russian(&told), "{told}");
}
