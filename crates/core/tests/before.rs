//! The files of a folder go back to how they were before a message, and only those that the answers to it have changed.

mod common;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use common::{Desk, member};
use gorynych_core::Fork;
use gorynych_core::before::{But, By, FileBefore, FilesBefore, How, No, Outdated, Point, TakenBack, Wanted, Wish};
use gorynych_core::core::Said;
use gorynych_core::model::*;
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let mut run = Command::new("git");
    let done = run.env("GIT_CONFIG_GLOBAL", "/dev/null").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

const LINES: &str = "1\n2\n3\n4\n5\n";

/// A project with git in it, and a chat that has said nothing yet.
struct Here {
    desk: Desk,
    chat: Chat,
    folder: PathBuf,
}

impl Here {
    async fn new(accounts: &[&str]) -> Self {
        Self::on(Desk::new().await, accounts)
    }

    fn on(desk: Desk, accounts: &[&str]) -> Self {
        let folder = desk.folder.clone();
        for (name, text) in [("a.txt", "one"), ("lines.txt", LINES), (".gitignore", "*.log\n.env\n")] {
            std::fs::write(folder.join(name), text).unwrap();
        }
        git(&folder, &["init", "-q", "-b", "main"]);
        git(&folder, &["add", "-A"]);
        git(&folder, &["commit", "-q", "-m", "Первый шаг"]);
        Self { chat: desk.chat(accounts), desk, folder }
    }

    fn write(&self, name: &str, text: &str) {
        std::fs::write(self.folder.join(name), text).unwrap();
    }

    /// `-` for one that is not there.
    fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.folder.join(name)).unwrap_or("-".into())
    }

    fn all(&self) -> Vec<String> {
        self.chat.members.iter().map(|member| member.id.clone()).collect()
    }

    /// Says it to everybody and waits for their answers.
    async fn ask(&mut self, text: &str) -> i64 {
        let chat = self.chat.clone();
        self.ask_in(&chat, text).await
    }

    async fn ask_in(&mut self, chat: &Chat, text: &str) -> i64 {
        let seq = self.desk.say_at_once(chat, text);
        let ids: Vec<&str> = chat.members.iter().map(|member| member.id.as_str()).collect();
        self.desk.turns(&ids).await;
        seq
    }

    async fn list(&self, seq: i64) -> FilesBefore {
        self.list_at(Point { seq: Some(seq), ..Point::default() }).await
    }

    async fn list_at(&self, point: Point<'_>) -> FilesBefore {
        self.desk.core.files_before(&self.chat.id, point).await.unwrap()
    }

    /// Whether files are remembered before each message. That is so until the person says no.
    fn remember(&self, is_wanted: bool) {
        let value = if is_wanted { serde_json::Value::Null } else { false.into() };
        self.desk.core.set(&serde_json::Map::from_iter([("filesBack".to_owned(), value)])).unwrap();
    }

    async fn no(&self, seq: i64) -> Option<No> {
        self.list(seq).await.no
    }

    async fn return_files(&self, seq: i64, wish: &Wish) -> anyhow::Result<TakenBack> {
        self.desk.core.return_files(&self.chat.id, Point { seq: Some(seq), ..Point::default() }, wish).await
    }

    async fn undo(&self, done: &TakenBack) -> anyhow::Result<TakenBack> {
        self.desk.core.undo_files(&self.chat.id, done.moment.parse().unwrap()).await
    }

    async fn say_there(
        &self,
        instead: Option<i64>,
        way: Option<&str>,
        text: &str,
        returns: Option<Wish>,
    ) -> anyhow::Result<i64> {
        static KEYS: AtomicU32 = AtomicU32::new(0);
        let key = format!("key-{}", KEYS.fetch_add(1, Ordering::Relaxed));
        let (text, way) = (text.into(), way.map(str::to_owned));
        let message = NewMessage { key, text, to: self.all(), instead, way, returns, ..NewMessage::default() };
        match self.desk.core.say_there(&self.chat.id, &message).await? {
            Said::Seq(seq) => Ok(seq),
            Said::Waits(_) => panic!("it stands in the line"),
        }
    }

    async fn answers(&mut self) {
        let all = self.all();
        self.desk.turns(&all.iter().map(String::as_str).collect::<Vec<_>>()).await;
    }

    fn events(&self) -> Vec<Body> {
        let events = self.desk.core.events(&self.chat.id, None, 500).unwrap().0;
        events.into_iter().map(|event| event.body).collect()
    }

    /// What stands in the chat about files that went back.
    fn returned(&self) -> Vec<(Vec<String>, bool)> {
        let returned = self.events().into_iter().filter_map(|body| match body {
            Body::Returned { files, undoes, .. } => Some((files, undoes.is_some())),
            _ => None,
        });
        returned.collect()
    }

    fn versions(&self) -> Vec<Option<String>> {
        let chats = self.desk.core.state().unwrap().chats;
        let chat = chats.into_iter().find(|one| one.id == self.chat.id).unwrap();
        chat.versions.into_iter().next().unwrap().ways
    }
}

