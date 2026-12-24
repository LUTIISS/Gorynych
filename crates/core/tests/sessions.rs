//! Conversations from a terminal: the files of Claude Code in a home of our own, and answers of Codex and Antigravity in
//! the shapes that were recorded with codex 0.178.0 and agy 1.6.4 on 2026-12-24.

mod common;

use std::path::{Path, PathBuf};

use common::{Desk, member};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use gorynych_core::sessions::{Live, OpenSession, Session};
use serde_json::{Value, json};
use tokio::test;

const FIRST: &str = "11111111-1111-4111-8111-111111111111";

/// Where the pretended programs keep what belongs to the account of this Mac.
fn stand_in_home(program: &str) -> PathBuf {
    let home = PathBuf::from(std::env::var_os("STAND_IN_HOME").unwrap()).join(program);
    std::fs::create_dir_all(&home).unwrap();
    home
}

impl Desk {
    fn claude(&self) -> PathBuf {
        self.data.join("home/.claude")
    }

    /// A conversation in a terminal, as Claude Code writes it down. The stand-in knows it too.
    fn talk(&self, id: &str, folder: &Path, words: &[(&str, &str)], more: &[Value]) {
        let mut lines = Vec::new();
        let mut parent = Value::Null;
        for (n, (who, text)) in words.iter().enumerate() {
            let at = format!("2026-12-20T10:00:{n:02}Z");
            let own = format!("{id}-{n}");
            let content = if *who == "assistant" { json!([{"type":"text","text":text}]) } else { json!(text) };
            lines.push(json!({"type":who,"uuid":own,"parentUuid":parent,"isSidechain":false,"timestamp":at,"cwd":folder,"entrypoint":"cli",
                "sessionId":id,"message":{"role":who,"content":content}}));
            parent = json!(own);
        }
        lines.extend(more.iter().cloned());
        let drawer = self.claude().join("projects/-some-folder");
        std::fs::create_dir_all(&drawer).unwrap();
        let text = lines.iter().map(|line| line.to_string() + "\n").collect::<String>();
        std::fs::write(drawer.join(format!("{id}.jsonl")), text).unwrap();
        std::fs::write(stand_in_home("claude").join(format!("talk-{id}")), "x\nx\n").unwrap();
    }

    /// The conversation goes on in the terminal.
    fn talk_on(&self, id: &str, hour: usize, words: &[(&str, &str)]) {
        let file = self.claude().join(format!("projects/-some-folder/{id}.jsonl"));
        let mut lines = std::fs::read_to_string(&file).unwrap();
        for (n, (who, text)) in words.iter().enumerate() {
            let last: Value = serde_json::from_str(lines.lines().last().unwrap()).unwrap();
            let content = if *who == "assistant" { json!([{"type":"text","text":text}]) } else { json!(text) };
            let line = json!({"type":who,"uuid":format!("{id}-{hour}-{n}"),"parentUuid":last["uuid"],"isSidechain":false,
                "timestamp":format!("2026-12-20T{hour}:00:{n:02}Z"),"entrypoint":"cli","sessionId":id,"message":{"role":who,"content":content}});
            lines.push_str(&(line.to_string() + "\n"));
        }
        std::fs::write(file, lines).unwrap();
    }

    /// The note of a running program. `None`: it has ended.
    fn open_there(&self, id: &str, status: Option<&str>) {
        let notes = self.claude().join("sessions");
        std::fs::create_dir_all(&notes).unwrap();
        let note = notes.join(format!("{id}.json"));
        let Some(status) = status else { return std::fs::remove_file(note).unwrap() };
        let said =
            json!({"pid":std::process::id(),"sessionId":id,"kind":"interactive","entrypoint":"cli","status":status});
        std::fs::write(note, said.to_string()).unwrap();
    }

    /// The answer of a program here. An end that has come with words from a terminal is not its end.
    async fn hears(&mut self, member: &str, part: &str) -> String {
        let said = self.until("an answer from here", |push| match push {
            Push::Event { event: ChatEvent { member_id: Some(id), body: Body::Answer { text }, .. } }
                if id == member && text.contains(part) =>
            {
                Some(text.clone())
            }
            _ => None,
        });
        let said = said.await;
        self.turns(&[member]).await;
        said
    }

    /// Without what other tests have laid down for the programs that they all share.
    async fn listed(&self) -> Vec<Session> {
        let around = self.folder.parent().unwrap();
        let all = self.core.sessions(None).await.unwrap().sessions;
        all.into_iter().filter(|session| Path::new(&session.folder).starts_with(around)).collect()
    }

