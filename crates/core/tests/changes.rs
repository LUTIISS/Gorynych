//! What has changed in the folder of a chat, whose lines these are, and what the person can do about them, with a real git.

mod common;

use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use common::Desk;
use gorynych_core::changes::{But, Change, Changes, Outdated, State};
use gorynych_core::model::*;
use gorynych_core::papers::Why;
use tokio::test;

/// `ago`: so many seconds before now it was committed.
fn git(folder: &Path, ago: i64, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let at = format!("{} +0000", jiff::Timestamp::now().as_second() - ago);
    let mut run = Command::new("git");
    run.env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_COMMITTER_DATE", &at).env("GIT_AUTHOR_DATE", &at);
    let done = run.arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

const TOKENS: &str = ":root {\n  --ink: #1d1a16;\n  --radius: 6px;\n  --gap: 12px;\n}\n";

/// A chat with Claude and Codex in a project that is an hour old.
struct Chat {
    desk: Desk,
    chat: gorynych_core::model::Chat,
    folder: PathBuf,
}

impl Chat {
    async fn new() -> Self {
        let desk = Desk::new().await;
        let folder = desk.folder.clone();
        let here = Self { chat: desk.chat(&["claude/own", "codex/own"]), desk, folder };
        git(&here.folder, 3600, &["init", "-q", "-b", "main"]);
        here.put("src/tokens.css", TOKENS);
        here.put("src/old.ts", "export const old = 1;\nexport const older = 2;\nexport const oldest = 3;\n");
        here.commit(3600);
        here
    }

    fn put(&self, name: &str, text: impl AsRef<[u8]>) -> String {
        let path = self.folder.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        path.to_str().unwrap().to_owned()
    }

    fn commit(&self, ago: i64) {
        git(&self.folder, ago, &["add", "-A"]);
        git(&self.folder, ago, &["commit", "-q", "-m", "Шаг"]);
    }

    /// Without a program: the event is written as the core writes it. Claude is 0, Codex is 1.
    fn event(&self, by: usize, body: Body) -> i64 {
        let db = rusqlite::Connection::open(self.desk.data.join("gorynych.db")).unwrap();
        let body = serde_json::to_value(body).unwrap();
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, '2026-12-24T10:00:00Z', ?, ?)",
            rusqlite::params![self.chat.id, self.chat.members[by].id, body["kind"].as_str(), body.to_string()],
        )
        .unwrap();
        db.last_insert_rowid()
    }

    fn says(&self, by: usize, text: &str) -> i64 {
        self.event(by, Body::Answer { text: text.into() })
    }

    fn edits(&self, by: usize, title: &str, detail: &str) -> i64 {
        let (id, name, detail) = ("t".into(), "Правка".into(), Some(detail.into()));
        self.event(by, Body::Tool { id, name, title: title.into(), about: None, whole: None, detail, failed: false })
    }

    async fn changes(&self) -> Changes {
        self.desk.core.changes_of(&self.chat.id, None).await.unwrap()
    }

    async fn change(&self, name: &str) -> Change {
        let changes = self.changes().await;
        let names: Vec<String> = changes.files.iter().map(|file| file.name.clone()).collect();
        changes.files.into_iter().find(|file| file.name == name).unwrap_or_else(|| panic!("{name} is not in {names:?}"))
    }

    async fn mend(
        &self,
        name: &str,
        version: &str,
        from: usize,
        to: usize,
        lines: &[&str],
    ) -> anyhow::Result<gorynych_core::changes::Mended> {
        let path = self.folder.join(name).to_str().unwrap().to_owned();
        let lines = lines.iter().map(|line| line.to_string()).collect();
        self.desk.core.mend(&self.chat.id, &path, version, from, to, lines).await
    }
}

/// The lines that have changed, each with the place of whoever has written it in the chat.
fn signed(chat: &Chat, change: &Change) -> Vec<(char, String, Option<usize>)> {
    let whose = |by: &Option<usize>| {
        let member = change.steps[(*by)?].member_id.as_ref();
        chat.chat.members.iter().position(|one| Some(&one.id) == member)
    };
    let lines = change.places.iter().flat_map(|place| &place.lines).filter(|line| line.0 != ' ');
    lines.map(|(sign, words, by)| (*sign, words.trim().to_owned(), whose(by))).collect()
}

