//! Conversations that were begun without Gorynych, in a terminal or in another app of the same programs. They are opened as a
//! chat: everything that was said is in it, and the agent goes on with its whole memory. What the programs keep is only
//! read, and one that is open in a terminal at this moment is left to the terminal: here a copy of it goes on.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead as _, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::accounts::AccountRef;
use crate::bring::{self, Offer};
use crate::core::Core;
use crate::cut;
use crate::elsewhere::is_held_by_another;
use crate::member::Order;
use crate::model::{Attachment, Body, Chat, Mode, NewMember, Project, Push, TurnStatus};
use crate::program::Program;
use crate::provider::Provider;
use crate::store::{Imported, MemberRow, Store, Writing};
use crate::transcript::{self, Head, Keep, Known, Said};
use crate::{antigravity, codex, risk, talk, tools};
use crate::{note, say, word};

/// Of each subscription.
const MOST: usize = 100;
/// The programs tell their lists a hundred at a time.
const PAGES: usize = 100;
/// And Codex the turns of a conversation: with everything that was done in them they are long.
const TURNS: usize = 20;
/// Of a very long one the last part is kept. The agent remembers the rest by itself.
const MOST_SAID: usize = 2000;
const PATIENCE: Duration = Duration::from_secs(60);
const WATCH_EVERY: Duration = Duration::from_secs(4);
/// Under these and the name of a member the store keeps how far its conversation is known, and that the words about its commands have come.
pub(crate) const TERMINAL: &str = "terminal ";
pub(crate) const RETOLD: &str = "retold ";
/// The program gets a copy of its conversation, and the first one stays as it is.
pub(crate) const COPY_OF: &str = "copy-of:";

/// The same with only a part of it: up to this place, the end of an answer.
pub(crate) fn copy_up_to(session: &str, place: &str) -> String {
    format!("{COPY_OF}{session}@{place}")
}

/// As the programs call their conversations. One out of a copy that somebody else has made can be called anything.
fn is_a_plain_name(name: &str) -> bool {
    name.starts_with(|first: char| first.is_ascii_alphanumeric())
        && name.bytes().all(|one| one.is_ascii_alphanumeric() || b"-_.".contains(&one))
}

/// The conversation that is to be copied, and the place where the copy ends.
pub(crate) fn copied(session: &str) -> Option<(&str, Option<&str>)> {
    let copied = session.strip_prefix(COPY_OF)?;
    Some(copied.split_once('@').map_or((copied, None), |(session, place)| (session, Some(place))))
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub provider: Provider,
    pub account_id: String,
    pub id: String,
    pub title: String,
    pub folder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub at: String,
    /// It is open in a terminal at this moment.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub live: Option<Live>,
    /// It has been opened here, and goes on in this chat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
}

