//! New versions, without installing them by hand. A build is laid on a shelf, a folder that all users of this Mac share
//! (`packaging/macos/hand-over.sh`), and every Fugue here finds it by itself. It is made ready while the agents work, and
//! takes the place of the running app when the person says so, or when the app is closed anyway.
//!
//! Everybody on this Mac can write to that shelf, so nothing on it is believed. The new app has to be signed as this one
//! is, has to be newer, and has to show its page once in a window that nobody sees.

use std::ffi::{CString, OsStr};
use std::fmt;
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::{DirBuilderExt as _, PermissionsExt as _};
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail, ensure};

const SHELF: &str = "/Users/Shared/Fugue";
/// Another shelf, for tries.
const OTHER_SHELF: &str = "FUGUE_UPDATES";

/// Numbers compare as numbers: 0.10 is newer than 0.9.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct Version([u32; 3]);

impl Version {
    fn read(text: &str) -> Option<Self> {
        let mut parts = text.trim().split('.').map(|part| part.parse().ok());
        let version = Self([parts.next()??, parts.next()??, parts.next()??]);
        parts.next().is_none().then_some(version)
    }
}

impl fmt::Display for Version {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        let [first, second, third] = self.0;
        write!(out, "{first}.{second}.{third}")
    }
}

pub struct Updates {
    /// The running app. It is the one that is replaced.
    app: PathBuf,
    current: Version,
    shelf: PathBuf,
    /// Where new versions are made ready: a folder of our own.
    bench: PathBuf,
    /// A build that was no good. It is not tried again and again.
    refused: Option<(PathBuf, Option<SystemTime>)>,
}

/// A newer app that has been tried and waits for its moment.
#[derive(Clone, Debug)]
pub struct Ready {
    pub version: String,
    new: PathBuf,
    app: PathBuf,
}

/// The app was not good enough, and this is why.
#[derive(Debug)]
pub struct Refused {
    pub version: String,
    pub problem: anyhow::Error,
}

impl Updates {
    /// `None` for a program without an app around it, like one that is being worked on.
    pub fn of_this_app(data: &Path) -> Option<Self> {
        let program = std::env::current_exe().ok()?.canonicalize().ok()?;
        let app = program.ancestors().find(|folder| folder.extension() == Some(OsStr::new("app")))?;
        let shelf = std::env::var_os(OTHER_SHELF).map_or(PathBuf::from(SHELF), PathBuf::from);
        Self::new(app, env!("CARGO_PKG_VERSION"), &shelf, &data.join("updates"))
    }

    fn new(app: &Path, current: &str, shelf: &Path, bench: &Path) -> Option<Self> {
        let current = Version::read(current)?;
        Some(Self { app: app.into(), current, shelf: shelf.into(), bench: bench.into(), refused: None })
    }

    /// The version before this one still lies on the bench. Nobody runs from there any more.
    pub fn clean_up(&self) {
        if self.bench.exists()
            && let Err(problem) = std::fs::remove_dir_all(&self.bench)
        {
            eprintln!("the version before was not removed: {problem}");
        }
    }

    /// Looks for a newer build and makes it ready, which takes some seconds.
    pub fn look(&mut self) -> Option<Result<Ready, Refused>> {
        let (version, build) = newest(&self.shelf)?;
        let changed = build.metadata().and_then(|about| about.modified()).ok();
        let is_known = self.refused.as_ref().is_some_and(|known| *known == (build.clone(), changed));
        if version <= self.current || is_known {
            return None;
        }
        let ready = self.prepare(&build).map_err(|problem| {
            self.refused = Some((build, changed));
            Refused { version: version.to_string(), problem }
        });
        // The same one is not made ready twice.
        if ready.is_ok() {
            self.current = version;
        }
        Some(ready)
    }

