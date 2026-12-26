//! Copies of all that only Gorynych has: the chats with their projects, parts and settings, the history of the skills, and the
//! files that were sent. They lie apart from the data, because a program that cleans up behind a deleted app takes the data along.
//! One is made every day while nobody works, if something has changed. No sign-in, no key and no connected device is in it.
//!
//! A copy is a zip with `chats.db`, `library.db` and `about.json`. Files from chats are large and never change, so they lie once
//! beside all copies.

use std::collections::{BTreeSet, HashSet};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail, ensure};
use jiff::civil::{Date, DateTime};
use jiff::tz::TimeZone;
use jiff::{SignedDuration, Timestamp, ZonedDateTime};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::accounts::AccountRef;
use crate::core::{Core, store_in};
use crate::model::{MemberState, Push};
use crate::store::{self, Store, Writing};
use crate::{library, note, profile, replies, room, say, word};

/// In the home folder, where everybody finds it. Whatever lies in the Library under the name of an app is what cleaners look
/// for, and for the documents macOS would ask a question out of nowhere.
pub const FOLDER: &str = "Gorynych Backups";
/// Those from chats, once for all copies.
const FILES: &str = "Files";
/// How the person works, for whoever wants that without the chats.
const PROFILE: &str = "Profile.gorynych";
/// The first time soon after the start: somebody may only look in for a moment every day.
const FIRST_LOOK: Duration = Duration::from_secs(2 * 60);
const LOOK_EVERY: Duration = Duration::from_secs(10 * 60);
/// A disk that is full or away is not asked every few minutes.
const AGAIN: Duration = Duration::from_secs(3600);
/// So long nobody has said anything.
const QUIET: SignedDuration = SignedDuration::from_mins(5);
/// Somebody is always at work here, and still there has to be a copy.
const NOT_LONGER_THAN: SignedDuration = SignedDuration::from_hours(3 * 24);
const TOLD_EVERY: Duration = Duration::from_millis(200);
const BREATH: Duration = Duration::from_millis(3);
/// The last copy of so many days, and of so many weeks.
const DAYS: usize = 7;
const WEEKS: usize = 4;
/// Of itself in the store: which life of the data this is, where the copies go, and how it went the last time.
const OWN: &str = "copies";

/// Where the chats and their copies are.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Copies {
    /// Where the chats themselves are.
    pub data: String,
    pub folder: String,
    /// The person has not chosen another one.
    pub is_usual: bool,
    /// The newest first.
    pub list: Vec<OneCopy>,
    /// What the files from chats take beside them, in bytes.
    pub files: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub doing: Option<Doing>,
    /// Why the last one was not made.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// What came back since the core has started.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub returned: Option<Returned>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct OneCopy {
    /// Of its file.
    pub name: String,
    pub at: String,
    pub size: u64,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Doing {
    /// A copy is being made.
    Copying,
    /// Chats come back from one.
    Returning { done: usize, total: usize },
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Returned {
    /// When the copy was made.
    pub at: String,
    pub chats: usize,
    /// When they were back. A page that has not looked for a moment sees by it that it was another time.
    pub ended: String,
    /// With the copy agents would have gone further without asking. That does not come along, the person says it anew.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub asks_again: bool,
}

/// What a copy has, before anything comes back from it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Inside {
    pub at: String,
    pub chats: i64,
    /// Those that are not here.
    pub missing: usize,
}

/// Lies in every copy.
#[derive(Serialize, Deserialize)]
struct About {
    version: String,
    at: String,
    /// The same for all copies of the same data. Those of another Mac, or from before a new beginning, are nobody's to throw away.
    life: String,
    /// The home folder there.
    home: String,
    chats: i64,
    /// Which of the files beside it belong to it.
    files: BTreeSet<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    life: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    folder: Option<PathBuf>,
    /// Of what is in the last copy.
    stamp: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

impl Kept {
    fn of(store: &Store) -> Result<Self> {
        let kept = store.own(OWN)?.and_then(|kept| serde_json::from_slice::<Self>(&kept).ok()).unwrap_or_default();
        Ok(if kept.life.is_empty() { Self { life: Uuid::new_v4().to_string(), ..kept } } else { kept })
    }

    fn keep(&self, to: &Writing) -> Result<()> {
        to.keep_own(OWN, &serde_json::to_vec(self)?)
    }
}

fn now() -> ZonedDateTime {
    Timestamp::now().to_zoned_datetime(TimeZone::system())
}

/// When a copy was made, to the minute, and which one of that minute it is.
type Moment = (DateTime, u32);

/// "2026-12-24 21.30.zip", in the time of this Mac: that is what the person reads in the Finder. The next one of the same minute
/// is "2026-12-24 21.30 2.zip".
fn name_of((at, number): Moment) -> String {
    let more = if number > 1 { format!(" {number}") } else { String::new() };
    format!("{}{more}.zip", at.strftime("%Y-%m-%d %H.%M"))
}

/// Anything else in the folder is not ours.
fn moment_of(name: &str) -> Option<Moment> {
    let time = name.strip_suffix(".zip")?;
    let (time, number) = time.split_at_checked(16)?;
    let at = DateTime::strptime("%Y-%m-%d %H.%M", time).ok()?;
    let moment = (at, if number.is_empty() { 1 } else { number.trim().parse().ok()? });
    (name_of(moment) == name).then_some(moment)
}

/// A name that no copy has yet.
fn free_name(folder: &Path, at: DateTime) -> PathBuf {
    let at = at.with().second(0).subsec_nanosecond(0).build().unwrap_or(at);
    let mut number = 1;
    while folder.join(name_of((at, number))).exists() {
        number += 1;
    }
    folder.join(name_of((at, number)))
}

/// The newest first.
fn list(folder: &Path) -> Vec<OneCopy> {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut found: Vec<(Moment, OneCopy)> = entries
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let moment = moment_of(&name)?;
            let at = moment.0.to_zoned_datetime(TimeZone::system()).ok()?.timestamp().to_string();
            Some((moment, OneCopy { name, at, size: entry.metadata().ok()?.len() }))
        })
        .collect();
    found.sort_by_key(|(moment, _)| std::cmp::Reverse(*moment));
    found.into_iter().map(|(_, copy)| copy).collect()
}

