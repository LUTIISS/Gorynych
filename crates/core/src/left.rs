//! What agents leave running after themselves: a server to look at, a build that watches the files. Most of it is meant to go
//! on, and somebody may be looking at that very server, so nothing here is ended without the person. But the person has to know
//! of it: until now it held its memory and its port, and nobody could say where it was from.

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};

use crate::core::Core;
use crate::model::{Left, MemberState, Push};
use crate::processes::{self, Agents, Process};
use crate::provider::Provider;
use crate::word;

/// Smaller ones come and go by the dozen, and are nothing to anybody. One with a port is told of however small it is.
const WORTH_A_WORD: u64 = 50 * 1024 * 1024;
/// How long one has to end after it was asked to.
const PATIENCE: Duration = Duration::from_secs(3);

/// One of them with everything it has started. The first is the one that nobody is above but an agent, or not even that.
pub(crate) struct Family<'a> {
    pub member: &'a str,
    pub first: &'a Process,
    pub all: Vec<&'a Process>,
    /// Its agent is still here, so it has not been left. It would go on without it all the same.
    pub has_agent: bool,
}

impl Family<'_> {
    pub fn name(&self) -> String {
        format!("{}-{}", self.first.pid, self.first.born)
    }
}

/// All that agents have started and what does not end with them. `agents`: those who are still here.
pub(crate) fn families<'a>(everybody: &'a [Process], agents: &Agents) -> Vec<Family<'a>> {
    let by_pid: HashMap<i32, &Process> = everybody.iter().map(|one| (one.pid, one)).collect();
    let above = |one: &'a Process| {
        let mut seen = HashSet::from([one.pid]);
        let parent = |of: &&'a Process| by_pid.get(&of.parent).copied();
        std::iter::successors(parent(&one), parent).take_while(move |one| seen.insert(one.pid)).collect::<Vec<_>>()
    };
    // An agent is the first of its group, and its helpers in it end with it.
    let is_agents = |one: &Process| agents.has(one.group);
    let mut found: Vec<Family> = Vec::new();
    for one in everybody.iter().filter(|one| !is_agents(one)) {
        let Some(member) = &one.member else { continue };
        let above = above(one);
        let agent = above.iter().position(|one| is_agents(one));
        // Between two that are marked there may be a shell, which does not show its mark.
        if above[..agent.unwrap_or(above.len())].iter().all(|one| one.member.is_none()) {
            found.push(Family { member, first: one, all: vec![one], has_agent: agent.is_some() });
        }
    }
    for one in everybody {
        let above = above(one);
        if let Some(family) = found.iter_mut().find(|family| above.iter().any(|one| one.pid == family.first.pid)) {
            family.all.push(one);
        }
    }
    found
}

/// The program of an agent itself. When the app has ended all of a sudden, one may go on with its answer for nobody.
pub(crate) fn is_an_agent(one: &Process) -> bool {
    let speaks_to_us = |word: &String| ["-p", "app-server", "acp"].contains(&word.as_str());
    let name = |word: &String| word.rsplit('/').next().unwrap_or_default().to_owned();
    // Some of them are scripts, and the first word is who runs them.
    let is_ours = one.words.iter().take(2).any(|word| Provider::ALL.iter().any(|of| of.program() == name(word)));
    is_ours && one.words.iter().any(speaks_to_us)
}

/// What carries the containers of every project on this Mac. An agent may have started it, and then it has our mark. But whoever presses
/// "Stop" means one server, and with this one all databases of all projects would be gone, after three seconds by force.
pub(crate) fn is_shared(one: &Process) -> bool {
    const APPS: [&str; 3] = ["/Docker.app/", "/OrbStack.app/", "/Podman Desktop.app/"];
    const NAMES: [&str; 6] = ["colima", "limactl", "vfkit", "krunkit", "gvproxy", "podman"];
    one.words.iter().take(2).any(|word| {
        let name = word.rsplit('/').next().unwrap_or_default();
        name.starts_with("com.docker.") || NAMES.contains(&name) || APPS.iter().any(|app| word.contains(app))
    })
}

