//! Room on the disk. A Mac without any refuses every word that is written down, so the person hears of it early, and in words.

use std::io::Read as _;
use std::os::unix::ffi::OsStrExt as _;
use std::path::Path;
use std::sync::Arc;

use anyhow::Result;

use crate::core::{Core, Inner};
use crate::language::{self, Language};
use crate::model::{Push, Room};
use crate::{note, say, word};

/// From here on it is said. A build of an agent takes that much in a minute.
pub(crate) const LITTLE: u64 = 2_000_000_000;
/// A file with nothing in it, which holds some room for the day when there is none left. Before SQLite takes anything away it writes down what it is about
/// to do, so on a full disk not even the trash could be emptied.
const SPARE: &str = "spare";
/// Enough for a chat of some thousand events.
const SPARE_SIZE: usize = 32 << 20;

/// As soon as there is a little more than that. Really written: room that is only promised to a file is not there when it is needed.
fn keep_spare(data: &Path, left: u64) -> std::io::Result<()> {
    let spare = data.join(SPARE);
    if left < 4 * SPARE_SIZE as u64 || spare.exists() {
        return Ok(());
    }
    // Under another name until all of it is there.
    let half = data.join("spare.half");
    let mut file = std::fs::File::create(&half)?;
    std::io::copy(&mut std::io::repeat(1).take(SPARE_SIZE as u64), &mut file)?;
    std::fs::rename(half, spare)
}

/// For what has to be possible on a full disk as well: a second time, with the room that was kept for it.
pub(crate) fn even_when_full<T>(data: &Path, mut act: impl FnMut() -> Result<T>) -> Result<T> {
    match act() {
        Err(problem) if is_full(&problem) && std::fs::remove_file(data.join(SPARE)).is_ok() => act(),
        done => done,
    }
}

/// How much there is, in bytes. What macOS could throw away if it had to does not count: it does so in its own time.
pub(crate) fn left_beside(path: &Path) -> Option<u64> {
    let path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    // SAFETY: a struct of plain numbers, and the call fills it in for a path that ends with a zero.
    unsafe {
        let mut about: libc::statvfs = std::mem::zeroed();
        (libc::statvfs(path.as_ptr(), &mut about) == 0).then(|| about.f_bavail as u64 * about.f_frsize as u64)
    }
}

/// "1,2 ГБ". Less than a tenth of one is told as a tenth.
pub fn gigabytes(bytes: u64) -> String {
    let size = format!("{:.1}", (bytes as f64 / 1e9).max(0.1));
    let size = if language::now() == Language::Ru { size.replace('.', ",") } else { size };
    say!("{size} ГБ", "{size} GB")
}

/// What went wrong, for the person. Of a full disk SQLite and macOS speak in English and in numbers.
pub fn in_words(problem: &anyhow::Error) -> String {
    if is_full(problem) {
        return word!(
            "На диске этого Mac не осталось места, записать некуда. Освободи немного, например очисти Корзину, и повтори",
            "There is no room left on the disk of this Mac, so nothing can be written down. Free some, for example by emptying the Trash, and try again"
        )
        .into();
    }
    if is_held(problem) {
        return word!(
            "Файл с чатами сейчас занят другой программой. Закрой её или повтори через минуту",
            "Another program is using the file with the chats right now. Close it, or try again in a minute"
        )
        .into();
    }
    format!("{problem:#}")
}

/// Something that looks into the file from outside, or makes a copy of it, and has not let go of it.
fn is_held(problem: &anyhow::Error) -> bool {
    problem.chain().any(|cause| {
        let of_sqlite = cause.downcast_ref::<rusqlite::Error>().and_then(rusqlite::Error::sqlite_error_code);
        matches!(of_sqlite, Some(rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked))
    })
}

pub fn is_full(problem: &anyhow::Error) -> bool {
    problem.chain().any(|cause| {
        let of_sqlite = cause.downcast_ref::<rusqlite::Error>().and_then(rusqlite::Error::sqlite_error_code);
        let of_the_mac = cause.downcast_ref::<std::io::Error>().map(std::io::Error::kind);
        of_sqlite == Some(rusqlite::ErrorCode::DiskFull) || of_the_mac == Some(std::io::ErrorKind::StorageFull)
    })
}

