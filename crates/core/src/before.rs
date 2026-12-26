//! The files of a folder as they were before each message, and the way back to them.
//!
//! Before a message is begun, now and then while somebody works, and after every answer the folder is looked at (`look.rs`). What is
//! another than at the last look is written down together with who has done it (`whose.rs`, `kept.rs`). So the files that an answer has
//! changed can stand again as they did, and what others have written into the same folder is known to be theirs.
//!
//! Nothing comes back by itself. The person sees a list first and says what is to come back, and a file that has changed since they have
//! seen it stays as it is (`put.rs`). Right before that one more moment is kept, so all of it can be undone.
//!
//! What git leaves out, keys and logins, git itself with its commits and branches, and everything outside of the folder is never touched.

mod kept;
mod look;
mod put;
mod whose;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub(crate) use self::kept::NAME;
use self::kept::{Kept, Kind as Why, Moment, Step};
use self::look::{But as Closed, Pieces, Seen, Stand};
use self::put::{New, joined, put};
use self::whose::{Deed, Who, earlier, whole, whose};
use crate::core::{Core, Inner};
use crate::kinds::{self, Kind};
use crate::model::Body;
use crate::trees::git;
use crate::{note, tools, word};

/// On unless the person has switched it off. What is kept goes with the next tidying then, so a press by mistake costs nothing.
const SETTING: &str = "filesBack";
/// A sign that somebody has done something since a message was begun.
pub(crate) type Sign = Arc<AtomicBool>;
/// Of a folder that somebody works beside and nobody looks at.
const MOST_DEEDS: usize = 2000;
/// So many names stand in the chat. Behind them only the number of the others.
const MOST_NAMES: usize = 200;
/// Of so many files the lines of several are told apart. That is a program for each of them, and nobody reads more one by one.
const MOST_APART: usize = 40;
/// Several members begin with the same message, some only when their turn comes. After so many later ones nobody does any more, and the app runs for weeks.
const MOST_BEGUN: usize = 1000;
/// A folder with too much in it is left alone for so long.
const REST: Duration = Duration::from_secs(10 * 60);

/// One folder in which somebody works.
#[derive(Default)]
struct Place {
    /// One look at a time, or two would compare with the same one.
    looking: tokio::sync::Mutex<()>,
    /// When the last one began that was written down.
    looked: Mutex<Option<SystemTime>>,
    /// The same by a clock that nobody sets.
    begun: Mutex<Option<Instant>>,
    deeds: Mutex<Vec<Deed>>,
    /// Somebody looks in a moment, so nobody else has to.
    is_due: AtomicBool,
    /// How long the last look took, in milliseconds.
    took: AtomicU64,
    /// It has too much in it, and nobody looks there by themselves until then.
    rests: Mutex<Option<Instant>>,
}

fn lock<T>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Default)]
pub(crate) struct Before {
    kept: Mutex<Option<Kept>>,
    places: Mutex<HashMap<PathBuf, Arc<Place>>>,
    /// The messages that were begun lately.
    begun: Mutex<BTreeMap<i64, Sign>>,
}

impl Before {
    fn place(&self, folder: &Path) -> Arc<Place> {
        lock(&self.places).entry(folder.to_owned()).or_default().clone()
    }

    /// The sign of a message, and whether nobody has begun with it before.
    fn begins(&self, seq: i64) -> (Sign, bool) {
        let mut begun = lock(&self.begun);
        if let Some(sign) = begun.get(&seq) {
            return (sign.clone(), false);
        }
        let sign = begun.entry(seq).or_default().clone();
        if begun.len() > MOST_BEGUN {
            begun.pop_first();
        }
        (sign, true)
    }

    /// Whoever works in a folder may be seen in another one that lies above it or in it.
    fn note(&self, folder: &Path, deed: &Deed) {
        let folder = folder.canonicalize().unwrap_or_else(|_| folder.to_owned());
        self.place(&folder);
        for (_, about) in lock(&self.places).iter().filter(|(place, _)| is_seen_in(place, &folder, &deed.files)) {
            let mut deeds = lock(&about.deeds);
            // It is long since somebody has looked there, and nobody will know any more whose these were.
            if deeds.len() >= MOST_DEEDS {
                deeds.retain(|deed| !deed.is_done);
            }
            deeds.push(deed.clone());
        }
    }

    /// Something happens to one deed of a member, wherever it is seen. `false`: it is taken away.
    fn change(&self, member: &str, name: &str, act: impl Fn(&mut Deed) -> bool) {
        for place in lock(&self.places).values() {
            lock(&place.deeds).retain_mut(|deed| !deed.goes_on_as(member, name) || act(deed));
        }
    }

