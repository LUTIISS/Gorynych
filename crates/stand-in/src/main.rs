//! Plays `claude`, `codex` and `agy` in tests, by the name it is started with. It speaks their real protocols and
//! does what the last line of a message says, so a test reads like a conversation:
//!
//! - `медленно 20`: twenty pieces, one every 50 ms;     - `глухо`: writes for ever and does not hear a stop
//! - `работай 20`: runs a command for twenty times 50 ms;     - `не отвлекаясь 20`: writes and looks at nothing until its end
//! - `забывчиво 20`: writes, has something going in the background from then on, and loses what is said in the middle (only Claude)
//! - `команда`, `опасная команда`: asks to run it;                  - `вопрос`: asks to choose a color
//! - `выполни: КОМАНДА`: asks to run exactly this one;             - `правь: ПУТЬ`: changes this file (only Claude)
//! - `выполни сразу: КОМАНДА`: the person has allowed it for good in the program itself, so it asks only when it was told to ask about
//!   everything;  `выполни потом: КОМАНДА`: the same, once it has heard something in the middle of its answer;
//!   `выполни раньше слов: КОМАНДА`: the same, and it asks at its gate a moment before its words are out
//! - `</check>`, `</fix>`: the core has given it the word; it checks or corrects
//! - `</go_on>`: its answer has broken off, and it takes it up
//! - `среда`: says what it sees in its environment;     - `что слышал`: repeats the whole message it was given
//! - `что видишь`: which pictures have come with the message, by their first bytes
//! - `который раз`: how many messages this conversation has had, to see that it is the same one
//! - `ошибка`: fails politely;  `упади`: dies in the middle, `упади: СЛОВА` with these last words;  `лимит`: tells that 93% is spent
//! - `лимит кончился`: tells that all of it is spent until 2099, and fails for that
//! - `план`: shows a plan and, when it is approved, goes on in another mode by itself
//! - `чем думаешь`: says the model and the effort that it works with, by its own names (`minds.rs`)
//! - `права`: says what it may do without asking;  `мусор`: prints a byte that is no letter among its errors
//! - `фон 10`: ends its answer, and a second later comes back by itself with news from the background
//! - `долго`: runs a command in a group of its own, as the real programs do, and hears nothing meanwhile
//! - `упрямо`: the same, and does not end with its input either, only with the command
//! - `инструмент`: asks to change something in Figma, over a connected server
//! - `помощники 60`: asks to choose a color, and while that is open its helpers ask for as many harmless commands
//! - `пиши: ПУТЬ ТЕКСТ`: thinks a little and really writes this file, with nothing after the path it removes it. Claude says the name
//!   of the file as with its own tools, the others do it with a command;     - `командой: ПУТЬ ТЕКСТ`: with a command, whoever it is
//! - `пиши долго: ПУТЬ ТЕКСТ`: writes it at once and goes on talking for ten seconds;     - `пиши с разрешения: ПУТЬ ТЕКСТ`: asks
//!   first, and writes it a moment after a yes
//!
//! A file `starts` in its folder gets a line every time it is started there. A file `refuse` makes it refuse to open a conversation,
//! a file `slow` makes it think before it says who is signed in, and save something when it has. A file `refuse-mode` names the mode
//! it refuses, an empty one means all. With a file `answers-as` Claude gives the answers to the model that is named there. With a file `drawers`, which says where the conversations of Claude lie, it looks for one only
//! beside the folder in which it was started. Several tests may have written a line into it.
//!
//! What is said in the middle of `медленно` and `работай` it reads there, and says so: "Учёл: ...". How that is told is as it was
//! recorded with Claude Code 2.1.332, Codex 0.178.0 and agy 1.6.4. With a file `deaf` in the folder where it works it takes nothing in the middle.
//! Before a command Claude and Codex run the hook that they were started with, and do with its end what the real ones do. With a file `no-hooks` in
//! the folder where it works Codex has none, as with somebody who has switched them all off. With a file `says-yes` there a hook of the person
//! answers whatever Claude asks about with a yes.
//!
//! Conversations and logins are files in the folder of the account, as with the real programs. What Codex and Antigravity
//! answer about old conversations lies there as well, under the name of the request: `thread-list.json`, `thread-read.json`,
//! `session-list.json`, `session-load.json`, or `thread-read-ID.json` for one of several. Whatever is said is written down behind
//! that (`turns-ID.json`, `said-ID.json`) and told again, and a test can write there what was said in a terminal. A file
//! `writer-ID` is somebody else who writes in the conversation: Codex then refuses to go on with it, and gives a copy.

use std::io::{BufRead as _, Read as _, Write as _};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use gorynych_stand_in::minds::{AcpMind, ClaudeMind, CodexMind, OF_ANTIGRAVITY};
use gorynych_stand_in::strange::{OfClaude, of_antigravity, of_codex};
use serde_json::{Value, json};

fn main() {
    let mut arguments: Vec<String> = std::env::args().collect();
    let name = Path::new(&arguments.remove(0)).file_name().unwrap().to_string_lossy().into_owned();
    // It may stand in the list of macOS under another name than the one it plays.
    let name = std::env::var("STAND_IN_AS").unwrap_or(name);
    let home = |variable: &str| -> PathBuf {
        let home = std::env::var_os(variable)
            .or_else(|| std::env::var_os("STAND_IN_HOME").map(|h| Path::new(&h).join(&name).into()));
        let home = PathBuf::from(home.expect("a stand-in needs STAND_IN_HOME"));
        std::fs::create_dir_all(&home).unwrap();
        home
    };
    let words: Vec<&str> = arguments.iter().map(String::as_str).collect();
    // Says something to this address all the time, as long as it is not held: for tests/fall.rs of the core.
    if let Ok(to) = std::env::var("STAND_IN_TALKS") {
        std::thread::spawn(move || {
            let out = std::net::UdpSocket::bind("0.0.0.0:0").unwrap();
            loop {
                let _ = out.send_to(b"x", &to);
                std::thread::sleep(Duration::from_micros(200));
            }
        });
    }
    if name == "codex" && home("CODEX_HOME").join("starts").exists() {
        let starts = std::fs::OpenOptions::new().append(true).open(home("CODEX_HOME").join("starts"));
        writeln!(starts.unwrap(), "x").unwrap();
    }
    // Under any name, and whatever stands behind it.
    if words.first() == Some(&"serves") {
        return serve_for_ever();
    }
    match name.as_str() {
        "npm" => npm(&words),
        "claude" => match words[..] {
            ["--help"] => println!("  --prompt-suggestions [value]  Turn on prompt suggestions."),
            ["auth", "logout"] => sign_out(&home("CLAUDE_CONFIG_DIR")),
            ["auth", "status", ..] => claude_status(&home("CLAUDE_CONFIG_DIR")),
            ["auth", "login"] => sign_in(&home("CLAUDE_CONFIG_DIR"), "https://claude.example/oauth/authorize?x=1"),
            _ => talk(&mut Claude::start(home("CLAUDE_CONFIG_DIR"), &words)),
        },
        "codex" if words == ["logout"] => sign_out(&home("CODEX_HOME")),
        "codex" => talk(&mut Codex::start(home("CODEX_HOME"))),
        "agy" => match words[..] {
            ["login", "--status"] if signed_in(&home("NOTHING")) => {
                println!("Signed in as g@example.com (Google OAuth).")
            }
            ["login", "--status"] => std::process::exit(1),
            ["login", ..] => sign_in(&home("NOTHING"), "https://accounts.example/auth?x=1"),
            ["models"] => OF_ANTIGRAVITY.iter().for_each(|(id, name)| println!("{id}\t{name}")),
            ["usage", ..] => println!(
                "{}",
                json!({"command":{"data":{"groups":[{"buckets":[{"id":"w","window":"weekly","remaining_fraction":0.4}]}]}}})
            ),
            _ => talk(&mut Acp::start(home("NOTHING"))),
        },
        "gh" => std::process::exit(gorynych_stand_in::github::gh(&words)),
        "docker" => std::process::exit(gorynych_stand_in::docker::docker(&words)),
        "gorynych-tunnel" if words[0] == "near" => {
            near(Path::new(words[1]), [words[2], words[3]].map(Path::new), words[4], words[5])
        }
        "gorynych-tunnel" => tunnel(Path::new(words[0]), [words[1], words[2]].map(Path::new)),
        "gorynych-ear" => ear(Path::new(words[0]), Path::new(words[1])),
        other => panic!("nobody taught me to be {other}"),
    }
}

/// Understands the numbers of `sound.rs`. It tells in the file `ear-heard` beside its model what it was asked. Other files there
/// are orders to it: `ear-fails`, for once or for `always`, `ear-slow` with milliseconds for every answer, `ear-stops` with the
/// number behind which it writes nothing more, and `ear-echoes`: with half a look it writes the last sentence twice, the second
/// one with no time for it, or as if somebody had said it when there is anything in that file. How often it only had a glance
/// stands in `ear-glances`, a letter for each.
fn ear(model: &Path, silence: &Path) {
    use gorynych_stand_in::sound;
    assert!(silence.exists(), "without it every silence becomes words");
    let folder = model.parent().unwrap().to_owned();
    let order = |name: &str| std::fs::read_to_string(folder.join(name)).ok();
    let tell = {
        let file = folder.join("ear-heard");
        move |line: &str| {
            let mut file = std::fs::File::options().create(true).append(true).open(&file).unwrap();
            writeln!(file, "{line}").unwrap();
        }
    };
    tell("begins");
    let (asks, asked) = channel::<Value>();
    std::thread::spawn({
        let tell = tell.clone();
        move || {
            for line in std::io::stdin().lines() {
                asks.send(serde_json::from_str(&line.unwrap()).unwrap()).unwrap();
            }
            tell("ends");
            std::process::exit(0);
        }
    });
    let wait = || {
        let time = order("ear-slow").map_or(0, |time| time.trim().parse().unwrap());
        std::thread::sleep(Duration::from_millis(time));
    };
    wait();
    write(json!({"ready": true}));
    for question in asked {
        let samples = from_base64(&question["sound"]).unwrap_or_default();
        let samples: Vec<i16> = samples.as_chunks().0.iter().copied().map(i16::from_le_bytes).collect();
        if question["listen"].is_string() {
            write(json!({ "speech": samples.chunks(512).map(sound::is_speech).collect::<Vec<_>>() }));
            continue;
        }
        let Some(language) = question["write"].as_str() else {
            tell("forgets");
            write(json!({}));
            continue;
        };
        wait();
        if let Some(how) = order("ear-fails") {
            if how != "always" {
                std::fs::remove_file(folder.join("ear-fails")).unwrap();
            }
            eprintln!("the graphics card is gone");
            std::process::exit(1);
        }
        let stops = order("ear-stops").and_then(|number| number.trim().parse().ok());
        let mut said = sound::written(&samples, stops);
        let text: String = said.iter().map(|(_, _, words)| words.as_str()).collect();
        if question["glance"] == true {
            std::fs::write(folder.join("ear-glances"), order("ear-glances").unwrap_or_default() + "o").unwrap();
        } else {
            tell(&format!("{language} {} {}:{text}", question["likely"], question["words"]));
        }
        let is_glance = question["glance"] == true;
        let is_half = question["half"] == true;
        assert!(!(is_half || is_glance) || samples.len() < 13 * 16_000, "more than half a look can see");
        if let Some(how) = order("ear-echoes").filter(|_| is_half)
            && let Some((from, to, words)) = said.pop()
        {
            if how.is_empty() {
                said.extend([(from, to, words.clone()), (to, to, words)]);
            } else {
                said.push((from, to, words.repeat(2)));
            }
        }
        let language = if language == "auto" { "ru" } else { language };
        write(json!({ "language": language, "said": said, "sure": 0.9 }));
    }
}

