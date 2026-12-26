//! What a chat is about and where it stands: written when somebody comes back, and never for nothing.

mod common;

use std::collections::BTreeMap;
use std::process::Command;

use common::Desk;
use gorynych_core::brief::{Brief, Cause};
use gorynych_core::digest::{Change, List};
use gorynych_core::model::*;
use serde_json::json;
use tokio::test;

impl Desk {
    /// Somebody is signed in, so there is a model that writes.
    async fn with_a_writer() -> Self {
        let mut desk = Self::new().await;
        desk.core.refresh_account("claude/own").unwrap();
        desk.until("the account", |push| match push {
            Push::Account { account } if account.status == AccountStatus::Ready => Some(()),
            _ => None,
        })
        .await;
        desk
    }

    fn agrees(&self, yes: bool) {
        let agreed = json!({ "briefs": yes });
        self.core.set(agreed.as_object().unwrap()).unwrap();
    }

    async fn works(&mut self, chat: &Chat, words: &str) {
        self.say(chat, words);
        self.turns(&[&chat.members[0].id]).await;
    }

    /// The next one of this chat that is written to its end.
    async fn written(&mut self, chat: &Chat) -> Brief {
        let id = chat.id.clone();
        self.until("the overview of a chat", move |push| match push {
            Push::Brief { chat_id, brief } if *chat_id == id && !brief.making => Some(brief.clone()),
            _ => None,
        })
        .await
    }

    /// Something from before, as the app keeps it. Returns its number.
    fn happened(&self, chat: &Chat, at: &str, who: Option<&str>, body: Body) -> i64 {
        let db = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        let body = serde_json::to_value(body).unwrap();
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)",
            rusqlite::params![chat.id, who, at, body["kind"].as_str(), body.to_string()],
        )
        .unwrap();
        db.last_insert_rowid()
    }

    fn now(&self, chat: &Chat) -> Chat {
        self.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap()
    }

    fn stands(&self, chat: &Chat) -> Option<String> {
        self.now(chat).stands
    }
}

fn asked(text: &str, to: &str) -> Body {
    Body::User { text: text.into(), to: vec![to.into()], files: vec![], repeated: false, offered: false }
}

#[test(flavor = "multi_thread")]
async fn whoever_comes_back_reads_what_was_said_since_and_not_all_of_it_again() {
    let mut desk = Desk::with_a_writer().await;
    let chat = desk.chat(&["claude/own"]);
    desk.works(&chat, "Почини вход").await;
    assert_eq!(desk.core.brief(&chat.id).unwrap(), Brief::default());
    let ids = [chat.id.clone()];
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    assert!(!desk.core.brief(&chat.id).unwrap().making, "nobody has agreed to it");
    // The person presses the button.
    desk.core.write_briefs(&ids, Cause::Asked).unwrap();
    assert!(desk.core.brief(&chat.id).unwrap().making);
    let brief = desk.written(&chat).await;
    assert_eq!((brief.about.as_str(), brief.problem), ("Починить вход", None));
    assert_eq!(brief.stands, "Прочитано сообщений: 1, строк из прошлой сводки: 0");
    assert_eq!(desk.stands(&chat), Some(brief.stands), "a list of chats has it at hand");
    let (said, _) = desk.core.events(&chat.id, None, 100).unwrap();
    let asked = said.iter().find(|event| matches!(event.body, Body::User { .. })).unwrap().seq;
    assert_eq!((brief.left[0].from, brief.decided[0].from), (Some(asked), None), "each line leads to its message");
    assert_eq!(brief.done[0].text, "Сделано: Почини вход");

    // What the person has written and corrected goes along with what was said since.
    let own = Change::Add { list: List::Left, text: "Спросить Аню".into() };
    desk.core.change_brief(&chat.id, own).unwrap();
    desk.core.change_brief(&chat.id, Change::About { text: "Вход без пароля".into() }).unwrap();
    desk.works(&chat, "И на телефоне").await;
    desk.core.write_briefs(&ids, Cause::Asked).unwrap();
    let brief = desk.written(&chat).await;
    assert_eq!(brief.about, "Вход без пароля");
    assert_eq!(brief.stands, "Прочитано сообщений: 1, строк из прошлой сводки: 8");
    assert_eq!(brief.left[0].text, "Спросить Аню");
    desk.restart();
    assert_eq!(desk.core.brief(&chat.id).unwrap().about, "Вход без пароля");
    assert_eq!(desk.core.state().unwrap().chats.len(), 1, "nothing of the question stays among the chats");
}

