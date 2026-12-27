//! How Gorynych itself is: what works at this moment and for whom, how much it holds, what lies on the disk, and what went wrong
//! lately. Nobody keeps an eye on it: it is looked at while somebody reads it, and then it costs a few milliseconds.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{Duration, Instant};

use anyhow::Result;
use jiff::Timestamp;
use serde::Serialize;

use crate::before;
use crate::core::Core;
use crate::cut;
use crate::ends;
use crate::log::{self, Entry};
use crate::member::Order;
use crate::model::{Body, MemberState, TurnStatus};
use crate::processes::{self, Process};
use crate::room;
use crate::trail;

/// Somebody at work has not said or done anything for so long.
const SILENT: Duration = Duration::from_secs(10 * 60);
/// Of one core, in percent. Below it a program waits for something.
const NOTHING_TO_SPEAK_OF: u32 = 1;
/// So long a program is kept after its last answer while the Mac is short of memory. Otherwise it is `member::PATIENCE`.
const WHILE_TIGHT: Duration = Duration::from_secs(60);
/// What went wrong before that nobody wants to read about any more.
const LATELY: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MOST_TROUBLES: usize = 20;

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    /// Since when this app runs.
    pub since: String,
    /// The programs of the agents, with everything they have started.
    pub programs: Vec<Running>,
    pub parts: Vec<Part>,
    /// This Mac is short of memory: everything on it waits for the disk.
    pub is_tight: bool,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    pub member_id: String,
    pub chat_id: String,
    pub since: String,
    /// In bytes.
    pub memory: u64,
    /// Of one core, in percent, since somebody has looked before. Missing the first time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processor: Option<u32>,
    /// It is at work, and since then nothing has come from it and nothing goes on in it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub silent_since: Option<String>,
    /// It has finished and is closed then, unless there is more to do.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rests_until: Option<String>,
}

