//! What goes on, step by step, for whoever has to find out how it came to a mistake. The log (`log.rs`) has what went wrong and what happens seldom.
//! Here is all of it for the last hours: which request came, who was told to do what, which program began and ended. It lies on the disk before the next
//! step begins, so the last steps before a crash are still there.
//!
//! The person may send it to a stranger, as the log. So there are only kinds, numbers and the beginnings of names in it: no word of a chat, no command,
//! no path, no address. Whoever adds a step writes what kind of thing it is and not what stands in it.

use std::fs::{File, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::Duration;

use crate::log;

const NOW: &str = "steps.txt";
const BEFORE: &str = "steps-before.txt";
/// Of each of the two. Of a busy day that is some hours.
const LARGEST: u64 = 1_000_000;
const LONGEST: usize = 200;
/// Begins the first line of every run.
const BEGINS: &str = "the app begins";

static STEPS: Mutex<Option<Steps>> = Mutex::new(None);

struct Steps {
    folder: PathBuf,
    file: Option<File>,
    size: u64,
}

impl Steps {
    fn open(folder: &Path) -> Self {
        let path = folder.join(NOW);
        let file = OpenOptions::new().create(true).append(true).open(&path).ok();
        Self { folder: folder.to_owned(), file, size: std::fs::metadata(path).map_or(0, |file| file.len()) }
    }

    fn write(&mut self, line: &str) {
        if self.size > LARGEST {
            self.file = None;
            let _ = std::fs::rename(self.folder.join(NOW), self.folder.join(BEFORE));
            *self = Self::open(&self.folder);
        }
        if let Some(file) = &mut self.file
            && file.write_all(line.as_bytes()).is_ok()
        {
            self.size += line.len() as u64;
        }
    }
}

/// Whoever falls over may hold it, and then nobody waits for it: a step that is missing is no reason to stand still.
fn lock() -> Option<MutexGuard<'static, Option<Steps>>> {
    match STEPS.try_lock() {
        Ok(steps) => Some(steps),
        Err(TryLockError::Poisoned(steps)) => Some(steps.into_inner()),
        Err(TryLockError::WouldBlock) => {
            std::thread::sleep(Duration::from_millis(1));
            STEPS.try_lock().ok()
        }
    }
}

/// From now on they are written down, into the folder of the log.
pub(crate) fn begin(folder: &Path) {
    let _ = std::fs::create_dir_all(folder);
    *STEPS.lock().unwrap_or_else(PoisonError::into_inner) = Some(Steps::open(folder));
    step("app", &format!("{BEGINS}, {}", env!("CARGO_PKG_VERSION")));
}

/// `place`: who, in one word. `what`: which kind of thing, and never what stands in it.
pub fn step(place: &str, what: &str) {
    let Some(mut steps) = lock() else { return };
    let Some(steps) = steps.as_mut() else { return };
    let what: String =
        what.chars().map(|letter| if letter.is_control() { ' ' } else { letter }).take(LONGEST).collect();
    steps.write(&format!("{}  {place}  {what}\n", log::now().strftime("%d.%m %H:%M:%S%.3f")));
}

/// Says it when the scope ends, however it does.
pub(crate) struct Until(pub String, pub &'static str);

impl Drop for Until {
    fn drop(&mut self) {
        step(&self.0, self.1);
    }
}

/// The beginning of the name of a chat or of a member: enough to see that two are the same.
pub fn short(name: &str) -> &str {
    name.get(..8).unwrap_or(name)
}

fn all() -> Vec<String> {
    let Some(folder) = lock().and_then(|steps| steps.as_ref().map(|steps| steps.folder.clone())) else {
        return Vec::new();
    };
    let read = |name: &str| String::from_utf8_lossy(&std::fs::read(folder.join(name)).unwrap_or_default()).into_owned();
    format!("{}{}", read(BEFORE), read(NOW)).lines().map(str::to_owned).collect()
}

fn ends_at(lines: &[String], end: usize, most: usize) -> String {
    lines[end.saturating_sub(most)..end].join("\n")
}

/// The last ones, the newest at the end.
pub(crate) fn last(most: usize) -> String {
    let lines = all();
    ends_at(&lines, lines.len(), most)
}

/// The last ones of the run before this one.
pub(crate) fn before_this_run(most: usize) -> String {
    let lines = all();
    let begins = lines.iter().rposition(|line| line.contains(BEGINS)).unwrap_or(lines.len());
    ends_at(&lines, begins, most)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// They belong to the whole process, so everything about them is one test.
    #[test]
    fn the_last_steps_of_a_run_are_there_for_the_next_one_and_the_file_does_not_grow_for_ever() {
        let dir = tempfile::tempdir().unwrap();
        step("nobody", "listens yet");
        begin(dir.path());
        step("claude", "begins\nfor 9f2c11aa");
        step("core", &"long ".repeat(100));
        // The app falls, and is opened again.
        begin(dir.path());
        step("claude", "begins again");
        let before = before_this_run(2);
        let lines: Vec<&str> = before.lines().collect();
        assert_eq!(lines.len(), 2, "{before}");
        assert!(lines[0].ends_with("  claude  begins for 9f2c11aa"), "one line, whatever is in it: {before}");
        assert!(lines[1].len() < 250 && !before.contains("again") && !before.contains("nobody"), "{before}");
        assert!(last(1).ends_with("begins again"));

        for n in 0..12_000 {
            step("core", &format!("{n} {}", "x".repeat(150)));
        }
        let sizes = [NOW, BEFORE].map(|name| std::fs::metadata(dir.path().join(name)).unwrap().len());
        assert!(sizes.iter().all(|size| *size < LARGEST + 300), "{sizes:?}");
        assert!(last(1).contains("11999 x"));
        *STEPS.lock().unwrap() = None;
    }
}