/// All that would come back by itself, as a page sends it.
fn wish(list: &FilesBefore) -> Wish {
    Wish { files: list.files.iter().filter(|file| file.ours).map(wanted).collect(), rest: true }
}

fn only(files: &[&FileBefore]) -> Wish {
    Wish { files: files.iter().copied().map(wanted).collect(), rest: false }
}

fn wanted(file: &FileBefore) -> Wanted {
    Wanted { name: file.name.clone(), version: file.version.clone() }
}

fn of<'a>(list: &'a FilesBefore, name: &str) -> &'a FileBefore {
    let found = list.files.iter().find(|file| file.name == name);
    found.unwrap_or_else(|| panic!("{name} is not in {list:?}"))
}

fn names(list: &FilesBefore) -> Vec<(&str, How, bool)> {
    list.files.iter().map(|file| (file.name.as_str(), file.how, file.ours)).collect()
}

#[test(flavor = "multi_thread")]
async fn files_go_back_together_with_a_changed_message_and_one_press_takes_that_back() {
    for account in ["claude/own", "codex/own"] {
        let mut here = Here::new(&[account]).await;
        here.write("mine.txt", "not in git yet");
        let first = here.ask("пиши: a.txt ONE").await;
        here.ask("пиши: новая/b.txt two").await;
        here.ask("пиши: mine.txt").await;
        let list = here.list(first).await;
        let files = [("a.txt", How::Back, true), ("mine.txt", How::Returns, true), ("новая/b.txt", How::Goes, true)];
        assert_eq!((names(&list), list.others, list.commits), (files.into(), 0, 0), "{account}");
        assert_eq!(
            list.files.iter().all(|file| file.by_command),
            account == "codex/own",
            "only Claude names its files"
        );
        let second = here.ask("Расскажи").await;
        assert_eq!(names(&here.list(second).await), [], "nothing has happened since");

        here.say_there(Some(first), None, "Иначе\nчто слышал", Some(wish(&list))).await.unwrap();
        here.answers().await;
        assert_eq!(["a.txt", "mine.txt", "новая/b.txt"].map(|name| here.read(name)), ["one", "not in git yet", "-"]);
        assert!(!here.folder.join("новая").exists(), "the folder that it had made has gone with it");
        let all = ["a.txt", "mine.txt", "новая/b.txt"].map(str::to_owned).to_vec();
        assert_eq!(here.returned(), [(all.clone(), false)]);
        let heard = here.desk.said(&here.chat, &here.all()[0]).pop().unwrap();
        assert!(heard.contains("put these files of the folder back") && heard.contains("> новая/b.txt"), "{heard}");
        // Nothing of it has stayed. Only of commands nobody knows what else they have changed.
        assert_eq!(heard.contains("<went_back>"), account == "codex/own", "{heard}");

        let Some(Body::Returned { moment: Some(moment), .. }) =
            here.events().into_iter().find(|body| matches!(body, Body::Returned { .. }))
        else {
            panic!("it can be undone")
        };
        let undone = here.desk.core.undo_files(&here.chat.id, moment.parse().unwrap()).await.unwrap();
        assert_eq!((undone.files.clone(), undone.stayed.len()), (all.clone(), 0));
        assert_eq!(["a.txt", "mine.txt", "новая/b.txt"].map(|name| here.read(name)), ["ONE", "-", "two"]);
        assert_eq!(here.returned(), [(all.clone(), false), (all, true)]);
        // And there again.
        here.undo(&undone).await.unwrap();
        assert_eq!(["a.txt", "mine.txt", "новая/b.txt"].map(|name| here.read(name)), ["one", "not in git yet", "-"]);
    }
}