/// As one would say it: `npm run dev`, `vite`, `http.server 8000`. Without the paths, which only fill the line.
pub(crate) fn spoken(words: &[String]) -> String {
    const RUN_OTHERS: [&str; 10] = ["node", "python", "python3", "Python", "ruby", "php", "sh", "bash", "zsh", "env"];
    const TAKE_ORDERS: [&str; 12] =
        ["npm", "pnpm", "yarn", "npx", "bun", "deno", "cargo", "make", "go", "swift", "rails", "docker"];
    const MOST: usize = 40;
    let short = |word: &str| {
        let name = word.trim_end_matches('/').rsplit('/').next().unwrap_or_default();
        let end =
            [".js", ".mjs", ".cjs", ".ts", ".py", ".rb", ".sh", "-cli"].iter().find_map(|end| name.strip_suffix(end));
        end.unwrap_or(name).to_owned()
    };
    let Some(first) = words.first().map(|word| short(word)) else { return String::new() };
    let mut rest = words[1..].iter().map(String::as_str).peekable();
    let is_flag = |word: &&str| word.starts_with('-') && *word != "-m";
    let mut name = first.clone();
    if RUN_OTHERS.contains(&first.as_str()) {
        while rest.next_if(is_flag).is_some() {}
        let is_module = rest.next_if_eq(&"-m").is_some();
        if let Some(word) = rest.next() {
            name = if is_module { word.to_owned() } else { short(word) };
        }
        if !is_module && !TAKE_ORDERS.contains(&name.as_str()) {
            return name.chars().take(MOST).collect();
        }
    }
    let orders = rest.take_while(|word| !word.starts_with('-') && !word.contains('/')).take(2);
    let said = std::iter::once(name.as_str()).chain(orders).collect::<Vec<_>>().join(" ");
    said.chars().take(MOST).collect()
}

/// Which ports somebody can be reached at, by the number of the process.
fn ports(of: &[i32]) -> HashMap<i32, Vec<u16>> {
    if of.is_empty() { HashMap::new() } else { read_ports(&listeners(&["-p", &numbers(of)])) }
}

fn numbers(of: &[i32]) -> String {
    of.iter().map(i32::to_string).collect::<Vec<_>>().join(",")
}

/// Those of everybody who belongs to this person.
pub(crate) fn all_ports() -> HashMap<i32, Vec<u16>> {
    // SAFETY: a plain number.
    read_ports(&listeners(&["-u", &unsafe { libc::getuid() }.to_string()]))
}

/// Where one of these is reached at a port. Somebody else on this Mac may have the same port at another address, and there he is reached and not
/// whoever listens for everybody.
pub(crate) fn places_of(of: &[i32], port: u16) -> Vec<SocketAddr> {
    // SAFETY: a plain number.
    read_places(&listeners(&["-u", &unsafe { libc::getuid() }.to_string()]), of, port)
}

fn listeners(whose: &[&str]) -> String {
    let mut ask = std::process::Command::new("/usr/sbin/lsof");
    ask.args(["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpnt", "-a"]).args(whose);
    let said = ask.stdin(Stdio::null()).stderr(Stdio::null()).output();
    said.map(|said| String::from_utf8_lossy(&said.stdout).into_owned()).unwrap_or_default()
}

/// Whether some program of this person has a file open. When nobody can say, somebody may have.
pub(crate) fn is_open(file: &Path) -> bool {
    let ask =
        std::process::Command::new("/usr/sbin/lsof").args(["-w", "-t", "--"]).arg(file).stdin(Stdio::null()).output();
    !ask.is_ok_and(|said| said.status.code() == Some(1) && said.stdout.is_empty())
}

/// The two addresses that `localhost` means.
pub(crate) const HERE: [IpAddr; 2] = [IpAddr::V4(Ipv4Addr::LOCALHOST), IpAddr::V6(Ipv6Addr::LOCALHOST)];

