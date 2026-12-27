//! The core: one place that knows everything, behind one lock. What is stored and what is pushed to the pages happens
//! under that lock together, so a page that connects gets a state and every later change of it, with nothing between.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use sha2::{Digest as _, Sha256};
use tokio::sync::{broadcast, mpsc};
use uuid::Uuid;

use crate::accounts::{self, AccountRef, Accounts};
use crate::agent::Launch;
use crate::awake::Awake;
use crate::before;
use crate::bounds::{self, Bounds, Place};
use crate::brief::{Cause, LONG};
use crate::bring::{self, Bringing};
use crate::changes;
use crate::chronicle;
use crate::context;
use crate::copies;
use crate::cut;
use crate::days;
use crate::drive;
use crate::ear::{Ear, Habit};
use crate::ends::{self, Between, Leaving};
use crate::falls::{Fall, Hands};
use crate::folder;
use crate::gate;
use crate::health::{DoingNow, Looked};
use crate::here::Here;
use crate::history;
use crate::language;
use crate::let_in;
use crate::library::Archive;
use crate::line::{Given, leave_line, wait_in_line};
use crate::log;
use crate::login::LoginTask;
use crate::member::{self, Next, Order};
use crate::mind::{self, Beside, Mind, MindChange, Minds};
use crate::model::*;
use crate::notes;
use crate::papers;
use crate::processes::{Agents, MARK};
use crate::profile;
use crate::program;
use crate::provider::Provider;
use crate::replies;
use crate::risk::Acts;
use crate::roles;
use crate::room;
use crate::search;
use crate::servers;
use crate::sessions;
use crate::skills::{self, Called};
use crate::sorting;
use crate::speaking::Speakers;
pub use crate::store::Presence;
use crate::store::{self, Among, Draft, MemberRow, OpenAsk, PushTo, Store, With, Writing, now};
use crate::talk::{self, Voice};
use crate::tasks;
use crate::trail;
use crate::trust;
use crate::tunnel::Likeness;
use crate::voice;
use crate::worktrees;
use crate::{note, say, word};

pub struct Paths {
    pub data: PathBuf,
    /// Where the programs keep the settings of the person.
    pub home: PathBuf,
    /// Where copies of the chats go until the person chooses another folder.
    pub copies: PathBuf,
    /// Where it is written down what went wrong.
    pub logs: PathBuf,
}

/// The folder of data is taken as long as this lives.
pub struct Hold(std::fs::File);

impl Drop for Hold {
    fn drop(&mut self) {
        // Closing the file is not enough: a program that is being started right now has a copy of it for a moment.
        let _ = self.0.unlock();
    }
}

impl Paths {
    /// Away from everything that belongs to the person.
    pub fn new(data: PathBuf) -> Self {
        let (home, copies, logs) = (data.join("home"), data.join(copies::FOLDER), data.join("logs"));
        Self { data, home, copies, logs }
    }

    /// Only one core may work with a folder: a second one would take the work of the first for broken off.
    pub fn hold(&self) -> Result<Hold> {
        std::fs::create_dir_all(&self.data)
            .with_context(|| say!("Не удалось создать {}", "{} could not be made", self.data.display()))?;
        let file = std::fs::File::create(self.data.join("in-use"))?;
        file.try_lock().map_err(|_| {
            anyhow::anyhow!(word!(
                "Горыныч уже работает. Если открыт прежний Fugue, выйди из него и попробуй ещё раз",
                "Gorynych is already running. If the former Fugue is open, quit it and try again"
            ))
        })?;
        Ok(Hold(file))
    }

    /// For the command line: a link is added beside a running core, without starting a second one.
    pub fn add_link(&self, code_hash: &str, expires: i64) -> Result<()> {
        let store = store_in(&self.data);
        if !store.exists() {
            bail!(word!("Сначала запусти службу: gorynych serve", "Start the service first: gorynych serve"));
        }
        // It may be busy for some seconds with what nobody else has to wait for (`store/smaller.rs`).
        let store = Store::open(&store)?;
        store.waits(Duration::from_secs(20))?;
        store.write(|to| to.add_link(code_hash, expires, None))
    }

    /// The same for what a service has kept for itself.
    pub fn own(&self, name: &str) -> Result<Option<Vec<u8>>> {
        let store = store_in(&self.data);
        if store.exists() { Store::open(&store)?.own(name) } else { Ok(None) }
    }

    pub fn usual() -> Result<Self> {
        language::learn_from_the_mac();
        let home = std::env::home_dir().context("no home folder")?;
        let given = given_data(|name| std::env::var_os(name));
        // A try with other data must not throw away the copies of the person.
        let copies = given.as_ref().unwrap_or(&home).join(copies::FOLDER);
        let logs = given.as_ref().map_or_else(|| home.join("Library/Logs/Gorynych"), |given| given.join("logs"));
        let data = given.unwrap_or_else(|| folder_in(&home.join("Library/Application Support")));
        Ok(Self { data, home, copies, logs })
    }
}

/// How a chat is called until its first message. It may have been made in the other language.
const NEW_CHAT: [&str; 2] = ["Новый чат", "New chat"];

pub(crate) fn new_chat() -> &'static str {
    word!(NEW_CHAT[0], NEW_CHAT[1])
}

/// An app from before it was called Gorynych uses the second name when it lets this one show its page, before the two change
/// places. Without it that try would be made with the chats of the person.
fn given_data(variable: impl Fn(&str) -> Option<std::ffi::OsString>) -> Option<PathBuf> {
    ["GORYNYCH_DATA", "FUGUE_DATA"].iter().find_map(|name| variable(name)).map(PathBuf::from)
}

/// The app had other names before, and whoever has it since then keeps the folder: the programs find the sign-ins of further
/// subscriptions by the path in which they were made.
fn folder_in(all: &Path) -> PathBuf {
    let (ours, before) = (all.join("Gorynych"), all.join("Shtab"));
    if !ours.exists() && before.exists() { before } else { ours }
}

/// The chats, also those from before.
pub(crate) fn store_in(data: &Path) -> PathBuf {
    let before = data.join("shtab.db");
    if before.exists() { before } else { data.join("gorynych.db") }
}

/// Everybody who hears of a change: the pages, the notices, the companion.
pub(crate) struct Listeners {
    push: broadcast::Sender<Arc<Push>>,
    /// How often they were told of one.
    told: AtomicU64,
}

impl Listeners {
    /// So many changes may pile up for one of them before he has to look at everything anew.
    pub fn new() -> Self {
        Self { push: broadcast::channel(8192).0, told: AtomicU64::new(0) }
    }

    pub fn listen(&self) -> broadcast::Receiver<Arc<Push>> {
        self.push.subscribe()
    }

    pub fn tell(&self, push: Push) {
        // The picture of everything (`Inner::state`) has nothing of the words that are being written.
        if !matches!(push, Push::Live { .. } | Push::LiveTool { .. }) {
            self.told.fetch_add(1, Ordering::Relaxed);
        }
        let _ = self.push.send(Arc::new(push));
    }
}

pub struct Core {
    inner: Mutex<Inner>,
    listeners: Arc<Listeners>,
    accounts: Accounts,
    data: PathBuf,
    patience: Duration,
    /// One repeated request at a time, or two copies of it could both find that nothing has been done yet.
    once: Mutex<()>,
    running: Arc<AtomicUsize>,
    pub(crate) agents: Agents,
    pub(crate) looks_for_left: AtomicBool,
    pub(crate) hands: Hands,
    /// Whoever takes up an answer that has broken off, before anything that waits in their queue, and after what.
    going_on: Mutex<HashMap<String, Between>>,
    leaving: Mutex<Leaving>,
    pub(crate) looked: Mutex<Looked>,
    /// The same for the servers, by project: each page looks when it wants to.
    pub(crate) servers_looked: Mutex<HashMap<String, Looked>>,
    /// One server is started at a time.
    pub(crate) starts_a_server: tokio::sync::Mutex<()>,
    closing: AtomicBool,
    fetching: Mutex<voice::Fetching>,
    hearing: Mutex<Option<Ear>>,
    dictates: Mutex<Habit>,
    speakers: Speakers,
    heard: Mutex<skills::Heard>,
    heard_tasks: Mutex<tasks::Heard>,
    pub(crate) heard_days: days::Heard,
    /// Which chat has made which commit, as far as they were read (history.rs).
    pub(crate) makers: Mutex<history::Makers>,
    pub(crate) pasts: Mutex<history::Pasts>,
    heads: sessions::Heads,
    listed: sessions::Listed,
    /// Held while a conversation from elsewhere is opened.
    pub(crate) opening: tokio::sync::Mutex<()>,
    /// Somebody wants the conversations of the terminal to stop coming.
    pub(crate) enough: AtomicBool,
    /// Chats of which a program is being asked what was said elsewhere.
    pub(crate) asking: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    /// Held while the person goes back in a chat.
    turning: tokio::sync::Mutex<()>,
    /// Files with a profile that were looked into and wait for a yes.
    pub(crate) waiting_profiles: Mutex<profile::Waits>,
    usual_copies: PathBuf,
    /// Held while a copy is made or something comes back from one.
    pub(crate) copying: tokio::sync::Mutex<()>,
    copied: Mutex<copies::Now>,
    /// The first page after a while without any.
    opened: Arc<tokio::sync::Notify>,
    renamed: Arc<tokio::sync::Notify>,
    /// Held while somebody works with the skills.
    pub(crate) shelves: Mutex<Option<Archive>>,
    shelf: Mutex<notes::Shelf>,
    desk: papers::Desk,
    /// Who has written what in which chat, as far as the chats were read.
    changes: Mutex<HashMap<String, Arc<changes::Told>>>,
    folders: folder::Trees,
    pub(crate) before: before::Before,
    sizes: worktrees::Sizes,
    sorted: sorting::Sorted,
    seen: Arc<Mutex<context::Seen>>,
    /// Projects whose overview is being written.
    making: Mutex<HashSet<String>>,
    /// What the person often says.
    habits: Mutex<replies::Memory>,
    /// What the chronicle has read.
    chapters: Mutex<chronicle::Memory>,
    home: PathBuf,
    /// Claude can say what the person could say next.
    suggests: AtomicBool,
    /// The pages that are open, by a name they have given themselves, and whether each can be seen.
    pages: Mutex<HashMap<String, Page>>,
    pub(crate) trust_told: trust::Told,
    /// How often somebody has had the lock.
    #[cfg(test)]
    taken: AtomicU64,
}

struct Page {
    /// The same page comes back with a new stream before the old one is known to be gone.
    stream: u64,
    is_seen: bool,
}

pub(crate) struct Inner {
    pub store: Store,
    pub known: BTreeMap<AccountRef, Account>,
    pub checking: HashSet<AccountRef>,
    pub logins: HashMap<String, LoginTask>,
    live: HashMap<String, Now>,
    tasks: HashMap<String, mpsc::UnboundedSender<Order>>,
    pub awake: Awake,
    /// Conversations that are open in a terminal, as the pages know it.
    terminal: Vec<sessions::Session>,
    /// Messages of a line that somebody is changing, and until when that counts.
    pub editing: HashMap<String, Instant>,
    /// Messages that were said into the running work and that somebody has not read yet.
    pub given: HashMap<String, Given>,
    /// Those of a line that could not be said into it.
    pub refused: HashSet<String>,
    /// What a member may do for once, and the message that this is meant for.
    pub allowed: HashMap<String, (i64, Acts)>,
    /// What somebody was told about another model or effort than was wanted (mind.rs).
    pub minds: Minds,
    pub bringing: Option<Bringing>,
    /// Whether the person is here.
    pub here: Here,
    /// What agents have left running, and how much room there is, as the pages know it.
    pub left: Vec<Left>,
    pub room: Option<Room>,
    /// Nobody here goes to the net.
    pub cut: Option<Cut>,
    /// The last one that the person has to hear of (falls.rs).
    pub fall: Option<Fall>,
    /// By what the VPN is known without which nobody may go out, and whether it is there.
    pub sign: Option<Likeness>,
    pub vpn_is_there: bool,
    /// The person has let everybody go on without it, until it is back.
    pub goes_without: bool,
    /// What macOS itself lets nobody past the VPN to.
    pub lock: Option<crate::model::Lock>,
    pub lock_tried: crate::lock::Tried,
    /// What the last page got, how much had been told by then, and when that was.
    pictured: RefCell<Option<(State, u64, Instant)>>,
    rev: AtomicU64,
}

pub(crate) struct AtWork(Arc<AtomicUsize>);

impl AtWork {
    /// Counts among those for whom the end of the app waits, until it is dropped.
    pub(crate) fn begins(running: &Arc<AtomicUsize>) -> Self {
        running.fetch_add(1, Ordering::Relaxed);
        Self(running.clone())
    }
}

/// Somebody has a page open. Over when it is dropped.
pub struct Looking {
    core: Arc<Core>,
    page: String,
    stream: u64,
}

impl Drop for Looking {
    fn drop(&mut self) {
        let mut pages = self.core.pages();
        if pages.get(&self.page).is_some_and(|page| page.stream == self.stream) {
            pages.remove(&self.page);
        }
    }
}

impl Drop for AtWork {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Where a message of the person comes from.
pub(crate) enum How<'a> {
    Typed,
    /// With the repeat it comes from.
    ByTheClock(&'a str),
    /// Words to an answer that the person has given to an ask. They belong to the work that goes on, and wait in no line.
    Beside,
    /// The same, and this is allowed until they are answered.
    Allowed(Acts),
}

/// Where a message has gone.
#[derive(Clone, PartialEq, Eq, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Said {
    /// It is said, as this event.
    Seq(i64),
    /// It stands in the line under this name.
    Waits(String),
}

/// What was looked up on the disk for a message, before it is put together under the lock.
struct Around {
    known: Vec<context::Known>,
    /// Its program works without what the project brings.
    is_closed: bool,
    /// Missing when the message calls none.
    skills: Option<Vec<skills::Skill>>,
}

/// What a chat begins with, beside those who are in it.
#[derive(Default)]
pub struct Beginning<'a> {
    /// Under which the page has asked for it (`Core::once`), or none.
    pub key: &'a str,
    /// A working copy of the project, already looked at by `is_tree`.
    pub folder: Option<&'a str>,
    /// The first message.
    pub text: Option<&'a str>,
    pub files: &'a [String],
    /// How far they go by themselves here. The first message is told with it.
    pub bounds: Bounds,
}

/// What a member is doing at this moment.
#[derive(Default)]
struct Now {
    chat: String,
    suggestion: Option<String>,
    state: MemberState,
    block: u32,
    text: String,
    /// How long that is as a page counts it. Counted anew with every piece, a long answer would take more and more of the lock.
    long: usize,
    tool: Option<LiveTool>,
    /// What its program works with at the moment.
    with: Option<member::Settings>,
    /// What is on the page is about to be noted down, or has been.
    noting: bool,
    noted: bool,
    /// When something has come from it the last time, and when it has finished.
    heard: Option<Instant>,
    quiet: Option<Instant>,
    /// Its program has something of its own going on, and is not closed.
    holds: bool,
}