    fn shown(&self, chat: &Chat) -> Vec<String> {
        let (events, _) = self.core.events(&chat.id, None, 100).unwrap();
        let shown = |event: ChatEvent| match event.body {
            Body::User { text, .. } => format!("я: {text}"),
            Body::Answer { text } => format!("он: {text}"),
            Body::Tool { name, title, .. } => format!("{name}: {title}"),
            Body::Turn { status, .. } => format!("{status:?}"),
            other => format!("{other:?}"),
        };
        events.into_iter().map(shown).collect()
    }
}

fn open(session: &Session, members: Vec<NewMember>) -> OpenSession {
    let Session { provider, account_id, id, .. } = session.clone();
    OpenSession { provider, account_id, id, members, mode: None, key: None }
}

#[test(flavor = "multi_thread")]
async fn a_conversation_from_a_terminal_is_a_chat_and_goes_on_with_its_memory() {
    let mut desk = Desk::new().await;
    let folder = desk.folder.clone();
    desk.talk(
        FIRST,
        &folder,
        &[("user", "Почини вход"), ("assistant", "Готово")],
        &[json!({"type":"ai-title","aiTitle":"Вход"})],
    );
    // A script, and one that was left without a word.
    let script = "22222222-2222-4222-8222-222222222222";
    desk.talk(script, &folder, &[("user", "сборка")], &[]);
    let file = desk.claude().join(format!("projects/-some-folder/{script}.jsonl"));
    std::fs::write(&file, std::fs::read_to_string(&file).unwrap().replace("\"cli\"", "\"sdk-cli\"")).unwrap();
    desk.talk("33333333-3333-4333-8333-333333333333", &folder, &[], &[json!({"type":"mode","cwd":folder})]);

    let listed = desk.listed().await;
    let [session] = listed.as_slice() else { panic!("{listed:?}") };
    assert_eq!((session.title.as_str(), session.project_id.as_deref()), ("Вход", Some(desk.project.as_str())));
    assert_eq!((session.live, &session.chat_id), (None, &None));

    let chat = desk.core.open_session(&open(session, vec![])).await.unwrap();
    assert_eq!((chat.title.as_str(), chat.updated_at.as_str(), chat.unread), ("Вход", "2026-12-20T10:00:01Z", false));
    assert_eq!(desk.shown(&chat), ["я: Почини вход", "он: Готово", "Done"]);
    assert_eq!(desk.core.find("почини").unwrap().hits.len(), 1, "what was said there is found here");
    // Opened again it is the same chat, and the list knows where it is.
    assert_eq!(desk.core.open_session(&open(session, vec![])).await.unwrap().id, chat.id);
    assert_eq!(desk.listed().await[0].chat_id.as_ref(), Some(&chat.id));

    // The stand-in had two messages in this conversation before.
    let id = chat.members[0].id.clone();
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "раз 3");
    let back = desk.core.command_for_terminal(&id).unwrap().unwrap();
    assert_eq!(back, format!("cd '{}' && claude --resume {FIRST}", folder.display()));

    // Thrown away, it can be opened anew.
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    assert_eq!(desk.listed().await[0].chat_id, None);
    assert_ne!(desk.core.open_session(&open(session, vec![])).await.unwrap().id, chat.id);
}

