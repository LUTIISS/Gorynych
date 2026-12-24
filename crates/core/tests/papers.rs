//! Files that a chat speaks of: which of them a page may look at, and what it gets to see.

mod common;

use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use common::Desk;
use gorynych_core::model::*;
use gorynych_core::papers::{Paper, Why};
use serde_json::json;
use tokio::test;

/// Made for these tests, of every kind (crates/draw/fixtures).
fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../draw/fixtures").join(name)
}

/// A chat, and beside the project the Desktop of the person with files that belong to nobody's project.
struct Chat {
    desk: Desk,
    chat: gorynych_core::model::Chat,
    desktop: PathBuf,
}

impl Chat {
    async fn new() -> Self {
        let desk = Desk::new().await;
        let chat = desk.chat(&["claude/own"]);
        let desktop = desk.data.join("../Рабочий стол");
        std::fs::create_dir(&desktop).unwrap();
        Self { desktop: desktop.canonicalize().unwrap(), desk, chat }
    }

    fn put(&self, folder: &Path, name: &str, bytes: impl AsRef<[u8]>) -> String {
        let path = folder.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
        path.to_str().unwrap().to_owned()
    }

    /// An agent says it, or does it, without a program: the event is written as the core writes it.
    fn event(&self, body: Body) -> i64 {
        let db = rusqlite::Connection::open(self.desk.data.join("gorynych.db")).unwrap();
        let body = serde_json::to_value(body).unwrap();
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, '2026-12-24T10:00:00Z', ?, ?)",
            rusqlite::params![self.chat.id, self.chat.members[0].id, body["kind"].as_str(), body.to_string()],
        )
        .unwrap();
        db.last_insert_rowid()
    }

    fn answer(&self, text: &str) -> i64 {
        self.event(Body::Answer { text: text.into() })
    }

    fn edit(&self, name: &str, title: &str) -> i64 {
        let (id, detail) = ("t".into(), None);
        self.event(Body::Tool { id, name: name.into(), title: title.into(), detail, failed: false })
    }

    async fn named(&self, seq: i64) -> Vec<Paper> {
        self.desk.core.papers(&self.chat.id, &[seq]).await.unwrap().remove(&seq).unwrap()
    }

    /// Only macOS draws.
    #[cfg(target_os = "macos")]
    async fn look(&self, path: &str) -> Result<gorynych_core::papers::Sight, Why> {
        self.desk.core.paper(&self.chat.id, path).await.map_err(why)
    }

    async fn text(&self, path: &str) -> Result<String, Why> {
        self.desk.core.paper_text(&self.chat.id, path).await.map(|words| words.text).map_err(why)
    }
}

fn why(problem: anyhow::Error) -> Why {
    *problem.downcast_ref::<Why>().unwrap_or_else(|| panic!("{problem:#}"))
}

#[test(flavor = "multi_thread")]
async fn a_file_opens_when_it_was_named_in_this_chat_and_the_one_beside_it_does_not() {
    let here = Chat::new().await;
    let report = here.put(&here.desktop, "Отчёт за неделю (1).txt", "Готово");
    let diary = here.put(&here.desktop, "Дневник.txt", "Никому");
    assert_eq!(here.text(&report).await, Err(Why::NotNamed), "nobody has named it yet");
    here.answer(&format!("Файл: `{report}`. Добавить строку?"));
    assert_eq!(here.text(&report).await.as_deref(), Ok("Готово"));
    assert_eq!(here.text(&diary).await, Err(Why::NotNamed));
    // In another chat it was not named.
    let other = here.desk.chat(&["claude/own"]);
    assert_eq!(here.desk.core.paper(&other.id, &report).await.map_err(why), Err(Why::NotNamed));
    // A longer name that begins like it names another file.
    here.answer(&format!("и ещё {diary}.bak"));
    assert_eq!(here.text(&diary).await, Err(Why::NotNamed));
    // The person names files as well, and so does what a command has printed.
    let photo = here.put(&here.desktop, "b.txt", "b");
    here.desk.say(&here.chat, &format!("посмотри {photo}"));
    assert_eq!(here.text(&photo).await.as_deref(), Ok("b"));
    let made = here.put(&here.desktop, "c d.txt", "c");
    here.event(Body::Tool {
        id: "x".into(),
        name: "Команда".into(),
        title: "make".into(),
        detail: Some(format!("ok\nsaved \"{made}\"\n")),
        failed: false,
    });
    assert_eq!(here.text(&made).await.as_deref(), Ok("c"));
}