fn plain(program: &Path) -> Result<tokio::process::Command> {
    Ok(program::command(program))
}

/// How long the words on the page may be in memory alone when there are so many of them. What is said in this time is lost with a sudden end. Each time they
/// are written down from their beginning: every two seconds it was a gigabyte for an answer of five megabytes.
fn noted_after(long: usize) -> Duration {
    const IN_A_SECOND: usize = 50_000;
    Duration::from_secs((long / IN_A_SECOND) as u64).max(Duration::from_secs(2))
}

const LONGEST_MESSAGE: usize = 200_000;
/// An hour of work, or hundreds of conversations from the terminal (bring.rs), may have come while a phone slept. One by one they would
/// cost the page a millisecond each and hold all of them in it. To read the end of the open chat anew is one request.
const MOST_MISSED: usize = 500;
/// A few of them may be long, and they are held in memory for each page that comes back, until it has read them.
const MOST_BYTES: usize = 4_000_000;
/// So many events of a chat go into one answer.
const MOST_READ: usize = 500;
const DAYS_IN_THE_TRASH: i64 = 30;

impl Core {
    pub fn open(paths: &Paths) -> Result<Arc<Self>> {
        Self::open_with(paths, member::PATIENCE)
    }

    pub fn open_with(paths: &Paths, patience: Duration) -> Result<Arc<Self>> {
        std::fs::create_dir_all(&paths.data)
            .with_context(|| say!("Не удалось создать {}", "{} could not be made", paths.data.display()))?;
        // One folder can be reached by several paths, and the checks below compare paths.
        let data = paths.data.canonicalize()?;
        accounts::private(&data)?;
        gate::clear(&data);
        let file = store_in(&data);
        if !file.exists() {
            // What everybody begins with is written in the language of the Mac.
            language::speak(language::chosen(Some(&language::SYSTEM.into())));
        }
        let mut store = Store::open(&file)?;
        let listeners = Arc::new(Listeners::new());
        store.tells(listeners.clone());
        language::speak(language::chosen(store.settings()?.get(language::SETTING)));
        let bringing = bring::left_from_before(&store)?;
        let accounts = Accounts::new(data.join("accounts"), paths.home.clone());
        let desk = papers::Desk::new(&data);
        let known = |account: AccountRef| (account.clone(), mind::as_last_time(&store, &account));
        let known = accounts.list().into_iter().map(known).collect();
        let inner = Inner {
            store,
            known,
            checking: HashSet::new(),
            logins: HashMap::new(),
            live: HashMap::new(),
            tasks: HashMap::new(),
            awake: Awake::default(),
            terminal: Vec::new(),
            editing: HashMap::new(),
            given: HashMap::new(),
            refused: HashSet::new(),
            allowed: HashMap::new(),
            minds: Minds::default(),
            bringing,
            here: Here::default(),
            left: Vec::new(),
            room: None,
            cut: None,
            fall: None,
            sign: None,
            vpn_is_there: true,
            goes_without: false,
            lock: None,
            lock_tried: crate::lock::Tried::default(),
            pictured: RefCell::default(),
            // Later than anything an earlier core has given out.
            rev: AtomicU64::new(jiff::Timestamp::now().as_millisecond().unsigned_abs()),
        };
        let core = Arc::new(Self {
            inner: Mutex::new(inner),
            listeners,
            accounts,
            hands: Hands::new(&data),
            data,
            patience,
            once: Mutex::new(()),
            running: Arc::default(),
            agents: Agents::default(),
            // Something may be left from the last time.
            looks_for_left: AtomicBool::new(true),
            going_on: Mutex::default(),
            leaving: Mutex::default(),
            looked: Mutex::default(),
            servers_looked: Mutex::default(),
            starts_a_server: Default::default(),
            closing: AtomicBool::new(false),
            fetching: Mutex::default(),
            hearing: Mutex::default(),
            dictates: Mutex::default(),
            speakers: Mutex::default(),
            heard: Mutex::default(),
            heard_tasks: Mutex::default(),
            heard_days: days::Heard::default(),
            makers: Mutex::default(),
            pasts: Mutex::default(),
            heads: Mutex::default(),
            listed: Mutex::default(),
            opening: tokio::sync::Mutex::default(),
            enough: AtomicBool::new(false),
            asking: Mutex::default(),
            turning: tokio::sync::Mutex::default(),
            waiting_profiles: Mutex::default(),
            usual_copies: paths.copies.clone(),
            copying: tokio::sync::Mutex::default(),
            copied: Mutex::default(),
            opened: Arc::default(),
            renamed: Arc::default(),
            shelves: Mutex::default(),
            shelf: Mutex::default(),
            desk,
            changes: Mutex::default(),
            folders: folder::Trees::default(),
            before: before::Before::default(),
            sizes: worktrees::Sizes::default(),
            sorted: sorting::Sorted::default(),
            seen: Arc::default(),
            making: Mutex::default(),
            habits: Mutex::default(),
            chapters: Mutex::default(),
            home: paths.home.clone(),
            suggests: AtomicBool::new(false),
            pages: Mutex::default(),
            trust_told: Mutex::default(),
            #[cfg(test)]
            taken: AtomicU64::default(),
        });
        core.begin_to_ask()?;
        core.cut_as_before()?;
        core.learn_from_the_falls()?;
        core.watch_as_before()?;
        core.take_over_minds()?;
        core.recover()?;
        Ok(core)
    }

