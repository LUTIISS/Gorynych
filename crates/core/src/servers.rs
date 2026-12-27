//! What runs for a project and what has run for it: servers that agents have started, those that the person has started in a terminal, and how
//! each is started once more without asking an agent. It is looked at while somebody has the page open (`web/src/servers`), and costs a tenth
//! of a second then. The containers of a project are in `containers.rs`: Docker takes seconds to answer.
//!
//! What is started from here has run on this Mac before, word for word. It is read out of what macOS keeps of a process, and no line of a chat
//! ever becomes a command. The person sees all of it and says yes, the first time. How a server is found that an agent has left is in
//! `left.rs`.

use std::collections::{HashMap, HashSet};
use std::io::{Read as _, Seek as _, SeekFrom, Write as _};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::core::Core;
use crate::cut;
use crate::health::family;
use crate::left::{HERE, all_ports, end_all, families, is_an_agent, is_open, is_shared, places_of, spoken};
use crate::processes::{self, MARK, Process};
use crate::program::{self, LastWords};
use crate::provider::Provider;
use crate::store::Writing;
use crate::tools::seen;
use crate::{keys, word};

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
/// More that rest nobody finds again. Those that the person has started stay longer than the others.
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
    seen(&words.iter().map(quoted).collect::<Vec<_>>().join(" "))
}

/// What of the words of a program may be shown. A key and a password are nobody's business there, and whoever has one among its words is not
/// remembered at all.
fn without_keys(words: &[String]) -> Vec<String> {
    const COVERED: &str = "...";
    /// The last part of a name says what it is: `--db-password`, but not `--max-tokens` and `--keyboard`.
    const CALLED: [&str; 7] = ["password", "passwd", "pass", "secret", "token", "key", "apikey"];
    let is_called_so = |name: &str| {
        let name = name.to_lowercase();
        name.rsplit(['-', '_']).next().is_some_and(|last| CALLED.contains(&last))
    };
    // `--key ./server.key` names a file, and what is in it stays there.
    let is_a_file = |value: &str| value.contains('/') || value.ends_with(".pem") || value.ends_with(".key");
    // `postgres://shop:PASSWORD@localhost/shop`
    let has_a_password = |value: &str| {
        let host = value.split_once("://").and_then(|(_, rest)| rest.split('/').next());
        host.and_then(|host| host.rsplit_once('@')).is_some_and(|(who, _)| who.contains(':'))
    };
    let mut is_awaited = false;
    let cover = |word: &String| {
        let was_awaited = std::mem::replace(&mut is_awaited, false) && !word.starts_with('-') && !is_a_file(word);
        let (name, value) = word.split_once('=').unwrap_or(("", word));
        is_awaited = name.is_empty() && word.starts_with('-') && is_called_so(word);
        if was_awaited {
            COVERED.to_owned()
        } else if has_a_password(value) || keys::has_a_key(value) || is_called_so(name) && !is_a_file(value) {
            if name.is_empty() { COVERED.to_owned() } else { format!("{name}={COVERED}") }
        } else {
            word.clone()
        }
    };
    words.iter().map(cover).collect()
}

/// Every process of a family that is told something by whoever has started it, the nearest to the first one before the others.
fn told<'a>(one: &'a Found) -> impl Iterator<Item = HashMap<String, String>> + 'a {
    let mut row = vec![one.first.pid];
    let rows = std::iter::from_fn(move || {
        let next: Vec<i32> = one.all.iter().filter(|kid| row.contains(&kid.parent)).map(|kid| kid.pid).collect();
        row = next.into_iter().filter(|pid| *pid != one.first.pid).collect();
        (!row.is_empty()).then(|| row.clone())
    });
    // Two that call each other the parent are no reason to look for ever.
    rows.take(one.all.len()).flatten().filter_map(|pid| Some(processes::beginning_of(pid)?.2.into_iter().collect()))
}