/// Which copies are not needed any more. Everything of today and yesterday stays, of the days before the last one of each, and of
/// the weeks before those too. Counted are days with a copy: whoever was away for months finds everything as it was.
fn too_many(moments: &[Moment], today: Date) -> Vec<Moment> {
    let mut sorted = moments.to_vec();
    sorted.sort_by_key(|moment| std::cmp::Reverse(*moment));
    let yesterday = today.yesterday().unwrap_or(today);
    let (mut days, mut weeks) = (BTreeSet::new(), BTreeSet::new());
    sorted.retain(|(time, _)| {
        let date = time.date();
        let is_last_of_day = days.insert(date) && days.len() <= DAYS;
        let week = date.iso_week_date();
        let is_last_of_week = weeks.insert((week.year(), week.week())) && weeks.len() <= WEEKS;
        !(date >= yesterday || is_last_of_day || is_last_of_week)
    });
    sorted
}

fn run(command: &mut Command) -> Result<Vec<u8>> {
    let said = command.output()?;
    // They explain at length what one line has said already.
    ensure!(said.status.success(), "{}", String::from_utf8_lossy(&said.stderr).lines().next().unwrap_or_default());
    Ok(said.stdout)
}

/// Quietly behind everything else.
fn quietly(program: &str) -> Command {
    let mut run = Command::new("/usr/bin/nice");
    run.args(["-n", "15", program]);
    run
}

/// A copy as it lies there. Anybody may have packed it: only these names are looked at, and only when they are plain files.
struct Packed(zip::ZipArchive<BufReader<File>>);

const ABOUT: &str = "about.json";
/// It is read into the memory. A line in it is a file from a chat, and this is enough for a million.
const LONGEST_ABOUT: u64 = 64 * 1024 * 1024;
const PIECE: usize = 1024 * 1024;

/// The copy is good, and there is no room for what is in it.
#[derive(Debug)]
struct NoRoom {
    needs: u64,
    left: u64,
}

impl std::fmt::Display for NoRoom {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let [needs, left] = [self.needs, self.left].map(room::gigabytes);
        out.write_str(&say!(
            "Чтобы открыть эту копию, нужно {needs} места, а на диске этого Mac свободно {left}. Освободи немного и повтори",
            "This copy needs {needs} of room to be opened, and the disk of this Mac has {left} left. Free some and try again"
        ))
    }
}

impl std::error::Error for NoRoom {}

impl Packed {
    fn open(copy: &Path) -> Result<Self> {
        // Whoever opens a pipe waits for somebody who writes into it.
        ensure!(copy.metadata()?.is_file(), "it is no file");
        Ok(Self(zip::ZipArchive::new(BufReader::with_capacity(PIECE, File::open(copy)?))?))
    }

    /// `None`: it is not in there.
    fn part(&mut self, name: &str) -> Result<Option<zip::read::ZipFile<'_, BufReader<File>>>> {
        let Some(place) = self.0.index_for_name(name) else { return Ok(None) };
        let part = self.0.by_index(place)?;
        ensure!(part.is_file(), "{name} is no plain file");
        Ok(Some(part))
    }

    fn about(&mut self) -> Result<About> {
        let mut said = Vec::new();
        let part = self.part(ABOUT)?.context("it says nothing about itself")?;
        part.take(LONGEST_ABOUT + 1).read_to_end(&mut said)?;
        ensure!(said.len() as u64 <= LONGEST_ABOUT, "it says too much about itself");
        Ok(serde_json::from_slice(&said)?)
    }

    /// Lays the tables down. `left`: so much room there is, and a tenth of it stays for whoever else is writing now.
    fn lay_down(&mut self, to: &Path, left: u64) -> Result<()> {
        // Whoever has no skills has no history of them.
        let parts = [("chats.db", true), ("library.db", false)];
        let mut needs = 0u64;
        for (name, _) in parts {
            needs = needs.saturating_add(self.part(name)?.map_or(0, |part| part.size()));
        }
        // More than a part says of its size never comes out of it, `zip` sees to that.
        ensure!(needs <= left - left / 10, NoRoom { needs: needs.saturating_add(needs / 9), left });
        for (name, is_needed) in parts {
            let Some(mut part) = self.part(name)? else {
                ensure!(!is_needed, "there is no {name} in it");
                continue;
            };
            let mut file = BufWriter::with_capacity(PIECE, File::create_new(to.join(name))?);
            std::io::copy(&mut part, &mut file)?;
            file.flush()?;
        }
        Ok(())
    }
}

fn about(copy: &Path) -> Result<About> {
    Packed::open(copy)?.about()
}

