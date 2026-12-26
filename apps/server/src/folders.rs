//! Folders to choose a project from: the person's home and the drives beside it. Files are never shown.

use std::collections::{BTreeSet, VecDeque};
use std::os::unix::ffi::OsStrExt as _;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use gorynych_core::context::whole_letters;
use gorynych_core::{say, word};
use serde::Serialize;

#[derive(Serialize)]
pub struct FolderList {
    path: PathBuf,
    /// Where the person is at home, to find the way back from anywhere.
    home: PathBuf,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<PathBuf>,
    folders: Vec<FolderRow>,
}

#[derive(Serialize)]
struct FolderRow {
    name: String,
    path: PathBuf,
    git: bool,
}

/// macOS asks the person before a program looks into these. A look for `.git` must not bring up three questions at once
/// when the list is opened, so they are looked into only when the person goes there.
const ASKED_ABOUT: [&str; 6] = ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures"];

pub fn list(wanted: Option<&Path>) -> Result<FolderList> {
    list_in(&home()?, Path::new(DRIVES), wanted)
}

const DRIVES: &str = "/Volumes";

fn home() -> Result<PathBuf> {
    std::env::home_dir().context("no home folder")
}

/// People write a path as they would in a terminal, or copy it out of one.
fn as_written(home: &Path, wanted: &Path) -> PathBuf {
    let text = wanted.to_string_lossy();
    let text = text.trim().trim_matches(['"', '\'']).replace("\\ ", " ");
    match text.strip_prefix('~') {
        Some(rest) => home.join(rest.trim_start_matches('/')),
        None if text.starts_with('/') => PathBuf::from(text),
        None => home.join(text),
    }
}

/// Drives that were asked something and have not answered in time: one that sleeps, or a folder of another Mac that is gone.
static ASLEEP: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

fn asleep() -> MutexGuard<'static, BTreeSet<PathBuf>> {
    ASLEEP.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Something that is asked of one drive, on a thread of its own: whoever looks into one that sleeps is held until it wakes up.
struct Asked<T> {
    drive: PathBuf,
    answer: Receiver<T>,
}

/// Nothing as long as somebody still waits there.
fn ask<T: Send + 'static>(drive: &Path, act: impl FnOnce() -> T + Send + 'static) -> Option<Asked<T>> {
    if asleep().contains(drive) {
        return None;
    }
    let (tell, answer) = channel();
    let place = drive.to_owned();
    std::thread::spawn(move || {
        let done = catch_unwind(AssertUnwindSafe(act));
        // Under the lock: whoever gives up looks there whether it was too early.
        let mut asleep = asleep();
        if let Ok(done) = done {
            let _ = tell.send(done);
        }
        asleep.remove(&place);
    });
    Some(Asked { drive: drive.to_owned(), answer })
}

impl<T> Asked<T> {
    fn until(self, end: Instant) -> Option<T> {
        match self.answer.recv_timeout(end.saturating_duration_since(Instant::now())) {
            Ok(said) => return Some(said),
            Err(RecvTimeoutError::Disconnected) => return None,
            Err(RecvTimeoutError::Timeout) => {}
        }
        let mut asleep = asleep();
        let late = self.answer.try_recv().ok();
        if late.is_none() {
            asleep.insert(self.drive);
        }
        late
    }
}

/// Folders that are never the project somebody is looking for, and take the longest to look through.
const SKIPPED: [&str; 8] = ["Library", "node_modules", "target", "dist", "build", "vendor", "Pods", "venv"];
const DEEPEST: usize = 6;
const MOST: usize = 40;

/// Folders whose names have these words, the nearest to home first. Stops when it takes too long: a person who types is
/// better off with some now than with all of them later.
pub fn find(words: &str) -> Result<FolderList> {
    let home = home()?.canonicalize()?;
    let mut from = vec![home.clone()];
    from.extend(drives_in(Path::new(DRIVES)).into_iter().map(|row| row.path));
    Ok(FolderList {
        path: home.clone(),
        parent: None,
        folders: find_in(&from, words, Duration::from_millis(1500)),
        home,
    })
}

/// The folder that somebody has let go over the page: a browser says its name and what is in it, but not where it is.
/// Several of them when they cannot be told apart.
pub fn which(name: &str, inside: &[String]) -> Result<Vec<PathBuf>> {
    let mut from = vec![home()?.canonicalize()?];
    from.extend(drives_in(Path::new(DRIVES)).into_iter().map(|row| row.path));
    Ok(which_in(&from, name, inside, Duration::from_secs(4)))
}

