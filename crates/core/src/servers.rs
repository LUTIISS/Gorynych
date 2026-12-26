//! What runs for a project and what has run for it: servers that agents have started, those that the person has started in a terminal, and how
//! each is started once more without asking an agent. It is looked at while somebody has the page open (`web/src/servers`), and costs a tenth
//! of a second then. The containers of a project are in `containers.rs`: Docker takes seconds to answer.
//!
//! What is started from here has run on this Mac before, word for word. It is read out of what macOS keeps of a process, and no line of a chat
//! ever becomes a command. The person sees all of it and says yes, the first time. How a server is found that an agent has left is in
//! `left.rs`.

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::core::Core;
use crate::health::family;
use crate::left::{HERE, all_ports, end_all, families, is_an_agent, is_shared, places_of, spoken};
use crate::processes::{self, MARK, Process};
use crate::provider::Provider;
use crate::store::Writing;
use crate::{keys, program, word};

/// Everything about one project.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Servers {
    /// Those that run, the oldest first.
    pub runs: Vec<Server>,
    /// Those that have run here and can be started again, the latest first.
    pub rests: Vec<Resting>,
    /// The programs of the agents, without the servers that they have started.
    pub agents: Vec<AtWork>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    /// As one would say it: `npm run dev`.
    pub name: String,
    /// All of it, as one would type it.
    pub command: String,
    pub folder: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ports: Vec<u16>,
    pub since: String,
    /// In bytes, with everything it has started.
    pub memory: u64,
    /// Of one core, in percent, since somebody has looked before. Missing the first time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processor: Option<u32>,
    /// Missing when the person has started it in a terminal.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    /// Under this name it can be started once more, and what it says is kept when it was started from here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kept: Option<String>,
    pub is_known: bool,
    pub has_log: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resting {
    pub kept: String,
    pub name: String,
    pub command: String,
    pub folder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    /// When it was last seen at work.
    pub at: String,
    /// The person has started it from here already, so nobody asks any more.
    pub is_known: bool,
    pub has_log: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AtWork {
    pub chat_id: String,
    pub member_id: String,
    pub memory: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processor: Option<u32>,
}

/// How a server is started once more.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Kept {
    program: PathBuf,
    words: Vec<String>,
    folder: PathBuf,
    /// What stood around it and is worth something to it: the port, mostly. Never a key.
    #[serde(default)]
    around: Vec<(String, String)>,
    /// Who has started it. Missing when that was the person, in a terminal.
    #[serde(default)]
    member: Option<String>,
    at: String,
    #[serde(default)]
    is_known: bool,
}

/// Under names that begin like this the store has them, and then come the project and a sum of the command. A copy of the chats does not take
/// them along.
const KEPT: &str = "server/";
/// More of them nobody finds again. Those that the person has started stay longer than the others.
const MOST: usize = 12;
/// It is written down only so often that it is still there.
const SEEN_LATELY: Duration = Duration::from_secs(60 * 60);
/// A server that has something against its start says so within this time.
const BEGINNING: Duration = Duration::from_millis(1500);
/// What a server says is kept up to here, and shown from its end.
const LONGEST_LOG: u64 = 4 * 1024 * 1024;
const SHOWN_OF_IT: usize = 64 * 1024;

/// What a server may need from around it. Everything else is found by the server itself in the files of the project, and what is called a key or
/// a token stays where it is.
const AROUND: &[&str] = &[
    "PORT",
    "HOST",
    "NODE_ENV",
    "RAILS_ENV",
    "RACK_ENV",
    "FLASK_APP",
    "FLASK_DEBUG",
    "DJANGO_SETTINGS_MODULE",
    "VIRTUAL_ENV",
];

/// In a terminal nothing of a shell or of an agent belongs to the server that was started there.
fn is_no_part_of_a_server(one: &Process) -> bool {
    const SHELLS: [&str; 8] = ["zsh", "bash", "sh", "fish", "login", "tmux", "screen", "nu"];
    let name = |word: &String| word.trim_start_matches('-').rsplit('/').next().unwrap_or_default().to_owned();
    let is_shell = one.words.first().is_none_or(|word| SHELLS.contains(&name(word).as_str()));
    let runs_a_line = one.words.iter().any(|word| word == "-c");
    let is_agent = one.words.iter().take(2).any(|word| Provider::ALL.iter().any(|of| of.program() == name(word)));
    is_shell && !runs_a_line || is_agent
}