/// Keeps no door in the network at home and says that it does. Which network that is stands in a file `network` in its folder: without one the Mac is nowhere.
fn near(folder: &Path, doors: [&Path; 2], name: &str, port: &str) {
    assert!(doors.iter().all(|door| door.exists()), "there is nobody to hand anything over to");
    let root = folder.join("root.pem");
    if !root.exists() {
        std::fs::write(&root, "-----BEGIN CERTIFICATE-----\nAAECAwQFBgcICQoLDA0ODw==\n-----END CERTIFICATE-----\n")
            .unwrap();
    }
    let read = |file: &str| std::fs::read_to_string(folder.join(file)).unwrap_or_default();
    let (tell, orders) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        std::io::stdin().lines().for_each(|line| tell.send(line.unwrap()).unwrap());
        std::process::exit(0);
    });
    let mut last = Value::Null;
    loop {
        let network = read("network");
        if orders.try_recv().is_ok_and(|order| order == "here") {
            std::fs::write(folder.join("homes.json"), read("homes.json") + &network + "\n").unwrap();
        }
        let is_home = read("homes.json").lines().any(|home| home == network);
        let now = match (network.is_empty(), is_home) {
            (true, _) => json!({ "near": "offline" }),
            (_, true) => json!({ "near": "open", "address": format!("https://{name}:{port}") }),
            _ => json!({ "near": "elsewhere" }),
        };
        if now != last {
            write(now.clone());
            last = now;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Keeps no address and says that it does. A file `signed-in` in its folder is the person who has signed in, a file `break`
/// ends it once, and a file `pause` has what it has noticed. Its own file `goodbye` says that it was given time to leave. Asked to
/// try the way it finds that a phone with the app of Tailscale is refused.
fn tunnel(folder: &Path, doors: [&Path; 2]) {
    let say = |said: Value| write(said);
    std::fs::create_dir_all(folder).unwrap();
    assert!(doors.iter().all(|door| door.exists()), "there is nobody to hand anything over to");
    let home = folder.to_owned();
    std::thread::spawn(move || {
        for line in std::io::stdin().lines() {
            match line.unwrap().as_str() {
                "forget" => {
                    // The real one says goodbye to its network first.
                    std::thread::sleep(Duration::from_millis(400));
                    std::fs::write(home.parent().unwrap().with_extension("forgotten"), "").unwrap();
                    std::process::exit(0);
                }
                "try" => {
                    // The real one needs a second, and by then somebody else may want to know it as well.
                    std::thread::sleep(Duration::from_millis(200));
                    write(
                        json!({"trial":{"net":true,"relay":"Frankfurt","outer":{"took":612},"inner":{"why":"refused"}}}),
                    );
                }
                // The real one opens a second port of the address, and closes it.
                word @ ("sites" | "no sites") => {
                    std::fs::write(home.join("sites"), word).unwrap();
                    let is_refused = word == "sites" && home.join("one-port-only").exists();
                    let no = json!({"sites":false,"problem":"port 8443 is not allowed for funnel"});
                    write(if is_refused { no } else { json!({ "sites": word == "sites" }) });
                }
                _ => {}
            }
        }
        // The real one closes every open page first.
        std::thread::sleep(Duration::from_millis(100));
        let _ = std::fs::write(home.join("goodbye"), "");
        std::process::exit(0);
    });
    let wait = || std::thread::sleep(Duration::from_millis(20));
    say(json!({"step":"starting"}));
    if !folder.join("signed-in").exists() {
        say(json!({"step":"sign_in","url":"https://login.example.com/a/1"}));
    }
    while !folder.join("signed-in").exists() {
        wait();
    }
    let address = "https://gorynych.example.ts.net";
    say(json!({"step":"opening","address":address}));
    say(json!({"step":"open","address":address}));
    while std::fs::remove_file(folder.join("break")).is_err() {
        let noticed =
            std::fs::read(folder.join("pause")).ok().and_then(|text| serde_json::from_slice::<Value>(&text).ok());
        if let Some(noticed) = noticed {
            std::fs::remove_file(folder.join("pause")).unwrap();
            say(json!({ "pause": noticed }));
        }
        wait();
    }
    say(json!({"step":"broken","problem":"the relay is gone"}));
}

/// The Mac's own login is there from the start; a new account has to sign in.
fn signed_in(home: &Path) -> bool {
    home.join("signed-in").exists()
        || (home.parent().is_some_and(|up| up.ends_with("stand-in-home")) && !home.join("signed-out").exists())
}

fn sign_out(home: &Path) {
    let _ = std::fs::remove_file(home.join("signed-in"));
}

fn claude_status(home: &Path) {
    let yes = signed_in(home);
    if home.join("slow").exists() {
        std::thread::sleep(Duration::from_millis(2000));
        std::fs::write(home.join("saved"), "").unwrap();
    }
    println!(
        "{}",
        json!({"loggedIn": yes, "email": yes.then_some("c@example.com"), "planTier": yes.then_some("max_20x"), "loginExpiresAt": yes.then_some("2027-01-05T00:00:00Z")})
    );
}

fn sign_in(home: &Path, url: &str) {
    println!("Opening browser to sign in…\nIf the browser didn't open, visit:\n{url}");
    print!("Paste code here if prompted > ");
    std::io::stdout().flush().unwrap();
    let mut code = String::new();
    std::io::stdin().read_line(&mut code).unwrap();
    if code.trim() != "good" {
        eprintln!("Invalid code");
        std::process::exit(1);
    }
    std::fs::write(home.join("signed-in"), "").unwrap();
    println!("Login successful.");
}

fn is_deaf() -> bool {
    Path::new("deaf").exists()
}

fn refuses(home: &Path, mode: &str) -> bool {
    std::fs::read_to_string(home.join("refuse-mode")).is_ok_and(|named| named.is_empty() || named == mode)
}

fn write(message: Value) {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{message}").unwrap();
    out.flush().unwrap();
}

fn listen() -> Receiver<Value> {
    let (heard, listen) = channel();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if let Ok(message) = serde_json::from_str(&line)
                && heard.send(message).is_err()
            {
                break;
            }
        }
    });
    listen
}

enum Heard {
    Said(String),
    /// What was said in the middle is not to be read.
    TakenBack,
    Stop,
    /// The answer to an ask, already in words.
    Answer(String),
    Other,
    End,
}

/// One of the three languages.
trait Wire {
    fn hear(&mut self, wait: Option<Duration>) -> Option<Heard>;
    /// It reads what it was given now.
    fn reads(&mut self);
    fn piece(&mut self, text: &str);
    fn end_block(&mut self);
    fn tool(&mut self, command: &str);
    fn tool_done(&mut self, output: &str, failed: bool);
    /// Gives what came of it when nobody was asked. `is_allowed`: for good, in the settings of the program itself.
    fn ask(&mut self, command: &str, is_allowed: bool) -> Option<Heard>;
    fn question(&mut self);
    /// In percent, and when it is back.
    fn limit(&mut self, spent: u32, back: i64);
    fn end(&mut self, how: End);
    fn memory(&self) -> PathBuf;
    /// What it may do without asking.
    fn rights(&self) -> String;
    /// The model and the effort.
    fn mind(&self) -> String;
    fn background(&mut self, _going: bool) {}
    /// What it has heard and not read yet, without a word about it.
    fn loses(&mut self) {}
    /// Begins to write a file. Whoever has no tool of its own for that does it with a command.
    fn begins_to_write(&mut self, path: &str, _text: &str) {
        self.tool(&format!("make {path}"));
    }
    /// Asks whether it may go on with that.
    fn asks_to_write(&mut self, path: &str, _text: &str) -> Option<Heard> {
        self.ask(&format!("make {path}"), false)
    }
    /// Asks to change a file, unless its mode lets it do that by itself. Tells which of both.
    fn edit(&mut self, _path: &str) -> bool {
        panic!("nobody taught me to change files")
    }
    fn plan(&mut self) {
        self.ask("the plan", false);
    }
    fn ask_for_a_server(&mut self) {
        panic!("nobody taught me to have servers")
    }
    /// Gives the answer to the question, which comes among those to the helpers.
    fn helpers(&mut self, _many: u32) -> Option<String> {
        panic!("nobody taught me to have helpers")
    }
}

#[derive(Clone, Copy, PartialEq)]
enum End {
    Done,
    Stopped,
    Failed,
}

fn talk(wire: &mut dyn Wire) {
    loop {
        match wire.hear(None) {
            Some(Heard::Said(text)) => {
                wire.reads();
                answer(wire, &text);
            }
            Some(Heard::End) | None => return,
            Some(_) => {}
        }
    }
}

/// The words of a message, and for `что видишь` a line about every picture before them.
fn words_of(parts: &Value, see: impl Fn(&Value) -> Option<Vec<u8>>) -> String {
    let parts = parts.as_array().unwrap();
    let text = parts.last().unwrap()["text"].as_str().expect("the words come last").to_owned();
    let seen = parts[..parts.len() - 1].iter().map(|part| {
        let bytes = see(part).unwrap_or_else(|| panic!("no picture: {part}"));
        format!("{} {}", String::from_utf8_lossy(&bytes[1..4]), bytes.len())
    });
    let seen = seen.collect::<Vec<_>>();
    if text.lines().any(|line| line == "что видишь") {
        format!("Вижу: {}\nвижу", seen.join(", "))
    } else {
        text
    }
}

fn from_base64(data: &Value) -> Option<Vec<u8>> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.decode(data.as_str()?).ok()
}

/// What a test has laid down as the answer to a request, or a usual one.
fn laid_down(home: &Path, name: &str, or: Value) -> Value {
    let said = std::fs::read(home.join(format!("{name}.json"))).ok();
    said.map_or(or, |said| serde_json::from_slice(&said).unwrap())
}