fn which_in(from: &[PathBuf], name: &str, inside: &[String], patience: Duration) -> Vec<PathBuf> {
    if name.is_empty() {
        return Vec::new();
    }
    let (called_so, inside) = (whole_letters(name), inside.to_owned());
    let has_all = move |folder: &Path| {
        let there: Vec<String> = std::fs::read_dir(folder)
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| whole_letters(&entry.file_name().to_string_lossy()))
            .collect();
        inside.iter().all(|one| there.contains(&whole_letters(one)))
    };
    let is_it = move |path: &Path, called: &str| whole_letters(called) == called_so && has_all(path);
    // Calls and plans of a project may lie in it.
    walk(from, patience, true, is_it).into_iter().map(|row| row.path).collect()
}

fn find_in(from: &[PathBuf], words: &str, patience: Duration) -> Vec<FolderRow> {
    let words: Vec<String> = words.split_whitespace().map(str::to_lowercase).collect();
    if words.is_empty() {
        return Vec::new();
    }
    let has_words = move |_: &Path, called: &str| {
        let lower = called.to_lowercase();
        words.iter().all(|word| lower.contains(word))
    };
    // What is inside a project is not another project.
    let mut found = walk(from, patience, false, has_words);
    // Projects first, and the order of the search inside of both.
    found.sort_by_key(|row| !row.git);
    found
}

/// Folders that are wanted, the nearest to the beginning first. Each place is gone through by itself, so that one that sleeps takes no time
/// from the others.
fn walk(
    from: &[PathBuf],
    patience: Duration,
    into_projects: bool,
    is_wanted: impl Fn(&Path, &str) -> bool + Clone + Send + 'static,
) -> Vec<FolderRow> {
    // Whoever is awake comes to an end at the end of the time and gives what it has.
    const AND_A_MOMENT: Duration = Duration::from_millis(200);
    let until = Instant::now() + patience;
    let walks = from.iter().filter_map(|top| {
        let (start, is_wanted) = (top.clone(), is_wanted.clone());
        ask(top, move || walk_from(start, until, into_projects, is_wanted))
    });
    let walks: Vec<_> = walks.collect();
    let mut found: Vec<(usize, FolderRow)> =
        walks.into_iter().filter_map(|walk| walk.until(until + AND_A_MOMENT)).flatten().collect();
    found.sort_by_key(|(depth, _)| *depth);
    found.truncate(MOST);
    found.into_iter().map(|(_, row)| row).collect()
}

/// Each with how far it is from there.
fn walk_from(
    top: PathBuf,
    until: Instant,
    into_projects: bool,
    is_wanted: impl Fn(&Path, &str) -> bool,
) -> Vec<(usize, FolderRow)> {
    let mut found = Vec::new();
    let mut waiting = VecDeque::from([(top, 0)]);
    while let Some((folder, depth)) = waiting.pop_front() {
        if found.len() >= MOST || Instant::now() > until {
            break;
        }
        for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
            // Links are not followed: they can lead round in a circle.
            if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                continue;
            }
            let Ok(name) = entry.file_name().into_string() else { continue };
            if name.starts_with('.') || SKIPPED.contains(&name.as_str()) {
                continue;
            }
            let is_asked_about = depth == 0 && ASKED_ABOUT.contains(&name.as_str());
            let path = entry.path();
            let git = !is_asked_about && path.join(".git").exists();
            if is_wanted(&path, &name) {
                found.push((depth, FolderRow { name, path: path.clone(), git }));
            }
            if (into_projects || !git) && !is_asked_about && depth < DEEPEST {
                waiting.push_back((path, depth + 1));
            }
        }
    }
    found
}

fn list_in(home: &Path, drives: &Path, wanted: Option<&Path>) -> Result<FolderList> {
    let home = home.canonicalize()?;
    // The tests on GitHub run on Linux, where there is no such folder.
    let drives = drives.canonicalize().unwrap_or_else(|_| drives.to_owned());
    let path = wanted.map_or_else(|| home.clone(), |wanted| as_written(&home, wanted));
    let path = path.canonicalize().context(word!("Такой папки нет", "There is no such folder"))?;
    let on_a_drive = path.starts_with(&drives) && path != drives;
    if !path.starts_with(&home) && !on_a_drive {
        bail!(say!(
            "Показываю только папки внутри {} и на дисках",
            "Only folders inside {} and on drives are shown",
            home.display()
        ));
    }
    if !path.is_dir() {
        bail!(word!("Это файл, а нужна папка", "That is a file, and a folder is needed"));
    }
    let Ok(entries) = std::fs::read_dir(&path) else {
        bail!(word!(
            "macOS не пускает Горыныча в эту папку. Разреши доступ в настройках: «Конфиденциальность и безопасность», «Файлы и папки»",
            "macOS does not let Gorynych into this folder. Allow it here: System Settings, Privacy & Security, Files & Folders"
        ));
    };
    let is_home = path == home;
    let mut folders: Vec<FolderRow> = entries
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .filter(|(name, _)| !name.starts_with('.') && name != "Library" && name != "node_modules")
        .map(|(name, path)| {
            let git = !(is_home && ASKED_ABOUT.contains(&name.as_str())) && path.join(".git").exists();
            FolderRow { name, path, git }
        })
        .collect();
    folders.sort_by_key(|row| row.name.to_lowercase());
    if is_home {
        folders.extend(drives_in(&drives));
    }
    let parent = if is_home {
        None
    } else if path.parent() == Some(&drives) {
        Some(home.clone())
    } else {
        path.parent().map(Path::to_owned)
    };
    Ok(FolderList { path, home, parent, folders })
}