impl Session {
    /// Only its name is known yet.
    pub(crate) fn unknown(account: &AccountRef, id: &str) -> Self {
        Self {
            provider: account.provider,
            account_id: account.id(),
            id: id.to_owned(),
            title: String::new(),
            folder: String::new(),
            project_id: None,
            at: String::new(),
            live: None,
            chat_id: None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Live {
    Idle,
    Working,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Silent {
    pub provider: Provider,
    pub account_id: String,
    pub problem: String,
}

#[derive(Debug, Serialize)]
pub struct Sessions {
    pub sessions: Vec<Session>,
    /// Who could not be asked, and why.
    pub problems: Vec<Silent>,
    /// What could be added of all there are, whatever part of them is in this list.
    pub offer: Offer,
}

/// All that the programs know.
pub(crate) struct Everything {
    pub sessions: Vec<Session>,
    pub problems: Vec<Silent>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSession {
    pub provider: Provider,
    pub account_id: String,
    pub id: String,
    /// Who goes on. Nobody named: the subscription that it was begun with.
    #[serde(default)]
    pub members: Vec<NewMember>,
    /// The mode of the one who goes on when nobody is named.
    pub mode: Option<Mode>,
    /// The same for the same press, however often the page repeats the request.
    pub key: Option<String>,
}

/// A conversation as it was read.
pub(crate) struct Story {
    pub title: String,
    pub folder: String,
    pub at: String,
    pub said: Vec<Said>,
}

/// How a conversation comes to the chats.
pub(crate) struct Arrival<'a> {
    /// The page has asked for it under this name, and may ask once more.
    pub key: Option<&'a str>,
    /// It lies in the archive at once.
    pub archived: bool,
    /// It has come with many, and they can be taken back together.
    pub is_batch: bool,
    /// Of a longer one only the last part comes.
    pub most: usize,
}

/// What was found in the files of Claude Code. They are large, and most of them never change again.
pub(crate) type Heads = Mutex<HashMap<PathBuf, (SystemTime, Head)>>;
/// What the others have answered. Each time they are started for it, and that takes seconds.
pub(crate) type Listed = Mutex<HashMap<AccountRef, (Instant, Vec<Session>)>>;
const FRESH: Duration = Duration::from_secs(20);

fn rfc(seconds: i64) -> String {
    jiff::Timestamp::from_second(seconds).map(|at| at.to_string()).unwrap_or_default()
}

/// Which conversations are open in a terminal: Claude Code keeps a note about every one of its running processes, also about
/// those that another program has started, as this one does.
fn live_of_claude(root: &Path) -> HashMap<String, Live> {
    let notes = std::fs::read_dir(root.join("sessions")).into_iter().flatten().flatten().map(|entry| entry.path());
    let notes = notes.filter(|path| path.extension().is_some_and(|end| end == "json"));
    let read = |path: PathBuf| serde_json::from_slice::<Value>(&std::fs::read(path).ok()?).ok();
    notes
        .filter_map(read)
        // `bg` was begun with `claude --bg` and runs without a window. Recorded with 2.1.358 on 2026-12-26: whoever goes on with that very
        // conversation is refused with "That session is running in the background", and a copy is not.
        .filter(|note| note["kind"] == "interactive" || note["kind"] == "bg")
        .filter(|note| is_running(&note["pid"], &note["startedAt"]))
        .filter(|note| !note["entrypoint"].as_str().is_some_and(|way| way.starts_with("sdk")))
        .filter_map(|note| {
            // `shell`: it waits for the person, and a command of its own goes on in the background.
            let live =
                if matches!(note["status"].as_str(), Some("idle" | "shell")) { Live::Idle } else { Live::Working };
            Some((note["sessionId"].as_str()?.to_owned(), live))
        })
        .collect()
}

/// `noted`: when the note was written, in milliseconds. A process that has begun later has only got the same number.
fn is_running(pid: &Value, noted: &Value) -> bool {
    let Some(pid) = pid.as_i64().and_then(|pid| i32::try_from(pid).ok()).filter(|pid| *pid > 0) else { return false };
    // SAFETY: signal 0 only asks whether the process is there.
    let answer = unsafe { libc::kill(pid, 0) };
    let is_there = answer == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM);
    let is_another = noted.as_u64().zip(begun(pid)).is_some_and(|(noted, begun)| begun > noted / 1000 + 5);
    is_there && !is_another
}

/// In seconds since 1970, if the system tells.
#[cfg(target_os = "macos")]
fn begun(pid: i32) -> Option<u64> {
    about(pid).map(|about| about.pbi_start_tvsec)
}

/// What the system knows about a process.
#[cfg(target_os = "macos")]
pub(crate) fn about(pid: i32) -> Option<libc::proc_bsdinfo> {
    let mut about = std::mem::MaybeUninit::<libc::proc_bsdinfo>::uninit();
    let size = i32::try_from(size_of::<libc::proc_bsdinfo>()).ok()?;
    // SAFETY: the place is as large as is said, and is only read when all of it was written.
    let written = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, about.as_mut_ptr().cast(), size) };
    // SAFETY: as above.
    (written == size).then(|| unsafe { about.assume_init() })
}

#[cfg(not(target_os = "macos"))]
fn begun(_pid: i32) -> Option<u64> {
    None
}

/// Where Claude Code keeps the conversations that were begun in a folder.
fn drawer_of_claude(root: &Path, folder: &str) -> PathBuf {
    let name =
        folder.chars().map(|letter| if letter.is_ascii_alphanumeric() { letter } else { '-' }).collect::<String>();
    root.join("projects").join(name)
}

/// Each conversation once, the newest first.
fn files_of_claude(root: &Path) -> Vec<(SystemTime, PathBuf)> {
    let inside = |path: &Path| std::fs::read_dir(path).into_iter().flatten().flatten().map(|entry| entry.path());
    let files = inside(&root.join("projects")).filter(|path| path.is_dir()).flat_map(|drawer| inside(&drawer));
    let files = files.filter(|path| path.extension().is_some_and(|end| end == "jsonl"));
    let mut files: Vec<_> = files.filter_map(|path| Some((path.metadata().ok()?.modified().ok()?, path))).collect();
    files.sort_by_key(|(changed, _)| std::cmp::Reverse(*changed));
    let mut seen = HashSet::new();
    files.retain(|(_, path)| seen.insert(path.file_name().map(ToOwned::to_owned)));
    files
}

/// `only_live`: nothing but what is open in a terminal, without a look at all the others.
fn of_claude(root: &Path, account: &str, heads: &Heads, only_live: bool) -> Vec<Session> {
    let live = live_of_claude(root);
    if only_live && live.is_empty() {
        return Vec::new();
    }
    let known = |path: &Path, changed: SystemTime| {
        let kept = heads.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).get(path).cloned();
        if let Some((when, head)) = kept.filter(|(when, _)| *when == changed) {
            return Some((when, head));
        }
        let head = (changed, transcript::head(path).ok()?);
        heads.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).insert(path.to_owned(), head.clone());
        Some(head)
    };
    let files = files_of_claude(root).into_iter();
    let read = files.filter_map(|(changed, path)| {
        let id = path.file_stem()?.to_str()?.to_owned();
        if only_live && !live.contains_key(&id) {
            return None;
        }
        let (_, head) = known(&path, changed)?;
        // One that was opened and left without a word has nothing to go on with.
        let is_ours_to_show = !head.is_script && !head.title.is_empty() && !head.folder.is_empty();
        is_ours_to_show.then(|| Session {
            provider: Provider::Claude,
            account_id: account.to_owned(),
            live: live.get(&id).copied(),
            id,
            title: head.title,
            folder: head.folder,
            project_id: None,
            at: jiff::Timestamp::try_from(changed).map(|at| at.to_string()).unwrap_or_default(),
            chat_id: None,
        })
    });
    read.collect()
}

/// Which end of a conversation comes first.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum From {
    Beginning,
    End,
}

/// A program that is asked one thing after another, as `codex app-server` and `agy acp` want it.
pub(crate) struct Dialogue {
    program: Program,
    asked: u64,
}

impl Dialogue {
    pub(crate) async fn open(core: &Core, account: &AccountRef) -> Result<Self> {
        let mut run = core.command(account)?;
        match account.provider {
            Provider::Codex => run.args(["app-server", "-c", "check_for_update_on_startup=false"]),
            _ => run.arg("acp"),
        };
        run.current_dir(core.quiet_folder());
        let mut talk = Self { program: Program::start(run)?, asked: 0 };
        match account.provider {
            Provider::Codex => {
                talk.ask("initialize", codex::hello()).await?;
                talk.program.send(&json!({ "jsonrpc": "2.0", "method": "initialized" }));
            }
            _ => drop(talk.ask("initialize", antigravity::hello()).await?),
        }
        Ok(talk)
    }

    /// The answer, and everything that was told on the way to it.
    pub(crate) async fn ask(&mut self, method: &str, params: Value) -> Result<(Value, Vec<Value>)> {
        self.asked += 1;
        self.program.send(&json!({ "jsonrpc": "2.0", "id": self.asked, "method": method, "params": params }));
        let mut told = Vec::new();
        let answer = cut::within(PATIENCE, async {
            while let Some(line) = self.program.line().await {
                let Ok(mut message) = serde_json::from_str::<Value>(&line) else { continue };
                if message["method"].is_string() {
                    told.push(message);
                } else if message["id"] == self.asked {
                    return Some(message.take());
                }
            }
            None
        });
        let answer = answer.await.context(word!("Программа не отвечает", "The program is not responding"))?;
        let Some(mut answer) = answer else { bail!("{}", self.program.last_words().await) };
        if let Some(problem) = answer["error"]["message"].as_str() {
            bail!("{problem}");
        }
        Ok((answer["result"].take(), told))
    }