/// A program with windows, like an editor that was opened in the folder. It listens for reasons of its own.
fn is_an_app(one: &Process) -> bool {
    // The Python of macOS comes out of Xcode, and is a server as good as any.
    one.words.first().is_some_and(|word| word.contains("/Applications/") && !word.contains("/Python3.framework/"))
}

/// One that runs, whoever has started it.
struct Found<'a> {
    first: &'a Process,
    all: Vec<&'a Process>,
    ports: Vec<u16>,
    folder: PathBuf,
    /// Missing when it is out of a terminal.
    member: Option<&'a str>,
}

fn ports_of(all: &[&Process], ports: &HashMap<i32, Vec<u16>>) -> Vec<u16> {
    let mut found: Vec<u16> = all.iter().filter_map(|one| ports.get(&one.pid)).flatten().copied().collect();
    found.sort_unstable();
    found.dedup();
    found
}

/// Those that somebody has started in a terminal in one of these folders. Only with a port: everything else there is the matter of whoever sits at
/// that terminal.
fn of_a_terminal<'a>(
    everybody: &'a [Process],
    taken: &HashSet<i32>,
    ports: &HashMap<i32, Vec<u16>>,
    folders: &[PathBuf],
) -> Vec<Found<'a>> {
    let by_pid: HashMap<i32, &Process> = everybody.iter().map(|one| (one.pid, one)).collect();
    let is_inside = |one: &Process| {
        processes::folder_of(one.pid).filter(|place| folders.iter().any(|folder| place.starts_with(folder)))
    };
    let mut found: Vec<Found> = Vec::new();
    for one in everybody.iter().filter(|one| ports.contains_key(&one.pid)) {
        let is_ours = taken.contains(&one.pid) || one.member.is_some() || one.pid == std::process::id() as i32;
        if is_ours || is_an_app(one) || is_shared(one) || is_an_agent(one) || is_no_part_of_a_server(one) {
            continue;
        }
        let Some(folder) = is_inside(one) else { continue };
        // `npm run dev` stands above the one that listens.
        let mut first = one;
        while let Some(above) = by_pid.get(&first.parent).copied()
            && above.pid > 1
            && above.pid != first.pid
            && !is_no_part_of_a_server(above)
            && !is_an_app(above)
            && is_inside(above).is_some()
        {
            first = above;
        }
        if found.iter().any(|known| known.first.pid == first.pid) {
            continue;
        }
        let folder = processes::folder_of(first.pid).unwrap_or(folder);
        let all = family(everybody, first.pid);
        found.push(Found { first, ports: ports_of(&all, ports), all, folder, member: None });
    }
    found
}

/// As one would type it.
fn typed(words: &[String]) -> String {
    let quoted = |word: &String| {
        let is_plain = |letter: char| letter.is_alphanumeric() || "-_./:=@%+,~".contains(letter);
        if !word.is_empty() && word.chars().all(is_plain) {
            word.clone()
        } else {
            format!("'{}'", word.replace('\'', r"'\''"))
        }
    };
    words.iter().map(quoted).collect::<Vec<_>>().join(" ")
}

fn sum_of(words: &[String], folder: &Path) -> String {
    let mut sum = Sha256::new();
    for part in words.iter().map(String::as_bytes).chain([folder.as_os_str().as_encoded_bytes()]) {
        sum.update(part);
        sum.update([0]);
    }
    sum.finalize().iter().take(8).map(|byte| format!("{byte:02x}")).collect()
}

/// A server of Python remembers its folder by its own name, and a temporary one is gone tomorrow.
fn can_begin_again(kept: &Kept) -> bool {
    let is_there = |word: &&String| word.starts_with('/') && word.contains('.');
    let script = kept.words.get(1).filter(is_there);
    kept.folder.is_dir() && kept.program.is_file() && script.is_none_or(|script| Path::new(script).exists())
}

/// The end of what somebody has said, as it is shown.
pub(crate) fn end_of(said: &[u8]) -> String {
    let from = said.len().saturating_sub(SHOWN_OF_IT);
    let end = plain(&String::from_utf8_lossy(&said[from..]));
    // The first line may have lost its beginning.
    if from > 0 { end.split_once('\n').map_or(end.clone(), |(_, rest)| rest.to_owned()) } else { end }
}