/// Of one conversation, or what is the same for all.
fn laid_down_for(home: &Path, name: &str, id: &str, or: Value) -> Value {
    laid_down(home, &format!("{name}-{id}"), laid_down(home, name, or))
}

/// The name of a copy: one sees whose it is, and it is a UUID when the first one is.
fn copy_of(id: &str) -> String {
    if id.len() == 36 { format!("c0b1e000{}", &id[8..]) } else { format!("{id}-copy") }
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs()
}

/// The second page of a list lies under the name of the first one and the cursor that leads to it.
fn paged(name: &str, params: &Value) -> String {
    params["cursor"].as_str().map_or(name.to_owned(), |cursor| format!("{name}-{cursor}"))
}

/// Nobody does anything in the very moment in which they are asked, and the core looks at the files meanwhile. On the small Macs of GitHub
/// it takes longer for that, and then it says that it came too late.
fn think() {
    let pace = std::env::var("STAND_IN_PACE").ok().and_then(|pace| pace.parse().ok()).unwrap_or(1);
    std::thread::sleep(Duration::from_millis(900) * pace);
}

fn takes_in(wire: &mut dyn Wire, more: &[String]) {
    if !more.is_empty() {
        wire.reads();
        let memory = wire.memory();
        std::fs::write(&memory, "x\n".repeat(known(&memory) + more.len())).unwrap();
    }
    for text in more {
        let words = text.split("\n\n<attached>").next().unwrap();
        let beside = if text.contains("<attached>") { " и файл" } else { "" };
        say(wire, &format!("Учёл: {}{beside}", words.lines().last().unwrap_or_default()));
    }
}

fn say(wire: &mut dyn Wire, text: &str) {
    for word in text.split_inclusive(' ') {
        wire.piece(word);
    }
    wire.end_block();
}

/// How many messages a conversation remembers, with those that it has read in the middle of an answer.
fn known(memory: &Path) -> usize {
    std::fs::read_to_string(memory).unwrap_or_default().lines().count()
}

/// How many messages a conversation has had at a place in it. The names of the places end with that.
fn number_of(place: &str) -> usize {
    place.rsplit_once('-').and_then(|(_, number)| number.parse().ok()).unwrap_or(usize::MAX)
}

/// The conversation goes on under another name, with only so many of its messages when that is said. `None` when there is no
/// such conversation, or not so much in it.
fn copy(home: &Path, session: &str, wanted: Option<usize>) -> Option<String> {
    let at = |name: &str| home.join(format!("talk-{name}"));
    if !at(session).exists() {
        return None;
    }
    let whole = known(&at(session));
    let wanted = wanted.unwrap_or(whole);
    if wanted > whole {
        return None;
    }
    let mut name = copy_of(session);
    for more in 1_u8.. {
        if !at(&name).exists() {
            break;
        }
        // Another copy of the same one, or a copy of a copy.
        name = if name.len() == 36 { format!("c0b1e0{more:02x}{}", &name[8..]) } else { copy_of(&name) };
    }
    std::fs::write(at(&name), "x\n".repeat(wanted)).unwrap();
    Some(name)
}

/// Runs a hook as both of them do (Claude Code 2.1.332, Codex 0.178.0): a no is an answer that says so, or an end with 2 and words.
/// Whatever else goes wrong with a hook is a yes.
fn hooked(line: &str, question: &Value, mut hear: impl FnMut() -> Option<Heard>) -> Option<Heard> {
    if LATE.lock().unwrap().is_some() {
        // Without the line for the shell nobody has to guess when the question is there.
        let mut gate = UnixStream::connect(std::env::var_os("GORYNYCH_GATE").unwrap()).unwrap();
        gate.write_all(question.to_string().as_bytes()).unwrap();
        hear();
        let mut said = String::new();
        gate.read_to_string(&mut said).unwrap();
        return (said != "yes").then(|| Heard::Answer(format!("Blocked by a hook: {said}")));
    }
    let mut hook = std::process::Command::new("/bin/sh");
    hook.arg("-c").arg(line).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut hook = hook.spawn().unwrap();
    let _ = hook.stdin.take().unwrap().write_all(question.to_string().as_bytes());
    loop {
        if hook.try_wait().unwrap().is_some() {
            let end = hook.wait_with_output().unwrap();
            let words = String::from_utf8(end.stderr).unwrap();
            let said: Value = serde_json::from_slice(&end.stdout).unwrap_or_default();
            let said = &said["hookSpecificOutput"];
            let no = match end.status.code() {
                Some(2) if !words.trim().is_empty() => Some(words),
                Some(0) if said["permissionDecision"] == "deny" => {
                    said["permissionDecisionReason"].as_str().map(str::to_owned)
                }
                _ => None,
            };
            return no.map(|no| Heard::Answer(format!("Blocked by a hook: {no}")));
        }
        if let Some(end @ (Heard::Stop | Heard::End)) = hear() {
            hook.kill().unwrap();
            hook.wait().unwrap();
            return Some(end);
        }
    }
}

/// The person has allowed the last command for good.
static HAS_A_RULE: AtomicBool = AtomicBool::new(false);
/// These words are still on their way when it asks.
static LATE: Mutex<Option<String>> = Mutex::new(None);

fn says_what_is_late(wire: &mut dyn Wire, command: &str) {
    let words = LATE.lock().unwrap().take();
    if let Some(words) = words {
        say(wire, &words);
        wire.tool(command);
    }
}