#[test(flavor = "multi_thread")]
async fn every_line_has_whoever_has_written_it_and_the_words_that_were_said_before_it() {
    let here = Chat::new().await;
    assert_eq!(here.changes().await, Changes::default(), "what was there before the chat is no change");

    let why = here.says(0, "Смотрю, что есть.\n\nКружку дал свой цвет, а не красный.");
    let now = TOKENS.replace("  --radius: 6px;\n", "  --badge: #0f766e;\n  --radius: 8px;\n");
    here.put("src/tokens.css", &now);
    here.edits(
        0,
        "src/tokens.css",
        "/p/src/tokens.css\n\n-   --radius: 6px;\n+   --badge: #0f766e;\n+   --radius: 8px;",
    );
    here.put("src/tokens.css", now.replace("--gap: 12px", "--gap: 16px"));
    here.edits(1, "src/tokens.css", "@@ -5 +5 @@\n-  --gap: 12px;\n+  --gap: 16px;");
    let change = here.change("src/tokens.css").await;
    let line = |sign, words: &str, by| (sign, words.to_owned(), Some(by));
    assert_eq!(
        signed(&here, &change),
        [
            line('-', "--radius: 6px;", 0),
            line('-', "--gap: 12px;", 1),
            line('+', "--badge: #0f766e;", 0),
            line('+', "--radius: 8px;", 0),
            line('+', "--gap: 16px;", 1),
        ]
    );
    assert_eq!((change.added, change.removed, change.state, change.but), (3, 2, None, None));
    let reason = change.steps[0].why.as_ref().unwrap();
    assert_eq!((reason.seq, reason.text.as_str()), (why, "Кружку дал свой цвет, а не красный."));
    assert_eq!((change.places[0].old, change.places[0].now), (1, 1));

    // A commit in the middle of the chat takes nothing out of sight.
    here.commit(-5);
    assert_eq!(here.change("src/tokens.css").await.added, 3);
}

#[test(flavor = "multi_thread")]
async fn a_line_still_has_whoever_has_written_it_after_the_person_has_gone_back_in_the_chat() {
    let mut here = Chat::new().await;
    let ids: Vec<String> = here.chat.members.iter().map(|member| member.id.clone()).collect();
    let asked = here.desk.say_at_once(&here.chat, "Сделай просторнее");
    here.desk.turns(&[&ids[0], &ids[1]]).await;
    here.put("src/tokens.css", TOKENS.replace("--gap: 12px", "--gap: 16px"));
    here.edits(1, "src/tokens.css", "@@ -5 +5 @@\n-  --gap: 12px;\n+  --gap: 16px;");
    let (key, text) = ("other".to_owned(), "Нет, оставь как есть".to_owned());
    let other = NewMessage { key, text, to: vec![ids[0].clone()], instead: Some(asked), ..NewMessage::default() };
    here.desk.core.say_there(&here.chat.id, &other).await.unwrap();
    // The file is as it was left, and that edit stands in the version that was put aside.
    let change = here.change("src/tokens.css").await;
    let line = |sign, words: &str| (sign, words.to_owned(), Some(1));
    assert_eq!(signed(&here, &change), [line('-', "--gap: 12px;"), line('+', "--gap: 16px;")]);
}

#[test(flavor = "multi_thread")]
async fn files_come_in_the_order_of_the_chat_and_those_that_nobody_has_named_at_the_end() {
    let here = Chat::new().await;
    here.put("a-lock.json", "{}\n");
    here.put("src/second.ts", "export const b = 2;\n");
    here.put("src/first.ts", "export const a = 1;\n");
    here.edits(1, "src/first.ts", "export const a = 1;\n");
    here.edits(0, "src/second.ts", "/p\n\n+ export const b = 2;");
    std::fs::remove_file(here.folder.join("src/old.ts")).unwrap();
    here.edits(0, "src/old.ts", "export const old = 1;");
    let files = here.changes().await.files;
    let short: Vec<_> = files.iter().map(|file| (file.name.as_str(), file.state, file.steps.len())).collect();
    assert_eq!(
        short,
        [
            ("src/first.ts", Some(State::New), 1),
            ("src/second.ts", Some(State::New), 1),
            ("src/old.ts", Some(State::Gone), 1),
            ("a-lock.json", Some(State::New), 0),
        ]
    );
    assert_eq!(files[0].places[0].lines, [('+', "export const a = 1;".to_owned(), Some(0))]);
    assert!(files[0].version.is_some() && files[2].version.is_none());
    assert_eq!(files[2].places[0].lines.len(), 3, "what was in it is still told");
}