#[test(flavor = "multi_thread")]
async fn what_a_terminal_is_using_is_left_to_it_and_a_copy_goes_on_here() {
    let mut desk = Desk::new().await;
    let id = "44444444-4444-4444-8444-444444444444";
    desk.talk(id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Раз")], &[]);
    let notes = desk.claude().join("sessions");
    std::fs::create_dir_all(&notes).unwrap();
    let note = |pid: u32, status: &str| {
        json!({"pid":pid,"sessionId":id,"kind":"interactive","entrypoint":"cli","status":status}).to_string()
    };
    std::fs::write(notes.join("1.json"), note(std::process::id(), "busy")).unwrap();
    assert_eq!(desk.listed().await[0].live, Some(Live::Working));
    std::fs::write(notes.join("1.json"), note(std::process::id(), "idle")).unwrap();
    let session = desk.listed().await.remove(0);
    assert_eq!(session.live, Some(Live::Idle));

    let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
    let mine = chat.members[0].id.clone();
    assert_eq!(desk.core.command_for_terminal(&mine).unwrap(), None, "there is no copy yet");
    desk.say(&chat, "среда");
    desk.turns(&[&mine]).await;
    let said = desk.said(&chat, &mine).pop().unwrap();
    assert!(said.contains(&format!("--resume {id} --fork-session")), "{said}");
    desk.say(&chat, "который раз");
    desk.turns(&[&mine]).await;
    assert_eq!(desk.said(&chat, &mine).pop().unwrap(), "раз 4", "the copy knows what the first one knew");
    assert!(desk.core.command_for_terminal(&mine).unwrap().unwrap().contains("-copy"));
    // The terminal was closed without saying so.
    std::fs::write(notes.join("1.json"), note(999_999, "busy")).unwrap();
    assert_eq!(desk.listed().await[0].live, None);
}

#[test(flavor = "multi_thread")]
async fn two_never_write_into_one_conversation_and_one_press_makes_one_chat() {
    let mut desk = Desk::new().await;
    let id = "77777777-7777-4777-8777-777777777777";
    desk.talk(id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Раз")], &[]);
    let session = desk.listed().await.remove(0);
    // Two presses at once, and the page repeats a third one whose answer it has lost.
    let asked = OpenSession { mode: Some(Mode::Auto), ..open(&session, vec![]) };
    let (one, two) = tokio::join!(desk.core.open_session(&asked), desk.core.open_session(&asked));
    let first = one.unwrap();
    assert_eq!((two.unwrap().id, first.members[0].mode), (first.id.clone(), Mode::Auto));

    // Named, the same subscription goes on beside it, with a copy.
    let named = OpenSession { key: Some("press".into()), ..open(&session, vec![member("claude/own")]) };
    let second = desk.core.open_session(&named).await.unwrap();
    assert_ne!(second.id, first.id);
    assert_eq!(desk.core.open_session(&named).await.unwrap().id, second.id);
    let ids = [&first, &second].map(|chat| chat.members[0].id.clone());
    for (chat, id, flag) in [(&first, &ids[0], false), (&second, &ids[1], true)] {
        desk.say(chat, "среда");
        desk.turns(&[id]).await;
        assert_eq!(desk.said(chat, id).pop().unwrap().contains("--fork-session"), flag);
    }
    let backs = ids.map(|id| desk.core.command_for_terminal(&id).unwrap().unwrap());
    assert_ne!(backs[0], backs[1]);
}

#[test(flavor = "multi_thread")]
async fn a_chat_shows_what_is_said_in_the_terminal_until_it_goes_its_own_way() {
    let mut desk = Desk::new().await;
    let id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    desk.talk(id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Раз")], &[]);
    desk.open_there(id, Some("idle"));
    let session = desk.listed().await.remove(0);
    let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
    let mine = chat.members[0].id.clone();
    // An answer that is still being written there comes when it is whole.
    desk.open_there(id, Some("busy"));
    desk.talk_on(id, 11, &[("user", "Два"), ("assistant", "Дв")]);
    desk.core.follow(&chat.id).unwrap();
    assert_eq!(desk.shown(&chat), ["я: Раз", "он: Раз", "Done"]);
    // With a page open the core looks by itself. Now it waits, only a server that it has started still runs.
    let _page = desk.core.page_opens();
    desk.core.watch_terminals();
    desk.talk_on(id, 12, &[("assistant", "Два")]);
    desk.open_there(id, Some("shell"));
    desk.hears(&mine, "Два").await;
    let whole = ["я: Раз", "он: Раз", "Done", "я: Два", "он: Дв", "он: Два", "Done"];
    assert_eq!(desk.shown(&chat), whole);
    let now = desk.core.state().unwrap().chats.remove(0);
    assert_eq!((now.updated_at.as_str(), now.unread, now.members[0].queued), ("2026-12-20T12:00:00Z", false, 0));

    // The last words come also when the terminal is closed right after them.
    desk.talk_on(id, 13, &[("user", "Пока"), ("assistant", "Пока")]);
    desk.open_there(id, None);
    desk.hears(&mine, "Пока").await;
    desk.open_there(id, Some("idle"));

    // The first message here makes a copy, and from then on they are two.
    desk.say(&chat, "среда");
    assert!(desk.hears(&mine, "папка=").await.contains(&format!("--resume {id} --fork-session")));
    desk.talk_on(id, 14, &[("user", "Три"), ("assistant", "Три")]);
    desk.core.follow(&chat.id).unwrap();
    assert!(!desk.shown(&chat).iter().any(|line| line.contains("Три")));
}

#[test(flavor = "multi_thread")]
async fn a_conversation_that_went_back_to_the_terminal_brings_its_words_along() {
    let mut desk = Desk::new().await;
    let id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    desk.talk(id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Раз")], &[]);
    let session = desk.listed().await.remove(0);
    let members = vec![member("claude/own"), member("codex/own")];
    let chat = desk.core.open_session(&open(&session, members)).await.unwrap();
    let [claude, codex] = [0, 1].map(|n| chat.members[n].id.clone());
    let say = |desk: &Desk, text: &str, to: &String| desk.core.say(&chat.id, text, std::slice::from_ref(to)).unwrap();
    say(&desk, "среда", &claude);
    let first = desk.hears(&claude, "папка=").await;
    assert!(first.contains(&format!("--resume {id}")) && !first.contains("--fork-session"), "{first}");
    // Something for Codex alone, that Claude has not heard of yet.
    say(&desk, "Секрет", &codex);
    desk.hears(&codex, "Секрет").await;

    // Closed here, gone on there, closed there. Nobody had a page open, and the next message brings it along.
    desk.talk_on(id, 11, &[("user", "Из терминала"), ("assistant", "Слышу")]);
    say(&desk, "что слышал", &claude);
    let heard = desk.hears(&claude, "что слышал").await;
    assert!(heard.contains("> Секрет"), "what the others have said is told all the same: {heard}");
    assert!(!heard.contains("Из терминала"), "and that it remembers by itself: {heard}");
    let shown = desk.shown(&chat);
    let place = shown.iter().position(|line| line.contains("Дальше в терминале")).unwrap();
    assert_eq!(shown[place + 1..place + 5], ["я: Из терминала", "он: Слышу", "Done", "я: что слышал"]);
    say(&desk, "что слышал", &codex);
    let heard = desk.hears(&codex, "что слышал").await;
    assert!(heard.contains("> Из терминала") && heard.contains("> Слышу"), "{heard}");

    // The program that ran here did not know those words. Another one has begun, and it is still there.
    let number = |said: &str| said.split_once("номер=").unwrap().1.split(' ').next().unwrap().to_owned();
    say(&desk, "среда", &claude);
    let second = desk.hears(&claude, "папка=").await;
    assert_ne!(number(&first), number(&second));
    assert!(second.contains(&format!("--resume {id}")) && !second.contains("--fork-session"), "{second}");

    // While it is open there, a new program goes on here with a copy.
    desk.open_there(id, Some("idle"));
    say(&desk, "среда", &claude);
    let third = desk.hears(&claude, "папка=").await;
    assert!(third.contains(&format!("--resume {id} --fork-session")), "{third}");
    desk.open_there(id, None);
    desk.talk_on(id, 12, &[("user", "Потом"), ("assistant", "Да")]);
    desk.core.follow(&chat.id).unwrap();
    assert!(!desk.shown(&chat).iter().any(|line| line.contains("Потом")), "the first one is not its own any more");
}

#[test(flavor = "multi_thread")]
async fn our_own_agent_is_no_terminal() {
    let mut desk = Desk::new().await;
    let id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    desk.talk(id, &desk.folder.clone(), &[("user", "Раз"), ("assistant", "Раз")], &[]);
    let session = desk.listed().await.remove(0);
    let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
    let mine = chat.members[0].id.clone();
    desk.say(&chat, "среда");
    let first = desk.hears(&mine, "папка=").await;
    // The real program leaves this about itself when it is started as here (recorded with 2.1.358).
    let note = desk.claude().join("sessions/1.json");
    std::fs::create_dir_all(note.parent().unwrap()).unwrap();
    let said =
        json!({"pid":std::process::id(),"sessionId":id,"kind":"interactive","entrypoint":"sdk-cli","status":"idle"});
    std::fs::write(note, said.to_string()).unwrap();
    desk.say(&chat, "среда");
    let second = desk.hears(&mine, "папка=").await;
    assert_eq!(first, second, "the same program goes on");
    assert_eq!(desk.listed().await[0].live, None);
}

#[test(flavor = "multi_thread")]
async fn what_belongs_to_a_project_is_found_behind_everything_else() {
    let desk = Desk::new().await;
    let elsewhere = desk.folder.with_file_name("Другое");
    std::fs::create_dir(&elsewhere).unwrap();
    let wanted = "88888888-8888-4888-8888-888888888888";
    desk.talk(wanted, &desk.folder, &[("user", "Давно"), ("assistant", "Да")], &[]);
    let file = desk.claude().join(format!("projects/-some-folder/{wanted}.jsonl"));
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    std::fs::File::open(&file).unwrap().set_modified(long_ago).unwrap();
    for n in 0..101 {
        desk.talk(
            &format!("99999999-9999-4999-8999-{n:012}"),
            &elsewhere,
            &[("user", "Иначе"), ("assistant", "Да")],
            &[],
        );
    }
    let of = |sessions: &[Session]| sessions.iter().filter(|one| one.provider == Provider::Claude).count();
    let all = desk.core.sessions(None).await.unwrap().sessions;
    assert_eq!((of(&all), all.iter().any(|one| one.id == wanted)), (100, false));
    let here = desk.core.sessions(Some(&desk.project)).await.unwrap().sessions;
    assert_eq!(here.iter().map(|one| one.id.as_str()).collect::<Vec<_>>(), [wanted]);
}

#[test(flavor = "multi_thread")]
async fn any_subscription_goes_on_with_it_by_its_memory_or_in_words() {
    let mut desk = Desk::new().await;
    let id = "55555555-5555-4555-8555-555555555555";
    // In a folder of its own, that is no project yet.
    let folder = desk.folder.with_file_name("Другой");
    std::fs::create_dir(&folder).unwrap();
    desk.talk(id, &folder, &[("user", "Придумай имя"), ("assistant", "Фуга")], &[]);
    let work = desk.core.create_account(Provider::Claude, "Работа").unwrap();
    let session = desk.listed().await.remove(0);
    assert_eq!(session.project_id, None);

    let asked = open(&session, vec![member(&work.id), member("codex/own")]);
    let chat = desk.core.open_session(&asked).await.unwrap();
    let project =
        desk.core.state().unwrap().projects.into_iter().find(|project| project.id == chat.project_id).unwrap();
    assert_eq!(project.name, "Другой");
    // The files of the other subscription are its own, and the conversation is there now.
    let copy = desk.data.join("accounts/claude/Работа/projects");
    let drawer = std::fs::read_dir(copy).unwrap().next().unwrap().unwrap().path();
    assert!(drawer.join(format!("{id}.jsonl")).exists());
    std::fs::write(desk.data.join(format!("accounts/claude/Работа/talk-{id}")), "x\n").unwrap();

    let ids: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
    desk.say(&chat, "что слышал");
    desk.turns(&[&ids[0], &ids[1]]).await;
    let [claude, codex] = [0, 1].map(|n| desk.said(&chat, &ids[n]).pop().unwrap());
    assert!(!claude.contains("Фуга"), "it remembers that by itself: {claude}");
    assert!(codex.contains("[The person, to Claude]\n> Придумай имя") && codex.contains("> Фуга"), "{codex}");
    // The one who has said it keeps the name when nobody of the same program goes on.
    let alone = desk.core.open_session(&open(&session, vec![member("codex/own")])).await.unwrap();
    assert_eq!(alone.former.iter().map(|gone| gone.account_name.as_str()).collect::<Vec<_>>(), ["Основная"]);
    assert_eq!(desk.shown(&alone), ["я: Придумай имя", "он: Фуга", "Done"]);
}

#[test(flavor = "multi_thread")]
async fn codex_and_antigravity_tell_their_conversations_themselves() {
    let mut desk = Desk::new().await;
    let folder = desk.folder.to_str().unwrap().to_owned();
    let codex = stand_in_home("codex");
    let thread = json!({"id":"thread-old","sessionId":"thread-old","name":null,"preview":"Собери меню\nбыстро","cwd":folder,"createdAt":1_798_000_000,"updatedAt":1_798_000_300,
        "source":"cli","status":{"type":"notLoaded"},"modelProvider":"openai","ephemeral":false,"cliVersion":"0.178.0","turns":[]});
    // It tells them in pages.
    std::fs::write(codex.join("thread-list.json"), json!({"data":[],"nextCursor":"more"}).to_string()).unwrap();
    std::fs::write(codex.join("thread-list-more.json"), json!({"data":[thread],"nextCursor":null}).to_string())
        .unwrap();
    let mut whole = thread.clone();
    whole["turns"] = json!([{"id":"t","status":"completed","startedAt":1_798_000_000,"completedAt":1_798_000_300,"items":[
        {"type":"userMessage","id":"1","content":[{"type":"text","text":"<environment_context>x</environment_context>"}]},
        {"type":"userMessage","id":"2","content":[{"type":"text","text":"Собери меню"},{"type":"localImage","path":"/a.png"}]},
        {"type":"reasoning","id":"3","summary":[],"content":[]},
        {"type":"commandExecution","id":"4","command":"/bin/zsh -lc 'pnpm test'","cwd":folder,"commandActions":[{"type":"unknown","command":"pnpm test"}],"status":"completed","exitCode":0},
        {"type":"agentMessage","id":"5","text":"Собрал."}]}]);
    std::fs::write(codex.join("thread-read.json"), json!({"thread":whole}).to_string()).unwrap();
    std::fs::write(codex.join("talk-thread-old"), "x\n").unwrap();
    let agy = stand_in_home("agy");
    let listed = json!({"sessions":[{"sessionId":"session-old","cwd":folder,"title":"Цвет меню","updatedAt":"2026-12-24T10:29:19Z"},
        {"sessionId":"session-empty","cwd":folder,"title":"","updatedAt":"2026-12-24T10:29:20Z"}]});
    std::fs::write(agy.join("session-list.json"), listed.to_string()).unwrap();
    let chunk = |kind: &str, id: &str, text: &str| json!({"sessionUpdate":kind,"messageId":id,"content":{"type":"text","text":text}});
    let told = json!([
        chunk("user_message_chunk", "", "Какого цвета "), chunk("user_message_chunk", "", "меню?"),
        chunk("agent_thought_chunk", "step-1", "хм"),
        {"sessionUpdate":"tool_call","toolCallId":"c","kind":"read","status":"completed","title":"File menu.css","locations":[{"path":format!("{folder}/menu.css")}]},
        chunk("agent_message_chunk", "step-3", "Си"), chunk("agent_message_chunk", "step-3", "нее"),
        chunk("user_message_chunk", "", "Спасибо"),
    ]);
    std::fs::write(agy.join("session-load.json"), told.to_string()).unwrap();
    std::fs::write(agy.join("talk-session-old"), "x\nx\nx\n").unwrap();

    let listed = desk.listed().await;
    let names: Vec<(&str, Provider)> = listed.iter().map(|one| (one.title.as_str(), one.provider)).collect();
    assert_eq!(names, [("Цвет меню", Provider::Antigravity), ("Собери меню быстро", Provider::Codex)]);
    let [menu, codex] = [0, 1].map(|n| open(&listed[n], vec![]));
    let menu = desk.core.open_session(&menu).await.unwrap();
    assert_eq!(desk.shown(&menu), ["я: Какого цвета меню?", "Чтение: menu.css", "он: Синее", "Done", "я: Спасибо"]);
    let codex = desk.core.open_session(&codex).await.unwrap();
    assert_eq!(desk.shown(&codex), ["я: Собери меню\n[картинка]", "Команда: pnpm test", "он: Собрал.", "Done"]);
    assert_eq!(codex.created_at, "2026-12-23T04:26:40Z");
    for (chat, times) in [(menu, "раз 4"), (codex, "раз 2")] {
        let id = chat.members[0].id.clone();
        desk.say(&chat, "который раз");
        desk.turns(&[&id]).await;
        assert_eq!(desk.said(&chat, &id).pop().unwrap(), times);
    }
    // Another subscription of Codex does not know it, and is told in words.
    let work = desk.core.create_account(Provider::Codex, "Работа").unwrap();
    let told = desk
        .core
        .open_session(&OpenSession { members: vec![member(&work.id)], ..open(&listed[1], vec![]) })
        .await
        .unwrap();
    let id = told.members[0].id.clone();
    desk.say(&told, "что слышал");
    desk.turns(&[&id]).await;
    assert!(desk.said(&told, &id).pop().unwrap().contains("> Собрал."));
    assert_eq!(told.former.len(), 1);
    // One that is not there any more, and a name that would lead somewhere else.
    for id in ["66666666-6666-4666-8666-666666666666", "../../secret"] {
        let mut asked = open(&listed[0], vec![]);
        (asked.provider, asked.account_id, asked.id) = (Provider::Claude, "claude/own".into(), id.into());
        assert!(desk.core.open_session(&asked).await.unwrap_err().to_string().contains("Такого разговора"));
    }
}
