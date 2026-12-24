//! Files on this Mac that a chat speaks of, to be looked at in a page, also in one that is far away. The page asks with the
//! path that it was told, and every request is decided anew, on the file that was really opened:
//!
//! - it was named in this chat, by an agent or by the person, or it belongs to the project, to the working copy or to a
//!   folder that the person has connected to the project;
//! - no link leads out of there;
//! - keys and logins are never given out, wherever they lie and whoever has named them;
//! - about anything else nothing is said, not even whether it is there.
//!
//! How a path is written between words is known to `names.rs` alone, and foreign files are drawn by `drawer.rs`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{File, Metadata};
use std::io::{ErrorKind, Read as _};
use std::os::unix::fs::{FileTypeExt as _, MetadataExt as _, OpenOptionsExt as _};
use std::panic::AssertUnwindSafe;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tokio::task::JoinSet;
use unicode_normalization::UnicodeNormalization as _;

use crate::core::Core;
use crate::drawer::Drawer;
use crate::ground::Ground;
use crate::kinds::{self, Kind};
use crate::model::Body;
use crate::names::{self, Place, Reading};
use crate::risk;
use crate::word;

/// Why a file is not shown. The page has a sign and a way out for each.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Why {
    /// Nobody has named it here, and it does not belong to the project.
    NotNamed,
    /// It is not there, or a link leads out of where this chat may look.
    Gone,
    /// Keys and logins.
    Secret,
    /// macOS does not let the app in there.
    Closed,
    /// macOS asks at this moment whether it may, on the screen of the Mac.
    Asks,
    /// It needs a password.
    Locked,
    Broken,
    TooMuch,
    TooLong,
    /// This Mac cannot draw, or it is of a kind that nobody can.
    NotDrawn,
}

impl Why {
    pub fn code(self) -> String {
        serde_json::to_value(self).ok().and_then(|code| code.as_str().map(str::to_owned)).unwrap_or_default()
    }
}

impl std::fmt::Display for Why {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(match self {
            Self::NotNamed => word!(
                "Этот файл здесь никто не называл, и к проекту чата он не относится",
                "Nobody has named this file here, and it does not belong to the project of the chat"
            ),
            Self::Gone => word!(
                "Этого файла нет на месте. Его могли удалить, переименовать или перенести",
                "This file is not there. It may have been deleted, renamed or moved"
            ),
            Self::Secret => word!(
                "Здесь могут лежать ключи или пароли, поэтому Горыныч этот файл не показывает, кто бы его ни назвал",
                "There may be keys or passwords in it, so Gorynych does not show this file, whoever has named it"
            ),
            Self::Closed => word!(
                "macOS не пускает Горыныча в эту папку. Разреши на Mac: Системные настройки, Конфиденциальность и безопасность, Файлы и папки, Горыныч",
                "macOS does not let Gorynych into this folder. Allow it on the Mac: System Settings, Privacy & Security, Files & Folders, Gorynych"
            ),
            Self::Asks => word!(
                "На экране Mac сейчас вопрос macOS: можно ли Горынычу смотреть в эту папку. Ответь там, и файл откроется здесь сам",
                "macOS is asking on the screen of the Mac whether Gorynych may look into this folder. Answer there, and the file opens here by itself"
            ),
            Self::Locked => {
                word!("Файл защищён паролем, здесь его не открыть", "The file is protected with a password and cannot be opened here")
            }
            Self::Broken => word!(
                "Файл не читается. Он повреждён, или его ещё пишут",
                "The file cannot be read. It is damaged, or somebody is still writing it"
            ),
            Self::TooMuch => word!(
                "Этот файл слишком велик, чтобы показать его здесь",
                "This file is too large to be shown here"
            ),
            Self::TooLong => word!(
                "Mac рисовал этот файл слишком долго и бросил",
                "The Mac took too long to draw this file and gave up"
            ),
            Self::NotDrawn => word!("Такой файл Горыныч показать не умеет", "Gorynych cannot show a file like this"),
        })
    }
}

impl std::error::Error for Why {}

/// A file as it is named in the words of a chat.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    /// Letter by letter as it stands there.
    pub said: String,
    /// The whole of it. With this a page asks for the file.
    pub path: String,
    pub name: String,
    pub kind: Kind,
    /// The line that is meant, of a text.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed: Option<String>,
    /// Why it cannot be opened, as far as that is known already.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub but: Option<Why>,
}

/// What a page has to know before it shows a file.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sight {
    pub path: String,
    pub name: String,
    pub kind: Kind,
    pub size: u64,
    pub changed: String,
    /// Another one as soon as the file is another one.
    pub version: String,
    /// Of every page, in points.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sizes: Option<Vec<[f64; 2]>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture: Option<Look>,
    /// It is there and may be opened, and still cannot be shown.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub but: Option<Why>,
}