    #[track_caller]
    pub(crate) fn lock(&self) -> MutexGuard<'_, Inner> {
        let began = Instant::now();
        // A panic elsewhere must not silence every chat.
        let inner = self.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        log::waited(began.elapsed(), std::panic::Location::caller());
        #[cfg(test)]
        self.taken.fetch_add(1, Ordering::Relaxed);
        inner
    }

    pub(crate) fn usual_copies(&self) -> &Path {
        &self.usual_copies
    }

    pub(crate) fn lock_doing(&self) -> MutexGuard<'_, copies::Now> {
        self.copied.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// For whatever is in no file, and for a picture of it that was taken after it was written. What is written tells itself (`Writing::tell`).
    pub(crate) fn send(&self, push: Push) {
        self.listeners.tell(push);
    }

    pub(crate) fn accounts(&self) -> &Accounts {
        &self.accounts
    }

    pub(crate) fn patience(&self) -> Duration {
        self.patience
    }

    pub fn data(&self) -> &Path {
        &self.data
    }

    /// Everything that has a name of ours has another one now.
    pub(crate) fn renamed(&self) -> Arc<tokio::sync::Notify> {
        self.renamed.clone()
    }

    pub(crate) fn fetching(&self) -> MutexGuard<'_, voice::Fetching> {
        self.fetching.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn hearing(&self) -> MutexGuard<'_, Option<Ear>> {
        self.hearing.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn dictates(&self) -> MutexGuard<'_, Habit> {
        self.dictates.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn speakers(&self) -> &Speakers {
        &self.speakers
    }

    pub(crate) fn heard(&self) -> MutexGuard<'_, skills::Heard> {
        self.heard.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn heard_tasks(&self) -> MutexGuard<'_, tasks::Heard> {
        self.heard_tasks.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn heads(&self) -> &sessions::Heads {
        &self.heads
    }

    pub(crate) fn listed(&self) -> MutexGuard<'_, HashMap<AccountRef, (Instant, Vec<sessions::Session>)>> {
        self.listed.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Only when something has changed.
    pub(crate) fn tell_terminal(&self, sessions: Vec<sessions::Session>) {
        let mut inner = self.lock();
        if inner.terminal != sessions {
            inner.terminal.clone_from(&sessions);
            self.send(Push::Terminal { sessions });
        }
    }

    pub(crate) fn shelf(&self) -> MutexGuard<'_, notes::Shelf> {
        self.shelf.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The files that chats speak of.
    pub(crate) fn desk(&self) -> &papers::Desk {
        &self.desk
    }

    pub(crate) fn changes(&self) -> MutexGuard<'_, HashMap<String, Arc<changes::Told>>> {
        self.changes.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// What is known of the chats of projects that hold many things.
    pub(crate) fn sorted(&self) -> &sorting::Sorted {
        &self.sorted
    }

    pub(crate) fn sizes(&self) -> &worktrees::Sizes {
        &self.sizes
    }

    /// Folders of projects that somebody goes through.
    pub(crate) fn trees_of_projects(&self) -> &folder::Trees {
        &self.folders
    }

    pub(crate) fn seen(&self) -> &Arc<Mutex<context::Seen>> {
        &self.seen
    }

    pub(crate) fn making(&self) -> MutexGuard<'_, HashSet<String>> {
        self.making.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn habits(&self) -> &Mutex<replies::Memory> {
        &self.habits
    }

    pub(crate) fn read_chapters(&self) -> &Mutex<chronicle::Memory> {
        &self.chapters
    }

    pub(crate) fn running(&self) -> Arc<AtomicUsize> {
        self.running.clone()
    }

    pub(crate) fn home(&self) -> &Path {
        &self.home
    }

    pub(crate) fn suggests(&self) -> bool {
        self.suggests.load(Ordering::Relaxed)
    }

    /// It costs a little of the limits after every answer, so the person can do without.
    fn is_to_suggest(&self) -> bool {
        self.suggests() && self.setting("suggest").is_none_or(|yes| yes != false)
    }

    pub(crate) fn can_suggest(&self, yes: bool) {
        self.suggests.store(yes, Ordering::Relaxed);
    }

    pub(crate) fn project_folder(&self, project: &str) -> Result<PathBuf> {
        Ok(self
            .lock()
            .store
            .project_path(project)?
            .context(word!("Такого проекта нет", "There is no such project"))?
            .into())
    }

    pub(crate) fn is_closing(&self) -> bool {
        self.closing.load(Ordering::Relaxed)
    }

    /// As long as this lives, closing waits. For programs that would be cut off in the middle of saving a login.
    pub(crate) fn at_work(&self) -> AtWork {
        AtWork::begins(&self.running)
    }

    /// An empty folder for programs that are only asked about themselves.
    pub(crate) fn quiet_folder(&self) -> PathBuf {
        let folder = self.data.join("quiet");
        let _ = std::fs::create_dir_all(&folder);
        folder
    }

    fn pages(&self) -> MutexGuard<'_, HashMap<String, Page>> {
        self.pages.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// At a page that can be seen. The window of the app is only hidden when it is closed, and its page stays open for days.
    pub fn somebody_looks(&self) -> bool {
        self.pages().values().any(|page| page.is_seen)
    }

    /// A page is open for as long as this is kept. One that says nothing about itself is taken for one that is seen.
    pub fn page_opens(self: &Arc<Self>, name: Option<String>, is_seen: bool) -> Looking {
        static STREAMS: AtomicU64 = AtomicU64::new(0);
        let (page, stream) =
            (name.unwrap_or_else(|| Uuid::new_v4().to_string()), STREAMS.fetch_add(1, Ordering::Relaxed));
        self.somebody_new(|pages| {
            pages.insert(page.clone(), Page { stream, is_seen });
        });
        Looking { core: self.clone(), page, stream }
    }

    /// The person has turned to this page, or away from it.
    pub fn page_is_seen(&self, name: &str, is_seen: bool) {
        self.somebody_new(|pages| {
            if let Some(page) = pages.get_mut(name) {
                page.is_seen = is_seen;
            }
        });
    }

    /// Whoever is the first to look again hears at once how things are now.
    fn somebody_new(&self, change: impl FnOnce(&mut HashMap<String, Page>)) {
        let mut pages = self.pages();
        let looked = pages.values().any(|page| page.is_seen);
        change(&mut pages);
        if !looked && pages.values().any(|page| page.is_seen) {
            self.opened.notify_one();
        }
    }

    pub(crate) fn opened(&self) -> Arc<tokio::sync::Notify> {
        self.opened.clone()
    }

    /// After the last end: what was on the page is kept, an answer that has broken off goes on or says so, and messages that
    /// still wait get their turn.
    fn recover(self: &Arc<Self>) -> Result<()> {
        if !self.lock().store.unfinished()?.is_empty() {
            self.end_former_agents();
        }
        let (between, may_go_on) = ends::last_end(&self.data);
        if between == Between::Sudden {
            log::sudden_end();
            if let Err(problem) = self.note_a_sudden_end() {
                note!("the sudden end was not noted: {problem:#}");
            }
        }
        let may_go_on = may_go_on && self.may_go_on();
        let mut inner = self.lock();
        for member in inner.store.unfinished()? {
            let mut left = Vec::new();
            let Draft { text, tool } = inner.store.draft(&member.id)?.unwrap_or_default();
            if !text.trim().is_empty() {
                left.push(Body::Answer { text });
            }
            if let Some(LiveTool { id, name, title, about, whole }) = tool {
                left.push(Body::Tool { id, name, title, about, whole, detail: None, failed: true });
            }
            for OpenAsk { id, .. } in inner.store.open_asks(&member.id)? {
                left.push(Body::AskDone { id, allowed: false, answers: None, withdrawn: true, auto: false });
            }
            let is_thrown_away = inner.store.chat(&member.chat)?.is_none_or(|chat| chat.deleted.is_some());
            let message = inner.store.last_given(&member)?.filter(|_| may_go_on && !is_thrown_away);
            // Whatever has brought the app down is not to do so again and again. An update is nobody's doing.
            let is_fine =
                |seq| between == Between::Renewed || matches!(inner.store.has_gone_on(&member.id, seq), Ok(false));
            let goes_on = message.is_some_and(|message| is_fine(message.seq));
            let problem = Some(between.in_words(goes_on).into());
            left.push(Body::Turn { status: TurnStatus::Failed, problem, works: None });
            // With the words in the chat and their draft still there the next start would say them once more. A disk that is full is no reason not to open:
            // then all of it waits in memory, like everything that an agent has said.
            let whose = member.clone();
            let with: With = Arc::new(move |to, end| {
                to.drop_draft(&whose.id)?;
                // Nobody knows where in its conversation that was.
                to.keep_place(&whose, end, None)?;
                if goes_on { Ok(()) } else { to.set_busy(&whose.id, false) }
            });
            inner.store.keep_events(&member.chat, Some(&member.id), &left, Some(with));
            if goes_on {
                // At work for everybody who looks, also while the others are still before it.
                let now = Now { chat: member.chat, state: MemberState::Starting, ..Now::default() };
                inner.live.insert(member.id.clone(), now);
                self.going_on().insert(member.id, between);
            } else {
                inner.store.rest(&member.id);
            }
        }
        drop(inner);
        self.give_a_sign();
        self.wake_who_waits()
    }

    pub(crate) fn going_on(&self) -> MutexGuard<'_, HashMap<String, Between>> {
        self.going_on.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Everybody who has something to do and does not know it: after a start, and when the disk has room again.
    pub(crate) fn wake_who_waits(self: &Arc<Self>) -> Result<()> {
        let mut inner = self.lock();
        // Whoever was in the middle of an answer holds up what was waiting for it. The others go on.
        for chat in inner.store.chats_with_a_line()? {
            if let Err(problem) = inner.advance(&chat, false) {
                note!("a line stands still: {problem:#}");
            }
        }
        let going_on: HashSet<String> = self.going_on().keys().cloned().collect();
        let (mut waiting, others): (Vec<_>, Vec<_>) =
            inner.store.everyone()?.into_iter().partition(|member| going_on.contains(&member.id));
        for member in others {
            if !inner.store.queue(&member)?.is_empty() {
                waiting.push(member);
            }
        }
        drop(inner);
        self.begin_again(waiting.into_iter().map(|member| member.id).collect());
        Ok(())
    }

    // Reading

    pub fn state(&self) -> Result<State> {
        let voice = self.voice();
        self.lock().state(self, voice)
    }

    pub fn chat(&self, id: &str) -> Result<Chat> {
        self.lock().chat(id)
    }

    /// For a test of what is told while nobody gets to the core: somebody has it for so long and does nothing with it.
    #[doc(hidden)]
    pub fn stand_still(&self, how_long: Duration) {
        let _held = self.lock();
        std::thread::sleep(how_long);
    }

    /// Everything a page needs to begin or to catch up, and the channel with all that follows.
    pub fn subscribe(&self, after: Option<i64>) -> Result<(Vec<Push>, broadcast::Receiver<Arc<Push>>)> {
        self.subscribe_with(after, MOST_MISSED, MOST_BYTES)
    }

    /// The same for whoever tells the person what is news: there nothing may be missing, however much it was.
    pub fn subscribe_again(&self, after: i64) -> Result<(Vec<Push>, broadcast::Receiver<Arc<Push>>)> {
        const EVERYTHING: usize = 1_000_000_000;
        self.subscribe_with(Some(after), EVERYTHING, EVERYTHING)
    }

    fn subscribe_with(
        &self,
        after: Option<i64>,
        most: usize,
        bytes: usize,
    ) -> Result<(Vec<Push>, broadcast::Receiver<Arc<Push>>)> {
        let voice = self.voice();
        let inner = self.lock();
        let last_seq = inner.store.last_seq()?;
        let live = inner.live.iter().filter(|(_, now)| now.state != MemberState::Idle).map(|(id, now)| Live {
            chat_id: now.chat.clone(),
            member_id: id.clone(),
            block: now.block,
            text: now.text.clone(),
            tool: now.tool.clone(),
        });
        let missed =
            after.map_or_else(|| Ok(Some(Vec::new())), |after| inner.store.events_after(after, most, bytes))?;
        let anew = missed.is_none();
        let mut first =
            vec![Push::Snapshot { state: Box::new(inner.state(self, voice)?), live: live.collect(), last_seq, anew }];
        first.extend(missed.into_iter().flatten().map(|event| Push::Event { event }));
        Ok((first, self.listeners.listen()))
    }

    pub fn events(&self, chat: &str, before: Option<i64>, limit: usize) -> Result<(Vec<ChatEvent>, bool)> {
        let limit = limit.clamp(1, MOST_READ);
        let mut events = self.lock().store.page(chat, before.unwrap_or(i64::MAX), limit + 1)?;
        let more = events.len() > limit;
        if more {
            events.remove(0);
        }
        Ok((events, more))
    }

    /// What stands around an event, one half before it and the other from there on. Whoever looks for a message far up needs only that, and all
    /// there is between it and the end would be dozens of requests.
    pub fn events_around(&self, chat: &str, seq: i64, limit: usize) -> Result<Passage> {
        let half = limit.clamp(2, MOST_READ) / 2;
        let (mut events, more) = self.events(chat, Some(seq), half)?;
        let from_there = self.events_after(chat, seq - 1, half)?;
        events.extend(from_there.events);
        Ok(Passage { events, more, later: from_there.later })
    }

    pub fn events_after(&self, chat: &str, seq: i64, limit: usize) -> Result<Passage> {
        let limit = limit.clamp(1, MOST_READ);
        let mut events = self.lock().store.next(chat, seq, limit + 1)?;
        let later = events.len() > limit;
        events.truncate(limit);
        Ok(Passage { events, more: true, later: Some(later) })
    }

    // Projects

    pub fn add_project(&self, path: &str) -> Result<Project> {
        let path = std::fs::canonicalize(path.trim()).context(word!("Такой папки нет", "There is no such folder"))?;
        if !path.is_dir() {
            bail!(word!("Это не папка", "That is not a folder"));
        }
        // The home folder is as good as any other, if that is where the person works: the page says what it means.
        if path == Path::new("/") || path.starts_with(&self.data) {
            bail!(word!("Эту папку проектом сделать нельзя", "This folder cannot be a project"));
        }
        let name = path.file_name().map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let inner = self.lock();
        let is_there = inner.store.is_project(&path.to_string_lossy())?;
        inner.store.write(|to| {
            let project = to.add_project(&Uuid::new_v4().to_string(), &name, &path.to_string_lossy())?;
            // Every conversation out of a terminal asks for its project. With four hundred of one project each chat of it was told anew each time, eighty thousand
            // in all, and whoever listens could not keep up.
            if !is_there {
                inner.tell_places(to, &project.id)?;
            }
            Ok(project)
        })
    }

    pub fn remove_project(&self, id: &str) -> Result<()> {
        let inner = self.lock();
        inner.store.write(|to| {
            to.remove_project(id)?;
            servers::forget_servers(to, id)?;
            inner.tell_places(to, id)
        })
    }

    // Accounts

    pub fn create_account(self: &Arc<Self>, provider: Provider, name: &str) -> Result<Account> {
        let account = self.accounts.create(provider, name)?;
        Ok(self.lock().know(self, account))
    }

    pub fn remove_account(self: &Arc<Self>, id: &str) -> Result<()> {
        let account = AccountRef::parse(id)?;
        let mut inner = self.lock();
        if inner.store.uses(&account)? > 0 {
            bail!(word!(
                "На этой подписке сейчас отвечает агент. Останови его и попробуй ещё раз",
                "An agent is answering on this subscription right now. Stop it and try again"
            ));
        }
        self.accounts.folder(&account).context(word!(
            "Основную подписку этого Mac убрать нельзя",
            "The main subscription of this Mac cannot be removed"
        ))?;
        inner.known.remove(&account);
        mind::forget_models(&inner.store, id);
        inner.logins.retain(|_, task| task.login.account_id != id);
        for member in inner.store.everyone()?.into_iter().filter(|member| member.account == account) {
            if let Some(task) = inner.tasks.remove(&member.id) {
                let _ = task.send(Order::Leave);
            }
        }
        self.send(Push::AccountGone { id: id.to_owned() });
        drop(inner);
        let core = self.clone();
        tokio::spawn(async move {
            // The program forgets the login itself, then its folder is set aside.
            core.sign_out(&account).await;
            if let Err(problem) = core.accounts.remove(&account) {
                note!("{problem:#}");
            }
        });
        Ok(())
    }

    pub(crate) fn update_account(&self, account: &AccountRef, change: impl FnOnce(&mut Account)) {
        let mut inner = self.lock();
        let rev = inner.next_rev();
        if let Some(known) = inner.known.get_mut(account) {
            let before = known.clone();
            change(known);
            if *known != before {
                known.rev = rev;
                let known = known.clone();
                for LimitWindow { key, used, resets_at, .. } in &known.limits {
                    // Only for the picture of it: nothing depends on whether it was written.
                    let _ = inner.store.write(|to| to.note_spent(&known.id, key, *used, resets_at.as_deref()));
                }
                mind::note_models(&inner.store, &before, &known);
                self.send(Push::Account { account: known });
            }
        }
    }

    /// How the limits have filled over the last days.
    pub fn spent(&self, days: u32) -> Result<Vec<Spent>> {
        let since = jiff::Timestamp::now().as_second() - i64::from(days.clamp(1, 90)) * 24 * 3600;
        let mut series: Vec<Spent> = Vec::new();
        for (account_id, key, at, used) in self.lock().store.spent(since)? {
            match series.last_mut().filter(|last| last.account_id == account_id && last.key == key) {
                Some(last) => last.points.push((at, used)),
                None => series.push(Spent { account_id, key, points: vec![(at, used)] }),
            }
        }
        for one in &mut series {
            one.points = thin_out(&one.points, 400);
        }
        Ok(series)
    }

    // Chats

    /// Does a thing once per key, however often the page repeats the request.
    pub fn once<T: serde::Serialize>(&self, key: &str, act: impl FnOnce() -> Result<T>) -> Result<String> {
        if key.is_empty() || key.len() > 200 {
            bail!("no key");
        }
        let _one = self.once.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(answer) = self.lock().store.recall(key)? {
            return Ok(answer);
        }
        let answer = serde_json::to_string(&act()?)?;
        // It is done. To say that it is not would only make the page do it again.
        if let Err(problem) = self.lock().store.write(|to| to.remember(key, &answer)) {
            note!("a request was done and not remembered: {problem:#}");
        }
        Ok(answer)
    }

    /// The same for something that has to wait for a program.
    pub async fn once_done<T: serde::Serialize>(
        &self,
        key: &str,
        act: impl Future<Output = Result<T>> + Send,
    ) -> Result<String> {
        if key.is_empty() || key.len() > 200 {
            bail!("no key");
        }
        let _one = self.turning.lock().await;
        if let Some(answer) = self.lock().store.recall(key)? {
            return Ok(answer);
        }
        let answer = serde_json::to_string(&act.await?)?;
        if let Err(problem) = self.lock().store.write(|to| to.remember(key, &answer)) {
            note!("a request was done and not remembered: {problem:#}");
        }
        Ok(answer)
    }

    pub fn create_chat(self: &Arc<Self>, project: &str, members: &[NewMember], text: Option<&str>) -> Result<Chat> {
        self.create_chat_in(project, None, members, text, &[])
    }

    /// `folder`: a working copy of the project, already looked at by `is_tree`.
    pub fn create_chat_in(
        self: &Arc<Self>,
        project: &str,
        folder: Option<&str>,
        members: &[NewMember],
        text: Option<&str>,
        files: &[String],
    ) -> Result<Chat> {
        self.begin_chat(project, members, &Beginning { folder, text, files, ..Beginning::default() })
    }

    pub fn begin_chat(self: &Arc<Self>, project: &str, members: &[NewMember], with: &Beginning) -> Result<Chat> {
        let Beginning { key, folder, text, files, .. } = *with;
        let bounds = with.bounds.checked()?;
        if members.is_empty() {
            bail!(word!("Выбери хотя бы одну подписку", "Choose at least one subscription"));
        }
        // Before anything is made: a refused text must not leave an empty chat behind.
        text.map_or(Ok(()), fits)?;
        self.look_at_files(files)?;
        let id = id_for(key);
        let text = text.unwrap_or_default().trim();
        let (chat, is_said) = {
            let inner = self.lock();
            inner.store.project_path(project)?.context(word!("Такого проекта нет", "There is no such project"))?;
            for new in members {
                self.account(&new.account_id)?;
            }
            // The chat, those who are in it, its first message and the key under which the page has asked for it: with only a part of them
            // written when the power goes, the page would ask once more and get a second chat, and both would be answered.
            inner.store.write(|to| {
                to.add_chat(&id, project, new_chat(), folder)?;
                let all = members.iter().map(|new| inner.add_member(to, &id, new, 0)).collect::<Result<Vec<_>>>()?;
                if bounds != Bounds::default() {
                    inner.keep_bounds(to, Place::Chat(&id), &bounds)?;
                }
                let first = NewMessage { text: text.into(), files: files.into(), to: all, ..NewMessage::default() };
                let is_said = !text.is_empty() || !files.is_empty();
                let event = if is_said { self.say_in(&inner, to, &id, &first, &How::Typed)?.1 } else { None };
                let chat = inner.chat(&id)?;
                remember_with(to, key, &chat)?;
                to.tell(Push::Chat { chat: chat.clone() });
                event.into_iter().for_each(|event| to.tell(Push::Event { event }));
                Ok((chat, is_said))
            })?
        };
        if is_said {
            chat.members.iter().for_each(|member| self.order(&member.id, Order::Wake));
        }
        Ok(chat)
    }

    pub fn change_chat(self: &Arc<Self>, id: &str, change: &ChatChange) -> Result<Chat> {
        let ChatChange { title, archived, deleted, check, stage } = change;
        let title = title.as_deref().map(str::trim).filter(|title| !title.is_empty()).map(crate::tools::title);
        let deleted = *deleted;
        let chat = {
            let mut inner = self.lock();
            if let Some(Some(check)) = check {
                let known = inner.chat(id)?;
                if known.members.len() < 2 || !known.members.iter().any(|member| member.id == check.by) {
                    bail!(word!(
                        "Проверять должен другой участник этого чата",
                        "Another member of this chat has to be the reviewer"
                    ));
                }
                if !(1..=5).contains(&check.rounds) {
                    bail!(word!("Кругов проверки от 1 до 5", "A review has 1 to 5 rounds"));
                }
            }
            let (chat, line) = inner.store.write(|to| {
                to.change_chat(id, title.as_deref(), *archived)?;
                if let Some(check) = check {
                    to.set_check(id, check.as_ref())?;
                }
                if let Some(stage) = stage {
                    to.set_stage(id, stage.as_deref().filter(|stage| stage.len() <= 40))?;
                }
                if let Some(deleted) = deleted {
                    to.throw_away(id, deleted)?;
                }
                let line = if deleted == Some(true) { to.line(id)? } else { Vec::new() };
                if deleted == Some(true) {
                    to.drop_line(id)?;
                }
                let chat = inner.chat(id)?;
                to.tell(Push::Chat { chat: chat.clone() });
                Ok((chat, line))
            })?;
            if deleted == Some(true) {
                inner.forget_line(id, &line);
            }
            chat
        };
        if *archived == Some(false)
            && let Some(place) = &chat.place
        {
            // It goes on, and so its folder is a project (again). Without its folder it is only read.
            let _ = self.add_project(place);
            return self.lock().chat(id);
        }
        if deleted == Some(true) {
            for member in chat.members.iter().filter(|member| member.state != MemberState::Idle) {
                self.stop(&member.id)?;
            }
        }
        Ok(chat)
    }

    /// The person has seen everything up to this event.
    pub fn saw(&self, chat: &str, seq: i64) -> Result<()> {
        let inner = self.lock();
        inner.store.write(|to| {
            let before = to.is_unread(chat)?;
            to.look(chat, seq)?;
            if before != to.is_unread(chat)? {
                to.tell(Push::Chat { chat: inner.chat(chat)? });
            }
            Ok(())
        })
    }

    pub fn setting(&self, name: &str) -> Option<serde_json::Value> {
        self.lock().store.settings().ok()?.remove(name)
    }

    /// Changes what is named and leaves the rest. `null` forgets a setting.
    pub fn set(&self, changes: &serde_json::Map<String, serde_json::Value>) -> Result<()> {
        self.set_in(&self.lock(), changes)
    }

    fn set_in(&self, inner: &Inner, changes: &serde_json::Map<String, serde_json::Value>) -> Result<()> {
        let is_none = |(name, value): (&String, &serde_json::Value)| {
            name.is_empty() || name.len() > 60 || value.to_string().len() > 20_000
        };
        if changes.iter().any(is_none) {
            bail!(word!("Такую настройку не сохранить", "This setting cannot be saved"));
        }
        let before = language::now();
        let now = inner.store.write(|to| {
            for (name, value) in changes {
                to.set(name, Some(value).filter(|value| !value.is_null()))?;
            }
            let settings = to.settings()?;
            let now = language::chosen(settings.get(language::SETTING));
            if before != now {
                roles::translate(to, now)?;
            }
            to.tell(Push::Settings { settings, language: now });
            Ok(now)
        })?;
        language::speak(now);
        if before != now {
            self.renamed.notify_one();
        }
        if changes.contains_key(mind::USUAL) {
            inner.tell_who_works(self);
        }
        Ok(())
    }

    /// For good, and only out of the trash.
    pub fn erase_chat(self: &Arc<Self>, id: &str) -> Result<()> {
        let row = self.lock().store.chat(id)?.context(word!("Такого чата нет", "There is no such chat"))?;
        if row.deleted.is_none() {
            bail!(word!("Сначала убери чат в корзину", "Move the chat to the trash first"));
        }
        self.erase_now(id)?;
        self.forget_files(&self.lock());
        self.give_room_back();
        self.tidy_before();
        Ok(())
    }

    /// If it is still in the trash: meanwhile somebody may have taken it out again. Also on a full disk, or nobody could make room there. Says since when it
    /// has had the lock.
    fn erase_now(&self, id: &str) -> Result<Instant> {
        room::even_when_full(self.data(), || {
            let mut inner = self.lock();
            let began = Instant::now();
            if inner.store.chat(id)?.is_some_and(|chat| chat.deleted.is_some()) {
                inner.erase(self, id)?;
            }
            Ok(began)
        })
    }

    /// What was erased is free on the disk as well (`store/smaller.rs`). In steps, and between them come the others.
    fn give_room_back(&self) {
        let give = || -> Result<()> {
            let mut has_given = false;
            loop {
                let inner = self.lock();
                let began = Instant::now();
                if !inner.store.give_back()? {
                    // Only with this the disk hears of it.
                    return if has_given { inner.store.settle() } else { Ok(()) };
                }
                drop(inner);
                has_given = true;
                std::thread::sleep(began.elapsed().min(Duration::from_millis(50)));
            }
        };
        if let Err(problem) = give() {
            note!("what was erased still takes its room: {problem:#}");
        }
    }

    /// Those of chats that are gone. When it cannot be known, nothing is thrown away.
    fn forget_files(&self, inner: &Inner) {
        let Ok(begun) = inner.begun() else { return };
        let begun: HashSet<String> = begun.into_iter().flat_map(|one| one.files).map(|file| file.id).collect();
        self.tidy_files(|chat| inner.store.chat(chat).map_or(true, |chat| chat.is_some()), &begun);
    }

    /// May take seconds.
    pub fn empty_trash(self: &Arc<Self>) -> Result<()> {
        self.erase_those_from(None)?;
        self.forget_files(&self.lock());
        self.give_room_back();
        self.tidy_before();
        Ok(())
    }

    /// Those that were thrown away before a moment, or all. Each for itself: three hundred at once held the lock for up to seven seconds, and
    /// no agent and no page could do anything.
    fn erase_those_from(&self, before: Option<&str>) -> Result<()> {
        let gone = self.lock().store.trash(before)?;
        for id in gone {
            let began = self.erase_now(&id)?;
            // On a full disk the next one needs what this one has had.
            if room::left_beside(self.data()).is_some_and(|left| left < room::LITTLE) {
                self.give_room_back();
            }
            // The lock goes to the first who asks, and whoever waits for it has to wake up before that. So it rests as long as it has worked.
            std::thread::sleep(began.elapsed().min(Duration::from_millis(50)));
        }
        Ok(())
    }

    /// Erases what has been in the trash for long enough, now and then every few hours.
    pub fn keep_tidy(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            while let Some(core) = core.upgrade() {
                let tidies = core.clone();
                if let Ok(Err(problem)) = tokio::task::spawn_blocking(move || tidies.tidy()).await {
                    note!("the trash was not emptied: {problem:#}");
                }
                core.tidy_before();
                drop(core);
                tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
            }
        });
    }

    fn tidy(&self) -> Result<()> {
        let before = (jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24 * DAYS_IN_THE_TRASH)).to_string();
        self.erase_those_from(Some(&before))?;
        let inner = self.lock();
        self.sweep_line(&inner)?;
        self.forget_files(&inner);
        drop(inner);
        self.forget_logs()?;
        self.give_room_back();
        Ok(())
    }

    /// For what is looked for in everything that was ever said, with each letter that is typed: usually that takes some hundredths of a second, and half a second as
    /// long as the file lies on the disk alone. With the lock everybody would wait for it.
    fn eyes(&self) -> Result<Store> {
        Store::open_to_look(&store_in(&self.data))
    }

    /// Titles and everything that was said. What lies in the trash comes last: somebody may look for just that.
    pub fn find(&self, asked: &str) -> Result<Found> {
        const MOST: usize = 60;
        const MOST_IN_THE_TRASH: usize = 15;
        let words = search::words(asked);
        if words.is_empty() {
            return Ok(Found { hits: Vec::new(), more: false });
        }
        let store = self.eyes()?;
        let mut chats = store.chats()?;
        chats.sort_by_key(|chat| chat.deleted.is_some());
        let titles = chats.into_iter().filter_map(|chat| {
            let (text, marks) = search::hit(&chat.title, &words)?;
            Some(Hit { chat_id: chat.id, seq: None, member_id: None, at: chat.updated, text, marks })
        });
        let said = |place, most| -> Result<_> {
            let found = store.find(&words, place, 3000)?.into_iter().filter_map(|event| said_in(event, &words));
            Ok(search::thin_out(found, most))
        };
        let mut hits: Vec<Hit> = titles.collect();
        let (found, more) = said(Among::Chats, MOST)?;
        hits.extend(found);
        hits.extend(said(Among::Trash, MOST_IN_THE_TRASH)?.0);
        Ok(Found { hits, more })
    }

    /// Every message of one chat with these words, also when it lies in the trash.
    pub fn find_in_chat(&self, chat: &str, asked: &str) -> Result<Found> {
        const MOST: usize = 500;
        const EVERYTHING: usize = 1_000_000;
        let words = search::words(asked);
        if words.is_empty() {
            return Ok(Found { hits: Vec::new(), more: false });
        }
        let said = self.eyes()?.find(&words, Among::Chat(chat), EVERYTHING)?;
        let mut hits: Vec<Hit> = said.into_iter().filter_map(|event| said_in(event, &words)).take(MOST + 1).collect();
        let more = hits.len() > MOST;
        hits.truncate(MOST);
        Ok(Found { hits, more })
    }

    pub fn say(self: &Arc<Self>, chat: &str, text: &str, to: &[String]) -> Result<Said> {
        self.say_with(chat, text, &[], to)
    }

    pub fn say_with(self: &Arc<Self>, chat: &str, text: &str, files: &[String], to: &[String]) -> Result<Said> {
        let message = NewMessage { text: text.into(), files: files.into(), to: to.into(), ..NewMessage::default() };
        self.say_as(chat, &message, How::Typed)
    }

    /// From a page, once per key.
    pub fn say_once(self: &Arc<Self>, chat: &str, message: &NewMessage) -> Result<Said> {
        let act = || {
            let said = self.say_as(chat, message, How::Typed)?;
            if message.now
                && let Said::Waits(name) = &said
            {
                self.say_now(name)?;
            }
            Ok(said)
        };
        let said = serde_json::from_str(&self.once(&message.key, act)?)?;
        self.has_come_of_begun(message.begun.as_deref(), &message.key);
        Ok(said)
    }

    pub(crate) fn say_as(self: &Arc<Self>, chat: &str, message: &NewMessage, how: How) -> Result<Said> {
        let NewMessage { key, text, files, to, .. } = message;
        if text.trim().is_empty() && files.is_empty() {
            bail!(word!("Пустое сообщение", "The message is empty"));
        }
        fits(text.trim())?;
        // What was said in a terminal meanwhile stands before the message, and not behind it.
        self.catch_up(chat);
        let said = {
            let mut inner = self.lock();
            let said = inner.store.write(|to| {
                let (said, event) = self.say_in(&inner, to, chat, message, &how)?;
                if matches!(how, How::Typed) {
                    remember_with(to, key, &said)?;
                }
                event.into_iter().for_each(|event| to.tell(Push::Event { event }));
                Ok(said)
            })?;
            if let (How::Allowed(acts), Said::Seq(seq)) = (&how, &said) {
                inner.allow_once(&message.to, *seq, acts);
            }
            if let Ok(chat) = inner.chat(chat) {
                self.send(Push::Chat { chat });
            }
            said
        };
        if matches!(said, Said::Seq(_)) {
            to.iter().for_each(|id| self.order(id, Order::Wake));
        }
        Ok(said)
    }

    /// Writes down what is said, for whoever has the lock. Nobody is told before all that belongs to it is there.
    fn say_in(
        &self,
        inner: &Inner,
        to: &Writing,
        chat: &str,
        message: &NewMessage,
        how: &How,
    ) -> Result<(Said, Option<ChatEvent>)> {
        let NewMessage { key, text, files, to: whom, offered, .. } = message;
        let text = text.trim();
        let known = inner.chat(chat)?;
        if known.deleted_at.is_some() {
            bail!(word!("Чат в корзине. Верни его, чтобы продолжить", "The chat is in the trash. Restore it to go on"));
        }
        let whom = inner.whom(chat, whom)?;
        // With files it is a message of its own.
        let offered = *offered && files.is_empty();
        let files = self.give_files(files, chat)?;
        if NEW_CHAT.contains(&known.title.as_str()) {
            let about = files.first().filter(|_| text.is_empty()).map_or(text, |file| &file.name);
            to.change_chat(chat, Some(&title_of(about)), None)?;
        }
        let repeat = if let How::ByTheClock(repeat) = how { Some(*repeat) } else { None };
        let is_beside = matches!(how, How::Beside | How::Allowed(_));
        let has_to_wait = !is_beside && inner.has_to_wait(chat, &whom, repeat.is_some())?;
        let body = Body::User { text: text.to_owned(), to: whom, files, repeated: repeat.is_some(), offered };
        // By the clock nobody has read anything. Whoever writes has.
        let has_read = repeat.is_none();
        if has_to_wait {
            if has_read {
                // Up to here, and not what comes later.
                to.look(chat, to.last_of(chat)?)?;
            }
            return Ok((Said::Waits(wait_in_line(to, chat, &body, key, repeat)?), None));
        }
        let event = to.add_event(chat, None, &body)?;
        // It is said. Whatever goes wrong from here on is no reason to keep it from everybody and to let the page send it again.
        if has_read && let Err(problem) = to.look(chat, event.seq) {
            note!("it was not noted that a chat was read: {problem:#}");
        }
        Ok((Said::Seq(event.seq), Some(event)))
    }

    /// Where there is nobody to choose from, like in a notice: to those the person has spoken to last.
    pub fn say_again(self: &Arc<Self>, chat: &str, text: &str) -> Result<Said> {
        let to: Vec<String> = {
            let inner = self.lock();
            let members = inner.chat(chat)?.members;
            let last = inner.store.last_said(chat)?;
            let heard = |id: &String| last.is_empty() || last.contains(id);
            members.into_iter().map(|member| member.id).filter(heard).collect()
        };
        self.say(chat, text, &to)
    }

    pub fn add_member(&self, chat: &str, new: &NewMember) -> Result<Member> {
        self.account(&new.account_id)?;
        let inner = self.lock();
        // Somebody who joins hears the whole chat before the first answer.
        inner.store.write(|to| {
            let id = inner.add_member(to, chat, new, 0)?;
            let chat = inner.chat(chat)?;
            let member = chat.members.iter().find(|member| member.id == id).cloned().context("no member")?;
            to.tell(Push::Chat { chat });
            Ok(member)
        })
    }

    /// How much this one asks now.
    pub fn mode_of(&self, member: &str) -> Result<Mode> {
        let row = self.lock().store.member(member)?;
        Ok(row.context(word!("Такого участника нет", "There is no such member"))?.mode)
    }

    pub fn change_member(
        self: &Arc<Self>,
        id: &str,
        model: Option<Option<String>>,
        mode: Option<Mode>,
    ) -> Result<Member> {
        if model.is_some() {
            self.change_mind(id, &MindChange { model, effort: None })?;
        }
        let member = {
            let mut inner = self.lock();
            let row = inner.store.member(id)?.context(word!("Такого участника нет", "There is no such member"))?;
            let mode = mode.unwrap_or(row.mode);
            inner.store.write(|to| to.set_settings(id, row.model.as_deref(), mode))?;
            // The program is told in a moment. Until it says no, it is taken at its word.
            if let Some(with) = inner.live.get_mut(id).and_then(|now| now.with.as_mut())
                && row.account.provider.takes_mode(mode)
            {
                with.mode = mode;
            }
            self.send(Push::Chat { chat: inner.chat(&row.chat)? });
            inner.member(&inner.store.member(id)?.context("no member")?)?
        };
        if self.lock().tasks.contains_key(id) {
            self.order(id, Order::Changed);
        }
        Ok(member)
    }

    pub fn remove_member(self: &Arc<Self>, id: &str) -> Result<()> {
        let mut inner = self.lock();
        let row = inner.store.member(id)?.context(word!("Такого участника нет", "There is no such member"))?;
        if row.busy {
            bail!(word!("Сначала останови ответ", "Stop the answer first"));
        }
        inner.store.write(|to| {
            to.remove_member(id)?;
            leave_line(to, &row.chat, id)
        })?;
        inner.live.remove(id);
        if let Some(task) = inner.tasks.remove(id) {
            let _ = task.send(Order::Leave);
        }
        drop(inner);
        self.go_on(&row.chat, false).map(drop)
    }

    pub fn stop(self: &Arc<Self>, member: &str) -> Result<()> {
        let has_not_begun = {
            let inner = self.lock();
            inner.store.member(member)?.context(word!("Такого участника нет", "There is no such member"))?;
            // Under the lock, as where it begins (`begin_or_go_on`): only one of both finds it there.
            self.going_on().remove(member).is_some()
        };
        if has_not_begun {
            self.finish(member, TurnStatus::Stopped, None, None, None);
            // What was said after it is answered, as after any other stop.
            self.order(member, Order::Wake);
        } else {
            self.order(member, Order::Stop);
        }
        Ok(())
    }

    /// Takes up an answer that has broken off or was stopped.
    pub fn again(self: &Arc<Self>, member: &str) -> Result<()> {
        cut::ask_for_the_net()?;
        {
            let inner = self.lock();
            let row = inner.store.member(member)?.context(word!("Такого участника нет", "There is no such member"))?;
            if inner.chat(&row.chat)?.deleted_at.is_some() {
                bail!(word!(
                    "Чат в корзине. Верни его, чтобы продолжить",
                    "The chat is in the trash. Restore it to go on"
                ));
            }
            if row.busy || !inner.store.queue(&row)?.is_empty() {
                bail!(word!("Уже отвечает", "It is answering already"));
            }
            if inner.broken_off(&row)?.is_none() {
                bail!(word!("Здесь нечего продолжать", "There is nothing to continue here"));
            }
        }
        self.order(member, Order::Again);
        Ok(())
    }

    pub fn answer(self: &Arc<Self>, ask: &str, allow: bool, note: Option<String>, answers: Answers) -> Result<()> {
        self.open_ask(ask)?;
        let (member, _) = ask.split_once(':').unwrap_or_default();
        let row =
            self.lock().store.member(member)?.context(word!("Такого участника нет", "There is no such member"))?;
        // Only Claude Code takes words along with a yes or a no. The others hear them as the next message.
        let words = note.clone().filter(|note| row.account.provider != Provider::Claude && !note.trim().is_empty());
        self.order(member, Order::Answer { id: ask.to_owned(), allow, note, answers });
        if let Some(words) = words {
            let beside = NewMessage { text: words, to: vec![row.id], ..NewMessage::default() };
            self.say_as(&row.chat, &beside, How::Beside)?;
        }
        Ok(())
    }

    fn open_ask(&self, ask: &str) -> Result<OpenAsk> {
        let (member, _) = ask.split_once(':').context(word!("Такого вопроса нет", "There is no such question"))?;
        let open = self.lock().store.open_asks(member)?.into_iter().find(|open| open.id == ask);
        open.context(word!(
            "На это уже ответили, или вопрос больше не нужен",
            "This has already been answered, or the question is no longer needed"
        ))
    }

    /// A yes that counts from now on for this tool of a connected server, whoever asks. The list is a setting, so the
    /// person sees it and can shorten it.
    pub fn allow_for_good(self: &Arc<Self>, ask: &str) -> Result<()> {
        let name = self
            .open_ask(ask)?
            .always
            .context(word!("Это можно разрешить только один раз", "This can only be allowed once"))?;
        self.add_to_the_allowed(name)?;
        self.answer(ask, true, None, Answers::new())?;
        // Others may be waiting for the same.
        self.look_again();
        Ok(())
    }

    /// Under one lock: of two that are pressed at the same moment the second one would write down the list without the first.
    fn add_to_the_allowed(&self, name: String) -> Result<()> {
        let inner = self.lock();
        let kept = inner.store.settings()?.remove(ALLOWED);
        let mut names: Vec<String> = kept.and_then(|names| serde_json::from_value(names).ok()).unwrap_or_default();
        if !names.contains(&name) {
            names.push(name);
            self.set_in(&inner, &[(ALLOWED.to_owned(), serde_json::json!(names))].into_iter().collect())?;
        }
        Ok(())
    }

    /// Something has changed that may answer what somebody has asked.
    pub(crate) fn look_again(&self) {
        let tasks: Vec<_> = self.lock().tasks.values().cloned().collect();
        tasks.iter().for_each(|task| {
            let _ = task.send(Order::Changed);
        });
    }

    fn allowed_for_good(&self) -> Vec<String> {
        self.setting(ALLOWED).and_then(|names| serde_json::from_value(names).ok()).unwrap_or_default()
    }

    pub(crate) fn is_allowed_for_good(&self, name: &str) -> bool {
        self.allowed_for_good().iter().any(|allowed| allowed == name)
    }

    fn account(&self, id: &str) -> Result<AccountRef> {
        let account = AccountRef::parse(id)?;
        if !self.accounts.exists(&account) {
            bail!(word!("Такой подписки больше нет", "This subscription is gone"));
        }
        Ok(account)
    }

    /// Its program has something of its own going on, like a server that the person has asked for.
    pub(crate) fn holds(&self, member: &str, going: bool) {
        if let Some(now) = self.lock().live.get_mut(member) {
            now.holds = going;
        }
    }

    /// In which chat somebody is, and what their program has to do.
    pub(crate) fn doing(&self, member: &str) -> Option<(String, DoingNow)> {
        let inner = self.lock();
        let now = inner.live.get(member)?;
        Some((now.chat.clone(), DoingNow::of(now.state, now.heard, now.quiet, now.holds)))
    }

    pub(crate) fn state_of(&self, member: &str) -> MemberState {
        self.lock().live.get(member).map(|now| now.state).unwrap_or_default()
    }

    /// Why the app is about to be closed. Without a word somebody has ended it from outside.
    pub fn leaves(&self, why: Leaving) {
        *self.leaving.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = why;
    }

    pub(crate) fn order(self: &Arc<Self>, member: &str, order: Order) {
        trail::step("core", &format!("{} to {}", order.name(), trail::short(member)));
        let mut inner = self.lock();
        let task =
            inner.tasks.entry(member.to_owned()).or_insert_with(|| member::spawn(self.clone(), member.to_owned()));
        let _ = task.send(order);
    }

    /// Nobody is begun for it.
    pub(crate) fn order_if_there(&self, member: &str, order: Order) {
        if let Some(task) = self.lock().tasks.get(member) {
            let _ = task.send(order);
        }
    }

    /// Lets every program save what it is saving. The tasks end with the core.
    pub async fn close(&self) {
        self.closing.store(true, Ordering::Relaxed);
        {
            let mut inner = self.lock();
            for (_, task) in inner.tasks.drain() {
                let _ = task.send(Order::Leave);
            }
            // Without somebody to give the code a sign-in calls itself off.
            inner.logins.clear();
        }
        // The tasks need a moment to pass the word on.
        tokio::time::sleep(Duration::from_millis(100)).await;
        // Nobody who is held hears that it is over.
        if cut::is_cut() {
            self.end_whoever_is_held();
        }
        crate::agent::all_closed(&self.running).await;
        self.note_the_end(*self.leaving.lock().unwrap_or_else(|poisoned| poisoned.into_inner()));
    }

    // For a member at work. Nothing here may fail loudly: an answer goes on even if the disk is full.

    pub(crate) fn next_message(&self, id: &str) -> Option<Next> {
        let goes_on = self.going_on().contains_key(id);
        if goes_on && let Some(next) = self.broken_off(id, true) {
            return Some(next);
        }
        let is_there = |inner: &Inner| {
            let member = inner.store.member(id).ok()??;
            let next = inner.store.queue(&member).ok()?.into_iter().next()?;
            Some((member, next))
        };
        let (_, next) = is_there(&self.lock())?;
        let around = self.look_around(id, &next);
        let inner = self.lock();
        let (member, next) = is_there(&inner)?;
        // Without a conversation there is nothing that it could remember.
        let (text, told) = self.words_for(&inner, &member, &next, member.session.is_none(), &around).ok()?;
        let settings = inner.settings_of(&member);
        // A command alone tells nothing, and then it is told with the next message.
        let back = member.back.filter(|_| told.is_some());
        let (seq, session, files) = (next.seq, member.session, files_of(next.body));
        Some(Next { seq, text, files, settings, told, session, back, goes_on: false })
    }

    /// What to say for an answer that has broken off. Where nothing had been done, the same message once more. Otherwise
    /// the conversation remembers what there was, and hears only that it can go on. `with_the_app`: nobody knows whether its
    /// program has heard the message at all before both were gone.
    pub(crate) fn broken_off(&self, id: &str, with_the_app: bool) -> Option<Next> {
        let what = |inner: &Inner| {
            let member = inner.store.member(id).ok()??;
            let (message, has_begun) = inner.broken_off(&member).ok()??;
            Some((member, message, has_begun))
        };
        let (_, message, _) = what(&self.lock())?;
        let around = self.look_around(id, &message);
        let inner = self.lock();
        let (mut member, message, has_begun) = what(&inner)?;
        let settings = inner.settings_of(&member);
        let (seq, session, back) = (message.seq, member.session.clone(), member.back.clone());
        if has_begun && session.is_some() {
            // How far it goes by itself may have been changed while it was at work. Everything else it knows.
            let now = inner.words_of_bounds(&member).ok()?;
            let (part, told) = bounds::apart(member.role_told.as_deref());
            let news = bounds::before(None, now.as_deref(), told).filter(|_| member.told >= seq);
            let told = news.is_some().then(|| bounds::joined(part.map(str::to_owned), now.clone()));
            // Whatever is told with it is told in full, or it would count as told.
            let back = back.filter(|_| told.is_some());
            let words = [news, back.as_deref().and_then(talk::Back::read), Some(talk::GO_ON.into())];
            let text = words.into_iter().flatten().collect::<Vec<_>>().join("\n\n");
            return Some(Next { seq, text, files: Vec::new(), settings, told, session, back, goes_on: with_the_app });
        }
        if with_the_app {
            let before = inner.store.given_before(&member, seq).ok()?;
            member = MemberRow { seen: before, told: before, role_told: None, ..member };
        }
        let (text, told) = self.words_for(&inner, &member, &message, member.session.is_none(), &around).ok()?;
        let text = if has_begun { format!("{text}\n\n{}", talk::GO_ON) } else { text };
        let back = back.filter(|_| told.is_some());
        Some(Next { seq, text, files: files_of(message.body), settings, told, session, back, goes_on: with_the_app })
    }

    /// Without the lock: a drive that sleeps takes its time, and nobody else should wait for it.
    fn look_around(&self, member: &str, message: &ChatEvent) -> Around {
        drive::may_sleep(|| self.looked_around(member, message))
    }

    fn looked_around(&self, member: &str, message: &ChatEvent) -> Around {
        let is_closed = self.trust_for(member).map_or(true, |trust| trust.is_closed);
        let folder = || {
            let inner = self.lock();
            inner.store.folder_of(&inner.store.member(member).ok()??.chat).ok()?
        };
        let is_call = matches!(&message.body, Body::User { text, .. } if skills::split(text).is_some());
        let skills = is_call.then(folder).flatten().map(|folder| self.skills_now(Path::new(&folder)));
        Around { known: self.look_for(member), is_closed, skills }
    }

    /// The message with everything that this conversation does not know yet: its part, and what the others have said.
    fn words_for(
        &self,
        inner: &Inner,
        member: &MemberRow,
        message: &ChatEvent,
        anew: bool,
        around: &Around,
    ) -> Result<(String, Option<Option<String>>)> {
        let (text, files, is_of_the_person) = match &message.body {
            Body::User { text, files, .. } => (text, files.as_slice(), true),
            Body::Relay { text, .. } => (text, &[][..], false),
            _ => bail!("not a message"),
        };
        let paths = |files: &[Attachment]| self.paths_of(files);
        let names = inner.names(&member.chat)?;
        let voices: Vec<Voice> = names.iter().map(|(id, name)| Voice { member: id, name }).collect();
        let missed = inner.store.between(&member.chat, if anew { 0 } else { member.told }, message.seq)?;
        let tell = if anew { talk::story } else { talk::news };
        let news = tell(&member.id, &voices, &missed, &paths);
        let role = member.role.as_ref().map(|id| inner.store.role(id)).transpose()?.flatten();
        let bounds = inner.words_of_bounds(member)?;
        let (told, told_bounds) = bounds::apart(member.role_told.as_deref().filter(|_| !anew));
        let news = bounds::before(news, bounds.as_deref(), told_bounds);
        let last = inner.store.time_of(member.seen)?.filter(|_| !anew);
        let part = roles::part(role.as_ref(), &around.known, told, last.as_deref().and_then(context::moment));
        let back = member.back.as_deref().and_then(talk::Back::read);
        let before =
            [talk::moved(&missed), part.words, news, back].into_iter().flatten().collect::<Vec<_>>().join("\n\n");
        let join = |first: &str, second: &str| match (first, second) {
            ("", one) | (one, "") => one.to_owned(),
            (first, second) => format!("{first}\n\n{second}"),
        };
        let is_call = is_of_the_person && skills::split(text).is_some();
        let called = is_call.then(|| {
            let known = around.skills.clone().unwrap_or_else(|| {
                // Another message has come to the front since somebody looked, and it is this one that calls.
                let folder = inner.store.folder_of(&member.chat).ok().flatten().unwrap_or_default();
                self.skills_now(Path::new(&folder))
            });
            skills::call(text, member.account.provider, &known, around.is_closed)
        });
        let words = match called.flatten() {
            Some(Called::Bare) => return Ok((text.clone(), None)),
            // The program looks for a slash at the very beginning only.
            Some(Called::AsItIs) => join(text, &before),
            Some(Called::Told(words)) => join(&before, &words),
            None => join(&before, text),
        };
        let told = bounds::joined(part.told, bounds);
        Ok((join(&words, &talk::beside(files, &paths).unwrap_or_default()), Some(told)))
    }

    pub(crate) fn settings(&self, id: &str) -> Option<(Provider, member::Settings)> {
        let inner = self.lock();
        let row = inner.store.member(id).ok()??;
        Some((row.account.provider, inner.settings_of(&row)))
    }

    /// What the program of a member works with. The page shows when that is not yet what the person has chosen.
    pub(crate) fn works_with(&self, id: &str, settings: Option<&member::Settings>) {
        let mut inner = self.lock();
        let now = inner.live.entry(id.to_owned()).or_default();
        if now.with.as_ref() == settings {
            return;
        }
        now.with = settings.cloned();
        inner.push_chat_of(self, id);
    }

    /// The plan is approved and the program goes on. In the mode from before the plan, if that is known.
    pub(crate) fn leave_plan(&self, id: &str, settings: &member::Settings) {
        let mut inner = self.lock();
        inner.live.entry(id.to_owned()).or_default().with = Some(settings.clone());
        if let Ok(Some(row)) = inner.store.member(id)
            && row.mode == Mode::Plan
        {
            let mode = row.after_plan.filter(|mode| *mode != Mode::Program).unwrap_or(settings.mode);
            let _ = inner.store.write(|to| to.set_settings(id, row.model.as_deref(), mode));
        }
        inner.push_chat_of(self, id);
    }

    /// The same message for a new conversation that has to be told everything.
    pub(crate) fn whole_story(&self, id: &str, seq: i64, back: Option<String>) -> Option<(String, Vec<Attachment>)> {
        let what = |inner: &Inner| {
            let member = inner.store.member(id).ok()??;
            let said = inner.store.between(&member.chat, seq - 1, seq + 1).ok()?.into_iter().next()?;
            Some((member, said))
        };
        let (_, said) = what(&self.lock())?;
        let around = self.look_around(id, &said);
        let inner = self.lock();
        let (member, said) = what(&inner)?;
        let member = MemberRow { back, ..member };
        let mut text = self.words_for(&inner, &member, &said, true, &around).ok()?.0;
        if inner.store.done_since(&member, seq).ok()?.0 {
            text = format!("{text}\n\n{}", talk::GO_ON);
        }
        Some((text, files_of(said.body)))
    }

    pub(crate) fn launch(&self, id: &str) -> Result<Launch> {
        drive::may_sleep(|| self.launch_from(id))
    }

    fn launch_from(&self, id: &str) -> Result<Launch> {
        let (member, folder, more) = {
            let inner = self.lock();
            let member = inner.store.member(id)?.context(word!("Такого участника нет", "There is no such member"))?;
            let chat = inner.store.chat(&member.chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
            let folder = inner
                .store
                .folder_of(&member.chat)?
                .context(word!("Такого проекта нет", "There is no such project"))?;
            (member, PathBuf::from(folder), inner.store.context(&chat.project)?)
        };
        let more = more.into_iter().map(PathBuf::from).filter(|folder| folder.is_dir()).collect();
        // Without the lock: a drive that sleeps takes seconds to answer, and nobody else should wait for it.
        if !folder.is_dir() {
            bail!(say!("Папки проекта {} больше нет", "The folder of the project, {}, is gone", folder.display()));
        }
        let trust = self.trust_for(id)?;
        let is_held = trust.is_closed && member.account.provider == Provider::Antigravity;
        let worker = |program: &Path| {
            if is_held { trust::held(program, &trust.folders) } else { Ok(program::worker(program)) }
        };
        let mut run = self.prepared(&member.account, worker)?;
        run.env(MARK, &member.id);
        if trust.is_closed && member.account.provider == Provider::Claude {
            // The rules of the folder come with it as one that was added, see `claude.rs`.
            run.env("CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD", "1");
        }
        let is_open = self.is_open_in_terminal(&member);
        let fence = self.fence_for(id, member.mode);
        let mind = self.lock().begins_with(&member);
        let MemberRow { account, mode, session, .. } = member;
        let (provider, suggests, running) = (account.provider, self.is_to_suggest(), self.running.clone());
        let gate = |ask| Some(gate::Way::new(ask, self.quiet_folder(), &self.data));
        // Codex opens every file without a question, and what it has read is on its way to the maker of its model. So where the person
        // was promised to be asked it comes to the gate without boundaries as well (`Out::Before`).
        let promises_to_ask = !matches!(mode, Mode::Full | Mode::Program);
        let gate = match provider {
            Provider::Claude if fence.is_there => gate(None),
            Provider::Codex if fence.is_there || promises_to_ask => gate(Some(self.prepared(&account, plain)?)),
            _ => None,
        };
        let agents = self.agents.clone();
        let copied = session.as_deref().and_then(sessions::copied);
        let copied = copied.map(|(session, place)| (session.to_owned(), place.map(str::to_owned)));
        let (copies, session, place) = match copied {
            Some((session, place)) => (true, Some(session), place),
            None => (is_open, session, None),
        };
        let is_bare = false;
        Ok(Launch {
            provider,
            run,
            folder,
            more,
            mind,
            mode,
            fence,
            gate,
            session,
            copies,
            place,
            suggests,
            is_bare,
            running,
            agents,
            trust,
        })
    }

    /// The person has opened its conversation in a terminal, so here a copy has to go on.
    pub(crate) fn is_taken_over(&self, id: &str) -> bool {
        let member = self.lock().store.member(id).ok().flatten();
        member.is_some_and(|member| self.is_open_in_terminal(&member))
    }

    /// The program of an account, ready to be given its arguments.
    pub(crate) fn command(&self, account: &AccountRef) -> Result<tokio::process::Command> {
        // Whoever asks one of them for something can also ask later. A conversation waits before that (`member.rs`).
        cut::ask_for_the_net()?;
        self.prepared(account, plain)
    }

    /// The same for a conversation, in which it may work for hours, has another `command`.
    fn prepared(
        &self,
        account: &AccountRef,
        command: impl FnOnce(&Path) -> Result<tokio::process::Command>,
    ) -> Result<tokio::process::Command> {
        let provider = account.provider;
        let program = program::find(provider.program());
        let program = program.with_context(|| {
            say!("На этом Mac нет программы {}", "The program {} is not on this Mac", provider.program())
        })?;
        if !self.accounts.exists(account) {
            bail!(word!("Такой подписки больше нет", "This subscription is gone"));
        }
        self.accounts.share(account).context(word!(
            "Не удалось взять правила и скиллы основной подписки",
            "The rules and skills of the main subscription could not be taken over"
        ))?;
        let mut run = command(&program)?;
        if let Some((name, value)) = self.accounts.environment(account) {
            run.env(name, value);
        }
        if provider == Provider::Claude {
            run.env("DISABLE_AUTOUPDATER", "1");
            // Otherwise its shell stays where the last command has gone, also in a folder with context, and what comes next is judged
            // as if it ran in the project (`risk.rs`).
            run.env("CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR", "1");
        }
        Ok(run)
    }

    pub(crate) fn emit(&self, member: &str, body: Body) {
        self.lock().emit(self, member, &body);
    }

    /// Something that the person has done with their own hand. It stands in the chat like what an agent does, without a member. It is done, so
    /// it cannot be refused any more: without room on the disk it waits like the words of an agent.
    pub(crate) fn keep_done(&self, chat: &str, body: &Body) {
        let mut inner = self.lock();
        let event = inner.store.keep_event(chat, None, body);
        self.send(Push::Event { event });
        if inner.store.owes() > 0 {
            inner.see_the_room(self);
        }
        if let Ok(chat) = inner.chat(chat) {
            self.send(Push::Chat { chat });
        }
    }

    pub(crate) fn begin(
        self: &Arc<Self>,
        id: &str,
        seq: i64,
        told: Option<&Option<String>>,
        state: MemberState,
    ) -> bool {
        self.begin_or_go_on(id, seq, told, state, false)
    }

    /// `goes_on`: by itself, after a start of the app.
    pub(crate) fn begin_or_go_on(
        self: &Arc<Self>,
        id: &str,
        seq: i64,
        told: Option<&Option<String>>,
        state: MemberState,
        goes_on: bool,
    ) -> bool {
        let mut inner = self.lock();
        // Between the reading of a message and this moment the person may have gone back from it.
        if seq > 0 && !inner.store.is_heard_by(id, seq).unwrap_or(false) {
            return false;
        }
        // Or has stopped it before its turn had come.
        if goes_on && !self.going_on().contains_key(id) {
            return false;
        }
        let is_noted = self.going_on().get(id).is_some_and(|after| *after != Between::Renewed);
        let begun = inner.store.write(|to| {
            to.begin(id, seq, told)?;
            if is_noted { to.note_gone_on(id, seq) } else { Ok(()) }
        });
        if let Err(error) = begun {
            note!("a message was not taken: {error:#}");
            return false;
        }
        self.going_on().remove(id);
        inner.awake.set(id, true);
        if let Some(now) = inner.live.get_mut(id) {
            now.suggestion = None;
        }
        // After an answer that had broken off the line stood still for the others too.
        let chat = inner.store.member(id).ok().flatten().map(|member| member.chat);
        let woken = chat.map_or(Ok(Vec::new()), |chat| inner.advance(&chat, false)).unwrap_or_default();
        // Under the same lock: its queue is empty already, and whoever was told of the chat between the two saw one in which nobody works.
        inner.now_does(self, id, state);
        drop(inner);
        woken.iter().for_each(|id| self.order(id, Order::Wake));
        self.give_a_sign();
        true
    }

    pub(crate) fn set_state(&self, id: &str, state: MemberState) {
        self.lock().now_does(self, id, state);
    }

    /// A conversation begins or is taken up, and this is what it was told to think with. Both at once, because it keeps that model from here on.
    pub(crate) fn begins(&self, id: &str, session: &str, told: &Mind) {
        let _ = self.lock().store.write(|to| {
            to.set_session(id, Some(session))?;
            let Some(member) = to.member(id)?.filter(|member| member.beside.told != *told) else { return Ok(()) };
            to.keep_beside(id, &Beside { told: told.clone(), ..member.beside })
        });
    }

    pub(crate) fn lost_session(&self, id: &str) {
        let _ = self.lock().store.write(|to| to.set_session(id, None));
    }

    pub(crate) fn write(self: &Arc<Self>, id: &str, text: &str) {
        let mut inner = self.lock();
        let Some(now) = inner.live.get_mut(id) else { return };
        let at = now.long;
        now.long += text.encode_utf16().count();
        now.text.push_str(text);
        now.heard = Some(Instant::now());
        let (chat_id, block) = (now.chat.clone(), now.block);
        self.send(Push::Live { chat_id, member_id: id.to_owned(), block, at, text: text.to_owned() });
        self.note_soon(&mut inner, id);
    }

    /// For the case of a sudden end. Once in a while, however quickly the words come.
    fn note_soon(self: &Arc<Self>, inner: &mut Inner, id: &str) {
        let Some(now) = inner.live.get_mut(id) else { return };
        if std::mem::replace(&mut now.noting, true) {
            return;
        }
        let (core, id, after) = (Arc::downgrade(self), id.to_owned(), noted_after(now.long));
        tokio::spawn(async move {
            tokio::time::sleep(after).await;
            if let Some(core) = core.upgrade() {
                core.lock().note(&id);
            }
        });
    }

    pub(crate) fn end_block(&self, id: &str) {
        let mut inner = self.lock();
        let Some(now) = inner.live.get_mut(id) else { return };
        let text = std::mem::take(&mut now.text);
        now.long = 0;
        if text.is_empty() {
            return;
        }
        now.block += 1;
        let was_noted = now.noted;
        if !text.trim().is_empty() {
            // With the words in the chat and their draft still there they would be there twice after a sudden end.
            let whose = id.to_owned();
            let drop_draft: With = Arc::new(move |to, _| to.drop_draft(&whose));
            inner.emit_with(self, id, &Body::Answer { text }, was_noted.then_some(drop_draft));
        }
        if was_noted {
            inner.note(id);
        }
    }

    pub(crate) fn show_tool(self: &Arc<Self>, id: &str, tool: Option<LiveTool>) {
        let mut inner = self.lock();
        let Some(now) = inner.live.get_mut(id) else { return };
        now.tool.clone_from(&tool);
        now.heard = Some(Instant::now());
        self.send(Push::LiveTool { chat_id: now.chat.clone(), member_id: id.to_owned(), tool });
        self.note_soon(&mut inner, id);
    }

    pub(crate) fn finish(
        self: &Arc<Self>,
        id: &str,
        status: TurnStatus,
        problem: Option<String>,
        said: Option<i64>,
        place: Option<String>,
    ) {
        let mut inner = self.lock();
        if let Ok(Some(member)) = inner.store.member(id) {
            let works = inner.has_worked(&member);
            let with: With = Arc::new(move |to, end| {
                // With the end alone in the file an answer that is over would go on by itself after a sudden end of the app.
                to.set_busy(&member.id, false)?;
                to.drop_draft(&member.id)?;
                // Without a place the person can go back all the same, and the program is told in words what was said.
                to.keep_place(&member, end, place.as_deref())
            });
            inner.emit_with(self, id, &Body::Turn { status, problem, works }, Some(with));
        }
        inner.store.rest(id);
        inner.has_answered(id, said);
        inner.awake.set(id, false);
        if let Some(now) = inner.live.get_mut(id) {
            now.tool = None;
            // The pages hear it in a moment (`set_state`), after what follows from it.
            now.state = MemberState::Idle;
        }
        inner.note(id);
        self.may_have_left();
        let member = inner.store.member(id).ok().flatten();
        let chat = member.as_ref().map(|member| member.chat.clone());
        // What the person has stopped or what has broken off is not over yet.
        let is_done = |member: &&MemberRow| {
            status == TurnStatus::Done && inner.store.was_work(member, LONG, &papers::WRITES).unwrap_or_default()
        };
        let over = member.as_ref().filter(is_done).map(|member| member.chat.clone());
        let follows = member.zip(said).and_then(|(member, said)| inner.what_follows(&member, said));
        let mut woken = Vec::new();
        if let Some(relay) = follows {
            // Under the same lock: nobody may see a chat that is quiet for a moment.
            inner.emit(self, id, &relay);
            if let Body::Relay { to, .. } = relay {
                woken = to;
            }
        }
        match chat.map_or(Ok(Vec::new()), |chat| inner.advance(&chat, false)) {
            Ok(others) => woken.extend(others),
            Err(problem) => note!("the line did not go on: {problem:#}"),
        }
        drop(inner);
        self.set_state(id, MemberState::Idle);
        if let Some(chat) = over.filter(|_| woken.is_empty())
            && let Err(problem) = self.write_briefs(&[chat], Cause::Ended)
        {
            note!("nobody says what has come of the work: {problem:#}");
        }
        woken.iter().for_each(|id| self.order(id, Order::Wake));
    }

    pub(crate) fn suggest(&self, id: &str, words: String) {
        let Some(words) = self.in_own_words(words) else { return };
        let mut inner = self.lock();
        inner.live.entry(id.to_owned()).or_default().suggestion = Some(words.chars().take(200).collect());
        inner.push_chat_of(self, id);
    }

    pub(crate) fn set_limits(&self, member: &str, windows: Vec<LimitWindow>) {
        let Ok(Some(row)) = self.lock().store.member(member) else { return };
        self.update_account(&row.account, |account| {
            // An answer names only the main windows. The others stay as the last check found them.
            for window in windows {
                match account.limits.iter_mut().find(|known| known.key == window.key) {
                    Some(known) => *known = window,
                    None => account.limits.push(window),
                }
            }
            account.limits_checked_at = Some(now());
        });
    }

    // Devices

    pub fn add_link(&self, code_hash: &str, expires: i64, device: Option<&str>) -> Result<()> {
        self.lock().store.write(|to| to.add_link(code_hash, expires, device))
    }

    /// They have no key, and no other Mac is without one either.
    pub fn forget_browsers_of_this_mac(&self) -> Result<()> {
        self.lock().store.write(|to| to.forget_devices_without_a_key())
    }

    /// A good code turns into a device, once. Gives how it is called here, by us and by the person.
    pub fn connect_device(&self, code_hash: &str, name: &str, token_hash: &str) -> Result<Option<(String, String)>> {
        self.lock().store.write(|to| {
            let Some(opened) = to.use_link(code_hash)? else { return Ok(None) };
            let (id, name) = (Uuid::new_v4().to_string(), device_name(name));
            to.add_device(&id, &name, token_hash, None)?;
            to.keep_who_let_in(&id, opened)?;
            Ok(Some((id, name)))
        })
    }

    /// Whether the code was good. It is gone after this.
    pub fn use_link(&self, code_hash: &str) -> Result<bool> {
        Ok(self.lock().store.write(|to| to.use_link(code_hash))?.is_some())
    }

    /// The hashes of the codes that still open the door.
    pub fn open_links(&self) -> Result<Vec<String>> {
        self.lock().store.open_links()
    }

    /// Another Gorynych instead of a browser. It is known by its key from then on. `None` when the code was no good.
    pub fn connect_mac(&self, code_hash: &str, name: &str, key: &[u8]) -> Result<Option<String>> {
        self.lock().store.write(|to| {
            let Some(opened) = to.use_link(code_hash)? else { return Ok(None) };
            let id = to.add_mac(&Uuid::new_v4().to_string(), &device_name(name), key)?;
            to.keep_who_let_in(&id, opened)?;
            Ok(Some(id))
        })
    }

    /// The key of another Gorynych, for as long as it is let in here.
    pub fn mac_of(&self, device: &str) -> Result<Option<Vec<u8>>> {
        self.lock().store.mac_of(device)
    }

    /// Another browser of the same person: the key was shown, so no link is needed.
    pub fn connect_with_passkey(&self, passkey: &str, name: &str, token_hash: &str) -> Result<(String, String)> {
        let (id, name) = (Uuid::new_v4().to_string(), device_name(name));
        self.lock().store.write(|to| {
            to.add_device(&id, &name, token_hash, Some(passkey))?;
            to.prove_device(&id, passkey, None)
        })?;
        Ok((id, name))
    }

    pub fn device_of(&self, token_hash: &str) -> Result<Option<Presence>> {
        self.lock().store.device_of(token_hash)
    }

    pub fn presence(&self, device: &str) -> Result<Option<Presence>> {
        self.lock().store.presence(device)
    }

    pub fn seen_device(&self, id: &str) -> Result<()> {
        self.lock().store.write(|to| to.seen_device(id))
    }

    pub fn prove_device(&self, id: &str, passkey: &str, token_hash: Option<&str>) -> Result<()> {
        self.lock().store.write(|to| to.prove_device(id, passkey, token_hash))
    }

    pub fn add_passkey(&self, id: &str, key: &[u8], counter: u32) -> Result<()> {
        self.lock().store.write(|to| to.add_passkey(id, key, counter))
    }

    pub fn passkey(&self, id: &str) -> Result<Option<(Vec<u8>, u32)>> {
        self.lock().store.passkey(id)
    }

    pub fn count_passkey(&self, id: &str, counter: u32) -> Result<()> {
        self.lock().store.write(|to| to.count_passkey(id, counter))
    }

    pub fn devices(&self, current: &str) -> Result<Vec<Device>> {
        let rows = self.lock().store.devices()?;
        let brought: Vec<Vec<String>> = rows.iter().map(|row| let_in::brought_by(row, &rows)).collect();
        let whole = rows.into_iter().zip(brought).map(|(row, brought)| Device {
            current: row.id == current,
            id: row.id,
            name: row.name,
            created_at: row.created,
            seen_at: row.seen,
            mac: row.mac,
            ends_at: None,
            by: row.by,
            brought,
        });
        Ok(whole.collect())
    }

    pub fn remove_device(&self, id: &str) -> Result<Vec<String>> {
        self.lock().store.write(|to| to.remove_device(id))
    }

    /// Where news for this device go. `None`: nowhere.
    pub fn set_push(&self, device: &str, there: Option<&PushTo>) -> Result<()> {
        self.lock().store.write(|to| to.set_push(device, there))
    }

    pub fn pushes(&self) -> Result<Vec<(String, PushTo)>> {
        self.lock().store.pushes()
    }

    pub fn own(&self, name: &str) -> Result<Option<Vec<u8>>> {
        self.lock().store.own(name)
    }

    pub fn keep_own(&self, name: &str, value: &[u8]) -> Result<()> {
        self.lock().store.write(|to| to.keep_own(name, value))
    }

    /// What is kept under this name, and from now on that is `first` when nothing was. Two who ask at the same moment hear the same.
    pub fn own_or(&self, name: &str, first: &[u8]) -> Result<Vec<u8>> {
        let inner = self.lock();
        if let Some(kept) = inner.store.own(name)? {
            return Ok(kept);
        }
        inner.store.write(|to| to.keep_own(name, first))?;
        Ok(first.to_vec())
    }

    pub fn forget_own(&self, name: &str) -> Result<()> {
        self.lock().store.write(|to| to.forget_own(name))
    }
}