    /// Every conversation that the program knows, the newest first.
    async fn list(&mut self, account: &AccountRef) -> Result<Vec<Session>> {
        let id = account.id();
        let (method, usual) = match account.provider {
            Provider::Codex => ("thread/list", json!({ "limit": 100, "sortKey": "updated_at" })),
            _ => ("session/list", json!({})),
        };
        let mut found = Vec::new();
        let mut cursor = Value::Null;
        for _ in 0..PAGES {
            let mut params = usual.clone();
            if cursor.is_string() {
                params["cursor"] = cursor;
            }
            let (mut said, _) = self.ask(method, params).await?;
            found.extend(match account.provider {
                Provider::Codex => of_codex(&said["data"], &id),
                _ => of_antigravity(&said["sessions"], &id),
            });
            cursor = said["nextCursor"].take();
            if !cursor.is_string() {
                break;
            }
        }
        found.sort_by(|a, b| b.at.cmp(&a.at));
        Ok(found)
    }

    /// The turns of a conversation with Codex, one after another, as long as `take` wants more. In pages: a long one as a
    /// whole would be more than one message can hold.
    pub(crate) async fn turns(&mut self, id: &str, from: From, mut take: impl FnMut(&Value) -> bool) -> Result<()> {
        let direction = if from == From::End { "desc" } else { "asc" };
        let mut asked = json!({ "threadId": id, "itemsView": "full", "limit": TURNS, "sortDirection": direction });
        loop {
            let (mut page, _) = self.ask("thread/turns/list", asked.clone()).await?;
            if !page["data"].as_array().into_iter().flatten().all(&mut take) || !page["nextCursor"].is_string() {
                return Ok(());
            }
            asked["cursor"] = page["nextCursor"].take();
        }
    }

    /// Everything that was said in one of its conversations.
    pub(crate) async fn tell(&mut self, known: &Session) -> Result<Story> {
        if known.provider == Provider::Codex {
            let asked = json!({ "threadId": known.id, "includeTurns": false });
            let (answer, _) = self.ask("thread/read", asked).await?;
            let thread = &answer["thread"];
            let folder = PathBuf::from(thread["cwd"].as_str().unwrap_or_default());
            let begun = thread["createdAt"].as_i64().unwrap_or_default();
            let mut said = Vec::new();
            self.turns(&known.id, From::Beginning, |turn| {
                said.extend(turn_of_codex(turn, &folder, begun));
                true
            })
            .await?;
            let known = of_codex(&json!([thread]), "").pop().unwrap_or_else(|| known.clone());
            return Ok(Story { title: known.title, folder: known.folder, at: known.at, said });
        }
        let Session { title, folder, at, .. } = known.clone();
        let asked = json!({ "sessionId": known.id, "cwd": folder, "mcpServers": [] });
        let (_, told) = self.ask("session/load", asked).await?;
        let said = story_of_antigravity(&told, Path::new(&folder), &at);
        Ok(Story { title, folder, at, said })
    }

    pub(crate) async fn close(self) {
        self.program.close(Duration::from_secs(5)).await;
    }
}

fn of_codex(listed: &Value, account: &str) -> Vec<Session> {
    let text = |thread: &Value, key: &str| thread[key].as_str().unwrap_or_default().trim().to_owned();
    let threads = listed.as_array().into_iter().flatten();
    let threads = threads.filter_map(|thread| {
        let title =
            Some(text(thread, "name")).filter(|name| !name.is_empty()).unwrap_or_else(|| text(thread, "preview"));
        Some(Session {
            provider: Provider::Codex,
            account_id: account.to_owned(),
            id: thread["id"].as_str()?.to_owned(),
            title: tools::title(&title),
            folder: text(thread, "cwd"),
            project_id: None,
            at: rfc(thread["updatedAt"].as_i64()?),
            live: None,
            chat_id: None,
        })
    });
    threads.filter(|session| !session.title.is_empty()).collect()
}

fn of_antigravity(listed: &Value, account: &str) -> Vec<Session> {
    let sessions = listed.as_array().into_iter().flatten();
    let sessions = sessions.filter_map(|session| {
        let text = |key: &str| session[key].as_str().unwrap_or_default().trim().to_owned();
        Some(Session {
            provider: Provider::Antigravity,
            account_id: account.to_owned(),
            id: session["sessionId"].as_str()?.to_owned(),
            title: tools::title(&text("title")),
            folder: text("cwd"),
            project_id: None,
            at: text("updatedAt"),
            live: None,
            chat_id: None,
        })
    });
    sessions.filter(|session| !session.title.is_empty()).collect()
}

/// What the program tells the model in the name of the person.
fn is_told_by_codex(text: &str) -> bool {
    const TOLD: &[&str] = &[
        "<environment_context>",
        "<user_instructions>",
        "<INSTRUCTIONS>",
        "# AGENTS.md instructions",
        "<turn_aborted>",
        "<user_shell_command>",
        "<subagent_notification>",
        "<skill>",
        "<permissions instructions>",
        "<collaboration_mode>",
    ];
    TOLD.iter().any(|beginning| text.starts_with(beginning))
}

/// `begun`: when the conversation was, for a turn that does not say it of itself.
pub(crate) fn turn_of_codex(turn: &Value, folder: &Path, begun: i64) -> Vec<Said> {
    let at = rfc(turn["startedAt"].as_i64().unwrap_or(begun));
    let mut said = Vec::new();
    for item in turn["items"].as_array().into_iter().flatten() {
        let body = match item["type"].as_str() {
            Some("userMessage") => {
                let parts = item["content"].as_array().into_iter().flatten();
                let words = parts.filter_map(|part| match part["type"].as_str() {
                    Some("text") => part["text"].as_str().map(str::to_owned),
                    Some("image" | "localImage") => Some(word!("[картинка]", "[picture]").into()),
                    _ => None,
                });
                let text = words.collect::<Vec<_>>().join("\n");
                let text = talk::without_ours(&text).to_owned();
                if text.is_empty() || is_told_by_codex(&text) {
                    continue;
                }
                // Said into the work. In a chat every message has an end of its own (`transcript::in_rounds`).
                if !said.is_empty() {
                    said.push((at.clone(), Body::Turn { status: TurnStatus::Done, problem: None, works: None }));
                }
                Body::User { text, to: Vec::new(), files: Vec::new(), repeated: false, offered: false }
            }
            Some("agentMessage") => match item["text"].as_str().filter(|text| !text.trim().is_empty()) {
                Some(text) => Body::Answer { text: text.to_owned() },
                None => continue,
            },
            _ => match codex::describe(item, folder) {
                Some((name, title, _)) => Body::Tool {
                    id: item["id"].as_str().unwrap_or_default().to_owned(),
                    name: name.to_owned(),
                    title: tools::title(&title),
                    about: None,
                    whole: tools::whole(&title, &tools::title(&title)),
                    detail: None,
                    failed: item["status"] == "failed" || item["status"] == "declined",
                },
                None => continue,
            },
        };
        said.push((at.clone(), body));
    }
    let status = match turn["status"].as_str() {
        Some("interrupted") => TurnStatus::Stopped,
        Some("failed") => TurnStatus::Failed,
        _ => TurnStatus::Done,
    };
    said.push((turn["completedAt"].as_i64().map_or(at, rfc), Body::Turn { status, problem: None, works: None }));
    said
}

