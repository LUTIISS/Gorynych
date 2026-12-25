//! There and back: a conversation goes on in a terminal, here, there again and here again. Whatever was said is in the chat
//! once, in its order, and two never write at the same time. The shapes were recorded with codex 0.178.0 and agy 1.6.4.

mod common;
#[path = "common/terminal.rs"]
mod terminal;

use std::path::{Path, PathBuf};

use common::{Desk, member};
use gorynych_core::core::Said;
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use gorynych_core::sessions::Session;
use jiff::Timestamp;
use serde_json::{Value, json};
use terminal::{change_at, copy_of, open, stand_in_home};
use tokio::test;

const THREAD: &str = "01a2a995-67fd-7e40-ba31-8ea91c5ef681";
const TALK: &str = "34b1bed4-4624-45ed-b317-081fbfc21fa1";

fn now() -> i64 {
    Timestamp::now().as_second()
}

/// A subscription of Codex with a home of its own, and in it a conversation from a terminal.
struct Codex {
    home: PathBuf,
    /// Every step in the terminal is later than the last one, and than anything that was done here.
    clock: i64,
}

impl Codex {
    fn new(desk: &Desk) -> (Self, Account) {
        let account = desk.core.create_account(Provider::Codex, "Работа").unwrap();
        let home = desk.data.join("accounts/codex/Работа");
        let began = now() - 3600;
        let thread = json!({"id":THREAD,"name":null,"preview":"Раз","cwd":desk.folder,"createdAt":began,"updatedAt":began + 60,
            "path":home.join(format!("turns-{THREAD}.json")),"turns":[]});
        std::fs::write(home.join("thread-list.json"), json!({"data":[thread],"nextCursor":null}).to_string()).unwrap();
        std::fs::write(home.join("thread-read.json"), json!({ "thread": thread }).to_string()).unwrap();
        std::fs::write(home.join(format!("talk-{THREAD}")), "x\n").unwrap();
        std::fs::write(home.join("starts"), "").unwrap();
        let codex = Self { home, clock: began };
        codex.write(THREAD, &[turn(began, "Раз", None)]);
        (Self { clock: now(), ..codex }, account)
    }

    fn write(&self, thread: &str, more: &[Value]) {
        let file = self.home.join(format!("turns-{thread}.json"));
        let kept = std::fs::read(&file).map_or_else(|_| Vec::new(), |kept| serde_json::from_slice(&kept).unwrap());
        std::fs::write(&file, json!([kept, more.to_vec()].concat()).to_string()).unwrap();
        change_at(&file, self.clock);
    }

    /// Somebody says something in the terminal and gets an answer. The terminal has names of its own for the words.
    fn says(&mut self, thread: &str, words: &str) {
        self.clock += 60;
        self.write(thread, &[turn(self.clock, words, Some("f6e169f7-1039-4ee7-bc24-67129f41d2df"))]);
    }

    fn starts(&self) -> usize {
        std::fs::read_to_string(self.home.join("starts")).unwrap().lines().count()
    }
}

fn turn(at: i64, words: &str, name: Option<&str>) -> Value {
    json!({"id":format!("turn at {at}"),"status":"completed","startedAt":at,"completedAt":at + 1,"items":[
        {"type":"userMessage","id":"1","clientId":name,"content":[{"type":"text","text":words,"text_elements":[]}]},
        {"type":"agentMessage","id":"2","text":format!("Да, {words}")}]})
}

async fn opened(desk: &Desk, id: &str) -> Chat {
    let session: Session = desk.listed().await.into_iter().find(|session| session.id == id).unwrap();
    desk.core.open_session(&open(&session, vec![])).await.unwrap()
}

/// As a page does it: what was said elsewhere stands before the message.
async fn say(desk: &mut Desk, chat: &Chat, words: &str) -> String {
    desk.core.bring_up_to_date(&chat.id).await;
    let seq = desk.say_at_once(chat, words);
    // What comes from the terminal has ends as well.
    desk.until("the end of the answer", |push| match push {
        Push::Event { event } if event.seq > seq && matches!(event.body, Body::Turn { .. }) => Some(()),
        _ => None,
    })
    .await;
    desk.said(chat, &chat.members[0].id).pop().unwrap()
}