#[test(flavor = "multi_thread")]
async fn a_message_that_is_only_changed_leaves_every_file_where_it_is() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    here.say_there(Some(first), None, "Иначе\nчто слышал", None).await.unwrap();
    here.answers().await;
    assert_eq!(here.read("a.txt"), "ONE");
    assert!(here.returned().is_empty());
    let heard = here.desk.said(&here.chat, &here.all()[0]).pop().unwrap();
    assert!(heard.contains("The files were not taken back") && heard.contains("- a.txt"), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn what_others_have_written_into_the_same_folder_is_named_and_stays() {
    let mut here = Here::new(&["claude/own"]).await;
    let other = here.desk.chat(&["claude/own"]);
    here.desk
        .core
        .change_chat(&other.id, &ChatChange { title: Some("Рядом".into()), ..ChatChange::default() })
        .unwrap();
    let first = here.ask("пиши: a.txt ONE").await;
    here.ask(&format!("пиши: lines.txt {}", LINES.replace('1', "ONE").replace('\n', "\\n"))).await;
    here.ask("пиши: both.txt theirs").await;
    here.ask_in(&other, &format!("пиши: lines.txt {}", "ONE\n2\n3\n4\nFIVE\n".replace('\n', "\\n"))).await;
    here.ask_in(&other, "пиши: other.txt x").await;
    // No person is that fast, and the disks of Linux have a clock that is some milliseconds behind.
    tokio::time::sleep(Duration::from_millis(50)).await;
    here.write("both.txt", "theirs and mine");
    here.write("mine.txt", "x");

    let list = here.list(first).await;
    let files = [("a.txt", How::Back, true), ("both.txt", How::Goes, false), ("lines.txt", How::Lines, false)];
    assert_eq!((names(&list), list.others), (files.into(), 2), "{list:?}");
    assert_eq!(of(&list, "both.txt").by, [By::You]);
    assert_eq!(of(&list, "lines.txt").by, [By::Chat { chat_id: other.id.clone(), title: "Рядом".into() }]);

    let done = here.return_files(first, &wish(&list)).await.unwrap();
    assert_eq!((done.files, done.stayed), (vec!["a.txt".to_owned()], vec![]));
    assert_eq!(
        ["a.txt", "both.txt", "other.txt", "mine.txt"].map(|name| here.read(name)),
        ["one", "theirs and mine", "x", "x"]
    );
    assert_eq!(here.read("lines.txt"), "ONE\n2\n3\n4\nFIVE\n");

    // Only when the person says so, and then the lines of the other one stay.
    let list = here.list(first).await;
    here.return_files(first, &only(&[of(&list, "lines.txt")])).await.unwrap();
    assert_eq!(
        (here.read("lines.txt"), here.read("both.txt")),
        ("1\n2\n3\n4\nFIVE\n".into(), "theirs and mine".into())
    );
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_stays_is_somebody_else_too() {
    let mut here = Here::new(&["claude/own", "codex/own"]).await;
    let [claude, codex] = [0, 1].map(|place| here.chat.members[place].id.clone());
    let say = |here: &Here, text: &str, to: &str| {
        let Said::Seq(seq) = here.desk.core.say(&here.chat.id, text, &[to.to_owned()]).unwrap() else { panic!() };
        seq
    };
    // Codex goes on with the first message while the second is answered.
    say(&here, &format!("пиши долго: lines.txt {}", LINES.replace('1', "ONE").replace('\n', "\\n")), &claude);
    here.desk.until("its first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let second = say(&here, "командой: a.txt TWO", &codex);
    here.desk.turns(&[&codex]).await;
    let list = here.list(second).await;
    assert_eq!((names(&list), list.others), (vec![("a.txt", How::Back, true)], 0), "{list:?}");
    here.desk.core.stop(&claude).unwrap();
}

#[test(flavor = "multi_thread")]
async fn when_somebody_changes_a_file_while_the_list_is_read_nothing_happens_at_all() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    here.ask("пиши: b.txt two").await;
    let list = here.list(first).await;
    here.write("a.txt", "ONE, and a word of mine");
    let refused = here.say_there(Some(first), None, "Иначе", Some(wish(&list))).await.unwrap_err();
    assert!(refused.is::<Outdated>(), "{refused:#}");
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("ONE, and a word of mine".into(), "two".into()));
    let asked = here.events().iter().filter(|body| matches!(body, Body::User { .. })).count();
    assert_eq!((asked, here.returned()), (2, vec![]), "nothing was said, and nobody has to undo anything");

    // The next list says so, and the rest can go alone.
    let list = here.list(first).await;
    assert_eq!(names(&list), [("a.txt", How::Back, false), ("b.txt", How::Goes, true)]);
    here.return_files(first, &wish(&list)).await.unwrap();
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("ONE, and a word of mine".into(), "-".into()));
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_still_goes_on_is_stopped_and_what_it_did_since_goes_back_as_well() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    let list = here.list(first).await;
    here.desk.say(&here.chat.clone(), "пиши долго: b.txt two");
    here.desk.until("its first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let refused = here.return_files(first, &wish(&list)).await.unwrap_err();
    assert!(refused.to_string().contains("Останови ответ"), "files alone wait for the end: {refused:#}");
    assert_eq!(here.read("a.txt"), "ONE");

    here.say_there(Some(first), None, "Расскажи", Some(wish(&list))).await.unwrap();
    // The one that was stopped, and the new one.
    here.answers().await;
    here.answers().await;
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("one".into(), "-".into()));
    assert_eq!(here.returned(), [(vec!["a.txt".to_owned(), "b.txt".to_owned()], false)]);

    // Without all of it only what was named, and the agent hears of both.
    let second = here.ask("пиши: a.txt TWO").await;
    here.ask("пиши: c.txt three").await;
    let list = here.list(second).await;
    here.ask("пиши: d.txt four").await;
    let wanted = only(&[of(&list, "a.txt")]);
    here.say_there(Some(second), None, "Иначе\nчто слышал", Some(wanted)).await.unwrap();
    here.answers().await;
    assert_eq!(["a.txt", "c.txt", "d.txt"].map(|name| here.read(name)), ["one", "three", "four"]);
    let heard = here.desk.said(&here.chat, &here.all()[0]).pop().unwrap();
    assert!(heard.contains("Some files were taken back and others were not"), "{heard}");
    assert!(["- c.txt", "- d.txt"].iter().all(|file| heard.contains(file)) && !heard.contains("- a.txt"), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn an_older_version_goes_on_with_the_files_that_it_had() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    let list = here.list(first).await;
    here.say_there(Some(first), None, "пиши: b.txt two", Some(wish(&list))).await.unwrap();
    here.answers().await;
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("one".into(), "two".into()));

    let old = here.versions()[0].clone().unwrap();
    let point = Point { way: Some(&old), ..Point::default() };
    let list = here.list_at(point).await;
    assert_eq!(names(&list), [("a.txt", How::Back, true), ("b.txt", How::Goes, true)]);
    here.say_there(None, Some(&old), "Продолжай", Some(wish(&list))).await.unwrap();
    here.answers().await;
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("ONE".into(), "-".into()));

    // And once more to the other one, this time as the files are.
    let new = here.versions().into_iter().flatten().next().unwrap();
    here.say_there(None, Some(&new), "Продолжай", None).await.unwrap();
    here.answers().await;
    assert_eq!((here.read("a.txt"), here.read("b.txt")), ("ONE".into(), "-".into()));
    assert_eq!(here.returned().len(), 2);
}