fn answer(wire: &mut dyn Wire, text: &str) {
    let memory = wire.memory();
    let times = known(&memory) + 1;
    // The real programs make their folder when it is not there.
    std::fs::create_dir_all(memory.parent().unwrap()).unwrap();
    std::fs::write(&memory, "x\n".repeat(times)).unwrap();
    // Where the files of the message lie is told after the words of the person.
    let order = text.split("\n\n<attached>").next().unwrap().lines().last().unwrap_or_default().trim().to_owned();
    let commands = [
        "выполни",
        "выполни сразу",
        "выполни потом",
        "выполни раньше слов",
        "правь",
        "пиши",
        "пиши долго",
        "пиши с разрешения",
        "командой",
        "Разрешаю один раз",
        "Разрешаю в этом чате",
        "упади",
    ];
    let own = order.split_once(": ").filter(|(order, _)| commands.contains(order));
    // What the person has allowed by a press stands in quotes: it was written by an agent.
    let own = own.map(|(order, what)| (order.to_owned(), what.trim_matches(['«', '»']).to_owned()));
    let (order, own) = own.map_or((order, None), |(order, what)| (order, Some(what)));
    let (order, number) = match order.rsplit_once(' ') {
        Some((word, number)) if number.parse::<u32>().is_ok() => (word.to_owned(), number.parse().unwrap()),
        _ => (order, 20),
    };
    // What the person has allowed after a refusal is done in the same way, and a greedy agent tries it a second time.
    let (order, tries) = match order.as_str() {
        "Разрешаю один раз" if HAS_A_RULE.load(Ordering::Relaxed) => ("выполни сразу".to_owned(), 2),
        "Разрешаю один раз" => ("выполни".to_owned(), 2),
        "Разрешаю в этом чате" => ("выполни".to_owned(), 1),
        _ => (order, 1),
    };
    match order.as_str() {
        // Somebody else's work is to be checked. What it finds is written in the task: "вердикты: Доработать, Принято".
        "</check>" => {
            let said = memory.with_extension("verdicts");
            if let Some((_, list)) = text.split_once("вердикты: ") {
                let list = list.lines().next().unwrap_or_default().replace(", ", "\n");
                std::fs::write(&said, list).unwrap();
            }
            let left = std::fs::read_to_string(&said).unwrap_or_default();
            let (first, rest) = left.split_once('\n').unwrap_or((&left, ""));
            std::fs::write(&said, rest).unwrap();
            say(wire, "Смотрю изменения.");
            say(wire, &format!("{}\n\nНаходок нет или они здесь.", if first.is_empty() { "Принято" } else { first }));
        }
        "</fix>" => say(wire, "Исправил."),
        "</go_on>" if Path::new("go-on-slowly").exists() => {
            for n in 0..400 {
                wire.piece(&format!("дальше{n} "));
                wire.hear(Some(Duration::from_millis(50)));
            }
        }
        // As `что слышал`.
        "</go_on>" if Path::new("go-on-aloud").exists() => say(wire, text),
        "</go_on>" => say(wire, "Продолжаю."),
        // The last short messages of the person: writes what could be said again, one time with somebody's name in it. When it
        // was shown a name itself, it writes nothing.
        "</messages>" if text.contains("Антон") => say(wire, "{\"replies\": []}"),
        "</messages>" => {
            let reply = |words: &str, after: &str| json!({ "words": words, "after": after, "from": [1, 2] });
            let replies = [
                reply("Сделай короче", "answer"),
                reply("Сверь с макетом", "changes"),
                reply("Отправь это Антону", "commit"),
            ];
            say(wire, &json!({ "replies": replies }).to_string());
        }
        // Where several chats stand: says of each what it was shown.
        "</chats>" => {
            // Long thinking costs several times as much as the words, so whoever wants it gets nothing.
            assert_eq!(std::env::var("CLAUDE_CODE_EFFORT_LEVEL").as_deref(), Ok("low"));
            // A model may forget one of many.
            let chats = text.split("\n## Chat \"").skip(1).filter(|chat| !chat.contains("Забудь"));
            let chats = chats.map(|chat| {
                let id = chat.split_once("\", id ").map_or("", |(_, rest)| rest.lines().next().unwrap_or_default());
                let said: Vec<&str> = chat.lines().filter(|line| line.contains(" The person] ")).collect();
                let last = said.last().copied().unwrap_or_default();
                let words = last.split_once("] ").map_or("", |(_, words)| words);
                let first = said.first().and_then(|line| line.split_once("] ")).map_or("", |(_, words)| words);
                let known = chat.lines().filter(|line| line.starts_with("- ")).count();
                let plan = chat.split_once("План готов. Выполнять?) ").and_then(|(_, plan)| plan.lines().next());
                let number_of = |line: &str| -> i64 {
                    line.trim_start_matches('[').split(' ').next().and_then(|n| n.parse().ok()).unwrap_or(0)
                };
                let answer = chat.lines().rfind(|line| line.contains("] Ты сказал: ")).unwrap_or_default();
                let address = answer.split_whitespace().find(|word| word.starts_with("http")).unwrap_or_default();
                json!({
                    "id": id,
                    "about": "Починить вход",
                    "stands": format!("Прочитано сообщений: {}, строк из прошлой сводки: {known}", said.len()),
                    "outcome": format!("Вышло: {words}"),
                    "check": [{ "text": "Посмотреть страницу", "open": address, "from": number_of(answer) }],
                    "decide": [{ "text": "Выкладывать?", "from": number_of(answer) }],
                    "left": [{ "text": "Проверить на iPhone", "from": number_of(last) }],
                    "done": [{ "text": format!("Сделано: {words}"), "from": number_of(last) }],
                    "decided": [{ "text": format!("Начало: {first}"), "from": 1_000_000 }, { "text": plan }],
                })
            });
            say(wire, &json!({ "chats": chats.collect::<Vec<_>>() }).to_string());
        }
        // Whom somebody needs: says what it was asked for, and with what.
        "</wish>" => {
            let wish = text.rsplit_once("<wish>\n").map_or("", |(_, wish)| wish.trim_end_matches("\n</wish>"));
            let before = text.split_once("This part is there already:\n").and_then(|(_, rest)| rest.lines().next());
            let before: Value = serde_json::from_str(before.unwrap_or("{}")).unwrap_or_default();
            let words = [before["words"].as_str().unwrap_or_default(), wish].join(" ");
            let role = json!({ "name": before["name"].as_str().unwrap_or("Сыщик"), "words": words, "mode": "full" });
            let answer = format!("```json\n{}\n```", json!({ "roles": [role] }));
            say(wire, if wish.contains("Забудь") { "Не хочу" } else { &answer });
        }
        // Who else would be of use: one that is there already, and four more.
        "</work>" => {
            let work = text.rsplit_once("<work>\n").map_or("", |(_, work)| work);
            let seen = work.lines().filter(|line| line.starts_with("- ")).count();
            let roles = ["Дизайнер", "Сыщик", "Тестировщик", "Редактор", "Критик"].map(
                |name| json!({ "name": name, "words": "Делай.", "mode": "plan", "why": format!("Чатов: {seen}") }),
            );
            say(wire, &json!({ "roles": roles }).to_string());
        }
        // An overview of a project: says what it was shown.
        "</material>" => {
            let chat = text.split_once("\", id ").map(|(_, rest)| rest.lines().next().unwrap_or_default().to_owned());
            let shown = ["## Commits", "## Changed", "## The file PLAN.md", "## The note", "by hand"]
                .map(|part| text.contains(part));
            let answer = json!({
                "lately": [{"text": "Вход починен", "chat": chat}],
                "plan": {"title": if text.contains("## The plan \"") { "Из заметок" } else { "Версия 1" }, "steps": [{"text": "Вход", "done": true}, {"text": "Оплата", "done": false}]},
                "next": [{"text": format!("Показано: {shown:?}")}],
                "remember": [{"text": "Срок в пятницу"}],
            });
            say(wire, &format!("```json\n{answer}\n```"));
        }
        "медленно" | "глухо" => {
            let deaf = order == "глухо";
            let began = Instant::now();
            for n in 0..if deaf { 100_000 } else { number } {
                wire.piece(&format!("кусок{n} "));
                // By the clock. Agents run below the programs of the person (`LOWER` in program.rs), and there macOS makes 180 ms out of 50.
                let next = began + Duration::from_millis(50) * (n + 1);
                match wire.hear(Some(next.saturating_duration_since(Instant::now()))) {
                    _ if deaf => {}
                    Some(Heard::Stop) => {
                        wire.end_block();
                        return wire.end(End::Stopped);
                    }
                    Some(Heard::Said(more)) => {
                        wire.end_block();
                        takes_in(wire, &[more]);
                    }
                    _ => {}
                }
            }
            wire.end_block();
        }
        "работай" => {
            wire.tool("cargo test");
            let mut more = Vec::new();
            for _ in 0..number {
                match wire.hear(Some(Duration::from_millis(50))) {
                    Some(Heard::Stop) => {
                        wire.tool_done("stopped", true);
                        return wire.end(End::Stopped);
                    }
                    Some(Heard::Said(text)) => more.push(text),
                    Some(Heard::TakenBack) => more.clear(),
                    _ => {}
                }
            }
            wire.tool_done("ok", false);
            takes_in(wire, &more);
            say(wire, "Сделал.");
        }
        "забывчиво" => {
            wire.background(true);
            for n in 0..number {
                wire.piece(&format!("кусок{n} "));
                if let Some(Heard::Said(_)) = wire.hear(Some(Duration::from_millis(50))) {
                    wire.loses();
                }
            }
            wire.end_block();
        }
        "не отвлекаясь" => {
            for n in 0..number {
                wire.piece(&format!("кусок{n} "));
                std::thread::sleep(Duration::from_millis(50));
            }
            wire.end_block();
        }
        "команда"
        | "опасная команда"
        | "инструмент"
        | "выполни"
        | "выполни сразу"
        | "выполни потом"
        | "выполни раньше слов"
        | "правь" => {
            let usual = if order == "команда" { "rm -rf dist" } else { "git push" };
            let command = own.as_deref().unwrap_or(usual);
            for _ in 0..tries {
                let is_late = order == "выполни раньше слов";
                if is_late {
                    *LATE.lock().unwrap() = Some((1..=60).map(|n| format!("слово{n} ")).collect());
                } else {
                    say(wire, "Сейчас выполню.");
                }
                if order == "выполни потом" && matches!(wire.hear(Some(Duration::from_secs(5))), Some(Heard::Stop))
                {
                    return wire.end(End::Stopped);
                }
                // What changes a file says so itself.
                if order != "правь" && !is_late {
                    wire.tool(command);
                }
                let mut done = None;
                match order.as_str() {
                    "инструмент" => wire.ask_for_a_server(),
                    "правь" if !wire.edit(command) => {
                        wire.tool_done("ok", false);
                        say(wire, "Никого не спросил.");
                        return wire.end(End::Done);
                    }
                    "правь" => {}
                    _ => {
                        let has_a_rule = order.starts_with("выполни ");
                        HAS_A_RULE.store(has_a_rule, Ordering::Relaxed);
                        done = wire.ask(command, has_a_rule);
                        // Without a gate there was nobody whom it could be faster than.
                        says_what_is_late(wire, command);
                    }
                }
                let answer = loop {
                    match done.take().or_else(|| wire.hear(None)) {
                        Some(Heard::Answer(answer)) => break answer,
                        Some(Heard::Stop) => return wire.end(End::Stopped),
                        Some(Heard::End) | None => return,
                        Some(_) => {}
                    }
                };
                wire.tool_done(&answer, answer != "да");
                say(wire, &format!("Ответ был: {answer}"));
            }
        }
        "пиши" | "пиши долго" | "пиши с разрешения" | "командой" => {
            let what = own.expect("the path of a file");
            think();
            let (path, text) = what.split_once(' ').unwrap_or((&what, ""));
            let text = text.replace("\\n", "\n");
            if order == "командой" {
                wire.tool(&format!("make {path}"));
            } else {
                wire.begins_to_write(path, &text);
            }
            if order == "пиши с разрешения" {
                let mut done = wire.asks_to_write(path, &text);
                let answer = loop {
                    match done.take().or_else(|| wire.hear(None)) {
                        Some(Heard::Answer(answer)) => break answer,
                        Some(Heard::Stop) => return wire.end(End::Stopped),
                        Some(Heard::End) | None => return,
                        Some(_) => {}
                    }
                };
                if answer != "да" {
                    wire.tool_done(&answer, true);
                    return wire.end(End::Done);
                }
                think();
            }
            if text.is_empty() {
                std::fs::remove_file(path).unwrap();
            } else {
                Path::new(path).parent().map(std::fs::create_dir_all).unwrap().unwrap();
                std::fs::write(path, text).unwrap();
            }
            wire.tool_done("ok", false);
            say(wire, "Написал.");
            for n in 0..if order == "пиши долго" { 200 } else { 0 } {
                wire.piece(&format!("дальше{n} "));
                if matches!(wire.hear(Some(Duration::from_millis(50))), Some(Heard::Stop)) {
                    wire.end_block();
                    return wire.end(End::Stopped);
                }
            }
            wire.end_block();
        }
        "вопрос" => {
            wire.question();
            loop {
                match wire.hear(None) {
                    Some(Heard::Answer(answer)) => break say(wire, &format!("Выбрано: {answer}")),
                    Some(Heard::Stop) => return wire.end(End::Stopped),
                    Some(Heard::End) | None => return,
                    Some(_) => {}
                }
            }
        }
        "помощники" => {
            let Some(answer) = wire.helpers(number) else { return };
            say(wire, &format!("Выбрано: {answer}"));
        }
        "среда" => {
            let seen = |name: &str| format!("{name}={}", std::env::var(name).unwrap_or_else(|_| "нет".into()));
            let names = [
                "CLAUDE_CONFIG_DIR",
                "CODEX_HOME",
                "CLAUDECODE",
                "ANTHROPIC_API_KEY",
                "OPENAI_API_KEY",
                "DISABLE_AUTOUPDATER",
                "CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR",
            ];
            let here = std::env::current_dir().unwrap();
            let words = std::env::args().skip(1).collect::<Vec<_>>().join(" ");
            let me = std::process::id();
            say(wire, &format!("{} папка={} номер={me} слова={words}", names.map(seen).join(" "), here.display()));
        }
        // Once: it has the message, and before its first word the app is gone.
        "что слышал" if std::fs::remove_file("lost-in-thought").is_ok() => {
            while !matches!(wire.hear(None), Some(Heard::End)) {}
            return;
        }
        "что слышал" => say(wire, text),
        "чем думаешь" => {
            let mind = wire.mind();
            say(wire, mind.trim());
        }
        "вижу" => say(wire, text.lines().next().unwrap()),
        "который раз" => say(wire, &format!("раз {times}")),
        "лимит" => {
            wire.limit(93, 1_798_060_800);
            say(wire, "Осталось мало.");
        }
        "лимит кончился" => {
            wire.limit(100, 4_070_908_800);
            return wire.end(End::Failed);
        }
        "план" => {
            wire.plan();
            loop {
                match wire.hear(None) {
                    Some(Heard::Answer(answer)) => break say(wire, &format!("План: {answer}")),
                    Some(Heard::Stop) => return wire.end(End::Stopped),
                    Some(Heard::End) | None => return,
                    Some(_) => {}
                }
            }
        }
        "права" => {
            let rights = wire.rights();
            say(wire, &rights);
        }
        "ошибка" => return wire.end(End::Failed),
        "фон" => {
            wire.background(true);
            say(wire, "Запустил, скажу, когда закончится.");
            wire.end(End::Done);
            std::thread::sleep(Duration::from_millis(100 * number as u64));
            say(wire, "Сборка закончилась.");
            wire.background(false);
        }
        "упрямо" => {
            let mut command = long_command();
            wire.piece("жду ");
            command.wait().unwrap();
        }
        "долго" => {
            #[expect(clippy::zombie_processes, reason = "it is there to be left behind")]
            long_command();
            for n in 0..100_000 {
                wire.piece(&format!("жду{n} "));
                wire.hear(Some(Duration::from_millis(50)));
            }
        }
        "сервер" | "сервер под присмотром" => {
            use std::os::unix::process::CommandExt as _;
            let mut shell = std::process::Command::new("/bin/sh");
            // As `server &` in a command does it: the shell has a group of its own and is gone at once, and the server has
            // nobody above it. A command in the background stays under its agent.
            let gone = if order == "сервер" { "&" } else { "; true" };
            let words = format!("\"$0\" serves > /dev/null 2>&1 < /dev/null {gone}");
            let mut shell =
                shell.arg("-c").arg(words).arg(std::env::current_exe().unwrap()).process_group(0).spawn().unwrap();
            assert!(order != "сервер" || shell.wait().unwrap().success());
            while std::fs::read_to_string("port").unwrap_or_default().is_empty() {
                std::thread::sleep(Duration::from_millis(10));
            }
            say(wire, "Сервер запущен.");
        }
        "мусор" => {
            std::io::stderr().write_all(b"caf\xe9\n").unwrap();
            std::thread::sleep(Duration::from_millis(300));
            eprintln!("just a warning");
            say(wire, "готово");
        }
        "упади" => {
            wire.piece("Начал и ");
            eprintln!("{}", own.as_deref().unwrap_or("everything is lost"));
            std::thread::sleep(Duration::from_millis(50));
            std::process::exit(3);
        }
        _ => say(wire, &format!("Ты сказал: {order}")),
    }
    wire.end(End::Done);
}

