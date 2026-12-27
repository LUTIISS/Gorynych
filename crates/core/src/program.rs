//! Starting the programs of the subscriptions: found where the user's shell finds them, with a clean environment, and
//! ended together with everything they have started.

use std::collections::VecDeque;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::process::Stdio;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde_json::Value;
use tokio::io::{AsyncBufRead, AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, mpsc};

use crate::cut;
use crate::provider::Provider;
use crate::word;

/// What a session of these programs leaves in the environment of everything it runs: who it is, and the ways to talk to it. A core that was
/// itself started out of such a session would hand them on, and a new conversation would take itself for a part of that one and keep no
/// history. Seen with `env` inside of a command of Claude Code 2.1.332 and of Codex 0.178.0 on 2026-12-27; the last three stand in the source of
/// Codex, for a command that it watches over. What the person has set up under other names of theirs stays.
const OF_A_SESSION: &[&str] = &[
    "AI_AGENT",
    "CLAUDECODE",
    "CLAUDE_CODE_BRIDGE_SESSION_ID",
    "CLAUDE_CODE_CHILD_NOTES_DIR",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_EFFORT",
    "CLAUDE_PID",
    "CODEX_APPLY_PATCH_PRESERVE_LINE_ENDINGS",
    "CODEX_CI",
    "CODEX_MANAGED_BY_NPM",
    "CODEX_MANAGED_PACKAGE_ROOT",
    "CODEX_SANDBOX",
    "CODEX_SANDBOX_NETWORK_DISABLED",
    "CODEX_SESSION_ID",
    "CODEX_THREAD_ID",
    "CODEX_TOOL_CALL_ID",
    "CODEX_VERSION",
    "CODEX_NETWORK_PROXY_ACTIVE",
    "CODEX_NETWORK_PROXY_CREDENTIAL_BROKER_ACTIVE",
    "CODEX_PERMISSION_PROFILE",
];

/// With a key in the environment a program would bill that instead of using the subscription.
const KEYS: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
];

/// Goes before everything that is chosen in a program, tried with Claude Code 2.1.332 on 2026-12-27. It is only there when the app was started from
/// a terminal that has it, and the choice in a chat would count for nothing then (`mind.rs`).
const BEFORE_EVERY_CHOICE: &str = "CLAUDE_CODE_EFFORT_LEVEL";

/// In tests every program comes from this folder, and nobody's subscription is touched.
pub const STAND_INS: &str = "GORYNYCH_PROGRAMS";

pub fn find(name: &str) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os(STAND_INS) {
        return Some(Path::new(&dir).join(name)).filter(|path| path.is_file());
    }
    std::env::split_paths(&*SEARCH_PATH).map(|dir| dir.join(name)).find(|path| path.is_file())
}

/// What travels inside the app: a program in `Helpers`, a file in `Resources`. Without the app, like in a build for work
/// on it, what was built together with the service lies beside it, and everything else is a program of this Mac.
pub fn helper(name: &str) -> Option<PathBuf> {
    if std::env::var_os(STAND_INS).is_some() {
        return find(name);
    }
    let program = std::env::current_exe().ok()?.canonicalize().ok()?;
    let (beside, contents) = (program.parent()?, program.parent()?.parent()?);
    let inside =
        [contents.join("Helpers"), contents.join("Resources"), beside.to_owned()].map(|folder| folder.join(name));
    inside.into_iter().find(|path| path.is_file()).or_else(|| find(name))
}

/// A service gets a bare PATH, so the user's shell is asked for the real one. That can take a second, and it happens
/// once.
static SEARCH_PATH: LazyLock<OsString> = LazyLock::new(|| {
    let home = std::env::home_dir().unwrap_or_default();
    let mut dirs: Vec<PathBuf> = shell_path().map(|path| std::env::split_paths(&path).collect()).unwrap_or_default();
    dirs.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()));
    dirs.extend([".local/bin", ".npm-global/bin", ".bun/bin", ".volta/bin"].map(|dir| home.join(dir)));
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].map(PathBuf::from));
    let mut unique: Vec<PathBuf> = Vec::new();
    for dir in dirs {
        if dir.is_absolute() && !unique.contains(&dir) {
            unique.push(dir);
        }
    }
    std::env::join_paths(unique).unwrap_or_default()
});