/// Of a picture.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    pub width: u32,
    pub height: u32,
    /// Every browser shows it as it is, and it is small enough to be sent like this.
    #[serde(default)]
    pub plain: bool,
}

/// The text of a file.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Words {
    pub text: String,
    /// There is more of it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub cut: bool,
}

/// To be handed over as it is.
pub struct Whole {
    pub file: File,
    pub name: String,
    pub size: u64,
    /// Only of what a browser shows by itself without running anything of it.
    pub media: Option<&'static str>,
}

/// An open file, after everything has been checked.
struct Open {
    file: File,
    about: Metadata,
    kind: Kind,
    name: String,
    /// After all links.
    real: PathBuf,
}

/// How long somebody who is far away waits for a question that stands on the Mac, before that is said.
const PATIENCE: Duration = Duration::from_millis(1500);
const LONGEST_TEXT: u64 = 1_500_000;
/// A phone would load it for long, or have no memory for it.
const LARGEST_PLAIN: u64 = 6_000_000;
const LARGEST_DRAWING: u64 = 10_000_000;
const WIDEST_PLAIN: u32 = 4096;
/// Drawn in few sizes, so that two devices ask for the same drawing.
const WIDTHS: [u32; 5] = [480, 900, 1400, 2100, 3000];
/// What is known of names in one chat. The answer to more than this is looked up again.
const MOST_KNOWN: usize = 4000;

/// What was found out about one chat and is asked again and again. What was said once stays said.
#[derive(Default)]
struct Known {
    /// Paths that somebody has named there.
    named: HashSet<PathBuf>,
    /// Those that agents have made or changed, as far as the events were read.
    written: Arc<HashSet<PathBuf>>,
    read: i64,
}

#[derive(Default)]
struct Asked(Mutex<HashSet<PathBuf>>);

impl Asked {
    fn waits(&self) -> MutexGuard<'_, HashSet<PathBuf>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub(crate) struct Desk {
    drawer: Drawer,
    chats: Mutex<HashMap<String, Known>>,
    /// Places in which a call into macOS waits for the person.
    asked: Arc<Asked>,
}

impl Desk {
    pub fn new(data: &Path) -> Self {
        Self { drawer: Drawer::new(data), chats: Mutex::default(), asked: Arc::default() }
    }

    fn known<T>(&self, chat: &str, act: impl FnOnce(&mut Known) -> T) -> T {
        let mut chats = self.chats.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        act(chats.entry(chat.to_owned()).or_default())
    }

    fn know(&self, chat: &str, paths: impl Iterator<Item = PathBuf>) {
        self.known(chat, |known| {
            let room = MOST_KNOWN.saturating_sub(known.named.len());
            known.named.extend(paths.take(room));
        });
    }

    /// The chat is erased.
    pub fn forget(&self, chat: &str) {
        self.chats.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).remove(chat);
    }
}

/// What one chat may look at.
#[derive(Clone, Debug)]
struct Reach {
    chat: String,
    ground: Ground,
    data: PathBuf,
}

/// Without `.` and `..`, by the letter.
fn plain(path: &Path) -> PathBuf {
    let mut plain = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => _ = plain.pop(),
            Component::CurDir => {}
            part => plain.push(part),
        }
    }
    plain
}

impl Reach {
    /// Everything that a path in the words may mean, the likeliest first.
    fn whole(&self, path: &str) -> Vec<PathBuf> {
        let Ground { home, folders, .. } = &self.ground;
        if let Some(rest) = path.strip_prefix("~/") {
            return vec![plain(&home.join(rest))];
        }
        if path.starts_with('/') {
            return vec![plain(Path::new(path))];
        }
        folders.iter().map(|folder| plain(&folder.join(path))).collect()
    }

    /// The data of the app itself: every chat, and the logins of the programs. Only the files that were sent in this very chat
    /// may be looked at.
    fn is_ours(&self, real: &Path) -> bool {
        real.starts_with(&self.data) && crate::files::chat_of(&self.data, real).as_deref() != Some(&self.chat)
    }
}

/// Where something may stand between us and the file: macOS asks about each of these by itself, and a drive can sleep.
fn area(path: &Path, home: &Path) -> PathBuf {
    let (root, depth) = if path.starts_with(home) { (home.components().count(), 1) } else { (1, 2) };
    path.components().take(root + depth).collect()
}

const SECRET_FOLDERS: &[&str] = &[".aws", ".azure", ".gnupg", ".kube", ".password-store", ".ssh"];

/// Below `Library`. The files of browsers, letters and messages: an agent has no business there, and neither has a phone.
const PRIVATE_PLACES: &[&str] = &[
    "/.config/gcloud/",
    "/library/accounts/",
    "/library/application support/1password/",
    "/library/application support/arc/",
    "/library/application support/bitwarden/",
    "/library/application support/bravesoftware/",
    "/library/application support/com.apple.tcc/",
    "/library/application support/com.operasoftware.opera/",
    "/library/application support/firefox/",
    "/library/application support/google/",
    "/library/application support/microsoft edge/",
    "/library/application support/vivaldi/",
    "/library/calendars/",
    "/library/containers/com.apple.safari/",
    "/library/cookies/",
    "/library/identityservices/",
    "/library/keychains/",
    "/library/mail/",
    "/library/messages/",
    "/library/safari/",
];