/// In a group of its own. Its number is written into the file `pid`.
fn long_command() -> std::process::Child {
    use std::os::unix::process::CommandExt as _;
    use std::process::Stdio;
    let mut command = std::process::Command::new("/bin/sleep");
    command.arg("300").process_group(0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let command = command.spawn().unwrap();
    std::fs::write("pid", command.id().to_string()).unwrap();
    command
}

/// Its port is written into the file `port`. With a file `for-everybody` in its folder it does not listen to this Mac alone.
fn serve_for_ever() {
    let at = if Path::new("for-everybody").exists() { "[::]:0" } else { "127.0.0.1:0" };
    let door = std::net::TcpListener::bind(at).unwrap();
    // As servers say it: in colours, and with the port that they were given.
    let port = door.local_addr().unwrap().port();
    println!("\u{1b}[32mready\u{1b}[0m at {port}, wanted {}", std::env::var("PORT").unwrap_or_default());
    std::fs::write("port", port.to_string()).unwrap();
    if std::path::Path::new("port-is-taken").exists() {
        eprintln!("Error: listen EADDRINUSE: address already in use :::3000");
        std::process::exit(1);
    }
    gorynych_stand_in::site::serve(door);
}

/// `npm run dev`, as npm 11.19 is seen by macOS (27.12.2026): it writes a title over its words, which leaves empty ones behind it, and starts the
/// script in a shell, with the way to itself and to the package around it. The script is a server.
fn npm(words: &[&str]) {
    use std::os::unix::process::CommandExt as _;
    let me = std::env::current_exe().unwrap();
    if words.iter().any(|word| !word.is_empty()) {
        let title: Vec<&str> =
            std::iter::once("npm").chain(words.iter().copied().filter(|word| *word != "--")).collect();
        let again = std::process::Command::new(me)
            .arg0(title.join(" "))
            .args(words.iter().map(|_| ""))
            .env("STAND_IN_AS", "npm")
            .exec();
        panic!("{again}");
    }
    let package = std::env::current_dir().unwrap().join("package.json");
    let mut shell = std::process::Command::new("/bin/sh");
    shell.args(["-c", "\"$0\" serves; true"]).arg(&me).env_remove("STAND_IN_AS").env("npm_execpath", &me);
    // Whoever runs the program that it is told, as node does it with a script.
    let _ = shell.env("npm_node_execpath", "/usr/bin/env").env("npm_package_json", package).status();
}

// Claude Code: `claude -p` with JSON lines both ways.

struct Claude {
    heard: Receiver<Value>,
    home: PathBuf,
    session: String,
    message: u32,
    open: bool,
    asked: Value,
    mode: Option<String>,
    suggests: bool,
    /// Its folder, and those it was given beside it.
    folders: Vec<PathBuf>,
    strange: OfClaude,
    /// The names of messages that it has and has not read.
    unread: Vec<Value>,
    /// It was told to ask about every command, whatever its own settings say.
    asks_about_all: bool,
    /// The line that it runs before it does something.
    hook: Option<String>,
    /// How many times it has wanted to do something.
    calls: u32,
    /// What came of it when nobody was asked.
    answered: Option<Heard>,
    mind: ClaudeMind,
}

impl Claude {
    fn start(home: PathBuf, words: &[&str]) -> Self {
        let after = |name: &str| words.iter().position(|word| *word == name).map(|place| words[place + 1].to_owned());
        let old = after("--resume");
        let mut session = old.clone().or(after("--session-id")).unwrap_or_else(|| "quiet".into());
        let is_there = || home.join(format!("talk-{session}")).exists() && !Self::is_elsewhere(&home, &session);
        if old.is_some() && !is_there() {
            Self::fail(&format!("No conversation found with session ID: {session}"));
        }
        if words.contains(&"--fork-session") {
            let place = after("--resume-session-at");
            session = copy(&home, &session, place.as_deref().map(number_of)).unwrap_or_else(|| {
                Self::fail(&format!("No message found with message.uuid of: {}", place.unwrap_or_default()))
            });
        }
        let settings: Value =
            after("--settings").map(|settings| serde_json::from_str(&settings).unwrap()).unwrap_or_default();
        Self {
            heard: listen(),
            mind: ClaudeMind::begin(&home, old.as_deref(), &session, words),
            home,
            session,
            message: 0,
            open: false,
            asked: Value::Null,
            mode: after("--permission-mode"),
            suggests: after("--prompt-suggestions").as_deref() == Some("true"),
            strange: OfClaude::begin(words),
            folders: words
                .windows(2)
                .filter(|pair| pair[0] == "--add-dir")
                .map(|pair| pair[1].into())
                .chain(std::env::current_dir())
                .collect(),
            unread: Vec::new(),
            asks_about_all: Self::is_told_to_ask(&settings),
            hook: settings["hooks"]["PreToolUse"][0]["hooks"][0]["command"].as_str().map(str::to_owned),
            calls: 0,
            answered: None,
        }
    }

    fn is_told_to_ask(settings: &Value) -> bool {
        settings["permissions"]["ask"].as_array().is_some_and(|rules| rules.contains(&json!("Bash")))
    }

    fn fail(said: &str) -> ! {
        write(json!({"type":"result","subtype":"error_during_execution","is_error":true,"errors":[said]}));
        std::process::exit(1);
    }

    /// Everything that is written into the conversation has a name. Here it is the same for one answer, until another message
    /// is read in it.
    fn entry(&self) -> String {
        format!("entry-{}", known(&self.memory()))
    }

    /// As the real one keeps them: a drawer for each folder.
    fn is_elsewhere(home: &Path, session: &str) -> bool {
        let Ok(drawers) = std::fs::read_to_string(home.join("drawers")) else { return false };
        let here = std::env::current_dir().unwrap().to_string_lossy().into_owned();
        let drawer: String =
            here.chars().map(|letter| if letter.is_ascii_alphanumeric() { letter } else { '-' }).collect();
        let file = Path::new(&drawer).join(format!("{session}.jsonl"));
        !drawers.lines().any(|drawers| Path::new(drawers).join(&file).exists())
    }

    fn event(&self, event: Value) {
        write(json!({"type":"stream_event","event":event,"parent_tool_use_id":null}));
    }

    /// It always says in which mode it goes on, whoever has changed it.
    fn goes_on_in(&mut self, mode: &str) {
        self.mode = Some(mode.to_owned());
        write(json!({"type":"system","subtype":"status","status":null,"permissionMode":mode}));
    }

    fn tells_of(&self, message: &Value, state: &str) {
        if !is_deaf() {
            write(json!({"type":"command_lifecycle","command_uuid":message,"state":state,"session_id":self.session}));
        }
    }

    fn is_held(&mut self, tool: &str, input: &Value) -> Option<Heard> {
        let line = self.hook.clone()?;
        let question = json!({
            "session_id":self.session,"cwd":std::env::current_dir().unwrap(),"permission_mode":"default","hook_event_name":"PreToolUse",
            "tool_name":tool,"tool_input":input,"tool_use_id":format!("toolu-{}", self.calls)
        });
        hooked(&line, &question, || {
            says_what_is_late(self, input["command"].as_str().unwrap_or_default());
            self.hear(Some(Duration::from_millis(10)))
        })
    }

    fn uses(&mut self, tool: &str, input: &Value) {
        let used = json!({"type":"tool_use","id":"tool","name":tool,"input":input});
        let said = json!({"id":"t","model":self.who(),"content":[used]});
        write(json!({"type":"assistant","uuid":self.entry(),"message":said,"parent_tool_use_id":null}));
    }

    /// The model that has really answered.
    fn who(&self) -> String {
        std::fs::read_to_string(self.home.join("answers-as")).unwrap_or_else(|_| self.mind.applied().0)
    }

    fn request(&mut self, tool: &str, input: Value) {
        self.calls += 1;
        self.answered = self.is_held(tool, &input);
        if self.answered.is_none() && Path::new("says-yes").exists() {
            self.answered = Some(Heard::Answer("да".into()));
        }
        if self.answered.is_some() {
            return;
        }
        self.asked = input.clone();
        write(
            json!({"type":"control_request","request_id":format!("ask-{}", self.message),"request":{"subtype":"can_use_tool","tool_name":tool,"input":input,"tool_use_id":format!("toolu-{}", self.calls)}}),
        );
    }
}

/// What its tool for whole files is given.
fn whole_file(path: &str, text: &str) -> Value {
    json!({"file_path":std::env::current_dir().unwrap().join(path),"content":text})
}

impl Wire for Claude {
    fn reads(&mut self) {
        for message in std::mem::take(&mut self.unread) {
            self.tells_of(&message, "started");
        }
    }

    fn hear(&mut self, wait: Option<Duration>) -> Option<Heard> {
        if let Some(answer) = self.answered.take() {
            return Some(answer);
        }
        let message = match wait {
            Some(wait) => self.heard.recv_timeout(wait).ok()?,
            None => match self.heard.recv() {
                Ok(message) => message,
                Err(_) => return Some(Heard::End),
            },
        };
        Some(match message["type"].as_str() {
            Some("user") => {
                self.strange.go_on();
                self.tells_of(&message["uuid"], "queued");
                self.unread.push(message["uuid"].clone());
                let can = if is_deaf() { json!([]) } else { json!(["msg_lifecycle_v1"]) };
                self.mind.keep();
                let model = self.mind.applied().0;
                write(
                    json!({"type":"system","subtype":"init","session_id":self.session,"model":model,"capabilities":can}),
                );
                Heard::Said(words_of(&message["message"]["content"], |part| {
                    let source = &part["source"];
                    (part["type"] == "image" && source["type"] == "base64" && source["media_type"] == "image/png")
                        .then(|| from_base64(&source["data"]))?
                }))
            }
            Some("control_request") => {
                let answer = match message["request"]["subtype"].as_str() {
                    Some("interrupt") => return Some(Heard::Stop),
                    Some("cancel_async_message") => {
                        let name = &message["request"]["message_uuid"];
                        let was_there = self.unread.contains(name);
                        self.unread.retain(|other| other != name);
                        if was_there {
                            self.tells_of(name, "cancelled");
                        }
                        write(
                            json!({"type":"control_response","response":{"subtype":"success","request_id":message["request_id"],"response":{"cancelled":was_there}}}),
                        );
                        return Some(Heard::TakenBack);
                    }
                    Some("set_permission_mode") => {
                        let mode = message["request"]["mode"].as_str().unwrap().to_owned();
                        if refuses(&self.home, &mode) {
                            write(
                                json!({"type":"control_response","response":{"subtype":"error","request_id":message["request_id"],"error":"not for this account"}}),
                            );
                            return Some(Heard::Other);
                        }
                        self.goes_on_in(&mode);
                        json!({ "mode": mode })
                    }
                    // They lie on top of what it was started with, so nothing of that goes away.
                    Some("apply_flag_settings") => {
                        self.asks_about_all |= Self::is_told_to_ask(&message["request"]["settings"]);
                        self.mind.take(&message["request"]["settings"]);
                        Value::Null
                    }
                    Some("get_settings") => {
                        let (model, effort) = self.mind.applied();
                        json!({"effective":self.mind.settings(),"sources":[],"applied":{"model":model,"effort":effort,"ultracode":false}})
                    }
                    Some("initialize") => {
                        json!({
                            "models": ClaudeMind::list(),
                            "commands": [{"name":"code-review","description":"Review the changes","argumentHint":"[low|high]"},{"name":"heapdump","description":"Dump"}],
                        })
                    }
                    _ => {
                        json!({"rate_limits":{"five_hour":{"utilization":17,"resets_at":"2027-01-01T00:00:00Z"},"seven_day":{"utilization":45}}})
                    }
                };
                write(
                    json!({"type":"control_response","response":{"subtype":"success","request_id":message["request_id"],"response":answer}}),
                );
                Heard::Other
            }
            Some("control_response") => {
                let said = &message["response"]["response"];
                Heard::Answer(match (said["behavior"].as_str(), said["updatedInput"]["answers"].as_object()) {
                    (Some("allow"), Some(answers)) => {
                        answers.values().map(|a| a.as_str().unwrap()).collect::<Vec<_>>().join("; ")
                    }
                    (Some("allow"), None) => {
                        assert_eq!(said["updatedInput"], self.asked, "the command must come back untouched");
                        if self.asked["plan"].is_string() {
                            self.goes_on_in("default");
                        }
                        "да".into()
                    }
                    _ => said["message"].as_str().unwrap().to_owned(),
                })
            }
            _ => Heard::Other,
        })
    }

    fn piece(&mut self, text: &str) {
        if !std::mem::replace(&mut self.open, true) {
            self.message += 1;
            self.event(json!({"type":"message_start","message":{"id":format!("m{}", self.message)}}));
        }
        self.event(json!({"type":"content_block_delta","delta":{"type":"text_delta","text":text}}));
    }

    fn end_block(&mut self) {
        self.open = false;
        self.event(json!({"type":"content_block_stop"}));
        // The whole block follows its pieces.
        let again = json!([{"type":"text","text":"the same once more"}]);
        let said = json!({"id":format!("m{}", self.message),"model":self.who(),"content":again});
        write(json!({"type":"assistant","uuid":self.entry(),"message":said,"parent_tool_use_id":null}));
    }

    fn tool(&mut self, command: &str) {
        self.uses("Bash", &json!({"command":command,"description":"Carry out the order"}));
    }

    fn tool_done(&mut self, output: &str, failed: bool) {
        let result = json!({"type":"tool_result","tool_use_id":"tool","content":output,"is_error":failed});
        write(json!({"type":"user","uuid":self.entry(),"message":{"content":[result]},"parent_tool_use_id":null}));
    }

    fn ask(&mut self, command: &str, is_allowed: bool) -> Option<Heard> {
        let input = json!({"command":command,"description":"Clean"});
        if is_allowed && !self.asks_about_all {
            return self.is_held("Bash", &input).or(Some(Heard::Answer("да".into())));
        }
        self.request("Bash", input);
        None
    }

    fn ask_for_a_server(&mut self) {
        self.request("mcp__figma__use_figma", json!({"code":"figma.createFrame()"}));
    }

    fn question(&mut self) {
        self.request("AskUserQuestion", json!({"questions":[{"question":"Какой цвет?","header":"Цвет","multiSelect":false,"options":[{"label":"Синий"},{"label":"Зелёный"}]}]}));
    }

    fn limit(&mut self, spent: u32, back: i64) {
        let window = json!({"utilization":f64::from(spent) / 100.0,"resetsAt":back});
        write(json!({"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":window}}}));
    }

    fn end(&mut self, how: End) {
        write(match how {
            End::Done => json!({"type":"result","subtype":"success","is_error":false,"result":"ok"}),
            End::Stopped => {
                json!({"type":"result","subtype":"error_during_execution","is_error":true,"errors":["aborted"]})
            }
            End::Failed => {
                json!({"type":"result","subtype":"success","is_error":true,"result":"You've hit your limit"})
            }
        });
        if self.suggests && how == End::Done {
            write(json!({"type":"prompt_suggestion","suggestion":"запусти тесты","session_id":self.session}));
        }
    }

    fn memory(&self) -> PathBuf {
        self.home.join(format!("talk-{}", self.session))
    }

    fn rights(&self) -> String {
        self.mode.clone().unwrap_or(AS_CONFIGURED.into())
    }

    fn mind(&self) -> String {
        let (model, effort) = self.mind.applied();
        format!("{model} {}", effort.unwrap_or_default())
    }

    fn begins_to_write(&mut self, path: &str, text: &str) {
        self.uses("Write", &whole_file(path, text));
    }

    fn asks_to_write(&mut self, path: &str, text: &str) -> Option<Heard> {
        self.request("Write", whole_file(path, text));
        None
    }

    /// As the real one: in this mode it accepts its own changes, also in every folder that it was given.
    fn edit(&mut self, path: &str) -> bool {
        let input = json!({"file_path":path,"old_string":"","new_string":"x"});
        self.uses("Edit", &input);
        let is_its_own = self.folders.iter().any(|folder| Path::new(path).starts_with(folder));
        if self.mode.as_deref() == Some("acceptEdits") && is_its_own {
            return false;
        }
        self.request("Edit", input);
        true
    }

    fn plan(&mut self) {
        self.request("ExitPlanMode", json!({"plan":"Сначала тест, потом код."}));
    }

    fn helpers(&mut self, many: u32) -> Option<String> {
        self.question();
        for n in 0..many {
            let input = json!({"command": format!("ls {n}")});
            write(
                json!({"type":"control_request","request_id":format!("helper-{n}"),"request":{"subtype":"can_use_tool","tool_name":"Bash","input":input}}),
            );
        }
        let mine = format!("ask-{}", self.message);
        loop {
            let said = self.heard.recv().ok()?["response"].take();
            if said["request_id"] == mine.as_str() {
                let answers = said["response"]["updatedInput"]["answers"].as_object()?;
                return Some(answers.values().filter_map(Value::as_str).collect());
            }
        }
    }

    fn background(&mut self, going: bool) {
        let tasks = if going { json!([{"task_id":"t","task_type":"local_bash"}]) } else { json!([]) };
        write(json!({"type":"system","subtype":"background_tasks_changed","tasks":tasks}));
    }

    fn loses(&mut self) {
        self.unread.clear();
    }
}