/// What is ours, apart from the agents.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub what: What,
    pub memory: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processor: Option<u32>,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum What {
    App,
    /// WebKit, which draws the pages.
    Window,
    Tunnel,
    Ear,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Disk {
    /// What is left on it, in bytes.
    pub left: u64,
    /// What there is of ours, the largest first.
    pub places: Vec<Place>,
    /// So much of it comes back by itself when it is needed again.
    pub spare: u64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub what: Kept,
    pub size: u64,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kept {
    Chats,
    Files,
    /// As they were before messages (`before.rs`).
    Before,
    Skills,
    Voice,
    Accounts,
    Drawn,
    /// Apart from the data, wherever the person wants them.
    Copies,
    Other,
}

/// What has gone wrong, once for all the times that it was the same.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mishap {
    pub at: String,
    pub times: usize,
    /// Missing when the app itself has ended all of a sudden.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
}

/// What every process had used up when somebody looked the last time.
#[derive(Default)]
pub struct Looked(HashMap<(i32, i64), (Duration, Instant)>);

impl Looked {
    /// How much of one core these have had since then. A process that was not there before counts from its beginning.
    pub(crate) fn share(&mut self, all: &[&Process], now: Instant) -> Option<u32> {
        let mut share = 0.0;
        let mut has_looked = false;
        for one in all {
            let used = processes::used(one.pid).processor;
            let before = self.0.insert((one.pid, one.born), (used, now));
            let (before, at) = before.map_or((Duration::ZERO, None), |(used, at)| (used, Some(at)));
            let Some(at) = at else { continue };
            has_looked = true;
            let passed = now.saturating_duration_since(at).as_secs_f64();
            if passed > 0.0 {
                share += used.saturating_sub(before).as_secs_f64() / passed * 100.0;
            }
        }
        has_looked.then_some(share.round() as u32)
    }

    /// What has ended is not looked at again.
    pub(crate) fn forget_the_rest(&mut self, now: Instant) {
        self.0.retain(|_, (_, at)| *at == now);
    }
}

/// Whether macOS has begun to put memory away on the disk because there is not enough of it.
#[cfg(target_os = "macos")]
pub fn is_tight() -> bool {
    const NORMAL: i32 = 1;
    let mut level = NORMAL;
    let mut size = size_of::<i32>();
    let name = c"kern.memorystatus_vm_pressure_level".as_ptr();
    // SAFETY: the kernel fills in one number, and is told how large it is.
    let done = unsafe { libc::sysctlbyname(name, (&raw mut level).cast(), &mut size, std::ptr::null_mut(), 0) };
    done == 0 && level > NORMAL
}

#[cfg(not(target_os = "macos"))]
pub fn is_tight() -> bool {
    false
}

/// A process with everything it has started.
pub(crate) fn family(everybody: &[Process], first: i32) -> Vec<&Process> {
    let mut found: Vec<&Process> = everybody.iter().filter(|one| one.pid == first).collect();
    let mut looked_at = 0;
    while let Some(parent) = found.get(looked_at).map(|one| one.pid) {
        found.extend(everybody.iter().filter(|one| one.parent == parent && one.pid != first));
        looked_at += 1;
    }
    found
}

/// A build that takes an hour says nothing for an hour as well, but it is busy. One look is not enough to know that.
fn is_silent(since: Duration, processor: Option<u32>) -> bool {
    since >= SILENT && processor.is_some_and(|share| share < NOTHING_TO_SPEAK_OF)
}

fn time_of(born: i64) -> String {
    Timestamp::from_microsecond(born).map(|at| at.to_string()).unwrap_or_default()
}

fn as_of(at: Instant, now: Instant) -> String {
    let passed = jiff::SignedDuration::try_from(now.saturating_duration_since(at)).unwrap_or_default();
    Timestamp::now().checked_sub(passed).unwrap_or(Timestamp::UNIX_EPOCH).to_string()
}

impl Core {
    /// Takes some milliseconds, so never under the lock.
    pub fn health(&self) -> Health {
        let everybody = processes::all();
        let mut looked = self.looked.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let now = Instant::now();
        let me = std::process::id() as i32;
        let mut programs = Vec::new();
        for (pid, member) in self.agents.members() {
            let family = family(&everybody, pid);
            let Some(first) = family.first() else { continue };
            let processor = looked.share(&family, now);
            let memory = family.iter().map(|one| processes::used(one.pid).memory).sum();
            let Some((chat_id, doing)) = self.doing(&member) else { continue };
            // Whoever is held cannot say anything, and from the moment that they go on their silence counts anew.
            let open_since = cut::open_since().map(tokio::time::Instant::into_std);
            let heard = doing.at_work.map(|heard| open_since.map_or(heard, |open| heard.max(open)));
            let is_silent = |heard: &Instant| is_silent(now.saturating_duration_since(*heard), processor);
            let silent = heard.filter(|heard| !cut::is_cut() && is_silent(heard));
            programs.push(Running {
                chat_id,
                since: time_of(first.born),
                memory,
                processor,
                silent_since: silent.map(|heard| as_of(heard, now)),
                rests_until: doing.rests.map(|quiet| {
                    // Not since `now`: somebody may have come to rest while the others were looked at.
                    let left = (quiet + self.patience()).saturating_duration_since(Instant::now());
                    let left = jiff::SignedDuration::try_from(left).unwrap_or_default();
                    Timestamp::now().checked_add(left).unwrap_or(Timestamp::MAX).to_string()
                }),
                member_id: member,
            });
        }
        programs.sort_by(|one, other| (&one.since, &one.member_id).cmp(&(&other.since, &other.member_id)));
        let mut parts: HashMap<What, Vec<&Process>> = HashMap::new();
        for one in &everybody {
            let name = one.words.first().map_or("", |word| word.rsplit('/').next().unwrap_or(word));
            let what = match name {
                _ if one.pid == me => What::App,
                "gorynych-tunnel" if one.parent == me => What::Tunnel,
                "gorynych-ear" if one.parent == me => What::Ear,
                name if name.starts_with("com.apple.WebKit.") && processes::answers_for(one.pid) == Some(me) => {
                    What::Window
                }
                _ => continue,
            };
            parts.entry(what).or_default().push(one);
        }
        let mut parts: Vec<Part> = parts
            .into_iter()
            .map(|(what, all)| Part {
                what,
                memory: all.iter().map(|one| processes::used(one.pid).memory).sum(),
                processor: looked.share(&all, now),
            })
            .collect();
        parts.sort_by_key(|part| part.what);
        looked.forget_the_rest(now);
        let since = everybody.iter().find(|one| one.pid == me).map_or_else(String::new, |one| time_of(one.born));
        Health { since, programs, parts, is_tight: is_tight() }
    }

    /// Closes the programs that only wait. Their conversations go on whenever somebody writes.
    pub fn let_all_rest(&self) {
        self.let_rest(Duration::ZERO);
    }

    /// Those that have waited for so long already.
    pub fn let_rest(&self, after: Duration) {
        for (_, member) in self.agents.members() {
            let quiet = self.doing(&member).and_then(|(_, doing)| doing.rests);
            if quiet.is_some_and(|since| since.elapsed() >= after) {
                self.order_if_there(&member, Order::Rest);
            }
        }
    }

    /// While this Mac is short of memory nobody holds hundreds of megabytes for a question that may come.
    pub(crate) fn make_room_in_memory(&self) {
        if is_tight() {
            self.let_rest(WHILE_TIGHT);
        }
    }

    /// Reads whole folders, which takes a second or two the first time.
    pub fn disk(&self) -> Disk {
        let mut sizes: HashMap<Kept, u64> = HashMap::new();
        let copies = self.copies().ok();
        if let Some(copies) = &copies {
            sizes.insert(Kept::Copies, copies.files + copies.list.iter().map(|one| one.size).sum::<u64>());
        }
        // The same folder has two names when a link is on the way to it, as `/tmp` is one.
        let whole = |path: &Path| path.canonicalize().ok();
        let copied = copies.as_ref().and_then(|copies| whole(Path::new(&copies.folder)));
        for entry in std::fs::read_dir(self.data()).into_iter().flatten().flatten() {
            if copied.is_some() && whole(&entry.path()) == copied {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let what = match name.as_str() {
                "files" => Kept::Files,
                "models" => Kept::Voice,
                "accounts" => Kept::Accounts,
                "drawn" => Kept::Drawn,
                name if name.starts_with("library.db") => Kept::Skills,
                name if name.starts_with(before::NAME) => Kept::Before,
                name if name.contains(".db") => Kept::Chats,
                _ => Kept::Other,
            };
            *sizes.entry(what).or_default() += size_of_all(&entry.path());
        }
        let spare = sizes.get(&Kept::Drawn).copied().unwrap_or_default();
        let mut places: Vec<Place> = sizes.into_iter().map(|(what, size)| Place { what, size }).collect();
        places.retain(|place| place.size > 0);
        places.sort_by_key(|place| std::cmp::Reverse(place.size));
        Disk { left: room::left_beside(self.data()).unwrap_or_default(), places, spare }
    }

    /// Throws away what comes back by itself.
    pub fn free_the_disk(&self) -> Result<()> {
        match std::fs::remove_dir_all(self.data().join("drawn")) {
            Err(problem) if problem.kind() != std::io::ErrorKind::NotFound => Err(problem.into()),
            _ => Ok(()),
        }
    }

    /// For whoever repairs this: in English, and nothing in it says whose Mac it is. `looked` is missing when nobody has answered
    /// in time, `way` is how far the address for a phone is.
    pub fn report(&self, looked: Option<(&Health, &Disk)>, way: &str) -> String {
        const LAST: usize = 80;
        let mb = |bytes: u64| format!("{} MB", bytes / 1_000_000);
        let share = |percent: Option<u32>| percent.map(|percent| format!(", {percent} %")).unwrap_or_default();
        let name = |what: serde_json::Result<serde_json::Value>| {
            what.ok().and_then(|what| what.as_str().map(str::to_owned)).unwrap_or_default()
        };
        let mut lines = vec![format!("Gorynych {}, {}", env!("CARGO_PKG_VERSION"), std::env::consts::ARCH)];
        let Some((health, disk)) = looked else {
            lines.push("the core did not answer in time".into());
            return Self::with_the_log(lines, LAST);
        };
        let memory = if health.is_tight { "short" } else { "fine" };
        lines.push(format!("open since {}, memory of the Mac {memory}, address for a phone {way}", health.since));
        for program in &health.programs {
            let who = self.settings(&program.member_id).map_or("somebody", |(provider, _)| provider.program());
            let doing = match (&program.silent_since, &program.rests_until) {
                (Some(since), _) => format!("silent since {since}"),
                (None, Some(until)) => format!("rests until {until}"),
                (None, None) => "at work".into(),
            };
            lines.push(format!("  {who}: {doing}, {}{}", mb(program.memory), share(program.processor)));
        }
        for part in &health.parts {
            let what = name(serde_json::to_value(part.what));
            lines.push(format!("  {what}: {}{}", mb(part.memory), share(part.processor)));
        }
        lines.push(format!("disk: {} free", mb(disk.left)));
        lines.extend(
            disk.places.iter().map(|place| format!("  {}: {}", name(serde_json::to_value(place.what)), mb(place.size))),
        );
        Self::with_the_log(lines, LAST)
    }

    /// What came again stands there only the last time, with how often by then.
    fn with_the_log(mut lines: Vec<String>, last: usize) -> String {
        const STEPS: usize = 80;
        lines.push("the log, the newest first".into());
        let mut said = HashSet::new();
        let entries = log::last(1_000).into_iter();
        let entries = entries.filter(|entry| !entry.mistake || said.insert((entry.place.clone(), entry.what.clone())));
        for Entry { at, version, mistake, times, place, what, trace } in entries.take(last) {
            let kind = if mistake { "mistake" } else { "event" };
            lines.push(format!("  {at}  {kind} x{times}  {version}  {place}  {what}"));
            lines.extend(trace.lines().map(|line| format!("      {line}")));
        }
        lines.push("what has gone on, the last at the end".into());
        lines.extend(trail::last(STEPS).lines().map(|line| format!("  {line}")));
        lines.join("\n")
    }

    /// Of the last week, the newest first.
    pub fn troubles(&self) -> Result<Vec<Mishap>> {
        let since = Timestamp::now().checked_sub(jiff::SignedDuration::try_from(LATELY)?)?.to_string();
        let ends = ends::sudden_ends(self)?.into_iter().filter(|at| *at >= since);
        let mut found: Vec<Mishap> = Vec::new();
        let mut add = |at: String, problem: Option<String>, chat_id: Option<String>, member_id: Option<String>| {
            let same = found.iter_mut().find(|one| one.problem == problem && one.member_id == member_id);
            match same {
                Some(same) => {
                    same.times += 1;
                    if at > same.at {
                        same.at = at;
                    }
                }
                None => found.push(Mishap { at, times: 1, problem, chat_id, member_id }),
            }
        };
        ends.for_each(|at| add(at, None, None, None));
        for event in self.lock().store.failures(&since)? {
            if let Body::Turn { status: TurnStatus::Failed, problem: Some(problem), .. } = event.body
                // What broke off with the app and went on by itself is told once, with the end of the app.
                && !ends::went_on(&problem)
            {
                add(event.at, Some(problem), Some(event.chat_id), event.member_id);
            }
        }
        found.sort_by(|one, other| other.at.cmp(&one.at));
        found.truncate(MOST_TROUBLES);
        Ok(found)
    }
}

/// What a program has to do at the moment, as far as the page is told.
pub(crate) struct DoingNow {
    /// It is at work, and has been heard the last time then.
    pub at_work: Option<Instant>,
    /// It has finished then, and only waits.
    pub rests: Option<Instant>,
}

impl DoingNow {
    pub fn of(state: MemberState, heard: Option<Instant>, quiet: Option<Instant>, holds: bool) -> Self {
        Self {
            at_work: heard.filter(|_| state == MemberState::Working),
            rests: quiet.filter(|_| state == MemberState::Idle && !holds),
        }
    }
}

/// What it takes on the disk. Links are not followed: the ones in `accounts` lead to what is the person's own.
fn size_of_all(path: &Path) -> u64 {
    use std::os::unix::fs::MetadataExt as _;
    let Ok(about) = path.symlink_metadata() else { return 0 };
    if !about.is_dir() {
        return about.blocks() * 512;
    }
    let inside = std::fs::read_dir(path).into_iter().flatten().flatten();
    inside.map(|entry| size_of_all(&entry.path())).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(pid: i32, parent: i32) -> Process {
        Process { pid, parent, group: pid, born: i64::from(pid), ..Process::default() }
    }

    #[test]
    fn a_program_counts_with_everything_it_has_started() {
        let everybody = [one(1, 0), one(10, 1), one(11, 10), one(12, 11), one(20, 1)];
        let found: Vec<i32> = family(&everybody, 10).iter().map(|one| one.pid).collect();
        assert_eq!(found, [10, 11, 12]);
        // Two that call each other the parent are no reason to look for ever.
        assert_eq!(family(&[one(5, 6), one(6, 5)], 5).len(), 2);
    }

    #[test]
    fn only_whoever_works_can_be_silent_and_only_whoever_waits_is_closed() {
        let then = Some(Instant::now());
        let of = |state, holds| {
            let doing = DoingNow::of(state, then, then, holds);
            (doing.at_work.is_some(), doing.rests.is_some())
        };
        assert_eq!(of(MemberState::Working, false), (true, false));
        assert_eq!(of(MemberState::Waiting, false), (false, false), "it waits for the person");
        assert_eq!(of(MemberState::Idle, false), (false, true));
        assert_eq!(of(MemberState::Idle, true), (false, false), "it holds a server that somebody has asked for");
    }

    #[test]
    fn whoever_builds_for_an_hour_is_not_silent() {
        let [minute, hour] = [60, 3600].map(Duration::from_secs);
        assert!(is_silent(hour, Some(0)) && !is_silent(minute, Some(0)));
        assert!(!is_silent(hour, Some(80)) && !is_silent(hour, None), "nobody has looked twice");
    }

    #[test]
    fn what_lies_in_a_folder_is_counted_without_what_a_link_leads_to() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("in")).unwrap();
        std::fs::write(dir.path().join("in/a"), vec![1; 100_000]).unwrap();
        let alone = size_of_all(dir.path());
        assert!((100_000..200_000).contains(&alone), "{alone}");
        std::os::unix::fs::symlink("/usr", dir.path().join("usr")).unwrap();
        assert!(size_of_all(dir.path()) < alone + 10_000);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_processor_is_counted_between_two_looks() {
        let mut looked = Looked::default();
        let me = Process { pid: std::process::id() as i32, ..Process::default() };
        assert_eq!(looked.share(&[&me], Instant::now()), None, "nobody knows it the first time");
        let until = Instant::now() + Duration::from_millis(200);
        let mut n = 0u64;
        while Instant::now() < until {
            n = std::hint::black_box(n + 1);
        }
        let share = looked.share(&[&me], Instant::now()).unwrap();
        assert!(share > 0, "{share}");
        looked.forget_the_rest(Instant::now());
        assert!(looked.0.is_empty());
    }
}