/// npm writes a title over its words, `npm run dev`, also when it was called as `npx`. The title has all of them but those that begin with a dash
/// and are for npm itself. Which npm it was, and for which package, it tells whatever it starts. A shell of macOS shows none of that, and what
/// that shell has started does. As npm 11.19 does it, 27.12.2026.
fn of_npm(title: &str, folder: &Path, told: &HashMap<String, String>) -> Option<(PathBuf, Vec<String>, PathBuf)> {
    let mut words: Vec<String> = title.split(' ').filter(|word| !word.is_empty()).map(str::to_owned).collect();
    // It covers what it takes for a key.
    if words.first().is_none_or(|word| word != "npm") || words.len() < 2 || title.contains("***") {
        return None;
    }
    let npm = PathBuf::from(told.get("npm_execpath")?);
    // Whatever begins with a dash there has stood behind two of them, and without those npm would keep it for itself.
    if let Some(at) = words.iter().position(|word| word.starts_with('-')) {
        words.insert(at, "--".into());
    }
    // `npm run dev -w web` and `npm --prefix web run dev` are the same as `npm run dev` in that folder.
    let package = Path::new(told.get("npm_package_json")?).parent()?;
    let folder = if folder.starts_with(package) { folder } else { package };
    let program = match program::find("npm").filter(|found| is_same_file(found, &npm)) {
        Some(found) => found,
        None => {
            words.splice(..1, ["node".to_owned(), npm.to_str()?.to_owned()]);
            PathBuf::from(told.get("npm_node_execpath")?)
        }
    };
    Some((program, words, folder.to_owned()))
}

/// Each by its `sum`.
type Known = Vec<(String, Kept)>;

impl Kept {
    /// Of everything that decides what will run. A yes is for all of it: another program can call itself by the same words.
    fn sum(&self) -> String {
        let all = serde_json::to_vec(&(&self.program, &self.words, &self.folder, &self.around)).unwrap_or_default();
        Sha256::digest(all).iter().take(8).map(|byte| format!("{byte:02x}")).collect()
    }

    /// As one would type it to get exactly this: with what stands around it, and with the way to the program where its first word is only a name.
    fn whole(&self) -> String {
        let is_that = |word: &str| program::find(word).is_some_and(|found| is_same_file(&found, &self.program));
        let first = self.words.first().filter(|word| is_that(word) || is_same_file(Path::new(word), &self.program));
        let first = first.cloned().unwrap_or_else(|| self.program.display().to_string());
        let around = self.around.iter().map(|(name, value)| format!("{name}={value}"));
        typed(&around.chain([first]).chain(self.words.iter().skip(1).cloned()).collect::<Vec<_>>())
    }

    /// How one that runs was started. Nothing when nobody can say that any more, and nothing with a key among its words.
    fn of(project: &str, one: &Found) -> Option<Self> {
        if one.ports.is_empty() {
            return None;
        }
        let (mut program, mut words, around) = processes::beginning_of(one.first.pid)?;
        let mut folder = one.folder.clone();
        // Several programs write a title over their words, and then only the first is left of them.
        if words.len() > 1 && words[1..].iter().all(String::is_empty) {
            (program, words, folder) = told(one).find_map(|told| of_npm(&words[0], &folder, &told))?;
        }
        if words.is_empty() || without_keys(&words) != words {
            return None;
        }
        let around = around.into_iter().filter(|(name, value)| AROUND.contains(&name.as_str()) && !value.is_empty());
        Some(Self {
            program,
            words,
            folder,
            around: around.collect(),
            member: one.member.filter(|member| *member != of_a_person(project)).map(str::to_owned),
            at: jiff::Timestamp::now().to_string(),
            is_known: false,
        })
    }

    fn was_seen_lately(&self) -> bool {
        let seen = self.at.parse::<jiff::Timestamp>().unwrap_or_default();
        jiff::Timestamp::now().duration_since(seen).unsigned_abs() < SEEN_LATELY
    }
}