    /// A tool is about to write into the files that it has named. Whoever has touched one of them since the last look is noted now:
    /// afterwards the disk tells only of the tool.
    fn begins_to_write(&self, member: &str, name: &str) {
        for (folder, place) in lock(&self.places).iter() {
            let Some(looked) = *lock(&place.looked) else { continue };
            let mut deeds = lock(&place.deeds);
            if let Some(deed) = deeds.iter().find(|deed| deed.goes_on_as(member, name)) {
                let earlier = earlier(deed, folder, &deeds, looked);
                deeds.extend(earlier);
            }
        }
    }
}

/// A tool that says its files is seen where they lie. A command may change anything in the folder in which it runs, and in one above or
/// below it. Only a repository of its own in between, like a working copy, is another world.
fn is_seen_in(place: &Path, folder: &Path, files: &[PathBuf]) -> bool {
    if !files.is_empty() {
        return files.iter().any(|file| file.starts_with(place));
    }
    let (above, below) = if folder.starts_with(place) { (place, folder) } else { (folder, place) };
    let mut between = below.ancestors().take_while(|one| *one != above);
    below.starts_with(above) && !between.any(|one| one.join(".git").exists())
}

/// How far back.
#[derive(Clone, Copy, Default, Debug)]
pub struct Point<'a> {
    /// The version that the person looks at. Without a message: how the files were when it was left.
    pub way: Option<&'a str>,
    /// Before this message.
    pub seq: Option<i64>,
    /// Right before files were taken back, to undo that.
    pub moment: Option<i64>,
}

/// What can come back, and what cannot.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesBefore {
    /// Why nothing can.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no: Option<No>,
    pub files: Vec<FileBefore>,
    /// So many others are not as they were either, and what is left now has nothing to do with it.
    #[serde(skip_serializing_if = "is_zero")]
    pub others: usize,
    /// Commits that were made since then. They stay.
    #[serde(skip_serializing_if = "is_zero")]
    pub commits: usize,
}

fn is_zero(number: &usize) -> bool {
    *number == 0
}

impl From<No> for FilesBefore {
    fn from(no: No) -> Self {
        Self { no: Some(no), ..Self::default() }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum No {
    /// The person does not want it.
    Off,
    /// Nobody has looked at the files then: the chat is older than that, there was no room on the disk, or it is too long ago.
    Never,
    /// The agent had begun before anybody could look.
    Late,
    /// The chat works in another folder now.
    Moved,
    /// Its folder is not there: a drive that was taken out, a working copy that was removed.
    Gone,
    /// Another branch is there now.
    Branch,
    /// The whole home folder, a drive, or more files than anybody could keep.
    TooMuch,
    /// So much has changed at once that nobody can say what.
    Broken,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileBefore {
    /// Inside of the folder of the chat.
    pub name: String,
    pub path: String,
    pub kind: Kind,
    pub how: How,
    /// Nobody else has had it in hand since then, so it comes back unless the person says otherwise.
    pub ours: bool,
    /// No agent has named it: it was touched while a command of one ran.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub by_command: bool,
    /// Who else has had it in hand since then. It comes back only when the person says so.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub by: Vec<By>,
    /// Why it cannot come back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub but: Option<But>,
    /// How it stands there now. It comes back only when that is still so.
    pub version: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum How {
    /// It becomes what it was.
    Back,
    /// It was not there then, so it goes.
    Goes,
    /// It was there, and is there again.
    Returns,
    /// Only the lines of what is left now go. What others have written stays.
    Lines,
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug, Serialize)]
#[serde(tag = "who", rename_all = "snake_case")]
pub enum By {
    /// The person, or a program of theirs.
    You,
    /// Somebody in this chat, with an answer that stays.
    #[serde(rename_all = "camelCase")]
    Member { member_id: String },
    #[serde(rename_all = "camelCase")]
    Chat { chat_id: String, title: String },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum But {
    Large,
    Link,
    /// git hands it out through another program, like Git LFS.
    Filter,
    /// It tells programs what to do.
    Order,
    /// There is a key in it.
    Key,
    /// Nobody knows what stood in it.
    Lost,
}

impl From<Closed> for But {
    fn from(closed: Closed) -> Self {
        match closed {
            Closed::Large => Self::Large,
            Closed::Link => Self::Link,
            Closed::Filter => Self::Filter,
            Closed::Order => Self::Order,
            Closed::Key => Self::Key,
            Closed::Unseen => Self::Lost,
        }
    }
}

/// What the person wants to have back. They have seen a list, and it may be some minutes old.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Wish {
    pub files: Vec<Wanted>,
    /// They want it all to be as it was. So what the same answers have changed since then goes back as well.
    pub rest: bool,
}

/// A file as they have seen it.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Wanted {
    pub name: String,
    pub version: String,
}

/// Somebody else has changed one of these files since the person has seen the list. Then nothing is done.
#[derive(Debug)]
pub struct Outdated;

impl std::fmt::Display for Outdated {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(word!(
            "Файлы успели измениться, поэтому ничего не вернулось. Посмотри на список ещё раз",
            "The files have changed meanwhile, so nothing was put back. Look at the list once more"
        ))
    }
}

impl std::error::Error for Outdated {}

/// What has come of it.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct TakenBack {
    pub files: Vec<String>,
    /// These were wanted too. They have changed in the last moment, or could not be written.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stayed: Vec<String>,
    /// How everything was right before. With it all of this can be undone.
    pub moment: String,
}

