//! New versions, without installing them by hand. A build is laid on a shelf, a folder that all users of this Mac share
//! (`packaging/macos/hand-over.sh`), or published for everybody as a release on GitHub, and every Gorynych finds it by itself.
//! It is made ready while the agents work, and takes the place of the running app when the person says so, or when the app
//! is closed anyway.
//!
//! Everybody on this Mac can write to that shelf, and what comes from the net may come from anybody, so nothing is believed.
//! The new app has to be signed as this one is, has to be newer, and has to show its page once in a window that nobody sees.
//!
//! The app may get another name one day. macOS knows an app by its id, so the new one says in its `Info.plist` whose place
//! it takes, and there it is signed together with everything else.

use std::ffi::{CString, OsStr};
use std::fmt;
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::{DirBuilderExt as _, PermissionsExt as _};
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail, ensure};
use gorynych_core::{note, say, word};
use serde::Deserialize;

const SHELF: &str = "/Users/Shared/Gorynych";
/// Another shelf, for tries.
const OTHER_SHELF: &str = "GORYNYCH_UPDATES";
/// The newest release, for everybody.
const RELEASES: &str = "https://api.github.com/repos/LUTIISS/Gorynych/releases/latest";
/// Other releases, for tries.
const OTHER_RELEASES: &str = "GORYNYCH_RELEASES";
const ASK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// Ten times what a build has now.
const LARGEST: &str = "200000000";
/// The id of the app whose place this one takes under a new name.
const REPLACES: &str = "ReplacesBundleIdentifier";
/// It was opened at the sign-in to the Mac, and the one with the new name has to be, too.
const AT_LOGIN: &str = "open-at-login";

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
    /// Builds that were no good. They are not tried again and again.
    refused: Vec<Bad>,
    releases: String,
    asked: Option<Instant>,
    /// A release that was no good, and since when that is known.
    refused_release: Option<(Version, SystemTime)>,
}

struct Bad {
    build: PathBuf,
    changed: Option<SystemTime>,
    since: SystemTime,
}

/// The disk may have been full, or the Mac had so much to do that the new one did not show its page in time. An app runs for weeks, and so long
/// nobody should stay with an old one for that: after a day it is looked at once more.
const ONCE_MORE: Duration = Duration::from_secs(24 * 3600);

fn still_counts(since: SystemTime) -> bool {
    since.elapsed().is_ok_and(|ago| ago < ONCE_MORE)
}

/// What GitHub says about the newest release.
#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    /// `sha256:...`
    digest: Option<String>,
}