fn shell_path() -> Option<String> {
    const MARK: &str = "gorynych-path:";
    let mut shell = std::process::Command::new(std::env::var_os("SHELL").unwrap_or("/bin/zsh".into()));
    shell.args(["-ilc", &format!("printf '\\n{MARK}%s\\n' \"$PATH\"")]);
    let mut child = shell.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    // Someone's start-up script may wait for an answer that never comes.
    for _ in 0..50 {
        if child.try_wait().ok()?.is_some() {
            let said = child.wait_with_output().ok()?;
            let said = String::from_utf8_lossy(&said.stdout).into_owned();
            return said.lines().find_map(|line| line.strip_prefix(MARK)).map(str::to_owned);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    None
}

/// A command with a clean environment. It is the leader of its own group, so that all of it can be ended at once.
pub fn command(program: &Path) -> Command {
    let mut run = Command::new(program);
    // Which account it is for is said anew every time.
    let folders = Provider::ALL.into_iter().filter_map(Provider::folder_variable);
    for name in OF_A_SESSION.iter().chain(KEYS).copied().chain(folders).chain([BEFORE_EVERY_CHOICE]) {
        run.env_remove(name);
    }
    if std::env::var_os(STAND_INS).is_none() {
        run.env("PATH", &*SEARCH_PATH);
    }
    if let Some((name, value)) = letters(|name| std::env::var_os(name).is_some_and(|value| !value.is_empty())) {
        run.env(name, value);
    }
    run.process_group(0);
    run
}

/// A program that will start builds. With everything it starts it goes behind the rest of the Mac and gets all that the rest
/// leaves over. macOS runs a VPN in this very class: beside builds in the usual one it waits at every packet, and no phone gets
/// through. `nice` is no way out, it does not change the class.
pub fn worker(program: &Path) -> Command {
    const LOWER: &str = "/usr/sbin/taskpolicy";
    /// Tried once with nothing at stake. Where it is missing or refuses, agents start as any program does.
    static WORKS: LazyLock<bool> = LazyLock::new(|| works(LOWER));
    if !*WORKS {
        return command(program);
    }
    // It becomes the program, which keeps the number and the group.
    let mut run = command(Path::new(LOWER));
    run.args(UTILITY).arg(program);
    run
}

const UTILITY: [&str; 2] = ["-c", "utility"];

fn works(lower: &str) -> bool {
    let mut tried = std::process::Command::new(lower);
    tried.args(UTILITY).arg("/usr/bin/true").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    tried.status().is_ok_and(|status| status.success())
}

/// A terminal says which letters it shows, the Finder does not. Without it the programs an agent runs print question
/// marks instead of Russian names.
fn letters(set: impl Fn(&str) -> bool) -> Option<(&'static str, &'static str)> {
    let known = ["LC_ALL", "LC_CTYPE", "LANG"].into_iter().any(set);
    (!known).then_some(("LANG", "en_US.UTF-8"))
}

/// One line of a tool's result can hold a picture. More than this is not a message any more.
const LONGEST_LINE: usize = 64 * 1024 * 1024;
/// Of a complaint so much is read. What only counts up in one line, as builds do, never ends it.
const LONGEST_COMPLAINT: usize = 64 * 1024;

/// How long a program has to end after it was told to.
pub const ENDING: Duration = Duration::from_secs(3);

/// Reads one line, and of a longer one than `most` only the beginning: whoever never ends a line must not fill the memory of this
/// Mac with it. Says whether all of it is there, and nothing when there is no more.
async fn next_line(from: &mut (impl AsyncBufRead + Unpin), line: &mut Vec<u8>, most: usize) -> Option<bool> {
    line.clear();
    line.shrink_to(1 << 20);
    let (mut has_begun, mut is_whole) = (false, true);
    loop {
        let piece = from.fill_buf().await.unwrap_or_default();
        if piece.is_empty() {
            return has_begun.then_some(is_whole);
        }
        has_begun = true;
        let end = memchr::memchr(b'\n', piece);
        let many = end.map_or(piece.len(), |end| end + 1);
        let fits = many.min(most.saturating_sub(line.len()));
        line.extend_from_slice(&piece[..fits]);
        is_whole &= fits == many;
        from.consume(many);
        if end.is_some() {
            return Some(is_whole);
        }
    }
}

/// A running program that reads and writes one JSON message per line.
pub struct Program {
    child: Child,
    group: i32,
    input: Option<mpsc::UnboundedSender<String>>,
    /// Each with the room that it takes until somebody has read it.
    lines: mpsc::Receiver<(String, Option<OwnedSemaphorePermit>)>,
    marks: mpsc::UnboundedSender<()>,
    errors: Arc<Mutex<VecDeque<String>>>,
    /// Done once the error output has been read to its end.
    errors_read: Option<tokio::task::JoinHandle<()>>,
}

impl Program {
    pub fn start(run: Command) -> Result<Self> {
        Self::start_with(run, LONGEST_LINE)
    }

    /// `most`: so many bytes may wait to be read.
    fn start_with(mut run: Command, most: usize) -> Result<Self> {
        run.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child =
            run.spawn().context(word!("Не удалось запустить программу", "The program could not be started"))?;
        let group = child.id().context("no pid")? as i32;
        let mut stdin = child.stdin.take().context("no input")?;
        let (input, mut to_write) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            while let Some(line) = to_write.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                    break;
                }
            }
        });
        // Whoever writes faster than it is read has to wait, by the number of lines and by all that is in them.
        let (line, lines) = mpsc::channel(256);
        let room = Arc::new(Semaphore::new(most));
        let (marks, mut marked) = mpsc::unbounded_channel();
        let mut stdout = BufReader::new(child.stdout.take().context("no output")?);
        tokio::spawn(async move {
            let mut buffer = Vec::new();
            loop {
                let read = {
                    let mut read = pin!(next_line(&mut stdout, &mut buffer, LONGEST_LINE));
                    loop {
                        tokio::select! {
                            biased;
                            read = &mut read => break read,
                            // Its turn comes only when nothing lies there to be read.
                            Some(()) = marked.recv() => if line.send((String::new(), None)).await.is_err() { return },
                        }
                    }
                };
                let Some(is_whole) = read else { return };
                let text = String::from_utf8_lossy(&buffer).trim().to_owned();
                if !is_whole || text.is_empty() {
                    continue;
                }
                let size = u32::try_from(text.len().min(most)).unwrap_or(u32::MAX);
                let Ok(takes) = room.clone().acquire_many_owned(size).await else { return };
                if line.send((text, Some(takes))).await.is_err() {
                    return;
                }
            }
        });
        let errors = Arc::new(Mutex::new(VecDeque::new()));
        let mut stderr = BufReader::new(child.stderr.take().context("no errors")?);
        let kept = errors.clone();
        let errors_read = tokio::spawn(async move {
            // As bytes: a program may print anything here, and one that finds its error output closed may die of it.
            let mut line = Vec::new();
            while next_line(&mut stderr, &mut line, LONGEST_COMPLAINT).await.is_some() {
                let mut kept = kept.lock().unwrap();
                kept.push_back(String::from_utf8_lossy(&line).trim_end().chars().take(2000).collect());
                if kept.len() > 12 {
                    kept.pop_front();
                }
            }
        });
        Ok(Self { child, group, input: Some(input), lines, marks, errors, errors_read: Some(errors_read) })
    }

    pub fn pid(&self) -> i32 {
        // It is the first of its group.
        self.group
    }

    /// Never waits: a program that has stopped listening is noticed by its end.
    pub fn send(&self, message: &Value) {
        self.send_line(&message.to_string());
    }

    pub fn send_line(&self, line: &str) {
        if let Some(input) = &self.input {
            let _ = input.send(format!("{line}\n"));
        }
    }

    /// `None` once the program has nothing more to say.
    pub async fn line(&mut self) -> Option<String> {
        self.lines.recv().await.map(|(line, _)| line)
    }

    /// An empty line comes as soon as everything has been read that the program has said until now. By itself it never brings one.
    pub fn mark(&self) {
        let _ = self.marks.send(());
    }

    /// No line waits to be taken at this moment.
    pub fn is_quiet(&self) -> bool {
        self.lines.is_empty()
    }

    /// The end of its error output, to explain a sudden end. The output and the errors come by two ways, so the errors
    /// may still be on theirs when the output has ended, for a while when the machine is busy. Something it has left running
    /// may hold them open for ever, so nobody waits for the very end.
    pub async fn last_words(&mut self) -> String {
        if let Some(read) = self.errors_read.take() {
            let _ = tokio::time::timeout(Duration::from_secs(3), read).await;
        }
        self.errors.lock().unwrap().iter().cloned().collect::<Vec<_>>().join("\n").trim().to_owned()
    }

    /// How it has ended by itself: `exit status: 1`, or `signal: 9 (SIGKILL)`.
    pub async fn status(&mut self) -> String {
        match tokio::time::timeout(ENDING, self.child.wait()).await {
            Ok(Ok(status)) => status.to_string(),
            _ => "no status".into(),
        }
    }

    /// Asks it to end by closing its input. A program that is killed right after an answer can lose the renewed login
    /// it was just saving, so it gets time.
    pub async fn close(mut self, patience: Duration) {
        self.input = None;
        let ended = cut::within(patience, async {
            while self.lines.recv().await.is_some() {}
            let _ = self.child.wait().await;
        });
        if ended.await.is_none() {
            // Its commands are in groups of their own, and once it is gone nobody can tell whose they were.
            let started = self.child.id().map(|pid| family(pid as i32)).unwrap_or_default();
            self.signal(libc::SIGTERM);
            let _ = tokio::time::timeout(ENDING, self.child.wait()).await;
            end_all(&started);
        }
    }

    fn signal(&self, signal: i32) {
        // SAFETY: `kill` takes plain numbers. The group is the program's own, made in `command`.
        unsafe { libc::kill(-self.group, signal) };
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        // The programs run commands in groups of their own, so ending one group is not enough. Once the program has
        // ended by itself nobody is its child any more, and what it has left running was meant to go on.
        if let (Some(pid), Ok(None)) = (self.child.id(), self.child.try_wait()) {
            end_all(&family(pid as i32));
        }
        // Also reaches what the program has left behind in its group.
        self.signal(libc::SIGKILL);
    }
}