/// What has come of a request, in the same step as that itself. A page that has heard no answer asks once more (`Core::once`).
fn remember_with(to: &Writing, key: &str, done: &impl serde::Serialize) -> Result<()> {
    if key.is_empty() { Ok(()) } else { to.remember(key, &serde_json::to_string(done)?) }
}

/// Without what is another each time that somebody looks: the number of a chat. And whether a message is being changed ends by the clock.
fn told_of(state: &State) -> serde_json::Value {
    let mut told = serde_json::to_value(state).unwrap_or_default();
    for chat in told["chats"].as_array_mut().into_iter().flatten() {
        chat["rev"] = 0.into();
        for waits in chat["line"].as_array_mut().into_iter().flatten() {
            waits["editing"] = false.into();
        }
    }
    told
}

/// The setting with the tools that nobody is asked about any more.
const ALLOWED: &str = "allowed";

/// A picture is not finer than about `most` points. Of those that fall together the highest stays, because that is what
/// the person asks about: how close it was. And the last, because that is how it is now.
fn thin_out(points: &[(i64, f64)], most: usize) -> Vec<(i64, f64)> {
    let highest = |some: &[(i64, f64)]| some.iter().copied().max_by(|a, b| a.1.total_cmp(&b.1));
    let mut left: Vec<_> = points.chunks(points.len().div_ceil(most).max(1)).filter_map(highest).collect();
    if left.last() != points.last() {
        left.extend(points.last());
    }
    left
}