fn unpack(copy: &Path, to: &Path) -> Result<About> {
    let read = || -> Result<About> {
        let mut packed = Packed::open(copy)?;
        let about = packed.about()?;
        packed.lay_down(to, room::left_beside(to).unwrap_or(u64::MAX))?;
        Ok(about)
    };
    let about = read().map_err(|why| {
        // That is no fault of the copy, and the person can do something about it.
        if why.is::<NoRoom>() || room::is_full(&why) {
            return why;
        }
        note!("{} cannot be read: {why:#}", copy.display());
        anyhow::anyhow!(word!("Эта копия не читается", "This copy cannot be read"))
    })?;
    // One from an older version gets the tables of this one, and one from a newer version is refused in words.
    drop(Store::open(&to.join("chats.db"))?);
    Ok(about)
}

fn private(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt as _;
    // Other people of this Mac must not read the chats. A disk of another kind knows no such thing.
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode));
}

/// The files of the chats by the first part of their names: a folder and what is known about it.
fn files_in(folder: &Path) -> BTreeSet<String> {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let names = entries.filter_map(|entry| entry.file_name().into_string().ok());
    names.filter_map(|name| Some(Uuid::parse_str(name.split('.').next()?).ok()?.to_string())).collect()
}

/// With everything that belongs to one of these, and only what is not there yet.
fn copy_files(from: &Path, to: &Path, wanted: &BTreeSet<String>) -> Result<()> {
    for entry in std::fs::read_dir(from).into_iter().flatten() {
        let entry = entry?;
        let name = entry.file_name();
        let there = to.join(&name);
        let is_wanted = name.to_str().and_then(|name| name.split('.').next()).is_some_and(|id| wanted.contains(id));
        // Anybody may have laid something in there: a link would bring a file of this Mac along, and a pipe holds whoever opens it.
        let kind = entry.file_type()?;
        if !is_wanted || there.exists() || !(kind.is_dir() || kind.is_file()) {
            continue;
        }
        std::fs::create_dir_all(to)?;
        if kind.is_dir() {
            // Under another name until all of it is there.
            let half = to.join(format!(".{}", name.to_string_lossy()));
            std::fs::create_dir_all(&half)?;
            for file in std::fs::read_dir(entry.path())? {
                let file = file?;
                if file.file_type()?.is_file() {
                    std::fs::copy(file.path(), half.join(file.file_name()))?;
                }
            }
            std::fs::rename(half, there)?;
        } else {
            std::fs::copy(entry.path(), there)?;
        }
    }
    Ok(())
}

/// Links are not followed: they can lead round in a circle.
fn size_of(folder: &Path) -> u64 {
    let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let size = |entry: std::fs::DirEntry| {
        entry.metadata().map_or(0, |about| if about.is_dir() { size_of(&entry.path()) } else { about.len() })
    };
    entries.map(size).sum()
}

impl Core {
    fn copies_folder(&self, kept: &Kept) -> PathBuf {
        kept.folder.clone().unwrap_or_else(|| self.usual_copies().to_owned())
    }

    /// As it stands at the beginning of the paths of projects.
    fn whole_home(&self) -> String {
        let home = std::fs::canonicalize(self.home()).unwrap_or_else(|_| self.home().to_owned());
        home.to_string_lossy().into_owned()
    }

    pub fn copies(&self) -> Result<Copies> {
        let kept = Kept::of(&self.lock().store)?;
        let folder = self.copies_folder(&kept);
        let (list, files) = (list(&folder), size_of(&folder.join(FILES)));
        let mut now = self.lock_doing();
        let copies = Copies {
            data: self.data().to_string_lossy().into_owned(),
            is_usual: kept.folder.is_none(),
            list,
            files,
            folder: folder.to_string_lossy().into_owned(),
            doing: now.doing.clone(),
            problem: kept.problem,
            returned: now.returned.clone(),
        };
        now.told = Some(copies.clone());
        Ok(copies)
    }

    /// Something has begun or has ended, and every page hears how things are now.
    fn does(&self, doing: Option<Doing>) {
        self.lock_doing().doing = doing;
        match self.copies() {
            Ok(copies) => self.send(Push::Copies { copies }),
            Err(problem) => note!("nobody was told about the copies: {problem:#}"),
        }
    }

    /// One step further. For that nobody looks through the folder again.
    fn goes_on(&self, doing: Doing) {
        let mut now = self.lock_doing();
        now.doing = Some(doing.clone());
        if let Some(copies) = &mut now.told {
            copies.doing = Some(doing);
            self.send(Push::Copies { copies: copies.clone() });
        }
    }

    /// What somebody has just pressed is seen at once, also when something else has to end first.
    fn comes(&self, doing: Doing) {
        if self.lock_doing().doing.is_none() {
            self.goes_on(doing);
        }
    }

    /// Another folder from now on, or the usual one again. The copies that are there stay there.
    pub async fn set_copies_folder(self: &Arc<Self>, folder: Option<&str>) -> Result<Copies> {
        let folder = match folder {
            None => None,
            Some(folder) => {
                let folder =
                    std::fs::canonicalize(folder).context(word!("Такой папки нет", "There is no such folder"))?;
                ensure!(folder.is_dir(), word!("Это не папка", "That is not a folder"));
                if folder.starts_with(self.data()) {
                    bail!(word!(
                        "Эта папка пропадёт вместе с приложением. Выбери другую",
                        "This folder would go together with the app. Choose another one"
                    ));
                }
                // Between other things of the person ours need a place of their own.
                let is_ours = folder.file_name().is_some_and(|name| name == FOLDER);
                Some(if is_ours { folder } else { folder.join(FOLDER) })
            }
        };
        {
            let inner = self.lock();
            let kept = Kept::of(&inner.store)?;
            // There nothing is yet, so the next copy is not left out because nothing has changed.
            inner.store.write(|to| Kept { folder, stamp: String::new(), ..kept }.keep(to))?;
        }
        let copies = self.copies()?;
        self.send(Push::Copies { copies: copies.clone() });
        Ok(copies)
    }