#[test(flavor = "multi_thread")]
async fn a_list_of_chats_is_one_question_and_only_about_what_is_new() {
    let mut desk = Desk::with_a_writer().await;
    desk.agrees(true);
    let (first, second, busy, empty) = (
        desk.chat(&["claude/own"]),
        desk.chat(&["claude/own"]),
        desk.chat(&["claude/own"]),
        desk.chat(&["claude/own"]),
    );
    desk.works(&first, "Раз").await;
    desk.works(&second, "Два").await;
    desk.works(&busy, "Три").await;
    desk.say(&busy, "глухо");
    desk.until("somebody at work", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let ids: Vec<String> = [&first, &second, &busy, &empty].map(|chat| chat.id.clone()).into();
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    let making = |desk: &Desk| ids.iter().map(|id| desk.core.brief(id).unwrap().making).collect::<Vec<_>>();
    assert_eq!(
        making(&desk),
        [true, true, false, false],
        "nobody is disturbed at work, and of nothing nothing is written"
    );
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    let mut begun = 0;
    let brief = desk
        .until("the overview of the first one", |push| match push {
            Push::Brief { chat_id, brief } if *chat_id == first.id => {
                begun += usize::from(brief.making);
                (!brief.making).then(|| brief.clone())
            }
            _ => None,
        })
        .await;
    assert_eq!(
        (begun, brief.done[0].text.as_str()),
        (1, "Сделано: Раз"),
        "two pages have asked, and one question went out"
    );
    assert_eq!(desk.written(&second).await.done[0].text, "Сделано: Два");
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    assert_eq!(making(&desk), [false; 4], "nothing new");
    desk.works(&first, "Ещё").await;
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    assert_eq!(making(&desk), [false; 4], "it was written a moment ago");
    // Whoever presses the button gets one, also in the middle of the work.
    desk.core.write_briefs(&ids[2..3], Cause::Asked).unwrap();
    assert_eq!(making(&desk), [false, false, true, false]);
    assert_eq!(desk.written(&busy).await.done[0].text, "Сделано: глухо");
    assert!(desk.core.write_briefs(&["no such chat".into()], Cause::Asked).is_err());
    assert!(desk.core.write_briefs(&["erased a moment ago".into(), ids[1].clone()], Cause::Seen).is_ok());

    // Whoever asks for another one although nothing is new gets it from the beginning of the chat.
    desk.core.write_briefs(&ids[1..2], Cause::Asked).unwrap();
    let brief = desk.written(&second).await;
    assert_eq!(brief.stands, "Прочитано сообщений: 1, строк из прошлой сводки: 7");
}

#[test(flavor = "multi_thread")]
async fn finished_work_says_what_is_on_the_person_until_it_is_answered_or_goes_on() {
    let mut desk = Desk::with_a_writer().await;
    let chat = desk.chat(&["claude/own"]);
    let address = "http://localhost:5290/login";
    desk.works(&chat, &format!("Вход готов: {address}")).await;
    assert_eq!(desk.now(&chat).yours, None);
    let ids = [chat.id.clone()];
    desk.core.write_briefs(&ids, Cause::Asked).unwrap();
    let brief = desk.written(&chat).await;
    assert_eq!(brief.outcome, format!("Вышло: Вход готов: {address}"));
    let line = &brief.check[0];
    assert_eq!((line.open.as_deref(), line.by.as_ref()), (Some(address), Some(&chat.members[0].id)));
    assert_eq!(desk.now(&chat).yours, Some(Yours { check: 1, decide: 1 }));

    // It is fine, and the question stays.
    let fine = Change::Change { id: line.id.clone(), text: None, done: Some(true) };
    desk.core.change_brief(&chat.id, fine).unwrap();
    assert_eq!(desk.now(&chat).yours, Some(Yours { check: 0, decide: 1 }));
    // The work goes on, and what was said about the last piece of it is not on the person any more.
    desk.works(&chat, "Дальше").await;
    assert_eq!(desk.now(&chat).yours, None);
    assert!(desk.stands(&chat).is_some());
}

#[test(flavor = "multi_thread")]
async fn at_the_end_of_real_work_it_is_written_by_itself_and_after_a_word_or_two_it_is_not() {
    let mut desk = Desk::with_a_writer().await;
    desk.agrees(true);
    let chat = desk.chat(&["claude/own"]);
    desk.works(&chat, "Привет").await;
    // The message lies back for a while when the answer to it ends.
    desk.say(&chat, "медленно 40");
    desk.until("the first words", |push| match push {
        Push::Brief { .. } => panic!("nobody has worked, and the person is still there"),
        Push::Live { text, .. } if text.contains("кусок") => Some(()),
        _ => None,
    })
    .await;
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute("UPDATE event SET at = '2026-01-01T10:00:00.000Z' WHERE kind = 'user' AND chat = ?", [&chat.id])
        .unwrap();
    let brief = desk.written(&chat).await;
    assert_eq!((brief.problem, desk.now(&chat).yours), (None, Some(Yours { check: 1, decide: 1 })));

    // Whoever stops an agent is at it themselves.
    desk.say(&chat, "медленно 200");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    db.execute("UPDATE event SET at = '2026-01-01T10:00:00.000Z' WHERE kind = 'user' AND chat = ?", [&chat.id])
        .unwrap();
    desk.core.stop(&chat.members[0].id).unwrap();
    desk.turns(&[&chat.members[0].id]).await;
    desk.say(&chat, "Привет");
    desk.until("the next answer", |push| match push {
        Push::Brief { .. } => panic!("nothing is over yet"),
        Push::Event { event } if matches!(event.body, Body::Turn { .. }) => Some(()),
        _ => None,
    })
    .await;
}

#[test(flavor = "multi_thread")]
async fn what_agents_hand_on_to_each_other_is_one_piece_of_work() {
    let mut desk = Desk::with_a_writer().await;
    desk.agrees(true);
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let check = Some(Some(Check { by: chat.members[1].id.clone(), rounds: 1 }));
    desk.core.change_chat(&chat.id, &ChatChange { check, ..ChatChange::default() }).unwrap();
    desk.core.say(&chat.id, "медленно 40", &[chat.members[0].id.clone()]).unwrap();
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    db.execute("UPDATE event SET at = '2026-01-01T10:00:00.000Z' WHERE kind = 'user' AND chat = ?", [&chat.id])
        .unwrap();
    // The one who checks has nothing to say against it, and that takes a moment.
    assert_eq!(desk.written(&chat).await.problem, None);
}

#[test(flavor = "multi_thread")]
async fn a_plan_that_an_agent_has_asked_about_is_read_with_all_its_steps() {
    let mut desk = Desk::with_a_writer().await;
    let chat = desk.chat(&["claude/own"]);
    desk.core.change_member(&chat.members[0].id, None, Some(Mode::Plan)).unwrap();
    desk.say(&chat, "план");
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, true, None, BTreeMap::new()).unwrap();
    desk.turns(&[&chat.members[0].id]).await;
    desk.core.write_briefs(std::slice::from_ref(&chat.id), Cause::Asked).unwrap();
    assert_eq!(desk.written(&chat).await.decided[1].text, "Сначала тест, потом код.");
}