impl TakenBack {
    /// As it stands in the chat. `undoes`: the moment of what is undone.
    pub(crate) fn told(&self, undoes: Option<i64>) -> Option<Body> {
        let Self { files, stayed, moment } = self;
        (!files.is_empty() || !stayed.is_empty()).then(|| Body::Returned {
            files: files.iter().take(MOST_NAMES).cloned().collect(),
            more: files.len().saturating_sub(MOST_NAMES),
            stayed: stayed.iter().take(MOST_NAMES).cloned().collect(),
            moment: Some(moment.clone()),
            undoes: undoes.map(|moment| moment.to_string()),
        })
    }
}

/// One file of the list, with everything that is needed to do it.
struct Plan {
    about: FileBefore,
    now: Stand,
    /// Missing when it cannot come back.
    new: Option<Aim>,
}

/// What a file is to be. What stands in it is read only when it is written: a page asks for the list again and again.
enum Aim {
    Nothing,
    Kept {
        sum: String,
        runs: bool,
    },
    /// The lines of several, put together.
    Joined(Vec<u8>, bool),
}

/// A step of a file: whether what is left now has a part in it, and who else has.
#[derive(Default)]
struct Hands {
    ours: bool,
    by_command: bool,
    by: BTreeSet<By>,
}

/// Tells whose work a step is, for one chat and one point in it.
struct Judge<'a> {
    inner: &'a Inner,
    chat: &'a str,
    /// Messages whose answers stay. `None`: only what was taken back is ours.
    stays: Option<HashSet<i64>>,
    /// Members of other chats.
    others: HashMap<String, Option<By>>,
}

impl Judge<'_> {
    fn hands(&mut self, step: &Step) -> Hands {
        let mut hands = Hands::default();
        for who in Who::read(&step.who) {
            let by = match who {
                Who::Back(chat) => (chat != self.chat).then(|| self.of_chat(chat)),
                Who::You | Who::Nobody => Some(By::You),
                Who::Member { id, seq, has_said } => {
                    let stays = self.stays.as_ref().is_none_or(|stays| stays.contains(&seq));
                    let by = self.elsewhere(&id).or_else(|| stays.then_some(By::Member { member_id: id }));
                    hands.by_command |= by.is_none() && !has_said;
                    by
                }
            };
            match by {
                Some(by) => _ = hands.by.insert(by),
                None => hands.ours = true,
            }
        }
        hands
    }

    fn of_chat(&self, chat: String) -> By {
        let row = self.inner.store.chat(&chat).ok().flatten();
        By::Chat { title: row.map(|chat| chat.title).unwrap_or_default(), chat_id: chat }
    }

    /// Whoever is not in this chat, or is not there at all any more.
    fn elsewhere(&mut self, id: &str) -> Option<By> {
        if let Some(known) = self.others.get(id) {
            return known.clone();
        }
        let there = self.inner.store.member(id).ok().flatten().map(|member| member.chat).unwrap_or_default();
        let by = (there != self.chat).then(|| self.of_chat(there));
        self.others.insert(id.to_owned(), by.clone());
        by
    }
}

impl Core {
    fn at_kept<T>(&self, act: impl FnOnce(&Kept) -> Result<T>) -> Result<T> {
        let mut kept = lock(&self.before.kept);
        if kept.is_none() {
            *kept = Some(Kept::open(self.data())?);
        }
        act(kept.as_ref().expect("it has just been opened"))
    }

    fn has_kept(&self) -> bool {
        self.data().join(NAME).exists()
    }

    fn is_wanted(&self) -> bool {
        self.setting(SETTING) != Some(Value::Bool(false))
    }

    /// `None`: it is not there now. git and the disk know it without links.
    fn folder_of_files(&self, chat: &str) -> Result<Option<PathBuf>> {
        let folder = self.lock().store.folder_of(chat)?;
        let folder = folder.context(word!("Такого чата нет", "There is no such chat"))?;
        Ok(Path::new(&folder).canonicalize().ok().filter(|folder| folder.is_dir()))
    }

