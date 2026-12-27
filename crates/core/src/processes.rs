//! What runs on this Mac for the person, as far as macOS tells: who has started whom, since when, with which words, and for
//! which member of a chat.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

/// Every agent gets it with the name of its member, and whatever it starts inherits it. So a server is still known by it when
/// nobody is there any more who could say where it is from.
pub const MARK: &str = "GORYNYCH_MEMBER";

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Process {
    pub pid: i32,
    pub parent: i32,
    /// A signal goes to all of a group, and every command of an agent has one of its own.
    pub group: i32,
    /// In microseconds since 1970. Numbers are given out again, and only with this one it is the same process.
    pub born: i64,
    /// What is written at [`MARK`]. Programs that are a part of macOS itself, like a shell, do not show it.
    pub member: Option<String>,
    /// How it was called.
    pub words: Vec<String>,
}

/// The programs of the agents themselves, as long as they run, and the member that each is for. Without a name it is one that
/// answers only once: for the limits, for an overview.
#[derive(Clone, Default)]
pub struct Agents(Arc<Mutex<HashMap<i32, Option<String>>>>);

pub struct Inside(Agents, i32);

impl Agents {
    fn all(&self) -> MutexGuard<'_, HashMap<i32, Option<String>>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Over when it is dropped.
    pub fn enter(&self, pid: i32, member: Option<String>) -> Inside {
        self.all().insert(pid, member);
        Inside(self.clone(), pid)
    }

    pub fn has(&self, pid: i32) -> bool {
        self.all().contains_key(&pid)
    }

    pub fn pids(&self) -> Vec<i32> {
        self.all().keys().copied().collect()
    }

    pub fn members(&self) -> Vec<(i32, String)> {
        self.all().iter().filter_map(|(pid, member)| Some((*pid, member.clone()?))).collect()
    }
}

impl Drop for Inside {
    fn drop(&mut self) {
        self.0.all().remove(&self.1);
    }
}

/// How a process was called, and the mark on it, out of what the kernel keeps of its beginning: the number of words, the path
/// of the program, the words, and then the environment.
#[cfg(any(target_os = "macos", test))]
fn read(kept: &[u8]) -> Option<(Vec<String>, Option<String>)> {
    let (count, rest) = kept.split_first_chunk::<4>()?;
    let count = usize::try_from(i32::from_ne_bytes(*count)).ok()?;
    let path = rest.iter().position(|byte| *byte == 0)?;
    // The path is filled up with zeros.
    let first = path + rest[path..].iter().position(|byte| *byte != 0)?;
    let mut parts = rest[first..].split(|byte| *byte == 0).map(String::from_utf8_lossy);
    // Some programs write a title of one line over their words, and leave nothing behind it.
    let words = parts.by_ref().take(count).filter(|word| !word.is_empty()).map(|word| word.into_owned()).collect();
    let is_mark = |part: &str| part.strip_prefix(MARK).and_then(|rest| rest.strip_prefix('=')).map(str::to_owned);
    Some((words, parts.find_map(|part| is_mark(&part))))
}

/// All that belong to this person.
#[cfg(target_os = "macos")]
pub fn all() -> Vec<Process> {
    // SAFETY: the kernel fills in what it is given, never more than the size that is told with it, and says how much it was.
    unsafe {
        let mut pids = vec![0i32; libc::proc_listallpids(std::ptr::null_mut(), 0).max(0) as usize + 64];
        let size = size_of_val(pids.as_slice()) as i32;
        let many = libc::proc_listallpids(pids.as_mut_ptr().cast(), size).max(0) as usize;
        pids.truncate(many);
        let mut buffer = vec![0u8; 1 << 20];
        pids.into_iter().filter_map(|pid| look_at(pid, &mut buffer)).collect()
    }
}

#[cfg(target_os = "macos")]
unsafe fn look_at(pid: i32, buffer: &mut [u8]) -> Option<Process> {
    // SAFETY: as above, for one struct of plain numbers and one buffer.
    unsafe {
        let mut about: libc::proc_bsdinfo = std::mem::zeroed();
        let size = size_of::<libc::proc_bsdinfo>() as i32;
        let filled = libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, (&raw mut about).cast(), size);
        if filled != size || about.pbi_uid != libc::getuid() {
            return None;
        }
        let mut name = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
        let mut size = buffer.len();
        let to = buffer.as_mut_ptr().cast();
        let done = libc::sysctl(name.as_mut_ptr(), 3, to, &mut size, std::ptr::null_mut(), 0);
        let kept = if done == 0 { &buffer[..size] } else { &[] };
        let (words, member) = read(kept).unwrap_or_default();
        let born = about.pbi_start_tvsec as i64 * 1_000_000 + about.pbi_start_tvusec as i64;
        Some(Process { pid, parent: about.pbi_ppid as i32, group: about.pbi_pgid as i32, born, member, words })
    }
}