#[test(flavor = "multi_thread")]
async fn where_nobody_knows_how_the_files_were_the_reason_is_said() {
    let mut here = Here::new(&["claude/own"]).await;
    here.remember(false);
    let unseen = here.ask("пиши: a.txt ONE").await;
    assert_eq!(here.no(unseen).await, Some(No::Off));
    assert!(!here.desk.data.join("before.db").exists(), "nothing was kept");
    here.remember(true);
    assert_eq!(here.no(unseen).await, Some(No::Never));
    let refused = here.return_files(unseen, &Wish { rest: true, ..Wish::default() }).await.unwrap_err();
    assert!(refused.to_string().contains("уже не вернуть"), "{refused:#}");

    git(&here.folder, &["branch", "old"]);
    here.write("b.txt", "x");
    git(&here.folder, &["add", "-A"]);
    git(&here.folder, &["commit", "-q", "-m", "Второй шаг"]);
    let seen = here.ask("пиши: a.txt TWO").await;
    assert_eq!(here.no(seen).await, None);
    git(&here.folder, &["commit", "-q", "-a", "-m", "Третий шаг"]);
    git(&here.folder, &["checkout", "-q", "-b", "next"]);
    let list = here.list(seen).await;
    let own = vec![("a.txt", How::Back, true)];
    assert_eq!((names(&list), list.commits), (own, 1), "a new branch from here is no other");
    git(&here.folder, &["checkout", "-q", "old"]);
    assert_eq!(here.no(seen).await, Some(No::Branch));
    git(&here.folder, &["checkout", "-q", "main"]);
    assert_eq!(here.no(seen).await, None);

    let other = here.desk.folder.with_file_name("Другой");
    std::fs::create_dir(&other).unwrap();
    let project = here.desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    here.desk.core.move_chat(&here.chat.id, &project, None).await.unwrap();
    assert_eq!(here.no(seen).await, Some(No::Moved));
    std::fs::remove_dir_all(&other).unwrap();
    assert_eq!(here.no(seen).await, Some(No::Gone));
}