#[test(flavor = "multi_thread")]
async fn whoever_has_written_a_moment_ago_has_not_been_away() {
    let desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let says = |at: &str, repeated: bool| {
        let body = Body::User { text: "Привет".into(), to: vec![], files: vec![], repeated, offered: false };
        desk.happened(&chat, at, None, body);
    };
    says("2026-01-01T10:00:00.000Z", false);
    // What the clock has said is no sign of anybody.
    says("2026-01-02T10:00:00.000Z", true);
    assert_eq!(desk.core.here().unwrap().unwrap().since, "2026-01-01T10:00:00Z");
    assert!(desk.core.here().unwrap().is_some(), "also on the next device");
    let other = Desk::new().await;
    let chat = other.chat(&["claude/own"]);
    other.say(&chat, "привет");
    assert_eq!(other.core.here().unwrap(), None);
}

#[test(flavor = "multi_thread")]
async fn a_list_does_not_dig_out_what_nobody_has_touched_for_a_week() {
    let mut desk = Desk::with_a_writer().await;
    desk.agrees(true);
    let (old, new) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    for chat in [&old, &new] {
        desk.works(chat, "Почини вход").await;
    }
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.execute("UPDATE chat SET updated = '2026-01-01T10:00:00.000Z' WHERE id = ?", [&old.id]).unwrap();
    desk.core.write_briefs(&[old.id.clone(), new.id.clone()], Cause::Seen).unwrap();
    let making = |chat: &Chat| desk.core.brief(&chat.id).unwrap().making;
    assert_eq!((making(&old), making(&new)), (false, true));
    desk.core.write_briefs(std::slice::from_ref(&old.id), Cause::Seen).unwrap();
    assert!(making(&old), "whoever opens it comes back to it");
}

