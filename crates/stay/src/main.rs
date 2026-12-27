//! `gorynych-stay PID APP NOTE [OPENER]`: waits for the end of the process PID, and when that was a fall it opens APP again.
//!
//! When the app falls nobody is there who could open it, and a phone far away finds a closed door. So this small process stays beside it, does nothing
//! at all until then, and goes when the app has been closed, has become a newer one or was ended by force: whoever wanted it away does not get it back.
//! In NOTE it writes down when it has opened the app, and after a few times in a row it stops: an app that falls right at its start is a matter for the
//! person. It is a program of its own and not the app once more, because that one would hold thirty times the memory.

#[cfg(target_os = "macos")]
mod stay {
    use std::path::Path;
    use std::process::{Command, ExitCode};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    /// So often within this time, and no more.
    const MOST: usize = 3;
    const WITHIN: u64 = 10 * 60;
    /// macOS clears away what the last run has held: its port, its files.
    const A_MOMENT: Duration = Duration::from_millis(800);
    /// What the app is told, so that it does not come to the front by itself (`apps/mac/src/app.rs`).
    const CAME_BACK: &str = "--came-back";

    pub fn run() -> ExitCode {
        let words: Vec<String> = std::env::args().skip(1).collect();
        let [pid, app, note, rest @ ..] = &words[..] else {
            eprintln!("gorynych-stay PID APP NOTE [OPENER]");
            return ExitCode::from(2);
        };
        let opener = rest.first().map_or("/usr/bin/open", String::as_str);
        let Ok(pid) = pid.parse() else { return ExitCode::from(2) };
        if !wait_for(pid).is_some_and(is_a_fall) || !may_open(Path::new(note), now()) {
            return ExitCode::SUCCESS;
        }
        std::thread::sleep(A_MOMENT);
        // Not to the front: the person may be in the middle of something else by now.
        let opened = Command::new(opener).args(["-g", "-a", app, "--args", CAME_BACK]).status();
        if opened.is_ok_and(|status| status.success()) { ExitCode::SUCCESS } else { ExitCode::FAILURE }
    }

    fn now() -> u64 {
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
    }

    /// Sleeps until the process has ended and gives what `wait` would say of it. Nothing: it is gone already, or it is not ours to ask about.
    fn wait_for(pid: libc::pid_t) -> Option<libc::c_int> {
        // SAFETY: one event is told and one is asked for, each a struct of plain numbers that lives on this stack.
        unsafe {
            let queue = libc::kqueue();
            let mut event: libc::kevent = std::mem::zeroed();
            event.ident = usize::try_from(pid).ok()?;
            event.filter = libc::EVFILT_PROC;
            event.flags = libc::EV_ADD | libc::EV_ONESHOT;
            event.fflags = libc::NOTE_EXIT | libc::NOTE_EXITSTATUS;
            let mut heard: libc::kevent = std::mem::zeroed();
            loop {
                match libc::kevent(queue, &raw const event, 1, &raw mut heard, 1, std::ptr::null()) {
                    1 if heard.flags & libc::EV_ERROR == 0 => return Some(heard.data as libc::c_int),
                    -1 if *libc::__error() == libc::EINTR => {}
                    _ => return None,
                }
            }
        }
    }

    /// These signals come from a mistake in the program. What comes from outside is somebody's wish: a forced end, or macOS that is shutting down.
    pub fn is_a_fall(status: libc::c_int) -> bool {
        const OF_A_MISTAKE: [libc::c_int; 7] =
            [libc::SIGABRT, libc::SIGSEGV, libc::SIGBUS, libc::SIGILL, libc::SIGTRAP, libc::SIGFPE, libc::SIGSYS];
        libc::WIFSIGNALED(status) && OF_A_MISTAKE.contains(&libc::WTERMSIG(status))
    }

    /// Writes the moment down as well. A note that cannot be written is no reason to leave a phone before a closed door once.
    pub fn may_open(note: &Path, now: u64) -> bool {
        let before = std::fs::read_to_string(note).unwrap_or_default();
        let mut times: Vec<u64> = before.lines().filter_map(|line| line.trim().parse().ok()).collect();
        times.retain(|at| *at <= now && now - at < WITHIN);
        if times.len() >= MOST {
            return false;
        }
        times.push(now);
        let _ = std::fs::write(note, times.iter().map(|at| format!("{at}\n")).collect::<String>());
        true
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_mistake_is_a_fall_and_a_wish_is_none() {
            // As `wait` packs them: the signal in the lowest bits, a code of the program above them.
            for (status, falls) in
                [(6, true), (11, true), (5, true), (0, false), (1 << 8, false), (9, false), (15, false)]
            {
                assert_eq!(is_a_fall(status), falls, "{status}");
            }
        }

        #[test]
        fn an_app_that_falls_again_and_again_is_left_alone_until_some_time_has_passed() {
            let dir = tempfile::tempdir().unwrap();
            let note = dir.path().join("came-back");
            let opened: Vec<bool> = [100, 110, 120, 130, 100 + WITHIN].map(|at| may_open(&note, at)).into();
            assert_eq!(opened, [true, true, true, false, true]);
            std::fs::write(&note, "no number\n-3\n99999999999\n").unwrap();
            assert!(may_open(&note, 200), "a note that is broken, or from the future, counts for nothing");
        }
    }
}

#[cfg(target_os = "macos")]
fn main() -> std::process::ExitCode {
    stay::run()
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("This waits beside the app for the Mac.");
}