const SECRET_NAMES: &[&str] = &[
    ".bash_history",
    ".claude.json",
    ".envrc",
    ".git-credentials",
    ".htpasswd",
    ".my.cnf",
    ".netrc",
    ".npmrc",
    ".pgpass",
    ".pypirc",
    ".vault-token",
    ".zsh_history",
    "application_default_credentials.json",
    "credentials",
    "credentials.json",
    "credentials.tfrc.json",
    "cookies.sqlite",
    "key4.db",
    "login data",
    "logins.json",
    "master.key",
    "token.json",
];

const SECRET_ENDS: &[&str] = &[
    "asc",
    "gpg",
    "jks",
    "kdb",
    "kdbx",
    "keychain",
    "keychain-db",
    "keystore",
    "mobileprovision",
    "ovpn",
    "p12",
    "p8",
    "pem",
    "pfx",
    "ppk",
];

/// Keys and logins, by where they lie and how they are called. Stricter than what a command is asked about (`risk.rs`): here
/// a file is shown on a phone, there it is only named.
pub fn is_secret(path: &Path) -> bool {
    let whole: String = path.to_string_lossy().nfc().collect::<String>().to_lowercase();
    let name = whole.rsplit('/').next().unwrap_or_default();
    // `.env.example` is there to be read.
    let is_environment = name == ".env"
        || name.strip_prefix(".env.").is_some_and(|end| !["dist", "example", "sample", "template"].contains(&end));
    let is_kept = ["client_secret", "secrets", ".secrets", "service-account", "service_account"];
    let is_data = ["env", "ini", "json", "toml", "txt", "yaml", "yml", ""].contains(&kinds::end_of(name).as_str());
    let is_of_a_service = is_data && is_kept.iter().any(|start| name.starts_with(start)) && !name.contains("example");
    risk::is_secret_place(&whole)
        || is_environment
        || is_of_a_service
        || SECRET_NAMES.contains(&name)
        || SECRET_ENDS.contains(&kinds::end_of(name).as_str())
        || whole.split('/').any(|folder| SECRET_FOLDERS.contains(&folder))
        || PRIVATE_PLACES.iter().any(|place| whole.contains(place))
}

/// By what stands in it: a key may be called `notes.txt`.
fn holds_a_key(first: &[u8]) -> bool {
    let text = String::from_utf8_lossy(first);
    text.contains("-----BEGIN ") && text.contains("PRIVATE KEY")
}

fn why(problem: &std::io::Error) -> Why {
    if problem.kind() == ErrorKind::PermissionDenied || problem.raw_os_error() == Some(libc::EPERM) {
        Why::Closed
    } else {
        Why::Gone
    }
}

fn is_same(one: &Metadata, other: &Metadata) -> bool {
    (one.dev(), one.ino()) == (other.dev(), other.ino())
}

impl Reach {
    /// Opens first and asks then: between a look and a second one somebody could put another file there.
    /// `is_named`: this very path stands in the words of the chat, so a link may lead from it wherever it leads.
    fn open(&self, path: &Path, is_named: bool) -> Result<Open, Why> {
        if is_secret(path) {
            return Err(Why::Secret);
        }
        // Without waiting for the other end, if somebody has made it a pipe.
        let opened = File::options().read(true).custom_flags(libc::O_NONBLOCK).open(path);
        let mut file = opened.map_err(|problem| why(&problem))?;
        let about = file.metadata().map_err(|problem| why(&problem))?;
        let real = path.canonicalize().map_err(|problem| why(&problem))?;
        // The file that is open, and not one that has taken its place meanwhile.
        let is_it = real.symlink_metadata().is_ok_and(|found| is_same(&found, &about));
        let may = is_it && !self.is_ours(&real) && (is_named || self.ground.really_holds(&real));
        if !may {
            return Err(Why::Gone);
        }
        // A harmless name may lead to a key.
        if is_secret(&real) {
            return Err(Why::Secret);
        }
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let kind = about.file_type();
        if kind.is_fifo() || kind.is_socket() || kind.is_block_device() || kind.is_char_device() || kind.is_dir() {
            return Err(Why::NotDrawn);
        }
        let first = beginning(&mut file).map_err(|problem| why(&problem))?;
        if holds_a_key(&first) || kinds::end_of(&name) == "key" && !first.starts_with(b"PK") {
            return Err(Why::Secret);
        }
        let by_name = kinds::by_name(&name);
        let kind = match (kinds::by_bytes(&first), by_name) {
            (Some(kind), _) => kind,
            // Nothing in it says that it is what it is called.
            (None, Kind::Pdf) => Kind::Other,
            (None, Kind::Other) if about.len() == 0 || kinds::is_text(&first) => Kind::Text,
            // `.ts` is a language, and in a film it is a part of one.
            (None, Kind::Code | Kind::Text | Kind::Markdown | Kind::Page) if !kinds::is_text(&first) => Kind::Other,
            (None, kind) => kind,
        };
        Ok(Open { file, about, kind, name, real })
    }
}