/// What `session/load` tells again. It does not say when, so everything gets the time of the last word.
fn story_of_antigravity(told: &[Value], folder: &Path, at: &str) -> Vec<Said> {
    let mut said: Vec<Body> = Vec::new();
    let mut message = String::new();
    let end = |said: &mut Vec<Body>| {
        if said.last().is_some_and(|last| !matches!(last, Body::Turn { .. })) {
            said.push(Body::Turn { status: TurnStatus::Done, problem: None, works: None });
        }
    };
    for update in told.iter().map(|message| &message["params"]["update"]) {
        let words = update["content"]["text"].as_str().unwrap_or_default();
        match update["sessionUpdate"].as_str() {
            Some("user_message_chunk") => match said.last_mut() {
                Some(Body::User { text, .. }) => text.push_str(words),
                _ => {
                    end(&mut said);
                    said.push(Body::User {
                        text: words.to_owned(),
                        to: Vec::new(),
                        files: Vec::new(),
                        repeated: false,
                        offered: false,
                    });
                }
            },
            Some("agent_message_chunk") if !words.is_empty() => {
                let of = update["messageId"].as_str().unwrap_or_default();
                match said.last_mut() {
                    Some(Body::Answer { text }) if message == of => text.push_str(words),
                    _ => said.push(Body::Answer { text: words.to_owned() }),
                }
                message = of.to_owned();
            }
            Some("tool_call") => {
                let (name, title) = antigravity::describe(update, folder);
                let id = update["toolCallId"].as_str().unwrap_or_default().to_owned();
                let whole = antigravity::whole_command(update, &title);
                let failed = update["status"] == "failed";
                said.push(Body::Tool { id, name, title, about: None, whole, detail: None, failed });
            }
            _ => {}
        }
    }
    end(&mut said);
    said.retain_mut(|body| {
        let Body::User { text, .. } = body else { return true };
        let theirs = talk::without_ours(text).to_owned();
        // Only this app has said something: that it can go on after a break.
        let is_ours = theirs.is_empty() && !text.is_empty();
        *text = theirs;
        !is_ours
    });
    said.into_iter().map(|body| (at.to_owned(), body)).collect()
}

impl Core {
    pub(crate) fn root_of_claude(&self, account: &AccountRef) -> PathBuf {
        self.accounts().folder(account).unwrap_or_else(|| self.home().join(".claude"))
    }

    /// `project`: only those that were begun in its folder or in one of its working copies.
    pub async fn sessions(self: &Arc<Self>, project: Option<&str>) -> Result<Sessions> {
        let Everything { mut sessions, problems } = self.everywhere().await?;
        let offer = self.offer(&sessions)?;
        // Only now the list is cut: otherwise what is wanted would be lost behind everything else.
        let mut shown: HashMap<String, usize> = HashMap::new();
        sessions.retain(|session| {
            let is_wanted = project.is_none_or(|wanted| session.project_id.as_deref() == Some(wanted));
            let of_this = shown.entry(session.account_id.clone()).or_default();
            *of_this += usize::from(is_wanted);
            is_wanted && *of_this <= MOST
        });
        Ok(Sessions { sessions, problems, offer })
    }

    /// The newest first.
    pub(crate) async fn everywhere(self: &Arc<Self>) -> Result<Everything> {
        let accounts = self.accounts().list().into_iter();
        let asked = accounts.map(|account| {
            let core = self.clone();
            tokio::spawn(async move { (core.sessions_of(&account).await, account) })
        });
        let (mut sessions, mut problems) = (Vec::new(), Vec::new());
        for one in asked.collect::<Vec<_>>() {
            match one.await? {
                (Ok(found), _) => sessions.extend(found),
                (Err(problem), account) => problems.push(Silent {
                    provider: account.provider,
                    account_id: account.id(),
                    problem: format!("{problem:#}"),
                }),
            }
        }
        let mut sessions = self.with_places(sessions)?;
        sessions.sort_by(|a, b| b.at.cmp(&a.at));
        Ok(Everything { sessions, problems })
    }

    async fn sessions_of(self: &Arc<Self>, account: &AccountRef) -> Result<Vec<Session>> {
        if account.provider == Provider::Claude {
            let (core, root, id) = (self.clone(), self.root_of_claude(account), account.id());
            return Ok(tokio::task::spawn_blocking(move || of_claude(&root, &id, core.heads(), false)).await?);
        }
        // Whoever is not there has nothing to tell, and that is no problem.
        if crate::program::find(account.provider.program()).is_none() {
            return Ok(Vec::new());
        }
        let kept =
            self.listed().get(account).filter(|(when, _)| when.elapsed() < FRESH).map(|(_, found)| found.clone());
        if let Some(found) = kept {
            return Ok(found);
        }
        let _at_work = self.at_work();
        let mut talk = Dialogue::open(self, account).await?;
        let listed = talk.list(account).await;
        talk.close().await;
        let listed = listed?;
        self.listed().insert(account.clone(), (Instant::now(), listed.clone()));
        Ok(listed)
    }

    /// The files of Claude Code can be read without starting anything.
    pub(crate) async fn of_claude_alone(self: &Arc<Self>) -> Result<Everything> {
        let mut sessions = Vec::new();
        for account in self.accounts().list().into_iter().filter(|account| account.provider == Provider::Claude) {
            sessions.extend(self.sessions_of(&account).await?);
        }
        Ok(Everything { sessions: self.with_places(sessions)?, problems: Vec::new() })
    }