fn files_of(message: Body) -> Vec<Attachment> {
    if let Body::User { files, .. } = message { files } else { Vec::new() }
}

pub(crate) fn fits(text: &str) -> Result<()> {
    if text.chars().count() > LONGEST_MESSAGE {
        bail!(word!(
            "Сообщение слишком длинное. Положи текст в файл проекта и напиши, где он лежит",
            "The message is too long. Put the text into a file of the project and say where it is"
        ));
    }
    Ok(())
}

/// The words in what somebody has said, when all of them are there.
fn said_in(event: ChatEvent, words: &[String]) -> Option<Hit> {
    let (text, marks) = search::hit(store::words_of(&event.body)?, words)?;
    let ChatEvent { seq, chat_id, member_id, at, .. } = event;
    Some(Hit { chat_id, seq: Some(seq), member_id, at, text, marks })
}

/// The same key gives the same chat. When the power has gone in the middle its files say already that they belong to it, and would be refused in
/// any other one.
fn id_for(key: &str) -> String {
    let random = if key.is_empty() { Uuid::new_v4().into_bytes() } else { sum_of(key) };
    uuid::Builder::from_random_bytes(random).into_uuid().to_string()
}

fn sum_of(key: &str) -> [u8; 16] {
    let sum: [u8; 32] = Sha256::digest(key.as_bytes()).into();
    std::array::from_fn(|at| sum[at])
}

