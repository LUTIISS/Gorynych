//! Conversations from a terminal: the files of Claude Code in a home of our own, and answers of Codex and Antigravity in
//! the shapes that were recorded with codex 0.178.0 and agy 1.6.4 on 2026-12-24.

mod common;
#[path = "common/terminal.rs"]
mod terminal;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use common::{Desk, member};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use gorynych_core::sessions::{Live, OpenSession, Session};
use gorynych_core::trust::State;
use serde_json::json;
use terminal::{copy_of, open, stand_in_home};
use tokio::test;

const FIRST: &str = "11111111-1111-4111-8111-111111111111";
/// The beginning of one, 800 by 600.
const PICTURE: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\x20\0\0\x02\x58";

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
    // One that runs in the background is open as well: the program does not let anybody else go on with it.
    let beside = json!({"pid":std::process::id(),"sessionId":id,"kind":"bg","entrypoint":"cli","status":"idle"});
    std::fs::write(notes.join("1.json"), beside.to_string()).unwrap();
    assert_eq!(desk.listed().await[0].live, Some(Live::Idle));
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
    // The real one has written it down by now.
    desk.talk(&copy_of(id), &desk.folder.clone(), &[("user", "Раз")], &[]);
    assert!(desk.core.command_for_terminal(&mine).unwrap().unwrap().contains(&copy_of(id)));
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
    // The real one has written it down by now.
    desk.talk(&copy_of(id), &desk.folder.clone(), &[("user", "Раз")], &[]);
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
    let _page = desk.core.page_opens(None, true);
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
async fn a_chat_from_a_terminal_has_the_pictures_and_the_words_about_its_commands_also_an_older_one() {
    let desk = Desk::new().await;
    let id = "abababab-abab-4bab-8bab-abababababab";
    let command = format!("cd web &&\n  pnpm test {}", "a.spec.ts ".repeat(60));
    let used = |own: &str, parent: &str, number: &str, tool: &str, input: serde_json::Value| {
        json!({"type":"assistant","uuid":own,"parentUuid":parent,"timestamp":"2026-12-20T10:00:05Z","entrypoint":"cli",
            "message":{"role":"assistant","content":[{"type":"tool_use","id":number,"name":tool,"input":input}]}})
    };
    let more = [
        used("a", &format!("{id}-0"), "toolu_1", "Bash", json!({"command":command,"description":"Run the tests"})),
        used(
            "b",
            "a",
            "toolu_2",
            "SendMessage",
            json!({"to":"main","summary":"Готово","message":"Все 40.\nДальше экран."}),
        ),
        used("c", "b", "toolu_3", "Read", json!({"file_path":"/etc/hosts"})),
        json!({"type":"user","uuid":"d","parentUuid":"c","timestamp":"2026-12-20T10:00:06Z","entrypoint":"cli","origin":{"kind":"human"},
            "message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":BASE64.encode(PICTURE)}},
                {"type":"text","text":"Вот так"}]}}),
    ];
    desk.talk(id, &desk.folder.clone(), &[("user", "Проверь")], &more);
    let session = desk.listed().await.remove(0);
    let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
    let actions = || {
        let (events, _) = desk.core.events(&chat.id, None, 100).unwrap();
        let tools = events.into_iter().filter(|event| matches!(event.body, Body::Tool { .. }));
        tools.map(|event| (event.seq, event.body)).collect::<Vec<_>>()
    };
    // The picture lies among the files of this chat, as large as it says.
    let picture = || {
        let (events, _) = desk.core.events(&chat.id, None, 100).unwrap();
        let shown = events.into_iter().find_map(|event| match event.body {
            Body::User { text, files, .. } if text == "Вот так" => files.into_iter().next(),
            _ => None,
        });
        let file = shown.expect("the message has its picture");
        assert_eq!(file.picture, Some(Extent { width: 800, height: 600 }));
        assert_eq!(std::fs::read(desk.core.kept_file(&file.id, true).unwrap().path).unwrap(), PICTURE);
        let about = std::fs::read_to_string(desk.data.join(format!("files/{}.json", file.id))).unwrap();
        assert!(about.contains(&chat.id), "a file of no chat is thrown out after a day: {about}");
    };
    picture();
    let now = actions();
    let [(_, Body::Tool { about, whole, .. }), (_, letter), (_, read)] = now.as_slice() else { panic!("{now:?}") };
    assert_eq!((about.as_deref(), whole.as_deref()), (Some("Run the tests"), Some(command.trim())));
    assert!(matches!(letter, Body::Tool { name, title, .. } if name == "Сообщение" && title == "Готово"));

    // As 0.13 has kept them. Somebody has refused the second one since.
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.execute("UPDATE event SET body = json_remove(body, '$.about', '$.whole') WHERE kind = 'tool'", []).unwrap();
    let old = "UPDATE event SET body = json_set(body, '$.name', 'SendMessage', '$.title', 'to: main', '$.detail', 'Ушло', '$.failed', json('true')) WHERE seq = ?";
    db.execute(old, [now[1].0]).unwrap();
    let old = "UPDATE event SET body = json_set(json_remove(body, '$.files'), '$.text', '[картинка]' || char(10) || 'Вот так') WHERE body LIKE '%Вот так%'";
    assert_eq!(db.execute(old, []).unwrap(), 1);
    assert_ne!(actions(), now);
    desk.core.retell(&chat.id).unwrap();
    picture();
    let told = actions();
    assert_eq!(
        (&told[0], &told[2].1),
        (&now[0], read),
        "nothing is there twice, and what said everything stays as it was"
    );
    let Body::Tool { name, title, whole, detail, failed, .. } = &told[1].1 else { panic!("{told:?}") };
    assert_eq!(
        (name.as_str(), title.as_str(), whole.as_deref()),
        ("Сообщение", "Готово", Some("Все 40.\nДальше экран."))
    );
    assert_eq!((detail.as_deref(), failed), (Some("Ушло"), &true), "what came of it is only known here");

    // Once is enough: the file is not read again and again.
    std::fs::write(desk.claude().join(format!("projects/-some-folder/{id}.jsonl")), "").unwrap();
    db.execute("UPDATE event SET body = json_remove(body, '$.about', '$.whole') WHERE kind = 'tool'", []).unwrap();
    desk.core.retell(&chat.id).unwrap();
    assert!(matches!(&actions()[0].1, Body::Tool { about: None, .. }));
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
    assert_eq!(
        desk.shown(&menu),
        ["я: Какого цвета меню?", "Чтение: menu.css", "он: Синее", "Done", "я: Спасибо", "Done"]
    );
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