    /// Where each of them belongs, and which are here already. What Gorynych has begun by itself is left out.
    fn with_places(&self, sessions: Vec<Session>) -> Result<Vec<Session>> {
        let inner = self.lock();
        let projects = inner.store.projects()?;
        let ours = inner.store.sessions()?;
        // Hundreds of them may come from a few folders, and each one is looked at on the disk.
        let mut places: HashMap<String, Option<String>> = HashMap::new();
        let mut left = Vec::new();
        for mut session in sessions {
            let origin = origin(session.provider, &session.id);
            let opened = inner.store.own(&origin)?.and_then(|chat| String::from_utf8(chat).ok());
            // A chat that was erased or thrown away does not keep its conversation.
            session.chat_id = match opened {
                Some(chat) if inner.store.chat(&chat)?.is_some_and(|chat| chat.deleted.is_none()) => Some(chat),
                Some(_) => None,
                None if ours.contains(&session.id) => continue,
                None => None,
            };
            let place = places.entry(session.folder.clone());
            let project = place.or_insert_with_key(|folder| Some(project_of(&projects, Path::new(folder))?.id.clone()));
            session.project_id.clone_from(project);
            left.push(session);
        }
        Ok(left)
    }

    /// Those that are open in a terminal at this moment.
    pub(crate) fn live_sessions(&self) -> Result<Vec<Session>> {
        let claudes = self.accounts().list().into_iter().filter(|account| account.provider == Provider::Claude);
        let mut found = Vec::new();
        for account in claudes {
            found.extend(of_claude(&self.root_of_claude(&account), &account.id(), self.heads(), true));
        }
        self.with_places(found)
    }