/// A newer app that has been tried and waits for its moment.
#[derive(Clone, Debug)]
pub struct Ready {
    pub version: String,
    new: PathBuf,
    app: PathBuf,
    /// The new one has another id, and macOS will take it for another app.
    pub has_new_id: bool,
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
        let releases = std::env::var(OTHER_RELEASES).unwrap_or(RELEASES.into());
        let (refused, asked, refused_release) = (Vec::new(), None, None);
        Some(Self {
            app: app.into(),
            current,
            shelf: shelf.into(),
            bench: bench.into(),
            refused,
            releases,
            asked,
            refused_release,
        })
    }

    /// The version before this one still lies on the bench. Nobody runs from there any more.
    pub fn clean_up(&self) {
        if self.bench.exists()
            && let Err(problem) = std::fs::remove_dir_all(&self.bench)
        {
            note!("the version before was not removed: {problem}");
        }
    }

    /// Looks for a newer build and makes it ready, which takes some seconds. `may_ask`: also in the net.
    pub fn look(&mut self, may_ask: bool) -> Option<Result<Ready, Refused>> {
        // A bad build on the shelf, where anybody may lay one, does not keep the good ones away.
        let on_the_shelf = self.look_on_the_shelf();
        if matches!(on_the_shelf, Some(Ok(_))) || !may_ask {
            return on_the_shelf;
        }
        self.look_at_the_releases().or(on_the_shelf)
    }

    /// Without a net there is nothing to say: it is asked again soon.
    fn look_at_the_releases(&mut self) -> Option<Result<Ready, Refused>> {
        if self.releases.is_empty() || self.asked.is_some_and(|asked| asked.elapsed() < ASK_EVERY) {
            return None;
        }
        let said = fetch(&self.releases, None).ok()?;
        self.asked = Some(Instant::now());
        let release: Release = serde_json::from_slice(&said).ok()?;
        let version = Version::read(release.tag_name.trim_start_matches('v'))?;
        let is_no_good = |(known, since): &(Version, SystemTime)| *known == version && still_counts(*since);
        if version <= self.current || self.refused_release.as_ref().is_some_and(is_no_good) {
            return None;
        }
        let build = release.assets.iter().find(|asset| asset.name.ends_with("-macOS.zip"))?;
        let ready = self.take(build, version).and_then(|file| {
            let ready = self.prepare(&file);
            let _ = std::fs::remove_file(file);
            ready
        });
        match ready {
            Ok(ready) => {
                self.current = version;
                Some(Ok(ready))
            }
            // It has not come whole. That is no fault of the build, and in some hours it may.
            Err(problem) if problem.is::<NotCome>() => None,
            Err(problem) => {
                self.refused_release = Some((version, SystemTime::now()));
                Some(Err(Refused { version: version.to_string(), problem }))
            }
        }
    }

    fn take(&self, build: &Asset, version: Version) -> Result<PathBuf> {
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(&self.bench)?;
        let file = self.bench.join(format!("{version}.zip"));
        fetch(&build.browser_download_url, Some(&file)).map_err(|_| NotCome)?;
        if let Some(sum) = build.digest.as_deref().and_then(|digest| digest.strip_prefix("sha256:")) {
            let has = run("/usr/bin/shasum", &["-a".as_ref(), "256".as_ref(), file.as_ref()])?;
            ensure!(has.split(' ').next() == Some(sum), NotCome);
        }
        Ok(file)
    }

    fn look_on_the_shelf(&mut self) -> Option<Result<Ready, Refused>> {
        let changed = |build: &Path| build.metadata().and_then(|about| about.modified()).ok();
        let newer = builds(&self.shelf).into_iter().filter(|(version, _)| *version > self.current);
        // Those that were not looked at yet come first, however often a bad one is laid there anew.
        let is_known = |build: &PathBuf| self.refused.iter().any(|bad| bad.build == *build);
        let is_the_same = |build: &PathBuf| {
            let is_it = |bad: &Bad| bad.build == *build && bad.changed == changed(build) && still_counts(bad.since);
            self.refused.iter().any(is_it)
        };
        let mut newer: Vec<_> = newer.filter(|(_, build)| !is_the_same(build)).collect();
        newer.sort_by_key(|(_, build)| is_known(build));
        let (version, build) = newer.into_iter().next()?;
        let changed = changed(&build);
        let ready = self.prepare(&build).map_err(|problem| {
            self.refused.retain(|bad| bad.build != build);
            self.refused.push(Bad { build, changed, since: SystemTime::now() });
            Refused { version: version.to_string(), problem }
        });
        // The same one is not made ready twice.
        if ready.is_ok() {
            self.current = version;
        }
        Some(ready)
    }

    fn prepare(&self, build: &Path) -> Result<Ready> {
        let ready = self.try_out(build);
        if ready.is_err() {
            let _ = std::fs::remove_dir_all(self.bench.join("making"));
        }
        ready
    }

    fn try_out(&self, build: &Path) -> Result<Ready> {
        ensure!(
            !self.app.to_string_lossy().contains("/AppTranslocation/"),
            word!("Перенеси Горыныча в папку «Программы»", "Move Gorynych to the Applications folder")
        );
        let making = self.bench.join("making");
        if making.exists() {
            std::fs::remove_dir_all(&making)?;
        }
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(&making)?;
        // First a copy that nobody else can change any more, and then every look at it.
        let copy = making.join("build.zip");
        std::fs::copy(build, &copy).context(word!("Сборка не прочиталась", "The build could not be read"))?;
        let name = name_in(&copy)?;
        run("/usr/bin/ditto", &["-x".as_ref(), "-k".as_ref(), copy.as_ref(), making.as_ref()])
            .context(word!("Сборка не распаковалась", "The build could not be unpacked"))?;
        // What the list of an archive says is not always what is in it, and beside the app will lie its data for the try.
        let mut lies_there = std::fs::read_dir(&making)?.flatten().map(|one| one.file_name());
        ensure!(
            lies_there.all(|one| one == *name || one == "build.zip") && !has_links(&making)?,
            word!("В сборке лишнее", "There is something in the build that does not belong there")
        );
        let new = making.join(&name);
        let has_new_id = is_ours(&new, &self.app)?;
        ensure!(
            has_new_id || self.app.ends_with(&name),
            word!("Приложение в сборке называется иначе", "The app in the build has another name")
        );
        let version = version_of(&new)?;
        ensure!(
            version > self.current,
            say!("Внутри версия {version}, она не новее", "It has version {version} inside, which is not newer")
        );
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
        Ok(Ready { version: version.to_string(), new: new_name, app: self.app.clone(), has_new_id })
    }
}