    /// Looks at a folder and writes down what has changed there. `None`: nothing has, and nobody needs the moment for itself.
    async fn look_at_folder(
        &self,
        folder: &Path,
        (chat, seq, why): (&str, i64, Why),
        late: Option<&AtomicBool>,
    ) -> Result<Option<i64>> {
        let (place, asked) = (self.before.place(folder), Instant::now());
        let _one = place.looking.lock().await;
        let name = folder.to_string_lossy().into_owned();
        let last = self.at_kept(|kept| kept.last(&name))?;
        // Several begin and end at the same moment. Whoever has waited here while another one began to look was seen by that one as well. In
        // a large folder each look takes seconds, and the last of them would come long after its agent has done something.
        let is_seen = matches!(why, Why::Before | Why::After) && lock(&place.begun).is_some_and(|begun| begun > asked);
        let last = match last {
            Some(now) if is_seen => {
                let why = if late.is_some_and(|late| late.load(Ordering::Relaxed)) { Why::Late } else { why };
                let seen = Seen { now, changes: Vec::new(), pieces: Pieces::default(), breaks: false };
                let keep = |kept: &Kept| kept.keep(&name, &seen, &[], (chat, seq, why));
                return why.is_a_place().then(|| self.at_kept(keep)).transpose();
            }
            last => last,
        };
        let (is_first, began, begun) = (last.is_none(), SystemTime::now(), Instant::now());
        let seen = look::look(folder, last).await?;
        let took = began.elapsed().unwrap_or_default().as_millis();
        place.took.store(u64::try_from(took).unwrap_or(u64::MAX), Ordering::Relaxed);
        let who: Vec<String> = {
            let deeds = lock(&place.deeds);
            seen.changes.iter().map(|change| Who::written(&whose(change, folder, &deeds))).collect()
        };
        let mut moment = None;
        if why.is_a_place() || is_first || !seen.changes.is_empty() || seen.breaks {
            let why = if late.is_some_and(|late| late.load(Ordering::Relaxed)) { Why::Late } else { why };
            moment = Some(self.at_kept(|kept| kept.keep(&name, &seen, &who, (chat, seq, why)))?);
        }
        // Not before it is written down: otherwise the next look finds the same once more and has to know whose it was.
        lock(&place.deeds).retain(|deed| !deed.is_over(began));
        *lock(&place.looked) = Some(began);
        *lock(&place.begun) = Some(begun);
        Ok(moment)
    }

    /// Looks for a chat while everything else goes on. Nobody is told when it does not work: then nothing is offered later.
    async fn look_quietly(&self, chat: &str, seq: i64, why: Why, late: Option<Sign>) {
        // With little room on the disk nothing is written that nobody has asked for.
        if !self.is_wanted() || self.lock().room.is_some() {
            return;
        }
        let folder = match self.folder_of_files(chat) {
            Ok(Some(folder)) => folder,
            Ok(None) => return,
            Err(problem) => return note!("the files were not looked at: {problem:#}"),
        };
        let place = self.before.place(&folder);
        if lock(&place.rests).is_some_and(|until| Instant::now() < until) {
            return;
        }
        match self.look_at_folder(&folder, (chat, seq, why), late.as_deref()).await {
            Err(problem) if problem.is::<look::No>() => *lock(&place.rests) = Some(Instant::now() + REST),
            Err(problem) => note!("the files were not looked at: {problem:#}"),
            Ok(_) => {}
        }
    }

    fn chat_of_files(&self, member: &str) -> Option<String> {
        self.lock().store.member(member).ok().flatten().map(|member| member.chat)
    }

    /// A message is begun. Somebody looks at the files while the program thinks, and nobody waits for that. Whoever does something has
    /// to set the sign first: when nobody has seen the files until then it is too late to say how they were.
    pub(crate) fn look_before(self: &Arc<Self>, member: &str, seq: i64) -> Option<Sign> {
        let chat = self.chat_of_files(member)?;
        let (late, is_first) = self.before.begins(seq);
        if !is_first {
            return Some(late);
        }
        let (core, sign) = (self.clone(), late.clone());
        tokio::spawn(async move { core.look_quietly(&chat, seq, Why::Before, Some(sign)).await });
        Some(late)
    }

    /// Somebody has finished, or goes on with what was broken off.
    pub(crate) fn look_after(self: &Arc<Self>, member: &str, seq: i64) {
        let Some(chat) = self.chat_of_files(member) else { return };
        let core = self.clone();
        tokio::spawn(async move { core.look_quietly(&chat, seq, Why::After, None).await });
    }