    /// One right now, whatever the hour. It answers at once and goes on behind the back, after whatever is being done at this
    /// moment. Nobody is refused for that: the page cannot know that somebody is just looking whether a copy is due.
    pub fn begin_copy(self: &Arc<Self>) {
        // One that has not begun yet is enough for all who ask meanwhile.
        if std::mem::replace(&mut self.lock_doing().copy_waits, true) {
            return;
        }
        self.comes(Doing::Copying);
        let core = self.clone();
        tokio::spawn(async move {
            let _one = core.copying.lock().await;
            // The one of the day may have begun since, and then everything is in that one.
            let still_waits = core.lock_doing().copy_waits;
            if still_waits && let Err(problem) = core.write_copy(true).await {
                note!("no copy was made: {problem:#}");
            }
            core.does(None);
        });
    }

    /// `copying` is held by whoever calls it, and that one also says what comes after it. `thins`: those that are not needed any
    /// more go.
    async fn write_copy(self: &Arc<Self>, thins: bool) -> Result<()> {
        let _at_work = self.at_work();
        // From here on it looks at the chats: what is said later needs another one.
        self.lock_doing().copy_waits = false;
        self.does(Some(Doing::Copying));
        let core = self.clone();
        let written = tokio::task::spawn_blocking(move || core.write_down_copy(thins)).await?;
        let problem = written.as_ref().err().map(|problem| format!("{problem:#}"));
        self.lock_doing().failed = problem.is_some().then(Instant::now);
        {
            let inner = self.lock();
            let kept = Kept::of(&inner.store)?;
            let stamp = written.as_ref().ok().cloned().unwrap_or(kept.stamp.clone());
            inner.store.write(|to| Kept { stamp, problem, ..kept }.keep(to))?;
        }
        written.map(drop)
    }

    /// Answers with the stamp of what is in it.
    fn write_down_copy(&self, thins: bool) -> Result<String> {
        let (kept, stamp, library) = {
            let inner = self.lock();
            let kept = Kept::of(&inner.store)?;
            // From now on this data has a name.
            inner.store.write(|to| kept.keep(to))?;
            (kept, inner.store.stamp()?, self.data().join("library.db"))
        };
        let folder = self.copies_folder(&kept);
        std::fs::create_dir_all(&folder)
            .with_context(|| say!("Не удалось создать {}", "{} could not be made", folder.display()))?;
        private(&folder, 0o700);
        let work = tempfile::tempdir()?;
        let chats = store::copy::write(&store_in(self.data()), &work.path().join("chats.db"))?;
        let mut parts = vec!["about.json", "chats.db"];
        if library.exists() {
            let db = rusqlite::Connection::open(&library)?;
            db.busy_timeout(Duration::from_secs(5))?;
            let there = work.path().join("library.db");
            db.execute("VACUUM INTO ?", [there.to_string_lossy()])?;
            library::move_home(&there, self.home(), Path::new("~"))?;
            parts.push("library.db");
        }
        let files = files_in(&self.data().join("files"));
        copy_files(&self.data().join("files"), &folder.join(FILES), &files)?;
        let now = now();
        let version = env!("CARGO_PKG_VERSION").to_owned();
        let home = self.whole_home();
        let about = About { version, at: now.timestamp().to_string(), life: kept.life.clone(), home, chats, files };
        std::fs::write(work.path().join("about.json"), serde_json::to_vec_pretty(&about)?)?;
        // Under another name until it is whole, and looked at before it takes the place of others.
        let half = folder.join(format!(".{}.half", Uuid::new_v4()));
        let packed = run(quietly("zip").args(["-q", "-X"]).arg(&half).args(&parts).current_dir(work.path()))
            .and_then(|_| run(quietly("unzip").arg("-tqq").arg(&half)));
        if let Err(problem) = packed {
            let _ = std::fs::remove_file(&half);
            bail!(say!("Копия не собралась: {problem:#}", "The copy could not be made: {problem:#}"));
        }
        private(&half, 0o600);
        std::fs::rename(&half, free_name(&folder, now.datetime()))?;
        // Whoever wants only their ways and not the chats takes this one. A copy without it is still a copy.
        if let Err(problem) = self.lay_profile_beside(&folder) {
            note!("the profile does not lie beside the copies: {problem:#}");
        }
        if thins {
            self.thin_out(&folder, &kept.life, now.date());
        }
        Ok(stamp)
    }

    /// The profile of now, in the place of the last one.
    fn lay_profile_beside(&self, folder: &Path) -> Result<()> {
        let half = folder.join(format!(".{}.half", Uuid::new_v4()));
        // Skills may be too large for one file, and that is no reason to have none.
        let whole = self.profile_file(&BTreeSet::new());
        std::fs::write(&half, whole.or_else(|_| self.profile_file(&BTreeSet::from([profile::Part::Skills])))?)?;
        private(&half, 0o600);
        Ok(std::fs::rename(&half, folder.join(PROFILE))?)
    }