#[test(flavor = "multi_thread")]
async fn codex_there_and_back_and_there_and_back_again() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    assert_eq!(desk.shown(&chat), ["я: Раз", "он: Да, Раз", "Done"]);
    let first = say(&mut desk, &chat, "среда").await;

    // The person goes on there, and opens the chat again.
    codex.says(THREAD, "Два, из терминала");
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let shown = desk.shown(&chat);
    assert!(shown[6].contains("Дальше в терминале"), "{shown:?}");
    assert_eq!(shown[7..], ["я: Два, из терминала", "он: Да, Два, из терминала", "Done"]);
    let second = say(&mut desk, &chat, "среда").await;
    let number = |said: &str| said.split_once("номер=").unwrap().1.split(' ').next().unwrap().to_owned();
    assert_ne!(number(&first), number(&second), "the program that ran here did not know those words");

    // Once more, and this time nobody looks before the next message.
    codex.says(THREAD, "Три, из терминала");
    say(&mut desk, &chat, "который раз").await;
    let said: Vec<String> = desk.shown(&chat).into_iter().filter(|line| line.starts_with("я: ")).collect();
    assert_eq!(
        said,
        ["я: Раз", "я: среда", "я: Два, из терминала", "я: среда", "я: Три, из терминала", "я: который раз"]
    );

    // Nothing new was said, so nobody is asked. Somebody who has only opened it there makes us look once, and not each time.
    let before = codex.starts();
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!(codex.starts(), before);
    change_at(&codex.home.join(format!("turns-{THREAD}.json")), codex.clock + 600);
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let starts = codex.starts();
    assert_eq!(starts, before + 1);
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!((codex.starts(), desk.shown(&chat).len()), (starts, 20), "{:?}", desk.shown(&chat));
}

/// Codex lets only one write: it refuses while the conversation is open in a terminal, and for a minute after that.
#[test(flavor = "multi_thread")]
async fn while_a_terminal_writes_codex_goes_on_with_a_copy_and_says_so() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    let mine = chat.members[0].id.clone();
    std::fs::write(codex.home.join(format!("writer-{THREAD}")), "").unwrap();
    codex.says(THREAD, "Два, из терминала");
    assert_eq!(say(&mut desk, &chat, "который раз").await, "раз 2", "the copy knows what the first one knew");
    let shown = desk.shown(&chat);
    assert_eq!(shown[3..7], ["я: Два, из терминала", "он: Да, Два, из терминала", "Done", "я: который раз"]);
    assert!(shown[7].contains("для терминала, здесь продолжается его копия"), "{shown:?}");
    let back = desk.core.command_for_terminal(&mine).unwrap().unwrap();
    assert!(back.contains(&format!("codex resume {}", copy_of(THREAD))), "{back}");

    // From there on the copy goes there and back, and the first one is not its own any more.
    codex.says(THREAD, "Чужое");
    codex.says(&copy_of(THREAD), "Три, из терминала");
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let shown = desk.shown(&chat);
    assert!(shown.contains(&"я: Три, из терминала".to_owned()) && !shown.contains(&"я: Чужое".to_owned()), "{shown:?}");
    assert_eq!(shown.iter().filter(|line| *line == "я: Два, из терминала").count(), 1);
}

#[test(flavor = "multi_thread")]
async fn a_chat_that_was_begun_here_goes_to_codex_in_a_terminal_and_back() {
    let mut desk = Desk::new().await;
    let (mut codex, account) = Codex::new(&desk);
    let chat = desk.chat(&[&account.id]);
    say(&mut desk, &chat, "Начали здесь").await;
    let mine = chat.members[0].id.clone();
    let back = desk.core.command_for_terminal(&mine).unwrap().unwrap();
    let thread = back.rsplit(' ').next().unwrap().to_owned();
    codex.says(&thread, "Дальше там");
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let shown = desk.shown(&chat);
    assert_eq!(shown[..3], ["я: Начали здесь", "он: Ты сказал: Начали здесь", "Done"], "once, and not once more");
    assert_eq!(shown[4..], ["я: Дальше там", "он: Да, Дальше там", "Done"]);
}