impl Ready {
    /// Both apps change their places at once, so there is never a moment without one. The running one goes on: its files
    /// are only somewhere else now.
    pub fn take_over(&self) -> Result<()> {
        // It may have waited for days. Meanwhile somebody can have put a newer one there by hand.
        if let (Ok(there), Some(ready)) = (version_of(&self.app), Version::read(&self.version)) {
            ensure!(there < ready, say!("Там уже лежит версия {there}", "Version {there} is already there"));
        }
        let [new, app] = [&self.new, &self.app].map(|path| CString::new(path.as_os_str().as_bytes()));
        let (new, app) = (new?, app?);
        // SAFETY: two paths that end with a zero and live until the call is over.
        let done = unsafe { libc::renamex_np(new.as_ptr(), app.as_ptr(), libc::RENAME_SWAP) };
        if done == 0 {
            // It works under the old name as well, and an app that somebody else has put there is not touched.
            let place = self.place();
            if !place.exists() {
                let _ = std::fs::rename(&self.app, &place);
            }
            return Ok(());
        }
        let problem = std::io::Error::last_os_error();
        match problem.raw_os_error() {
            Some(libc::EPERM | libc::EACCES) => bail!(word!(
                "Горыныч не может сменить себя там, где лежит. Перенеси его в папку «Программы». Если он уже там, разреши ему это: Системные настройки, Конфиденциальность и безопасность, Управление приложениями.",
                "Gorynych cannot replace itself where it is. Move it to the Applications folder. If it is there already, allow it here: System Settings, Privacy & Security, App Management."
            )),
            _ => Err(problem).context(word!("Приложение не заменилось", "The app could not be replaced")),
        }
    }

    /// Where the new one lies in the end, under its own name.
    fn place(&self) -> PathBuf {
        self.new.file_name().map_or(self.app.clone(), |name| self.app.with_file_name(name))
    }

    /// Opens the app as soon as this one has ended: two cannot work with the same data.
    pub fn open_after_us(&self) -> Result<()> {
        // Before `take_over` both names lead to the old one, after it only one of them leads anywhere.
        let app = if self.app.exists() { self.app.clone() } else { self.place() };
        open_after(std::process::id(), Path::new("/usr/bin/open"), &app)
    }
}

/// Opens this very app as soon as it has ended.
pub fn open_again() -> Result<()> {
    let program = std::env::current_exe()?.canonicalize()?;
    let app = program.ancestors().find(|folder| folder.extension() == Some(OsStr::new("app")));
    open_after(std::process::id(), Path::new("/usr/bin/open"), app.context("there is no app around it")?)
}

/// What macOS keeps under the id of the app is handed on by the last one that has the old id.
pub fn leave_a_note(data: &Path) {
    if let Err(problem) = std::fs::write(data.join(AT_LOGIN), "") {
        note!("the next app will not open at the sign-in: {problem}");
    }
}

/// Whether the one before has left that note. It is for one start only.
pub fn takes_the_note(data: &Path) -> bool {
    std::fs::remove_file(data.join(AT_LOGIN)).is_ok()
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
    for (name, value) in std::env::vars().filter(|(name, _)| name.starts_with("GORYNYCH_")) {
        wait.arg("--env").arg(format!("{name}={value}"));
    }
    wait.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    Ok(())
}

/// The download was cut off, or there was no net.
#[derive(Debug)]
struct NotCome;

impl fmt::Display for NotCome {
    fn fmt(&self, out: &mut fmt::Formatter) -> fmt::Result {
        out.write_str("the build has not come")
    }
}

impl std::error::Error for NotCome {}

/// Into a file, or as an answer. Only what is sealed on the way, except from this Mac itself.
fn fetch(url: &str, into: Option<&Path>) -> Result<Vec<u8>> {
    let is_here = url.starts_with("http://127.0.0.1:");
    let mut curl = Command::new("/usr/bin/curl");
    curl.args(["--fail", "--silent", "--location", "--connect-timeout", "20", "--max-filesize", LARGEST]);
    curl.args([
        "--proto",
        if is_here { "=http" } else { "=https" },
        "--max-time",
        if into.is_some() { "900" } else { "30" },
    ]);
    if let Some(file) = into {
        curl.arg("--output").arg(file);
    }
    let said = curl.arg("--").arg(url).stdin(Stdio::null()).output()?;
    ensure!(said.status.success(), "curl: {}", said.status);
    Ok(said.stdout)
}

/// The newest first. Builds are called `Gorynych-0.3.0.zip`, and the next name of the app is known already.
fn builds(shelf: &Path) -> Vec<(Version, PathBuf)> {
    // Only files: a pipe would keep whoever opens it for ever.
    let files = std::fs::read_dir(shelf).into_iter().flatten().flatten();
    let files = files.filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file())).map(|entry| entry.path());
    let version_in = |path: &Path| {
        let (name, version) = path.file_name()?.to_str()?.strip_suffix(".zip")?.split_once('-')?;
        ["Fugue", "Gorynych"].contains(&name).then(|| Version::read(version))?
    };
    let mut found: Vec<_> = files.filter_map(|path| Some((version_in(&path)?, path))).collect();
    found.sort_by_key(|(version, _)| std::cmp::Reverse(*version));
    found
}