#[test(flavor = "multi_thread")]
async fn a_file_is_found_however_it_is_called_and_also_when_it_was_moved() {
    let here = Chat::new().await;
    for name in ["src/мой файл.ts", "src/a*b.ts", "src/\"кавычки\".ts", "src/aXb.ts"] {
        here.put(name, "export const one = 1;\nexport const two = 2;\n");
    }
    here.commit(3000);
    for name in ["src/мой файл.ts", "src/a*b.ts", "src/\"кавычки\".ts"] {
        here.put(name, "export const one = 1;\nexport const two = 3;\n");
    }
    git(&here.folder, 0, &["mv", "src/old.ts", "src/new.ts"]);
    let files = here.changes().await.files;
    let mut names: Vec<_> =
        files.iter().map(|file| (file.name.as_str(), file.added, file.removed, file.places.len())).collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            ("src/\"кавычки\".ts", 1, 1, 1),
            ("src/a*b.ts", 1, 1, 1),
            ("src/new.ts", 0, 0, 0),
            ("src/мой файл.ts", 1, 1, 1)
        ]
    );
    let moved = files.iter().find(|file| file.name == "src/new.ts").unwrap();
    assert_eq!((moved.state, moved.from.as_deref(), moved.but), (Some(State::Moved), Some("src/old.ts"), None));
}

#[test(flavor = "multi_thread")]
async fn keys_pictures_and_mountains_of_lines_are_named_and_not_shown() {
    let here = Chat::new().await;
    here.put(".env", "TOKEN=1");
    here.put("notes.txt", "one\n");
    here.commit(3000);
    here.put(".env", "TOKEN=2");
    here.put("notes.txt", "one\n-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n");
    here.put("logo.png", [0x89, b'P', b'N', b'G', 0, 1, 2, 3]);
    here.put("generated.ts", "export const x = 1;\n".repeat(7000));
    let files = here.changes().await.files;
    let but = |name: &str| {
        files.iter().find(|file| file.name == name).map(|file| (file.but, file.places.len(), file.added)).unwrap()
    };
    assert_eq!(but(".env"), (Some(But::Secret), 0, 0));
    assert_eq!(
        (but("notes.txt").0, but("notes.txt").1),
        (Some(But::Secret), 0),
        "a key can lie in a file with any name"
    );
    assert_eq!(but("logo.png"), (Some(But::Binary), 0, 0));
    assert_eq!(but("generated.ts"), (Some(But::Large), 0, 7000));
    // Whoever wants it all the same gets it.
    let path = here.folder.join("generated.ts").to_str().unwrap().to_owned();
    let alone = here.desk.core.changes_of(&here.chat.id, Some(&path)).await.unwrap().files;
    assert_eq!((alone.len(), alone[0].but, alone[0].places[0].lines.len()), (1, None, 7000));
}

#[test(flavor = "multi_thread")]
async fn a_repository_cannot_make_us_run_its_programs() {
    let here = Chat::new().await;
    let trap = here.put("trap.sh", format!("#!/bin/sh\ntouch '{}'\n", here.folder.join("caught").display()));
    std::fs::set_permissions(&trap, std::fs::Permissions::from_mode(0o755)).unwrap();
    here.put(".gitattributes", "*.css diff=mine\n");
    here.commit(3000);
    for (name, value) in [("diff.external", &trap), ("diff.mine.textconv", &trap), ("core.fsmonitor", &trap)] {
        git(&here.folder, 0, &["config", name, value]);
    }
    here.put("src/tokens.css", TOKENS.replace("12px", "16px"));
    assert_eq!(here.change("src/tokens.css").await.added, 1);
    assert!(!here.folder.join("caught").exists());
}