/// Without the colours, which only a terminal understands.
fn plain(said: &str) -> String {
    let mut plain = String::with_capacity(said.len());
    let mut letters = said.chars().peekable();
    while let Some(letter) = letters.next() {
        match letter {
            '\u{1b}' if letters.next_if_eq(&'[').is_some() => {
                while letters.next().is_some_and(|letter| !letter.is_ascii_alphabetic()) {}
            }
            '\r' | '\u{1b}' | '\u{7}' => {}
            letter => plain.push(letter),
        }
    }
    plain
}

impl Core {
    fn servers_folder(&self) -> PathBuf {
        self.data().join("servers")
    }

    fn log_of(&self, sum: &str) -> PathBuf {
        self.servers_folder().join(format!("{sum}.log"))
    }

    fn kept_servers(&self, project: &str) -> Result<Vec<(String, Kept)>> {
        let beginning = format!("{KEPT}{project}/");
        let all = self.lock().store.owns(&beginning)?;
        let read = |(name, kept): (String, Vec<u8>)| {
            Some((name.strip_prefix(&beginning)?.to_owned(), serde_json::from_slice(&kept).ok()?))
        };
        Ok(all.into_iter().filter_map(read).collect())
    }

    /// The folder of a project and its working copies: those in which one of its chats works.
    pub(crate) fn folders_of_project(&self, project: &str) -> Result<Vec<PathBuf>> {
        let inner = self.lock();
        let row = inner.store.projects()?.into_iter().find(|one| one.id == project);
        let row = row.context(word!("Такого проекта нет", "There is no such project"))?;
        let mut folders = vec![PathBuf::from(row.path)];
        for chat in inner.store.chats()? {
            if chat.project == project
                && let Some(folder) = chat.folder.map(PathBuf::from)
                && !folders.contains(&folder)
            {
                folders.push(folder);
            }
        }
        // Whoever works in a folder tells it without the links in it.
        Ok(folders.into_iter().map(|folder| folder.canonicalize().unwrap_or(folder)).collect())
    }