/// The first bytes. The file stands at its beginning again afterwards.
fn beginning(file: &mut File) -> std::io::Result<Vec<u8>> {
    let mut first = Vec::new();
    file.take(8192).read_to_end(&mut first)?;
    std::io::Seek::rewind(file)?;
    Ok(first)
}

fn version_of(real: &Metadata) -> String {
    let said = format!("{} {} {} {} {}", real.dev(), real.ino(), real.len(), real.mtime(), real.mtime_nsec());
    Sha256::digest(said.as_bytes()).iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

fn moment(about: &Metadata) -> String {
    let at =
        about.modified().ok().and_then(|at| jiff::Timestamp::try_from(at).ok()).unwrap_or(jiff::Timestamp::UNIX_EPOCH);
    at.round(jiff::Unit::Second).unwrap_or(at).to_string()
}

/// Old Russian texts were written in another alphabet, and tables that Excel has saved still are.
fn decoded(bytes: &[u8]) -> String {
    match bytes {
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        [0xff, 0xfe, rest @ ..] => sixteen(rest, u16::from_le_bytes),
        [0xfe, 0xff, rest @ ..] => sixteen(rest, u16::from_be_bytes),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.into(),
            // Cut in the middle of a letter.
            Err(problem) if problem.error_len().is_none() => {
                String::from_utf8_lossy(&bytes[..problem.valid_up_to()]).into()
            }
            Err(_) => cyrillic(bytes),
        },
    }
}

fn sixteen(bytes: &[u8], read: fn([u8; 2]) -> u16) -> String {
    let units: Vec<u16> = bytes.as_chunks().0.iter().map(|pair| read(*pair)).collect();
    String::from_utf16_lossy(&units)
}