#[test(flavor = "multi_thread")]
async fn whoever_is_quicker_than_the_look_or_only_goes_on_leaves_nothing_to_guess() {
    let mut here = Here::new(&["claude/own"]).await;
    let claude = here.all()[0].clone();
    // It takes a moment to read all of these, and the agent does something at once.
    (0..4000).for_each(|n| here.write(&format!("{n}.csv"), &format!("{n},").repeat(200)));
    let chat = here.chat.clone();
    let quick = here.desk.say_at_once(&chat, "выполни: make a.txt");
    let (ask, _) = here.desk.ask().await;
    here.desk.core.answer(&ask, true, None, Answers::new()).unwrap();
    here.answers().await;
    assert_eq!(here.no(quick).await, Some(No::Late));

    // What was not seen at its beginning is not known when it is taken up again, also not by the next run of the app.
    here.remember(false);
    let broken = here.desk.say_at_once(&chat, "пиши долго: a.txt ONE");
    here.desk.until("its first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    here.desk.core.stop(&claude).unwrap();
    here.answers().await;
    here.remember(true);
    here.desk.restart();
    here.desk.core.again(&claude).unwrap();
    here.answers().await;
    assert_eq!(here.no(broken).await, Some(No::Never));
}

#[test(flavor = "multi_thread")]
async fn a_chat_in_a_working_copy_gives_back_what_lies_there_and_nothing_of_the_project() {
    let mut here = Here::new(&["claude/own"]).await;
    let copy = PathBuf::from(here.desk.core.add_tree(&here.desk.project, "side").await.unwrap().path);
    let folder = copy.to_str().unwrap();
    here.chat =
        here.desk.core.create_chat_in(&here.desk.project, Some(folder), &[member("claude/own")], None, &[]).unwrap();
    let first = here.ask("пиши: a.txt ONE").await;
    here.write("a.txt", "in the project");
    let list = here.list(first).await;
    assert_eq!((names(&list), list.others), (vec![("a.txt", How::Back, true)], 0));
    assert_eq!(Path::new(&of(&list, "a.txt").path), copy.canonicalize().unwrap().join("a.txt"));
    here.return_files(first, &wish(&list)).await.unwrap();
    assert_eq!(std::fs::read_to_string(copy.join("a.txt")).unwrap(), "one");
    assert_eq!(here.read("a.txt"), "in the project");
}

#[test(flavor = "multi_thread")]
async fn a_folder_without_git_gives_its_files_back_too() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("план.md"), "one").unwrap();
    let chat = desk.chat(&["claude/own"]);
    let folder = desk.folder.clone();
    let first = desk.say_at_once(&chat, "пиши: план.md two");
    desk.turns(&[&chat.members[0].id]).await;
    let here = Here { desk, chat, folder };
    let list = here.list(first).await;
    assert_eq!(names(&list), [("план.md", How::Back, true)]);
    here.return_files(first, &wish(&list)).await.unwrap();
    assert_eq!(here.read("план.md"), "one");
}