/// The first line of the first message, up to a whole word.
pub(crate) fn title_of(text: &str) -> String {
    const LONGEST: usize = 60;
    let line = text.lines().next().unwrap_or_default().trim();
    if line.chars().count() <= LONGEST {
        return line.to_owned();
    }
    let start: String = line.chars().take(LONGEST).collect();
    let whole = start.rsplit_once(' ').map_or(start.as_str(), |(whole, _)| whole);
    format!("{}…", whole.trim_end_matches(|c: char| !c.is_alphanumeric()))
}

fn device_name(name: &str) -> String {
    let name: String = crate::tools::title(name).chars().take(60).collect();
    if name.is_empty() { word!("Устройство", "Device").into() } else { name }
}

pub(crate) fn unknown(account: &AccountRef) -> Account {
    Account {
        id: account.id(),
        provider: account.provider,
        name: account.shown_name().to_owned(),
        own: account.is_own(),
        status: AccountStatus::Checking,
        problem: None,
        email: None,
        plan: None,
        sign_in_ends: None,
        limits: Vec::new(),
        limits_checked_at: None,
        models: Vec::new(),
        usual: None,
        by_itself: None,
        rev: 0,
    }
}

impl Inner {
    /// The same chat reaches a page by two ways, as an answer to its request and through the stream, and the older one
    /// may come last.
    pub(crate) fn next_rev(&self) -> u64 {
        self.rev.fetch_add(1, Ordering::Relaxed)
    }