/// Windows-1251, if most of what is no plain letter would be a Russian one. Otherwise what is broken stays broken.
fn cyrillic(bytes: &[u8]) -> String {
    const REST: &str = "ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u{98}™љ›њќћџ\u{a0}ЎўЈ¤Ґ¦§Ё©Є«¬\u{ad}®Ї°±Ііґµ¶·ё№є»јЅѕї";
    let odd = bytes.iter().filter(|byte| **byte >= 0x80).count();
    let letters = bytes.iter().filter(|byte| **byte >= 0xc0 || [0xa8, 0xb8].contains(*byte)).count();
    if letters * 10 < odd * 7 {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let rest: Vec<char> = REST.chars().collect();
    let letter = |byte: &u8| match *byte {
        plain @ ..0x80 => char::from(plain),
        rare @ 0x80..0xc0 => rest[usize::from(rare - 0x80)],
        letter => char::from_u32(0x410 + u32::from(letter - 0xc0)).unwrap_or('?'),
    };
    bytes.iter().map(letter).collect()
}

/// What an edit is called, in both languages.
const WRITES: [&str; 4] = ["Правка", "Новый файл", "Edit", "New file"];

/// What is there under a path.
enum There {
    File(Metadata),
    /// It is not told whether there is anything.
    No(Why),
}

fn look(reach: &Reach, path: &Path) -> There {
    if is_secret(path) {
        return There::No(Why::Secret);
    }
    let about = match std::fs::metadata(path) {
        Ok(about) => about,
        Err(problem) => return There::No(why(&problem)),
    };
    match path.canonicalize() {
        Ok(real) if is_secret(&real) => There::No(Why::Secret),
        Ok(real) if reach.is_ours(&real) => There::No(Why::Gone),
        Ok(_) if about.is_file() => There::File(about),
        Ok(_) => There::No(Why::Gone),
        Err(problem) => There::No(why(&problem)),
    }
}

/// Goes through the places of one text, and tells which files are named there, and where. `written` are those that were made
/// here and may have gone since then.
fn found(reach: &Reach, places: &[Place], written: &HashSet<PathBuf>) -> Found {
    let mut papers: Found = Vec::new();
    let mut taken = 0;
    for place in places {
        // It is a part of a longer name.
        if place.at < taken {
            continue;
        }
        let paper = place.readings.iter().find_map(|reading| read(reach, reading));
        // Nothing of it is there. The shortest reading is the likeliest.
        let gone = || place.readings.iter().rev().find_map(|reading| missing(reach, reading, written));
        if let Some(paper) = paper.or_else(gone) {
            taken = place.at + paper.said.len();
            if !papers.iter().any(|(_, known)| known.said == paper.said) {
                papers.push((place.at, paper));
            }
        }
    }
    papers
}

fn paper(reading: &Reading, path: &Path, about: Option<&Metadata>, but: Option<Why>) -> Paper {
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    Paper {
        said: reading.said.clone(),
        path: path.to_string_lossy().into_owned(),
        kind: kinds::by_name(&name),
        name,
        line: reading.line,
        size: about.map(Metadata::len),
        changed: about.map(moment),
        but,
    }
}

fn read(reach: &Reach, reading: &Reading) -> Option<Paper> {
    reach.whole(&reading.path).into_iter().find_map(|path| match look(reach, &path) {
        There::File(about) => Some(paper(reading, &path, Some(&about), None)),
        There::No(Why::Closed) => Some(paper(reading, &path, None, Some(Why::Closed))),
        There::No(_) => None,
    })
}

fn missing(reach: &Reach, reading: &Reading, written: &HashSet<PathBuf>) -> Option<Paper> {
    reach.whole(&reading.path).into_iter().find_map(|path| {
        let but = if is_secret(&path) {
            Why::Secret
        } else if written.contains(&path) {
            Why::Gone
        } else {
            return None;
        };
        Some(paper(reading, &path, None, Some(but)))
    })
}

/// The places in which something can be named by whoever has said it.
fn places(body: &Body) -> Vec<Place> {
    match body {
        Body::Answer { text } | Body::Note { text } | Body::Relay { text, .. } => names::in_answer(text),
        Body::User { text, .. } => names::in_words(text),
        Body::Ask { title, detail, .. } => [names::in_words(title), names::in_words(detail)].concat(),
        Body::Tool { name, title, detail, .. } => {
            let mut all = names::in_words(title);
            if WRITES.contains(&name.as_str()) || ["Чтение", "Read"].contains(&name.as_str()) {
                all.extend(names::whole(title));
                all.extend(title.split(", ").filter_map(names::whole));
            }
            all.extend(detail.as_deref().map(names::in_words).unwrap_or_default());
            all
        }
        Body::AskDone { .. } | Body::Turn { .. } => Vec::new(),
    }
}

impl Core {
    fn reach(&self, chat: &str) -> Result<Reach> {
        Ok(Reach { chat: chat.to_owned(), ground: self.ground_of_chat(chat)?, data: self.data().to_owned() })
    }

    /// Runs what asks macOS for a file. `None` when it does not answer: then a question of macOS stands on the screen of the
    /// Mac, or a drive is asleep. The call goes on waiting, and until it is over nobody else begins to wait there.
    async fn patiently<T: Send + 'static>(&self, area: PathBuf, act: impl FnOnce() -> T + Send + 'static) -> Option<T> {
        let asked = self.desk().asked.clone();
        if asked.waits().contains(&area) {
            return None;
        }
        let (tell, mut told) = tokio::sync::oneshot::channel();
        let (there, place) = (asked.clone(), area.clone());
        tokio::task::spawn_blocking(move || {
            // Whatever has gone wrong in there, the place is free again afterwards.
            let done = std::panic::catch_unwind(AssertUnwindSafe(act));
            // Under the lock: whoever gives up looks there whether it was too early.
            let mut waits = there.waits();
            if let Ok(done) = done {
                let _ = tell.send(done);
            }
            waits.remove(&place);
        });
        if let Ok(done) = tokio::time::timeout(PATIENCE, &mut told).await {
            return done.ok();
        }
        let mut waits = asked.waits();
        let late = told.try_recv().ok();
        if late.is_none() {
            waits.insert(area);
        }
        late
    }

    /// The files that are named in these events, by the number of the event: those that are there, those that were made here
    /// and are gone, and those that are never shown. Everything else stays a word.
    pub async fn papers(self: &Arc<Self>, chat: &str, seqs: &[i64]) -> Result<BTreeMap<i64, Vec<Paper>>> {
        const MOST: usize = 200;
        let reach = Arc::new(self.reach(chat)?);
        let events = self.lock().store.these(chat, &seqs[..seqs.len().min(MOST)])?;
        let written = self.written(&reach)?;
        // Each place that macOS may ask about is waited for by itself, or one question would hold up everything.
        let mut areas: BTreeMap<PathBuf, Vec<(i64, Place)>> = BTreeMap::new();
        for event in &events {
            for place in places(&event.body) {
                let first = place.readings.first().and_then(|reading| reach.whole(&reading.path).into_iter().next());
                let area = first.map(|path| area(&path, &reach.ground.home)).unwrap_or_default();
                areas.entry(area).or_default().push((event.seq, place));
            }
        }
        let mut looks = JoinSet::new();
        for (area, places) in areas {
            let (core, reach, written, places) = (self.clone(), reach.clone(), written.clone(), Arc::new(places));
            looks.spawn(async move {
                let look = {
                    let (reach, places) = (reach.clone(), places.clone());
                    move || by_event(&places, |places| found(&reach, places, &written))
                };
                // Whoever presses one that nobody can tell about is told what stands on the screen of the Mac.
                core.patiently(area, look).await.unwrap_or_else(|| by_event(&places, |places| unasked(&reach, places)))
            });
        }
        let mut papers: BTreeMap<i64, Found> = events.iter().map(|event| (event.seq, Vec::new())).collect();
        while let Some(look) = looks.join_next().await {
            for (seq, found) in look? {
                papers.entry(seq).or_default().extend(found);
            }
        }
        // As they stand in the words, whoever was the first to answer.
        let in_order = |mut found: Found| {
            found.sort_by_key(|(at, _)| *at);
            found.into_iter().map(|(_, paper)| paper).collect::<Vec<_>>()
        };
        let papers: BTreeMap<i64, Vec<Paper>> = papers.into_iter().map(|(seq, found)| (seq, in_order(found))).collect();
        self.desk().know(chat, papers.values().flatten().map(|paper| PathBuf::from(&paper.path)));
        Ok(papers)
    }

    /// Files that agents have made or changed in this chat. Such a file was there, whatever has become of it.
    fn written(&self, reach: &Reach) -> Result<Arc<HashSet<PathBuf>>> {
        let (read, before) = self.desk().known(&reach.chat, |known| (known.read, known.written.clone()));
        let events = self.lock().store.edits(&reach.chat, read, &WRITES)?;
        let Some(last) = events.last().map(|event| event.seq) else { return Ok(before) };
        let titles = events.iter().filter_map(|event| match &event.body {
            Body::Tool { title, failed: false, .. } => Some(title),
            _ => None,
        });
        // One program names several files at once.
        let paths = titles.flat_map(|title| title.split(", ")).flat_map(|path| reach.whole(path));
        let written = Arc::new(before.iter().cloned().chain(paths).collect::<HashSet<_>>());
        self.desk().known(&reach.chat, |known| (known.read, known.written) = (last, written.clone()));
        Ok(written)
    }

    /// Whether somebody has named this very path in the chat.
    fn is_named(&self, path: &Path, reach: &Reach) -> Result<bool> {
        let chat = &reach.chat;
        if self.desk().known(chat, |known| known.named.contains(path)) {
            return Ok(true);
        }
        // The longest piece of its name that is written in the same way everywhere, with escapes or without. The disk may
        // write "й" with two letters where the words have one.
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let is_plain = |letter: char| letter.is_alphanumeric() || "._-".contains(letter);
        let piece = name.split(|letter: char| !is_plain(letter)).max_by_key(|piece| piece.len()).unwrap_or_default();
        let forms: HashSet<String> = [piece.to_owned(), piece.nfc().collect(), piece.nfd().collect()].into();
        let find = |words: &str| self.lock().store.with_words(chat, words);
        let mut events = Vec::new();
        for form in forms.iter().filter(|form| !form.is_empty()) {
            events.extend(find(form)?);
        }
        if events.is_empty() {
            // In a link its letters may be written as numbers.
            events = find("%")?;
        }
        let means = |reading: &Reading| reach.whole(&reading.path).iter().any(|whole| whole == path);
        let is_named =
            events.iter().flat_map(|event| places(&event.body)).any(|place| place.readings.iter().any(means));
        if is_named {
            self.desk().know(chat, [path.to_owned()].into_iter());
        }
        Ok(is_named)
    }

    /// Opens a file for a page, if this chat may look at it.
    async fn open_paper(&self, chat: &str, path: &str) -> Result<Open> {
        let reach = self.reach(chat)?;
        let asked = Path::new(path);
        let path = plain(asked);
        if !asked.is_absolute() || path.file_name().is_none() {
            return Err(Why::NotNamed.into());
        }
        let is_named = self.is_named(&path, &reach)?;
        // Nothing has been looked at so far, so nothing can be told about it.
        if !is_named && !reach.ground.holds(&path) {
            return Err(Why::NotNamed.into());
        }
        let area = area(&path, &reach.ground.home);
        let opened = self.patiently(area, move || reach.open(&path, is_named)).await;
        Ok(opened.unwrap_or(Err(Why::Asks))?)
    }

    /// What a page has to know before it shows a file.
    pub async fn paper(&self, chat: &str, path: &str) -> Result<Sight> {
        let Open { mut file, about, kind, name, .. } = self.open_paper(chat, path).await?;
        let version = version_of(&about);
        let mut sight = Sight {
            path: plain(Path::new(path)).to_string_lossy().into_owned(),
            kind,
            size: about.len(),
            changed: moment(&about),
            version: version.clone(),
            sizes: None,
            picture: None,
            but: None,
            name,
        };
        let drawer = &self.desk().drawer;
        let facts = match kind {
            Kind::Pdf => drawer.draw(&version, "pdf.json", &["pdf"], || Ok(file)).await.map(|said| {
                #[derive(Deserialize)]
                struct Facts {
                    sizes: Vec<[f64; 2]>,
                }
                sight.sizes = serde_json::from_slice::<Facts>(&said).ok().map(|facts| facts.sizes);
            }),
            // Every browser draws it by itself, and as a picture nothing in it can run.
            Kind::Picture if is_drawing(&sight.name) => {
                sight.picture = Some(extent_of_drawing(&mut file));
                if about.len() > LARGEST_DRAWING { Err(Why::TooMuch) } else { Ok(()) }
            }
            Kind::Picture => {
                let first = beginning(&mut file).unwrap_or_default();
                drawer.draw(&version, "picture.json", &["measure"], || Ok(file)).await.map(|said| {
                    let look = serde_json::from_slice::<Look>(&said).ok();
                    let fits =
                        |look: &Look| about.len() <= LARGEST_PLAIN && look.width.max(look.height) <= WIDEST_PLAIN;
                    let is_known = crate::files::media(&first).is_some();
                    sight.picture = look.map(|look| Look { plain: is_known && fits(&look), ..look });
                })
            }
            _ => Ok(()),
        };
        sight.but = facts.err();
        Ok(sight)
    }

    /// One page of it as a picture, or the whole of a picture, at least so many pixels wide.
    pub async fn draw_paper(&self, chat: &str, path: &str, page: u32, width: u32) -> Result<Vec<u8>> {
        let Open { file, about, kind, .. } = self.open_paper(chat, path).await?;
        let width = WIDTHS.into_iter().find(|step| *step >= width).unwrap_or(WIDTHS[WIDTHS.len() - 1]).to_string();
        let page = page.to_string();
        let (name, words) = match kind {
            Kind::Pdf => (format!("page-{page}-{width}"), vec!["page", &page, &width]),
            Kind::Picture => (format!("picture-{width}"), vec!["picture", &width]),
            _ => return Err(Why::NotDrawn.into()),
        };
        Ok(self.desk().drawer.draw(&version_of(&about), &name, &words, || Ok(file)).await?)
    }

    /// What is written in it.
    pub async fn paper_text(&self, chat: &str, path: &str) -> Result<Words> {
        let Open { mut file, about, .. } = self.open_paper(chat, path).await?;
        let read = move || -> Result<Words> {
            if !kinds::is_text(&beginning(&mut file)?) {
                return Err(Why::NotDrawn.into());
            }
            let mut bytes = Vec::new();
            file.take(LONGEST_TEXT).read_to_end(&mut bytes)?;
            Ok(Words { text: decoded(&bytes), cut: about.len() > LONGEST_TEXT })
        };
        tokio::task::spawn_blocking(read).await?
    }

    /// The file as it is: to be saved, or to be drawn by the browser when it can do no harm there.
    pub async fn whole_paper(&self, chat: &str, path: &str) -> Result<Whole> {
        let Open { mut file, about, name, kind, .. } = self.open_paper(chat, path).await?;
        let first = beginning(&mut file)?;
        let is_drawing = kind == Kind::Picture && is_drawing(&name);
        let media = if is_drawing { Some("image/svg+xml") } else { crate::files::media(&first) };
        Ok(Whole { file, name, size: about.len(), media })
    }
}