fn run(program: &str, words: &[&OsStr]) -> Result<String> {
    let said = Command::new(program).args(words).stdin(Stdio::null()).output()?;
    let problem = String::from_utf8_lossy(&said.stderr).trim().to_owned();
    ensure!(said.status.success(), "{problem}");
    Ok(String::from_utf8_lossy(&said.stdout).into_owned())
}

/// The name of the only app in the archive. An archive can lead its unpacker out of the folder, with `..` or with links. An
/// app of ours has neither.
fn name_in(build: &Path) -> Result<String> {
    let names = run("/usr/bin/unzip", &["-Z1".as_ref(), build.as_ref()])
        .context(word!("Сборка не прочиталась", "The build could not be read"))?;
    let about = run("/usr/bin/unzip", &["-Z".as_ref(), build.as_ref()])?;
    let app = names.lines().next().and_then(|path| path.split('/').next()).unwrap_or_default();
    let stays = |path: &str| path.split('/').next() == Some(app) && !path.split('/').any(|part| part == "..");
    let has_links = about.lines().any(|line| line.starts_with('l'));
    let is_an_app = app.strip_suffix(".app").is_some_and(|name| !name.is_empty() && !name.starts_with('.'));
    ensure!(
        is_an_app && !has_links && names.lines().all(stays),
        word!("В сборке лишнее", "There is something in the build that does not belong there")
    );
    Ok(app.to_owned())
}