fn read_places(said: &str, of: &[i32], port: u16) -> Vec<SocketAddr> {
    let end = format!(":{port}");
    let (mut found, mut of_others): (Vec<IpAddr>, Vec<IpAddr>) = Default::default();
    let (mut pid, mut is_six) = (0, false);
    for line in said.lines() {
        match line.split_at_checked(1) {
            Some(("p", number)) => pid = number.parse().unwrap_or_default(),
            Some(("t", kind)) => is_six = kind == "IPv6",
            Some(("n", place)) => {
                let Some(at) = place.strip_suffix(end.as_str()) else { continue };
                let is_ours = of.contains(&pid);
                let one = at.trim_matches(['[', ']']).parse::<IpAddr>().ok();
                match (one, is_ours) {
                    (Some(one), true) => found.push(one),
                    (Some(one), false) => of_others.push(one),
                    // One that takes everybody by IPv6 may take those of IPv4 as well, and it is not said.
                    (None, true) if is_six => found.extend(HERE),
                    (None, true) => found.push(HERE[0]),
                    (None, false) => {}
                }
            }
            _ => {}
        }
    }
    found.retain(|at| !of_others.contains(at));
    // The one of IPv6 first: whoever listens there for everybody is surely met there.
    found.sort_unstable_by(|one, other| other.cmp(one));
    found.dedup();
    found.into_iter().map(|at| SocketAddr::new(at, port)).collect()
}

fn read_ports(said: &str) -> HashMap<i32, Vec<u16>> {
    let mut found: HashMap<i32, Vec<u16>> = HashMap::new();
    let mut pid = 0;
    for line in said.lines() {
        match line.split_at_checked(1) {
            Some(("p", number)) => pid = number.parse().unwrap_or_default(),
            Some(("n", place)) => {
                let ports = found.entry(pid).or_default();
                if let Some(port) = place.rsplit(':').next().and_then(|port| port.parse().ok())
                    && !ports.contains(&port)
                {
                    ports.push(port);
                }
            }
            _ => {}
        }
    }
    found
}

fn end(all: &[&Process], signal: i32) {
    for one in all {
        // SAFETY: plain numbers, of processes that were looked at a moment ago.
        unsafe { libc::kill(one.pid, signal) };
    }
}

/// Asks them to end, and does not take no for an answer.
pub(crate) fn end_all(all: &[&Process]) {
    end(all, libc::SIGTERM);
    let limit = Instant::now() + PATIENCE;
    loop {
        std::thread::sleep(Duration::from_millis(50));
        let there = processes::all();
        let same = |one: &&&Process| there.iter().any(|now| now.pid == one.pid && now.born == one.born);
        let left: Vec<&Process> = all.iter().filter(same).copied().collect();
        if left.is_empty() {
            return;
        }
        if Instant::now() > limit {
            return end(&left, libc::SIGKILL);
        }
    }
}

impl Core {
    /// Somebody has finished, or a program has ended: something may have been left.
    pub(crate) fn may_have_left(&self) {
        self.looks_for_left.store(true, Ordering::Relaxed);
    }

    /// Now and then: only when something may have changed, or, while somebody looks, to see whether what was left is still there.
    pub(crate) async fn look_for_left_if_need_be(self: &Arc<Self>) {
        let was_asked = self.looks_for_left.swap(false, Ordering::Relaxed);
        if was_asked || (self.somebody_looks() && !self.lock().left.is_empty()) {
            let core = self.clone();
            let _ = tokio::task::spawn_blocking(move || core.look_for_left()).await;
        }
    }

    /// Those that are worth a word. Takes a tenth of a second, so never under the lock.
    fn find_left(&self, wanted: impl Fn(&Family) -> bool) -> Vec<Left> {
        let everybody = processes::all();
        let mut families = families(&everybody, &self.agents);
        families.retain(wanted);
        let pids: Vec<i32> = families.iter().flat_map(|family| family.all.iter().map(|one| one.pid)).collect();
        let ports = ports(&pids);
        let mut left: Vec<Left> = families.iter().filter_map(|family| self.as_left(family, &ports)).collect();
        left.sort_by(|one, other| (&one.since, &one.id).cmp(&(&other.since, &other.id)));
        left
    }

    /// What goes on without the app: what has been left already, and the servers of those who have finished. Whoever is still at
    /// work ends with everything it has started.
    pub fn goes_on_without_us(&self) -> Vec<Left> {
        self.find_left(|family| !family.has_agent || self.state_of(family.member) == MemberState::Idle)
    }

