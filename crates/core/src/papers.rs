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
use base64::Engine as _;
use base64::prelude::BASE64_STANDARD as BASE64;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tokio::task::JoinSet;
use unicode_normalization::UnicodeNormalization as _;

use crate::core::Core;
use crate::drawer::Drawer;
use crate::ground::Ground;
use crate::inside::{self, Inside};
use crate::kinds::{self, Kind};
use crate::made::{Maker, Shelf};
use crate::model::{Body, ChatEvent};
use crate::names::{self, Place, Reading};
use crate::office;
use crate::risk;
use crate::tables::{self, Table};
use crate::webpage;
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
    /// A folder like the desktop. It was named because something lies there, and not for all the rest.
    Wide,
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
            Self::Wide => word!(
                "Эту папку Горыныч целиком не показывает, она слишком общая. Файл отсюда откроется, если назвать его в чате",
                "Gorynych does not show this folder as a whole, it is too general. A file from here opens when somebody names it in the chat"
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
    /// The member of the chat that has made it, or changed it last.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    /// Of every page, in points.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sizes: Option<Vec<[f64; 2]>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture: Option<Look>,
    /// There is more of it, and only the program that has made it can show that.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub only_first: bool,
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
pub(crate) struct Open {
    pub file: File,
    pub about: Metadata,
    pub kind: Kind,
    pub name: String,
    /// After all links.
    pub real: PathBuf,
}

impl Open {
    /// What is written in it.
    pub fn text(&self) -> Result<Words> {
        words_of(self.file.try_clone()?, &self.about)
    }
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
    /// The same by their last piece: once a file was named with its folder, an agent goes on with its name alone.
    by_name: HashMap<String, PathBuf>,
    /// Names alone that were looked for in all that was said, up to this event.
    sought: HashMap<String, i64>,
    /// Paths that nobody had named up to this event.
    unnamed: HashMap<PathBuf, i64>,
    makers: HashMap<PathBuf, Maker>,
    shelf: Shelf,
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
            for path in paths.take(room) {
                if let Some(name) = path.file_name() {
                    known.by_name.insert(composed(&name.to_string_lossy()), path.clone());
                }
                known.named.insert(path);
            }
        });
    }

    pub fn shelf(&self, chat: &str) -> Shelf {
        self.known(chat, |known| known.shelf.clone())
    }

    pub fn keep_shelf(&self, chat: &str, shelf: Shelf) {
        self.known(chat, |known| known.shelf = shelf);
    }

    pub fn maker(&self, chat: &str, path: &Path) -> Option<Maker> {
        self.known(chat, |known| known.makers.get(path).cloned())
    }

    pub fn keep_maker(&self, chat: &str, path: &Path, maker: Maker) {
        self.known(chat, |known| known.makers.insert(path.to_owned(), maker));
    }

    /// The chat is erased.
    pub fn forget(&self, chat: &str) {
        self.chats.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).remove(chat);
    }
}

/// Whose files somebody looks at: those that a chat speaks of, or those in the folders of a project, one after another as they lie
/// there.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Whose<'a> {
    Chat(&'a str),
    Project(&'a str),
}

impl<'a> From<&'a str> for Whose<'a> {
    fn from(chat: &'a str) -> Self {
        Self::Chat(chat)
    }
}

impl<'a> From<&'a String> for Whose<'a> {
    fn from(chat: &'a String) -> Self {
        Self::Chat(chat)
    }
}

/// What one chat may look at.
#[derive(Clone, Debug)]
pub(crate) struct Reach {
    pub chat: String,
    ground: Ground,
    data: PathBuf,
    /// Files that were named here before, by their last piece.
    by_name: HashMap<String, PathBuf>,
}

/// Why a chat may look at a path.
#[derive(Clone, Debug)]
enum Way {
    /// This very path stands in its words, so a link may lead from it wherever it leads.
    Named,
    /// It lies in a folder that the project knows, and has to lie there really.
    Ground,
    /// It lies in a folder that was named, and has to lie there really.
    Within(PathBuf),
}

/// The disk may write "й" with two letters where the words have one.
fn composed(name: &str) -> String {
    name.nfc().collect()
}