    /// Tells the pages when something begins or ends in a terminal, as long as one is open.
    pub fn watch_terminals(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut before = HashSet::new();
            loop {
                let Some(opened) = core.upgrade().map(|core| core.opened()) else { return };
                // At once for the first page: what it was told may be hours old.
                let _ = tokio::time::timeout(WATCH_EVERY, opened.notified()).await;
                let Some(core) = core.upgrade() else { return };
                if !core.somebody_looks() {
                    continue;
                }
                let looked = core.clone();
                let look = tokio::task::spawn_blocking(move || {
                    // Also those that were open a moment ago: their last words come now.
                    let open = looked.open_in_terminals();
                    looked.follow_all(open.union(&before));
                    (looked.live_sessions(), open)
                });
                let Ok((sessions, open)) = look.await else { return };
                before = open;
                if let Ok(sessions) = sessions {
                    core.tell_terminal(sessions);
                }
            }
        });
    }

    fn open_in_terminals(&self) -> HashSet<String> {
        let claudes = self.accounts().list().into_iter().filter(|account| account.provider == Provider::Claude);
        claudes.flat_map(|account| live_of_claude(&self.root_of_claude(&account)).into_keys()).collect()
    }

    /// The chats in which one of these conversations goes on.
    fn follow_all<'a>(&self, sessions: impl Iterator<Item = &'a String>) {
        for session in sessions {
            let chats = self.lock().store.chats_with(&[session, &format!("{COPY_OF}{session}")]);
            chats.unwrap_or_default().iter().for_each(|chat| self.catch_up(chat));
        }
    }

    async fn story(self: &Arc<Self>, account: &AccountRef, id: &str) -> Result<Story> {
        if account.provider == Provider::Claude {
            let (core, account, id) = (self.clone(), account.clone(), id.to_owned());
            return tokio::task::spawn_blocking(move || core.story_of_claude(&account, &id)).await?;
        }
        let _at_work = self.at_work();
        let mut talk = Dialogue::open(self, account).await?;
        let story = async {
            let known = match account.provider {
                Provider::Codex => None,
                // It tells the words alone, and what else there is to know only in its list.
                _ => Some(talk.list(account).await?.into_iter().find(|session| session.id == id)),
            };
            let known = match known {
                Some(found) => found.context(word!("Такого разговора больше нет", "This conversation is gone"))?,
                None => Session::unknown(account, id),
            };
            talk.tell(&known).await
        };
        let story = story.await;
        talk.close().await;
        story
    }

    /// Opens it as a chat. One that is here already is not opened twice.
    pub async fn open_session(self: &Arc<Self>, asked: &OpenSession) -> Result<Chat> {
        let account = AccountRef::parse(&asked.account_id)?;
        if account.provider != asked.provider || !self.accounts().exists(&account) {
            bail!(word!("Такой подписки больше нет", "This subscription is gone"));
        }
        // One at a time: of two presses the second one finds what the first one has opened.
        let _one = self.opening.lock().await;
        let key = asked.key.as_deref().filter(|key| (1..=200).contains(&key.len()));
        if let Some(key) = key {
            let inner = self.lock();
            if let Some(chat) = inner.store.recall(key)? {
                return inner.chat(&chat);
            }
        }
        let origin = origin(asked.provider, &asked.id);
        let known = {
            let inner = self.lock();
            let known = inner.store.own(&origin)?.and_then(|chat| String::from_utf8(chat).ok());
            let known = known.filter(|_| asked.members.is_empty());
            match known
                .map(|chat| inner.store.chat(&chat).map(|row| row.filter(|row| row.deleted.is_none()).map(|_| chat)))
            {
                Some(found) => found?,
                None => None,
            }
        };
        if let Some(chat) = known {
            return self.lock().chat(&chat);
        }
        let story = self.story(&account, &asked.id).await?;
        let folder = PathBuf::from(&story.folder);
        if !folder.is_dir() {
            bail!(say!(
                "Папки {} больше нет, а разговор живёт в ней",
                "The folder {} is gone, and the conversation lives in it",
                folder.display()
            ));
        }
        let is_live = account.provider == Provider::Claude
            && live_of_claude(&self.root_of_claude(&account)).contains_key(&asked.id);
        let project = {
            let projects = self.lock().store.projects()?;
            match project_of(&projects, &folder) {
                Some(project) => project.clone(),
                None => self.add_project(&story.folder)?,
            }
        };
        let mode = asked.mode.unwrap_or(Mode::Program);
        for member in &asked.members {
            if !self.accounts().exists(&AccountRef::parse(&member.account_id)?) {
                bail!(word!("Такой подписки больше нет", "This subscription is gone"));
            }
        }
        let the_same = NewMember { account_id: account.id(), model: None, effort: None, mode, role: None };
        let members = if asked.members.is_empty() { vec![the_same] } else { asked.members.clone() };
        // Two who go on with the same memory would write into one conversation. The first may also be in another chat, or in
        // the trash, from where it can come back.
        let mut is_taken = is_live || self.lock().store.is_used(&asked.id)?;
        let mut with_memory = Vec::new();
        for member in &members {
            let its = AccountRef::parse(&member.account_id)?;
            let mut session = None;
            if its == account {
                let is_copy = std::mem::replace(&mut is_taken, true);
                session = Some(if is_copy { format!("{COPY_OF}{}", asked.id) } else { asked.id.clone() });
            } else if its.provider == Provider::Claude && account.provider == Provider::Claude {
                self.hand_over(&account, &its, &asked.id, &story.folder)?;
                // It may have been given to this one before, for another chat.
                session = Some(format!("{COPY_OF}{}", asked.id));
            }
            with_memory.push(session);
        }
        let how = Arrival { key, archived: false, is_batch: false, most: MOST_SAID };
        self.import(story, &project, &account, &members, with_memory, &origin, &how)
    }

    /// Another subscription of Claude Code goes on with it: each has files of its own. How Codex would find a conversation
    /// that is not from its own folder is not known for certain, so there another one is told in words.
    fn hand_over(&self, from: &AccountRef, to: &AccountRef, id: &str, folder: &str) -> Result<()> {
        put_into_drawer(&file_of_claude(&self.root_of_claude(from), id)?, &self.root_of_claude(to), folder)
    }

    #[expect(clippy::too_many_arguments, reason = "all of it belongs to one conversation")]
    pub(crate) fn import(
        self: &Arc<Self>,
        story: Story,
        project: &Project,
        account: &AccountRef,
        members: &[NewMember],
        with_memory: Vec<Option<String>>,
        origin: &str,
        how: &Arrival,
    ) -> Result<Chat> {
        let Story { title, folder, at, mut said } = story;
        let id = Uuid::new_v4().to_string();
        let left = said.len().saturating_sub(how.most);
        if left > 0 {
            said.drain(..left);
            let text = say!(
                "Начало разговора осталось за пределами этого чата, сам агент его помнит. Записей до этого места: {left}",
                "The beginning of the conversation is not in this chat, the agent itself remembers it. Entries before this point: {left}"
            );
            let first = said.first().map(|(at, _)| at.clone()).unwrap_or_default();
            said.insert(0, (first, Body::Note { text }));
        }
        let inner = self.lock();
        inner.name_works(account, &mut said);
        // A chat without its words, or with old messages that seem to wait for an answer, would be worse than none.
        inner.store.write(|to| {
            // The folder of the conversation, also inside of a project: only there the program finds it again.
            let own_folder = (folder != project.path).then_some(folder.as_str());
            to.add_chat(&id, &project.id, &title, own_folder)?;
            let mut ids = Vec::new();
            for (member, session) in members.iter().zip(&with_memory) {
                let member = inner.add_member(to, &id, member, 0)?;
                if let Some(session) = session {
                    to.set_session(&member, Some(session))?;
                }
                ids.push(member);
            }
            // Whoever has said all of this keeps the name, also when another one goes on.
            let speaker = ids.iter().zip(&with_memory).find(|(_, session)| session.is_some()).map(|(id, _)| id.clone());
            let speaker = match speaker {
                Some(speaker) => speaker,
                None => {
                    let gone = NewMember {
                        account_id: account.id(),
                        model: None,
                        effort: None,
                        mode: Mode::Program,
                        role: None,
                    };
                    let gone = inner.add_member(to, &id, &gone, 0)?;
                    to.remove_member(&gone)?;
                    gone
                }
            };
            self.share_files(said.iter().flat_map(files_of), &id)?;
            let told = to.import(&Imported { chat: &id, member: &speaker, at: &at, said: &said, is_first: true })?;
            let last = told.last().map_or(0, |event| event.seq);
            for (member, session) in ids.iter().zip(&with_memory) {
                // With its memory it knows everything. The others are told in words with the next message.
                if session.is_some() {
                    to.knows(member, last)?;
                    Mark { at: at.clone(), seq: last, ..Mark::default() }.keep(to, member)?;
                }
            }
            to.look(&id, last)?;
            if how.archived {
                to.change_chat(&id, None, Some(true))?;
            }
            if how.is_batch {
                bring::note(to, &id, last, origin)?;
            }
            if let Some(key) = how.key {
                to.remember(key, &id)?;
            }
            to.keep_own(origin, id.as_bytes())?;
            let chat = inner.chat(&id)?;
            to.tell(Push::Chat { chat: chat.clone() });
            Ok(chat)
        })
    }

    /// The person has gone on with this very conversation in a terminal, and it is open there now.
    pub(crate) fn is_open_in_terminal(&self, member: &MemberRow) -> bool {
        let Some(session) = member.session.as_deref().filter(|session| !session.starts_with(COPY_OF)) else {
            return false;
        };
        match member.account.provider {
            Provider::Claude => live_of_claude(&self.root_of_claude(&member.account)).contains_key(session),
            Provider::Antigravity => self.file_of_antigravity(session).is_some_and(|file| is_held_by_another(&file)),
            // It says so by itself when it is asked to go on (codex.rs).
            Provider::Codex => false,
        }
    }

    /// What was said in a terminal since a conversation was last seen here comes into its chat. Only Claude Code lets it be
    /// known where something was said.
    pub fn follow(&self, chat: &str) -> Result<()> {
        let (members, folder) = {
            let inner = self.lock();
            (inner.store.members(chat)?, inner.store.folder_of(chat)?.unwrap_or_default())
        };
        for member in members.iter().filter(|member| member.account.provider == Provider::Claude && !member.busy) {
            let Some(session) = &member.session else { continue };
            // Until a copy has been made, everything that is said there belongs to it. After a place in the middle nothing does.
            let session = match copied(session) {
                Some((_, Some(_))) => continue,
                Some((session, None)) => session,
                None => session,
            };
            let root = self.root_of_claude(&member.account);
            let Ok(file) = file_of_claude(&root, session) else { continue };
            // An answer that is still being written there comes when it is whole.
            if live_of_claude(&root).get(session) == Some(&Live::Working) {
                continue;
            }
            let mark = Mark::of(&self.lock().store, &member.id)?;
            if transcript::has_news(&file, &mark.at)? {
                let keep = |bytes: &[u8]| self.keep_picture(bytes);
                let said = transcript::read_after(&file, Path::new(&folder), &mark.at, &keep)?;
                self.take_in(member, said, &mark, mark.clone())?;
            }
        }
        Ok(())
    }

    pub(crate) fn story_of_claude(&self, account: &AccountRef, id: &str) -> Result<Story> {
        story_of_claude(&self.root_of_claude(account), id, &|bytes| self.keep_picture(bytes))
    }

    /// Up to 0.13 a chat had only the beginning of a command and nothing of what the agent had said about it, and from a terminal it
    /// had no pictures. All of that still stands in the file of the conversation. It comes into the chat when it is opened, once for
    /// each member.
    pub fn retell(&self, chat: &str) -> Result<()> {
        let (members, folder) = {
            let inner = self.lock();
            (inner.store.members(chat)?, inner.store.folder_of(chat)?.unwrap_or_default())
        };
        for member in members.iter().filter(|member| member.account.provider == Provider::Claude) {
            let Some(session) = &member.session else { continue };
            let mark = format!("{RETOLD}{}", member.id);
            if self.lock().store.own(&mark)?.is_some() {
                continue;
            }
            let session = copied(session).map_or(session.as_str(), |(session, _)| session);
            // Claude Code throws a conversation out after a month. Then the chat stays as it is.
            let known = match file_of_claude(&self.root_of_claude(&member.account), session) {
                Ok(file) => Known::read(&file, Path::new(&folder))?,
                Err(_) => Known::default(),
            };
            let keep = |bytes: &[u8]| {
                let file = self.keep_picture(bytes)?;
                self.share_files(std::iter::once(&file), chat).is_ok().then_some(file)
            };
            // What is written down stays as it is until then, so only the reading and the writing need the lock, and not the pictures.
            let told = self.lock().store.told(chat, &member.id)?;
            let complete = |(seq, at, stored): (i64, String, Body)| Some((seq, known.complete(&at, stored, &keep)?));
            let better: Vec<(i64, Body)> = told.into_iter().filter_map(complete).collect();
            let inner = self.lock();
            inner.store.write(|to| {
                to.retell(&better)?;
                to.keep_own(&mark, b"")
            })?;
        }
        Ok(())
    }

    /// The same where a trouble with it must not stop anything else.
    pub fn catch_up(&self, chat: &str) {
        if let Err(problem) = self.follow(chat) {
            note!("the terminal was not followed: {problem:#}");
        }
    }

    /// `before`: how far we were when it was asked for. `now`: how far we are with it.
    pub(crate) fn take_in(&self, member: &MemberRow, mut said: Vec<Said>, before: &Mark, now: Mark) -> Result<()> {
        let inner = self.lock();
        let (chat, id) = (member.chat.as_str(), member.id.as_str());
        // It was read without the lock. Meanwhile somebody may have written here, or another page has taken it in.
        let is_as_it_was = inner.store.member(id)?.as_ref() == Some(member)
            && inner.store.queue(member)?.is_empty()
            && Mark::of(&inner.store, id)? == *before;
        if !is_as_it_was {
            return Ok(());
        }
        let Some((at, _)) = said.last().cloned() else {
            return if now == *before { Ok(()) } else { inner.store.write(|to| now.keep(to, id)) };
        };
        let was_read = !inner.store.is_unread(chat)?;
        inner.name_works(&member.account, &mut said);
        if inner.store.last_of(chat)? != before.seq {
            let first = said.first().map(|(at, _)| at.clone()).unwrap_or_default();
            said.insert(
                0,
                (
                    first,
                    Body::Note {
                        text: word!("Дальше в терминале", "Continued in the terminal").into()
                    },
                ),
            );
        }
        inner.store.write(|to| {
            self.share_files(said.iter().flat_map(files_of), chat)?;
            let events = to.import(&Imported { chat, member: id, at: &at, said: &said, is_first: false })?;
            let seq = events.last().map_or(0, |event| event.seq);
            Mark { at: at.clone(), seq, ..now }.keep(to, id)?;
            if was_read {
                // The person has said it, or sat before it.
                to.look(chat, seq)?;
            }
            events.into_iter().for_each(|event| to.tell(Push::Event { event }));
            to.tell(Push::Chat { chat: inner.chat(chat)? });
            Ok(())
        })?;
        drop(inner);
        self.order_if_there(id, Order::Outgrown);
        Ok(())
    }

    /// How to go on with the conversation of a member in a terminal. The program that waits with it here lets go of it.
    pub fn command_for_terminal(&self, member: &str) -> Result<Option<String>> {
        let (row, folder) = {
            let inner = self.lock();
            let row = inner.store.member(member)?.context(word!("Такого участника нет", "There is no such member"))?;
            let folder = inner.store.folder_of(&row.chat)?;
            (row, folder.context(word!("Такого проекта нет", "There is no such project"))?)
        };
        let session = row.session.filter(|session| !session.starts_with(COPY_OF) && is_a_plain_name(session));
        let Some(session) = session else { return Ok(None) };
        if row.busy {
            bail!(word!(
                "Агент сейчас отвечает. Забрать разговор в терминал можно, когда он закончит",
                "The agent is answering right now. The conversation can go to the terminal when it has finished"
            ));
        }
        let root = self.root_of_claude(&row.account);
        if row.account.provider == Provider::Claude && file_of_claude(&root, &session).is_err() {
            bail!(word!(
                "Claude Code уже стёр этот разговор у себя, поэтому в терминале его не продолжить. Здесь он цел, и продолжить можно здесь",
                "Claude Code has already erased this conversation on its side, so it cannot go on in the terminal. It is all here, and it can go on here"
            ));
        }
        self.order_if_there(member, Order::Rest);
        let quoted = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
        let way = match row.account.provider {
            Provider::Claude => format!("claude --resume {session}"),
            Provider::Codex => format!("codex resume {session}"),
            Provider::Antigravity => format!("agy --conversation {session}"),
        };
        let of_account = self.accounts().environment(&row.account);
        let of_account = of_account.map(|(name, value)| format!("{name}={} ", quoted(&value.to_string_lossy())));
        Ok(Some(format!("cd {} && {}{way}", quoted(&folder), of_account.unwrap_or_default())))
    }
}