    /// What is there now, and the pages hear of it.
    pub fn look_for_left(&self) -> Vec<Left> {
        let left = self.find_left(|family| !family.has_agent);
        let mut inner = self.lock();
        if inner.left != left {
            inner.left.clone_from(&left);
            self.send(Push::Left { left: left.clone() });
        }
        left
    }

    /// Whether it is told of at all: not the program of an agent, nothing that other projects stand on, and nothing small without a port.
    pub(crate) fn is_worth_a_word(family: &Family, has_ports: bool) -> bool {
        // Without a port nobody can say of what has an agent whether it is a server or a helper.
        let is_small =
            || family.has_agent || family.all.iter().map(|one| processes::memory(one.pid)).sum::<u64>() < WORTH_A_WORD;
        !is_an_agent(family.first) && !family.all.iter().any(|one| is_shared(one)) && (has_ports || !is_small())
    }

    fn as_left(&self, family: &Family, ports: &HashMap<i32, Vec<u16>>) -> Option<Left> {
        let mut ports: Vec<u16> = family.all.iter().filter_map(|one| ports.get(&one.pid)).flatten().copied().collect();
        ports.sort_unstable();
        ports.dedup();
        if !Self::is_worth_a_word(family, !ports.is_empty()) {
            return None;
        }
        // Nobody here knows it when another Gorynych of the same person has started it.
        let chat_id = self.lock().store.chat_of(family.member).ok()??;
        let since = jiff::Timestamp::from_microsecond(family.first.born).ok()?.to_string();
        Some(Left { id: family.name(), chat_id, name: spoken(&family.first.words), ports, since })
    }

    /// Ends one with everything it has started. The person has asked for it.
    pub fn end_left(&self, id: &str) -> Result<()> {
        let everybody = processes::all();
        let families = families(&everybody, &self.agents);
        let family = families.iter().find(|family| family.name() == id);
        let family = family.context(word!("Эта программа уже закончилась", "This program has ended already"))?;
        // Only what this Gorynych has started, and what is told of at all.
        self.lock().store.chat_of(family.member)?.context("no chat")?;
        anyhow::ensure!(
            !family.all.iter().any(|one| is_shared(one)),
            word!(
                "Это Docker, на нём держатся и другие проекты",
                "This is Docker, and other projects stand on it as well"
            )
        );
        end_all(&family.all);
        self.look_for_left();
        Ok(())
    }