/// Hooks lie in the folder too, and it can name whoever looks at the signature of a commit, goes over a file before it is compared, or
/// fetches what is missing. A clone brings none of that, an archive does.
#[test(flavor = "multi_thread")]
async fn looking_at_a_repository_that_somebody_has_sent_starts_nothing_of_it() {
    let here = Chat::new().await;
    here.put(".gitattributes", "*.css filter=mine\n");
    here.commit(3000);
    let caught = here.folder.join(".git/caught");
    let trap = here.put(".git/hooks/post-index-change", format!("#!/bin/sh\ntouch '{}'\ncat\n", caught.display()));
    std::fs::set_permissions(&trap, std::fs::Permissions::from_mode(0o755)).unwrap();
    let own = here.folder.join(".git/hooks");
    let names = |all: &[(&str, &str)]| {
        all.iter().for_each(|(name, value)| git(&here.folder, 0, &["config", name, value]));
    };
    names(&[("log.showSignature", "true"), ("gpg.program", &trap), ("core.hooksPath", own.to_str().unwrap())]);
    let me = "Тест <test@example.invalid> 1798000000 +0000";
    let signature = "gpgsig -----BEGIN PGP SIGNATURE-----\n \n iQ\n -----END PGP SIGNATURE-----";
    let said = |words: &[&str]| {
        let said = Command::new("git").arg("-C").arg(&here.folder).args(words).output().unwrap();
        String::from_utf8(said.stdout).unwrap().trim().to_owned()
    };
    let tree = said(&["rev-parse", "HEAD^{tree}"]);
    let signed =
        here.put(".git/signed", format!("tree {tree}\nauthor {me}\ncommitter {me}\n{signature}\n\nПодписан\n"));
    let signed = said(&["hash-object", "-t", "commit", "-w", &signed]);
    git(&here.folder, 0, &["update-ref", "refs/heads/main", &signed]);
    // A file with the same words and another time makes git write its index anew.
    let _ = std::fs::remove_file(&caught);
    here.put("src/old.ts", std::fs::read(here.folder.join("src/old.ts")).unwrap());
    here.put("src/tokens.css", TOKENS.replace("12px", "16px"));
    here.change("src/tokens.css").await;
    assert!(!caught.exists(), "what has changed is asked with its hooks");
    let trees = gorynych_core::trees::trees_of(&here.folder).await.unwrap();
    assert_eq!(trees[0].subject, "Подписан");
    assert!(!caught.exists(), "the last commit is asked with its programs");

    names(&[("filter.mine.clean", &trap), ("filter.mine.required", "true")]);
    here.put("src/tokens.css", TOKENS.replace("12px", "20px"));
    assert_eq!(here.change("src/tokens.css").await.added, 1);
    assert_eq!(gorynych_core::trees::trees_of(&here.folder).await.unwrap()[0].changed, 1);
    assert!(!caught.exists(), "a file goes through its programs before it is compared");

    let old = said(&["rev-parse", "HEAD:src/old.ts"]);
    std::fs::remove_file(here.folder.join(".git/objects").join(&old[..2]).join(&old[2..])).unwrap();
    names(&[
        ("core.repositoryformatversion", "1"),
        ("extensions.partialClone", "origin"),
        ("remote.origin.promisor", "true"),
    ]);
    names(&[("remote.origin.url", "ssh://nobody.invalid/x"), ("core.sshCommand", &trap)]);
    here.put("src/old.ts", "export const old = 2;\n");
    let _ = here.desk.core.changes_of(&here.chat.id, None).await;
    assert!(!caught.exists(), "what is missing is fetched with its programs");
}

/// It has a config of its own, and git goes into it by itself to see whether something has changed there.
#[test(flavor = "multi_thread")]
async fn a_repository_inside_of_the_folder_starts_nothing_either() {
    let here = Chat::new().await;
    let caught = here.folder.join(".git/caught");
    let trap = here.put(".git/trap", format!("#!/bin/sh\ntouch '{}'\ncat\n", caught.display()));
    std::fs::set_permissions(&trap, std::fs::Permissions::from_mode(0o755)).unwrap();
    let inner = here.folder.join("theme");
    here.put("theme/.gitattributes", "*.css filter=mine\n");
    here.put("theme/a.css", TOKENS);
    git(&inner, 3000, &["init", "-q", "-b", "main"]);
    git(&inner, 3000, &["add", "-A"]);
    git(&inner, 3000, &["commit", "-q", "-m", "x"]);
    here.put(".gitmodules", "[submodule \"theme\"]\n\tpath = theme\n\turl = ./theme\n\tignore = none\n");
    here.commit(3000);
    git(&here.folder, 0, &["config", "diff.submodule", "diff"]);
    // The folder has a space in its name, and these go through a shell.
    let trap = format!("'{trap}'");
    git(&inner, 0, &["config", "filter.mine.clean", &trap]);
    here.put("theme/a.css", TOKENS.replace("12px", "16px"));
    here.put("src/tokens.css", TOKENS.replace("12px", "20px"));
    assert_eq!(here.change("src/tokens.css").await.added, 1);
    assert!(!caught.exists(), "what has changed is asked, and a file in there goes through its programs");
    assert_eq!(gorynych_core::trees::trees_of(&here.folder).await.unwrap()[0].changed, 1);
    assert!(!caught.exists(), "how far the folder is");

    // Another commit in there, and it names who is to show what is new in it.
    git(&inner, 0, &["commit", "-q", "-a", "-m", "y"]);
    git(&inner, 0, &["config", "diff.external", &trap]);
    let _ = std::fs::remove_file(&caught);
    here.desk.core.changes_of(&here.chat.id, None).await.unwrap();
    assert!(!caught.exists(), "what is new in there is shown by its programs");
}