    /// A new subscription, that nobody has signed in to yet.
    pub fn know(&mut self, core: &Core, account: AccountRef) -> Account {
        let shown = Account { status: AccountStatus::SignedOut, rev: self.next_rev(), ..unknown(&account) };
        self.known.insert(account, shown.clone());
        core.send(Push::Account { account: shown.clone() });
        shown
    }

    /// The list of the projects, and the chats of one that has come into it or has left it: they say where they live only while it is not there.
    fn tell_places(&self, to: &Writing, project: &str) -> Result<()> {
        to.tell(Push::Projects { projects: to.projects()? });
        for chat in to.chats_of(project, "")? {
            to.tell(Push::Chat { chat: self.chat(&chat.id)? });
        }
        Ok(())
    }

    /// What everybody does who does something.
    pub fn states(&self) -> impl Iterator<Item = MemberState> {
        self.live.values().map(|now| now.state)
    }

    /// Projects, parts and settings have come from elsewhere.
    pub fn tell_surroundings(&self, core: &Core) -> Result<()> {
        core.send(Push::Projects { projects: self.store.projects()? });
        core.send(Push::Roles { roles: self.store.roles()? });
        let settings = self.store.settings()?;
        language::speak(language::chosen(settings.get(language::SETTING)));
        core.send(Push::Settings { settings, language: language::now() });
        self.tell_bounds(core)?;
        self.tell_begun(core, None)
    }

    /// Whatever changes is told under this lock. So as long as nobody was told anything, the next page gets what the last one got: when the Mac wakes up all
    /// of them come at once, and with thousands of chats everybody waited for each.
    fn state(&self, core: &Core, voice: voice::Voice) -> Result<State> {
        const FRESH: Duration = Duration::from_secs(10);
        let told = core.listeners.told.load(Ordering::Relaxed);
        let kept = self.pictured.borrow().as_ref().and_then(|(state, then, at)| {
            (*then == told && at.elapsed() < FRESH).then(|| State { voice: voice.clone(), ..state.clone() })
        });
        if let Some(kept) = kept {
            debug_assert_eq!(
                told_of(&kept),
                told_of(&self.state_now(voice)?),
                "something has changed and nobody was told"
            );
            return Ok(kept);
        }
        let state = self.state_now(voice)?;
        *self.pictured.borrow_mut() = Some((state.clone(), told, Instant::now()));
        Ok(state)
    }

    fn state_now(&self, voice: voice::Voice) -> Result<State> {
        let chats = self.store.chats()?.into_iter().map(|row| self.chat(&row.id)).collect::<Result<_>>()?;
        Ok(State {
            accounts: self.known.values().cloned().collect(),
            projects: self.store.projects()?,
            sources: self.store.shared_sources()?,
            bounds: self.all_bounds()?,
            chats,
            logins: self.logins.values().map(|task| task.login.clone()).collect(),
            settings: self.store.settings()?,
            language: language::now(),
            voice,
            roles: self.store.roles()?,
            repeats: self.store.repeats()?,
            begun: self.begun()?,
            terminal: self.terminal.clone(),
            bringing: self.bringing.clone(),
            left: self.left.clone(),
            room: self.room.clone(),
            fall: self.fall.clone(),
            net: self.net(),
        })
    }

    /// Those who are there, also when they only rest.
    pub(crate) fn tell_everybody(&self, order: impl Fn() -> Order) {
        for task in self.tasks.values() {
            let _ = task.send(order());
        }
    }

    /// Also while it waits for an answer of the person.
    pub(crate) fn is_at_work(&self, member: &str) -> bool {
        self.live.get(member).is_some_and(|now| now.state != MemberState::Idle)
    }

    /// Those a message is for. Each once, and all of them in this chat.
    pub(crate) fn whom(&self, chat: &str, to: &[String]) -> Result<Vec<String>> {
        let members = self.store.members(chat)?;
        let mut whom: Vec<String> = Vec::new();
        for id in to {
            if !members.iter().any(|member| member.id == *id) {
                bail!(word!("Выбери, кому отвечать", "Choose who should answer"));
            }
            if !whom.contains(id) {
                whom.push(id.clone());
            }
        }
        if whom.is_empty() {
            bail!(word!("Выбери, кому отвечать", "Choose who should answer"));
        }
        Ok(whom)
    }

    pub(crate) fn live_states(&self) -> impl Iterator<Item = MemberState> {
        self.live.values().map(|now| now.state)
    }

    /// The message whose answer has broken off or was stopped, and whether there was anything of it. `None` when the last
    /// answer of this member came to its end.
    pub(crate) fn broken_off(&self, member: &MemberRow) -> Result<Option<(ChatEvent, bool)>> {
        let Some(message) = self.store.last_given(member)? else { return Ok(None) };
        let (has_begun, end) = self.store.done_since(member, message.seq)?;
        Ok(matches!(end, Some(TurnStatus::Failed | TurnStatus::Stopped)).then_some((message, has_begun)))
    }

    pub(crate) fn chat(&self, id: &str) -> Result<Chat> {
        let row = self.store.chat(id)?.context(word!("Такого чата нет", "There is no such chat"))?;
        let members: Vec<Member> = self.store.members(id)?.iter().map(|row| self.member(row)).collect::<Result<_>>()?;
        let (stands, yours) = self.store.in_short(id)?;
        let everybody = self.store.everybody(id)?.into_iter();
        let former = everybody.filter(|row| !members.iter().any(|member| member.id == row.id)).map(|row| Former {
            provider: row.account.provider,
            account_name: row.account.shown_name().to_owned(),
            id: row.id,
        });
        let former = former.collect();
        Ok(Chat {
            id: row.id,
            project_id: row.project,
            title: row.title,
            created_at: row.created,
            updated_at: row.updated,
            archived: row.archived,
            deleted_at: row.deleted,
            former,
            unread: self.store.is_unread(id)?,
            // Whoever has left does not check any more.
            check: row.check.filter(|check| members.iter().any(|member| member.id == check.by)),
            line: self.line_of(id)?,
            held: self.held(id)?,
            stage: row.stage,
            stands,
            yours,
            folder: row.folder,
            place: row.place,
            branch: row.branch.map(Box::new),
            versions: self.versions(id)?,
            turned: row.turned,
            members,
            outcome: match self.store.outcome(id)? {
                Some(Body::Turn { status, .. }) => Some(status),
                _ => None,
            },
            rev: self.next_rev(),
        })
    }

    fn now_does(&mut self, core: &Core, id: &str, state: MemberState) {
        let Ok(Some(row)) = self.store.member(id) else { return };
        let now = self.live.entry(id.to_owned()).or_default();
        now.chat.clone_from(&row.chat);
        now.state = state;
        now.heard = Some(Instant::now());
        now.quiet = (state == MemberState::Idle).then(|| now.quiet.unwrap_or_else(Instant::now));
        if let Ok(chat) = self.chat(&row.chat) {
            core.send(Push::Chat { chat });
        }
    }

    pub(crate) fn push_chat_of(&self, core: &Core, member: &str) {
        if let Ok(Some(row)) = self.store.member(member)
            && let Ok(chat) = self.chat(&row.chat)
        {
            core.send(Push::Chat { chat });
        }
    }

    fn erase(&mut self, core: &Core, id: &str) -> Result<()> {
        let members = self.store.everybody(id)?;
        self.store.write(|to| {
            members.iter().try_for_each(|member| to.drop_draft(&member.id))?;
            self.end_begun_of(to, id)?;
            to.erase_chat(id)?;
            self.forget_bounds(to, id)?;
            to.tell(Push::ChatGone { id: id.to_owned() });
            Ok(())
        })?;
        for member in members {
            if let Some(task) = self.tasks.remove(&member.id) {
                let _ = task.send(Order::Leave);
            }
            self.live.remove(&member.id);
            self.awake.set(&member.id, false);
        }
        core.desk.forget(id);
        core.changes().remove(id);
        Ok(())
    }