    /// Copies of this data that are not needed any more, and the files that nobody mentions after that.
    fn thin_out(&self, folder: &Path, life: &str, today: Date) {
        let known: Vec<(Moment, PathBuf, Option<About>)> = list(folder)
            .into_iter()
            .filter_map(|copy| {
                let path = folder.join(&copy.name);
                Some((moment_of(&copy.name)?, path.clone(), about(&path).ok()))
            })
            .collect();
        let is_ours = |about: &Option<About>| about.as_ref().is_some_and(|about| about.life == life);
        let ours: Vec<Moment> = known.iter().filter(|(.., about)| is_ours(about)).map(|(moment, ..)| *moment).collect();
        let gone = too_many(&ours, today);
        let (gone, left): (Vec<_>, Vec<_>) =
            known.into_iter().partition(|(moment, _, about)| is_ours(about) && gone.contains(moment));
        for (_, path, _) in &gone {
            let _ = std::fs::remove_file(path);
        }
        // One that cannot be read may need any of them.
        if left.iter().any(|(.., about)| about.is_none()) {
            return;
        }
        let wanted: HashSet<&String> =
            left.iter().filter_map(|(.., about)| about.as_ref()).flat_map(|about| &about.files).collect();
        for entry in std::fs::read_dir(folder.join(FILES)).into_iter().flatten().flatten() {
            let name = entry.file_name();
            let id = name.to_str().and_then(|name| name.trim_start_matches('.').split('.').next()).map(str::to_owned);
            if id.is_some_and(|id| Uuid::parse_str(&id).is_ok() && !wanted.contains(&id)) {
                let path = entry.path();
                let _ = if path.is_dir() { std::fs::remove_dir_all(path) } else { std::fs::remove_file(path) };
            }
        }
    }