/// How far a conversation has come into its chat: the time of the last word from a terminal, and its number here. The rest is
/// for Codex and Antigravity, who are asked what is new (elsewhere.rs).
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct Mark {
    pub at: String,
    pub seq: i64,
    /// Where they keep it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<PathBuf>,
    /// When that was last changed as they were asked, in seconds since 1970.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed: Option<i64>,
    /// The last turn that Codex has told, and when it has begun.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turn: Option<(String, i64)>,
    /// Something was said here while nobody had asked what is new there.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub is_behind: bool,
}

impl Mark {
    fn name(member: &str) -> String {
        format!("{TERMINAL}{member}")
    }

    /// One that was begun here has none, and then everything from a terminal is new.
    pub fn of(store: &Store, member: &str) -> Result<Self> {
        let kept = store.own(&Self::name(member))?;
        Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    pub fn keep(&self, to: &Writing, member: &str) -> Result<()> {
        to.keep_own(&Self::name(member), &serde_json::to_vec(self)?)
    }
}

/// Under this name the store knows where a conversation has gone on.
pub(crate) fn origin(provider: Provider, id: &str) -> String {
    format!("session {} {id}", provider.key())
}

/// The nearest project around a folder, or the one that it is a working copy of.
pub(crate) fn project_of<'a>(projects: &'a [Project], folder: &Path) -> Option<&'a Project> {
    let around = projects.iter().filter(|project| folder.starts_with(&project.path));
    around.max_by_key(|project| project.path.len()).or_else(|| {
        let repository = risk::repository_of(folder)?;
        projects.iter().find(|project| risk::repository_of(Path::new(&project.path)).as_ref() == Some(&repository))
    })
}