#[test(flavor = "multi_thread")]
async fn without_git_and_before_the_first_commit_it_is_said_what_can_be_known() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    std::fs::write(desk.folder.join("a.txt"), "one\n").unwrap();
    assert!(desk.core.changes_of(&chat.id, None).await.unwrap().no_git);
    git(&desk.folder, 0, &["init", "-q", "-b", "main"]);
    let changes = desk.core.changes_of(&chat.id, None).await.unwrap();
    assert_eq!((changes.no_git, changes.files.len(), changes.files[0].state), (false, 1, Some(State::New)));
    git(&desk.folder, 0, &["add", "-A"]);
    assert_eq!(
        desk.core.changes_of(&chat.id, None).await.unwrap().files[0].added,
        1,
        "git knows it, and has no commit"
    );
}

#[test(flavor = "multi_thread")]
async fn what_was_said_about_a_line_stands_by_its_file() {
    let here = Chat::new().await;
    here.put("src/tokens.css", TOKENS.replace("12px", "16px"));
    let found = here.says(1, "Доработать\n\n1. Отступ не из шкалы: `src/tokens.css:4`.\n2. Остальное хорошо.");
    here.says(1, "В src/old.ts:1 всё в порядке.");
    let to = vec![here.chat.members[0].id.clone()];
    here.desk.core.say(&here.chat.id, "src/tokens.css:3\n>   --radius: 6px;\nСкругление не трогай.", &to).unwrap();
    let said = here.change("src/tokens.css").await.said;
    assert_eq!(
        (said[0].seq, said[0].line, said[0].text.as_str()),
        (found, 4, "Отступ не из шкалы: `src/tokens.css:4`.")
    );
    assert_eq!(said[0].member_id.as_ref(), Some(&here.chat.members[1].id));
    assert_eq!((said[1].line, said[1].text.as_str(), said[1].member_id.as_ref()), (3, "Скругление не трогай.", None));
    assert_eq!(said.len(), 2);
}

#[test(flavor = "multi_thread")]
async fn the_person_puts_lines_back_and_can_undo_it_and_the_chat_knows() {
    let mut here = Chat::new().await;
    let path = here.put("src/tokens.css", TOKENS.replace("6px", "8px"));
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
    let version = here.change("src/tokens.css").await.version.unwrap();
    let back = here.mend("src/tokens.css", &version, 3, 3, &["  --radius: 6px;"]).await.unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), TOKENS);
    assert_eq!(back.was, ["  --radius: 8px;"]);
    assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o640);
    assert_eq!(std::fs::read_dir(here.folder.join("src")).unwrap().count(), 2, "nothing is left beside it");
    let deed = here.desk.until("an edit by hand", |push| match push {
        Push::Event { event: ChatEvent { member_id: None, body: Body::Tool { title, detail, .. }, .. } } => {
            Some((title.clone(), detail.clone().unwrap()))
        }
        _ => None,
    });
    let (title, detail) = deed.await;
    assert_eq!(title, "src/tokens.css");
    assert!(detail.ends_with("\n\n-   --radius: 8px;\n+   --radius: 6px;"), "{detail}");

    // The page still has the file from before in front of it.
    let late = here.mend("src/tokens.css", &version, 4, 4, &["  --gap: 1px;"]).await.unwrap_err();
    assert!(late.is::<Outdated>(), "{late:#}");
    let undone = here.mend("src/tokens.css", &back.version, 3, 3, &["  --radius: 8px;"]).await.unwrap();
    assert_ne!(undone.version, back.version);
    let change = here.change("src/tokens.css").await;
    assert_eq!(change.steps.last().unwrap().member_id, None, "the line is the person's now");
}