    fn member(&self, row: &MemberRow) -> Result<Member> {
        let now = self.live.get(&row.id);
        let state = now.map(|now| now.state).unwrap_or_default();
        let later = self.is_for_later(row, state, now.and_then(|now| now.with.as_ref()));
        Ok(Member {
            id: row.id.clone(),
            chat_id: row.chat.clone(),
            account_id: row.account.id(),
            provider: row.account.provider,
            account_name: row.account.shown_name().to_owned(),
            model: row.model.clone(),
            effort: row.beside.effort.clone(),
            works: self.works_of(row, state),
            keeps: Self::keeps_of(row),
            mode: row.mode,
            state,
            queued: self.store.queue(row)?.len(),
            later,
            role: row.role.clone(),
            suggestion: now.filter(|_| state == MemberState::Idle).and_then(|now| now.suggestion.clone()),
        })
    }

    pub(crate) fn add_member(&self, to: &Writing, chat: &str, new: &NewMember, seen: i64) -> Result<String> {
        to.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
        let account = AccountRef::parse(&new.account_id)?;
        let id = Uuid::new_v4().to_string();
        let model = new.model.as_deref().filter(|model| !model.is_empty());
        to.add_member(&id, chat, &account, model, new.mode, seen)?;
        if let Some(effort) = new.effort.clone().filter(|effort| !effort.is_empty()) {
            to.keep_beside(&id, &Beside { effort: Some(effort), ..Beside::default() })?;
        }
        if let Some(role) = &new.role {
            to.role(role)?.context(word!("Такой роли больше нет", "This role is gone"))?;
            to.set_role(&id, Some(role))?;
        }
        Ok(id)
    }

    /// The person has gone back, and this member goes on with another conversation.
    pub(crate) fn goes_elsewhere(&mut self, member: &str) {
        if let Some(now) = self.live.get_mut(member) {
            now.suggestion = None;
        }
        // Under the same lock as the change: whatever the task does next, it does it after this.
        if let Some(task) = self.tasks.get(member) {
            let _ = task.send(Order::Elsewhere);
        }
    }

    /// How the members of a chat call each other.
    pub(crate) fn names(&self, chat: &str) -> Result<Vec<(String, String)>> {
        let rows = self.store.everybody(chat)?;
        let alone =
            |row: &MemberRow| rows.iter().filter(|other| other.account.provider == row.account.provider).count() == 1;
        let name = |row: &MemberRow| match row.account.provider.title() {
            title if alone(row) => title.to_owned(),
            title => format!("{title} ({})", row.account.shown_name()),
        };
        Ok(rows.iter().map(|row| (row.id.clone(), name(row))).collect())
    }

    /// Gives the number that it has in the chat.
    pub(crate) fn emit(&mut self, core: &Core, member: &str, body: &Body) -> Option<i64> {
        self.emit_with(core, member, body, None)
    }

    fn emit_with(&mut self, core: &Core, member: &str, body: &Body, with: Option<With>) -> Option<i64> {
        let Ok(Some(row)) = self.store.member(member) else { return None };
        if let Body::Tool { title, failed: false, .. } = body {
            self.note_reading(core.home(), member, &row.chat, title);
        }
        let mut events = self.store.keep_events(&row.chat, Some(member), std::slice::from_ref(body), with);
        let event = events.remove(0);
        let seq = event.seq;
        core.send(Push::Event { event });
        if self.store.owes() > 0 {
            self.see_the_room(core);
        }
        // With a question the chat has something new for the person, and with an answer it has not. Nothing else may be told of it for hours.
        if matches!(body, Body::Ask { .. } | Body::AskDone { .. })
            && let Ok(chat) = self.chat(&row.chat)
        {
            core.send(Push::Chat { chat });
        }
        Some(seq)
    }

    /// Writes down what is on the page and not finished, or that there is nothing any more.
    fn note(&mut self, id: &str) {
        let Some(now) = self.live.get_mut(id) else { return };
        now.noting = false;
        let draft = Draft { text: now.text.clone(), tool: now.tool.clone() };
        let is_empty = draft == Draft::default();
        if is_empty && !std::mem::take(&mut now.noted) {
            return;
        }
        now.noted = !is_empty;
        // On a full disk there is nothing to be done about it.
        let _ = self.store.write(|to| if is_empty { to.drop_draft(id) } else { to.keep_draft(id, &draft) });
    }
}

#[cfg(test)]
mod tests {
    use super::{Core, Paths, noted_after, thin_out, title_of};

    #[tokio::test]
    async fn of_many_who_are_allowed_for_good_at_the_same_moment_nobody_is_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        std::thread::scope(|scope| {
            for press in 0..8 {
                let core = &core;
                scope
                    .spawn(move || (0..10).for_each(|n| core.add_to_the_allowed(format!("tool-{press}-{n}")).unwrap()));
            }
        });
        assert_eq!(core.allowed_for_good().len(), 80);
    }

    #[test]
    fn a_very_long_answer_is_not_written_down_a_hundred_times() {
        // As quickly as a program has said it.
        const IN_A_SECOND: u64 = 35_000;
        let (mut long, mut written) = (0, 0);
        while long < 5_000_000 {
            long += (noted_after(long).as_secs() * IN_A_SECOND) as usize;
            written += long;
        }
        assert!(written < 4 * long, "{} MB for one of {} MB", written / 1_000_000, long / 1_000_000);
        assert_eq!(noted_after(20_000).as_secs(), 2, "and a usual one as often as ever");
    }

    #[test]
    fn the_peak_of_a_limit_stays_in_its_picture() {
        let points: Vec<(i64, f64)> =
            (0..5000).map(|n| (n, if n == 3217 { 93.0 } else { f64::from(n as u32 % 40) })).collect();
        let left = thin_out(&points, 400);
        assert!(left.len() <= 401 && left.contains(&(3217, 93.0)), "{}", left.len());
        assert_eq!(left.last(), points.last());
        assert!(left.is_sorted_by_key(|(at, _)| *at));
        assert_eq!(thin_out(&points[..3], 400), points[..3]);
        assert!(thin_out(&[], 400).is_empty());
    }

    #[test]
    fn a_chat_is_named_by_whole_words() {
        for (text, title) in [
            ("Почини вход", "Почини вход"),
            ("  Почини вход \n и проверь", "Почини вход"),
            (
                "Допиши в конец файла notes.md одну строку: своё имя (Claude или Antigravity) и слово готово",
                "Допиши в конец файла notes.md одну строку: своё имя (Claude…",
            ),
        ] {
            assert_eq!(title_of(text), title);
        }
        assert_eq!(title_of(&"я".repeat(100)).chars().count(), 61, "one endless word is cut all the same");
    }
}

/// What a member does step by step is done here by the test, so it can choose the moment between two of them.
#[cfg(test)]
pub(crate) mod steps {
    use super::*;

    pub(crate) fn chat_of(dir: &tempfile::TempDir, accounts: &[&str]) -> (Arc<Core>, Chat) {
        gorynych_stand_in::install();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let project = core.add_project(dir.path().to_str().unwrap()).unwrap().id;
        let member = |account: &&str| NewMember {
            account_id: account.to_string(),
            model: None,
            effort: None,
            mode: Mode::default(),
            role: None,
        };
        let members: Vec<NewMember> = accounts.iter().map(member).collect();
        let chat = core.create_chat(&project, &members, None).unwrap();
        (core, chat)
    }

    #[tokio::test]
    async fn the_mac_is_kept_awake_until_the_last_answer_is_over_and_no_longer() {
        let dir = tempfile::tempdir().unwrap();
        let (core, chat) = chat_of(&dir, &["claude/own", "codex/own"]);
        let [first, second] = [0, 1].map(|place| chat.members[place].id.as_str());
        let is_awake = || core.lock().awake.is_somebody_at_work();
        assert!(!is_awake());
        for id in [first, second] {
            assert!(core.begin(id, 0, None, MemberState::Working));
        }
        core.finish(first, TurnStatus::Done, None, None, None);
        assert!(is_awake(), "the other one still writes");
        core.finish(second, TurnStatus::Failed, None, None, None);
        assert!(!is_awake(), "nobody works, and the battery would be empty by the evening");
    }

    /// The phone stands in the hand of the person, who would have to go to the Mac for another one.
    #[tokio::test]
    async fn a_code_that_has_let_nobody_in_is_still_good() {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        core.add_link("code", store::seconds() + 60, None).unwrap();
        let disk = rusqlite::Connection::open(dir.path().join("data/gorynych.db")).unwrap();
        let full = "CREATE TRIGGER full BEFORE INSERT ON device BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        disk.execute_batch(full).unwrap();
        core.connect_device("code", "iPhone", "token").unwrap_err();
        disk.execute_batch("DROP TRIGGER full").unwrap();
        let (id, _) =
            core.connect_device("code", "iPhone", "token").unwrap().expect("the code was used up for nothing");
        assert_eq!(core.devices(&id).unwrap().len(), 1);
        assert!(core.connect_device("code", "iPhone", "other").unwrap().is_none(), "it lets one in and not two");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn nobody_begins_with_a_message_that_the_person_has_gone_back_from_a_moment_ago() {
        let dir = tempfile::tempdir().unwrap();
        let (core, chat) = chat_of(&dir, &["claude/own"]);
        let id = &chat.members[0].id;
        let mut heard = core.subscribe(None).unwrap().1;
        let mut answered = async || {
            let ends = |push: &Push| matches!(push, Push::Event { event } if matches!(event.body, Body::Turn { .. }));
            while !ends(&tokio::time::timeout(Duration::from_secs(15), heard.recv()).await.unwrap().unwrap()) {}
        };
        let Said::Seq(first) = core.say(&chat.id, "раз", std::slice::from_ref(id)).unwrap() else { panic!() };
        answered().await;
        let (text, to) = ("два".into(), vec![id.clone()]);
        let other = NewMessage { key: "other".into(), text, to, instead: Some(first), ..NewMessage::default() };
        core.say_there(&chat.id, &other).await.unwrap();
        answered().await;
        let before = core.events(&chat.id, None, 100).unwrap().0;
        // It had read the first one, and comes to begin with it only now.
        assert!(!core.begin(id, first, None, MemberState::Working), "it answers what is not in the chat any more");
        assert!(!core.lock().awake.is_somebody_at_work());
        assert_eq!(core.events(&chat.id, None, 100).unwrap().0, before);
    }
}

#[cfg(test)]
mod names {
    use super::*;

    #[test]
    fn an_app_with_the_first_name_tries_this_one_with_a_folder_of_its_own() {
        let given = |all: &[(&str, &str)]| {
            given_data(|name| all.iter().find(|(known, _)| *known == name).map(|(_, folder)| folder.into()))
        };
        assert_eq!(given(&[("FUGUE_DATA", "/try")]), Some("/try".into()));
        assert_eq!(given(&[("FUGUE_DATA", "/try"), ("GORYNYCH_DATA", "/own")]), Some("/own".into()));
        assert_eq!(given(&[("SHTAB_DATA", "/try")]), None);
    }

    #[test]
    fn whoever_has_the_app_since_its_first_name_keeps_everything_where_it_is() {
        let all = tempfile::tempdir().unwrap();
        assert_eq!(folder_in(all.path()), all.path().join("Gorynych"));
        let before = all.path().join("Shtab");
        std::fs::create_dir(&before).unwrap();
        assert_eq!((folder_in(all.path()), store_in(&before)), (before.clone(), before.join("gorynych.db")));
        std::fs::write(before.join("shtab.db"), "").unwrap();
        assert_eq!(store_in(&before), before.join("shtab.db"));
        std::fs::create_dir(all.path().join("Gorynych")).unwrap();
        assert_eq!(folder_in(all.path()), all.path().join("Gorynych"));
    }
}

/// What belongs together is done under one taking of the lock. Between two of them somebody else may look, on a busy Mac above all.
#[cfg(test)]
mod one_lock {
    use super::*;

    /// A chat with one member, and the number of a message that waits for it.
    fn with_a_message(data: &Path) -> (Arc<Core>, i64) {
        let core = Core::open(&Paths::new(data.to_owned())).unwrap();
        let inner = core.lock();
        inner.store.write(|to| to.add_project("p", "сайт", "/tmp/x")).unwrap();
        inner.store.write(|to| to.add_chat("c", "p", "Шапка", None)).unwrap();
        let account = AccountRef::parse("claude/own").unwrap();
        inner.store.write(|to| to.add_member("m", "c", &account, None, Mode::Ask, 0)).unwrap();
        let (text, to) = ("привет".into(), vec!["m".into()]);
        let said = Body::User { text, to, files: Vec::new(), repeated: false, offered: false };
        let seq = inner.store.write(|to| to.add_event("c", None, &said)).unwrap().seq;
        drop(inner);
        (core, seq)
    }

    /// How often the lock is taken for it.
    fn taken(core: &Core, act: impl FnOnce()) -> u64 {
        let before = core.taken.load(Ordering::Relaxed);
        act();
        core.taken.load(Ordering::Relaxed) - before
    }

    #[tokio::test]
    async fn a_member_that_has_taken_a_message_is_at_work_from_that_moment_on() {
        let dir = tempfile::tempdir().unwrap();
        let (core, seq) = with_a_message(dir.path());
        let member = || core.chat("c").unwrap().members.remove(0);
        assert_eq!((member().queued, member().state), (1, MemberState::Idle));
        let taken = taken(&core, || assert!(core.begin("m", seq, None, MemberState::Working)));
        assert_eq!(taken, 1, "whoever looks in between sees nobody at work and nothing that waits");
        assert_eq!((member().queued, member().state), (0, MemberState::Working));
    }

    #[tokio::test]
    async fn whoever_searches_leaves_the_lock_to_the_others() {
        let dir = tempfile::tempdir().unwrap();
        let (core, _) = with_a_message(dir.path());
        let mut found = Vec::new();
        let taken =
            taken(&core, || found.extend([core.find("привет").unwrap(), core.find_in_chat("c", "привет").unwrap()]));
        assert_eq!(found.iter().map(|found| found.hits.len()).collect::<Vec<_>>(), [1, 1]);
        assert_eq!(taken, 0);
    }

    #[tokio::test]
    async fn the_picture_of_everything_stays_while_words_are_being_written() {
        let dir = tempfile::tempdir().unwrap();
        let (core, _) = with_a_message(dir.path());
        // Whoever looks at a chat anew gives it another number.
        let rev = || core.state().unwrap().chats[0].rev;
        let before = rev();
        let (chat_id, member_id, text) = ("c".to_owned(), "m".to_owned(), "при".to_owned());
        core.send(Push::Live { chat_id: chat_id.clone(), member_id: member_id.clone(), block: 0, at: 0, text });
        core.send(Push::LiveTool { chat_id, member_id, tool: None });
        assert_eq!(rev(), before);
        core.send(Push::ChatGone { id: "another".into() });
        assert_ne!(rev(), before, "whatever else is told may have changed it");
    }
}
