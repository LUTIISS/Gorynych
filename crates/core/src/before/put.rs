//! Puts one file back. It is written whole or not at all, never through a link, and only when it still stands there as somebody has
//! seen it.

use std::fs::File;
use std::io::Write as _;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result};
use rustix::fs::{AtFlags, Mode, OFlags, RenameFlags};
use rustix::fs::{linkat, mkdirat, open, openat, renameat, renameat_with, unlinkat};
use rustix::io::Errno;

use super::look::{Stand, read};
use crate::trees::git;

/// The clock of a disk on Linux goes in steps, and what was made a moment ago may look a little older than it is.
const TICK: Duration = Duration::from_millis(10);

/// What a file is to be.
#[derive(Debug)]
pub(super) enum New {
    Nothing,
    File { bytes: Vec<u8>, runs: bool },
}

/// The folders on the way to a file, from that of the chat down to its own, held open. Whoever puts a link in the place of one of them a
/// moment later leads nobody away: what is done is done in these.
fn held(folder: &Path, above: &Path, makes: bool) -> rustix::io::Result<Vec<File>> {
    const STEP: OFlags = OFlags::DIRECTORY.union(OFlags::NOFOLLOW).union(OFlags::CLOEXEC);
    let mut all = vec![File::from(open(folder, STEP, Mode::empty())?)];
    for name in above.components() {
        let last = &all[all.len() - 1];
        if makes && let Err(problem) = mkdirat(last, name.as_os_str(), Mode::from_bits_retain(0o777)) {
            (problem == Errno::EXIST).then_some(()).ok_or(problem)?;
        }
        all.push(File::from(openat(last, name.as_os_str(), STEP, Mode::empty())?));
    }
    Ok(all)
}

/// `false`: another file stands there than was seen, and it stays. `since`: folders that are empty then and younger than this go along.
pub(super) fn put(folder: &Path, path: &str, seen: &Stand, new: &New, since: SystemTime) -> Result<bool> {
    let above = Path::new(path).parent().context("a file without a folder")?;
    let name = Path::new(path).file_name().context("a file without a name")?;
    let is_seen = || -> Result<bool> { Ok(read(folder, path, None)?.is_some_and(|(row, _)| row.stand == *seen)) };
    let New::File { bytes, runs } = new else {
        if !is_seen()? {
            return Ok(false);
        }
        let all = held(folder, above, false).context("something else stands where its folder was")?;
        unlinkat(&all[all.len() - 1], name, AtFlags::empty())?;
        for (name, two) in above.components().rev().zip(all.windows(2).rev()) {
            let is_young = two[1].metadata().and_then(|about| about.created()).is_ok_and(|born| born + TICK >= since);
            // One that is not empty refuses.
            if !is_young || unlinkat(&two[0], name.as_os_str(), AtFlags::REMOVEDIR).is_err() {
                break;
            }
        }
        return Ok(true);
    };
    let all = held(folder, above, true).context("something else stands where its folder was")?;
    let own = &all[all.len() - 1];
    let next = format!(".new-{}", uuid::Uuid::new_v4().simple());
    let how = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let mut file = File::from(openat(own, &next, how, Mode::from_bits_retain(0o600))?);
    let mut write = || -> Result<bool> {
        file.write_all(bytes)?;
        let was = folder.join(path).symlink_metadata();
        let mode = was.map_or(0o644, |about| about.permissions().mode() & 0o777);
        // Whoever may read it may start it, if anybody may.
        let mode = if *runs { mode | (mode & 0o444) >> 2 } else { mode & !0o111 };
        file.set_permissions(std::fs::Permissions::from_mode(mode))?;
        if !is_seen()? {
            return Ok(false);
        }
        if *seen != Stand::Nothing {
            renameat(own, &next, own, name)?;
            return Ok(true);
        }
        // Somebody may have been quicker. A drive that cannot say so is asked with a second name.
        let done = match renameat_with(own, &next, own, name, RenameFlags::NOREPLACE) {
            Err(Errno::INVAL | Errno::NOTSUP | Errno::NOSYS) => {
                let done = linkat(own, &next, own, name, AtFlags::empty());
                let _ = unlinkat(own, &next, AtFlags::empty());
                done
            }
            done => done,
        };
        Ok(done.is_ok())
    };
    let done = write();
    if !matches!(done, Ok(true)) {
        let _ = unlinkat(own, &next, AtFlags::empty());
    }
    done
}