    /// After a sudden end an agent may still be writing for nobody. Two at once would spoil its conversation, so whoever goes on
    /// here waits until the former one is gone.
    pub(crate) fn end_former_agents(&self) {
        let everybody = processes::all();
        let families = families(&everybody, &self.agents);
        let is_former = |family: &&Family| {
            is_an_agent(family.first) && self.lock().store.chat_of(family.member).is_ok_and(|chat| chat.is_some())
        };
        // What it had started may be a server, and stays.
        let former: Vec<&Process> = families.iter().filter(is_former).map(|family| family.first).collect();
        if !former.is_empty() {
            end_all(&former);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(pid: i32, parent: i32, member: Option<&str>, words: &str) -> Process {
        let words = words.split(' ').map(str::to_owned).collect();
        Process { pid, parent, group: pid, born: i64::from(pid), member: member.map(str::to_owned), words }
    }

    #[test]
    fn what_all_projects_stand_on_is_nobodys_server() {
        for words in [
            "/Applications/Docker.app/Contents/MacOS/com.docker.backend services",
            "com.docker.virtualization",
            "/Applications/OrbStack.app/Contents/MacOS/OrbStack",
            "/opt/homebrew/bin/limactl hostagent",
            "sh /opt/homebrew/bin/colima daemon",
        ] {
            assert!(is_shared(&one(7, 1, Some("m"), words)), "{words}");
        }
        for words in ["docker compose up", "node serve-static.js", "postgres -D data", "npm run docker.app"] {
            assert!(!is_shared(&one(7, 1, Some("m"), words)), "{words}");
        }
    }

    #[test]
    fn what_goes_on_without_its_agent_is_told_apart_from_what_ends_with_it() {
        let agents = Agents::default();
        let _runs = agents.enter(10, None);
        let everybody = [
            // The agent has a helper of its own, and a server under a shell.
            one(10, 1, Some("a"), "/bin/claude -p"),
            Process { group: 10, ..one(11, 10, Some("a"), "node mcp.js") },
            one(12, 10, None, "zsh -c next dev"),
            Process { group: 12, ..one(13, 12, Some("a"), "node next dev") },
            Process { group: 12, ..one(14, 13, Some("a"), "next-server") },
            // Its shell is gone. Under the first one is a shell of macOS that shows no mark, and under that the server.
            one(20, 1, Some("a"), "node /opt/bin/npm run dev"),
            one(21, 20, None, "sh -c vite"),
            one(22, 21, Some("a"), "node vite.js"),
            one(23, 22, None, "esbuild"),
            // Of another chat, and of nobody.
            one(30, 1, Some("b"), "python3 -m http.server 8000"),
            one(40, 1, None, "Finder"),
        ];
        let found = families(&everybody, &agents);
        let told: Vec<(&str, bool, Vec<i32>)> =
            found.iter().map(|f| (f.member, f.has_agent, f.all.iter().map(|one| one.pid).collect())).collect();
        assert_eq!(
            told,
            [("a", true, vec![13, 14]), ("a", false, vec![20, 21, 22, 23]), ("b", false, vec![30])],
            "the first of each is {:?}",
            found.iter().map(|family| family.first.pid).collect::<Vec<_>>()
        );
        // Two that call each other the parent are no reason to look for ever.
        assert_eq!(families(&[one(5, 6, Some("a"), "x"), one(6, 5, None, "y")], &agents).len(), 1);
    }

    #[test]
    fn an_agent_that_writes_for_nobody_is_known_by_its_words() {
        for words in
            ["/Users/x/.local/bin/claude -p --model opus", "node /opt/bin/codex app-server", "/opt/bin/agy acp"]
        {
            assert!(is_an_agent(&one(1, 1, None, words)), "{words}");
        }
        // The person's own one in a terminal, and a server that only has a name like it.
        for words in ["claude", "node /p/claude/server.js", "codex exec", "vite -p 80"] {
            assert!(!is_an_agent(&one(1, 1, None, words)), "{words}");
        }
    }

    #[test]
    fn a_program_is_called_as_one_would_say_it() {
        for (words, name) in [
            ("node /opt/homebrew/bin/npm run dev", "npm run dev"),
            ("node /p/node_modules/.bin/vite --port 5173", "vite"),
            ("/opt/Python.app/Contents/MacOS/Python -m http.server 8000", "http.server 8000"),
            ("python3 -u /p/tools/watch.py --all", "watch"),
            ("/Users/x/.cargo/bin/cargo watch -x test", "cargo watch"),
            ("/p/target/debug/shop", "shop"),
            ("bun run --hot index.ts", "bun run"),
            ("node --watch /p/server.mjs", "server"),
        ] {
            let words: Vec<String> = words.split(' ').map(str::to_owned).collect();
            assert_eq!(spoken(&words), name, "{words:?}");
        }
        assert_eq!(spoken(&[]), "");
        assert_eq!(spoken(&["x".repeat(300)]).len(), 40);
    }

    #[test]
    fn a_port_is_told_once_whichever_addresses_it_has() {
        let said = "p81\nf12\nn*:5173\nf13\nn[::1]:5173\nn127.0.0.1:24678\np90\nf3\nn127.0.0.1:8000\n";
        assert_eq!(read_ports(said), HashMap::from([(81, vec![5173, 24678]), (90, vec![8000])]));
        let said = "p81\nf12\ntIPv6\nn*:5173\nf13\nn127.0.0.1:24678\np90\nf3\ntIPv4\nn127.0.0.1:8000\nf4\nn127.0.0.1:5173\nf5\nn*:9000\n";
        let places = |of, port| read_places(said, &[of], port).iter().map(ToString::to_string).collect::<Vec<_>>();
        assert_eq!(places(81, 5173), ["[::1]:5173"], "at the other address somebody else is met");
        assert_eq!(
            (places(90, 8000), places(90, 9000)),
            (vec!["127.0.0.1:8000".into()], vec!["127.0.0.1:9000".into()])
        );
        assert_eq!((places(90, 800).len(), places(81, 8000).len()), (0, 0));
    }
}