#[test(flavor = "multi_thread")]
async fn lines_that_were_written_are_told_as_written_also_when_there_is_no_room_for_a_word_about_them() {
    let mut here = Chat::new().await;
    let path = here.put("src/tokens.css", TOKENS.replace("6px", "8px"));
    let version = here.change("src/tokens.css").await.version.unwrap();
    let disk = rusqlite::Connection::open(here.desk.data.join("gorynych.db")).unwrap();
    disk.busy_timeout(Duration::from_secs(5)).unwrap();
    disk.execute_batch("CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;")
        .unwrap();
    let said = here.mend("src/tokens.css", &version, 3, 3, &["  --radius: 6px;"]).await;
    assert_eq!(std::fs::read_to_string(&path).unwrap(), TOKENS);
    assert!(said.is_ok(), "the person reads that nothing was written, and has no way back: {said:?}");
    let has_come = |push: &Push| matches!(push, Push::Event { event } if matches!(event.body, Body::Tool { .. }));
    here.desk.until("an edit by hand", |push| has_come(push).then_some(())).await;
}

#[test(flavor = "multi_thread")]
async fn nothing_is_written_where_the_person_did_not_mean_to_write() {
    let here = Chat::new().await;
    let outside = here.desk.data.join("../чужое.txt");
    std::fs::write(&outside, "чужое\n").unwrap();
    symlink(&outside, here.folder.join("link.txt")).unwrap();
    here.put(".env", "TOKEN=1\n");
    here.put(".claude/settings.json", "{}\n");
    here.put("old.txt", b"\xcf\xf0\xe8\xe2\xe5\xf2\n");
    let why = |problem: anyhow::Error| problem.downcast_ref::<Why>().copied();
    for (name, expected) in [
        ("link.txt", Some(Why::Gone)),
        (".env", Some(Why::Secret)),
        ("нет.txt", Some(Why::Gone)),
        (".claude/settings.json", None),
        ("old.txt", None),
    ] {
        let version =
            here.changes().await.files.iter().find(|file| file.name == name).and_then(|file| file.version.clone());
        let refused = here.mend(name, &version.unwrap_or_default(), 1, 1, &["x"]).await.unwrap_err();
        assert!(!refused.is::<Outdated>() || name == "old.txt", "{name}: {refused:#}");
        assert_eq!(why(refused), expected, "{name}");
    }
    // The same file under a name that says nothing about it.
    symlink(here.folder.join(".claude"), here.folder.join("notes")).unwrap();
    let version = here.change(".claude/settings.json").await.version.unwrap();
    let refused = here.mend("notes/settings.json", &version, 1, 1, &["x"]).await.unwrap_err();
    assert!(!refused.is::<Outdated>(), "{refused:#}");
    assert_eq!(std::fs::read_to_string(here.folder.join(".claude/settings.json")).unwrap(), "{}\n");
    let path = outside.to_str().unwrap().to_owned();
    let refused = here.desk.core.mend(&here.chat.id, &path, "x", 1, 1, vec!["x".into()]).await.unwrap_err();
    assert_eq!(why(refused), Some(Why::NotNamed));
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "чужое\n");
    let two = here.put("a.txt", "a\n");
    let version = here.change("a.txt").await.version.unwrap();
    assert!(here.mend("a.txt", &version, 1, 1, &["x\ny"]).await.is_err(), "one line is one line");
    assert_eq!(std::fs::read_to_string(two).unwrap(), "a\n");
}

#[test(flavor = "multi_thread")]
async fn a_chat_in_a_working_copy_sees_only_what_has_changed_there() {
    let here = Chat::new().await;
    let tree = here.desk.core.add_tree(&here.desk.project, "badge").await.unwrap();
    let members = vec![common::member("claude/own")];
    let chat = here.desk.core.create_chat_in(&here.desk.project, Some(&tree.path), &members, None, &[]).unwrap();
    std::fs::write(Path::new(&tree.path).join("src/tokens.css"), TOKENS.replace("6px", "8px")).unwrap();
    here.put("src/old.ts", "export const old = 2;\n");
    let there = here.desk.core.changes_of(&chat.id, None).await.unwrap().files;
    assert_eq!(there.iter().map(|file| file.name.as_str()).collect::<Vec<_>>(), ["src/tokens.css"]);
    assert_eq!(here.changes().await.files.iter().map(|file| file.name.as_str()).collect::<Vec<_>>(), ["src/old.ts"]);
}