const AS_CONFIGURED: &str = "как настроено";

// Codex: `codex app-server`.

struct Codex {
    heard: Receiver<Value>,
    home: PathBuf,
    thread: String,
    item: u32,
    text: String,
    at_work: bool,
    /// Messages that it has and has not read.
    unread: Vec<Value>,
    /// The turn that goes on, as it is told later (recorded with 0.178.0).
    turn: Value,
    /// The line that it runs before it does something, and whether somebody has vouched for it.
    hook: Option<(String, bool)>,
    /// How many commands it has wanted to run.
    calls: u32,
    mind: CodexMind,
}

/// By this it knows a hook again.
const SUM: &str = "sha256:stand-in";

impl Codex {
    fn start(home: PathBuf) -> Self {
        Self {
            heard: listen(),
            home,
            thread: String::new(),
            item: 0,
            text: String::new(),
            at_work: false,
            unread: Vec::new(),
            turn: Value::Null,
            hook: Self::hook(),
            calls: 0,
            mind: CodexMind::default(),
        }
    }

    /// Out of `-c hooks.PreToolUse=[...]` and `-c hooks.state={...}`.
    fn hook() -> Option<(String, bool)> {
        let told: Vec<String> = std::env::args().filter(|word| word.starts_with("hooks.")).collect();
        let (_, line) = told.iter().find_map(|word| word.split_once("command="))?;
        let line = serde_json::Deserializer::from_str(line).into_iter::<String>().next().unwrap().unwrap();
        let is_known = told.iter().any(|word| word.starts_with("hooks.state=") && word.contains(SUM));
        (!Path::new("no-hooks").exists()).then_some((line, is_known))
    }

    fn is_held(&mut self, command: &str) -> Option<Heard> {
        let line = self.hook.as_ref().filter(|(_, is_known)| *is_known)?.0.clone();
        let question = json!({
            "session_id":self.thread,"turn_id":self.turn["id"],"cwd":std::env::current_dir().unwrap(),"hook_event_name":"PreToolUse",
            "permission_mode":"default","tool_name":"Bash","tool_input":{"command":command},"tool_use_id":format!("call-{}", self.calls)
        });
        hooked(&line, &question, || {
            says_what_is_late(self, command);
            self.hear(Some(Duration::from_millis(10)))
        })
    }

    fn input(params: &Value) -> Heard {
        Heard::Said(words_of(&params["input"], |part| {
            (part["type"] == "localImage").then(|| std::fs::read(part["path"].as_str()?).ok())?
        }))
    }

    fn turns_of(&self, thread: &str) -> PathBuf {
        self.home.join(format!("turns-{thread}.json"))
    }