impl Core {
    /// Where it really lies, for the Finder, or for the program that it belongs to if `to_open`.
    pub async fn place_of_paper(&self, chat: &str, path: &str, to_open: bool) -> Result<PathBuf> {
        let Open { real, .. } = self.open_paper(chat, path).await?;
        if to_open && !opens_in_its_program(&real) {
            return Err(Why::NotDrawn.into());
        }
        Ok(real)
    }
}

/// The app asks this once more, right before it hands the file to macOS.
pub fn opens_in_its_program(file: &Path) -> bool {
    file.is_file() && kinds::opens_in_its_program(&file.file_name().unwrap_or_default().to_string_lossy())
}

fn is_drawing(name: &str) -> bool {
    kinds::end_of(name) == "svg"
}

/// How large an SVG wants to be. It may say nothing, and then any size is right.
fn extent_of_drawing(file: &mut File) -> Look {
    let head = beginning(file).map(|first| decoded(&first)).unwrap_or_default();
    let tag = head.find("<svg").map(|at| &head[at..]).unwrap_or_default();
    let tag = &tag[..tag.find('>').unwrap_or(tag.len())];
    let value = |name: &str| {
        let at = tag.find(&format!(" {name}="))? + name.len() + 2;
        let quote = tag[at..].chars().next().filter(|quote| "\"'".contains(*quote))?;
        tag[at + 1..].split(quote).next()
    };
    let number = |text: &str| -> Option<f64> {
        let end = text.find(|letter: char| !letter.is_ascii_digit() && letter != '.').unwrap_or(text.len());
        text[..end].parse().ok().filter(|number| (1.0..100_000.0).contains(number) && !text[end..].starts_with('%'))
    };
    let own = value("width").and_then(number).zip(value("height").and_then(number));
    let seen = value("viewBox").map(|seen| seen.split([' ', ',']).filter(|part| !part.is_empty()).collect::<Vec<_>>());
    let seen = seen.filter(|seen| seen.len() == 4).and_then(|seen| number(seen[2]).zip(number(seen[3])));
    let (width, height) = own.or(seen).unwrap_or((800.0, 600.0));
    Look { width: width.round() as u32, height: height.round() as u32, plain: true }
}