    /// One a day while nobody works, if something has changed.
    pub fn keep_copies(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            let (mut pause, mut is_kept) = (FIRST_LOOK, false);
            loop {
                tokio::time::sleep(pause).await;
                pause = LOOK_EVERY;
                let Some(core) = core.upgrade() else { return };
                match core.copy_if_due(&now()).await {
                    Ok(is_new) => is_kept |= is_new,
                    Err(problem) => note!("there is no copy of today: {problem:#}"),
                }
                if is_kept {
                    core.make_store_anew_if_need_be().await;
                }
            }
        });
    }

    /// Once for whoever has the chats from before they could give room back (`store/smaller.rs`). For as long as it takes everybody waits, a second for each
    /// sixty megabytes, and it has to be done while there still is room: on a full disk it would be too late.
    async fn make_store_anew_if_need_be(self: &Arc<Self>) {
        let core = self.clone();
        let make = move || {
            let _at_work = core.at_work();
            core.make_store_anew(room::left_beside(core.data()).unwrap_or(0))
        };
        if let Ok(Err(problem)) = tokio::task::spawn_blocking(make).await {
            note!("the chats cannot give back their room yet: {problem:#}");
        }
    }

    /// Whether it was done. `left`: on the disk, in bytes.
    fn make_store_anew(&self, left: u64) -> Result<bool> {
        // The first look comes when the app has just been opened, and somebody may be reading.
        if self.somebody_looks() {
            return Ok(false);
        }
        let inner = self.lock();
        if inner.store.can_shrink()? || !inner.is_quiet(Timestamp::now() - QUIET)? {
            return Ok(false);
        }
        // For a moment all of it is there three times.
        if left < inner.store.size()? * 2 + room::LITTLE {
            return Ok(false);
        }
        inner.store.make_anew().map(|()| true)
    }

    /// Whether there was one to be made.
    pub async fn copy_if_due(self: &Arc<Self>, now: &ZonedDateTime) -> Result<bool> {
        let Ok(_one) = self.copying.try_lock() else { return Ok(false) };
        if self.lock_doing().failed.is_some_and(|at| at.elapsed() < AGAIN) {
            return Ok(false);
        }
        let kept = Kept::of(&self.lock().store)?;
        let folder = self.copies_folder(&kept);
        let all = tokio::task::spawn_blocking(move || list(&folder)).await?;
        // One of tomorrow was made while the clock of this Mac was wrong. There would be no other until its day has come.
        let last = all.iter().filter_map(|copy| Some(moment_of(&copy.name)?.0)).find(|last| last.date() <= now.date());
        if last.is_some_and(|last| last.date() == now.date()) {
            return Ok(false);
        }
        let is_late = last.is_none_or(|last| {
            last.to_zoned_datetime(TimeZone::system()).is_ok_and(|last| now.duration_since(&last) > NOT_LONGER_THAN)
        });
        {
            let inner = self.lock();
            let is_quiet = inner.is_quiet(now.timestamp() - QUIET)?;
            if inner.store.chats()?.is_empty() || !(is_quiet || is_late) {
                return Ok(false);
            }
            // Somebody may have thrown the folder away.
            if last.is_some() && inner.store.stamp()? == kept.stamp {
                return Ok(false);
            }
        }
        let written = self.write_copy(true).await;
        self.does(None);
        written.map(|()| true)
    }

    fn copy_named(&self, name: &str) -> Result<PathBuf> {
        // It comes from a page and becomes a part of a path.
        moment_of(name).context(word!("Такой копии нет", "There is no such copy"))?;
        let path = self.copies_folder(&Kept::of(&self.lock().store)?).join(name);
        ensure!(path.is_file(), word!("Такой копии больше нет", "This copy is gone"));
        Ok(path)
    }

    /// Its file, or the folder of all of them, to be shown in the Finder.
    pub fn place_of_copy(&self, name: Option<&str>) -> Result<PathBuf> {
        match name {
            Some(name) => self.copy_named(name),
            None => {
                let folder = self.copies_folder(&Kept::of(&self.lock().store)?);
                ensure!(folder.is_dir(), word!("Копий ещё нет", "There are no copies yet"));
                Ok(folder)
            }
        }
    }

    /// What would come back from it.
    pub fn look_into_copy(&self, name: &str) -> Result<Inside> {
        let copy = self.copy_named(name)?;
        let work = tempfile::tempdir()?;
        let about = unpack(&copy, work.path())?;
        let there = Store::open(&work.path().join("chats.db"))?;
        let here: HashSet<String> = self.lock().store.chats()?.into_iter().map(|chat| chat.id).collect();
        let missing =
            there.chats()?.into_iter().filter(|chat| chat.deleted.is_none() && !here.contains(&chat.id)).count();
        Ok(Inside { at: about.at, chats: about.chats, missing })
    }

    /// Everything of a copy that is not here comes back beside what is here. First what is here is copied as well. It answers at
    /// once and goes on behind the back, after a copy that is being made at this moment.
    pub fn return_from_copy(self: &Arc<Self>, name: &str) -> Result<()> {
        let copy = self.copy_named(name)?;
        let returns_already = std::mem::replace(&mut self.lock_doing().is_returning, true);
        ensure!(!returns_already, word!("Подожди, чаты уже возвращаются", "Wait, chats are already coming back"));
        self.comes(Doing::Returning { done: 0, total: 0 });
        let core = self.clone();
        tokio::spawn(async move {
            let _one = core.copying.lock().await;
            core.does(Some(Doing::Returning { done: 0, total: 0 }));
            let returned = core.bring_back(copy).await;
            let problem = returned.as_ref().err().map(|problem| format!("{problem:#}"));
            {
                let mut now = core.lock_doing();
                now.is_returning = false;
                now.returned = returned.ok().or(now.returned.take());
            }
            {
                let inner = core.lock();
                let _ = inner.store.write(|to| Kept { problem, ..Kept::of(to)? }.keep(to));
            }
            core.does(None);
        });
        Ok(())
    }

    async fn bring_back(self: &Arc<Self>, copy: PathBuf) -> Result<Returned> {
        let _at_work = self.at_work();
        let work = tempfile::tempdir()?;
        let (to, folder) = (work.path().to_owned(), copy.parent().map(Path::to_owned).unwrap_or_default());
        let about = tokio::task::spawn_blocking(move || unpack(&copy, &to)).await??;
        let home = self.whole_home();
        if about.home != home {
            store::copy::move_home(&work.path().join("chats.db"), &about.home, &home)?;
        }
        // What is here is kept first, and no other copy goes for it.
        let is_empty = self.lock().store.chats()?.is_empty();
        if !is_empty {
            self.write_copy(false).await?;
            self.does(Some(Doing::Returning { done: 0, total: 0 }));
        }
        // Before the chats that speak of them: nobody should find a picture missing.
        let files = self.data().join("files");
        let wanted = about.files.clone();
        tokio::task::spawn_blocking(move || copy_files(&folder.join(FILES), &files, &wanted)).await??;

        let (missing, asks_again) = {
            let mut heard = self.memory();
            let inner = self.lock();
            inner.store.attach(&work.path().join("chats.db"))?;
            let asks_again = inner.store.write(|to| {
                let asks_again = to.take_surroundings(is_empty)?;
                if is_empty {
                    // It goes on where that one has ended, and its copies are ours again.
                    Kept { life: about.life.clone(), ..Kept::of(to)? }.keep(to)?;
                }
                Ok(asks_again)
            })?;
            if is_empty {
                *heard = replies::Memory::default();
            }
            inner.tell_surroundings(self)?;
            (inner.store.missing_from_copy()?, asks_again)
        };
        let total = missing.len();
        let (mut told, mut done, mut came) = (Instant::now(), 0, Ok(()));
        for id in &missing {
            if self.is_closing() {
                break;
            }
            came = self.take_chat_back(id);
            if came.is_err() {
                break;
            }
            done += 1;
            if told.elapsed() >= TOLD_EVERY {
                told = Instant::now();
                self.goes_on(Doing::Returning { done, total });
            }
            tokio::time::sleep(BREATH).await;
        }
        {
            let inner = self.lock();
            let others = inner.store.write(|to| {
                to.renumber_overviews()?;
                to.renumber_branches(&missing[..done])
            })?;
            inner.store.detach()?;
            inner.store.settle()?;
            for id in others {
                self.send(Push::Chat { chat: inner.chat(&id)? });
            }
        }
        came?;
        let library = work.path().join("library.db");
        if library.exists() {
            library::move_home(&library, Path::new("~"), self.home())?;
            let core = self.clone();
            tokio::task::spawn_blocking(move || core.take_library_back(&library)).await??;
            drop(work);
        }
        Ok(Returned { at: about.at, chats: done, ended: store::now(), asks_again })
    }

    fn take_chat_back(self: &Arc<Self>, id: &str) -> Result<()> {
        let mut inner = self.lock();
        inner.store.write(|to| to.take_chat(id))?;
        let chat = inner.chat(id)?;
        // Of a subscription that is not on this Mac only the name is known. It waits for the person to sign in.
        for member in &chat.members {
            let account = AccountRef::parse(&member.account_id)?;
            if self.accounts().exists(&account) || account.provider.folder_variable().is_none() {
                continue;
            }
            match self.accounts().create(account.provider, &account.name) {
                Ok(account) => _ = inner.know(self, account),
                // The chat is worth more than its subscription.
                Err(problem) => note!("{} did not come along: {problem:#}", account.id()),
            }
        }
        self.send(Push::Projects { projects: inner.store.projects()? });
        self.send(Push::Chat { chat });
        self.send(Push::Repeats { repeats: inner.store.repeats()? });
        inner.tell_bounds(self)?;
        inner.tell_begun(self, Some(id))
    }
}