    fn prepare(&self, build: &Path) -> Result<Ready> {
        ensure!(!self.app.to_string_lossy().contains("/AppTranslocation/"), "Перенеси Fugue в папку «Программы»");
        let making = self.bench.join("making");
        if making.exists() {
            std::fs::remove_dir_all(&making)?;
        }
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(&making)?;
        // First a copy that nobody else can change any more, and then every look at it.
        let copy = making.join("build.zip");
        std::fs::copy(build, &copy).context("Сборка не прочиталась")?;
        let name = self.app.file_name().context("an app without a name")?;
        holds_only(&copy, &name.to_string_lossy())?;
        run("/usr/bin/ditto", &["-x".as_ref(), "-k".as_ref(), copy.as_ref(), making.as_ref()])
            .context("Сборка не распаковалась")?;
        let new = making.join(name);
        is_ours(&new, &self.app)?;
        let version = version_of(&new)?;
        ensure!(version > self.current, "Внутри версия {version}, она не новее");
        shows_its_page(&new, &making.join("data"))?;
        // Nothing touches this one from now on, whatever comes to the shelf.
        let place = self.bench.join(version.to_string());
        if place.exists() {
            std::fs::remove_dir_all(&place)?;
        }
        std::fs::create_dir(&place)?;
        let new_name = place.join(new.file_name().unwrap_or_default());
        std::fs::rename(&new, &new_name)?;
        std::fs::remove_dir_all(&making)?;
        Ok(Ready { version: version.to_string(), new: new_name, app: self.app.clone() })
    }
}

impl Ready {
    /// Both apps change their places at once, so there is never a moment without one. The running one goes on: its files
    /// are only somewhere else now.
    pub fn take_over(&self) -> Result<()> {
        let [new, app] = [&self.new, &self.app].map(|path| CString::new(path.as_os_str().as_bytes()));
        let (new, app) = (new?, app?);
        // SAFETY: two paths that end with a zero and live until the call is over.
        let done = unsafe { libc::renamex_np(new.as_ptr(), app.as_ptr(), libc::RENAME_SWAP) };
        if done == 0 {
            return Ok(());
        }
        let problem = std::io::Error::last_os_error();
        match problem.raw_os_error() {
            Some(libc::EPERM | libc::EACCES) => bail!(
                "Fugue не может сменить себя там, где лежит. Перенеси его в папку «Программы». Если он уже там, разреши ему это: Системные настройки, Конфиденциальность и безопасность, Управление приложениями."
            ),
            _ => Err(problem).context("Приложение не заменилось"),
        }
    }

    /// Opens the app as soon as this one has ended: two cannot work with the same data.
    pub fn open_after_us(&self) -> Result<()> {
        open_after(std::process::id(), Path::new("/usr/bin/open"), &self.app)
    }
}

/// For a while macOS may take an app that has just ended for one that still runs, and then it says yes and opens nothing.
/// So this looks whether the app is there, and asks again if it is not.
fn open_after(us: u32, open: &Path, app: &Path) -> Result<()> {
    const WAIT: &str = r#"
        us=$1 open=$2 app=$3; shift 3
        while kill -0 "$us" 2>/dev/null; do sleep 0.1; done
        for turn in 1 2 3 4 5 6 7 8 9 10; do
            "$open" "$@" "$app"
            for look in 1 2 3 4; do
                sleep 0.5
                case "$(ps -U "$(id -u)" -o command=)" in *"$app/Contents/MacOS/"*) exit ;; esac
            done
        done"#;
    let mut wait = Command::new("/bin/sh");
    wait.args(["-c", WAIT, "sh", &us.to_string()]).arg(open).arg(app).process_group(0);
    // A try goes on as a try, with data of its own.
    for (name, value) in std::env::vars().filter(|(name, _)| name.starts_with("FUGUE_")) {
        wait.arg("--env").arg(format!("{name}={value}"));
    }
    wait.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    Ok(())
}

/// Builds are called `Fugue-0.3.0.zip`.
fn newest(shelf: &Path) -> Option<(Version, PathBuf)> {
    let files = std::fs::read_dir(shelf).ok()?.flatten().map(|entry| entry.path());
    let version_in =
        |path: &Path| Version::read(path.file_name()?.to_str()?.strip_prefix("Fugue-")?.strip_suffix(".zip")?);
    files.filter_map(|path| Some((version_in(&path)?, path))).max_by_key(|(version, _)| *version)
}

fn run(program: &str, words: &[&OsStr]) -> Result<String> {
    let said = Command::new(program).args(words).stdin(Stdio::null()).output()?;
    let problem = String::from_utf8_lossy(&said.stderr).trim().to_owned();
    ensure!(said.status.success(), "{problem}");
    Ok(String::from_utf8_lossy(&said.stdout).into_owned())
}