#[test(flavor = "multi_thread")]
async fn keys_and_orders_and_what_git_leaves_out_never_go_back() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: .env TOKEN=1").await;
    here.ask("пиши: build.log x").await;
    here.ask("пиши: .claude/settings.json {}").await;
    let list = here.list(first).await;
    assert_eq!(names(&list), [(".claude/settings.json", How::Goes, false)]);
    assert_eq!(of(&list, ".claude/settings.json").but, Some(But::Order));
    let refused = here.return_files(first, &only(&[of(&list, ".claude/settings.json")])).await.unwrap_err();
    assert!(refused.is::<Outdated>(), "{refused:#}");
    assert_eq!((here.read(".env"), here.read("build.log")), ("TOKEN=1".into(), "x".into()));
}

#[test(flavor = "multi_thread")]
async fn what_the_person_does_while_an_agent_waits_for_a_yes_is_not_taken_for_its_work() {
    // Claude says its files, so whoever was there before it is known without a look. Codex says only that a command runs, and then
    // somebody looks at once.
    for (account, patience) in [("claude/own", 600), ("codex/own", 30)] {
        let mut here = Here::on(Desk::with_patience(Duration::from_secs(patience)).await, &[account]);
        let (chat, id) = (here.chat.clone(), here.all()[0].clone());
        here.desk.core.change_member(&id, None, Some(Mode::Ask)).unwrap();
        let first = here.desk.say_at_once(&chat, "пиши с разрешения: a.txt ONE");
        let (ask, _) = here.desk.ask().await;
        // Longer than a disk may be late.
        tokio::time::sleep(Duration::from_millis(2200)).await;
        here.write("mine.txt", "x");
        here.write("a.txt", "a word of mine");
        tokio::time::sleep(Duration::from_millis(1200)).await;
        here.desk.core.answer(&ask, true, None, Answers::new()).unwrap();
        here.answers().await;
        assert_eq!(here.read("a.txt"), "ONE", "it has written over the word of the person");

        let second = here.desk.say_at_once(&chat, "пиши с разрешения: b.txt two");
        let (ask, _) = here.desk.ask().await;
        // Nobody says yes as fast as a test. When the files were not seen until then the app says that it was too late.
        while here.no(second).await == Some(No::Never) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        here.desk.core.answer(&ask, true, None, Answers::new()).unwrap();
        here.answers().await;
        let list = here.list(first).await;
        // Of a command there was a look right after the yes, so what stood there then can come back.
        let how = if account == "codex/own" { How::Lines } else { How::Back };
        let files = vec![("a.txt", how, false), ("b.txt", How::Goes, true)];
        assert_eq!((names(&list), list.others), (files, 1), "{account}: {list:?}");
        assert_eq!(of(&list, "a.txt").by, [By::You]);
        let list = here.list(second).await;
        assert_eq!((names(&list), list.others), (vec![("b.txt", How::Goes, true)], 0), "{account}: {list:?}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_file_that_cannot_be_written_keeps_the_message_back_and_the_rest_can_be_undone() {
    use std::os::unix::fs::PermissionsExt as _;
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    here.ask("пиши: closed/b.txt two").await;
    let list = here.list(first).await;
    let closed = here.folder.join("closed");
    let lock = |mode| std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(mode)).unwrap();
    lock(0o555);
    let refused = here.say_there(Some(first), None, "Иначе", Some(wish(&list))).await.unwrap_err();
    lock(0o755);
    assert!(refused.to_string().contains("closed/b.txt"), "{refused:#}");
    assert_eq!((here.read("a.txt"), here.read("closed/b.txt")), ("one".into(), "two".into()));
    let asked = here.events().iter().filter(|body| matches!(body, Body::User { .. })).count();
    assert_eq!(
        (asked, here.returned()),
        (2, vec![(vec!["a.txt".to_owned()], false)]),
        "what was done stands in the chat"
    );
    let Some(Body::Returned { moment: Some(moment), stayed, .. }) = here.events().pop() else { panic!() };
    assert_eq!(stayed, ["closed/b.txt"]);
    here.desk.core.undo_files(&here.chat.id, moment.parse().unwrap()).await.unwrap();
    assert_eq!(here.read("a.txt"), "ONE");
}

#[test(flavor = "multi_thread")]
async fn when_the_way_back_cannot_be_kept_nothing_goes_back() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    let list = here.list(first).await;
    here.write("mine.txt", "so that there is something to write down");
    // Somebody holds the file, as a full disk would refuse it.
    let other = rusqlite::Connection::open(here.desk.data.join("before.db")).unwrap();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    assert!(here.return_files(first, &wish(&list)).await.is_err());
    assert_eq!((here.read("a.txt"), here.returned()), ("ONE".into(), vec![]));
    other.execute_batch("ROLLBACK").unwrap();
    here.return_files(first, &wish(&list)).await.unwrap();
    assert_eq!(here.read("a.txt"), "one");

    // What stood there is not known any more, and nobody promises it.
    let second = here.ask("пиши: a.txt TWO").await;
    assert!(of(&here.list(second).await, "a.txt").ours);
    other.execute_batch("DELETE FROM piece").unwrap();
    let list = here.list(second).await;
    assert_eq!((of(&list, "a.txt").but, of(&list, "a.txt").ours), (Some(But::Lost), false));
}