/// How far something is, for whoever asks.
#[derive(Default)]
pub(crate) struct Now {
    doing: Option<Doing>,
    returned: Option<Returned>,
    /// What the pages have heard last.
    told: Option<Copies>,
    /// When the last copy has failed.
    failed: Option<Instant>,
    /// Somebody has asked for a copy, and none has begun since.
    copy_waits: bool,
    /// From the press until the last chat is there.
    is_returning: bool,
}

impl crate::core::Inner {
    /// Nobody answers, and nothing was said since.
    fn is_quiet(&self, since: Timestamp) -> Result<bool> {
        let is_free = self.states().all(|state| state == MemberState::Idle);
        let last = self.store.chats()?.into_iter().map(|chat| chat.updated).max();
        Ok(is_free && last.is_none_or(|last| last.parse::<Timestamp>().map_or(true, |last| last < since)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::Paths;

    #[tokio::test]
    async fn chats_from_before_can_give_room_back_after_a_quiet_moment_with_enough_of_it() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        std::fs::create_dir(&data).unwrap();
        // With the first table it is decided, and this one was not made for it.
        let before = rusqlite::Connection::open(data.join("gorynych.db")).unwrap();
        before.execute_batch("CREATE TABLE a(b); DROP TABLE a").unwrap();
        let core = Core::open(&Paths::new(data)).unwrap();
        let can = || core.lock().store.can_shrink().unwrap();
        {
            let inner = core.lock();
            inner.store.write(|to| to.add_project("p", "сайт", "/tmp/x")).unwrap();
            inner.store.write(|to| to.add_chat("c", "p", "Шапка", None)).unwrap();
        }
        const MUCH: u64 = 100_000_000_000;
        assert!(!core.make_store_anew(MUCH).unwrap() && !can(), "somebody was here a moment ago");
        before.execute("UPDATE chat SET updated = '2026-01-01T00:00:00.000Z'", []).unwrap();
        assert!(!core.make_store_anew(room::LITTLE).unwrap() && !can(), "the disk is nearly full");
        let looks = core.page_opens(None, true);
        assert!(!core.make_store_anew(MUCH).unwrap() && !can(), "everything would stand still, and somebody looks");
        drop(looks);
        assert!(core.make_store_anew(MUCH).unwrap() && can());
        assert!(!core.make_store_anew(MUCH).unwrap(), "once is enough");
        assert!(core.chat("c").is_ok());
    }

    #[tokio::test]
    async fn whoever_presses_at_a_bad_moment_sees_it_begin_and_is_not_refused() {
        let dir = tempfile::tempdir().unwrap();
        let copies = dir.path().join("Copies");
        let core = Core::open(&Paths { copies, ..Paths::new(dir.path().join("data")) }).unwrap();
        // As a page with the settings open.
        let mut heard = core.subscribe(None).unwrap().1;
        assert!(core.copies().unwrap().list.is_empty());
        let mut next = async |is_over: bool| loop {
            let push = tokio::time::timeout(Duration::from_secs(20), heard.recv()).await.expect("nothing is told");
            if let Push::Copies { copies } = push.unwrap().as_ref()
                && copies.doing.is_none() == is_over
            {
                return copies.clone();
            }
        };

        // Every ten minutes somebody looks whether one is due. On a slow disk that takes a while, and no page hears of it.
        let looks = core.copying.lock().await;
        (0..3).for_each(|_| core.begin_copy());
        assert_eq!(next(false).await.doing, Some(Doing::Copying), "what was pressed is seen at once");
        drop(looks);
        assert_eq!(next(true).await.list.len(), 1, "one that waits is enough for all who ask meanwhile");

        let of_the_day = core.copying.lock().await;
        core.begin_copy();
        core.write_copy(true).await.unwrap();
        drop(of_the_day);
        let copies = next(true).await;
        assert_eq!(copies.list.len(), 2, "one that has begun since the press has everything already");

        let looks = core.copying.lock().await;
        let name = &copies.list[0].name;
        core.return_from_copy(name).unwrap();
        core.return_from_copy(name).expect_err("what comes back comes once");
        assert_eq!(next(false).await.doing, Some(Doing::Returning { done: 0, total: 0 }));
        drop(looks);
        assert!(next(true).await.returned.is_some());
        core.return_from_copy(name).expect("whoever hears that it is over may begin the next one in the same moment");
        next(true).await;
    }

    /// `says`: how large the part is called, when that is not so. It stands in two places, and `zip` compares them.
    fn packed(folder: &Path, size: usize, says: Option<u32>) -> PathBuf {
        let copy = folder.join("copy.zip");
        let mut zip = zip::ZipWriter::new(File::create(&copy).unwrap());
        zip.start_file("chats.db", zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(&vec![b'x'; size]).unwrap();
        zip.finish().unwrap();
        if let Some(says) = says {
            let mut bytes = std::fs::read(&copy).unwrap();
            for (begins, size) in [(b"PK\x03\x04", 22), (b"PK\x01\x02", 24)] {
                let at = bytes.windows(4).position(|here| here == begins).unwrap() + size;
                bytes[at..at + 4].copy_from_slice(&says.to_le_bytes());
            }
            std::fs::write(&copy, bytes).unwrap();
        }
        copy
    }

    #[test]
    fn a_copy_takes_no_more_room_than_there_is_whatever_it_says_of_itself() {
        let dir = tempfile::tempdir().unwrap();
        let laid = |says: Option<u32>, left: u64| {
            let to = tempfile::tempdir_in(dir.path()).unwrap();
            let done = Packed::open(&packed(dir.path(), 9_000, says)).unwrap().lay_down(to.path(), left);
            let there = to.path().join("chats.db").metadata().map_or(0, |about| about.len());
            (done.map_err(|why| (why.is::<NoRoom>(), why.to_string())), there)
        };
        assert_eq!(laid(None, 10_000), (Ok(()), 9_000), "a tenth of the room stays");
        let (refused, there) = laid(None, 9_998);
        assert_eq!((refused.as_ref().unwrap_err().0, there), (true, 0), "nothing is begun that does not fit");
        assert!(refused.unwrap_err().1.contains("Освободи немного"));
        assert_eq!(laid(Some(9_000), 10_000), (Ok(()), 9_000), "writing the size into it breaks nothing else");
        let (refused, there) = laid(Some(1), 5_000);
        assert!(refused.is_err() && there <= 1, "it says one byte and has nine thousand: {there}");
    }

    /// Whoever hands a copy on hands on its folder. A link there would bring along a file of this Mac, two of them that lead back into the
    /// folder have no end, and a pipe holds whoever opens it.
    #[test]
    fn of_the_folder_of_copies_only_plain_files_are_touched() {
        let dir = tempfile::tempdir().unwrap();
        let [copies, to, own] = ["copies", "to", "own"].map(|name| dir.path().join(name));
        let from = copies.join(FILES);
        let ids: Vec<String> = (0..4).map(|_| Uuid::new_v4().to_string()).collect();
        let folder = from.join(&ids[3]);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(&own, "a file of this Mac that nobody has sent").unwrap();
        std::fs::write(from.join(format!("{}.png", ids[0])), "a picture").unwrap();
        std::fs::write(folder.join("page.html"), "a page").unwrap();
        let links = [(&own, from.join(format!("{}.png", ids[1]))), (&own, folder.join("link"))];
        for (to, link) in links.into_iter().chain([(&from, from.join("round")), (&from, from.join("and round"))]) {
            std::os::unix::fs::symlink(to, link).unwrap();
        }
        let copy = copies.join("2026-12-26 12.00.zip");
        for pipe in [&copy, &from.join(format!("{}.png", ids[2])), &folder.join("pipe")] {
            assert!(Command::new("mkfifo").arg(pipe).status().unwrap().success());
        }
        let in_time = |act: Box<dyn FnOnce() -> bool + Send>| {
            let (done, is_done) = std::sync::mpsc::channel();
            std::thread::spawn(move || done.send(act()));
            is_done.recv_timeout(Duration::from_secs(5))
        };
        let (wanted, there, files) = (ids.iter().cloned().collect(), to.clone(), from.clone());
        let copied = move || copy_files(&files, &there, &wanted).is_ok();
        assert_eq!(in_time(Box::new(copied)), Ok(true), "it waits for a pipe");
        assert_eq!(in_time(Box::new(move || size_of(&from) < 10_000)), Ok(true), "it goes round and round");
        assert_eq!(in_time(Box::new(move || about(&copy).is_err())), Ok(true), "a copy that is a pipe");
        let names = |folder: &Path| {
            let all = std::fs::read_dir(folder).unwrap().map(|one| one.unwrap().file_name().into_string().unwrap());
            all.collect::<BTreeSet<_>>()
        };
        assert_eq!(names(&to), BTreeSet::from([format!("{}.png", ids[0]), ids[3].clone()]));
        assert_eq!(names(&to.join(&ids[3])), BTreeSet::from(["page.html".to_owned()]));
    }

    #[test]
    fn copies_of_the_last_days_and_weeks_stay() {
        let at = |text: &str| (text.parse::<DateTime>().unwrap(), 1);
        // One every day at 13:00 since the first of October, and three of today.
        let first = at("2026-10-01T13:00").0;
        let mut all: Vec<Moment> = (0..85).map(|days| (first + jiff::Span::new().days(days), 1)).collect();
        all.extend([at("2026-12-24T09:00"), at("2026-12-24T21:30")]);
        let gone = too_many(&all, at("2026-12-24T22:00").0.date());
        let left: Vec<String> =
            all.iter().filter(|one| !gone.contains(one)).map(|(time, _)| time.to_string()).collect();
        assert_eq!(
            left,
            [
                "2026-12-06T13:00:00",
                "2026-12-13T13:00:00",
                "2026-12-18T13:00:00",
                "2026-12-19T13:00:00",
                "2026-12-20T13:00:00",
                "2026-12-21T13:00:00",
                "2026-12-22T13:00:00",
                "2026-12-23T13:00:00",
                "2026-12-24T13:00:00",
                "2026-12-24T09:00:00",
                "2026-12-24T21:30:00",
            ]
        );
        // Whoever was away for a year finds them as they were.
        let old: Vec<Moment> = all.iter().copied().filter(|one| !gone.contains(one)).collect();
        let later = too_many(&old, at("2027-12-24T10:00").0.date());
        assert_eq!(later, [at("2026-12-24T13:00"), at("2026-12-24T09:00")], "only the earlier ones of the same day");
    }

    #[test]
    fn only_what_is_named_like_a_copy_is_one() {
        for name in ["2026-12-24 21.30.zip", "2026-12-24 21.30 2.zip", "2026-12-24 21.30 12.zip"] {
            assert_eq!(moment_of(name).map(name_of).as_deref(), Some(name));
        }
        let others = [
            "2026-12-24.zip",
            "2026-12-24 21.30 1.zip",
            "2026-12-24 21.30 .zip",
            "../2026-12-24 21.30.zip",
            "2026-12-24 21.30/x.zip",
            "2026-2-4 1.30.zip",
            "Фото.zip",
            "Фотографии с моря.zip",
            ".zip",
        ];
        for other in others {
            assert_eq!(moment_of(other), None, "{other}");
        }
    }
}