/// Takes out those that are too many, and says which. Whatever runs does not count.
fn forget_the_oldest(known: &mut Known, runs: &HashSet<String>) -> Vec<String> {
    let mut rest: Vec<(bool, String, String)> = known
        .iter()
        .filter(|(sum, _)| !runs.contains(sum))
        .map(|(sum, kept)| (kept.is_known, kept.at.clone(), sum.clone()))
        .collect();
    rest.sort_by(|one, other| other.cmp(one));
    let gone: Vec<String> = rest.into_iter().skip(MOST).map(|(_, _, sum)| sum).collect();
    known.retain(|(sum, _)| !gone.contains(sum));
    gone
}

fn is_same_file(one: &Path, other: &Path) -> bool {
    one.is_absolute() && one.canonicalize().is_ok_and(|one| other.canonicalize().is_ok_and(|other| one == other))
}

/// A server of Python remembers its folder by its own name, and a temporary one is gone tomorrow.
fn can_begin_again(kept: &Kept) -> bool {
    let is_there = |word: &&String| word.starts_with('/') && word.contains('.');
    let script = kept.words.get(1).filter(is_there);
    kept.folder.is_dir() && kept.program.is_file() && script.is_none_or(|script| Path::new(script).exists())
}

fn tail(path: &Path, most: usize) -> std::io::Result<Vec<u8>> {
    let mut file = std::fs::File::open(path)?;
    let from = file.metadata()?.len().saturating_sub(most as u64);
    file.seek(SeekFrom::Start(from))?;
    let mut end = Vec::new();
    file.take(most as u64).read_to_end(&mut end)?;
    Ok(end)
}