#[test(flavor = "multi_thread")]
async fn files_that_are_back_are_told_of_when_the_disk_has_filled_up_meanwhile() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    let list = here.list(first).await;
    // There was room for the way back, and then there is none any more.
    let open = |name: &str| rusqlite::Connection::open(here.desk.data.join(name)).unwrap();
    let (kept, chats) = (open("before.db"), open("gorynych.db"));
    let full = |table: &str| {
        format!("CREATE TRIGGER full BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT, 'no room'); END;")
    };
    kept.execute_batch(&full("moment").replace("moment BEGIN", "moment WHEN NEW.kind = 'back' BEGIN")).unwrap();
    chats.execute_batch(&full("event")).unwrap();
    let done = here.return_files(first, &wish(&list)).await.unwrap();
    let told = (vec!["a.txt".to_owned()], false);
    assert_eq!((here.read("a.txt"), here.returned()), ("one".into(), vec![told]), "it stands in the chat already");

    kept.execute_batch("DROP TRIGGER full").unwrap();
    chats.execute_batch("DROP TRIGGER full").unwrap();
    here.desk.core.look_at_the_room();
    here.undo(&done).await.unwrap();
    assert_eq!(here.read("a.txt"), "ONE", "whose hand it was is still known");
    here.desk.restart();
    assert_eq!(here.returned().len(), 2, "all of it is written down by now");
}