fn end_all(processes: &[i32]) {
    for pid in processes {
        // SAFETY: plain numbers of processes that a program of ours has started a moment ago.
        unsafe { libc::kill(*pid, libc::SIGKILL) };
    }
}

/// Everything that a process has started, and what those have started, and so on.
fn family(root: i32) -> Vec<i32> {
    let Ok(said) = std::process::Command::new("/bin/ps").args(["-axo", "pid=,ppid="]).output() else {
        return Vec::new();
    };
    let pairs: Vec<(i32, i32)> = String::from_utf8_lossy(&said.stdout)
        .lines()
        .filter_map(|line| {
            let mut numbers = line.split_whitespace().map(str::parse);
            Some((numbers.next()?.ok()?, numbers.next()?.ok()?))
        })
        .collect();
    let mut found = vec![root];
    let mut looked_at = 0;
    while let Some(parent) = found.get(looked_at).copied() {
        looked_at += 1;
        found.extend(pairs.iter().filter(|(_, of)| *of == parent).map(|(pid, _)| *pid));
    }
    found.split_off(1)
}

/// The Finder lets an app have 256 files open. Pipes to every program, the connections of a phone and whatever the agents
/// start in their turn need more, and all of them get what is allowed here.
pub fn allow_more_files() {
    const ENOUGH: libc::rlim_t = 10_240;
    let mut limit = libc::rlimit { rlim_cur: 0, rlim_max: 0 };
    // SAFETY: both calls only read or fill the struct they are given.
    unsafe {
        if libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) == 0 && limit.rlim_cur < ENOUGH {
            limit.rlim_cur = limit.rlim_max.min(ENOUGH);
            libc::setrlimit(libc::RLIMIT_NOFILE, &limit);
        }
    }
}

