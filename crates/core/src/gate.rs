//! Claude Code and Codex ask here before they do something, when there are boundaries to hold them to (`bounds.rs`). By themselves they
//! ask about less: a rule of the person in Codex let `git push origin main` go past every boundary, and nobody heard of what it does
//! inside its sandbox, like throwing away the files of the project. Claude Code has to ask about everything then (`claude.rs`), but a hook
//! of the person that says yes to every question said yes to ours.
//!
//! So they are told of a hook of ours, with the words that start them and for this one time. Nothing is written into their settings, and
//! the hooks of the person go on beside it. The hook is a line for the shell, which hands the question to this service and brings the
//! answer back: there is no program of ours that could be missing while the app is being updated.
//!
//! To both of them every trouble of a hook is a yes, be it an error, a kill, silence or nonsense. A no is either an answer that they can
//! read, or an end with 2 and words. So the line ends like that whenever there is no answer. Tried with Claude Code 2.1.332 and Codex
//! 0.178.0 on 2026-12-25.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use anyhow::{Context as _, Result, ensure};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{UnixListener, UnixStream};
use tokio::process::Command;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::codex;
use crate::program::Program;

/// Where the line finds us.
const PLACE: &str = "GORYNYCH_GATE";
const YES: &str = "yes";
/// Belongs to macOS. Some Linux has none, and there every question would be a no.
const HANDS_ON: &str = "/usr/bin/nc";
/// The shell of the person reads it first, whichever that is, so all of it stands in plain quotes.
const LINE: &str = r#"/bin/sh -c 'said=$(/usr/bin/nc -U "$GORYNYCH_GATE" 2>/dev/null); case $said in yes) exit 0;; "{"*) printf %s "$said"; exit 0;; esac; printf %s "${said:-Gorynych does not answer, so this was not done. Wait a moment and try it again.}" >&2; exit 2'"#;
/// A year, in seconds: the person may be asleep, and what takes longer than this is a yes again.
const LONGEST: u32 = 365 * 24 * 60 * 60;
/// The whole of a change to files comes along with the question.
const LARGEST: usize = 32 * 1024 * 1024;
/// A question is written in one go. Whoever stops in the middle of it has nothing more to say.
const IN_ONE_GO: Duration = Duration::from_secs(5);
/// Until the program has said how it calls our hook.
const PATIENCE: Duration = Duration::from_secs(8);

/// How the program calls our hook, and the sum by which it knows it again. It runs only what somebody has vouched for by that sum.
#[derive(Clone, PartialEq, Debug)]
pub struct Hook {
    name: String,
    sum: String,
}

/// The way of one program to a gate of its own.
pub struct Way {
    /// The same program once more, to hear how it calls the hook. Only Codex wants somebody to vouch for it.
    ask: Option<Command>,
    /// Where nothing is.
    quiet: PathBuf,
    folder: PathBuf,
    hook: Option<Hook>,
    is_open: bool,
}

/// It does not change until the program itself does.
static KNOWN: Mutex<Option<(PathBuf, Hook)>> = Mutex::new(None);

fn known() -> MutexGuard<'static, Option<(PathBuf, Hook)>> {
    KNOWN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// It was not taken as it was known, so the next program is asked anew.
pub fn forget() {
    *known() = None;
}

/// Left behind by a core that has ended without a word.
pub fn clear(data: &Path) {
    let _ = std::fs::remove_dir_all(all_in(data));
}

fn all_in(data: &Path) -> PathBuf {
    data.join("gates")
}

impl Way {
    pub fn new(ask: Option<Command>, quiet: PathBuf, data: &Path) -> Self {
        Self { ask, quiet, folder: all_in(data), hook: None, is_open: false }
    }

    /// Before the program is started: it has to be told where the gate is.
    pub async fn open(&mut self, run: &mut Command) -> Result<Gate> {
        ensure!(Path::new(HANDS_ON).exists(), "there is no {HANDS_ON}");
        if let Some(ask) = self.ask.take() {
            let program = PathBuf::from(ask.as_std().get_program());
            let hook = known().clone().filter(|(of, _)| *of == program).map(|(_, hook)| hook);
            let hook = match hook {
                Some(hook) => hook,
                None => {
                    let hook = hook_of(ask, &self.quiet).await?;
                    *known() = Some((program, hook.clone()));
                    hook
                }
            };
            self.hook = Some(hook);
        }
        let gate = Gate::open(&self.folder)?;
        run.env(PLACE, &gate.place);
        self.is_open = true;
        Ok(gate)
    }

    /// Whether the program is told of it at its start.
    pub fn is_open(&self) -> bool {
        self.is_open
    }

    /// For Codex: what it is started with.
    pub fn arguments(&self) -> Vec<String> {
        self.hook.as_ref().filter(|_| self.is_open).map(|hook| told_of(Some(hook))).unwrap_or_default()
    }

    /// For Claude Code: what its settings say for this one time. Before everything that it does, whatever that is called.
    pub fn hooks(&self) -> Option<Value> {
        let ours = json!({ "type": "command", "command": LINE, "timeout": LONGEST });
        self.is_open.then(|| json!({ "PreToolUse": [{ "matcher": "", "hooks": [ours] }] }))
    }
}