#[test(flavor = "multi_thread")]
async fn after_a_restart_in_the_middle_of_an_answer_its_files_are_still_known_to_be_its_own() {
    let desk = Desk::with_patience(Duration::from_secs(30)).await;
    let mut here = Here::on(desk, &["claude/own"]);
    let chat = here.chat.clone();
    let first = here.desk.say_at_once(&chat, "пиши долго: a.txt ONE");
    here.desk.until("its first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    // It is looked at now and then: here twice in a second, in the app every quarter of a minute.
    let db = rusqlite::Connection::open(here.desk.data.join("before.db")).unwrap();
    let is_seen = || {
        let sql = "SELECT EXISTS(SELECT 1 FROM change WHERE path = 'a.txt')";
        db.query_row(sql, [], |row| row.get::<_, bool>(0)).unwrap()
    };
    let limit = std::time::Instant::now() + common::PATIENCE;
    while !is_seen() {
        assert!(std::time::Instant::now() < limit, "nobody has looked in the middle of the answer");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    drop(db);
    here.desk.restart();
    let list = here.list(first).await;
    assert_eq!((names(&list), list.others), (vec![("a.txt", How::Back, true)], 0), "{list:?}");
}

#[test(flavor = "multi_thread")]
async fn what_is_kept_goes_when_the_person_wants_the_room_and_with_the_chat() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    assert_eq!(here.no(first).await, None);
    assert!(here.desk.core.size_of_files().unwrap() > 0);
    here.desk.core.forget_files_before().unwrap();
    assert_eq!(here.no(first).await, Some(No::Never));

    let second = here.ask("пиши: a.txt TWO").await;
    let moments = |here: &Here| -> i64 {
        let db = rusqlite::Connection::open(here.desk.data.join("before.db")).unwrap();
        db.query_row("SELECT count(*) FROM moment WHERE chat = ?", [&here.chat.id], |row| row.get(0)).unwrap()
    };
    assert_eq!(here.no(second).await, None);
    assert!(moments(&here) > 0);
    here.desk.core.change_chat(&here.chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    here.desk.core.erase_chat(&here.chat.id).unwrap();
    let gone = async |what: &dyn Fn() -> bool| {
        let limit = std::time::Instant::now() + common::PATIENCE;
        while !what() {
            assert!(std::time::Instant::now() < limit, "nobody has tidied up");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    gone(&|| moments(&here) == 0).await;

    // Whoever does not want it any more has none of it a little later.
    assert!(here.desk.core.size_of_files().unwrap() > 0, "how the folder stands now is still known");
    here.remember(false);
    here.desk.core.empty_trash().unwrap();
    gone(&|| here.desk.core.size_of_files().unwrap() == 0).await;
}

#[test(flavor = "multi_thread")]
async fn a_branch_tells_that_files_went_back_and_cannot_undo_it() {
    let mut here = Here::new(&["claude/own"]).await;
    let first = here.ask("пиши: a.txt ONE").await;
    here.return_files(first, &wish(&here.list(first).await)).await.unwrap();
    let last = here.ask("Дальше").await;
    let fork = Fork { way: None, seq: last, with_answers: true, only: None };
    let branch = here.desk.core.fork(&here.chat.id, &fork).unwrap();
    let events = here.desk.core.events(&branch.id, None, 100).unwrap().0;
    let returned = events.iter().find_map(|event| match &event.body {
        Body::Returned { files, moment, .. } => Some((files.clone(), moment.clone())),
        _ => None,
    });
    assert_eq!(returned, Some((vec!["a.txt".to_owned()], None)));
    let seq = events.iter().find(|event| matches!(event.body, Body::User { .. })).unwrap().seq;
    let point = Point { seq: Some(seq), ..Point::default() };
    assert_eq!(here.desk.core.files_before(&branch.id, point).await.unwrap().no, Some(No::Never));
}

/// A phone in a train: the line breaks, and with it goes whoever has asked.
#[test(flavor = "multi_thread")]
async fn a_request_that_breaks_off_in_the_middle_leaves_nothing_half_done() {
    let mut here = Here::new(&["claude/own"]).await;
    let names: Vec<String> = (10..22).map(|n| format!("page-{n}.txt")).collect();
    names.iter().for_each(|name| here.write(name, "before"));
    let first = here.ask(&format!("пиши: {} after", names[0])).await;
    for name in &names[1..] {
        here.ask(&format!("пиши: {name} after")).await;
    }
    let all = wish(&here.list(first).await);
    let back = || names.iter().filter(|name| here.read(name) == "before").count();
    tokio::select! {
        biased;
        () = async { while back() == 0 { tokio::time::sleep(Duration::from_micros(200)).await } } => {}
        said = here.say_there(Some(first), None, "который раз", Some(all)) => panic!("it was too quick: {said:?}"),
    }
    let there =
        |here: &Here| here.events().iter().any(|body| matches!(body, Body::User { text, .. } if text == "который раз"));
    // As long as anybody has patience for anything else here.
    for _ in 0..750 {
        if back() == names.len() && there(&here) {
            return here.answers().await;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("{} of {} files are back, and the message is there: {}", back(), names.len(), there(&here));
}