#[test(flavor = "multi_thread")]
async fn a_chat_that_the_model_has_forgotten_does_not_spoil_the_others() {
    let mut desk = Desk::with_a_writer().await;
    let (kept, forgotten) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    desk.works(&kept, "Раз").await;
    desk.works(&forgotten, "Забудь об этом").await;
    desk.core.write_briefs(&[kept.id.clone(), forgotten.id.clone()], Cause::Asked).unwrap();
    let brief = desk.written(&kept).await;
    assert_eq!((brief.done.len(), brief.problem), (1, None));
    let brief = desk.written(&forgotten).await;
    assert!(brief.problem.unwrap().contains("не тем, что нужно"));
    assert_eq!(brief.seq, 0, "it is still to be written");

    // What was there before stays to be read. In a list nobody would see that it is old, so there it is not said.
    assert!(desk.stands(&kept).is_some());
    desk.works(&kept, "Забудь об этом").await;
    desk.core.write_briefs(std::slice::from_ref(&kept.id), Cause::Asked).unwrap();
    let brief = desk.written(&kept).await;
    assert!(!brief.stands.is_empty() && brief.problem.is_some());
    assert_eq!(desk.stands(&kept), None);
}

#[test(flavor = "multi_thread")]
async fn of_a_long_chat_the_beginning_and_the_end_are_read() {
    let mut desk = Desk::with_a_writer().await;
    let chat = desk.chat(&["claude/own"]);
    let member = chat.members[0].id.clone();
    desk.works(&chat, "Хочу вход без пароля").await;
    let details = "Подробности. ".repeat(60);
    for _ in 0..350 {
        // To somebody else, or this one would begin to answer all of them.
        desk.happened(&chat, "2026-12-24T10:00:00.000Z", None, asked(&details, "gone"));
        desk.happened(&chat, "2026-12-24T10:01:00.000Z", Some(&member), Body::Answer { text: "Готово".into() });
    }
    desk.works(&chat, "И на телефоне").await;
    desk.core.write_briefs(std::slice::from_ref(&chat.id), Cause::Asked).unwrap();
    let brief = desk.written(&chat).await;
    let read: usize = brief.stands.split([':', ',']).nth(1).unwrap().trim().parse().unwrap();
    assert!((5..25).contains(&read), "not all of it: {}", brief.stands);
    assert_eq!(brief.done[0].text, "Сделано: И на телефоне");
    assert_eq!(brief.decided[0].text, "Начало: Хочу вход без пароля");
}

#[test(flavor = "multi_thread")]
async fn what_did_not_work_is_told_and_not_tried_again_and_again() {
    let mut desk = Desk::new().await;
    desk.agrees(true);
    let chat = desk.chat(&["claude/own"]);
    desk.works(&chat, "Почини вход").await;
    // Nobody is signed in as far as the core knows.
    let ids = [chat.id.clone()];
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    assert!(desk.written(&chat).await.problem.unwrap().contains("Некому написать"));
    desk.core.write_briefs(&ids, Cause::Seen).unwrap();
    assert!(!desk.core.brief(&chat.id).unwrap().making);
    // The person may try as often as they like. It is over again at once, so only whoever listens has seen it.
    desk.core.write_briefs(&ids, Cause::Asked).unwrap();
    let is_tried = |push: &Push| matches!(push, Push::Brief { brief, .. } if brief.making).then_some(());
    desk.until("another try", is_tried).await;
    desk.written(&chat).await;
}