    /// An answer may go on for an hour, and the person and others work beside it. When it is looked at only at its end nobody can say who
    /// was at a file before whom, and after a restart of the app nobody would know of any of them. So somebody looks when a command
    /// begins and when something is done: at once if the last time is long ago, and otherwise a little later. In a large folder less often.
    fn look_soon(self: &Arc<Self>, folder: &Path, member: &str, seq: i64) {
        let Some(chat) = self.chat_of_files(member) else { return };
        let place = self.before.place(&folder.canonicalize().unwrap_or_else(|_| folder.to_owned()));
        if place.is_due.swap(true, Ordering::Relaxed) {
            return;
        }
        let pause = (self.patience() / 60).max(Duration::from_millis(place.took.load(Ordering::Relaxed)) * 20);
        let since = lock(&place.looked).and_then(|looked| looked.elapsed().ok()).unwrap_or_default();
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            tokio::time::sleep(pause.saturating_sub(since)).await;
            place.is_due.store(false, Ordering::Relaxed);
            if let Some(core) = core.upgrade() {
                core.look_quietly(&chat, seq, Why::After, None).await;
            }
        });
    }

    /// A tool of a member begins. `title`: the files, when it is one that says them.
    pub(crate) fn begins_deed(
        self: &Arc<Self>,
        folder: &Path,
        (member, seq): (&str, i64),
        id: &str,
        name: &str,
        title: &str,
    ) {
        let is_edit = tools::WRITES.contains(&name);
        // A long list of files is cut, and then it is known by the time alone.
        let files = title.split(", ").filter(|file| is_edit && !title.ends_with('…') && !file.is_empty());
        let files: Vec<PathBuf> = files.map(|file| whole(&folder.join(file))).collect();
        let is_command = files.is_empty();
        self.before.note(folder, &Deed::new(member_at(member, seq), id, files));
        if is_command {
            self.look_soon(folder, member, seq);
        } else {
            self.before.begins_to_write(member, id);
        }
    }

    /// The person is asked about it, and nothing happens until they have answered.
    pub(crate) fn asks_about_deed(&self, member: &str, id: &str) {
        self.before.change(member, id, |deed| {
            deed.stands_still();
            true
        });
    }

    /// What was refused has changed no file that it has named.
    pub(crate) fn has_answered_about_deed(
        self: &Arc<Self>,
        folder: &Path,
        (member, seq): (&str, i64),
        id: &str,
        is_allowed: bool,
    ) {
        self.before.change(member, id, |deed| {
            if is_allowed {
                deed.goes_on();
            }
            is_allowed || deed.files.is_empty()
        });
        self.before.begins_to_write(member, id);
        self.look_soon(folder, member, seq);
    }

    pub(crate) fn ends_deed(self: &Arc<Self>, folder: &Path, (member, seq): (&str, i64), id: &str, has_failed: bool) {
        let is_known = std::cell::Cell::new(false);
        self.before.change(member, id, |deed| {
            is_known.set(true);
            deed.ends();
            !has_failed || deed.files.is_empty()
        });
        if is_known.get() {
            self.look_soon(folder, member, seq);
        }
    }

    /// A member has something running that nobody waits for, or it is over.
    pub(crate) fn goes_on_beside(&self, folder: &Path, (member, seq): (&str, i64), goes_on: bool) {
        const NAME: &str = "beside";
        self.before.change(member, NAME, |deed| {
            deed.ends();
            true
        });
        if goes_on {
            let deed = Deed { beside: true, ..Deed::new(member_at(member, seq), NAME, Vec::new()) };
            self.before.note(folder, &deed);
        }
    }

    /// The person has written into a file on the page.
    pub(crate) fn has_written_by_hand(&self, folder: &Path, file: &Path) {
        let mut deed = Deed::new(Who::You, "", vec![whole(file)]);
        deed.ends();
        self.before.note(folder, &deed);
    }

    /// What would come back, and what would not. Nothing is changed by it.
    pub async fn files_before(&self, chat: &str, point: Point<'_>) -> Result<FilesBefore> {
        let Some(folder) = self.folder_of_files(chat)? else { return Ok(No::Gone.into()) };
        if !self.is_wanted() {
            return Ok(No::Off.into());
        }
        match self.look_at_folder(&folder, (chat, 0, Why::Asked), None).await {
            Err(problem) if problem.is::<look::No>() => return Ok(No::TooMuch.into()),
            looked => looked?,
        };
        Ok(match self.plan(chat, &folder, point).await? {
            Ok((moment, plans, others)) => {
                let files = plans.into_iter().map(|plan| plan.about).collect();
                FilesBefore { no: None, files, others, commits: commits_since(&folder, &moment).await? }
            }
            Err(no) => no.into(),
        })
    }

    /// Files alone go back, without a message.
    pub async fn return_files(&self, chat: &str, point: Point<'_>, wish: &Wish) -> Result<TakenBack> {
        self.nobody_writes(chat)?;
        let done = self.take_files_back(chat, point, wish).await?;
        if let Some(told) = done.told(None) {
            self.keep_done(chat, &told);
        }
        Ok(done)
    }

    /// Everything is again as it was right before files were taken back, as far as nobody has changed it since.
    pub async fn undo_files(&self, chat: &str, moment: i64) -> Result<TakenBack> {
        self.nobody_writes(chat)?;
        let point = Point { moment: Some(moment), ..Point::default() };
        let done = self.take_files_back(chat, point, &Wish { rest: true, ..Wish::default() }).await?;
        let Some(told) = done.told(Some(moment)).filter(|_| !done.files.is_empty()) else {
            bail!(word!(
                "С тех пор эти файлы поменяли, поэтому они остались как есть",
                "These files have been changed since then, so they stay as they are"
            ));
        };
        self.keep_done(chat, &told);
        Ok(done)
    }

    /// Whoever is at work would only change them again.
    fn nobody_writes(&self, chat: &str) -> Result<()> {
        if self.lock().store.members(chat)?.iter().any(|member| member.busy) {
            bail!(word!(
                "Пока агент работает, файлы не вернуть. Останови ответ и попробуй ещё раз",
                "Files cannot be put back while an agent is at work. Stop the answer and try again"
            ));
        }
        Ok(())
    }

    /// Puts files back to how they were. All of what the person has seen, or nothing when somebody else has been there meanwhile.
    pub(crate) async fn take_files_back(&self, chat: &str, point: Point<'_>, wish: &Wish) -> Result<TakenBack> {
        let gone = word!("Эти файлы уже не вернуть", "These files cannot be put back any more");
        let folder = self.folder_of_files(chat)?.filter(|_| self.is_wanted()).context(gone)?;
        let left = self.look_at_folder(&folder, (chat, 0, Why::Left), None).await?;
        let left = left.context("a moment is always kept before files go back")?;
        let Ok((then, plans, _)) = self.plan(chat, &folder, point).await? else { bail!(gone) };
        let mut done = TakenBack { moment: left.to_string(), ..TakenBack::default() };
        let seen: HashMap<&str, &str> =
            wish.files.iter().map(|Wanted { name, version }| (name.as_str(), version.as_str())).collect();
        let mut to_do = Vec::new();
        for Plan { about, now, new } in plans {
            let is_as_seen = match seen.get(about.name.as_str()) {
                Some(version) => *version == about.version,
                None if wish.rest && about.ours => true,
                None => {
                    // It was a part of what is undone, and somebody has worked on it since.
                    if wish.rest && point.moment.is_some() {
                        done.stayed.push(about.name);
                    }
                    continue;
                }
            };
            match new {
                // The answer that is put aside may have gone on for a while after the person has looked.
                Some(new) if is_as_seen || about.ours => to_do.push((about.name, now, new)),
                _ => bail!(Outdated),
            }
        }
        let files = to_do.iter().map(|(name, ..)| folder.join(name)).collect();
        // It is known before anything changes: somebody else may look in the middle of it.
        self.before.note(&folder, &Deed::new(Who::Back(chat.to_owned()), &done.moment, files));
        for (name, now, new) in to_do {
            match self.write_back(&folder, &name, now, new, then.at).await {
                Ok(true) => done.files.push(name),
                Ok(false) => done.stayed.push(name),
                Err(problem) => {
                    note!("a file did not go back: {problem:#}");
                    done.stayed.push(name);
                }
            }
        }
        for place in lock(&self.before.places).values() {
            let mut deeds = lock(&place.deeds);
            deeds.iter_mut().filter(|deed| deed.who == Who::Back(chat.to_owned())).for_each(Deed::ends);
        }
        if let Err(problem) = self.look_at_folder(&folder, (chat, 0, Why::Back), None).await {
            // They are back all the same, and the next look finds that. The person has to hear of it now.
            note!("nobody has looked at the files that went back: {problem:#}");
        }
        Ok(done)
    }

    /// One file at a time is in the memory.
    async fn write_back(&self, folder: &Path, name: &str, now: Stand, new: Aim, since: SystemTime) -> Result<bool> {
        let new = match new {
            Aim::Nothing => New::Nothing,
            Aim::Kept { sum, runs } => New::File { bytes: self.at_kept(|kept| kept.piece(&sum))?, runs },
            Aim::Joined(bytes, runs) => New::File { bytes, runs },
        };
        let (folder, name) = (folder.to_owned(), name.to_owned());
        tokio::task::spawn_blocking(move || put(&folder, &name, &now, &new, since)).await?
    }

    /// What there is to do to come to this point, file by file, and how many files only others have changed.
    async fn plan(
        &self,
        chat: &str,
        folder: &Path,
        point: Point<'_>,
    ) -> Result<Result<(Moment, Vec<Plan>, usize), No>> {
        let moment = self.at_kept(|kept| match point {
            Point { moment: Some(id), .. } => kept.by_id(id, chat),
            Point { seq: Some(seq), .. } => kept.before(chat, seq),
            Point { way: Some(way), .. } => kept.left(way),
            _ => Ok(None),
        })?;
        let Some(moment) = moment else { return Ok(Err(No::Never)) };
        if moment.kind == Why::Late {
            return Ok(Err(No::Late));
        }
        if Path::new(&moment.folder) != folder {
            return Ok(Err(No::Moved));
        }
        let (head, branch) = self.at_kept(|kept| kept.now(&moment.folder))?;
        if branch != moment.branch && !is_grown_from(folder, moment.head.as_deref(), head.as_deref()).await {
            return Ok(Err(No::Branch));
        }
        let Some(steps) = self.at_kept(|kept| kept.since(&moment))? else { return Ok(Err(No::Broken)) };
        let mut files: BTreeMap<String, Vec<(Step, Hands)>> = BTreeMap::new();
        {
            let inner = self.lock();
            let stays = point.moment.is_none().then(|| inner.stays(chat, point.way, point.seq)).transpose()?;
            let mut judge = Judge { inner: &inner, chat, stays, others: HashMap::new() };
            for step in steps {
                let hands = judge.hands(&step);
                files.entry(step.path.clone()).or_default().push((step, hands));
            }
        }
        files.retain(|_, steps| steps[0].0.was != steps[steps.len() - 1].0.now);
        let all = files.len();
        files.retain(|_, steps| steps.iter().any(|(_, hands)| hands.ours));
        let others = all - files.len();
        let (mut plans, mut shared) = (Vec::new(), 0);
        for (name, steps) in files {
            shared += usize::from(steps.iter().any(|(_, hands)| !hands.by.is_empty()));
            plans.push(self.plan_file(folder, name, &steps, shared <= MOST_APART).await);
        }
        Ok(Ok((moment, plans, others)))
    }

    /// `apart`: when somebody else has had it in hand as well, the lines of both are told apart if they can be.
    async fn plan_file(&self, folder: &Path, name: String, steps: &[(Step, Hands)], apart: bool) -> Plan {
        let (was, now) = (&steps[0].0.was, &steps[steps.len() - 1].0.now);
        let by: BTreeSet<By> = steps.iter().flat_map(|(_, hands)| hands.by.iter().cloned()).collect();
        let mut how = match (was, now) {
            (Stand::Nothing, _) => How::Goes,
            (_, Stand::Nothing) => How::Returns,
            _ => How::Back,
        };
        let mut new = match (was, now) {
            (Stand::Closed(but, _), _) | (_, Stand::Closed(but, _)) => Err((*but).into()),
            (Stand::Nothing, _) => Ok(Aim::Nothing),
            (Stand::File { sum, runs }, _) => {
                let is_kept = self.at_kept(|kept| kept.has(sum)).unwrap_or(false);
                if is_kept { Ok(Aim::Kept { sum: sum.clone(), runs: *runs }) } else { Err(But::Lost) }
            }
        };
        // Somebody else has had it in hand as well. Perhaps what is left now can go alone.
        if apart
            && !by.is_empty()
            && how == How::Back
            && let Ok(Aim::Kept { runs, .. }) = new
            && let Some(bytes) = self.without_ours(steps).await
        {
            (how, new) = (How::Lines, Ok(Aim::Joined(bytes, runs)));
        }
        let (new, but) = match new {
            Ok(new) => (Some(new), None),
            Err(but) => (None, Some(but)),
        };
        let about = FileBefore {
            path: folder.join(&name).to_string_lossy().into_owned(),
            kind: kinds::by_name(&name),
            how,
            ours: by.is_empty() && but.is_none(),
            by_command: steps.iter().any(|(_, hands)| hands.by_command),
            by: by.into_iter().collect(),
            but,
            version: now.written(),
            name,
        };
        Plan { about, now: now.clone(), new }
    }

    /// The file as it is now, only without the steps of what is left now. `None` when nobody can tell them apart.
    async fn without_ours(&self, steps: &[(Step, Hands)]) -> Option<Vec<u8>> {
        let text = |stand: &Stand| {
            let sum = stand.sum()?;
            self.at_kept(|kept| kept.piece(sum)).ok()
        };
        let mut bytes = text(&steps.last()?.0.now)?;
        for (step, hands) in steps.iter().rev().filter(|(_, hands)| hands.ours) {
            if !hands.by.is_empty() {
                return None;
            }
            bytes = joined(&step.path, &bytes, &text(&step.now)?, &text(&step.was)?).await?;
        }
        Some(bytes)
    }

    /// The versions that were left just now, with the moment that was kept right before.
    pub(crate) fn files_were_left(&self, ways: &[String], moment: i64) {
        if let Err(problem) = self.at_kept(|kept| kept.leaves(ways, moment)) {
            note!("a version does not know its files: {problem:#}");
        }
    }

    /// Before a version is left, so that one can come back to its files too. The person waits for this one, so not for long.
    pub(crate) async fn look_at_the_end(&self, chat: &str) -> Option<i64> {
        const PATIENCE: Duration = Duration::from_secs(2);
        if !self.is_wanted() || self.lock().room.is_some() {
            return None;
        }
        let folder = self.folder_of_files(chat).ok()??;
        let look = self.look_at_folder(&folder, (chat, 0, Why::Left), None);
        tokio::time::timeout(PATIENCE, look).await.ok()?.ok()?
    }

    /// What is too old goes, and what belongs to chats that are not there any more. It may take a while, and nobody waits for it.
    pub(crate) fn tidy_before(self: &Arc<Self>) {
        if !self.has_kept() {
            return;
        }
        let core = self.clone();
        let tidy = move || {
            let done = core.at_kept(Kept::chats).and_then(|chats| {
                let gone = |chat: &String| core.lock().store.chat(chat).is_ok_and(|chat| chat.is_none());
                let gone: Vec<String> = chats.into_iter().filter(gone).collect();
                let is_wanted = core.is_wanted();
                core.at_kept(|kept| {
                    gone.iter().try_for_each(|chat| kept.forget(chat))?;
                    if is_wanted { kept.tidy() } else { kept.clear() }
                })
            });
            if let Err(problem) = done {
                note!("what is kept of the files was not tidied: {problem:#}");
            }
        };
        match tokio::runtime::Handle::try_current() {
            Ok(here) => drop(here.spawn_blocking(tidy)),
            Err(_) => tidy(),
        }
    }

    /// How much room it takes, in bytes.
    pub fn size_of_files(&self) -> Result<i64> {
        if self.has_kept() { self.at_kept(Kept::size) } else { Ok(0) }
    }

    /// The person wants the room. Whatever is changed from now on can be put back again.
    pub fn forget_files_before(&self) -> Result<()> {
        if self.has_kept() { self.at_kept(Kept::clear) } else { Ok(()) }
    }
}