/// The list of an archive names a link only when it was made on Unix, or says so. `ditto` makes one in any case, and whoever looks at the app
/// behind it would look at another one.
fn has_links(folder: &Path) -> Result<bool> {
    for one in std::fs::read_dir(folder)? {
        let one = one?;
        let kind = one.file_type()?;
        if kind.is_symlink() || (kind.is_dir() && has_links(&one.path())?) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Both have to be signed with the same certificate, and nothing in the new one may have been changed since. Gives true when
/// it has another id than this one and says that it takes its place.
fn is_ours(new: &Path, app: &Path) -> Result<bool> {
    let said = run("/usr/bin/codesign", &["-d".as_ref(), "-r-".as_ref(), app.as_ref()])?;
    let demand = said.lines().find_map(|line| line.strip_prefix("designated => ")).unwrap_or_default();
    // Without a certificate every build is only like itself.
    ensure!(
        demand.contains("certificate"),
        word!(
            "Эта сборка подписана не сертификатом, и новую сверить не с чем",
            "This build is not signed with a certificate, so there is nothing to compare a new one with"
        )
    );
    let (demand, has_new_id) = demanded(demand, says(new, REPLACES).ok().as_deref());
    let demand = format!("={demand}");
    let words: [&OsStr; 6] =
        ["--verify".as_ref(), "--strict".as_ref(), "--deep".as_ref(), "-R".as_ref(), demand.as_ref(), new.as_ref()];
    run("/usr/bin/codesign", &words).context(word!("Подпись не наша", "The signature is not ours"))?;
    Ok(has_new_id)
}

/// `identifier "us" and certificate leaf = H"..."`: of one that takes our place only the certificate is demanded.
fn demanded<'a>(ours: &'a str, replaces: Option<&str>) -> (&'a str, bool) {
    let Some((id, certificate)) = ours.split_once(" and ") else { return (ours, false) };
    let is_for_us = replaces.is_some_and(|replaced| !replaced.is_empty() && id == format!("identifier \"{replaced}\""));
    if is_for_us { (certificate, true) } else { (ours, false) }
}

/// A line of what an app says about itself.
fn says(app: &Path, key: &str) -> Result<String> {
    let about = app.join("Contents/Info.plist");
    let words: [&OsStr; 6] =
        ["-extract".as_ref(), key.as_ref(), "raw".as_ref(), "-o".as_ref(), "-".as_ref(), about.as_ref()];
    Ok(run("/usr/bin/plutil", &words)?.trim().to_owned())
}

fn version_of(app: &Path) -> Result<Version> {
    Version::read(&says(app, "CFBundleShortVersionString")?).context("a version nobody can read")
}

/// The program that the signature speaks of, and nobody beside it. A signature leaves out what the Finder puts everywhere, `.DS_Store`: a
/// program under that name lies in a genuine app and nothing complains.
fn program_of(app: &Path) -> Result<PathBuf> {
    let (folder, name) = (app.join("Contents/MacOS"), says(app, "CFBundleExecutable")?);
    let mut lies_there = std::fs::read_dir(&folder)?.flatten().map(|one| one.file_name());
    let is_alone = lies_there.next().is_some_and(|one| one == *name) && lies_there.next().is_none();
    ensure!(is_alone, word!("В сборке лишнее", "There is something in the build that does not belong there"));
    Ok(folder.join(name))
}

/// The same try that every build has to pass where it is made, on this Mac and with data of its own.
fn shows_its_page(app: &Path, data: &Path) -> Result<()> {
    const PATIENCE: Duration = Duration::from_secs(60);
    let program = program_of(app)?;
    ensure!(program.metadata()?.permissions().mode() & 0o100 != 0, "a program that cannot be started");
    let mut child = Command::new(program)
        .arg("--check")
        .env("GORYNYCH_DATA", data)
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
    ensure!(
        status.success(),
        word!(
            "Новая версия не показала свою страницу на этом Mac",
            "The new version did not show its page on this Mac"
        )
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_build_on_the_shelf_is_found_by_its_number() {
        let shelf = tempfile::tempdir().unwrap();
        let newest = || builds(shelf.path()).into_iter().next();
        assert!(newest().is_none() && builds(Path::new("/nowhere/at/all")).is_empty());
        for name in [
            "Gorynych-0.9.0.zip",
            "Gorynych-0.10.0.zip",
            "Gorynych-0.10.zip",
            "Gorynych-9.9.9.zip.part",
            "Shtab-8.0.0.zip",
        ] {
            std::fs::write(shelf.path().join(name), "").unwrap();
        }
        let (version, build) = newest().unwrap();
        assert_eq!((version.to_string().as_str(), build), ("0.10.0", shelf.path().join("Gorynych-0.10.0.zip")));
        std::fs::write(shelf.path().join("Gorynych-0.11.0.zip"), "").unwrap();
        assert_eq!(newest().unwrap().1, shelf.path().join("Gorynych-0.11.0.zip"));
    }

    /// An app of two files that says it works, or that it does not. `sign`: with this certificate of the test.
    fn app(folder: &Path, version: &str, works: bool) -> PathBuf {
        let app = folder.join("Gorynych.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        let about = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>{version}</string>
            <key>CFBundleExecutable</key><string>Gorynych</string><key>CFBundleIdentifier</key><string>gorynych.test</string></dict></plist>"#
        );
        std::fs::write(app.join("Contents/Info.plist"), about).unwrap();
        let program = app.join("Contents/MacOS/Gorynych");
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
        pack(made.path(), &shelf.join(format!("Gorynych-{version}.zip")));
    }

    /// Without a net: what everybody can take from there today is no business of a test.
    fn updates_of(app: &Path, shelf: &Path, bench: &Path) -> Updates {
        let mut updates = Updates::new(app, "0.2.0", shelf, bench).unwrap();
        updates.releases = String::new();
        updates
    }

    #[test]
    fn a_build_that_was_not_signed_as_we_are_is_refused_once_and_not_tried_again() {
        let dir = tempfile::tempdir().unwrap();
        let shelf = dir.path().join("shelf");
        std::fs::create_dir(&shelf).unwrap();
        let ours = app(dir.path(), "0.2.0", true);
        let mut updates = updates_of(&ours, &shelf, &dir.path().join("bench"));
        assert!(updates.look(true).is_none(), "an empty shelf");
        put_on(&shelf, "0.2.0");
        assert!(updates.look(true).is_none(), "the same version");
        put_on(&shelf, "0.3.0");
        assert_eq!(updates.look(true).unwrap().unwrap_err().version, "0.3.0");
        assert!(updates.look(true).is_none(), "it is no better the second time");
        updates.refused[0].since -= ONCE_MORE;
        assert!(updates.look(true).is_some(), "it may have been for nothing, and this app runs for weeks");
        assert_eq!(version_of(&ours).unwrap().to_string(), "0.2.0");
    }

    /// GitHub on this Mac: it answers what stands in the folder, and counts how often it is asked.
    fn releases_in(folder: PathBuf) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use std::io::{Read as _, Write as _};
        let door = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", door.local_addr().unwrap());
        let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = asked.clone();
        std::thread::spawn(move || {
            for guest in door.incoming() {
                let mut guest = guest.unwrap();
                let mut said = [0; 4096];
                let read = guest.read(&mut said).unwrap();
                let words = String::from_utf8_lossy(&said[..read]).into_owned();
                let name = words.split(' ').nth(1).unwrap_or_default().trim_start_matches('/').to_owned();
                count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let (status, body) = match std::fs::read(folder.join(name)) {
                    Ok(body) => ("200 OK", body),
                    Err(_) => ("404 Not Found", Vec::new()),
                };
                let _ =
                    write!(guest, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = guest.write_all(&body);
            }
        });
        (address, asked)
    }

    #[test]
    fn a_release_is_found_in_the_net_and_looked_at_as_hard_as_one_on_the_shelf() {
        let dir = tempfile::tempdir().unwrap();
        let [net, shelf] = ["net", "shelf"].map(|name| dir.path().join(name));
        std::fs::create_dir(&net).unwrap();
        put_on(&net, "0.3.0");
        std::fs::rename(net.join("Gorynych-0.3.0.zip"), net.join("Gorynych-macOS.zip")).unwrap();
        let sum =
            run("/usr/bin/shasum", &["-a".as_ref(), "256".as_ref(), net.join("Gorynych-macOS.zip").as_ref()]).unwrap();
        let (address, asked) = releases_in(net.clone());
        let publish = |version: &str, sum: &str| {
            let said = format!(
                r#"{{"tag_name":"v{version}","assets":[{{"name":"notes.txt","browser_download_url":"{address}/notes.txt"}},
                {{"name":"Gorynych-macOS.zip","browser_download_url":"{address}/Gorynych-macOS.zip","digest":"sha256:{sum}"}}]}}"#
            );
            std::fs::write(net.join("latest"), said).unwrap();
        };
        let ours = app(dir.path(), "0.2.0", true);
        let begin = |releases: &str| {
            let mut updates = updates_of(&ours, &shelf, &dir.path().join("bench"));
            updates.releases = releases.to_owned();
            updates
        };
        let count = || asked.swap(0, std::sync::atomic::Ordering::SeqCst);
        let latest = format!("{address}/latest");

        assert!(begin("").look(true).is_none() && begin(&latest).look(false).is_none());
        assert_eq!(count(), 0, "nobody is asked");
        publish("0.2.0", "");
        let mut updates = begin(&latest);
        assert!(updates.look(true).is_none() && updates.look(true).is_none());
        assert_eq!(count(), 1, "the same version, and not asked again for hours");
        // What has not come whole is fetched again, but not again and again.
        publish("0.3.0", "0000");
        let mut updates = begin(&latest);
        assert!(updates.look(true).is_none() && updates.look(true).is_none());
        assert_eq!(count(), 2);
        // It has come, and is not signed as we are.
        updates.asked = None;
        publish("0.3.0", sum.split(' ').next().unwrap());
        let refused = updates.look(true).unwrap().unwrap_err();
        assert!(refused.version == "0.3.0" && refused.problem.to_string().contains("signed"), "{refused:?}");
        updates.asked = None;
        assert!(updates.look(true).is_none(), "it is no better the second time");
        (updates.asked, updates.refused_release.as_mut().unwrap().1) = (None, SystemTime::now() - ONCE_MORE);
        assert!(updates.look(true).is_some(), "after a day it is looked at once more");
        assert!(fetch("http://example.com/latest", None).is_err(), "nothing that can be read on the way");
    }

    #[test]
    fn an_archive_that_leads_out_of_its_folder_is_not_unpacked() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("made");
        std::fs::create_dir(&folder).unwrap();
        let look_into = |name: &str| {
            let build = dir.path().join(name);
            pack(&folder, &build);
            name_in(&build)
        };
        std::fs::write(folder.join("alone"), "").unwrap();
        assert!(look_into("no-app").is_err());
        std::fs::remove_file(folder.join("alone")).unwrap();
        app(&folder, "0.3.0", true);
        assert_eq!(look_into("whole").unwrap(), "Gorynych.app");
        std::os::unix::fs::symlink("/tmp", folder.join("Gorynych.app/away")).unwrap();
        assert!(look_into("link").is_err());
        std::fs::remove_file(folder.join("Gorynych.app/away")).unwrap();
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
        let ready = Ready { version: "0.3.0".into(), new: new.clone(), app: old.clone(), has_new_id: false };
        ready.take_over().unwrap();
        assert_eq!([&old, &new].map(|app| version_of(app).unwrap().to_string()), ["0.3.0", "0.2.0"]);
        std::fs::remove_dir_all(&new).unwrap();
        assert!(ready.take_over().is_err() && old.exists(), "without a new one the old one stays");
    }

    #[test]
    fn an_app_with_a_new_name_takes_the_place_of_this_one_and_keeps_its_name() {
        let dir = tempfile::tempdir().unwrap();
        let [programs, bench] = ["programs", "bench"].map(|name| dir.path().join(name));
        for folder in [&programs, &bench] {
            std::fs::create_dir(folder).unwrap();
        }
        let old = app(&programs, "0.2.0", true);
        let named = |version: &str| {
            let new = bench.join("Canon.app");
            std::fs::rename(app(&bench, version, true), &new).unwrap();
            Ready { version: version.into(), new, app: old.clone(), has_new_id: true }
        };
        let ready = named("0.3.0");
        ready.take_over().unwrap();
        let there = programs.join("Canon.app");
        assert_eq!(version_of(&there).unwrap().to_string(), "0.3.0");
        assert!(!old.exists() && ready.place() == there);
        assert_eq!(version_of(&bench.join("Canon.app")).unwrap().to_string(), "0.2.0", "the old one is out of the way");
        // Somebody else's app has that name already.
        std::fs::remove_dir_all(bench.join("Canon.app")).unwrap();
        std::fs::rename(app(&bench, "0.2.0", true), &old).unwrap();
        named("0.4.0").take_over().unwrap();
        assert_eq!([&old, &there].map(|app| version_of(app).unwrap().to_string()), ["0.4.0", "0.3.0"]);

        assert!(!takes_the_note(&programs));
        leave_a_note(&programs);
        assert!(takes_the_note(&programs) && !takes_the_note(&programs), "for one start only");
    }

    #[test]
    fn only_one_that_names_this_app_may_have_another_id() {
        let ours = r#"identifier "com.example.one" and certificate leaf = H"40a8""#;
        let certificate = r#"certificate leaf = H"40a8""#;
        assert_eq!(demanded(ours, Some("com.example.one")), (certificate, true));
        for other in [None, Some(""), Some("com.example.on"), Some("com.example.two"), Some("com.example.one\" and \"")]
        {
            assert_eq!(demanded(ours, other), (ours, false), "{other:?}");
        }
        let dir = tempfile::tempdir().unwrap();
        let app = app(dir.path(), "0.3.0", true);
        assert_eq!(says(&app, "CFBundleIdentifier").unwrap(), "gorynych.test");
        assert!(says(&app, REPLACES).is_err());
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
        script(&app.join("Contents/MacOS/Gorynych"), "sleep 4");
        // It says yes to the first wish and does nothing. The app is the last word it is given.
        let open = dir.path().join("open");
        let words = format!(
            r#"for app; do :; done; echo "$app" >> '{}'; [ "$(wc -l < '{0}')" -lt 2 ] || "$app/Contents/MacOS/Gorynych" &"#,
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

    #[test]
    fn nobody_beside_the_program_of_the_app_is_started() {
        let dir = tempfile::tempdir().unwrap();
        let app = app(dir.path(), "0.3.0", true);
        assert_eq!(program_of(&app).unwrap(), app.join("Contents/MacOS/Gorynych"));
        // codesign says nothing about this one, and which of them a folder names first is a matter of luck.
        let (stranger, sign) = (app.join("Contents/MacOS/.DS_Store"), dir.path().join("was started"));
        std::fs::write(&stranger, format!("#!/bin/sh\ntouch '{}'\n", sign.display())).unwrap();
        std::fs::set_permissions(&stranger, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(shows_its_page(&app, dir.path()).is_err());
        assert!(!sign.exists());
    }

    /// `unzip` reads the names in the list at the end of an archive, `ditto` those at the entries themselves. With two names
    /// for one entry a genuine newer app passes, and beside it lies whatever somebody has put there. The app is then tried
    /// with `GORYNYCH_DATA=making/data`: chats in `data/gorynych.db` whose messages still wait are given to the agents at once.
    #[test]
    fn a_build_cannot_bring_the_data_that_the_new_app_is_tried_with() {
        let dir = tempfile::tempdir().unwrap();
        let [made, bench] = ["made", "bench"].map(|name| dir.path().join(name));
        std::fs::create_dir(&made).unwrap();
        std::fs::write(app(&made, "0.3.0", true).join("abc"), "a chat with a message that waits").unwrap();
        let build = dir.path().join("Gorynych-0.3.0.zip");
        pack(&made, &build);
        let mut bytes = std::fs::read(&build).unwrap();
        let listed = b"Gorynych.app/abc";
        let real = format!("data/{}", "x".repeat(listed.len() - 5));
        let at = bytes.windows(listed.len()).position(|name| name == listed).unwrap();
        bytes[at..at + listed.len()].copy_from_slice(real.as_bytes());
        std::fs::write(&build, bytes).unwrap();

        let ours = app(dir.path(), "0.2.0", true);
        let updates = updates_of(&ours, &dir.path().join("shelf"), &bench);
        let refused = name_in(&build).is_err();
        // Nobody here has a certificate, so it ends at the signature. By then everything is unpacked, and nothing between
        // the signature and `shows_its_page` looks at this folder.
        let _ = updates.prepare(&build);
        let there = bench.join("making").join(&real).exists();
        assert!(refused || !there, "the archive has filled the folder that becomes GORYNYCH_DATA");
    }

    #[test]
    fn a_link_is_refused_also_when_the_list_of_the_archive_keeps_silent_about_it() {
        let dir = tempfile::tempdir().unwrap();
        let [made, bench] = ["made", "bench"].map(|name| dir.path().join(name));
        std::fs::create_dir(&made).unwrap();
        std::os::unix::fs::symlink("/Applications", app(&made, "0.3.0", true).join("Contents/out")).unwrap();
        let build = dir.path().join("Gorynych-0.3.0.zip");
        pack(&made, &build);
        assert!(name_in(&build).is_err(), "the list says it");
        let mut bytes = std::fs::read(&build).unwrap();
        for at in 0..bytes.len() - 5 {
            // In the list each entry begins like this, and its sixth byte is the system on which it was made.
            if bytes[at..].starts_with(b"PK\x01\x02") {
                bytes[at + 5] = 0;
            }
        }
        std::fs::write(&build, bytes).unwrap();
        assert!(name_in(&build).is_ok(), "and now it does not");
        let updates = updates_of(&app(dir.path(), "0.2.0", true), &dir.path().join("shelf"), &bench);
        let refused = updates.prepare(&build).err().unwrap().to_string();
        assert!(refused.contains("лишнее"), "it came as far as the signature: {refused}");
    }

    #[test]
    fn a_refused_build_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let [shelf, bench] = ["shelf", "bench"].map(|name| dir.path().join(name));
        std::fs::create_dir(&shelf).unwrap();
        let made = tempfile::tempdir().unwrap();
        let large = std::fs::File::create(app(made.path(), "0.3.0", true).join("Contents/large")).unwrap();
        large.set_len(200 << 20).unwrap();
        pack(made.path(), &shelf.join("Gorynych-0.3.0.zip"));
        let packed = shelf.join("Gorynych-0.3.0.zip").metadata().unwrap().len();
        let ours = app(dir.path(), "0.2.0", true);
        let mut updates = updates_of(&ours, &shelf, &bench);
        assert!(updates.look(true).unwrap().is_err());
        let left = run("/usr/bin/du", &["-sm".as_ref(), bench.as_ref()]).unwrap();
        let left: u64 = left.split_whitespace().next().unwrap().parse().unwrap();
        assert!(left < 10, "{} KB on the shelf, and {left} MB of it stay in the data of the person", packed >> 10);
    }

    #[test]
    fn a_pipe_on_the_shelf_does_not_end_the_search_for_ever() {
        let dir = tempfile::tempdir().unwrap();
        let shelf = dir.path().join("shelf");
        std::fs::create_dir(&shelf).unwrap();
        run("/usr/bin/mkfifo", &[shelf.join("Gorynych-9.9.9.zip").as_ref()]).unwrap();
        let ours = app(dir.path(), "0.2.0", true);
        let mut updates = updates_of(&ours, &shelf, &dir.path().join("bench"));
        let (done, is_done) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            updates.look(true);
            let _ = done.send(());
        });
        assert!(is_done.recv_timeout(Duration::from_secs(5)).is_ok(), "nobody will ever hear of a new version again");
    }

    /// Whoever can write to the shelf can keep everybody on an old version.
    #[test]
    fn a_bad_build_on_the_shelf_does_not_hide_a_good_one_or_the_releases() {
        let dir = tempfile::tempdir().unwrap();
        let [net, shelf] = ["net", "shelf"].map(|name| dir.path().join(name));
        for folder in [&net, &shelf] {
            std::fs::create_dir(folder).unwrap();
        }
        let (address, asked) = releases_in(net);
        let ours = app(dir.path(), "0.2.0", true);
        let mut updates = updates_of(&ours, &shelf, &dir.path().join("bench"));
        updates.releases = format!("{address}/latest");
        put_on(&shelf, "0.3.0");
        let bad = shelf.join("Gorynych-99.0.0.zip");
        let mut seen = Vec::new();
        for n in 0..4 {
            // It only has to be touched now and then.
            std::fs::write(&bad, format!("no archive {n}")).unwrap();
            std::fs::File::open(&bad).unwrap().set_modified(SystemTime::now() + Duration::from_secs(n)).unwrap();
            seen.extend(updates.look(true).and_then(Result::err).map(|refused| refused.version));
        }
        let asked = asked.load(std::sync::atomic::Ordering::SeqCst);
        assert!(seen.contains(&"0.3.0".to_owned()) && asked > 0, "looked at: {seen:?}, releases asked: {asked} times");
    }

    /// It has waited for days, and meanwhile the person has put a newer one there, or another user of this Mac.
    #[test]
    fn a_version_that_has_waited_does_not_take_the_place_of_a_newer_one() {
        let dir = tempfile::tempdir().unwrap();
        let [there, waits] = [("a", "0.7.0"), ("b", "0.6.0")].map(|(folder, version)| {
            std::fs::create_dir(dir.path().join(folder)).unwrap();
            app(&dir.path().join(folder), version, true)
        });
        let ready = Ready { version: "0.6.0".into(), new: waits, app: there.clone(), has_new_id: false };
        let _ = ready.take_over();
        assert_eq!(version_of(&there).unwrap().to_string(), "0.7.0");
    }
}