/// Of what is too long only the end stays. Whoever writes there does so at the end of the file, wherever that is by then.
fn shorten(log: &Path) -> std::io::Result<()> {
    if std::fs::metadata(log)?.len() > LONGEST_LOG {
        let end = tail(log, SHOWN_OF_IT)?;
        let mut file = std::fs::OpenOptions::new().append(true).open(log)?;
        file.set_len(0)?;
        file.write_all(&end)?;
    }
    Ok(())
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

/// One that somebody still writes into stays: without its name it would grow where nobody finds it.
fn drop_log(log: &Path) {
    if log.exists() && !is_open(log) {
        let _ = std::fs::remove_file(log);
    }
}

impl Core {
    fn servers_folder(&self) -> PathBuf {
        self.data().join("servers")
    }

    fn log_of(&self, sum: &str) -> PathBuf {
        self.servers_folder().join(format!("{sum}.log"))
    }

    fn kept_servers(&self, project: &str) -> Result<Known> {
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

    /// What each needs to begin once more is known only as long as it runs. Gives all that are known, and the name of each of these.
    fn remember_servers(&self, project: &str, found: &[&Found]) -> Result<(Known, Vec<Option<String>>)> {
        let mut known = self.kept_servers(project)?;
        let mut news = Vec::new();
        let mut sums = Vec::new();
        for one in found {
            let Some(mut now) = Kept::of(project, one) else {
                sums.push(None);
                continue;
            };
            let sum = now.sum();
            let before = known.iter().position(|(name, _)| *name == sum);
            if !before.is_some_and(|at| known[at].1.was_seen_lately()) {
                if let Some((_, before)) = before.map(|at| known.swap_remove(at)) {
                    (now.member, now.is_known) = (now.member.or(before.member), before.is_known);
                }
                known.push((sum.clone(), now));
                news.push(sum.clone());
            }
            sums.push(Some(sum));
        }
        self.keep_servers(project, &mut known, &news, &sums.iter().flatten().cloned().collect())?;
        Ok((known, sums))
    }

    fn keep_servers(&self, project: &str, known: &mut Known, news: &[String], runs: &HashSet<String>) -> Result<()> {
        let gone = forget_the_oldest(known, runs);
        if news.is_empty() && gone.is_empty() {
            return Ok(());
        }
        self.lock().store.write(|to| {
            for (sum, kept) in known.iter().filter(|(sum, _)| news.contains(sum)) {
                to.keep_own(&format!("{KEPT}{project}/{sum}"), &serde_json::to_vec(kept)?)?;
            }
            gone.iter().try_for_each(|sum| to.forget_own(&format!("{KEPT}{project}/{sum}")))
        })?;
        gone.iter().for_each(|sum| drop_log(&self.log_of(sum)));
        Ok(())
    }

    /// What runs and what has run. Never under the lock.
    pub fn servers(&self, project: &str) -> Result<Servers> {
        let folders = self.folders_of_project(project)?;
        let everybody = processes::all();
        let found = self.find_servers(project, &everybody, &folders)?;
        let all: Vec<&Found> = found.iter().map(|(one, _)| one).collect();
        // On a full disk nothing can be written down, and what runs is told all the same.
        let (known, sums) = self
            .remember_servers(project, &all)
            .or_else(|_| anyhow::Ok((self.kept_servers(project)?, vec![None; all.len()])))?;
        let now = Instant::now();
        let mut looked = self.servers_looked.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let looked = looked.entry(project.to_owned()).or_default();
        let mut servers = Servers::default();
        for ((one, chat_id), sum) in found.iter().zip(sums) {
            let since = jiff::Timestamp::from_microsecond(one.first.born).unwrap_or_default().to_string();
            let kept = sum.as_ref().and_then(|sum| known.iter().find(|(name, _)| name == sum)).map(|(_, kept)| kept);
            let shown = kept.map_or_else(|| without_keys(&one.first.words), |kept| kept.words.clone());
            servers.runs.push(Server {
                id: format!("{}-{}", one.first.pid, one.first.born),
                name: seen(&spoken(&shown)),
                command: kept.map_or_else(|| typed(&shown), Kept::whole),
                folder: kept.map_or(&one.folder, |kept| &kept.folder).display().to_string(),
                ports: one.ports.clone(),
                since,
                memory: one.all.iter().map(|one| processes::memory(one.pid)).sum(),
                processor: looked.share(&one.all, now),
                chat_id: chat_id.clone(),
                is_known: kept.is_some_and(|kept| kept.is_known),
                has_log: sum.as_ref().is_some_and(|sum| self.log_of(sum).exists()),
                kept: sum,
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
                name: seen(&spoken(&kept.words)),
                command: kept.whole(),
                folder: kept.folder.display().to_string(),
                chat_id: kept.member.as_deref().map(|member| self.chat_in(project, member)).transpose()?.flatten(),
                at: kept.at.clone(),
                is_known: kept.is_known,
                has_log: self.log_of(sum).exists(),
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
        let asked = self.ask_docker(project).await?;
        if asked.is_silent {
            bail!(Silent);
        }
        ensure!(
            asked.found.all.iter().any(|one| one.runs && one.ports.contains(&port)),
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

    /// By the clock, whether anybody looks or not: a server may talk for days.
    pub(crate) fn shorten_logs(&self) {
        for log in std::fs::read_dir(self.servers_folder()).into_iter().flatten().flatten() {
            let _ = shorten(&log.path());
        }
    }

    /// Those of servers that nobody knows any more, and with them those of projects that were removed.
    pub(crate) fn forget_logs(&self) -> Result<()> {
        let known = self.lock().store.owns(KEPT)?;
        let is_known = |log: &Path| {
            let sum = log.file_stem().unwrap_or_default().to_string_lossy();
            known.iter().any(|(name, _)| name.rsplit('/').next() == Some(&*sum))
        };
        let logs = std::fs::read_dir(self.servers_folder()).into_iter().flatten().flatten().map(|log| log.path());
        logs.filter(|log| !is_known(log)).for_each(|log| drop_log(&log));
        Ok(())
    }

    /// The end of what a server has said since it was started from here.
    pub fn server_log(&self, project: &str, sum: &str) -> Result<String> {
        ensure!(self.kept_servers(project)?.iter().any(|(name, _)| name == sum), gone());
        // One letter more than is shown says that something stands before it.
        Ok(end_of(&tail(&self.log_of(sum), SHOWN_OF_IT + 1).unwrap_or_default()))
    }

    /// Ends one with everything it has started. The person has asked for it.
    pub fn end_server(&self, project: &str, id: &str) -> Result<()> {
        let folders = self.folders_of_project(project)?;
        let everybody = processes::all();
        let found = self.find_servers(project, &everybody, &folders)?;
        let one = found.iter().find(|(one, _)| format!("{}-{}", one.first.pid, one.first.born) == id);
        let (one, _) = one.context(word!("Эта программа уже закончилась", "This program has ended already"))?;
        // All that run, so that none of them is taken for one that rests.
        let _ = self.remember_servers(project, &found.iter().map(|(one, _)| one).collect::<Vec<_>>());
        end_all(&one.all);
        self.look_for_left();
        Ok(())
    }

    /// Starts one that has run here before. `agreed`: the person has seen the whole command and has said yes to it.
    pub async fn start_server(self: &Arc<Self>, project: &str, sum: &str, agreed: bool) -> Result<()> {
        // What is started from here is held with everybody else, so it does not begin either.
        cut::ask_for_the_net()?;
        // Two presses, from the phone and from the Mac, are one server.
        let _alone = self.starts_a_server.lock().await;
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
        let own = project.to_owned();
        let runs = tokio::task::spawn_blocking(move || -> Result<HashSet<String>> {
            let folders = core.folders_of_project(&own)?;
            let everybody = processes::all();
            let found = core.find_servers(&own, &everybody, &folders)?;
            Ok(found.iter().filter_map(|(one, _)| Some(Kept::of(&own, one)?.sum())).collect())
        });
        let mut runs = runs.await??;
        ensure!(!runs.contains(sum), word!("Он уже работает", "It is running already"));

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
            bail!(LastWords(crate::say!("Сразу закончился: {why}", "It ended at once: {why}")));
        }
        // Somebody has to wait for its end, or a dead one stays in the list of macOS. It goes on without this app.
        tokio::spawn(async move { child.wait().await });
        known.retain(|(name, _)| name != sum);
        known.push((sum.to_owned(), Kept { is_known: true, at: jiff::Timestamp::now().to_string(), ..kept }));
        runs.insert(sum.to_owned());
        self.keep_servers(project, &mut known, &[sum.to_owned()], &runs)?;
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
            // Asked before it is ended, or it would be gone for good.
            let known = core.kept_servers(&own)?;
            ensure!(
                known.iter().any(|(name, kept)| *name == sum && can_begin_again(kept)),
                word!("Папки или программы уже нет на месте", "The folder or the program is not there any more")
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
        drop_log(&self.log_of(sum));
        Ok(())
    }
}

/// Docker runs and has not answered, so nobody can say what stands at a port.
#[derive(Debug)]
pub struct Silent;

impl std::fmt::Display for Silent {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(word!("Docker сейчас не отвечает", "Docker does not answer right now"))
    }
}

impl std::error::Error for Silent {}

/// The project is removed. The files with what they have said go at the next start, or some hours later (`forget_logs`).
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

    fn all(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn a_letter_that_nobody_sees_is_written_out() {
        assert_eq!(typed(&all(&["node", "\u{202e}sj.exe"])), r"node '\u{202e}sj.exe'");
    }

    #[test]
    fn a_key_is_covered_and_what_only_sounds_like_one_is_not() {
        let covered = |words: &[&str]| without_keys(&all(words)).join(" ");
        let key = format!("sk-ant-{}", "a1B2c3D4e5F6g7H8i9J0");
        assert_eq!(covered(&["shop", &key, &format!("--x={key}")]), "shop ... --x=...");
        assert_eq!(covered(&["shop", "--password", "x", "--db", "redis://:x@host/1"]), "shop --password ... --db ...");
        let harmless = [
            "shop",
            "--max-tokens=5",
            "--key",
            "./server.key",
            "--key=cert.pem",
            "--token",
            "--open",
            "postgres://shop@db/x",
        ];
        assert_eq!(covered(&harmless), harmless.join(" "));
    }

    #[test]
    fn npm_is_started_in_the_folder_of_its_package_and_with_what_was_not_for_itself() {
        let told = |package: &str| {
            let told =
                [("npm_execpath", "/n/npm-cli.js"), ("npm_node_execpath", "/n/node"), ("npm_package_json", package)];
            told.map(|(name, value)| (name.to_owned(), value.to_owned())).into()
        };
        let of = |title: &str, package: &str| {
            let (program, words, folder) = of_npm(title, Path::new("/shop/src"), &told(package))?;
            Some(format!("{} {} in {}", program.display(), words[1..].join(" "), folder.display()))
        };
        // It looks for its package upwards by itself. `-w web` stands in no title.
        let here = |words: &str, folder: &str| Some(format!("/n/node /n/npm-cli.js {words} in {folder}"));
        assert_eq!(of("npm run dev", "/shop/package.json"), here("run dev", "/shop/src"));
        assert_eq!(of("npm run dev", "/shop/web/package.json"), here("run dev", "/shop/web"));
        assert_eq!(of("npm exec vite --port 1", "/shop/package.json"), here("exec vite -- --port 1", "/shop/src"));
        for title in ["puma 6.4.2 (tcp://localhost:3000) [shop]", "npm", "npm run dev ***"] {
            assert_eq!(of(title, "/shop/package.json"), None, "{title}");
        }
        assert!(of_npm("npm run dev", Path::new("/shop"), &HashMap::new()).is_none());
    }

    #[test]
    fn whatever_runs_is_remembered_and_only_the_oldest_of_the_others_go() {
        let kept = |number: usize, is_known| Kept {
            program: "/shop".into(),
            words: all(&["shop"]),
            folder: "/".into(),
            around: Vec::new(),
            member: None,
            at: format!("2026-12-27T10:00:{number:02}Z"),
            is_known,
        };
        let runs: HashSet<String> = (0..15).map(|number| format!("runs{number}")).collect();
        let mut known: Vec<_> = runs.iter().map(|sum| (sum.clone(), kept(0, false))).collect();
        known.extend((0..MOST + 3).map(|number| (format!("rests{number}"), kept(number, number == 0))));
        let mut gone = forget_the_oldest(&mut known, &runs);
        gone.sort();
        assert_eq!(gone, ["rests1", "rests2", "rests3"], "the person has started the very first one from here");
        assert_eq!(known.len(), 15 + MOST);
        assert!(forget_the_oldest(&mut known, &runs).is_empty(), "and nothing goes at the next look");
    }

    #[test]
    fn of_a_long_log_the_last_words_stay() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("a.log");
        std::fs::write(&log, "talk\n".repeat(LONGEST_LOG as usize / 5 + 1) + "the database is gone\n").unwrap();
        shorten(&log).unwrap();
        let left = std::fs::read(&log).unwrap();
        assert!(left.len() <= SHOWN_OF_IT && end_of(&left).ends_with("talk\nthe database is gone\n"));
        shorten(&log).unwrap();
        assert_eq!(std::fs::read(&log).unwrap(), left, "what is short stays as it is");
        assert_eq!(tail(&log, 6).unwrap(), b" gone\n");
    }

    #[test]
    fn what_a_server_writes_is_shown_from_its_end_and_without_colours() {
        assert_eq!(end_of(b"\x1b[32mready\x1b[0m at 5173\r\n\x07"), "ready at 5173\n");
        let long = "строка\n".repeat(20_000);
        let end = end_of(long.as_bytes());
        assert!(end.len() < SHOWN_OF_IT + 20 && end.lines().all(|line| line == "строка"), "no half of a line");
    }
}
