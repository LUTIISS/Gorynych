//! Files that a chat speaks of: which of them a page may look at, and what it gets to see.

mod common;

use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use common::Desk;
use gorynych_core::made::How;
use gorynych_core::model::*;
use gorynych_core::papers::{Paper, Sight, Why};
use gorynych_core::{Core, Paths};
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
        Self::with(&["claude/own"]).await
    }

    async fn with(accounts: &[&str]) -> Self {
        let desk = Desk::new().await;
        let chat = desk.chat(accounts);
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
        self.event_at(Some(0), 0, body)
    }

    /// `member`: by their place, or the person. `minute`: after ten o'clock.
    fn event_at(&self, member: Option<usize>, minute: u32, body: Body) -> i64 {
        let db = rusqlite::Connection::open(self.desk.data.join("gorynych.db")).unwrap();
        let body = serde_json::to_value(body).unwrap();
        let member = member.map(|place| &self.chat.members[place].id);
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)",
            rusqlite::params![self.chat.id, member, clock(minute), body["kind"].as_str(), body.to_string()],
        )
        .unwrap();
        db.last_insert_rowid()
    }

    fn answer(&self, text: &str) -> i64 {
        self.event(Body::Answer { text: text.into() })
    }

    fn edit(&self, name: &str, title: &str) -> i64 {
        let (id, detail) = ("t".into(), None);
        self.event(Body::Tool {
            id,
            name: name.into(),
            title: title.into(),
            about: None,
            whole: None,
            detail,
            failed: false,
        })
    }

    async fn named(&self, seq: i64) -> Vec<Paper> {
        self.desk.core.papers(&self.chat.id, &[seq]).await.unwrap().remove(&seq).unwrap()
    }

    async fn look(&self, path: &str) -> Result<Sight, Why> {
        self.desk.core.paper(&self.chat.id, path).await.map_err(why)
    }

    async fn text(&self, path: &str) -> Result<String, Why> {
        self.desk.core.paper_text(&self.chat.id, path).await.map(|words| words.text).map_err(why)
    }
}

fn clock(minute: u32) -> String {
    format!("2026-12-24T10:{minute:02}:00Z")
}

/// As if the file had been written at that moment.
fn written_at(path: &str, minute: u32) {
    let at: jiff::Timestamp = clock(minute).parse().unwrap();
    let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(at.as_second() as u64);
    std::fs::File::options().append(true).open(path).unwrap().set_modified(at).unwrap();
}

fn asked(text: &str) -> Body {
    Body::User { text: text.into(), to: Vec::new(), files: Vec::new(), repeated: false, offered: false }
}

fn said(text: &str) -> Body {
    Body::Answer { text: text.into() }
}