/// An archive can lead its unpacker out of the folder, with `..` or with links. An app of ours has neither.
fn holds_only(build: &Path, app: &str) -> Result<()> {
    let names = run("/usr/bin/unzip", &["-Z1".as_ref(), build.as_ref()]).context("Сборка не прочиталась")?;
    let about = run("/usr/bin/unzip", &["-Z".as_ref(), build.as_ref()])?;
    let stays = |path: &str| path.split('/').next() == Some(app) && !path.split('/').any(|part| part == "..");
    let has_links = about.lines().any(|line| line.starts_with('l'));
    ensure!(!has_links && names.lines().all(stays), "В сборке лишнее");
    Ok(())
}

/// Whether both were signed with the same certificate, under the same name, and nothing in the new one was changed since.
fn is_ours(new: &Path, app: &Path) -> Result<()> {
    let said = run("/usr/bin/codesign", &["-d".as_ref(), "-r-".as_ref(), app.as_ref()])?;
    let demand = said.lines().find_map(|line| line.strip_prefix("designated => ")).unwrap_or_default();
    // Without a certificate every build is only like itself.
    ensure!(demand.contains("certificate"), "Эта сборка подписана не сертификатом, и новую сверить не с чем");
    let demand = format!("={demand}");
    let words: [&OsStr; 6] =
        ["--verify".as_ref(), "--strict".as_ref(), "--deep".as_ref(), "-R".as_ref(), demand.as_ref(), new.as_ref()];
    run("/usr/bin/codesign", &words).map(drop).context("Подпись не наша")
}

fn version_of(app: &Path) -> Result<Version> {
    let about = app.join("Contents/Info.plist");
    let words: [&OsStr; 6] = [
        "-extract".as_ref(),
        "CFBundleShortVersionString".as_ref(),
        "raw".as_ref(),
        "-o".as_ref(),
        "-".as_ref(),
        about.as_ref(),
    ];
    Version::read(&run("/usr/bin/plutil", &words)?).context("a version nobody can read")
}