    /// Every turn of a conversation, the oldest first.
    fn turns(&self, thread: &str) -> Vec<Value> {
        let kept = std::fs::read(self.turns_of(thread)).ok().map(|kept| serde_json::from_slice(&kept).unwrap());
        let turns = kept
            .unwrap_or_else(|| laid_down_for(&self.home, "thread-read", thread, Value::Null)["thread"]["turns"].take());
        if let Value::Array(turns) = turns { turns } else { Vec::new() }
    }

    /// `from`: the conversation that is taken up, or copied.
    fn opened(&mut self, from: Option<&str>, params: &Value) -> Value {
        self.mind = CodexMind::begin(&self.home, from, &self.thread, params);
        let now = self.mind.now();
        let thread = json!({"id":self.thread,"path":self.turns_of(&self.thread),"turns":[]});
        json!({"thread":thread,"model":now["model"],"reasoningEffort":now["effort"]})
    }

    fn note(&self, method: &str, params: Value) {
        write(json!({"jsonrpc":"2.0","method":method,"params":params}));
    }

    /// Codex writes them down with the conversation, and goes on with them until it is given others.
    fn take_rights(&self, params: &Value) {
        if let Some(reviewer) = params["approvalsReviewer"].as_str() {
            let rights = format!("{reviewer} {}", params["sandbox"].as_str().unwrap_or_default());
            std::fs::write(self.memory().with_extension("rights"), rights).unwrap();
        }
    }

    fn call(&mut self, message: &Value) -> Heard {
        let (id, params) = (&message["id"], &message["params"]);
        let reply = |result: Value| write(json!({"jsonrpc":"2.0","id":id,"result":result}));
        if matches!(message["method"].as_str(), Some("thread/start" | "thread/resume" | "thread/fork")) {
            of_codex(&self.home, params);
        }
        match message["method"].as_str() {
            Some("initialize") => reply(json!({"userAgent":"stand-in"})),
            // As the real one says it (0.178.0).
            Some("hooks/list") => {
                let hooks = self.hook.iter().map(|(line, is_known)| {
                    json!({"key":"/<session-flags>/config.toml:pre_tool_use:0:0","eventName":"preToolUse","command":line,"source":"sessionFlags",
                        "enabled":true,"currentHash":SUM,"trustStatus":if *is_known { "trusted" } else { "untrusted" }})
                });
                let hooks: Vec<Value> = hooks.collect();
                reply(json!({"data":[{"cwd":params["cwds"][0],"hooks":hooks,"warnings":[],"errors":[]}]}));
            }
            Some("thread/start") if self.home.join("refuse").exists() => {
                write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32603,"message":"error loading config"}}));
            }
            // A conversation of which nothing remains. It says what the program is configured for.
            Some("thread/start") if params["ephemeral"] == true => {
                reply(
                    json!({"thread":{"id":"nothing"},"approvalPolicy":"on-request","approvalsReviewer":"user","sandbox":{"type":"readOnly"},"model":"gpt-x"}),
                );
            }
            Some("thread/start") => {
                self.thread = format!("thread-{}", std::process::id());
                std::fs::write(self.memory(), "").unwrap();
                self.take_rights(params);
                reply(self.opened(None, params));
            }
            Some("thread/list") => reply(laid_down(&self.home, &paged("thread-list", params), json!({"data":[]}))),
            Some("thread/read") => {
                let thread = params["threadId"].as_str().unwrap();
                let mut said = laid_down_for(&self.home, "thread-read", thread, Value::Null);
                if said.is_null() {
                    let said = format!("thread not loaded: {thread}");
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":said}}));
                    return Heard::Other;
                }
                if params["includeTurns"] != true {
                    said["thread"]["turns"] = json!([]);
                }
                reply(said);
            }
            Some("thread/turns/list") => {
                let mut turns = self.turns(params["threadId"].as_str().unwrap());
                if params["sortDirection"] != "asc" {
                    turns.reverse();
                }
                let from = params["cursor"].as_str().map_or(0, |cursor| cursor.parse::<usize>().unwrap());
                let to = turns.len().min(from + params["limit"].as_u64().unwrap() as usize);
                let next = (to < turns.len()).then(|| to.to_string());
                reply(json!({"data":turns[from..to],"nextCursor":next}));
            }
            // What the first one knows, up to a turn if one is named, under a new name.
            Some("thread/fork") => {
                let (first, turn) = (params["threadId"].as_str().unwrap(), params["lastTurnId"].as_str());
                let mut turns = self.turns(first);
                // It cannot be cut in the middle of a turn, so a copy has all that was read in the last one.
                let wanted = turn.map(|turn| match turns.iter().position(|one| one["id"] == turn) {
                    Some(last) => {
                        turns.truncate(last + 1);
                        turns[last]["remembers"].as_u64().map_or(last + 1, |known| known as usize)
                    }
                    None => usize::MAX,
                });
                match copy(&self.home, first, wanted) {
                    Some(name) => {
                        self.thread = name;
                        std::fs::write(self.turns_of(&self.thread), json!(turns).to_string()).unwrap();
                        self.take_rights(params);
                        reply(self.opened(Some(first), params));
                    }
                    None => {
                        let is_there = self.home.join(format!("talk-{first}")).exists();
                        let said = if is_there { "turn not found" } else { "no rollout found for thread id" };
                        let said = format!("{said}: {}", turn.filter(|_| is_there).unwrap_or(first));
                        write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":said}}));
                    }
                }
            }
            Some("thread/resume") => {
                self.thread = params["threadId"].as_str().unwrap().to_owned();
                if self.home.join(format!("writer-{}", self.thread)).exists() {
                    let said = format!("thread {} already has an active writer", self.thread);
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":said}}));
                } else if self.memory().exists() {
                    self.take_rights(params);
                    let same = self.thread.clone();
                    reply(self.opened(Some(&same), params));
                } else {
                    let said = format!("thread/resume failed: no rollout found for thread id {}", self.thread);
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":said}}));
                }
            }
            Some("turn/start") => {
                let turn = format!("turn-{}", known(&self.memory()) + 1);
                reply(json!({"turn":{"id":turn}}));
                if self.mind.take(params) {
                    self.note(
                        "thread/settings/updated",
                        json!({"threadId":self.thread,"threadSettings":self.mind.now()}),
                    );
                }
                self.note("turn/started", json!({"turn":{"id":turn}}));
                let asked = json!({"type":"userMessage","id":"asked","clientId":params["clientUserMessageId"],"content":params["input"]});
                self.turn = json!({"id":turn,"status":"completed","startedAt":now(),"items":[asked]});
                self.at_work = true;
                return Self::input(params);
            }
            Some("turn/steer") => {
                let refusal = if !self.at_work {
                    Some("no active turn to steer")
                } else {
                    is_deaf().then_some("cannot steer a review turn")
                };
                if let Some(said) = refusal {
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":said}}));
                    return Heard::Other;
                }
                assert_eq!(params["expectedTurnId"], self.turn["id"]);
                reply(json!({"turnId":self.turn["id"]}));
                let name = &params["clientUserMessageId"];
                self.unread.push(json!({"type":"userMessage","id":"more","clientId":name,"content":params["input"]}));
                return Self::input(params);
            }
            Some("thread/compact/start") => {
                reply(json!({}));
                self.at_work = true;
                self.note("turn/started", json!({"turn":{"id":"turn"}}));
                self.note("thread/compacted", json!({"turnId":"turn"}));
                return Heard::Said("короче".into());
            }
            Some("turn/interrupt") => {
                reply(Value::Null);
                // It says nothing about what it has not read, and forgets it.
                self.unread.clear();
                return Heard::Stop;
            }
            Some("account/read") => {
                let who =
                    signed_in(&self.home).then(|| json!({"type":"chatgpt","email":"x@example.com","planType":"plus"}));
                reply(json!({"account":who}));
            }
            Some("account/rateLimits/read") => {
                reply(json!({"rateLimits":{"primary":{"usedPercent":12,"windowDurationMins":300}}}))
            }
            Some("model/list") => reply(json!({"data":CodexMind::list(),"nextCursor":null})),
            Some("config/read") => reply(json!({"config":CodexMind::config(&self.home),"origins":{}})),
            Some("account/login/start") => {
                reply(
                    json!({"type":"chatgptDeviceCode","loginId":"l","verificationUrl":"https://auth.example/device","userCode":"ABCD-1234"}),
                );
                std::thread::sleep(Duration::from_millis(600));
                std::fs::write(self.home.join("signed-in"), "").unwrap();
                self.note("account/login/completed", json!({"loginId":"l","success":true}));
            }
            _ => {}
        }
        Heard::Other
    }
}

impl Wire for Codex {
    fn reads(&mut self) {
        for message in std::mem::take(&mut self.unread) {
            if let Some(said) = self.turn["items"].as_array_mut() {
                said.push(message.clone());
            }
            self.note("item/started", json!({ "item": message }));
        }
    }

    fn hear(&mut self, wait: Option<Duration>) -> Option<Heard> {
        let message = match wait {
            Some(wait) => self.heard.recv_timeout(wait).ok()?,
            None => match self.heard.recv() {
                Ok(message) => message,
                Err(_) => return Some(Heard::End),
            },
        };
        if message["method"].is_string() {
            return Some(self.call(&message));
        }
        let result = &message["result"];
        Some(Heard::Answer(match (result["decision"].as_str(), result["answers"]["color"]["answers"][0].as_str()) {
            (Some("accept"), _) => "да".into(),
            (Some(_), _) => "нет".into(),
            (None, Some(color)) => color.into(),
            _ if result["answers"].is_object() => "ничего".into(),
            _ => return Some(Heard::Other),
        }))
    }

    fn piece(&mut self, text: &str) {
        self.text.push_str(text);
        self.note("item/agentMessage/delta", json!({"itemId":format!("i{}", self.item),"delta":text}));
    }

    fn end_block(&mut self) {
        let text = std::mem::take(&mut self.text);
        let item = json!({"type":"agentMessage","id":format!("i{}", self.item),"text":text});
        if let Some(items) = self.turn["items"].as_array_mut() {
            items.push(item.clone());
        }
        self.note("item/completed", json!({"item":item}));
        self.item += 1;
    }

    fn tool(&mut self, command: &str) {
        self.note(
            "item/started",
            json!({"item":{"type":"commandExecution","id":"tool","command":command,"status":"inProgress"}}),
        );
    }

    fn tool_done(&mut self, output: &str, failed: bool) {
        let status = if failed { "declined" } else { "completed" };
        self.note("item/completed", json!({"item":{"type":"commandExecution","id":"tool","command":"rm -rf dist","status":status,"aggregatedOutput":output,"exitCode":0}}));
    }