/// A zip with these files in it, as those of Office and of Apple are.
#[cfg(target_os = "macos")]
fn pack(files: &[(&str, &[u8])]) -> Vec<u8> {
    use std::io::Write as _;
    let mut pack = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in files {
        pack.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        pack.write_all(bytes).unwrap();
    }
    pack.finish().unwrap().into_inner()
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
        about: None,
        whole: None,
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

#[test(flavor = "multi_thread")]
async fn a_file_that_was_named_once_with_its_folder_is_found_by_its_name_alone() {
    let here = Chat::new().await;
    let report = here.put(&here.desktop, "Отчёт.pdf", "%PDF-");
    let before = here.answer("Обновил Отчёт.pdf, смотри");
    assert_eq!(here.named(before).await, [], "nobody knows yet where it is");
    // Nobody has this one in sight, and it was said long ago.
    here.answer(&format!("Файл: {report}"));
    let named = here.named(here.answer("Обновил `Отчёт.pdf`, а Отчёт два.pdf ещё нет")).await;
    let seen: Vec<_> = named.iter().map(|paper| (paper.said.as_str(), paper.path.as_str())).collect();
    assert_eq!(seen, [("Отчёт.pdf", report.as_str())]);
    // One of the project comes first.
    let own = here.put(&here.desk.folder, "Отчёт.pdf", "%PDF-");
    assert_eq!(here.named(here.answer("`Отчёт.pdf`")).await[0].path, own);

    // Of an edit it is known as well, but of two with one name nobody can tell after a while. A command has just printed one.
    for path in ["src/deep/tabs.tsx", "src/a/index.ts", "src/b/index.ts"] {
        here.put(&here.desk.folder, path, "1");
        here.edit("Правка", path);
    }
    (0..150).for_each(|_| _ = here.answer("Дальше"));
    let sum = here.put(&here.desktop, "Итоги.xlsx", "PK");
    let (id, name, title) = ("t".into(), "Команда".into(), "python3 sum.py".into());
    here.event(Body::Tool {
        id,
        name,
        title,
        about: None,
        whole: None,
        detail: Some(format!("Saved to {sum}")),
        failed: false,
    });
    let named = here.named(here.answer("Готово: Итоги.xlsx, правил tabs.tsx и index.ts")).await;
    let seen: Vec<_> = named.iter().map(|paper| paper.path.as_str()).collect();
    assert_eq!(seen, [sum.as_str(), here.desk.folder.join("src/deep/tabs.tsx").to_str().unwrap()]);
}

#[test(flavor = "multi_thread")]
async fn a_folder_that_was_named_shows_what_is_in_it_and_nothing_beside_it() {
    let here = Chat::new().await;
    let inside = here.put(&here.desktop, "Выпуск/план.md", "# План");
    let diary = here.put(&here.desktop, "Дневник.txt", "Никому");
    let folder = here.desktop.join("Выпуск");
    symlink(&diary, folder.join("ссылка.txt")).unwrap();
    std::fs::create_dir(folder.join("картинки")).unwrap();
    let path = folder.to_str().unwrap();
    let core = &here.desk.core;
    let list = async |path: &str| core.inside_paper(&here.chat.id, path).await.map_err(why);
    assert_eq!(list(path).await, Err(Why::NotNamed));
    let named = here.named(here.answer(&format!("Всё лежит в `{path}/`"))).await;
    assert_eq!((named[0].name.as_str(), json!(named[0].kind), named[0].size), ("Выпуск", json!("folder"), None));
    assert_eq!(json!(here.look(path).await.unwrap().kind), json!("folder"));
    let names: Vec<_> = list(path).await.unwrap().entries.into_iter().map(|entry| entry.name).collect();
    assert_eq!(names, ["картинки", "план.md", "ссылка.txt"]);
    // What lies in it opens, and no link leads out of it.
    assert_eq!(here.text(&inside).await.as_deref(), Ok("# План"));
    assert_eq!(here.text(folder.join("ссылка.txt").to_str().unwrap()).await, Err(Why::Gone));
    assert_eq!(here.text(&diary).await, Err(Why::NotNamed));
    // A word that is the name of a folder is still a word.
    here.put(&here.desk.folder, "web.old/index.html", "");
    let named = here.named(here.answer("Правил web.old, и ещё раз `web.old/`")).await;
    assert_eq!(named.iter().map(|paper| paper.said.as_str()).collect::<Vec<_>>(), ["web.old/"]);
}

#[test(flavor = "multi_thread")]
async fn a_folder_that_holds_a_whole_life_is_named_and_stays_closed() {
    let mut here = Chat::new().await;
    let home = here.desk.folder.with_file_name("home");
    let secret = here.put(&home, "Desktop/Дневник.txt", "Никому");
    let paths = Paths { home: home.clone(), ..Paths::new(here.desk.data.clone()) };
    here.desk.core = Core::open(&paths).unwrap();
    for folder in [home.as_path(), &home.join("Desktop"), Path::new("/usr")] {
        here.answer(&format!("Лежит в `{}/`", folder.display()));
        let path = folder.to_str().unwrap();
        assert_eq!(here.desk.core.inside_paper(&here.chat.id, path).await.map_err(why), Err(Why::Wide), "{path}");
    }
    assert_eq!(here.text(&secret).await, Err(Why::NotNamed), "nobody has named it");
}

#[test(flavor = "multi_thread")]
async fn whoever_has_made_a_file_is_known_also_when_another_one_speaks_of_it() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let desktop = desk.data.join("../Рабочий стол");
    std::fs::create_dir(&desktop).unwrap();
    let here = Chat { desktop: desktop.canonicalize().unwrap(), desk, chat };
    let deck = here.put(&here.desktop, "deck.txt", "1");
    let by = async |here: &Chat| here.look(&deck).await.unwrap().by;
    let [claude, codex] = [0, 1].map(|place| Some(here.chat.members[place].id.clone()));
    here.event_at(None, 1, asked("Собери презентацию"));
    here.event_at(Some(0), 5, said(&format!("Готово: {deck}")));
    written_at(&deck, 4);
    here.event_at(Some(1), 9, said(&format!("Посмотрел {deck}, хорошо")));
    assert_eq!(by(&here).await, claude);
    // Codex has gone on with it, and Claude speaks of it afterwards.
    written_at(&deck, 11);
    here.event_at(Some(1), 12, said(&format!("Поправил {deck}")));
    here.event_at(Some(0), 14, said(&format!("Вижу {deck}")));
    assert_eq!(by(&here).await, codex);
    // The person has changed it by hand, and nobody has spoken of it since.
    written_at(&deck, 30);
    here.event_at(Some(0), 15, said("И всё"));
    assert_eq!(by(&here).await, claude);
    // Until somebody does.
    here.event_at(Some(1), 31, said(&format!("Теперь {deck} короче")));
    assert_eq!(by(&here).await, codex);
}