/// The same try that every build has to pass where it is made, on this Mac and with data of its own.
fn shows_its_page(app: &Path, data: &Path) -> Result<()> {
    const PATIENCE: Duration = Duration::from_secs(60);
    let program =
        std::fs::read_dir(app.join("Contents/MacOS"))?.flatten().next().context("an app without a program")?;
    ensure!(program.metadata()?.permissions().mode() & 0o100 != 0, "a program that cannot be started");
    let mut child = Command::new(program.path())
        .arg("--check")
        .env("FUGUE_DATA", data)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let began = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if began.elapsed() > PATIENCE {
            let _ = child.kill();
            break child.wait()?;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    ensure!(status.success(), "Новая версия не показала свою страницу на этом Mac");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_build_on_the_shelf_is_found_by_its_number() {
        let shelf = tempfile::tempdir().unwrap();
        assert!(newest(shelf.path()).is_none() && newest(Path::new("/nowhere/at/all")).is_none());
        for name in ["Fugue-0.9.0.zip", "Fugue-0.10.0.zip", "Fugue-0.10.zip", "Fugue-9.9.9.zip.part", "Shtab-8.0.0.zip"]
        {
            std::fs::write(shelf.path().join(name), "").unwrap();
        }
        let (version, build) = newest(shelf.path()).unwrap();
        assert_eq!((version.to_string().as_str(), build), ("0.10.0", shelf.path().join("Fugue-0.10.0.zip")));
    }

    /// An app of two files that says it works, or that it does not. `sign`: with this certificate of the test.
    fn app(folder: &Path, version: &str, works: bool) -> PathBuf {
        let app = folder.join("Fugue.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        let about = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>{version}</string>
            <key>CFBundleExecutable</key><string>Fugue</string><key>CFBundleIdentifier</key><string>fugue.test</string></dict></plist>"#
        );
        std::fs::write(app.join("Contents/Info.plist"), about).unwrap();
        let program = app.join("Contents/MacOS/Fugue");
        std::fs::write(&program, format!("#!/bin/sh\nexit {}\n", i32::from(!works))).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        app
    }

    /// Without the marks of the Finder, as `bundle.sh` makes it.
    fn pack(folder: &Path, build: &Path) {
        let mut words: Vec<&OsStr> = ["-c", "-k", "--norsrc", "--noextattr", "--noqtn"].map(OsStr::new).into();
        words.extend([folder.as_os_str(), build.as_os_str()]);
        run("/usr/bin/ditto", &words).unwrap();
    }

    fn put_on(shelf: &Path, version: &str) {
        let made = tempfile::tempdir().unwrap();
        app(made.path(), version, true);
        pack(made.path(), &shelf.join(format!("Fugue-{version}.zip")));
    }

    #[test]
    fn a_build_that_was_not_signed_as_we_are_is_refused_once_and_not_tried_again() {
        let dir = tempfile::tempdir().unwrap();
        let shelf = dir.path().join("shelf");
        std::fs::create_dir(&shelf).unwrap();
        let ours = app(dir.path(), "0.2.0", true);
        let mut updates = Updates::new(&ours, "0.2.0", &shelf, &dir.path().join("bench")).unwrap();
        assert!(updates.look().is_none(), "an empty shelf");
        put_on(&shelf, "0.2.0");
        assert!(updates.look().is_none(), "the same version");
        put_on(&shelf, "0.3.0");
        assert_eq!(updates.look().unwrap().unwrap_err().version, "0.3.0");
        assert!(updates.look().is_none(), "it is no better the second time");
        assert_eq!(version_of(&ours).unwrap().to_string(), "0.2.0");
    }

    #[test]
    fn an_archive_that_leads_out_of_its_folder_is_not_unpacked() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("made");
        std::fs::create_dir(&folder).unwrap();
        let look_into = |name: &str| {
            let build = dir.path().join(name);
            pack(&folder, &build);
            holds_only(&build, "Fugue.app")
        };
        app(&folder, "0.3.0", true);
        assert!(look_into("whole").is_ok());
        std::os::unix::fs::symlink("/tmp", folder.join("Fugue.app/away")).unwrap();
        assert!(look_into("link").is_err());
        std::fs::remove_file(folder.join("Fugue.app/away")).unwrap();
        std::fs::write(folder.join("beside"), "").unwrap();
        assert!(look_into("beside").is_err());
    }

    #[test]
    fn both_apps_change_their_places() {
        let dir = tempfile::tempdir().unwrap();
        let [old, new] = [("a", "0.2.0"), ("b", "0.3.0")].map(|(folder, version)| {
            std::fs::create_dir(dir.path().join(folder)).unwrap();
            app(&dir.path().join(folder), version, true)
        });
        let ready = Ready { version: "0.3.0".into(), new: new.clone(), app: old.clone() };
        ready.take_over().unwrap();
        assert_eq!([&old, &new].map(|app| version_of(app).unwrap().to_string()), ["0.3.0", "0.2.0"]);
        std::fs::remove_dir_all(&new).unwrap();
        assert!(ready.take_over().is_err() && old.exists(), "without a new one the old one stays");
    }

    #[test]
    fn the_app_comes_back_also_when_macos_opens_nothing_at_first() {
        let dir = tempfile::tempdir().unwrap();
        let app = app(dir.path(), "0.3.0", true);
        let asked = dir.path().join("asked");
        let script = |path: &Path, words: &str| {
            std::fs::write(path, format!("#!/bin/sh\n{words}\n")).unwrap();
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        script(&app.join("Contents/MacOS/Fugue"), "sleep 4");
        // It says yes to the first wish and does nothing. The app is the last word it is given.
        let open = dir.path().join("open");
        let words = format!(
            r#"for app; do :; done; echo "$app" >> '{}'; [ "$(wc -l < '{0}')" -lt 2 ] || "$app/Contents/MacOS/Fugue" &"#,
            asked.display()
        );
        script(&open, &words);
        let mut us = Command::new("/bin/sleep").arg("0.6").spawn().unwrap();
        open_after(us.id(), &open, &app).unwrap();
        std::thread::sleep(Duration::from_millis(300));
        assert!(!asked.exists(), "two of them would work with the same data");
        us.wait().unwrap();
        std::thread::sleep(Duration::from_millis(6500));
        let asked = std::fs::read_to_string(&asked).unwrap();
        assert_eq!(asked, format!("{0}\n{0}\n", app.display()), "asked until it runs, and not once more");
    }

    #[test]
    fn a_version_that_shows_nothing_is_not_taken() {
        let dir = tempfile::tempdir().unwrap();
        assert!(shows_its_page(&app(dir.path(), "0.3.0", true), dir.path()).is_ok());
        assert!(shows_its_page(&app(dir.path(), "0.3.0", false), dir.path()).is_err());
    }
}