type Found = Vec<(usize, Paper)>;

/// The places of each event together, in their order.
fn by_event(places: &[(i64, Place)], look: impl Fn(&[Place]) -> Found) -> Vec<(i64, Found)> {
    let mut events: BTreeMap<i64, Vec<Place>> = BTreeMap::new();
    for (seq, place) in places {
        events.entry(*seq).or_default().push(place.clone());
    }
    events.into_iter().map(|(seq, places)| (seq, look(&places))).collect()
}

/// Nobody can tell yet whether they are there. Only those that say where they lie: any other word could be one.
fn unasked(reach: &Reach, places: &[Place]) -> Found {
    let papers = places.iter().filter_map(|place| {
        let reading = place.readings.last().filter(|reading| reading.path.starts_with(['/', '~']))?;
        let path = reach.whole(&reading.path).into_iter().next()?;
        let but = if is_secret(&path) { Why::Secret } else { Why::Asks };
        Some((place.at, paper(reading, &path, None, Some(but))))
    });
    papers.collect()
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use super::*;

    #[test]
    fn keys_and_logins_are_known_by_their_places_and_names() {
        for path in [
            "/Users/me/.ssh/config",
            "/Users/me/.SSH/config",
            "/Users/me/site/.env",
            "/Users/me/site/.env.production",
            "/Users/me/site/secrets.yaml",
            "/Users/me/site/server.pem",
            "/Users/me/Пароли.kdbx",
            "/Users/me/.codex/auth.json",
            "/Users/me/.claude/.credentials.json",
            "/Users/me/Library/Keychains/login.keychain-db",
            "/Users/me/Library/Application Support/Google/Chrome/Default/Login Data",
            "/Users/me/Library/Application Support/Gorynych/accounts/claude/x/a.json",
            "/Users/me/.config/gcloud/a.txt",
            "/Users/me/.zsh_history",
        ] {
            assert!(is_secret(Path::new(path)), "{path}");
        }
        for path in [
            "/Users/me/site/.env.example",
            "/Users/me/site/src/cookies/banner.tsx",
            "/Users/me/site/src/secrets.ts",
            "/Users/me/site/docs/keys.md",
            "/Users/me/Desktop/Доклад.key",
            "/Users/me/Library/Caches/shots/a.png",
            "/Users/me/tokens.json",
        ] {
            assert!(!is_secret(Path::new(path)), "{path}");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_question_of_macos_holds_nobody_up_and_only_one_waits_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&crate::core::Paths::new(dir.path().join("data"))).unwrap();
        let desktop = PathBuf::from("/Users/me/Desktop");
        let (answer, asked) = std::sync::mpsc::channel::<()>();
        let begun = std::time::Instant::now();
        let breaks = move || panic!("{:?}, and then the drive has gone", asked.recv());
        assert_eq!(core.patiently(desktop.clone(), breaks).await, None::<()>);
        assert!(begun.elapsed() < PATIENCE * 3);
        // The next ones hear it at once, and nobody else begins to wait there.
        let second = Arc::new(AtomicBool::new(false));
        let begins = second.clone();
        assert_eq!(core.patiently(desktop.clone(), move || begins.store(true, Ordering::SeqCst)).await, None);
        assert!(!second.load(Ordering::SeqCst), "it would wait as well");
        assert_eq!(core.patiently("/Users/me/Projects".into(), || 1).await, Some(1), "elsewhere everything goes on");
        // Somebody has answered on the Mac.
        answer.send(()).unwrap();
        let again = async {
            while core.patiently(desktop.clone(), || 2).await != Some(2) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), again).await.expect("it is still closed");
    }

    #[test]
    fn an_svg_says_how_large_it_wants_to_be() {
        let look = |text: &str| {
            let mut file = tempfile::tempfile().unwrap();
            std::io::Write::write_all(&mut file, text.as_bytes()).unwrap();
            std::io::Seek::rewind(&mut file).unwrap();
            let Look { width, height, .. } = extent_of_drawing(&mut file);
            (width, height)
        };
        assert_eq!(look("<svg width='24' height='12.4'>"), (24, 12));
        assert_eq!(look("<!-- a --><svg viewBox=\"0 0 300,150\" width=\"100%\" height=\"100%\">"), (300, 150));
        assert_eq!(look("<svg stroke-width=\"2\">"), (800, 600));
        assert_eq!(look("nothing"), (800, 600));
    }
}