    /// Takes some hundredths of a second, so never under the lock.
    fn find_servers<'a>(
        &self,
        project: &str,
        everybody: &'a [Process],
        folders: &[PathBuf],
    ) -> Result<Vec<(Found<'a>, Option<String>)>> {
        let ports = all_ports();
        let families = families(everybody, &self.agents);
        let taken: HashSet<i32> = families.iter().flat_map(|family| family.all.iter().map(|one| one.pid)).collect();
        let own = of_a_person(project);
        let mut found = Vec::new();
        for family in families {
            let has_ports = family.all.iter().any(|one| ports.contains_key(&one.pid));
            if !Self::is_worth_a_word(&family, has_ports) {
                continue;
            }
            let chat = {
                let inner = self.lock();
                let chat = inner.store.chat_of(family.member)?;
                let is_here = chat.as_deref().map(|chat| inner.store.chat(chat)).transpose()?.flatten();
                match is_here.filter(|chat| chat.project == project) {
                    Some(_) => chat,
                    None if family.member == own => None,
                    None => continue,
                }
            };
            let folder = processes::folder_of(family.first.pid).unwrap_or_default();
            let member = Some(family.member);
            found.push((
                Found { first: family.first, ports: ports_of(&family.all, &ports), all: family.all, folder, member },
                chat,
            ));
        }
        found.extend(of_a_terminal(everybody, &taken, &ports, folders).into_iter().map(|one| (one, None)));
        found.sort_by_key(|(one, _)| (one.first.born, one.first.pid));
        Ok(found)
    }

    /// What it needs to begin once more is known only as long as it runs.
    fn remember_server(&self, project: &str, one: &Found, known: &mut Vec<(String, Kept)>) -> Option<String> {
        let words = &one.first.words;
        if one.ports.is_empty() || words.is_empty() || keys::has_a_key(&words.join(" ")) {
            return None;
        }
        let sum = sum_of(words, &one.folder);
        let before = known.iter().find(|(name, _)| *name == sum).map(|(_, kept)| kept.clone());
        let is_fresh = before.as_ref().is_some_and(|kept| {
            let seen = kept.at.parse::<jiff::Timestamp>().unwrap_or_default();
            jiff::Timestamp::now().duration_since(seen).unsigned_abs() < SEEN_LATELY
        });
        if is_fresh {
            return Some(sum);
        }
        let (program, around) = processes::beginning_of(one.first.pid)?;
        let around = around.into_iter().filter(|(name, value)| AROUND.contains(&name.as_str()) && !value.is_empty());
        let member = one.member.filter(|member| *member != of_a_person(project)).map(str::to_owned);
        let kept = Kept {
            program,
            words: words.clone(),
            folder: one.folder.clone(),
            around: around.collect(),
            member: member.or(before.as_ref().and_then(|kept| kept.member.clone())),
            at: jiff::Timestamp::now().to_string(),
            is_known: before.is_some_and(|kept| kept.is_known),
        };
        self.keep_server(project, &sum, kept, known).ok()?;
        Some(sum)
    }

    fn keep_server(&self, project: &str, sum: &str, kept: Kept, known: &mut Vec<(String, Kept)>) -> Result<()> {
        known.retain(|(name, _)| name != sum);
        known.push((sum.to_owned(), kept.clone()));
        known.sort_by(|(_, one), (_, other)| (other.is_known, &other.at).cmp(&(one.is_known, &one.at)));
        let gone: Vec<String> = known.split_off(known.len().min(MOST)).into_iter().map(|(name, _)| name).collect();
        self.lock().store.write(|to| {
            to.keep_own(&format!("{KEPT}{project}/{sum}"), &serde_json::to_vec(&kept)?)?;
            gone.iter().try_for_each(|name| to.forget_own(&format!("{KEPT}{project}/{name}")))
        })?;
        gone.iter().for_each(|name| drop(std::fs::remove_file(self.log_of(name))));
        Ok(())
    }

    /// What runs and what has run. Never under the lock.
    pub fn servers(&self, project: &str) -> Result<Servers> {
        let folders = self.folders_of_project(project)?;
        let everybody = processes::all();
        let found = self.find_servers(project, &everybody, &folders)?;
        let mut known = self.kept_servers(project)?;
        let now = Instant::now();
        let mut looked = self.servers_looked.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let looked = looked.entry(project.to_owned()).or_default();
        let mut servers = Servers::default();
        for (one, chat_id) in &found {
            let kept = self.remember_server(project, one, &mut known);
            let since = jiff::Timestamp::from_microsecond(one.first.born).unwrap_or_default().to_string();
            servers.runs.push(Server {
                id: format!("{}-{}", one.first.pid, one.first.born),
                name: spoken(&one.first.words),
                command: typed(&one.first.words),
                folder: one.folder.display().to_string(),
                ports: one.ports.clone(),
                since,
                memory: one.all.iter().map(|one| processes::memory(one.pid)).sum(),
                processor: looked.share(&one.all, now),
                chat_id: chat_id.clone(),
                is_known: kept
                    .as_ref()
                    .is_some_and(|sum| known.iter().any(|(name, kept)| name == sum && kept.is_known)),
                has_log: kept.as_ref().is_some_and(|sum| self.tidy_log(sum)),
                kept,
            });
        }
        let at_work: HashSet<i32> = found.iter().flat_map(|(one, _)| one.all.iter().map(|one| one.pid)).collect();
        for (pid, member) in self.agents.members() {
            let Some(chat_id) = self.chat_in(project, &member)? else { continue };
            let mut own = family(&everybody, pid);
            own.retain(|one| !at_work.contains(&one.pid));
            let memory = own.iter().map(|one| processes::memory(one.pid)).sum();
            servers.agents.push(AtWork { chat_id, member_id: member, memory, processor: looked.share(&own, now) });
        }
        looked.forget_the_rest(now);
        servers.agents.sort_by(|one, other| (&one.chat_id, &one.member_id).cmp(&(&other.chat_id, &other.member_id)));
        let runs: HashSet<&String> = servers.runs.iter().filter_map(|one| one.kept.as_ref()).collect();
        for (sum, kept) in known.iter().filter(|(sum, kept)| !runs.contains(sum) && can_begin_again(kept)) {
            servers.rests.push(Resting {
                kept: sum.clone(),
                name: spoken(&kept.words),
                command: typed(&kept.words),
                folder: kept.folder.display().to_string(),
                chat_id: kept.member.as_deref().map(|member| self.chat_in(project, member)).transpose()?.flatten(),
                at: kept.at.clone(),
                is_known: kept.is_known,
                has_log: self.tidy_log(sum),
            });
        }
        servers.rests.sort_by(|one, other| other.at.cmp(&one.at));
        Ok(servers)
    }

    /// Where a server or a container of this project answers at a port, for whoever shows it on another device. Whatever else listens on this Mac is
    /// nobody's business there. Takes some hundredths of a second, and with containers a second or two.
    pub async fn places_of_site(self: &Arc<Self>, project: &str, port: u16) -> Result<Vec<SocketAddr>> {
        let (core, own) = (self.clone(), project.to_owned());
        let of_a_server = tokio::task::spawn_blocking(move || -> Result<Vec<SocketAddr>> {
            let folders = core.folders_of_project(&own)?;
            let everybody = processes::all();
            let found = core.find_servers(&own, &everybody, &folders)?;
            let Some((one, _)) = found.iter().find(|(one, _)| one.ports.contains(&port)) else { return Ok(Vec::new()) };
            Ok(places_of(&one.all.iter().map(|one| one.pid).collect::<Vec<_>>(), port))
        });
        let places = of_a_server.await??;
        if !places.is_empty() {
            return Ok(places);
        }
        let containers = self.containers(project).await?;
        ensure!(
            containers.all.iter().any(|one| one.runs && one.ports.contains(&port)),
            word!(
                "На этом порту у проекта сейчас ничего не работает",
                "Nothing of this project is running at this port right now"
            )
        );
        Ok(HERE.map(|at| SocketAddr::new(at, port)).into())
    }

    fn chat_in(&self, project: &str, member: &str) -> Result<Option<String>> {
        let inner = self.lock();
        let Some(chat) = inner.store.chat_of(member)? else { return Ok(None) };
        Ok(inner.store.chat(&chat)?.filter(|chat| chat.project == project).map(|_| chat))
    }

    /// Whether there is one. A server may talk for days, so what is too long begins anew: it always writes at the end of the file.
    fn tidy_log(&self, sum: &str) -> bool {
        let path = self.log_of(sum);
        let Ok(about) = std::fs::metadata(&path) else { return false };
        if about.len() > LONGEST_LOG
            && let Ok(file) = std::fs::OpenOptions::new().write(true).open(&path)
        {
            let _ = file.set_len(0);
        }
        true
    }

    /// The end of what a server has said since it was started from here.
    pub fn server_log(&self, project: &str, sum: &str) -> Result<String> {
        ensure!(self.kept_servers(project)?.iter().any(|(name, _)| name == sum), gone());
        Ok(end_of(&std::fs::read(self.log_of(sum)).unwrap_or_default()))
    }

    /// Ends one with everything it has started. The person has asked for it.
    pub fn end_server(&self, project: &str, id: &str) -> Result<()> {
        let folders = self.folders_of_project(project)?;
        let everybody = processes::all();
        let found = self.find_servers(project, &everybody, &folders)?;
        let one = found.iter().find(|(one, _)| format!("{}-{}", one.first.pid, one.first.born) == id);
        let (one, _) = one.context(word!("Эта программа уже закончилась", "This program has ended already"))?;
        let mut known = self.kept_servers(project)?;
        self.remember_server(project, one, &mut known);
        end_all(&one.all);
        self.look_for_left();
        Ok(())
    }

    /// Starts one that has run here before. `agreed`: the person has seen the whole command and has said yes to it.
    pub async fn start_server(self: &Arc<Self>, project: &str, sum: &str, agreed: bool) -> Result<()> {
        let mut known = self.kept_servers(project)?;
        let (_, kept) = known.iter().find(|(name, _)| name == sum).cloned().with_context(gone)?;
        if !kept.is_known && !agreed {
            bail!(word!("Сначала посмотри, что запустится", "Look first at what will be started"));
        }
        ensure!(
            can_begin_again(&kept),
            word!("Папки или программы уже нет на месте", "The folder or the program is not there any more")
        );
        let core = self.clone();
        let (own, words, folder) = (project.to_owned(), kept.words.clone(), kept.folder.clone());
        let is_there = tokio::task::spawn_blocking(move || -> Result<bool> {
            let folders = core.folders_of_project(&own)?;
            let everybody = processes::all();
            let found = core.find_servers(&own, &everybody, &folders)?;
            Ok(found.iter().any(|(one, _)| one.first.words == words && one.folder == folder))
        });
        ensure!(!is_there.await??, word!("Он уже работает", "It is running already"));

        std::fs::create_dir_all(self.servers_folder())?;
        let path = self.log_of(sum);
        let _ = std::fs::remove_file(&path);
        // At the end, always: then the file can be emptied under it.
        let log = std::fs::OpenOptions::new().create(true).append(true).open(&path)?;
        let mut run = program::command(&kept.program);
        run.arg0(&kept.words[0]).args(&kept.words[1..]).current_dir(&kept.folder).envs(kept.around.clone());
        run.env(MARK, kept.member.clone().unwrap_or_else(|| of_a_person(project)));
        run.stdin(Stdio::null()).stdout(log.try_clone()?).stderr(log);
        let mut child =
            run.spawn().context(word!("Не удалось запустить программу", "The program could not be started"))?;
        if let Ok(end) = tokio::time::timeout(BEGINNING, child.wait()).await {
            let said = self.server_log(project, sum)?;
            let last: Vec<&str> = said.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
            let last = last[last.len().saturating_sub(3)..].join("\n");
            let why = if last.is_empty() { end.map(|end| end.to_string()).unwrap_or_default() } else { last };
            bail!(crate::say!("Сразу закончился: {why}", "It ended at once: {why}"));
        }
        // Somebody has to wait for its end, or a dead one stays in the list of macOS. It goes on without this app.
        tokio::spawn(async move { child.wait().await });
        let kept = Kept { is_known: true, at: jiff::Timestamp::now().to_string(), ..kept };
        self.keep_server(project, sum, kept, &mut known)?;
        self.may_have_left();
        Ok(())
    }

    /// Ends it and starts it once more.
    pub async fn restart_server(self: &Arc<Self>, project: &str, id: &str, agreed: bool) -> Result<()> {
        let core = self.clone();
        let (own, wanted) = (project.to_owned(), id.to_owned());
        let sum = tokio::task::spawn_blocking(move || -> Result<String> {
            let servers = core.servers(&own)?;
            let one = servers.runs.into_iter().find(|one| one.id == wanted);
            let one = one.context(word!("Эта программа уже закончилась", "This program has ended already"))?;
            let sum = one.kept.with_context(|| {
                word!(
                    "Заново его может запустить только тот, кто запускал",
                    "Only whoever has started it can start it again"
                )
            })?;
            ensure!(
                one.is_known || agreed,
                word!("Сначала посмотри, что запустится", "Look first at what will be started")
            );
            core.end_server(&own, &wanted)?;
            Ok(sum)
        });
        self.start_server(project, &sum.await??, agreed).await
    }

    /// It is not offered any more, until it runs once again.
    pub fn forget_server(&self, project: &str, sum: &str) -> Result<()> {
        ensure!(self.kept_servers(project)?.iter().any(|(name, _)| name == sum), gone());
        self.lock().store.write(|to| to.forget_own(&format!("{KEPT}{project}/{sum}")))?;
        let _ = std::fs::remove_file(self.log_of(sum));
        Ok(())
    }
}