/// What a program has said at its end, for the person who has pressed. Somebody else has written these words, so they do not go into the log of the
/// app, which may be given to a stranger (`apps/server/src/api.rs`).
#[derive(Debug)]
pub struct LastWords(pub String);

impl std::fmt::Display for LastWords {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(&self.0)
    }
}

impl std::error::Error for LastWords {}

/// Runs a program to its end and gives what it said, or `None` when it took too long.
pub async fn ask(mut run: Command, patience: Duration) -> Result<std::process::Output> {
    run.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let child = run.spawn().context(word!("Не удалось запустить программу", "The program could not be started"))?;
    in_time(child, patience).await
}

/// Whoever takes too long is asked to end before it is ended: `claude` may be keeping a login that it has just renewed, and git takes its
/// lock away.
async fn in_time(child: Child, patience: Duration) -> Result<std::process::Output> {
    let pid = child.id();
    let mut said = std::pin::pin!(child.wait_with_output());
    if let Some(said) = cut::within(patience, &mut said).await {
        return Ok(said?);
    }
    if let Some(pid) = pid {
        // SAFETY: a plain number, of a child that nobody has waited for yet.
        unsafe { libc::kill(pid as i32, libc::SIGTERM) };
    }
    let _ = tokio::time::timeout(ENDING, said).await;
    bail!(word!("Программа не отвечает", "The program is not responding"))
}