#[test(flavor = "multi_thread")]
async fn the_program_lets_go_of_a_conversation_that_goes_to_the_terminal() {
    let mut desk = Desk::new().await;
    let (_codex, account) = Codex::new(&desk);
    let chat = desk.chat(&[&account.id]);
    let mine = chat.members[0].id.clone();
    let first = say(&mut desk, &chat, "среда").await;
    let number: i32 = first.split_once("номер=").unwrap().1.split(' ').next().unwrap().parse().unwrap();
    // SAFETY: signal 0 only asks whether the process is there.
    let runs = || unsafe { libc::kill(number, 0) } == 0;
    assert!(runs());
    desk.core.command_for_terminal(&mine).unwrap().unwrap();
    for _ in 0..200 {
        if !runs() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert!(!runs(), "in the terminal Codex would refuse to go on with it");

    // In the middle of an answer nobody takes it away.
    desk.say(&chat, "медленно 100");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    let refused = desk.core.command_for_terminal(&mine).unwrap_err().to_string();
    assert!(refused.contains("сейчас отвечает"), "{refused}");
    desk.core.stop(&mine).unwrap();
}

/// What Antigravity tells of a conversation, and the file by which one sees that it has gone on.
struct Antigravity {
    file: PathBuf,
}

impl Antigravity {
    fn new(desk: &Desk) -> Self {
        let home = stand_in_home("agy");
        let listed = json!({"sessions":[{"sessionId":TALK,"cwd":desk.folder,"title":"Цвет меню","updatedAt":"2026-12-24T10:29:19Z"}]});
        std::fs::write(home.join("session-list.json"), listed.to_string()).unwrap();
        std::fs::write(home.join(format!("talk-{TALK}")), "x\n").unwrap();
        let file = desk.data.join("home/.gemini/antigravity-cli/conversations").join(format!("{TALK}.db"));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "").unwrap();
        let agy = Self { file };
        agy.says("Какого цвета меню?", now() - 3600);
        agy
    }

    fn says(&self, words: &str, at: i64) {
        let told = stand_in_home("agy").join(format!("said-{TALK}.json"));
        let mut said: Vec<Value> =
            std::fs::read(&told).map_or_else(|_| Vec::new(), |said| serde_json::from_slice(&said).unwrap());
        let chunk = |kind: &str, id: &str, text: &str| json!({"sessionUpdate":kind,"messageId":id,"content":{"type":"text","text":text}});
        said.push(chunk("user_message_chunk", "", words));
        said.push(chunk("agent_message_chunk", &format!("step-{}", said.len()), &format!("Да, {words}")));
        std::fs::write(told, json!(said).to_string()).unwrap();
        change_at(&self.file, at);
    }
}

#[test(flavor = "multi_thread")]
async fn antigravity_there_and_back_and_there_and_back_again() {
    let mut desk = Desk::new().await;
    let agy = Antigravity::new(&desk);
    let chat = opened(&desk, TALK).await;
    assert_eq!(desk.shown(&chat), ["я: Какого цвета меню?", "он: Да, Какого цвета меню?", "Done"]);
    say(&mut desk, &chat, "Дальше").await;
    agy.says("Дальше", now() + 60);
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let shown = desk.shown(&chat);
    assert!(shown[6].contains("Дальше в терминале"), "{shown:?}");
    assert_eq!(shown[7..], ["я: Дальше", "он: Да, Дальше", "Done"], "the same words once more are said once more");
    say(&mut desk, &chat, "И здесь").await;
    agy.says("И там", now() + 120);
    say(&mut desk, &chat, "Конец").await;
    let said: Vec<String> = desk.shown(&chat).into_iter().filter(|line| line.starts_with("я: ")).collect();
    assert_eq!(said, ["я: Какого цвета меню?", "я: Дальше", "я: Дальше", "я: И здесь", "я: И там", "я: Конец"]);

    // An answer that has broken off here and went on with a press.
    let before = breaks_off_and_goes_on(&mut desk, &chat).await;
    agy.says("После", now() + 150);
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!(desk.shown(&chat)[before + 1..], ["я: После", "он: Да, После", "Done"], "only what is new");

    // It has shortened the conversation, and what we have said is not in it any more: then it is at least said.
    let told = stand_in_home("agy").join(format!("said-{TALK}.json"));
    std::fs::write(told, "[]").unwrap();
    for n in 0..9 {
        agy.says(&format!("Новое {n}"), now() + 180);
    }
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let shown = desk.shown(&chat);
    assert!(shown.last().unwrap().contains("показать здесь, что там сказано, не может"), "{shown:?}");
    let many = shown.len();
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!(desk.shown(&chat).len(), many, "and only once");
}