/// Drives to work on. The system's own is a link here, and an opened installer cannot be written to.
fn drives_in(drives: &Path) -> Vec<FolderRow> {
    let until = Instant::now() + Duration::from_millis(500);
    // One that says nothing is there all the same: the person may want to wake it up.
    let is_ours = |path: PathBuf| {
        let asked = ask(&path.clone(), move || can_be_written(&path));
        asked.and_then(|asked| asked.until(until)).unwrap_or(true)
    };
    let entries = std::fs::read_dir(drives).into_iter().flatten().flatten();
    let mut rows: Vec<FolderRow> = entries
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()) && is_ours(entry.path()))
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .filter(|(name, _)| !name.starts_with('.'))
        .map(|(name, path)| FolderRow { name: say!("Диск {name}", "Drive {name}"), path, git: false })
        .collect();
    rows.sort_by_key(|row| row.name.to_lowercase());
    rows
}

fn can_be_written(path: &Path) -> bool {
    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else { return false };
    // SAFETY: a valid string that ends with a zero, and `access` keeps nothing of it.
    unsafe { libc::access(path.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(test)]
mod tests {
    use std::fs::{Permissions, create_dir_all, set_permissions, write};
    use std::os::unix::fs::PermissionsExt as _;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    struct Mac {
        home: PathBuf,
        drives: PathBuf,
        _dir: tempfile::TempDir,
    }

    fn mac() -> Mac {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (home, drives) = (root.join("home"), root.join("Volumes"));
        for folder in
            ["Проекты/сайт/.git", "Проекты/сайт/node_modules", "Documents/.git", "Library", ".config", "code/.git"]
        {
            create_dir_all(home.join(folder)).unwrap();
        }
        write(home.join("заметка.txt"), "").unwrap();
        for folder in ["HDD/Работа/.git", "Installer"] {
            create_dir_all(drives.join(folder)).unwrap();
        }
        std::os::unix::fs::symlink("/", drives.join("Macintosh HD")).unwrap();
        set_permissions(drives.join("Installer"), Permissions::from_mode(0o555)).unwrap();
        Mac { home, drives, _dir: dir }
    }

    impl Mac {
        fn names(&self, wanted: Option<&Path>) -> Vec<String> {
            let list = list_in(&self.home, &self.drives, wanted).unwrap();
            list.folders.into_iter().map(|row| if row.git { format!("{} (git)", row.name) } else { row.name }).collect()
        }
    }

    #[test]
    fn home_shows_folders_and_drives_without_files_and_hidden_ones() {
        assert_eq!(mac().names(None), ["code (git)", "Documents", "Проекты", "Диск HDD"]);
    }

    #[test]
    fn a_project_is_marked_and_what_it_has_installed_is_not_shown() {
        let mac = mac();
        assert_eq!(mac.names(Some(&mac.home.join("Проекты"))), ["сайт (git)"]);
        assert!(mac.names(Some(&mac.home.join("Проекты/сайт"))).is_empty());
    }

    #[test]
    fn a_drive_can_be_walked_and_leads_back_home() {
        let mac = mac();
        let drive = mac.drives.join("HDD");
        assert_eq!(mac.names(Some(&drive)), ["Работа (git)"]);
        let parent = |path: &Path| list_in(&mac.home, &mac.drives, Some(path)).unwrap().parent;
        assert_eq!(parent(&drive), Some(mac.home.clone()));
        assert_eq!(parent(&drive.join("Работа")), Some(drive));
        assert_eq!(parent(&mac.home), None);
        assert_eq!(parent(&mac.home.join("Проекты")), Some(mac.home.clone()));
    }

    #[test]
    fn nothing_else_of_the_mac_is_shown() {
        let mac = mac();
        let elsewhere = ["/", "/etc", "/Users"].map(PathBuf::from);
        let around =
            [mac.drives.clone(), mac.drives.join("Macintosh HD"), mac.home.join(".."), mac.home.join("no such")];
        for path in elsewhere.iter().chain(&around) {
            assert!(list_in(&mac.home, &mac.drives, Some(path)).is_err(), "{}", path.display());
        }
    }

    #[test]
    fn a_path_can_be_written_as_in_a_terminal() {
        let mac = mac();
        create_dir_all(mac.home.join("Мои проекты/сайт")).unwrap();
        let place = mac.home.join("Мои проекты");
        for written in [
            "~/Мои проекты",
            " ~/Мои проекты/ ",
            "~/Мои\\ проекты",
            "\"~/Мои проекты\"",
            "Мои проекты",
            place.to_str().unwrap(),
        ] {
            let list = list_in(&mac.home, &mac.drives, Some(Path::new(written))).unwrap();
            assert_eq!((list.path, list.home), (place.clone(), mac.home.clone()), "{written}");
        }
        assert_eq!(list_in(&mac.home, &mac.drives, Some(Path::new("~"))).unwrap().path, mac.home);
        let problem = list_in(&mac.home, &mac.drives, Some(Path::new("~/заметка.txt"))).err().unwrap();
        assert!(problem.to_string().contains("нужна папка"));
    }

    #[test]
    fn a_folder_is_found_by_a_piece_of_its_name() {
        let mac = mac();
        for folder in ["Проекты/Сайт студии", "Проекты/сайт/src/сайт-внутри", "Documents/сайт", "Library/сайт"]
        {
            create_dir_all(mac.home.join(folder)).unwrap();
        }
        create_dir_all(mac.drives.join("HDD/Старое/сайт 2020")).unwrap();
        std::os::unix::fs::symlink(&mac.home, mac.home.join("Проекты/круг")).unwrap();
        let from = [mac.home.clone(), mac.drives.join("HDD")];
        let find = |words: &str| -> Vec<String> {
            find_in(&from, words, Duration::from_secs(5)).into_iter().map(|row| row.name).collect()
        };
        assert_eq!(find("САЙТ"), ["сайт", "Сайт студии", "сайт 2020"], "projects first, nothing out of a project");
        assert_eq!(find("студ сайт"), ["Сайт студии"]);
        assert!(find("").is_empty() && find("нет такой").is_empty());
        assert!(find_in(&from, "сайт", Duration::ZERO).is_empty(), "it does not go on for ever");
    }

    /// It has to spin up first, or it belongs to a Mac that is gone: whoever looks into it is held there.
    #[test]
    fn a_drive_that_sleeps_hides_nothing_of_the_others_and_nobody_else_is_held_there() {
        let mac = mac();
        let drive = mac.drives.join("HDD");
        let held = Arc::new(AtomicUsize::new(0));
        let look = || {
            let (sleeping, held) = (drive.clone(), held.clone());
            let has_words = move |path: &Path, called: &str| {
                if path.starts_with(&sleeping) {
                    held.fetch_add(1, Ordering::SeqCst);
                    std::thread::sleep(Duration::from_secs(3));
                }
                called == "code"
            };
            let began = Instant::now();
            let from = [drive.clone(), mac.home.clone()];
            let found: Vec<String> =
                walk(&from, Duration::from_millis(300), false, has_words).into_iter().map(|row| row.name).collect();
            (found, began.elapsed())
        };
        for _ in 0..2 {
            let (found, took) = look();
            assert_eq!(found, ["code"], "all of the time went to the one that sleeps");
            assert!(took < Duration::from_secs(2), "{took:?}");
        }
        assert_eq!(held.load(Ordering::SeqCst), 1, "each letter that one types would hold another one there");
    }

    #[test]
    fn a_folder_that_was_let_go_over_the_page_is_known_by_its_name_and_what_is_in_it() {
        let mac = mac();
        // The Mac may keep the "й" in two pieces.
        for (folder, note) in
            [("Vault/Музеи\u{306}", "Зал.md"), ("site/docs/Музей", "План.md"), ("Old/Музей", "Зал.md")]
        {
            create_dir_all(mac.home.join(folder)).unwrap();
            write(mac.home.join(folder).join(note), "").unwrap();
        }
        create_dir_all(mac.home.join("site/.git")).unwrap();
        let which = |inside: &[&str]| {
            let inside: Vec<String> = inside.iter().map(|name| (*name).into()).collect();
            which_in(std::slice::from_ref(&mac.home), "Музей", &inside, Duration::from_secs(5)).len()
        };
        assert_eq!((which(&["План.md"]), which(&["Зал.md"]), which(&[]), which(&["Нет.md"])), (1, 2, 3, 0));
    }
}