fn member_at(id: &str, seq: i64) -> Who {
    Who::Member { id: id.to_owned(), seq, has_said: false }
}

/// Whether nothing was left behind on the way from one commit to the other. A new branch from here is no other place.
async fn is_grown_from(folder: &Path, before: Option<&str>, now: Option<&str>) -> bool {
    match (before, now) {
        (None, _) => true,
        (Some(before), Some(now)) if before == now => true,
        (Some(before), Some(now)) => {
            let said = git(folder, &["merge-base", "--is-ancestor", before, now]).await;
            said.is_ok_and(|said| said.status.success())
        }
        (Some(_), None) => false,
    }
}

/// They stay, and the person is told so. When git says nothing for a while that is not told as "none".
async fn commits_since(folder: &Path, moment: &Moment) -> Result<usize> {
    let Some(head) = &moment.head else { return Ok(0) };
    let said = git(folder, &["rev-list", "--count", &format!("{head}..HEAD")]).await?;
    // Nor can anything be counted from a commit that is not there any more.
    Ok(String::from_utf8_lossy(&said.stdout).trim().parse().unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn of_all_the_messages_that_were_begun_only_the_last_ones_are_remembered() {
        let before = Before::default();
        let (first, _) = before.begins(1);
        let (again, is_first) = before.begins(1);
        assert!(Arc::ptr_eq(&first, &again) && !is_first, "a second member begins with it");
        assert!((2..5_000).all(|seq| before.begins(seq).1));
        assert_eq!(lock(&before.begun).len(), MOST_BEGUN);
        assert!(!before.begins(4_000).1, "and that one is still among them");
    }

    #[test]
    fn who_works_in_one_folder_is_seen_in_those_around_it_but_not_across_a_repository_of_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for folder in [".git", "web/src", "copies/one/src", "copies/one/.git"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
        }
        let sees = |place: &str, folder: &str, files: &[&str]| {
            let files: Vec<PathBuf> = files.iter().map(|file| root.join(file)).collect();
            is_seen_in(&root.join(place), &root.join(folder), &files)
        };
        assert!(sees("web", "web", &[]) && sees("web", "web", &["web/a.ts"]));
        assert!(sees("", "web", &[]) && sees("web", "", &[]), "a command says nothing, so it may be anywhere near");
        assert!(!sees("web", "copies", &[]), "beside it is not near");
        assert!(!sees("", "copies/one", &[]) && !sees("copies/one/src", "", &[]), "a working copy is another world");
        assert!(sees("", "copies/one", &["web/a.ts"]), "unless a file of this one is named");
        assert!(!sees("web", "", &["server/a.rs"]));
    }

    #[test]
    fn a_tool_that_was_refused_or_has_failed_has_changed_nothing_and_a_command_may_have() {
        let before = Before::default();
        let folder = Path::new("/p");
        let who = |id: &str| member_at(id, 1);
        let count = || lock(&before.place(folder).deeds).len();
        before.note(folder, &Deed::new(who("a"), "edit", vec!["/p/a.ts".into()]));
        before.note(folder, &Deed::new(who("a"), "command", Vec::new()));
        before.note(folder, &Deed::new(who("b"), "edit", vec!["/p/b.ts".into()]));
        assert_eq!(count(), 3);
        before.change("a", "edit", |deed| deed.files.is_empty());
        before.change("a", "command", |deed| {
            deed.ends();
            deed.files.is_empty()
        });
        let left: Vec<(Who, bool)> =
            lock(&before.place(folder).deeds).iter().map(|deed| (deed.who.clone(), deed.is_done)).collect();
        assert_eq!(left, [(who("a"), true), (who("b"), false)]);
        // The name of a tool is used again by the next one.
        before.change("a", "command", |_| false);
        assert_eq!(count(), 2, "what is over is not changed any more");
    }
}