/// The longest piece of a name that is written in the same way everywhere, with escapes or without, in all of its forms.
fn forms_of(name: &str) -> HashSet<String> {
    let is_plain = |letter: char| letter.is_alphanumeric() || "._-".contains(letter);
    let piece = name.split(|letter: char| !is_plain(letter)).max_by_key(|piece| piece.len()).unwrap_or_default();
    let forms = [piece.to_owned(), composed(piece), piece.nfd().collect()];
    forms.into_iter().filter(|form| !form.is_empty()).collect()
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
    /// Where the agents of the chat work.
    pub fn folder(&self) -> &Path {
        &self.ground.folders[0]
    }

    /// A file of the project itself, for whoever knows where it lies.
    pub fn open_own(&self, path: &Path) -> Result<Open, Why> {
        self.open(path, &Way::Ground)
    }

    /// Everything that a path in the words may mean, the likeliest first.
    pub fn whole(&self, path: &str) -> Vec<PathBuf> {
        let Ground { home, folders, former, .. } = &self.ground;
        if let Some(rest) = path.strip_prefix("~/") {
            return vec![plain(&home.join(rest))];
        }
        if path.starts_with('/') {
            return vec![plain(Path::new(path))];
        }
        let inside = folders.iter().chain(former).map(|folder| plain(&folder.join(path)));
        inside.chain(self.by_name.get(&composed(path)).cloned()).collect()
    }

    /// The data of the app itself: every chat, and the logins of the programs. Only the files that were sent in this very chat
    /// may be looked at.
    fn is_ours(&self, real: &Path) -> bool {
        real.starts_with(&self.data) && crate::files::chat_of(&self.data, real).as_deref() != Some(&self.chat)
    }
}