#[test(flavor = "multi_thread")]
async fn everything_that_was_made_in_a_chat_is_in_one_list_the_newest_first() {
    let here = Chat::with(&["claude/own", "codex/own"]).await;
    let core = &here.desk.core;
    let brief = here.put(&here.desktop, "бриф.txt", "1");
    let deck = here.put(&here.desktop, "deck.txt", "1");
    let old = here.put(&here.desk.folder, "old.rs", "1");
    let gone = here.put(&here.desk.folder, "gone.rs", "1");
    // Saved and sent at once.
    written_at(&brief, 1);
    written_at(&old, 0);
    here.event_at(None, 1, asked(&format!("Бриф: {brief}")));
    here.event_at(Some(0), 2, said(&format!("Читал old.rs и {brief}")));
    here.event_at(Some(0), 3, said(&format!("Готово: {deck}")));
    let edit = |title: &str| Body::Tool {
        id: "t".into(),
        name: "Правка".into(),
        title: title.into(),
        about: None,
        whole: None,
        detail: None,
        failed: false,
    };
    here.event_at(Some(0), 4, edit("gone.rs"));
    std::fs::remove_file(gone).unwrap();
    let list = async || {
        let made = core.papers_of_chat(&here.chat.id).await.unwrap();
        made.into_iter().map(|one| (one.name, json!(one.how), one.at, one.member_id.is_some())).collect::<Vec<_>>()
    };
    let line = |name: &str, how: &str, minute, by| (name.to_owned(), json!(how), clock(minute), by);
    let first = [line("deck.txt", "made", 3, true), line("бриф.txt", "given", 1, false)];
    assert_eq!(list().await, first, "what was only read is not there, and neither is what has gone");
    // Only what has come since is read again.
    here.event_at(None, 10, asked("Поправь"));
    here.event_at(Some(0), 11, edit("old.rs"));
    here.event_at(Some(0), 12, edit(&brief));
    let more =
        [line("бриф.txt", "changed", 12, true), line("old.rs", "changed", 11, true), line("deck.txt", "made", 3, true)];
    assert_eq!(list().await, more);
    // The person speaks of one that an agent has made, and it stays the work of the agent.
    here.event_at(None, 13, asked(&format!("Смотрю {deck}")));
    assert_eq!(list().await, more);
    std::fs::remove_file(old).unwrap();
    assert_eq!(list().await, [more[0].clone(), more[2].clone()]);
    // What somebody has really looked into is there as well, with everybody who has, and stays behind what was given or made.
    let call = here.put(&here.desk.folder, "созвон.md", "1");
    written_at(&call, 0);
    let read = |title: &str| Body::Tool {
        id: "t".into(),
        name: "Чтение".into(),
        title: title.into(),
        about: None,
        whole: None,
        detail: None,
        failed: false,
    };
    here.event_at(Some(0), 14, read("созвон.md"));
    here.event_at(Some(1), 15, read("созвон.md"));
    here.event_at(Some(1), 16, read(&brief));
    let all = core.papers_of_chat(&here.chat.id).await.unwrap();
    let of = |name: &str| all.iter().find(|one| one.name == name).unwrap();
    let ids: Vec<String> = here.chat.members.iter().map(|member| member.id.clone()).collect();
    assert_eq!((of("созвон.md").how, &of("созвон.md").used_by, of("созвон.md").given), (How::Used, &ids, false));
    // The person has given this one, and it is found among those also after an agent has changed it.
    assert_eq!(
        (of("бриф.txt").how, &of("бриф.txt").used_by[..], of("бриф.txt").given),
        (How::Changed, &ids[1..], true)
    );
    // A file that the person has sent lies in the data of the app.
    let sent = core.keep_file("снимок.txt", b"1", None).unwrap();
    core.say_with(&here.chat.id, "вот", std::slice::from_ref(&sent.id), &[here.chat.members[0].id.clone()]).unwrap();
    assert_eq!(list().await[0].0, "снимок.txt");
    assert_eq!(core.papers_of_chat(&here.desk.chat(&["claude/own"]).id).await.unwrap(), []);
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_file_of_office_has_pages_like_any_other_and_is_laid_out_once() {
    let here = Chat::new().await;
    let core = &here.desk.core;
    let deck = here.put(&here.desk.folder, "deck.pptx", std::fs::read(fixture("deck.pptx")).unwrap());
    let sight = here.look(&deck).await.unwrap();
    assert_eq!((json!(sight.kind), sight.but, sight.only_first), (json!("slides"), None, false));
    assert_eq!(sight.sizes.as_ref().unwrap().len(), 3);
    assert!(core.draw_paper(&here.chat.id, &deck, 3, 480).await.unwrap().starts_with(b"\x89PNG"));
    let pages = here.desk.data.join("drawn").join(&sight.version).join("office.pdf");
    let made = std::fs::metadata(&pages).unwrap().modified().unwrap();
    here.look(&deck).await.unwrap();
    assert_eq!(std::fs::metadata(&pages).unwrap().modified().unwrap(), made);
    let rest: Vec<_> =
        std::fs::read_dir(here.desk.data.join("drawn")).unwrap().map(|one| one.unwrap().file_name()).collect();
    assert_eq!(rest, [sight.version.as_str()], "nothing of the work is left");

    // A sheet of paper is as high as the document says, and a new page begins where it says so.
    let letter = here.put(&here.desk.folder, "letter.docx", std::fs::read(fixture("letter.docx")).unwrap());
    let sizes = here.look(&letter).await.unwrap().sizes.unwrap();
    assert_eq!((sizes.len(), sizes[0].map(f64::round)), (2, [595.0, 841.0]));
    // What Quick Look has no pages for goes another way.
    let text = here.put(&here.desk.folder, "text.rtf", "{\\rtf1\\ansi Hello}");
    let sight = here.look(&text).await.unwrap();
    assert_eq!((sight.but, sight.sizes.map(|sizes| sizes.len())), (None, Some(1)));
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_file_of_office_that_is_locked_endless_or_nothing_says_so() {
    let here = Chat::new().await;
    let sealed: Vec<u8> = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
        .iter()
        .copied()
        .chain("EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes))
        .collect();
    let names: Vec<String> = (0..20_001).map(|number| format!("{number}")).collect();
    let many: Vec<(&str, &[u8])> = names.iter().map(|name| (name.as_str(), &b""[..])).collect();
    for (name, bytes, but) in [
        ("a.docx", sealed.clone(), Why::Locked),
        ("b.xlsx", sealed, Why::Locked),
        ("c.pptx", pack(&many), Why::TooMuch),
        ("d.docx", b"PK\x03\x04 and nothing more".to_vec(), Why::Broken),
        ("e.key", pack(&[("Index/Document.iwa", b"x")]), Why::NotDrawn),
    ] {
        let path = here.put(&here.desk.folder, name, bytes);
        let said = match name {
            "b.xlsx" => here.desk.core.paper_table(&here.chat.id, &path, 0).await.map(|_| ()).map_err(why),
            _ => here.look(&path).await.map(|sight| sight.but).and_then(|but| but.map_or(Ok(()), Err)),
        };
        assert_eq!(said, Err(but), "{name}");
    }
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn nothing_in_a_file_of_office_reaches_the_net() {
    let here = Chat::new().await;
    let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let net = format!("http://{}", door.local_addr().unwrap());
    let types = r#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#;
    let kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let rels = |inside: &str| {
        format!(
            r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{inside}</Relationships>"#
        )
    };
    let about = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";
    let top = rels(&format!(
        r#"<Relationship Id="r1" Type="{kind}/officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="{about}" Target="docProps/core.xml"/>"#
    ));
    // Quick Look puts the title into the head of its page.
    let title = format!(
        r#"<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>&lt;/title&gt;&lt;link rel="preconnect" href="{net}"&gt;</dc:title></cp:coreProperties>"#
    );
    let links = rels(&format!(
        r#"<Relationship Id="p1" Type="{kind}/image" Target="{net}/picture.png" TargetMode="External"/><Relationship Id="t1" Type="{kind}/attachedTemplate" Target="{net}/template.dotx" TargetMode="External"/>"#
    ));
    let words = r#"<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body><w:p><w:r><w:t>&lt;img src="NET/words.png"&gt; Слова</w:t></w:r></w:p><w:p><w:r><w:drawing><wp:inline><wp:extent cx="900000" cy="900000"/><wp:docPr id="1" name="a"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="a"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:link="p1"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>"#
        .replace("NET", &net);
    let bytes = pack(&[
        ("[Content_Types].xml", types.as_bytes()),
        ("_rels/.rels", top.as_bytes()),
        ("word/_rels/document.xml.rels", links.as_bytes()),
        ("word/document.xml", words.as_bytes()),
        ("docProps/core.xml", title.as_bytes()),
    ]);
    let path = here.put(&here.desk.folder, "письмо.docx", bytes);
    assert_eq!(here.look(&path).await.unwrap().sizes.unwrap().len(), 1);
    let heard = tokio::time::timeout(std::time::Duration::from_millis(300), door.accept()).await;
    assert!(heard.is_err(), "somebody has called: {heard:?}");
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn of_a_file_of_keynote_the_first_page_is_seen_and_of_an_old_one_all() {
    let here = Chat::new().await;
    let picture = std::fs::read(fixture("turned.jpg")).unwrap();
    let pages = std::fs::read(fixture("deck.pdf")).unwrap();
    let new =
        here.put(&here.desk.folder, "новый.key", pack(&[("Index/Document.iwa", b"x"), ("preview.jpg", &picture)]));
    let sight = here.look(&new).await.unwrap();
    assert_eq!((sight.only_first, sight.picture.is_some(), sight.sizes), (true, true, None));
    assert!(!here.desk.core.draw_paper(&here.chat.id, &new, 1, 480).await.unwrap().is_empty());
    let old = here.put(&here.desk.folder, "старый.numbers", pack(&[("QuickLook/Preview.pdf", &pages)]));
    assert_eq!(here.look(&old).await.unwrap().sizes.unwrap().len(), 3);
    // Some are written as a folder, and a link in it leads nowhere.
    here.put(&here.desk.folder, "папка.pages/QuickLook/Preview.pdf", &pages);
    let folder = here.desk.folder.join("папка.pages");
    assert_eq!(here.look(folder.to_str().unwrap()).await.unwrap().sizes.unwrap().len(), 3);
    let diary = here.put(&here.desktop, "дневник.jpg", &picture);
    std::fs::create_dir(here.desk.folder.join("чужая.pages")).unwrap();
    symlink(diary, here.desk.folder.join("чужая.pages/preview.jpg")).unwrap();
    let foreign = here.look(here.desk.folder.join("чужая.pages").to_str().unwrap()).await.unwrap();
    assert_eq!(foreign.but, Some(Why::NotDrawn));
}

#[test(flavor = "multi_thread")]
async fn a_table_is_read_sheet_by_sheet_as_it_looks_there() {
    let here = Chat::new().await;
    let table = async |path: &str, sheet| here.desk.core.paper_table(&here.chat.id, path, sheet).await.map_err(why);
    let plain = here.put(&here.desk.folder, "смета.csv", "Имя;Цена\nЁлка;1 200,50\n");
    assert_eq!(
        table(&plain, 0).await.unwrap(),
        json!({ "sheets": [], "rows": [["Имя", "Цена"], ["Ёлка", "1 200,50"]] })
    );
    assert_eq!(json!(here.look(&plain).await.unwrap().kind), json!("table"));
    // Only macOS shuts in what reads the others.
    if !cfg!(target_os = "macos") {
        return;
    }
    let book = here.put(&here.desk.folder, "Смета.xlsx", std::fs::read(fixture("table.xlsx")).unwrap());
    let first = table(&book, 0).await.unwrap();
    assert_eq!(first["sheets"], json!(["Бюджет", "Люди"]), "a sheet that was hidden stays hidden");
    assert_eq!(first["rows"][0][0], json!({ "text": "Статья", "bold": true, "fill": "#1f3864", "ink": "#ffffff" }));
    let row = ["Шапка", "12\u{a0}000 ₽", "11500,5", "02.12.2026", "25,6%"].map(|text| json!(text));
    let seen: Vec<_> =
        first["rows"][1].as_array().unwrap().iter().map(|cell| cell.get("text").unwrap_or(cell).clone()).collect();
    assert_eq!(seen, row);
    assert_eq!(table(&book, 1).await.unwrap()["rows"], json!([[], [], ["", "Антон"]]), "a cell keeps its place");
    assert_eq!(table(&book, 2).await, Err(Why::Broken));
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn an_archive_tells_what_is_in_it_and_gives_nothing_out() {
    let here = Chat::new().await;
    let bytes = pack(&[
        ("site/index.html", b"<h1>"),
        ("site/\u{43c}\u{43e}\u{439} \u{43f}\u{43b}\u{430}\u{43d}.md", b"plan"),
        ("__MACOSX/site/._index.html", b""),
    ]);
    let path = here.put(&here.desk.folder, "сайт.zip", bytes);
    let inside = here.desk.core.inside_paper(&here.chat.id, &path).await.unwrap();
    let seen: Vec<_> = inside.entries.iter().map(|one| (one.name.as_str(), one.size, one.path.is_some())).collect();
    assert_eq!(seen, [("site/index.html", Some(4), false), ("site/мой план.md", Some(4), false)]);
    let broken = here.put(&here.desk.folder, "нет.zip", "nothing");
    assert!(here.desk.core.inside_paper(&here.chat.id, &broken).await.is_err());
}

#[test(flavor = "multi_thread")]
async fn a_page_in_html_has_what_lies_beside_it_and_nothing_that_the_chat_may_not_see() {
    let here = Chat::new().await;
    let html = "<link rel=stylesheet href=style.css><link rel=stylesheet href=../чужое.css><img src='%D0%B0.svg'><img src=.env>\
        <script>alert(1)</script><h1>Привет</h1>";
    let page = here.put(&here.desktop, "сайт/index.html", html);
    let named = here.put(&here.desktop, "сайт/style.css", "h1 { color: red }");
    here.put(&here.desktop, "сайт/а.svg", "<svg/>");
    here.put(&here.desktop, "сайт/.env", "TOKEN=1");
    here.put(&here.desktop, "чужое.css", "body { color: blue }");
    here.answer(&format!("Страница: {page}"));
    let core = &here.desk.core;
    // Only the page itself was named so far.
    assert_eq!(core.locked_page(&here.chat.id, &page).await.unwrap(), "<img><img><h1>Привет</h1>");
    here.answer(&format!("Стили в {named}"));
    assert!(core.locked_page(&here.chat.id, &page).await.unwrap().starts_with("<style>h1 { color: red }</style><img>"));
    // With the folder all of it was named, but for the keys.
    here.answer(&format!("Всё в {}/", here.desktop.join("сайт").display()));
    let whole = "<style>h1 { color: red }</style><img src=\"data:image/svg+xml;base64,PHN2Zy8+\"><img><h1>Привет</h1>";
    assert_eq!(core.locked_page(&here.chat.id, &page).await.unwrap(), whole);
    let text = here.put(&here.desk.folder, "a.txt", "<h1>");
    assert_eq!(core.locked_page(&here.chat.id, &text).await.map_err(why), Err(Why::NotDrawn));
}