/// The project is removed. The files with what they have said go at the next start (`tidy_files`).
pub(crate) fn forget_servers(to: &Writing, project: &str) -> Result<()> {
    for (name, _) in to.owns(&format!("{KEPT}{project}/"))? {
        to.forget_own(&name)?;
    }
    Ok(())
}

fn gone() -> &'static str {
    word!("Этой команды здесь больше нет", "This command is not here any more")
}

/// The mark of a server that the person had started in a terminal, when it was started again from here.
fn of_a_person(project: &str) -> String {
    format!("project:{project}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_editor_is_no_server_and_the_python_of_xcode_is() {
        let of = |word: &str| {
            let words = vec![word.to_owned()];
            Process { pid: 1, parent: 0, group: 1, born: 0, member: None, words }
        };
        assert!(is_an_app(&of("/Applications/Cursor.app/Contents/MacOS/Cursor")));
        let python = "/Applications/Xcode.app/Contents/Developer/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app/Contents/MacOS/Python";
        assert!(!is_an_app(&of(python)) && !is_an_app(&of("/opt/homebrew/bin/node")));
    }

    #[test]
    fn a_command_is_shown_as_one_would_type_it() {
        let words = |all: &[&str]| all.iter().map(|word| (*word).to_owned()).collect::<Vec<_>>();
        assert_eq!(typed(&words(&["npm", "run", "dev", "--", "--port=5173"])), "npm run dev -- --port=5173");
        assert_eq!(typed(&words(&["node", "мой сервер.js", "", "it's"])), r"node 'мой сервер.js' '' 'it'\''s'");
    }

    #[test]
    fn what_a_server_writes_is_shown_from_its_end_and_without_colours() {
        assert_eq!(end_of(b"\x1b[32mready\x1b[0m at 5173\r\n\x07"), "ready at 5173\n");
        let long = "строка\n".repeat(20_000);
        let end = end_of(long.as_bytes());
        assert!(end.len() < SHOWN_OF_IT + 20 && end.lines().all(|line| line == "строка"), "no half of a line");
    }
}