/// The longer file begins with everything that is in the shorter one. They may have hundreds of megabytes.
fn goes_on_from(longer: &Path, shorter: &Path) -> Result<bool> {
    let [longer, shorter] = [longer, shorter].map(std::fs::File::open);
    let (longer, shorter) = (longer?, shorter?);
    let size = shorter.metadata()?.len();
    if longer.metadata()?.len() < size {
        return Ok(false);
    }
    let [mut longer, mut shorter] = [longer, shorter].map(|file| BufReader::with_capacity(1 << 20, file));
    let mut left = size;
    while left > 0 {
        let (one, two) = (longer.fill_buf()?, shorter.fill_buf()?);
        let part = one.len().min(two.len());
        if part == 0 || one[..part] != two[..part] {
            return Ok(false);
        }
        longer.consume(part);
        shorter.consume(part);
        left = left.saturating_sub(part as u64);
    }
    Ok(true)
}

pub(crate) fn file_of_claude(root: &Path, id: &str) -> Result<PathBuf> {
    // The id comes from the page and becomes a part of a path.
    Uuid::parse_str(id).ok().context(word!("Такого разговора нет", "There is no such conversation"))?;
    let name = format!("{id}.jsonl");
    let drawers = std::fs::read_dir(root.join("projects")).into_iter().flatten().flatten();
    let files = drawers.map(|drawer| drawer.path().join(&name));
    // After a chat has moved there are two of them, and the longer one goes on.
    let found = files.filter_map(|file| Some((file.metadata().ok()?.len(), file))).max().map(|(_, file)| file);
    found.context(word!("Такого разговора больше нет", "This conversation is gone"))
}

/// Claude Code looks for a conversation only beside the folder in which it is started.
fn put_into_drawer(file: &Path, root: &Path, folder: &str) -> Result<()> {
    let drawer = drawer_of_claude(root, folder);
    std::fs::create_dir_all(&drawer)?;
    let there = drawer.join(file.file_name().unwrap_or_default());
    // What lies there may be the one that has gone on. Only an older state of the same one is replaced.
    if !there.exists() || goes_on_from(file, &there)? {
        std::fs::copy(file, &there)
            .context(word!("Разговор не скопировался", "The conversation could not be copied"))?;
    }
    Ok(())
}

/// The chat goes on in another folder, and this conversation with it. One that is not there any more is told anew.
pub(crate) fn bring_along(root: &Path, id: &str, folder: &str) -> Result<()> {
    match file_of_claude(root, id) {
        Ok(file) if file.parent() != Some(&drawer_of_claude(root, folder)) => put_into_drawer(&file, root, folder),
        _ => Ok(()),
    }
}

/// What has gone along with a message.
fn files_of((_, body): &Said) -> &[Attachment] {
    if let Body::User { files, .. } = body { files } else { &[] }
}

fn story_of_claude(root: &Path, id: &str, keep: Keep) -> Result<Story> {
    let file = file_of_claude(root, id)?;
    let head = transcript::head(&file)?;
    let said = transcript::read(&file, Path::new(&head.folder), keep)?;
    let at = said.last().map(|(at, _)| at.clone()).unwrap_or_default();
    Ok(Story { title: head.title, folder: head.folder, at, said })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_note_of_a_program_that_has_ended_does_not_stand_for_another_with_its_number() {
        let me = json!(std::process::id());
        let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_millis() as u64;
        assert!(is_running(&me, &json!(now)));
        assert!(is_running(&me, &Value::Null), "when it is not told when, the number has to do");
        #[cfg(target_os = "macos")]
        assert!(!is_running(&me, &json!(now - 24 * 3600 * 1000)), "nobody has run these tests for a day");
        assert!(!is_running(&json!(0), &Value::Null) && !is_running(&json!(-1), &Value::Null));
    }

    #[test]
    fn only_a_longer_conversation_that_begins_the_same_goes_on_from_another() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str, text: &[u8]| {
            std::fs::write(dir.path().join(name), text).unwrap();
            dir.path().join(name)
        };
        // Longer than what is read at once.
        let begun = b"line\n".repeat(500_000);
        let [mut gone_on, mut other] = [begun.clone(), begun.clone()];
        gone_on.extend(b"more\n");
        other[2_000_000] = b'x';
        other.extend(b"more\n");
        let (begun, gone_on, other) = (file("begun", &begun), file("gone on", &gone_on), file("other", &other));
        assert!(goes_on_from(&gone_on, &begun).unwrap() && goes_on_from(&begun, &begun).unwrap());
        assert!(!goes_on_from(&begun, &gone_on).unwrap() && !goes_on_from(&other, &begun).unwrap());
    }
}