/// The app is for macOS. Elsewhere only its tests run.
#[cfg(not(target_os = "macos"))]
pub fn all() -> Vec<Process> {
    Vec::new()
}

/// What a process has of this Mac.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Used {
    /// At this moment, in bytes.
    pub memory: u64,
    /// The time of one core, since it began.
    pub processor: Duration,
}

/// Nothing for one that is gone.
#[cfg(target_os = "macos")]
pub fn used(pid: i32) -> Used {
    #[repr(C)]
    #[derive(Default)]
    struct Step {
        numer: u32,
        denom: u32,
    }
    unsafe extern "C" {
        fn mach_timebase_info(step: *mut Step) -> i32;
    }
    // SAFETY: structs of plain numbers. The calls fill them in, the first one in the version that it is asked for.
    unsafe {
        let mut about: libc::rusage_info_v2 = std::mem::zeroed();
        let to = (&raw mut about).cast::<libc::rusage_info_t>();
        if libc::proc_pid_rusage(pid, libc::RUSAGE_INFO_V2, to) != 0 {
            return Used::default();
        }
        // The processor counts in steps of its own.
        let mut step = Step::default();
        mach_timebase_info(&mut step);
        let steps = u128::from(about.ri_user_time) + u128::from(about.ri_system_time);
        let nanos = steps * u128::from(step.numer) / u128::from(step.denom.max(1));
        Used { memory: about.ri_phys_footprint, processor: Duration::from_nanos(nanos as u64) }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn used(_: i32) -> Used {
    Used::default()
}

/// The folder in which a process works.
#[cfg(target_os = "macos")]
pub fn folder_of(pid: i32) -> Option<PathBuf> {
    // SAFETY: the kernel fills in one struct of plain numbers and letters, and says how much of it.
    unsafe {
        let mut about: libc::proc_vnodepathinfo = std::mem::zeroed();
        let size = size_of::<libc::proc_vnodepathinfo>() as i32;
        let filled = libc::proc_pidinfo(pid, libc::PROC_PIDVNODEPATHINFO, 0, (&raw mut about).cast(), size);
        let path = about.pvi_cdir.vip_path.as_flattened().iter().map(|letter| *letter as u8);
        let path: Vec<u8> = path.take_while(|letter| *letter != 0).collect();
        (filled == size && !path.is_empty()).then(|| PathBuf::from(String::from_utf8_lossy(&path).into_owned()))
    }
}

#[cfg(not(target_os = "macos"))]
pub fn folder_of(_: i32) -> Option<PathBuf> {
    None
}

/// The program that a process runs, as macOS has opened it, every one of its words, and what stood around it when it began. Nothing around a
/// program of macOS itself: of those the kernel does not tell it.
pub type Beginning = (PathBuf, Vec<String>, Vec<(String, String)>);

#[cfg(target_os = "macos")]
pub fn beginning_of(pid: i32) -> Option<Beginning> {
    let mut kept = vec![0u8; 1 << 20];
    let mut name = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
    let mut size = kept.len();
    // SAFETY: as in `look_at`: the kernel is told how much room there is, and says how much it has filled.
    let done =
        unsafe { libc::sysctl(name.as_mut_ptr(), 3, kept.as_mut_ptr().cast(), &mut size, std::ptr::null_mut(), 0) };
    if done == 0 { read_beginning(&kept[..size]) } else { None }
}

#[cfg(not(target_os = "macos"))]
pub fn beginning_of(_: i32) -> Option<Beginning> {
    None
}

#[cfg(any(target_os = "macos", test))]
fn read_beginning(kept: &[u8]) -> Option<Beginning> {
    let (count, rest) = kept.split_first_chunk::<4>()?;
    let count = usize::try_from(i32::from_ne_bytes(*count)).ok()?;
    let path = rest.iter().position(|byte| *byte == 0)?;
    let first = path + rest[path..].iter().position(|byte| *byte != 0)?;
    let mut parts = rest[first..].split(|byte| *byte == 0);
    let words = parts.by_ref().take(count).map(|word| Some(std::str::from_utf8(word).ok()?.to_owned()));
    let words = words.collect::<Option<Vec<String>>>()?;
    let around = parts.take_while(|part| !part.is_empty());
    let around = around.filter_map(|part| {
        let (name, value) = std::str::from_utf8(part).ok()?.split_once('=')?;
        Some((name.to_owned(), value.to_owned()))
    });
    Some((PathBuf::from(std::str::from_utf8(&rest[..path]).ok()?), words, around.collect()))
}

/// How much memory a process has at this moment, in bytes.
pub fn memory(pid: i32) -> u64 {
    used(pid).memory
}

/// The app that a process works for. WebKit draws the pages of all apps in processes that nobody seems to have started. macOS
/// knows whose each of them is, and shows it in the Activity Monitor.
#[cfg(target_os = "macos")]
pub fn answers_for(pid: i32) -> Option<i32> {
    type Ask = unsafe extern "C" fn(libc::pid_t) -> libc::pid_t;
    // SAFETY: a function of the system that takes a number and gives one back. Without it there is no answer.
    unsafe {
        let ask = libc::dlsym(libc::RTLD_DEFAULT, c"responsibility_get_pid_responsible_for_pid".as_ptr());
        let whose = if ask.is_null() { -1 } else { std::mem::transmute::<*mut libc::c_void, Ask>(ask)(pid) };
        (whose > 0).then_some(whose)
    }
}

#[cfg(not(target_os = "macos"))]
pub fn answers_for(_: i32) -> Option<i32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_words_and_the_mark_are_read_out_of_what_the_kernel_keeps() {
        let mut kept = 3i32.to_ne_bytes().to_vec();
        kept.extend(b"/opt/bin/node\0\0\0\0node\0/p/vite.js\0--port 5173\0HOME=/x\0GORYNYCH_MEMBERS=no\0GORYNYCH_MEMBER=m-1\0\0");
        let (words, member) = read(&kept).unwrap();
        assert_eq!(
            (words, member),
            (vec!["node".into(), "/p/vite.js".into(), "--port 5173".into()], Some("m-1".into()))
        );
        // The kernel gives nothing about a program of macOS but its words.
        let mut kept = 1i32.to_ne_bytes().to_vec();
        kept.extend(b"/bin/sleep\0\0sleep\0");
        assert_eq!(read(&kept).unwrap(), (vec!["sleep".to_owned()], None));
        assert_eq!((read(b""), read(&[9, 0, 0, 0])), (None, None));
    }

    #[test]
    fn how_a_program_was_begun_is_read_out_of_the_same_with_what_stood_around_it() {
        let mut kept = 2i32.to_ne_bytes().to_vec();
        kept.extend(b"/opt/bin/node\0\0\0node\0vite.js\0PORT=5173\0EMPTY=\0no sign\0\0stack_guard=1\0");
        let (program, words, around) = read_beginning(&kept).unwrap();
        assert_eq!((program.to_str(), words), (Some("/opt/bin/node"), vec!["node".to_owned(), "vite.js".to_owned()]));
        assert_eq!(around, [("PORT".to_owned(), "5173".to_owned()), ("EMPTY".to_owned(), String::new())]);
        assert_eq!(read_beginning(b""), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_folder_and_the_program_of_this_very_process_are_known() {
        let me = std::process::id() as i32;
        let here = std::env::current_dir().unwrap().canonicalize().unwrap();
        assert_eq!(folder_of(me).unwrap().canonicalize().unwrap(), here);
        let (program, _, around) = beginning_of(me).unwrap();
        assert_eq!(program.canonicalize().unwrap(), std::env::current_exe().unwrap().canonicalize().unwrap());
        assert!(around.iter().any(|(name, _)| name == "PATH"), "{around:?}");
        assert_eq!((folder_of(-1), beginning_of(-1)), (None, None));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn this_very_process_is_among_them_and_is_no_other_one() {
        let me = all().into_iter().find(|one| one.pid == std::process::id() as i32).expect("nobody sees me");
        assert!(!me.words.is_empty() && me.parent > 0, "{me:?}");
        let age = jiff::Timestamp::now().as_microsecond() - me.born;
        assert!((0..3_600_000_000).contains(&age), "{age}");
        assert!(memory(me.pid) > 100_000 && memory(-1) == 0);
    }

    #[test]
    fn an_agent_is_known_as_long_as_it_runs() {
        let agents = Agents::default();
        let inside = (agents.enter(7, Some("m".into())), agents.enter(8, None));
        assert!(agents.has(7) && agents.has(8) && !agents.has(9));
        assert_eq!(agents.members(), [(7, "m".to_owned())], "one that answers only once is for nobody in a chat");
        drop(inside);
        assert!(!agents.has(7) && agents.members().is_empty());
    }
}
