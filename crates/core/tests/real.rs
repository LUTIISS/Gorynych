//! There and back with the real `claude` and `codex`, each in a folder of its own and with a model that only pretends: no login
//! is touched and nobody's limits are spent. It is run by hand, above all after a new version of one of them:
//! `cargo test -p gorynych-core --test real -- --ignored`

#![cfg(target_os = "macos")]

mod common;
#[path = "common/terminal.rs"]
mod terminal;

use std::fs::File;
use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::{TcpListener, TcpStream};
use std::os::fd::{FromRawFd as _, OwnedFd};
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::Desk;
use gorynych_core::model::*;
use gorynych_core::sessions::Session;
use serde_json::{Value, json};
use terminal::open;
use tokio::test;

/// Answers how many messages of the person it was given, and the last of them: so one sees what a conversation remembers.
fn pretended_model() -> String {
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", door.local_addr().unwrap());
    std::thread::spawn(move || {
        for visitor in door.incoming().flatten() {
            std::thread::spawn(move || while answer(&visitor).is_some() {});
        }
    });
    address
}

fn answer(mut visitor: &TcpStream) -> Option<()> {
    let mut lines = BufReader::new(visitor);
    let mut first = String::new();
    lines.read_line(&mut first).ok().filter(|size| *size > 0)?;
    let mut size = 0;
    loop {
        let mut line = String::new();
        lines.read_line(&mut line).ok()?;
        match line.to_lowercase().strip_prefix("content-length:") {
            Some(length) => size = length.trim().parse().ok()?,
            None if line.trim().is_empty() => break,
            None => {}
        }
    }
    let mut body = vec![0; size];
    lines.read_exact(&mut body).ok()?;
    let asked: Value = serde_json::from_slice(&body).unwrap_or_default();
    let path = first.split(' ').nth(1).unwrap_or_default().split('?').next().unwrap_or_default().to_owned();
    let events = match path.rsplit('/').next() {
        Some("responses") => {
            let item = json!({"type":"message","role":"assistant","id":"m","content":[{"type":"output_text","text":words(&asked["input"])}]});
            let usage = json!({"input_tokens":1,"input_tokens_details":null,"output_tokens":1,"output_tokens_details":null,"total_tokens":2});
            vec![
                json!({"type":"response.created","response":{"id":"r"}}),
                json!({"type":"response.output_item.done","item":item}),
                json!({"type":"response.completed","response":{"id":"r","usage":usage}}),
            ]
        }
        Some("messages") => {
            let usage = json!({"input_tokens":1,"output_tokens":1});
            let message = json!({"id":"m","type":"message","role":"assistant","model":asked["model"],"content":[],"stop_reason":null,"stop_sequence":null,"usage":usage});
            vec![
                json!({"type":"message_start","message":message}),
                json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),
                json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":words(&asked["messages"])}}),
                json!({"type":"content_block_stop","index":0}),
                json!({"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}),
                json!({"type":"message_stop"}),
            ]
        }
        _ => Vec::new(),
    };
    let (kind, said) = if events.is_empty() {
        ("application/json", r#"{"data":[],"models":[],"input_tokens":1}"#.to_owned())
    } else {
        let line = |event: &Value| format!("event: {}\ndata: {event}\n\n", event["type"].as_str().unwrap());
        ("text/event-stream", events.iter().map(line).collect())
    };
    let head = format!("HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {}\r\n\r\n", said.len());
    visitor.write_all((head + &said).as_bytes()).ok()
}

fn words(messages: &Value) -> String {
    let mut said: Vec<String> = Vec::new();
    for message in messages.as_array().into_iter().flatten().filter(|message| message["role"] == "user") {
        let parts: Vec<&str> = match &message["content"] {
            Value::String(text) => vec![text],
            parts => parts.as_array().into_iter().flatten().filter_map(|part| part["text"].as_str()).collect(),
        };
        // The programs put more into the mouth of the person: where they are, and what the rules are.
        let own = parts.into_iter().map(str::trim).filter(|text| !text.is_empty() && !text.starts_with(['<', '#']));
        said.extend(own.map(str::to_owned));
    }
    format!("раз {}: {}", said.len(), said.last().map_or("", String::as_str))
}

/// The real programs, found before anything else, with homes in this folder.
fn real_programs(home: &Path, model: &str) -> PathBuf {
    let programs = home.join("programs");
    std::fs::create_dir_all(&programs).unwrap();
    for (name, home_of, folder) in [("claude", "CLAUDE_CONFIG_DIR", ".claude"), ("codex", "CODEX_HOME", ".codex")] {
        let found = Command::new("/bin/zsh").args(["-lc", &format!("command -v {name}")]).output().unwrap();
        let real = String::from_utf8(found.stdout).unwrap().trim().to_owned();
        assert!(!real.is_empty(), "there is no {name} on this Mac");
        let folder = home.join(folder);
        std::fs::create_dir_all(&folder).unwrap();
        let script = format!(
            "#!/bin/sh\nexport {home_of}=\"${{{home_of}:-{}}}\"\nexport ANTHROPIC_BASE_URL={model}\n\
             export DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1\nexec {real} \"$@\"\n",
            folder.display()
        );
        let file = programs.join(name);
        std::fs::write(&file, script).unwrap();
        assert!(Command::new("/bin/chmod").arg("+x").arg(&file).status().unwrap().success());
    }
    programs
}

/// As it is after the first evening with them: nothing is asked any more.
fn furnish(home: &Path, folder: &Path, model: &str) {
    let settings =
        json!({"apiKeyHelper":"echo pretended","env":{"ANTHROPIC_BASE_URL":model},"model":"claude-haiku-4-5"});
    std::fs::write(home.join(".claude/settings.json"), settings.to_string()).unwrap();
    let known = json!({"hasCompletedOnboarding":true,"theme":"dark","projects":{folder.to_str().unwrap():{"hasTrustDialogAccepted":true}}});
    std::fs::write(home.join(".claude/.claude.json"), known.to_string()).unwrap();
    let config = format!(
        "model = \"pretended\"\nmodel_provider = \"pretended\"\ncheck_for_update_on_startup = false\n\n\
         [analytics]\nenabled = false\n\n[features]\ndaemon_updates = false\n\n[projects.{folder:?}]\ntrust_level = \"trusted\"\n\n\
         [model_providers.pretended]\nname = \"pretended\"\nbase_url = \"{model}/v1\"\nwire_api = \"responses\"\nrequires_openai_auth = false\n"
    );
    std::fs::write(home.join(".codex/config.toml"), config).unwrap();
}

/// A terminal that nobody sees.
struct Terminal {
    child: Child,
    screen: File,
    drawn: Arc<Mutex<Vec<u8>>>,
}

impl Terminal {
    /// Types a command as the person does it.
    fn run(folder: &Path, programs: &Path, command: &str) -> Self {
        let (mut screen, mut inside) = (0, 0);
        let mut size = libc::winsize { ws_row: 45, ws_col: 140, ws_xpixel: 0, ws_ypixel: 0 };
        // SAFETY: both places are written before they are read, and nothing else is asked for.
        let made = unsafe {
            libc::openpty(&raw mut screen, &raw mut inside, std::ptr::null_mut(), std::ptr::null_mut(), &raw mut size)
        };
        assert_eq!(made, 0);
        // SAFETY: they were just opened and belong to nobody else.
        let (screen, inside) = unsafe { (File::from_raw_fd(screen), OwnedFd::from_raw_fd(inside)) };
        let mut run = Command::new("/bin/sh");
        run.args(["-c", command]).current_dir(folder).env("TERM", "xterm-256color");
        run.env("PATH", format!("{}:{}", programs.display(), std::env::var("PATH").unwrap()));
        // Neither a key of somebody, nor what a session leaves behind in which these tests may be run.
        for (name, _) in std::env::vars_os() {
            let name = name.to_string_lossy();
            if ["ANTHROPIC_", "CLAUDE", "CODEX_", "OPENAI_"].iter().any(|beginning| name.starts_with(beginning)) {
                run.env_remove(&*name);
            }
        }
        run.stdin(Stdio::from(inside.try_clone().unwrap()));
        run.stdout(Stdio::from(inside.try_clone().unwrap())).stderr(Stdio::from(inside));
        // SAFETY: only calls that are allowed between the two halves of a start.
        unsafe {
            run.pre_exec(|| {
                libc::setsid();
                libc::ioctl(0, libc::TIOCSCTTY.into(), 0);
                Ok(())
            });
        }
        let child = run.spawn().unwrap();
        let drawn = Arc::new(Mutex::new(Vec::new()));
        let (kept, mut reads) = (drawn.clone(), screen.try_clone().unwrap());
        std::thread::spawn(move || {
            let mut answers = reads.try_clone().unwrap();
            let mut piece = [0; 65536];
            while let Ok(size) = reads.read(&mut piece)
                && size > 0
            {
                // They ask the terminal who it is, and wait for the answer.
                let has = |what: &[u8]| piece[..size].windows(what.len()).any(|part| part == what);
                for (asked, answer) in [
                    (&b"\x1b[6n"[..], &b"\x1b[1;1R"[..]),
                    (b"\x1b[c", b"\x1b[?62;c"),
                    (b"\x1b]11;?", b"\x1b]11;rgb:0000/0000/0000\x1b\\"),
                ] {
                    if has(asked) {
                        let _ = answers.write_all(answer);
                    }
                }
                kept.lock().unwrap().extend(&piece[..size]);
            }
        });
        Self { child, screen, drawn }
    }

    /// What was drawn, without the way it was drawn.
    fn seen(&self) -> String {
        let drawn = String::from_utf8_lossy(&self.drawn.lock().unwrap()).into_owned();
        let mut seen = String::new();
        let mut left = drawn.chars();
        while let Some(letter) = left.next() {
            if letter == '\u{1b}' {
                // To the letter that ends the order, or to the bell after a title.
                let is_title = left.next() == Some(']');
                left.by_ref()
                    .find(|end| if is_title { matches!(end, '\u{7}' | '\u{1b}') } else { end.is_ascii_alphabetic() });
                seen.push(' ');
            } else {
                seen.push(letter);
            }
        }
        seen.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    /// Waits until nothing moves any more: then it waits for the person.
    fn rest(&self) {
        let end = Instant::now() + Duration::from_secs(60);
        let mut before = 0;
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            let now = self.drawn.lock().unwrap().len();
            if (now > 500 && now == before) || Instant::now() > end {
                return;
            }
            before = now;
        }
    }

    fn says(&mut self, words: &str) {
        self.rest();
        self.screen.write_all(words.as_bytes()).unwrap();
        self.rest();
        self.screen.write_all(b"\r").unwrap();
    }

    /// Until this stands in the file of the conversation.
    async fn hears(&self, kept: &Path, answer: &str) {
        let end = Instant::now() + Duration::from_secs(60);
        while !contains(kept, answer) {
            assert!(Instant::now() < end, "waited too long for {answer}: {}", self.seen());
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    }

    fn close(mut self) {
        for _ in 0..200 {
            if self.child.try_wait().unwrap().is_some() {
                return;
            }
            let _ = self.screen.write_all(b"\x03");
            std::thread::sleep(Duration::from_millis(300));
        }
        panic!("it does not end: {}", self.seen());
    }
}

/// Codex leaves a program of its own running behind the terminal.
struct Daemons(PathBuf);

impl Drop for Daemons {
    fn drop(&mut self) {
        for name in ["daemon-updater.pid", "daemon.pid"] {
            let note = std::fs::read(self.0.join("app-server-daemon").join(name)).unwrap_or_default();
            if let Some(pid) = serde_json::from_slice::<Value>(&note).ok().and_then(|note| note["pid"].as_i64()) {
                // SAFETY: the number is from a note in a folder that only this test has.
                unsafe { libc::kill(pid as i32, libc::SIGKILL) };
            }
        }
    }
}

fn contains(folder: &Path, words: &str) -> bool {
    std::fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path()).any(|path| {
        if path.is_dir() {
            contains(&path, words)
        } else {
            path.extension().is_some_and(|end| end == "jsonl")
                && std::fs::read_to_string(&path).is_ok_and(|text| text.contains(words))
        }
    })
}

async fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(60);
    while !is_so() {
        assert!(Instant::now() < end, "waited too long for {what}");
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

async fn say(desk: &mut Desk, chat: &Chat, words: &str) -> String {
    desk.core.bring_up_to_date(&chat.id).await;
    let seq = desk.say_at_once(chat, words);
    until("an answer", || {
        let (events, _) = desk.core.events(&chat.id, None, 500).unwrap();
        events.iter().any(|event| event.seq > seq && matches!(event.body, Body::Turn { .. }))
    })
    .await;
    desk.said(chat, &chat.members[0].id).pop().unwrap_or_else(|| panic!("{:?}", desk.shown(chat)))
}

#[test(flavor = "multi_thread")]
#[ignore = "with the real programs, by hand"]
async fn the_real_claude_and_the_real_codex_go_there_and_back() {
    let mut desk = Desk::new().await;
    let home = desk.data.join("home");
    let model = pretended_model();
    let programs = real_programs(&home, &model);
    furnish(&home, &desk.folder, &model);
    let _daemons = Daemons(home.join(".codex"));
    // SAFETY: this is the only test of this program, and the core has not looked for a program yet.
    unsafe { std::env::set_var("GORYNYCH_PROGRAMS", &programs) };

    for (name, kept) in [("claude", ".claude/projects"), ("codex", ".codex/sessions")] {
        let (folder, kept) = (desk.folder.clone(), home.join(kept));
        let there = |words: &str, answer: &str, command: &str| {
            let mut terminal = Terminal::run(&folder, &programs, command);
            terminal.says(words);
            (terminal, answer.to_owned())
        };
        let (terminal, answer) = there("Начали в терминале", "раз 1: Начали в терминале", name);
        terminal.hears(&kept, &answer).await;
        terminal.close();

        let sessions: Vec<Session> = desk.core.sessions(None).await.unwrap().sessions;
        let session =
            sessions.iter().find(|one| one.provider.program() == name).unwrap_or_else(|| panic!("{sessions:?}"));
        let chat = desk.core.open_session(&open(session, vec![])).await.unwrap();
        let mine = chat.members[0].id.clone();
        assert_eq!(say(&mut desk, &chat, "Дальше здесь").await, "раз 2: Дальше здесь", "{name} remembers");

        let command = desk.core.command_for_terminal(&mine).unwrap().unwrap();
        let (terminal, answer) = there("Опять в терминале", "раз 3: Опять в терминале", &command);
        terminal.hears(&kept, &answer).await;
        // It is still open there, and here a copy goes on.
        assert_eq!(say(&mut desk, &chat, "И опять здесь").await, "раз 4: И опять здесь", "{name} remembers all of it");
        terminal.close();

        let command = desk.core.command_for_terminal(&mine).unwrap().unwrap();
        let (terminal, answer) = there("Последнее там", "раз 5: Последнее там", &command);
        terminal.hears(&kept, &answer).await;
        terminal.close();
        desk.core.catch_up(&chat.id);
        desk.core.follow_elsewhere(&chat.id).await.unwrap();
        let said: Vec<String> = desk.shown(&chat).into_iter().filter(|line| line.starts_with("я: ")).collect();
        let whole = ["Начали в терминале", "Дальше здесь", "Опять в терминале", "И опять здесь", "Последнее там"];
        assert_eq!(said, whole.map(|words| format!("я: {words}")), "{name}: each once, in its order");
        println!("{name}: {:#?}", desk.shown(&chat));
    }
}