#[test(flavor = "multi_thread")]
async fn an_overview_goes_with_its_chat_also_when_it_is_just_being_written() {
    let mut desk = Desk::with_a_writer().await;
    let (old, new) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    for chat in [&old, &new] {
        desk.works(chat, "Почини вход").await;
    }
    desk.core.write_briefs(std::slice::from_ref(&old.id), Cause::Asked).unwrap();
    assert!(desk.written(&old).await.at.is_some());
    desk.core.write_briefs(std::slice::from_ref(&new.id), Cause::Asked).unwrap();
    for chat in [&old, &new] {
        let trash = ChatChange { deleted: Some(true), ..ChatChange::default() };
        desk.core.change_chat(&chat.id, &trash).unwrap();
        desk.core.erase_chat(&chat.id).unwrap();
    }
    desk.written(&new).await;
    for chat in [&old, &new] {
        assert_eq!(desk.core.brief(&chat.id).unwrap(), Brief::default());
    }
}

#[test(flavor = "multi_thread")]
async fn what_a_chat_has_left_behind_is_counted_without_a_model() {
    let desk = Desk::new().await;
    let git = |words: &[&str]| {
        let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
        let done = Command::new("git").arg("-C").arg(&desk.folder).args(me).args(words).output().unwrap();
        assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
        String::from_utf8(done.stdout).unwrap()
    };
    let (chat, other) = (desk.chat(&["claude/own"]), desk.chat(&["claude/own"]));
    let member = chat.members[0].id.clone();
    let acts = |chat: &Chat, name: &str, title: &str, printed: Option<String>| {
        let body = Body::Tool {
            id: "t".into(),
            name: name.into(),
            title: title.into(),
            about: None,
            whole: None,
            detail: printed,
            failed: false,
        };
        desk.happened(chat, "2026-12-24T10:05:00.000Z", Some(&chat.members[0].id), body)
    };
    let nothing = desk.core.traces(&chat.id).await.unwrap();
    assert_eq!((nothing.branch, nothing.commits.len(), nothing.loose, nothing.worked), (None, 0, 0, 0));

    git(&["init", "-q", "-b", "main"]);
    desk.happened(&chat, "2026-12-24T10:00:00.000Z", None, asked("Почини вход", &member));
    for name in ["login.ts", "mail.ts", "another.ts"] {
        std::fs::write(desk.folder.join(name), "x").unwrap();
    }
    acts(&chat, "Правка", "login.ts", None);
    acts(&chat, "New file", "mail.ts", None);
    acts(&other, "Правка", "another.ts", None);
    assert_eq!(desk.core.traces(&chat.id).await.unwrap().loose, 2, "what another chat has changed is not counted here");
    git(&["add", "login.ts"]);
    let printed = git(&["commit", "-m", "Вход без пароля"]);
    let seq = acts(&chat, "Команда", "git commit -m \"Вход без пароля\"", Some(printed));
    let end = Body::Turn { status: TurnStatus::Done, problem: None };
    desk.happened(&chat, "2026-12-24T10:12:00.000Z", Some(&member), end);

    let traces = desk.core.traces(&chat.id).await.unwrap();
    assert_eq!((traces.branch.as_deref(), traces.loose, traces.worked), (Some("main"), 1, 12 * 60));
    let [commit] = &traces.commits[..] else { panic!("{traces:?}") };
    assert_eq!((commit.subject.as_str(), commit.seq), ("Вход без пароля", seq));
    assert_eq!(git(&["rev-parse", "HEAD"]).get(..7), commit.hash.get(..7));
    assert!(desk.core.traces(&other.id).await.unwrap().commits.is_empty());
    assert!(desk.core.traces("no such chat").await.is_err());
}