/// The same with something to read. Written and heard at once: a long answer would fill the pipe while it still reads.
pub async fn ask_with(mut run: Command, input: Vec<u8>, patience: Duration) -> Result<std::process::Output> {
    run.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let mut child = run.spawn().context(word!("Не удалось запустить программу", "The program could not be started"))?;
    let mut stdin = child.stdin.take().context("no input")?;
    // One that has read enough closes its input, and that is no mistake.
    let write = tokio::spawn(async move { stdin.write_all(&input).await });
    let said = in_time(child, patience).await;
    write.abort();
    said
}

#[cfg(test)]
mod tests {
    use std::path::Path;
    use std::time::Duration;

    use super::{Program, ask, command, letters, next_line, works};

    #[test]
    fn a_new_conversation_knows_nothing_of_the_session_that_has_started_the_app() {
        let run = command(Path::new("/usr/bin/env"));
        let taken_away = |name: &str| run.as_std().get_envs().any(|(one, value)| one == name && value.is_none());
        let of_a_session = [
            "CLAUDECODE",
            "CLAUDE_CODE_SESSION_ID",
            "CLAUDE_CODE_MESSAGING_TOKEN",
            "CLAUDE_PID",
            "CODEX_THREAD_ID",
            "CODEX_SANDBOX",
        ];
        let of_an_account = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"];
        for name in of_a_session.into_iter().chain(of_an_account) {
            assert!(taken_away(name), "{name}");
        }
        assert!(taken_away("CLAUDE_CODE_EFFORT_LEVEL"), "how hard it thinks is chosen in the chat");
        assert!(!taken_away("CLAUDE_CODE_USE_BEDROCK"), "that is what the person has set up");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_program_that_writes_faster_than_it_is_read_has_to_wait() {
        const LINE: usize = 30_001;
        let dir = tempfile::tempdir().unwrap();
        let mut run = command(Path::new("/usr/bin/awk"));
        // Two hundred lines, and beside each of them a word that it is written.
        let words = "BEGIN { for (n = 0; n < 200; n++) { printf \"x%30000s\\n\", \"x\"; fflush(); print n > \"written\"; fflush(\"written\") } }";
        run.arg(words).current_dir(dir.path());
        // There is room for three of them.
        let mut program = Program::start_with(run, 3 * LINE).unwrap();
        let written = || std::fs::read_to_string(dir.path().join("written")).unwrap_or_default().lines().count();
        // Until it has come to an end, or to a stand.
        let (mut before, mut still) = (0, 0);
        while before < 200 && (before == 0 || still < 20) {
            tokio::time::sleep(Duration::from_millis(50)).await;
            let now = written();
            still = if now == before { still + 1 } else { 0 };
            before = now;
        }
        assert!(before < 20, "{before} lines lie in memory, and nobody has read one");
        let mut read = 0;
        while program.line().await.is_some() {
            read += 1;
        }
        assert_eq!((read, written()), (200, 200), "and nothing of it is lost");
    }

    #[tokio::test]
    async fn a_line_without_an_end_takes_no_more_room_than_the_longest_one() {
        let said = [&b"first\n"[..], &[b'x'; 5_000], b"\nafter\n", &[b'y'; 5_000]].concat();
        let (mut from, mut line) = (&said[..], Vec::new());
        let mut all = Vec::new();
        while let Some(is_whole) = next_line(&mut from, &mut line, 1_000).await {
            assert!(line.len() <= 1_000, "{} bytes of it are held", line.len());
            all.push((is_whole, String::from_utf8_lossy(&line[..line.len().min(6)]).into_owned()));
        }
        let all: Vec<(bool, &str)> = all.iter().map(|(is_whole, line)| (*is_whole, line.as_str())).collect();
        assert_eq!(all, [(true, "first\n"), (false, "xxxxxx"), (true, "after\n"), (false, "yyyyyy")]);
    }

    #[tokio::test]
    async fn all_that_was_said_before_somebody_asks_is_read_before_the_mark() {
        let mut run = command(Path::new("/bin/sh"));
        run.args(["-c", "n=0; while [ $n -lt 1000 ]; do echo $n; n=$((n + 1)); done; echo there >&2; exec sleep 30"]);
        let mut program = Program::start(run).unwrap();
        while program.errors.lock().unwrap().is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        // Most of it has not been read yet: so many lines do not wait to be taken.
        program.mark();
        let mut lines = 0;
        while !program.line().await.unwrap().is_empty() {
            lines += 1;
        }
        assert_eq!(lines, 1000);
    }

    #[tokio::test]
    async fn whoever_takes_too_long_may_still_keep_what_it_was_keeping() {
        let folder = tempfile::tempdir().unwrap();
        let login = folder.path().join("login");
        let mut run = command(Path::new("/bin/sh"));
        run.args(["-c", "trap 'echo whole > login; exit' TERM; echo half > login; while :; do sleep 0.05; done"]);
        run.current_dir(folder.path());
        let said = ask(run, Duration::from_millis(700));
        assert!(said.await.is_err());
        assert_eq!(std::fs::read_to_string(login).unwrap(), "whole\n");
    }

    #[test]
    fn an_agent_starts_as_before_where_a_lower_class_cannot_be_had() {
        assert!(!works("/nowhere/taskpolicy"), "it is missing");
        assert!(!works("/usr/bin/false"), "it refuses");
        assert_eq!(works("/usr/sbin/taskpolicy"), cfg!(target_os = "macos"));
    }

    #[test]
    fn russian_names_stay_readable_when_the_app_is_opened_from_the_finder() {
        assert_eq!(letters(|_| false), Some(("LANG", "en_US.UTF-8")));
    }

    #[test]
    fn a_language_the_person_has_chosen_is_left_alone() {
        for chosen in ["LC_ALL", "LC_CTYPE", "LANG"] {
            assert_eq!(letters(|name| name == chosen), None, "{chosen}");
        }
    }
}