impl Reach {
    /// Without links, as the paths are that it is compared with.
    fn home(&self) -> PathBuf {
        self.ground.home.canonicalize().unwrap_or_else(|_| self.ground.home.clone())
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
    fn open(&self, path: &Path, way: &Way) -> Result<Open, Why> {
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
        let is_wide = |folder: &Path| inside::is_wide(folder, &self.home());
        let is_allowed = match way {
            Way::Named => true,
            Way::Ground => self.ground.really_holds(&real),
            Way::Within(folder) => {
                folder.canonicalize().is_ok_and(|folder| real.starts_with(&folder) && !is_wide(&folder))
            }
        };
        if !is_it || self.is_ours(&real) || !is_allowed {
            return Err(Why::Gone);
        }
        // A harmless name may lead to a key.
        if is_secret(&real) {
            return Err(Why::Secret);
        }
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let kind = about.file_type();
        if kind.is_dir() {
            // Some programs write a folder that everybody takes for a file.
            let kind = if kinds::is_package(&name) { kinds::by_name(&name) } else { Kind::Folder };
            // What belongs to the project was meant to be seen, however large it is.
            if kind == Kind::Folder && is_wide(&real) && !self.ground.really_holds(&real) {
                return Err(Why::Wide);
            }
            return Ok(Open { file, about, kind, name, real });
        }
        if kind.is_fifo() || kind.is_socket() || kind.is_block_device() || kind.is_char_device() {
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

pub(crate) fn version_of(real: &Metadata) -> String {
    let said = format!("{} {} {} {} {}", real.dev(), real.ino(), real.len(), real.mtime(), real.mtime_nsec());
    Sha256::digest(said.as_bytes()).iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

pub(crate) fn moment(about: &Metadata) -> String {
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
pub(crate) const WRITES: [&str; 4] = ["Правка", "Новый файл", "Edit", "New file"];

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
        Ok(_) if about.is_file() || about.is_dir() => There::File(about),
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
    let is_folder = about.is_some_and(Metadata::is_dir) && !kinds::is_package(&name);
    Paper {
        said: reading.said.clone(),
        path: path.to_string_lossy().into_owned(),
        kind: if is_folder { Kind::Folder } else { kinds::by_name(&name) },
        name,
        line: reading.line,
        size: about.filter(|about| about.is_file()).map(Metadata::len),
        changed: about.map(moment),
        but,
    }
}

fn read(reach: &Reach, reading: &Reading) -> Option<Paper> {
    reach.whole(&reading.path).into_iter().find_map(|path| match look(reach, &path) {
        // One word can always be the name of some folder. With a sign of a path it is meant.
        There::File(about) if about.is_dir() && !reading.path.contains('/') => None,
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
pub(crate) fn places(body: &Body) -> Vec<Place> {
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
        // What was refused has not been done, and names nothing that is there.
        Body::AskDone { .. } | Body::Turn { .. } | Body::Read { .. } | Body::Moved { .. } | Body::Refused { .. } => {
            Vec::new()
        }
    }
}

impl Core {
    pub(crate) fn reach(&self, chat: &str) -> Result<Reach> {
        let by_name = self.desk().known(chat, |known| known.by_name.clone());
        Ok(Reach { chat: chat.to_owned(), ground: self.ground_of_chat(chat)?, data: self.data().to_owned(), by_name })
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
        let events = self.lock().store.these(chat, &seqs[..seqs.len().min(MOST)])?;
        let papers = self.named_in(chat, &events).await?;
        if self.recall(chat, &events, &papers)? { self.named_in(chat, &events).await } else { Ok(papers) }
    }

    /// Once a file was named with its folder, its name alone is enough, also when that was long ago and nobody has it in sight.
    /// Looks for names that have led to nothing, and says whether one of them does now.
    fn recall(&self, chat: &str, events: &[ChatEvent], papers: &BTreeMap<i64, Vec<Paper>>) -> Result<bool> {
        /// So many names are looked for at once.
        const MOST: usize = 40;
        /// What a command has printed is spoken of soon after it.
        const NEAR: i64 = 150;
        let read = |event: &ChatEvent| places(&event.body).into_iter().flat_map(|place| place.readings);
        let mut names: HashSet<String> = HashSet::new();
        for event in events {
            let known = papers.get(&event.seq).map(Vec::as_slice).unwrap_or_default();
            let lost = read(event).filter(|reading| !known.iter().any(|paper| paper.said == reading.said));
            names.extend(lost.map(|reading| composed(&reading.path)));
        }
        names.retain(|name| !name.contains('/') && !kinds::end_of(name).is_empty());
        let last = self.lock().store.last_of(chat)?;
        // What was looked through once has nothing new in it.
        let mut since = last;
        let mut left: HashSet<String> = self.desk().known(chat, |known| {
            let new = names.into_iter().filter(|name| !known.by_name.contains_key(name)).take(MOST);
            let mut is_worth_it = |name: &String| {
                let before = known.sought.insert(name.clone(), last).unwrap_or_default();
                since = since.min(before);
                before < last
            };
            new.filter(|name| is_worth_it(name)).collect()
        });
        if left.is_empty() {
            return Ok(false);
        }
        let reach = self.reach(chat)?;
        let words: Vec<String> = left.iter().flat_map(|name| forms_of(name)).collect();
        let near = events.iter().map(|event| event.seq).min().unwrap_or_default() - NEAR;
        let said = self.lock().store.with_any(chat, &words, since, near)?;
        let mut found: Vec<(String, PathBuf)> = Vec::new();
        for reading in said.iter().flat_map(read) {
            let path = composed(&reading.path);
            let name = path.rsplit_once('/').map(|(_, name)| name).unwrap_or_default();
            if left.remove(name) {
                found.extend(reach.whole(&reading.path).into_iter().next().map(|path| (name.to_owned(), path)));
            }
        }
        // Nobody may have said where a file lies that was made here.
        let written = self.written(&reach)?;
        for name in left {
            let is_it = |path: &&PathBuf| composed(&path.file_name().unwrap_or_default().to_string_lossy()) == name;
            let own = written.iter().filter(is_it);
            let mut own = own.filter(|path| reach.ground.folders.first().is_some_and(|first| path.starts_with(first)));
            // Of two with one name nobody can tell which is meant.
            if let (Some(path), None) = (own.next(), own.next()) {
                found.push((name, path.clone()));
            }
        }
        let is_found = !found.is_empty();
        self.desk().known(chat, |known| known.by_name.extend(found));
        Ok(is_found)
    }

    /// The same for events that were read already, with what is known of the chat by now.
    pub(crate) async fn named_in(
        self: &Arc<Self>,
        chat: &str,
        events: &[ChatEvent],
    ) -> Result<BTreeMap<i64, Vec<Paper>>> {
        let reach = &Arc::new(self.reach(chat)?);
        let written = self.written(reach)?;
        // Each place that macOS may ask about is waited for by itself, or one question would hold up everything.
        let mut areas: BTreeMap<PathBuf, Vec<(i64, Place)>> = BTreeMap::new();
        for event in events {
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
        self.desk().know(&reach.chat, papers.values().flatten().map(|paper| PathBuf::from(&paper.path)));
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
        let last = self.lock().store.last_of(chat)?;
        let (is_known, since) = self
            .desk()
            .known(chat, |known| (known.named.contains(path), known.unnamed.get(path).copied().unwrap_or_default()));
        if is_known || since == last {
            return Ok(is_known);
        }
        let events = self.events_with_name(path, chat, since)?;
        let means = |reading: &Reading| reach.whole(&reading.path).iter().any(|whole| whole == path);
        let is_named =
            events.iter().flat_map(|event| places(&event.body)).any(|place| place.readings.iter().any(means));
        if is_named {
            self.desk().know(chat, [path.to_owned()].into_iter());
        } else {
            self.desk().known(chat, |known| {
                if known.unnamed.len() >= MOST_KNOWN {
                    known.unnamed.clear();
                }
                known.unnamed.insert(path.to_owned(), last)
            });
        }
        Ok(is_named)
    }

    /// Events after `after` that may name a file, the newest first.
    pub(crate) fn events_with_name(&self, path: &Path, chat: &str, after: i64) -> Result<Vec<ChatEvent>> {
        let find = |words: &str| self.lock().store.with_words(chat, words, after);
        let mut events = Vec::new();
        for form in forms_of(&path.file_name().unwrap_or_default().to_string_lossy()) {
            events.extend(find(&form)?);
        }
        if events.is_empty() {
            // In a link its letters may be written as numbers.
            events = find("%")?;
        }
        events.sort_by_key(|event| std::cmp::Reverse(event.seq));
        events.dedup_by_key(|event| event.seq);
        Ok(events)
    }

    /// A folder that somebody has named here, and in which this path lies. One that holds a whole life does not count.
    fn named_folder(&self, path: &Path, reach: &Reach) -> Result<Option<PathBuf>> {
        for folder in path.ancestors().skip(1).take_while(|folder| !inside::is_wide(folder, &reach.ground.home)) {
            if self.is_named(folder, reach)? {
                return Ok(Some(folder.to_owned()));
            }
        }
        Ok(None)
    }

    /// Opens a file for a page, if this chat may look at it.
    pub(crate) async fn open_paper(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<Open> {
        self.open_within(&self.reach_of(whose.into()).await?, path).await
    }

    async fn reach_of(&self, whose: Whose<'_>) -> Result<Reach> {
        match whose {
            Whose::Chat(chat) => self.reach(chat),
            // Nobody has named anything here. What lies in the folders of the project is all there is.
            Whose::Project(project) => {
                let ground = self.ground_of_project(project).await?;
                Ok(Reach { chat: String::new(), ground, data: self.data().to_owned(), by_name: HashMap::new() })
            }
        }
    }

    async fn open_within(&self, reach: &Reach, path: &str) -> Result<Open> {
        let asked = Path::new(path);
        let path = plain(asked);
        if !asked.is_absolute() || path.file_name().is_none() {
            return Err(Why::NotNamed.into());
        }
        let way = if self.is_named(&path, reach)? {
            Way::Named
        } else if reach.ground.holds(&path) {
            Way::Ground
        } else {
            // Nothing has been looked at so far, so nothing can be told about it.
            Way::Within(self.named_folder(&path, reach)?.ok_or(Why::NotNamed)?)
        };
        let area = area(&path, &reach.ground.home);
        let reach = reach.clone();
        let opened = self.patiently(area, move || reach.open(&path, &way)).await;
        Ok(opened.unwrap_or(Err(Why::Asks))?)
    }

    /// What a page has to know before it shows a file.
    pub async fn paper(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<Sight> {
        let reach = self.reach_of(whose.into()).await?;
        let Open { mut file, about, kind, name, real } = self.open_within(&reach, path).await?;
        let version = version_of(&about);
        let path = plain(Path::new(path));
        let mut sight = Sight {
            by: self.maker(&path, &about, &reach)?,
            path: path.to_string_lossy().into_owned(),
            kind,
            size: about.len(),
            changed: moment(&about),
            version: version.clone(),
            sizes: None,
            picture: None,
            only_first: false,
            but: None,
            name,
        };
        let drawer = &self.desk().drawer;
        let facts = match kind {
            Kind::Pdf => sizes_of(drawer, &version, file).await.map(|sizes| sight.sizes = sizes),
            _ if office::is_apples(&sight.name) => match cover(drawer, &version, &real, file).await {
                Ok(cover) if is_pdf(&cover) => sizes_of(drawer, &version, cover).await.map(|sizes| sight.sizes = sizes),
                Ok(cover) => drawer.draw(&version, "picture.json", &["measure"], || Ok(cover)).await.map(|said| {
                    sight.only_first = true;
                    sight.picture =
                        serde_json::from_slice::<Look>(&said).ok().map(|look| Look { plain: false, ..look });
                }),
                Err(why) => Err(why),
            },
            Kind::Document | Kind::Slides => match drawer.office(&version, &sight.name, || Ok(file)).await {
                Ok(pages) => sizes_of(drawer, &version, pages).await.map(|sizes| sight.sizes = sizes),
                Err(why) => Err(why),
            },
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
    pub async fn draw_paper(&self, whose: impl Into<Whose<'_>>, path: &str, page: u32, width: u32) -> Result<Vec<u8>> {
        let Open { file, about, kind, name, real } = self.open_paper(whose, path).await?;
        let version = version_of(&about);
        let drawer = &self.desk().drawer;
        // What macOS or the program itself has made of it is drawn, and not the file.
        let (file, kind) = if office::is_apples(&name) {
            let cover = cover(drawer, &version, &real, file).await?;
            let kind = if is_pdf(&cover) { Kind::Pdf } else { Kind::Picture };
            (cover, kind)
        } else if matches!(kind, Kind::Document | Kind::Slides) {
            (drawer.office(&version, &name, || Ok(file)).await?, Kind::Pdf)
        } else {
            (file, kind)
        };
        let width = WIDTHS.into_iter().find(|step| *step >= width).unwrap_or(WIDTHS[WIDTHS.len() - 1]).to_string();
        let page = page.to_string();
        let (name, words) = match kind {
            Kind::Pdf => (format!("page-{page}-{width}"), vec!["page", &page, &width]),
            Kind::Picture => (format!("picture-{width}"), vec!["picture", &width]),
            _ => return Err(Why::NotDrawn.into()),
        };
        Ok(drawer.draw(&version, &name, &words, || Ok(file)).await?)
    }

    /// One sheet of a table, as JSON (docs/api.md): those of Excel are read by the drawer.
    pub async fn paper_table(
        &self,
        whose: impl Into<Whose<'_>>,
        path: &str,
        sheet: usize,
    ) -> Result<serde_json::Value> {
        let Open { file, about, kind, name, .. } = self.open_paper(whose, path).await?;
        if kind != Kind::Table || office::is_apples(&name) {
            return Err(Why::NotDrawn.into());
        }
        if ["csv", "tsv"].contains(&kinds::end_of(&name).as_str()) {
            let read = move || -> Result<Table> { Ok(tables::of_text(&name, &words_of(file, &about)?.text)) };
            return Ok(serde_json::to_value(tokio::task::spawn_blocking(read).await??)?);
        }
        let (sheet, language) = (sheet.to_string(), word!("ru", "en"));
        let words = ["sheet", &sheet, language];
        let name = format!("sheet-{sheet}-{language}");
        let said = self.desk().drawer.draw(&version_of(&about), &name, &words, || Ok(file)).await?;
        serde_json::from_slice(&said).map_err(|_| Why::Broken.into())
    }

    /// What lies in a folder or in an archive.
    pub async fn inside_paper(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<Inside> {
        let Open { file, about, kind, real, .. } = self.open_paper(whose, path).await?;
        match kind {
            Kind::Folder => {
                let shown = plain(Path::new(path));
                let list = tokio::task::spawn_blocking(move || inside::of_folder(&real, &shown)).await?;
                Ok(list.map_err(|problem| why(&problem))?)
            }
            Kind::Archive => {
                let said = self.desk().drawer.list(&version_of(&about), || Ok(file)).await?;
                Ok(inside::of_archive(&String::from_utf8_lossy(&said)))
            }
            _ => Err(Why::NotDrawn.into()),
        }
    }

    /// A page in HTML for a locked frame, with the styles and the pictures that lie beside it and may be looked at.
    pub async fn locked_page(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<String> {
        /// So many files belong to a page, and so large they are together.
        const MOST: usize = 40;
        const LARGEST: u64 = 12_000_000;
        let whose = whose.into();
        let Open { file, about, kind, .. } = self.open_paper(whose, path).await?;
        if kind != Kind::Page {
            return Err(Why::NotDrawn.into());
        }
        let html = tokio::task::spawn_blocking(move || words_of(file, &about)).await??.text;
        let folder = plain(Path::new(path)).parent().map(Path::to_owned).unwrap_or_default();
        let mut near = webpage::Near::new();
        let mut left = LARGEST;
        for address in webpage::wanted(&html).into_iter().take(MOST) {
            let beside = plain(&folder.join(names::decoded(&address)));
            // Whatever may not be opened is only missing in the page.
            let Ok(open) = self.open_paper(whose, &beside.to_string_lossy()).await else { continue };
            let Some(rest) = left.checked_sub(open.about.len()) else { continue };
            if let Ok(Some(read)) = tokio::task::spawn_blocking(move || beside_page(open)).await {
                left = rest;
                near.insert(address, read);
            }
        }
        Ok(webpage::locked(&html, &near))
    }

    /// What is written in it.
    pub async fn paper_text(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<Words> {
        let Open { file, about, .. } = self.open_paper(whose, path).await?;
        tokio::task::spawn_blocking(move || words_of(file, &about)).await?
    }

    /// The file as it is: to be saved, or to be drawn by the browser when it can do no harm there.
    pub async fn whole_paper(&self, whose: impl Into<Whose<'_>>, path: &str) -> Result<Whole> {
        let Open { mut file, about, name, kind, .. } = self.open_paper(whose, path).await?;
        let first = beginning(&mut file)?;
        let is_drawing = kind == Kind::Picture && is_drawing(&name);
        let media = if is_drawing { Some("image/svg+xml") } else { crate::files::media(&first) };
        let media = media.or_else(|| kinds::plays(kind, &name, &first));
        Ok(Whole { file, name, size: about.len(), media })
    }
}

impl Core {
    /// Where it really lies, for the Finder, or for the program that it belongs to if `to_open`.
    pub async fn place_of_paper(&self, whose: impl Into<Whose<'_>>, path: &str, to_open: bool) -> Result<PathBuf> {
        let Open { real, .. } = self.open_paper(whose, path).await?;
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

fn words_of(mut file: File, about: &Metadata) -> Result<Words> {
    if about.is_dir() || !kinds::is_text(&beginning(&mut file)?) {
        return Err(Why::NotDrawn.into());
    }
    let mut bytes = Vec::new();
    file.take(LONGEST_TEXT).read_to_end(&mut bytes)?;
    Ok(Words { text: decoded(&bytes), cut: about.len() > LONGEST_TEXT })
}

/// The size of every page.
async fn sizes_of(drawer: &Drawer, version: &str, pdf: File) -> Result<Option<Vec<[f64; 2]>>, Why> {
    #[derive(Deserialize)]
    struct Facts {
        sizes: Vec<[f64; 2]>,
    }
    let said = drawer.draw(version, "pdf.json", &["pdf"], || Ok(pdf)).await?;
    Ok(serde_json::from_slice::<Facts>(&said).ok().map(|facts| facts.sizes))
}

fn is_pdf(mut file: &File) -> bool {
    let mut first = [0; 5];
    let is_pdf = file.read_exact(&mut first).is_ok() && first == *b"%PDF-";
    std::io::Seek::rewind(&mut file).is_ok() && is_pdf
}

/// What Pages, Numbers and Keynote show of a file to others: a picture of its first page, or all pages in the older ones.
async fn cover(drawer: &Drawer, version: &str, real: &Path, file: File) -> Result<File, Why> {
    if real.is_dir() {
        let inside = ["QuickLook/Preview.pdf", "preview.jpg", "QuickLook/Thumbnail.jpg"];
        let found = inside.iter().find_map(|name| {
            // It is a folder of somebody's, and a link in it can lead anywhere.
            let cover = real.join(name).canonicalize().ok().filter(|cover| cover.starts_with(real))?;
            File::open(cover).ok()
        });
        return found.ok_or(Why::NotDrawn);
    }
    drawer.draw(version, "cover", &["cover"], || Ok(file)).await?;
    File::open(drawer.place(version, "cover")).map_err(|_| Why::NotDrawn)
}

/// A style or a picture that belongs to a page in HTML.
fn beside_page(Open { mut file, about, kind, name, .. }: Open) -> Option<webpage::Beside> {
    if kinds::end_of(&name) == "css" {
        return words_of(file, &about).ok().map(|words| webpage::Beside::Style(words.text));
    }
    let first = beginning(&mut file).ok()?;
    let media = if is_drawing(&name) { "image/svg+xml" } else { crate::files::media(&first)? };
    if kind != Kind::Picture {
        return None;
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    Some(webpage::Beside::Picture(format!("data:{media};base64,{}", BASE64.encode(bytes))))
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
