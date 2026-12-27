//! The real `claude` and `codex` with homes in a folder of their own, and a model that only pretends.

// Every test file uses only a part of it.
#![allow(dead_code)]

use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// Answers how many messages of the person it was given, and the last of them: so one sees what a conversation remembers. Told
/// to work (`WORK`), it runs a slow command first.
pub fn pretended_model() -> String {
    pretended_model_that_notes().0
}

/// Which model somebody was asked for, and how hard it was to think. Newest last.
pub type Asked = Arc<Mutex<Vec<(String, String)>>>;

/// The same, and what it was asked for with every message can be looked at.
pub fn pretended_model_that_notes() -> (String, Asked) {
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", door.local_addr().unwrap());
    let asked = Asked::default();
    let notes = asked.clone();
    std::thread::spawn(move || {
        for visitor in door.incoming().flatten() {
            let notes = notes.clone();
            std::thread::spawn(move || while answer(&visitor, &notes).is_some() {});
        }
    });
    (address, asked)
}

fn answer(mut visitor: &TcpStream, notes: &Asked) -> Option<()> {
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
    // Without tools Claude Code asks something for itself, like a title for the conversation. Codex names none in any request.
    if path.ends_with("/responses") || asked["tools"].as_array().is_some_and(|tools| !tools.is_empty()) {
        let effort =
            [&asked["output_config"]["effort"], &asked["reasoning"]["effort"]].into_iter().find_map(Value::as_str);
        let text = |value: Option<&str>| value.unwrap_or_default().to_owned();
        notes.lock().unwrap().push((text(asked["model"].as_str()), text(effort)));
    }
    if first.starts_with("GET") && path.ends_with("/responses") {
        // Whoever is signed in tries a web socket first.
        return visitor.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n").ok();
    }
    let events = match path.rsplit('/').next() {
        Some("responses") => {
            let item = if let Some(command) = to_run(&asked, "input") {
                let arguments = json!({"cmd":command,"yield_time_ms":20000}).to_string();
                json!({"type":"function_call","id":"f","call_id":a_name(),"name":"exec_command","arguments":arguments})
            } else {
                json!({"type":"message","role":"assistant","id":"m","content":[{"type":"output_text","text":words(&asked["input"])}]})
            };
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
            let (block, delta, reason) = if let Some(command) = to_run(&asked, "messages") {
                let input = json!({"command":command,"description":"work"}).to_string();
                let block = json!({"type":"tool_use","id":a_name(),"name":"Bash","input":{}});
                (block, json!({"type":"input_json_delta","partial_json":input}), "tool_use")
            } else {
                let words = words(&asked["messages"]);
                (json!({"type":"text","text":""}), json!({"type":"text_delta","text":words}), "end_turn")
            };
            vec![
                json!({"type":"message_start","message":message}),
                json!({"type":"content_block_start","index":0,"content_block":block}),
                json!({"type":"content_block_delta","index":0,"delta":delta}),
                json!({"type":"content_block_stop","index":0}),
                json!({"type":"message_delta","delta":{"stop_reason":reason,"stop_sequence":null},"usage":{"output_tokens":1}}),
                json!({"type":"message_stop"}),
            ]
        }
        _ => Vec::new(),
    };
    let (kind, said) = if path.ends_with("/accounts/check") {
        let own = json!({"id":ACCOUNT,"workspace_backend_origin":"https://chatgpt.com","account_routing_override":"NO_CONSTRAINT"});
        ("application/json", json!({"accounts":[own],"default_account_id":ACCOUNT}).to_string())
    } else if events.is_empty() {
        ("application/json", r#"{"data":[],"models":[],"input_tokens":1}"#.to_owned())
    } else {
        let line = |event: &Value| format!("event: {}\ndata: {event}\n\n", event["type"].as_str().unwrap());
        ("text/event-stream", events.iter().map(line).collect())
    };
    let head = format!("HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {}\r\n\r\n", said.len());
    visitor.write_all((head + &said).as_bytes()).ok()
}

/// Two calls of one name in a conversation are one to Claude Code, and the end of the second is never told.
fn a_name() -> String {
    static LAST: AtomicU32 = AtomicU32::new(0);
    format!("toolu_{}", LAST.fetch_add(1, Ordering::Relaxed))
}

/// To these words it runs a command that takes a while, and answers after it.
pub const WORK: &str = "займись делом";
const SLOW: &str = "sleep 4";
/// The same with the command that stands behind them.
pub const RUN: &str = "выполни: ";
/// Said while it works. It answers with these words as soon as it has been given them, whatever the program wraps them in.
pub const MORE: &str = "и ещё это";

/// It was told to work and has not done it yet. Each order counts once, by its words: when Claude Code hands a conversation over, the results
/// of several commands can stand before the orders that they belong to, and then an old order looks like a new one.
fn to_run(asked: &Value, said: &str) -> Option<String> {
    asked["tools"].as_array().filter(|tools| !tools.is_empty())?;
    let said = asked[said].to_string();
    let is_done = |after: &str| after.contains("tool_result") || after.contains("function_call_output");
    let told = |words: &str| said.rsplit_once(words).map(|(_, after)| after).filter(|after| !is_done(after));
    // As it stands in a call of its own, in the shape of either of them.
    let has_run = |command: &str| {
        said.contains(&format!(r#""command":"{command}""#)) || said.contains(&format!(r#"\"cmd\":\"{command}\""#))
    };
    let own = || told(RUN)?.split(['"', '\\']).next().filter(|command| !has_run(command)).map(str::to_owned);
    told(WORK).map(|_| SLOW.to_owned()).or_else(own)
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
    // What it says itself is no order to anybody.
    let last = said.last().map_or("", |last| last.strip_prefix(RUN).unwrap_or(last));
    let more = if messages.to_string().contains(MORE) && last != MORE { format!(", {MORE}") } else { String::new() };
    format!("раз {}: {last}{more}", said.len())
}

/// A folder with the ones to try, in place of those of this Mac. `scripts/weekly.ts` has the newest there.
const PLACE: &str = "GORYNYCH_REAL";
/// Only this one of them, so that what does not work with one of them says nothing about the other.
const ONLY: &str = "GORYNYCH_REAL_ONLY";

/// Whom to try, one after the other.
pub fn asked() -> Vec<&'static str> {
    let only = std::env::var(ONLY).ok();
    ["claude", "codex"].into_iter().filter(|name| only.as_ref().is_none_or(|only| only == name)).collect()
}

fn of_this_mac(name: &str) -> String {
    let found = Command::new("/bin/zsh").args(["-lc", &format!("command -v {name}")]).output().unwrap();
    String::from_utf8(found.stdout).unwrap().trim().to_owned()
}

/// The real programs, found before anything else, with homes in this folder.
pub fn real_programs(home: &Path, model: &str) -> PathBuf {
    let programs = home.join("programs");
    std::fs::create_dir_all(&programs).unwrap();
    for (name, home_of, folder) in [("claude", "CLAUDE_CONFIG_DIR", ".claude"), ("codex", "CODEX_HOME", ".codex")] {
        let real = std::env::var(PLACE).map_or_else(|_| of_this_mac(name), |place| format!("{place}/{name}"));
        assert!(Path::new(&real).is_file(), "there is no {name} here: {real:?}");
        let folder = home.join(folder);
        std::fs::create_dir_all(&folder).unwrap();
        let script = format!(
            "#!/bin/sh\nexport {home_of}=\"${{{home_of}:-{}}}\"\nexport ANTHROPIC_BASE_URL={model}\n\
             export DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1\nexec '{real}' \"$@\"\n",
            folder.display()
        );
        let file = programs.join(name);
        std::fs::write(&file, script).unwrap();
        assert!(Command::new("/bin/chmod").arg("+x").arg(&file).status().unwrap().success());
    }
    programs
}

/// As it is after the first evening with them: nothing is asked any more.
pub fn furnish(home: &Path, folder: &Path, model: &str) {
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

const ACCOUNT: &str = "pretended";

/// Codex as the most of us have it, with a sign-in of ChatGPT: before every request it looks up once more who is there and what holds for
/// them. Nothing of it is real, neither the sign-in nor the backend that is asked about it, and both lie in the home of the test.
pub fn sign_in(home: &Path, model: &str) {
    use base64::Engine as _;
    let part = |value: Value| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(value.to_string());
    let whose = json!({"chatgpt_plan_type":"pro","chatgpt_user_id":"pretended","chatgpt_account_id":ACCOUNT});
    let words = json!({"email":"user@example.com","exp":4_102_444_800_u32,"https://api.openai.com/auth":whose});
    let token = format!("{}.{}.{}", part(json!({"alg":"none","typ":"JWT"})), part(words), part(json!("pretended")));
    let tokens = json!({"id_token":token,"access_token":token,"refresh_token":"pretended","account_id":ACCOUNT});
    let now = jiff::Timestamp::now().to_string();
    let kept = json!({"auth_mode":"chatgpt","OPENAI_API_KEY":null,"tokens":tokens,"last_refresh":now});
    std::fs::write(home.join(".codex/auth.json"), kept.to_string()).unwrap();
    // One name of this Mac for the backend and another one for the model: to a backend it would only speak over https.
    let config = format!(
        "model = \"pretended\"\ncheck_for_update_on_startup = false\ncli_auth_credentials_store = \"file\"\n\
         chatgpt_base_url = \"{model}/backend-api/\"\nopenai_base_url = \"{}/backend-api/codex\"\n\n\
         [analytics]\nenabled = false\n\n[features]\ndaemon_updates = false\nenable_request_compression = false\n",
        model.replace("127.0.0.1", "localhost")
    );
    std::fs::write(home.join(".codex/config.toml"), config).unwrap();
}

/// Codex leaves a program of its own running behind the terminal.
pub struct Daemons(pub PathBuf);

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

pub async fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(60);
    while !is_so() {
        assert!(Instant::now() < end, "waited too long for {what}");
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}