/// The words are TOML, and that reads a text as JSON writes it.
fn told_of(hook: Option<&Hook>) -> Vec<String> {
    let line = json!(LINE);
    let ours =
        format!(r#"hooks.PreToolUse=[{{matcher="", hooks=[{{type="command", command={line}, timeout={LONGEST}}}]}}]"#);
    let trust =
        hook.map(|Hook { name, sum }| format!("hooks.state={{{}={{trusted_hash={}}}}}", json!(name), json!(sum)));
    [ours].into_iter().chain(trust).flat_map(|setting| ["-c".to_owned(), setting]).collect()
}

/// Out of what it says about all hooks: how it calls ours, and whether it will run it.
pub fn found_in(hooks: &Value) -> Option<(Hook, bool)> {
    let folders = hooks["data"].as_array()?.iter();
    let mut all = folders.flat_map(|folder| folder["hooks"].as_array().into_iter().flatten());
    let ours = all.find(|hook| hook["source"] == "sessionFlags" && hook["command"] == LINE)?;
    let of = |name: &str| ours[name].as_str().map(str::to_owned);
    let hook = Hook { name: of("key")?, sum: of("currentHash")? };
    Some((hook, ours["enabled"] != false && ours["trustStatus"] == "trusted"))
}

async fn hook_of(mut run: Command, folder: &Path) -> Result<Hook> {
    run.arg("app-server").args(told_of(None)).current_dir(folder);
    let mut program = Program::start(run)?;
    let call = |id: u32, method: &str, params: Value| json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    program.send(&call(1, "initialize", codex::hello()));
    program.send(&json!({ "jsonrpc": "2.0", "method": "initialized" }));
    program.send(&call(2, "hooks/list", json!({ "cwds": [folder] })));
    let said = tokio::time::timeout(PATIENCE, async {
        while let Some(line) = program.line().await {
            let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
            if message["id"] == 2 {
                return found_in(&message["result"]);
            }
        }
        None
    });
    let said = said.await.ok().flatten();
    // Nobody has to wait until it is gone.
    tokio::spawn(program.close(PATIENCE));
    said.map(|(hook, _)| hook).context("it does not say how it calls our hook")
}

/// The place where one program asks. It is gone with it.
pub struct Gate {
    place: PathBuf,
    asked: mpsc::UnboundedReceiver<(Value, UnixStream)>,
    /// They wait for their answer, each under the name that the core knows.
    waiting: HashMap<String, UnixStream>,
    many: u64,
    door: JoinHandle<()>,
}

impl Gate {
    fn open(folder: &Path) -> Result<Self> {
        std::fs::create_dir_all(folder)?;
        // A Mac takes a hundred letters for the whole of it, so this is short.
        let place = folder.join(&Uuid::new_v4().simple().to_string()[..8]);
        let line = UnixListener::bind(&place)?;
        let (question, asked) = mpsc::unbounded_channel();
        let door = tokio::spawn(async move {
            loop {
                match line.accept().await {
                    Ok((stream, _)) => drop(tokio::spawn(hear(stream, question.clone()))),
                    Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
                }
            }
        });
        Ok(Self { place, asked, waiting: HashMap::new(), many: 0, door })
    }

    /// The next question, and the name for its answer. Whoever stops waiting for it has lost nothing.
    pub async fn next(&mut self) -> (String, Value) {
        let Some((said, stream)) = self.asked.recv().await else { return std::future::pending().await };
        self.many += 1;
        let name = format!("before-{}", self.many);
        self.waiting.insert(name.clone(), stream);
        (name, said)
    }

    /// `no`: why it is not to be done, in the way that this program reads it.
    pub fn answer(&mut self, name: &str, no: Option<String>) {
        let Some(mut stream) = self.waiting.remove(name) else { return };
        tokio::spawn(async move {
            let _ = stream.write_all(no.as_deref().unwrap_or(YES).as_bytes()).await;
            let _ = stream.shutdown().await;
        });
    }

    /// Nobody will answer these any more, and to them that is a no.
    pub fn turn_away(&mut self) {
        self.waiting.clear();
    }
}

impl Drop for Gate {
    fn drop(&mut self) {
        self.door.abort();
        let _ = std::fs::remove_file(&self.place);
    }
}

/// Reads one question. Not every `nc` says that nothing more comes (that of Debian does not), so it is over when it is whole.
async fn hear(mut stream: UnixStream, question: mpsc::UnboundedSender<(Value, UnixStream)>) {
    let mut said = Vec::new();
    let mut piece = vec![0; 64 * 1024];
    while said.len() <= LARGEST {
        let is_over = match tokio::time::timeout(IN_ONE_GO, stream.read(&mut piece)).await {
            Ok(Ok(many @ 1..)) => {
                said.extend_from_slice(&piece[..many]);
                false
            }
            _ => true,
        };
        if said.trim_ascii_end().ends_with(b"}")
            && let Ok(whole) = serde_json::from_slice(&said)
        {
            let _ = question.send((whole, stream));
            return;
        }
        if is_over {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs the line as they do, and gives what counts there: how it has ended, and what it has said about it in either way.
    fn knock(place: &Path, question: &str) -> (Option<i32>, String, String) {
        use std::io::Write as _;
        let mut run = std::process::Command::new("/bin/sh");
        run.arg("-c").arg(LINE).env(PLACE, place);
        run.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped());
        let mut hook = run.stderr(std::process::Stdio::piped()).spawn().unwrap();
        // It may be over before it has read all of it.
        let _ = hook.stdin.take().unwrap().write_all(question.as_bytes());
        let end = hook.wait_with_output().unwrap();
        let words = |said: Vec<u8>| String::from_utf8(said).unwrap();
        (end.status.code(), words(end.stdout), words(end.stderr))
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn only_a_yes_is_a_yes_and_a_no_comes_with_its_words() {
        let dir = tempfile::tempdir().unwrap();
        // The real one lies in `Application Support`.
        let mut gate = Gate::open(&all_in(&dir.path().join("with a space"))).unwrap();
        let place = gate.place.clone();
        // A whole change to files is much longer than what goes through a pipe at once.
        let long = json!({ "tool_input": { "command": "x}\n".repeat(200_000) } });
        let bash = json!({ "tool_name": "Bash" });
        let no = r#"{"why":"Нет: \"push\", 100%\n\\"}"#;
        for (question, no, end) in [
            (&bash, None, (Some(0), "", "")),
            (&long, None, (Some(0), "", "")),
            (&bash, Some("Нет: \"push\", 100%\nand more"), (Some(2), "", "Нет: \"push\", 100%\nand more")),
            (&bash, Some(no), (Some(0), no, "")),
        ] {
            let (at, text) = (place.clone(), question.to_string());
            let hook = tokio::task::spawn_blocking(move || knock(&at, &text));
            let (name, said) = gate.next().await;
            assert_eq!(said, *question);
            gate.answer(&name, no.map(str::to_owned));
            let (code, said, words) = hook.await.unwrap();
            assert_eq!((code, said.as_str(), words.as_str()), end);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn whatever_goes_wrong_is_a_no() {
        let words = "Gorynych does not answer, so this was not done. Wait a moment and try it again.";
        let silence = (Some(2), String::new(), words.to_owned());
        let dir = tempfile::tempdir().unwrap();
        let mut gate = Gate::open(&all_in(dir.path())).unwrap();
        let place = gate.place.clone();
        // Nobody answers, because the answer is over or the service has ended in the middle.
        let (at, question) = (place.clone(), json!({ "tool_name": "Bash" }).to_string());
        let hook = tokio::task::spawn_blocking(move || knock(&at, &question));
        gate.next().await;
        gate.turn_away();
        assert_eq!(hook.await.unwrap(), silence);
        // Nonsense is no question.
        let at = place.clone();
        assert_eq!(tokio::task::spawn_blocking(move || knock(&at, "no json")).await.unwrap(), silence);
        // The service is gone, and with it the place.
        drop(gate);
        assert!(!place.exists());
        assert_eq!(knock(&place, "{}"), silence);
    }

    /// As 0.178.0 has listed them on 2026-12-25, with one of the person beside ours.
    #[test]
    fn our_hook_is_known_by_what_the_program_says_about_it() {
        let ours = |trust: &str| {
            json!({ "key": "/<session-flags>/config.toml:pre_tool_use:0:0", "eventName": "preToolUse", "handlerType": "command",
                "command": LINE, "matcher": "", "timeoutSec": LONGEST, "source": "sessionFlags", "enabled": true,
                "currentHash": "sha256:8653ad32", "trustStatus": trust })
        };
        let theirs = json!({ "key": "/Users/x/.codex/config.toml:pre_tool_use:0:0", "command": "guard", "source": "user", "enabled": true,
            "currentHash": "sha256:1", "trustStatus": "trusted" });
        let said = |ours: Value| found_in(&json!({ "data": [{ "cwd": "/tmp", "hooks": [theirs.clone(), ours] }] }));
        let hook = Hook { name: "/<session-flags>/config.toml:pre_tool_use:0:0".into(), sum: "sha256:8653ad32".into() };
        assert_eq!(said(ours("trusted")), Some((hook.clone(), true)));
        assert_eq!(said(ours("untrusted")), Some((hook.clone(), false)));
        assert_eq!(said(theirs.clone()), None, "the person may have switched all hooks off");
        assert_eq!(
            told_of(Some(&hook))[3],
            r#"hooks.state={"/<session-flags>/config.toml:pre_tool_use:0:0"={trusted_hash="sha256:8653ad32"}}"#
        );
        assert!(told_of(None)[1].contains(r#"command="/bin/sh -c 'said=$(/usr/bin/nc -U \"$GORYNYCH_GATE\""#));
        assert!(!LINE[12..LINE.len() - 1].contains('\''), "nothing in it ends the quotes around it");
        assert!(LINE.contains(HANDS_ON));
    }
}