#[test(flavor = "multi_thread")]
async fn what_belongs_to_the_project_opens_without_a_name_and_no_link_leads_out_of_it() {
    let mut here = Chat::new().await;
    let folder = here.desk.folder.clone();
    let inside = here.put(&folder, "docs/план.md", "# План");
    assert_eq!(here.text(&inside).await.as_deref(), Ok("# План"));
    let diary = here.put(&here.desktop, "Дневник.txt", "Никому");
    symlink(&diary, folder.join("link.txt")).unwrap();
    symlink(&here.desktop, folder.join("стол")).unwrap();
    symlink(folder.join("nowhere"), folder.join("пусто.txt")).unwrap();
    symlink(folder.join("docs"), folder.join("другое имя")).unwrap();
    for (path, why) in [
        ("link.txt", Why::Gone),
        ("стол/Дневник.txt", Why::Gone),
        // The same words as about a link that leads nowhere: what lies outside is not told.
        ("пусто.txt", Why::Gone),
        ("нет такого.txt", Why::Gone),
    ] {
        assert_eq!(here.text(folder.join(path).to_str().unwrap()).await, Err(why), "{path}");
    }
    let by_link = folder.join("другое имя/план.md");
    assert_eq!(here.text(by_link.to_str().unwrap()).await.as_deref(), Ok("# План"), "it stays in the project");
    for path in [folder.join("../Рабочий стол/Дневник.txt"), folder.join("docs/../../Рабочий стол/Дневник.txt")]
    {
        assert_eq!(here.text(path.to_str().unwrap()).await, Err(Why::NotNamed), "{path:?}");
    }
    assert_eq!(here.text("docs/план.md").await, Err(Why::NotNamed), "only a whole path is a path");
    // A folder that the person has connected to the project belongs to it.
    here.desk.core.set_sources(&here.desk.project, &[here.desktop.to_str().unwrap().into()]).unwrap();
    assert_eq!(here.text(&diary).await.as_deref(), Ok("Никому"));
    // Nothing of a chat that is gone.
    here.desk.core.change_chat(&here.chat.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
    here.desk.core.erase_chat(&here.chat.id).unwrap();
    assert!(here.desk.core.paper(&here.chat.id, &inside).await.unwrap_err().to_string().contains("чата нет"));
    here.desk.restart();
}

#[test(flavor = "multi_thread")]
async fn a_link_that_was_named_leads_where_it_leads_but_never_to_a_key() {
    let here = Chat::new().await;
    let report = here.put(&here.desktop, "a.txt", "Готово");
    let link = here.desktop.join("последний.txt");
    symlink(&report, &link).unwrap();
    here.answer(&format!("Лежит в {}", link.display()));
    assert_eq!(here.text(link.to_str().unwrap()).await.as_deref(), Ok("Готово"));

    let key = here.put(&here.desktop, ".ssh/id_work", "тайна");
    let named = |name: &str| here.desktop.join(name).to_str().unwrap().to_owned();
    symlink(&key, named("заметка.txt")).unwrap();
    std::fs::hard_link(&key, named("заметка два.txt")).unwrap();
    here.put(&here.desktop, "третья.txt", "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n");
    here.put(&here.desktop, "сервер.key", "abc");
    here.put(&here.desktop, ".env.local", "TOKEN=1");
    here.put(&here.desktop, ".env.example", "TOKEN=");
    here.put(&here.desk.folder, "config/credentials.json", "{}");
    for path in [
        key.clone(),
        named(".SSH/id_work"),
        named("заметка.txt"),
        named("третья.txt"),
        named("сервер.key"),
        named(".env.local"),
        here.desk.folder.join("config/credentials.json").to_str().unwrap().to_owned(),
        // Whether it is there is not told either.
        named(".ssh/нет такого"),
    ] {
        here.answer(&format!("вот `{path}`"));
        assert_eq!(here.text(&path).await, Err(Why::Secret), "{path}");
        assert_eq!(here.desk.core.whole_paper(&here.chat.id, &path).await.err().map(why), Some(Why::Secret), "{path}");
    }
    let example = named(".env.example");
    here.answer(&format!("вот `{example}`"));
    assert_eq!(here.text(&example).await.as_deref(), Ok("TOKEN="));
}

#[test(flavor = "multi_thread")]
async fn the_data_of_the_app_is_closed_and_what_was_sent_in_this_chat_is_not() {
    let here = Chat::new().await;
    let core = &here.desk.core;
    let sent = core.keep_file("бриф.txt", b"brief", None).unwrap();
    core.say_with(&here.chat.id, "вот", std::slice::from_ref(&sent.id), &[here.chat.members[0].id.clone()]).unwrap();
    let other = here.desk.chat(&["claude/own"]);
    let foreign = core.keep_file("чужой.txt", b"foreign", None).unwrap();
    core.say_with(&other.id, "вот", std::slice::from_ref(&foreign.id), &[other.members[0].id.clone()]).unwrap();
    let path = |id: &str, name: &str| here.desk.data.join("files").join(id).join(name).to_str().unwrap().to_owned();
    let (own, foreign) = (path(&sent.id, "бриф.txt"), path(&foreign.id, "чужой.txt"));
    let store = here.desk.data.join("gorynych.db").to_str().unwrap().to_owned();
    here.answer(&format!("`{own}`, `{foreign}`, `{store}`"));
    assert_eq!(here.text(&own).await.as_deref(), Ok("brief"));
    assert_eq!(here.text(&foreign).await, Err(Why::Gone));
    assert_eq!(here.text(&store).await, Err(Why::Gone));
}

#[test(flavor = "multi_thread")]
async fn names_become_files_only_when_they_are_there() {
    let here = Chat::new().await;
    let folder = here.desk.folder.clone();
    let deck = here.put(&here.desktop, "Отчёт за неделю.pdf", std::fs::read(fixture("deck.pdf")).unwrap());
    here.put(&folder, "src/app.tsx", "export {}");
    here.edit("Новый файл", "docs/черновик.md");
    here.edit("Edit", "a.ts, docs/b.ts");
    let seq = here.answer(&format!(
        "Готово: {deck} лежит на столе. Поправил `src/app.tsx:42`, а `src/другой.tsx` ещё нет.\n\
         Черновик `docs/черновик.md` убрал, `docs/b.ts` тоже, вход в ~/.ssh/config.\n\n```\n{deck}\n```\n"
    ));
    let named = here.named(seq).await;
    let seen: Vec<_> =
        named.iter().map(|paper| (paper.said.as_str(), paper.name.as_str(), paper.line, paper.but)).collect();
    assert_eq!(
        seen,
        [
            (deck.as_str(), "Отчёт за неделю.pdf", None, None),
            ("src/app.tsx:42", "app.tsx", Some(42), None),
            ("docs/черновик.md", "черновик.md", None, Some(Why::Gone)),
            ("docs/b.ts", "b.ts", None, Some(Why::Gone)),
            ("~/.ssh/config", "config", None, Some(Why::Secret)),
        ]
    );
    assert_eq!((named[1].path.as_str(), named[1].size), (folder.join("src/app.tsx").to_str().unwrap(), Some(9)));
    assert_eq!(serde_json::to_value(&named[0]).unwrap()["kind"], json!("pdf"));
    // Of another chat nothing is told.
    let other = here.desk.chat(&["claude/own"]);
    assert!(here.desk.core.papers(&other.id, &[seq]).await.unwrap().is_empty());
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_page_of_a_pdf_comes_as_a_picture_and_changes_with_the_file() {
    let here = Chat::new().await;
    let deck = here.put(&here.desk.folder, "deck.pdf", std::fs::read(fixture("deck.pdf")).unwrap());
    let sight = here.look(&deck).await.unwrap();
    assert_eq!(sight.sizes, Some(vec![[960.0, 540.0], [960.0, 540.0], [540.0, 960.0]]));
    let draw = |page, width| here.desk.core.draw_paper(&here.chat.id, &deck, page, width);
    let first = draw(1, 300).await.unwrap();
    // The width and the height stand at the beginning of a PNG.
    let extent = |png: &[u8]| [16, 20].map(|at| u32::from_be_bytes(png[at..at + 4].try_into().unwrap()));
    assert_eq!((extent(&first), extent(&draw(3, 481).await.unwrap())), ([480, 270], [900, 1600]));
    assert_ne!(first, draw(2, 300).await.unwrap());
    assert_eq!(draw(4, 300).await.map_err(why), Err(Why::NotDrawn), "there is no such page");
    // Drawn once, and given out from then on.
    let kept = here.desk.data.join("drawn").join(&sight.version).join("page-1-480");
    assert_eq!(std::fs::read(&kept).unwrap(), first);
    std::fs::write(&kept, "drawn before").unwrap();
    assert_eq!(draw(1, 300).await.unwrap(), b"drawn before");
    // Another file under the same name is another file.
    here.put(&here.desk.folder, "deck.pdf", std::fs::read(fixture("locked.pdf")).unwrap());
    let locked = here.look(&deck).await.unwrap();
    assert_eq!((locked.but, locked.version == sight.version), (Some(Why::Locked), false));
    here.put(&here.desk.folder, "deck.pdf", "%PDF-1.7 и дальше ничего");
    assert_eq!(here.look(&deck).await.unwrap().but, Some(Why::Broken));
    // Written over with as many bytes as it had before.
    here.put(&here.desk.folder, "deck.pdf", "%PDF-1.7 и дальше опять!");
    let (one, other) = (here.look(&deck).await.unwrap(), "%PDF-1.7 и дальше ничто!");
    here.put(&here.desk.folder, "deck.pdf", other);
    let again = here.look(&deck).await.unwrap();
    assert_eq!((one.size, one.version == again.version), (again.size, false));
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn pictures_of_every_kind_are_shown_and_those_that_a_browser_knows_come_as_they_are() {
    let here = Chat::new().await;
    for (name, plain) in [
        ("picture.png", true),
        ("picture.webp", true),
        ("picture.heic", false),
        ("picture.avif", false),
        ("picture.tiff", false),
        ("picture.psd", false),
    ] {
        let path = here.put(&here.desk.folder, name, std::fs::read(fixture(name)).unwrap());
        let look = here.look(&path).await.unwrap().picture.unwrap();
        assert_eq!((look.width, look.height, look.plain), (60, 40, plain), "{name}");
        let drawn = here.desk.core.draw_paper(&here.chat.id, &path, 1, 900).await.unwrap();
        assert!(drawn.starts_with(b"\x89PNG") || drawn.starts_with(b"\xff\xd8"), "{name}");
    }
    let turned = here.put(&here.desk.folder, "боком.jpg", std::fs::read(fixture("turned.jpg")).unwrap());
    let look = here.look(&turned).await.unwrap().picture.unwrap();
    assert_eq!((look.width, look.height), (40, 60), "a photograph stands as it was taken");
    let drawing = r#"<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="24px" height="12px" viewBox="0 0 2 1"/>"#;
    let drawing = here.put(&here.desk.folder, "значок.svg", drawing);
    let look = here.look(&drawing).await.unwrap().picture.unwrap();
    assert_eq!((look.width, look.height, look.plain), (24, 12, true));
    // A name can say anything.
    let page = here.put(&here.desk.folder, "фото.png", "<script>alert(1)</script>");
    assert_eq!(here.look(&page).await.unwrap().but, Some(Why::Broken));
    assert_eq!(here.desk.core.whole_paper(&here.chat.id, &page).await.unwrap().media, None);
}

/// Many pages of nothing.
#[cfg(target_os = "macos")]
fn thick(pages: usize) -> String {
    let kids: Vec<String> = (0..pages).map(|page| format!("{} 0 R", page + 3)).collect();
    let mut objects = vec!["<</Type/Catalog/Pages 2 0 R>>".to_owned()];
    objects.push(format!("<</Type/Pages/Count {pages}/Kids[{}]>>", kids.join(" ")));
    objects.extend((0..pages).map(|_| "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>".into()));
    let mut pdf = String::from("%PDF-1.4\n");
    for (place, object) in objects.iter().enumerate() {
        pdf += &format!("{} 0 obj{object}endobj\n", place + 1);
    }
    pdf + "trailer<</Root 1 0 R>>\n"
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn what_was_made_to_break_something_is_refused_in_words() {
    let here = Chat::new().await;
    // 400 million pixels in 48 kilobytes, and five thousand pages in 300.
    let huge = std::fs::read(fixture("bomb.png")).unwrap();
    for (name, bytes) in [("огромная.png", huge), ("толстый.pdf", thick(5000).into_bytes())] {
        let path = here.put(&here.desk.folder, name, bytes);
        assert_eq!(here.look(&path).await.unwrap().but, Some(Why::TooMuch), "{name}");
        let drawn = here.desk.core.draw_paper(&here.chat.id, &path, 1, 900).await.map_err(why);
        assert_eq!(drawn, Err(Why::TooMuch), "{name}");
    }
    assert_eq!(here.look(&here.put(&here.desk.folder, "обычный.pdf", thick(9))).await.unwrap().sizes.unwrap().len(), 9);
}

#[test(flavor = "multi_thread")]
async fn a_file_into_which_nobody_ever_writes_holds_nobody_up() {
    let here = Chat::new().await;
    let pipe = here.desk.folder.join("труба.txt");
    assert!(std::process::Command::new("mkfifo").arg(&pipe).status().unwrap().success());
    assert_eq!(here.text(pipe.to_str().unwrap()).await, Err(Why::NotDrawn));
    assert_eq!(here.text(here.put(&here.desk.folder, "x.bin", [0; 64]).as_str()).await, Err(Why::NotDrawn));
}

#[test(flavor = "multi_thread")]
async fn a_text_can_be_read_however_it_was_written() {
    let here = Chat::new().await;
    let old: Vec<u8> = "Имя;Цена\r\nЁлка;1 200\r\n".chars().map(windows).collect();
    let wide: Vec<u8> = [0xfeff].into_iter().chain("Привет".encode_utf16()).flat_map(u16::to_le_bytes).collect();
    for (name, bytes, text) in [
        ("a.md", "# Привет".as_bytes().to_vec(), "# Привет"),
        ("с меткой.txt", b"\xef\xbb\xbfabc".to_vec(), "abc"),
        ("таблица.csv", old, "Имя;Цена\r\nЁлка;1 200\r\n"),
        ("wide.txt", wide, "Привет"),
        ("пусто.txt", Vec::new(), ""),
    ] {
        let path = here.put(&here.desk.folder, name, bytes);
        assert_eq!(here.text(&path).await.as_deref(), Ok(text), "{name}");
    }
    let long = here.put(&here.desk.folder, "long.log", "я".repeat(2_000_000));
    let words = here.desk.core.paper_text(&here.chat.id, &long).await.unwrap();
    assert!(words.cut && words.text.len() <= 1_500_000 && words.text.ends_with('я'), "cut between two letters");
}

fn windows(letter: char) -> u8 {
    match letter {
        'Ё' => 0xa8,
        'ё' => 0xb8,
        'А'..='я' => (letter as u32 - 'А' as u32 + 0xc0) as u8,
        plain => plain as u8,
    }
}