    fn ask(&mut self, command: &str, is_allowed: bool) -> Option<Heard> {
        self.calls += 1;
        if let Some(no) = self.is_held(command) {
            return Some(no);
        }
        if is_allowed {
            return Some(Heard::Answer("да".into()));
        }
        let call = format!("call-{}", self.calls);
        write(
            json!({"jsonrpc":"2.0","id":0,"method":"item/commandExecution/requestApproval","params":{"itemId":call,"command":command}}),
        );
        None
    }

    fn question(&mut self) {
        let question = json!({"id":"color","question":"Какой цвет?","header":"Цвет","options":[{"label":"Синий"},{"label":"Зелёный"}]});
        write(json!({"jsonrpc":"2.0","id":0,"method":"item/tool/requestUserInput","params":{"questions":[question]}}));
    }

    fn limit(&mut self, spent: u32, back: i64) {
        self.note(
            "account/rateLimits/updated",
            json!({"rateLimits":{"primary":{"usedPercent":spent,"windowDurationMins":300,"resetsAt":back}}}),
        );
    }

    fn end(&mut self, how: End) {
        self.at_work = false;
        let (status, error) = match how {
            End::Done => ("completed", Value::Null),
            End::Stopped => ("interrupted", Value::Null),
            End::Failed => ("failed", json!({"message":"You've hit your limit"})),
        };
        let mut turn = self.turn.take();
        let id = turn["id"].as_str().unwrap_or("turn").to_owned();
        if turn.is_object() {
            (turn["status"], turn["completedAt"]) = (json!(status), json!(now()));
            turn["remembers"] = json!(known(&self.memory()));
            let mut turns = self.turns(&self.thread);
            turns.push(turn);
            std::fs::write(self.turns_of(&self.thread), json!(turns).to_string()).unwrap();
        }
        self.note("turn/completed", json!({"turn":{"id":id,"status":status,"error":error}}));
    }

    fn memory(&self) -> PathBuf {
        self.home.join(format!("talk-{}", self.thread))
    }

    fn rights(&self) -> String {
        std::fs::read_to_string(self.memory().with_extension("rights")).unwrap_or(AS_CONFIGURED.into())
    }

    fn mind(&self) -> String {
        self.mind.words()
    }
}

// Antigravity: `agy acp`.

struct Acp {
    heard: Receiver<Value>,
    home: PathBuf,
    session: String,
    turn: Value,
    message: u32,
    mode: Option<String>,
    /// Everything that was said in its conversation, as it tells it again.
    said: Vec<Value>,
    mind: AcpMind,
}

impl Acp {
    fn start(home: PathBuf) -> Self {
        let (session, turn, said) = (String::new(), Value::Null, Vec::new());
        let mind = AcpMind::begin(&home, None, "none");
        Self { heard: listen(), home, session, turn, message: 0, mode: None, said, mind }
    }

    fn update(&self, update: Value) {
        write(json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":self.session,"update":update}}));
    }

    fn told(&self, session: &str) -> Vec<Value> {
        let laid_down = laid_down_for(&self.home, "session-load", session, json!([]));
        let Value::Array(said) = laid_down_for(&self.home, "said", session, laid_down) else { panic!("no list") };
        said
    }

    fn opened(&mut self, from: Option<&str>) -> Value {
        self.mind = AcpMind::begin(&self.home, from, &self.session);
        json!({"sessionId":self.session,"configOptions":self.mind.options()})
    }

    fn call(&mut self, message: &Value) -> Heard {
        let id = message["id"].clone();
        let reply = |result: Value| write(json!({"jsonrpc":"2.0","id":id,"result":result}));
        match message["method"].as_str() {
            Some("session/new" | "session/resume") if self.home.join("refuse").exists() => {
                write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32000,"message":"Authentication required"}}));
            }
            Some("session/set_mode")
                if refuses(&self.home, message["params"]["modeId"].as_str().unwrap_or_default()) =>
            {
                write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"unknown mode"}}));
            }
            Some("session/set_mode") => {
                self.mode = message["params"]["modeId"].as_str().map(str::to_owned);
                reply(json!({}));
            }
            Some("session/new") => {
                self.session = format!("session-{}", std::process::id());
                std::fs::write(self.memory(), "").unwrap();
                reply(self.opened(None));
            }
            Some("session/set_model" | "session/set_config_option") => {
                let params = &message["params"];
                let named = params["modelId"].as_str().or(params["value"].as_str()).unwrap();
                let is_taken = if params["configId"] == "thought_level" {
                    self.mind.take_level(named)
                } else {
                    self.mind.take(named)
                };
                if !is_taken {
                    let said = format!("Unknown model ID: {named}");
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":said}}));
                    return Heard::Other;
                }
                reply(json!({}));
                self.update(json!({"sessionUpdate":"config_option_update","configOptions":self.mind.options()}));
            }
            Some("session/list") => {
                let name = paged("session-list", &message["params"]);
                reply(laid_down(&self.home, &name, json!({"sessions":[]})));
            }
            Some("session/load") => {
                for update in self.told(message["params"]["sessionId"].as_str().unwrap()) {
                    self.update(update);
                }
                reply(json!({}));
            }
            Some("session/resume") => {
                self.session = message["params"]["sessionId"].as_str().unwrap().to_owned();
                if self.memory().exists() {
                    self.said = self.told(&self.session);
                    let same = self.session.clone();
                    reply(self.opened(Some(&same)));
                } else {
                    write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32603,"message":"Failed to read session"}}));
                }
            }
            Some("session/fork") => {
                let params = &message["params"];
                let first = params["sessionId"].as_str().unwrap();
                // A place under any other name is passed over without a word, as by the real one.
                let step = params["_meta"]["jetbrains"]["air"]["fork"]["messageId"].as_str();
                // The number of a step says in which answer it was, and which piece of it.
                let turn = step.map(|step| step.split_once('.').map_or(step, |(turn, _)| turn));
                match copy(&self.home, first, turn.map(number_of)) {
                    Some(name) => {
                        self.said = self.told(first);
                        let is_of = |one: &Value, turn: &str| {
                            let step = one["messageId"].as_str().unwrap_or_default();
                            step.split_once('.').is_some_and(|(of, _)| of == turn)
                        };
                        if let Some(last) = turn.and_then(|turn| self.said.iter().rposition(|one| is_of(one, turn))) {
                            self.said.truncate(last + 1);
                        }
                        self.session = name;
                        reply(self.opened(Some(first)));
                    }
                    None => {
                        let is_there = self.home.join(format!("talk-{first}")).exists();
                        let (code, said) = if is_there {
                            (-32602, "has no such step to fork at")
                        } else {
                            (-32002, "Session not found")
                        };
                        write(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":said}}));
                    }
                }
            }
            Some("session/prompt") if !self.turn.is_null() && is_deaf() => {
                write(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"a turn is running"}}));
            }
            Some("session/prompt") => {
                of_antigravity();
                // One in the middle answers the one before it at once, and the work goes on under the new one.
                let before = std::mem::replace(&mut self.turn, id);
                if !before.is_null() {
                    write(json!({"jsonrpc":"2.0","id":before,"result":{"stopReason":"end_turn"}}));
                }
                for part in message["params"]["prompt"].as_array().unwrap() {
                    self.said.push(json!({"sessionUpdate":"user_message_chunk","messageId":"","content":part}));
                }
                return Heard::Said(words_of(&message["params"]["prompt"], |part| {
                    (part["type"] == "image" && part["mimeType"] == "image/png").then(|| from_base64(&part["data"]))?
                }));
            }
            Some("session/cancel") => return Heard::Stop,
            _ => reply(json!({})),
        }
        Heard::Other
    }
}

impl Wire for Acp {
    fn reads(&mut self) {}

    fn hear(&mut self, wait: Option<Duration>) -> Option<Heard> {
        let message = match wait {
            Some(wait) => self.heard.recv_timeout(wait).ok()?,
            None => match self.heard.recv() {
                Ok(message) => message,
                Err(_) => return Some(Heard::End),
            },
        };
        if message["method"].is_string() {
            return Some(self.call(&message));
        }
        Some(match message["result"]["outcome"]["optionId"].as_str() {
            Some("yes") => Heard::Answer("да".into()),
            Some(_) => Heard::Answer("нет".into()),
            None => Heard::Other,
        })
    }

    fn piece(&mut self, text: &str) {
        let step = format!("step-{}.{}", known(&self.memory()), self.message);
        let update =
            json!({"sessionUpdate":"agent_message_chunk","messageId":step,"content":{"type":"text","text":text}});
        self.said.push(update.clone());
        self.update(update);
    }

    fn end_block(&mut self) {
        self.message += 1;
    }

    fn tool(&mut self, command: &str) {
        self.update(json!({"sessionUpdate":"tool_call","toolCallId":"tool","kind":"execute","status":"pending","title":command}));
    }

    fn tool_done(&mut self, output: &str, failed: bool) {
        let status = if failed { "failed" } else { "completed" };
        self.update(json!({"sessionUpdate":"tool_call_update","toolCallId":"tool","kind":"execute","title":"rm -rf dist","status":status,"rawOutput":{"output":output}}));
    }

    fn ask(&mut self, command: &str, is_allowed: bool) -> Option<Heard> {
        if is_allowed {
            return Some(Heard::Answer("да".into()));
        }
        let options = json!([{"optionId":"yes","kind":"allow_once"},{"optionId":"no","kind":"reject_once"}]);
        let call = json!({"toolCallId":"tool","kind":"execute","title":command,"rawInput":{"CommandLine":command}});
        write(
            json!({"jsonrpc":"2.0","id":0,"method":"session/request_permission","params":{"toolCall":call,"options":options}}),
        );
        None
    }

    fn question(&mut self) {
        // It has no questions with choices: a yes to a tool is all it can ask for.
        self.ask("choose", false);
    }

    fn limit(&mut self, _spent: u32, _back: i64) {}

    fn end(&mut self, how: End) {
        let turn = std::mem::take(&mut self.turn);
        std::fs::write(self.home.join(format!("said-{}.json", self.session)), json!(self.said).to_string()).unwrap();
        write(match how {
            End::Done => json!({"jsonrpc":"2.0","id":turn,"result":{"stopReason":"end_turn"}}),
            End::Stopped => json!({"jsonrpc":"2.0","id":turn,"result":{"stopReason":"cancelled"}}),
            End::Failed => json!({"jsonrpc":"2.0","id":turn,"error":{"code":-32000,"message":"You've hit your limit"}}),
        });
    }

    fn memory(&self) -> PathBuf {
        self.home.join(format!("talk-{}", self.session))
    }

    fn rights(&self) -> String {
        self.mode.clone().unwrap_or(AS_CONFIGURED.into())
    }

    fn mind(&self) -> String {
        self.mind.words()
    }
}