/// Nothing while there is enough. In steps, or it would be another number every few seconds.
fn worth_a_word(left: u64, waiting: usize) -> Option<Room> {
    const STEP: u64 = 100_000_000;
    (left < LITTLE || waiting > 0).then(|| Room { left: left / STEP * STEP, waiting })
}

impl Core {
    /// Writes down what had to wait, and tells the pages when something about the room has changed.
    pub fn look_at_the_room(self: &Arc<Self>) {
        let mut inner = self.lock();
        let has_waited = inner.room.as_ref().is_some_and(|room| room.waiting > 0);
        let _ = inner.store.write_owed();
        inner.see_the_room(self);
        let is_written = has_waited && inner.store.owes() == 0;
        drop(inner);
        // Among it may be what one agent has said to another, who has not heard of it yet.
        if is_written && let Err(problem) = self.wake_who_waits() {
            note!("nobody was woken: {problem:#}");
        }
        if let Some(left) = left_beside(self.data())
            && let Err(problem) = keep_spare(self.data(), left)
        {
            note!("no room was kept for a full disk: {problem}");
        }
    }
}

impl Inner {
    pub(crate) fn see_the_room(&mut self, core: &Core) {
        let left = left_beside(core.data()).unwrap_or(u64::MAX);
        let room = worth_a_word(left, self.store.owes());
        if self.room != room {
            self.room.clone_from(&room);
            core.send(Push::Room { room });
        }
    }
}

#[cfg(test)]
mod tests {
    use anyhow::Context as _;

    use super::*;

    #[test]
    fn on_a_full_disk_one_can_still_make_room_with_what_was_kept_for_it() {
        const MUCH: u64 = 1 << 30;
        let dir = tempfile::tempdir().unwrap();
        let (data, spare) = (dir.path(), dir.path().join(SPARE));
        let full = || anyhow::Error::from(std::io::Error::from_raw_os_error(libc::ENOSPC));
        // As a disk that has room only when nothing is kept there.
        let erase = || even_when_full(data, || if spare.exists() { Err(full()) } else { Ok(()) });
        assert!(even_when_full(data, || Err::<(), _>(full())).is_err(), "without anything kept it is as it was");
        keep_spare(data, 0).unwrap();
        assert!(!spare.exists(), "nothing is kept of the last room there is");
        keep_spare(data, MUCH).unwrap();
        assert_eq!(spare.metadata().unwrap().len(), SPARE_SIZE as u64);
        erase().unwrap();
        // Another trouble is no reason to give it up.
        keep_spare(data, MUCH).unwrap();
        assert!(even_when_full(data, || Err::<(), _>(anyhow::anyhow!("something else"))).is_err() && spare.exists());
    }

    #[test]
    fn a_full_disk_is_told_in_words_and_everything_else_as_it_is() {
        let of_sqlite = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_FULL), None);
        let of_the_mac = std::io::Error::from_raw_os_error(libc::ENOSPC);
        for problem in [anyhow::Error::from(of_sqlite), anyhow::Error::from(of_the_mac).context("no copy")] {
            assert!(in_words(&problem).contains("Корзину"), "{problem:#}");
        }
        let other = std::fs::read("/nowhere").context("no file").unwrap_err();
        assert!(in_words(&other).starts_with("no file: "), "{other:#}");
    }

    #[test]
    fn it_is_said_early_and_not_with_another_number_every_moment() {
        assert_eq!(worth_a_word(2_000_000_000, 0), None);
        assert_eq!(worth_a_word(1_450_000_000, 0), worth_a_word(1_420_000_000, 0));
        assert_ne!(worth_a_word(1_450_000_000, 0), worth_a_word(1_390_000_000, 0));
        assert_eq!(
            worth_a_word(u64::MAX, 2).unwrap().waiting,
            2,
            "words that are not written down are always worth one"
        );
        assert!(left_beside(Path::new("/")).unwrap() > 0 && left_beside(Path::new("/nowhere")).is_none());
    }
}