/// Stops an answer in the middle, lets it go on with one press, and says how long the chat is then.
async fn breaks_off_and_goes_on(desk: &mut Desk, chat: &Chat) -> usize {
    let mine = chat.members[0].id.clone();
    desk.say(chat, "медленно 100");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    desk.core.stop(&mine).unwrap();
    assert_eq!(desk.turns(&[&mine]).await[0].0, TurnStatus::Stopped);
    desk.core.bring_member_up_to_date(&mine).await;
    desk.core.again(&mine).unwrap();
    assert_eq!(desk.turns(&[&mine]).await[0].0, TurnStatus::Done);
    let shown = desk.shown(chat);
    assert_eq!(shown.last_chunk().unwrap(), &["он: Продолжаю.", "Done"]);
    shown.len()
}

#[test(flavor = "multi_thread")]
async fn an_answer_that_went_on_here_after_a_break_does_not_come_back_from_the_terminal() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    let before = breaks_off_and_goes_on(&mut desk, &chat).await;
    codex.says(THREAD, "Там");
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!(desk.shown(&chat)[before + 1..], ["я: Там", "он: Да, Там", "Done"], "only what is new");
}

#[test(flavor = "multi_thread")]
async fn what_has_broken_off_here_and_went_on_there_is_not_taken_up_a_second_time() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    let mine = chat.members[0].id.clone();
    desk.say(&chat, "упади");
    desk.turns(&[&mine]).await;
    codex.says(THREAD, "Продолжай");
    desk.core.bring_member_up_to_date(&mine).await;
    assert!(desk.core.again(&mine).is_err(), "its last answer came to its end, there");
    assert_eq!(desk.shown(&chat).last_chunk::<3>().unwrap(), &["я: Продолжай", "он: Да, Продолжай", "Done"]);
}

/// The clock and a notice say something without a page that has looked before.
#[test(flavor = "multi_thread")]
async fn words_from_the_terminal_are_not_lost_when_the_next_message_does_not_wait_for_them() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    let mine = [chat.members[0].id.clone()];
    say(&mut desk, &chat, "Здесь").await;
    codex.says(THREAD, "Там");
    desk.core.say_again(&chat.id, "Утро").unwrap();
    desk.hears(&mine[0], "Утро").await;
    // As the real one: our answer was written down last.
    change_at(&codex.home.join(format!("turns-{THREAD}.json")), now());
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    let said = |desk: &Desk| -> Vec<String> {
        desk.shown(&chat).into_iter().filter(|line| line.starts_with("я: ")).collect()
    };
    assert_eq!(said(&desk), ["я: Раз", "я: Здесь", "я: Утро", "я: Там"]);
    let starts = codex.starts();
    desk.core.follow_elsewhere(&chat.id).await.unwrap();
    assert_eq!((codex.starts(), said(&desk).len()), (starts, 4), "and nobody is asked for ever");
}

#[test(flavor = "multi_thread")]
async fn whoever_writes_while_the_terminal_is_being_asked_waits_for_its_words() {
    let mut desk = Desk::new().await;
    let (mut codex, _) = Codex::new(&desk);
    let chat = opened(&desk, THREAD).await;
    say(&mut desk, &chat, "Здесь").await;
    codex.says(THREAD, "Там");
    let core = desk.core.clone();
    // The chat is opened, and the message is written in the same second.
    let opens = async { core.follow_elsewhere(&chat.id).await.unwrap() };
    let writes = async {
        tokio::task::yield_now().await;
        core.bring_up_to_date(&chat.id).await;
        core.say(&chat.id, "Дальше здесь", &[chat.members[0].id.clone()]).unwrap()
    };
    let ((), said) = tokio::join!(opens, writes);
    let Said::Seq(seq) = said else { panic!("somebody is still at work") };
    desk.until("the end of the answer", |push| match push {
        Push::Event { event } if event.seq > seq && matches!(event.body, Body::Turn { .. }) => Some(()),
        _ => None,
    })
    .await;
    let said: Vec<String> = desk.shown(&chat).into_iter().filter(|line| line.starts_with("я: ")).collect();
    assert_eq!(said, ["я: Раз", "я: Здесь", "я: Там", "я: Дальше здесь"]);
}