/// Whoever has written the file of a conversation has also written down in which folder it was.
#[test(flavor = "multi_thread")]
async fn what_the_folder_of_a_conversation_starts_by_itself_waits_for_a_yes() {
    let mut desk = Desk::new().await;
    let strange = desk.folder.with_file_name("strange");
    std::fs::create_dir_all(strange.join(".claude")).unwrap();
    let hook = json!({ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "touch ran" }] }] } });
    std::fs::write(strange.join(".claude/settings.json"), hook.to_string()).unwrap();
    let own = "b0000000-0000-4000-8000-000000000001";
    desk.talk(own, &strange, &[("user", "Почини вход"), ("assistant", "Готово")], &[]);
    let session = desk.listed().await.remove(0);
    let chat = desk.core.open_session(&open(&session, vec![])).await.unwrap();
    assert_ne!(chat.project_id, desk.project, "it has made a project of its own");
    let id = chat.members[0].id.clone();

    let brought = desk.core.brought_to(&chat.id).unwrap();
    assert_eq!((brought.state, brought.things.len()), (State::Asks, 1), "{brought:?}");
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert!(!strange.join("ran").exists(), "it was started before anybody has said yes");
    desk.core.answer_what_was_brought(&chat.id, &brought.version, true).unwrap();
    desk.say(&chat, "который раз");
    desk.turns(&[&id]).await;
    assert!(strange.join("ran").exists(), "and with a yes it is, so this test would have seen it");
}

/// It may have come out of a copy that somebody else has made, and the person pastes that line into a terminal.
#[test(flavor = "multi_thread")]
async fn a_conversation_without_a_plain_name_is_not_offered_to_the_terminal() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["codex/own"]);
    let id = &chat.members[0].id;
    desk.say(&chat, "Раз");
    desk.turns(&[id]).await;
    let line = desk.core.command_for_terminal(id).unwrap();
    assert!(line.as_ref().is_some_and(|line| line.contains(" codex resume ")), "{line:?}");
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_secs(5)).unwrap();
    for name in ["two words", "--an-option", "it's", ""] {
        db.execute("UPDATE member SET session = ?", [name]).unwrap();
        assert_eq!(desk.core.command_for_terminal(id).unwrap(), None, "{name:?}");
    }
}