/// Programs write them as a whole: two halves that fit line by line may be a broken whole.
fn is_written_whole(path: &str) -> bool {
    const NAMES: &[&str] =
        &["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "go.sum", "package.resolved"];
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    NAMES.contains(&name.as_str()) || name.ends_with(".lock") || name.ends_with(".lockb")
}

/// A text with the way from `base` to `other` gone in it as well. `None` when both have changed the same lines, or when it is no text
/// that people write.
pub(super) async fn joined(path: &str, now: &[u8], base: &[u8], other: &[u8]) -> Option<Vec<u8>> {
    if is_written_whole(path) || [now, base, other].iter().any(|text| text.contains(&0)) {
        return None;
    }
    let dir = tempfile::tempdir().ok()?;
    for (name, text) in [("now", now), ("base", base), ("other", other)] {
        std::fs::write(dir.path().join(name), text).ok()?;
    }
    let said = git(dir.path(), &["merge-file", "-p", "-q", "now", "base", "other"]).await.ok()?;
    said.status.success().then_some(said.stdout)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use rustix::fs::{CWD, RenameFlags, renameat_with};

    use super::*;

    fn stand(folder: &Path, path: &str) -> Stand {
        read(folder, path, None).unwrap().unwrap().0.stand
    }

    fn file(text: &str) -> New {
        New::File { bytes: text.into(), runs: false }
    }

    #[test]
    fn a_file_goes_back_whole_and_only_when_it_is_the_one_that_was_seen() {
        let dir = tempfile::tempdir().unwrap();
        let folder = &dir.path().canonicalize().unwrap();
        let text = |path: &str| std::fs::read_to_string(folder.join(path)).unwrap();
        let start = SystemTime::now();
        std::fs::write(folder.join("a.sh"), "new").unwrap();
        let seen = stand(folder, "a.sh");
        assert!(put(folder, "a.sh", &seen, &New::File { bytes: "old".into(), runs: true }, start).unwrap());
        assert_eq!(text("a.sh"), "old");
        assert_eq!(
            folder.join("a.sh").metadata().unwrap().permissions().mode() & 0o111,
            0o111,
            "it can be started again"
        );
        assert!(!put(folder, "a.sh", &seen, &file("other"), start).unwrap(), "somebody has been there since");
        assert_eq!(text("a.sh"), "old");

        // One that was thrown away together with its folder.
        assert!(put(folder, "src/deep/b.ts", &Stand::Nothing, &file("there"), start).unwrap());
        assert_eq!(text("src/deep/b.ts"), "there");
        assert!(!put(folder, "src/deep/b.ts", &Stand::Nothing, &file("twice"), start).unwrap());
        assert_eq!(text("src/deep/b.ts"), "there");
        assert_eq!(std::fs::read_dir(folder.join("src/deep")).unwrap().count(), 1, "nothing half done lies beside it");
    }

    #[test]
    fn a_new_file_takes_along_the_folders_that_have_come_with_it_when_nothing_else_is_in_them() {
        let dir = tempfile::tempdir().unwrap();
        let folder = &dir.path().canonicalize().unwrap();
        std::fs::create_dir(folder.join("old")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        let start = SystemTime::now();
        for path in ["old/new/a.ts", "old/new/b/c.ts"] {
            std::fs::create_dir_all(folder.join(path).parent().unwrap()).unwrap();
            std::fs::write(folder.join(path), "x").unwrap();
        }
        let goes = |path: &str| put(folder, path, &stand(folder, path), &New::Nothing, start).unwrap();
        assert!(goes("old/new/b/c.ts"));
        assert!(!folder.join("old/new/b").exists() && folder.join("old/new/a.ts").exists());
        assert!(goes("old/new/a.ts"));
        assert!(!folder.join("old/new").exists() && folder.join("old").exists(), "that one was there before");
    }

    #[test]
    fn nothing_is_written_through_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let folder = &dir.path().canonicalize().unwrap().join("project");
        let outside = &dir.path().canonicalize().unwrap().join("outside");
        std::fs::create_dir_all(folder).unwrap();
        std::fs::create_dir_all(outside).unwrap();
        std::fs::write(outside.join("a.ts"), "mine").unwrap();
        std::os::unix::fs::symlink(outside, folder.join("src")).unwrap();
        let start = SystemTime::now();
        assert!(put(folder, "src/a.ts", &stand(folder, "src/a.ts"), &file("theirs"), start).is_err());
        assert!(put(folder, "src/b.ts", &Stand::Nothing, &file("theirs"), start).is_err());
        assert_eq!(std::fs::read_to_string(outside.join("a.ts")).unwrap(), "mine");
        assert!(!outside.join("b.ts").exists());
    }

    /// A program that runs in the folder puts a link in the place of a folder and takes it away again, thousands of times a second.
    #[test]
    fn a_folder_that_is_swapped_meanwhile_leads_nobody_out_of_the_project() {
        const MANY: usize = 1500;
        let dir = tempfile::tempdir().unwrap();
        let [folder, outside] = ["project", "outside"].map(|name| dir.path().canonicalize().unwrap().join(name));
        let [src, link] = ["src", "link"].map(|name| folder.join(name));
        for (place, text) in [(&src, "theirs"), (&outside, "mine")] {
            std::fs::create_dir_all(place).unwrap();
            (0..MANY).for_each(|n| std::fs::write(place.join(format!("{n}.txt")), text).unwrap());
        }
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        let (seen, start) = (stand(&folder, "src/0.txt"), SystemTime::now());
        let is_over = AtomicBool::new(false);
        std::thread::scope(|threads| {
            threads.spawn(|| {
                while !is_over.load(Ordering::Relaxed) {
                    let _ = renameat_with(CWD, &src, CWD, &link, RenameFlags::EXCHANGE);
                }
            });
            for n in 0..MANY {
                let _ = put(&folder, &format!("src/{n}.txt"), &seen, &New::Nothing, start);
                let _ = put(&folder, &format!("src/new {n}.txt"), &Stand::Nothing, &file("theirs"), start);
            }
            is_over.store(true, Ordering::Relaxed);
        });
        let mine = |n: &usize| outside.join(format!("{n}.txt")).exists();
        assert_eq!((0..MANY).filter(mine).count(), MANY, "files of somebody else were thrown away");
        assert_eq!(std::fs::read_dir(&outside).unwrap().count(), MANY, "something of the project lies there");
    }

    #[tokio::test]
    async fn the_lines_of_one_go_and_those_of_the_other_stay_as_long_as_they_do_not_touch() {
        let base = "one\ntwo\nthree\nfour\nfive\n";
        let own = base.replace("one", "ONE");
        let now = own.replace("five", "FIVE");
        let without = |path: &'static str, now: String| {
            let (own, base) = (own.clone(), base.to_owned());
            async move {
                joined(path, now.as_bytes(), own.as_bytes(), base.as_bytes())
                    .await
                    .map(|text| String::from_utf8(text).unwrap())
            }
        };
        assert_eq!(without("a.txt", now.clone()).await, Some(base.replace("five", "FIVE")));
        assert_eq!(without("a.txt", own.replace("ONE", "ONCE")).await, None, "both have the same line");
        for path in ["web/package-lock.json", "Cargo.lock", "bun.lockb", "a/go.sum"] {
            assert_eq!(without(path, now.clone()).await, None, "{path} is written as a whole");
        }
        assert_eq!(without("a.png", now.replace("two", "\0")).await, None, "that is no text");
    }
}
