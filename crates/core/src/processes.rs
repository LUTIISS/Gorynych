//! What runs on this Mac for the person, as far as macOS tells: who has started whom, since when, with which words, and for
//! which member of a chat.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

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

/// The programs of the agents themselves, as long as they run.
#[derive(Clone, Default)]
pub struct Agents(Arc<Mutex<HashMap<i32, usize>>>);

pub struct Inside(Agents, i32);

impl Agents {
    fn all(&self) -> MutexGuard<'_, HashMap<i32, usize>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Over when it is dropped.
    pub fn enter(&self, pid: i32) -> Inside {
        *self.all().entry(pid).or_default() += 1;
        Inside(self.clone(), pid)
    }

    pub fn has(&self, pid: i32) -> bool {
        self.all().contains_key(&pid)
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

/// How much memory a process has at this moment, in bytes.
#[cfg(target_os = "macos")]
pub fn memory(pid: i32) -> u64 {
    // SAFETY: a struct of plain numbers, and the call fills in the version of it that it is asked for.
    unsafe {
        let mut about: libc::rusage_info_v2 = std::mem::zeroed();
        let to = (&raw mut about).cast::<libc::rusage_info_t>();
        if libc::proc_pid_rusage(pid, libc::RUSAGE_INFO_V2, to) == 0 { about.ri_phys_footprint } else { 0 }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn memory(_: i32) -> u64 {
    0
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
        let inside = agents.enter(7);
        assert!(agents.has(7) && !agents.has(8));
        drop(inside);
        assert!(!agents.has(7));
    }
}