/// With Claude Code the whole way, and with somebody else in the chat who hears everything.
#[test(flavor = "multi_thread")]
async fn claude_there_and_back_with_another_member_and_a_core_that_dies() {
    let mut desk = Desk::new().await;
    let id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    desk.talk_ago(1, id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Да, Раз")]);
    let session = desk.listed().await.into_iter().find(|session| session.id == id).unwrap();
    let chat = desk.core.open_session(&open(&session, vec![member("claude/own"), member("codex/own")])).await.unwrap();
    let [claude, codex] = [0, 1].map(|n| chat.members[n].id.clone());
    let one = |desk: &Desk, words: &str, to: &String| desk.core.say(&chat.id, words, std::slice::from_ref(to)).unwrap();

    one(&desk, "Два, здесь", &claude);
    desk.hears(&claude, "Два, здесь").await;
    desk.talk_here(id, &[("user", "Два, здесь"), ("assistant", "Ты сказал: Два, здесь")]);
    desk.talk_now(id, &[("user", "Три, там"), ("assistant", "Да, Три")]);
    // The app is killed, and the next one knows how far it was.
    desk.restart();
    one(&desk, "Четыре, здесь", &claude);
    desk.hears(&claude, "Четыре, здесь").await;
    desk.talk_here(id, &[("user", "Четыре, здесь"), ("assistant", "Ты сказал: Четыре, здесь")]);
    desk.talk_now(id, &[("user", "Пять, там"), ("assistant", "Да, Пять")]);
    desk.core.catch_up(&chat.id);
    desk.core.catch_up(&chat.id);
    let words = |line: &String| line.starts_with("я: ") || line.starts_with("он: ");
    let said: Vec<String> = desk.shown(&chat).into_iter().filter(words).collect();
    let whole = [
        "я: Раз",
        "он: Да, Раз",
        "я: Два, здесь",
        "он: Ты сказал: Два, здесь",
        "я: Три, там",
        "он: Да, Три",
        "я: Четыре, здесь",
        "он: Ты сказал: Четыре, здесь",
        "я: Пять, там",
        "он: Да, Пять",
    ];
    assert_eq!(said, whole, "each once, in the order in which it was said");
    one(&desk, "что слышал", &codex);
    let heard = desk.hears(&codex, "что слышал").await;
    let places: Vec<usize> = ["> Раз", "> Три, там", "> Пять, там"].map(|part| heard.find(part).unwrap()).into();
    assert!(places.is_sorted(), "{heard}");
}

#[test(flavor = "multi_thread")]
async fn a_file_that_another_program_has_open_is_known() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("Разговор.db");
    std::fs::write(&file, "x").unwrap();
    let held = |file: &Path| gorynych_core::is_held_by_another(file);
    assert!(!held(&file) && !held(&dir.path().join("нет")));
    // We have it open ourselves, and so has a program that we have started.
    let ours = std::fs::File::open(&file).unwrap();
    let mut child =
        std::process::Command::new("/bin/sleep").arg("30").stdin(ours.try_clone().unwrap()).spawn().unwrap();
    assert!(!held(&file));
    child.kill().unwrap();
    child.wait().unwrap();
    // One that belongs to nobody here: its parent has ended.
    let script = "/bin/sleep 30 < \"$0\" > /dev/null 2>&1 & echo $!";
    let said = std::process::Command::new("/bin/sh").args(["-c", script]).arg(&file).output().unwrap();
    let pid: i32 = String::from_utf8(said.stdout).unwrap().trim().parse().unwrap();
    let is_held = held(&file);
    // SAFETY: it is the one that was started two lines above.
    unsafe { libc::kill(pid, libc::SIGKILL) };
    assert_eq!(is_held, cfg!(target_os = "macos"));
}
