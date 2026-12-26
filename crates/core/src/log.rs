//! What went wrong, for whoever has to find out why. One file for each day in `~/Library/Logs/Gorynych`, a folder that macOS shows
//! in its app Console. One for the whole process, as a panic belongs to nobody in particular.
//!
//! The person may send it to a stranger. So no word of a chat, no name of a file, no address and no key is handed over to it in
//! the first place, and what comes from elsewhere, like the last words of a program, goes through [`clean`].

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::Duration;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use serde::Serialize;

/// So many days are kept, today among them.
const DAYS: i64 = 7;
/// In bytes, for one day. What comes later on such a day has most likely been said already.
const LARGEST: u64 = 2_000_000;
/// In letters.
const LONGEST_WORDS: usize = 500;
const LONGEST_TRACE: usize = 6_000;
/// So many different ones are told apart in a day.
const MOST_KINDS: usize = 2_000;
const VERSION: &str = env!("CARGO_PKG_VERSION");
/// Two spaces, so that a line can be read by eyes and taken apart again.
const GAP: &str = "  ";

static LOG: Mutex<Option<Log>> = Mutex::new(None);

struct Log {
    folder: PathBuf,
    day: Date,
    /// How often each of them was there today.
    seen: HashMap<u64, u32>,
}

/// Whose words these are.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Speaker {
    /// Our own code, and what libraries say about their mistakes.
    Us,
    /// The page. What stands between single quotes there is code of ours.
    Page,
    /// The tunnel and the ear, which are ours as well: where they broke stays.
    Helper,
    /// A program that is not ours, or that has read what the person has.
    Program,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Entry {
    /// By the clock of this Mac.
    pub at: String,
    pub version: String,
    /// It went wrong. Otherwise it only says what has happened, like a start of the app.
    pub mistake: bool,
    /// How often by then on that day.
    pub times: u32,
    /// The place in the code, or the helper or the program that it is about, and at the end which chat it was in (see [`about`]).
    pub place: String,
    pub what: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub trace: String,
}

/// So much of a random name is enough to see that two are the same.
const NAME: usize = 8;

/// A place with the beginning of the name of a chat, or of a member of one. Only this Mac knows which chat that is.
pub fn about(place: &str, name: Option<&str>) -> String {
    let name = name.filter(|name| short_id(name).is_some()).and_then(|name| name.get(..NAME));
    name.map_or_else(|| place.to_owned(), |name| format!("{place} {name}"))
}

impl Entry {
    /// How the name of the chat begins, or that of the member, where it was in one.
    pub fn name(&self) -> Option<&str> {
        let last = self.place.rsplit(' ').next()?;
        (last.len() == NAME && last.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(last)
    }
}

/// Something went wrong that nobody could be told at this moment, as `format!`. It is written down with its place in the code.
#[macro_export]
macro_rules! note {
    ($($words:tt)*) => {
        $crate::log::mistake(&$crate::log::place(module_path!(), line!()), &format!($($words)*), "")
    };
}

/// From now on everything lands in this folder, also a panic: whoever has caused it may take the whole process along.
pub fn begin(folder: &Path) {
    let day = now().date();
    *lock() = Some(Log { folder: folder.to_owned(), day, seen: HashMap::new() });
    sweep(folder, day);
    let mac = std::process::Command::new("/usr/bin/sw_vers").arg("-productVersion").output();
    let mac = mac.map(|said| String::from_utf8_lossy(&said.stdout).trim().to_owned()).unwrap_or_default();
    event("app", &format!("started, macOS {mac}, {}", std::env::consts::ARCH));
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        let at = panic.location().map(|at| format!("{}:{}", at.file(), at.line())).unwrap_or_default();
        let said = panic.payload();
        let said = said.downcast_ref::<&str>().map(|said| (*said).to_owned());
        let said = said.or_else(|| panic.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
        write_down(&format!("panic {}", tail_of(&at)), &clean(&said, Speaker::Us), "", true);
        before(panic);
    }));
}

/// Where it is written, once it is.
pub fn folder() -> Option<PathBuf> {
    lock().as_ref().map(|log| log.folder.clone())
}

/// Longer than this nobody should have to wait for the store, or for whoever has it at the moment.
const SLOW: Duration = Duration::from_secs(1);

/// Somebody has waited for the core. While one holds it, every page stands still.
pub(crate) fn waited(took: Duration, at: &std::panic::Location) {
    if took >= SLOW {
        let place = format!("core {}:{}", tail_of(at.file()), at.line());
        write_down(&place, &format!("waited {:.1} s for the core", took.as_secs_f32()), "", true);
    }
}

/// `sql` has only places for what it asks for, and nothing of that itself.
pub(crate) fn stored(took: Duration, sql: &str) {
    if took >= SLOW {
        let sql = sql.split_whitespace().collect::<Vec<_>>().join(" ");
        write_down("store", &format!("took {:.1} s: {sql}", took.as_secs_f32()), "", true);
    }
}

/// The last run was cut off, and could not say so itself. macOS may have noted why.
pub(crate) fn sudden_end() {
    if folder().is_none() {
        return;
    }
    let reports = std::env::home_dir().unwrap_or_default().join("Library/Logs/DiagnosticReports");
    let reports = std::fs::read_dir(reports).into_iter().flatten().flatten();
    let is_ours = |name: &str| name.to_lowercase().starts_with("gorynych");
    let mut ours: Vec<String> = reports.map(|file| file.file_name().to_string_lossy().into_owned()).collect();
    ours.retain(|name| is_ours(name));
    ours.sort();
    let report = ours.last().map(|name| format!("the last report of macOS about it: {name}")).unwrap_or_default();
    write_down("app", "the last run has ended all of a sudden", &report, true);
}

/// Something has happened, and nothing went wrong.
pub fn event(place: &str, what: &str) {
    write_down(place, &clean(what, Speaker::Us), "", false);
}

/// Something went wrong in our own code. [`note!`] knows the place by itself.
pub fn mistake(place: &str, what: &str, trace: &str) {
    eprintln!("{what}");
    write_down(place, &clean(what, Speaker::Us), &clean(trace, Speaker::Us), true);
}

/// Something went wrong elsewhere, and this is what was said there.
pub fn heard(from: Speaker, place: &str, what: &str, trace: &str) {
    write_down(place, &clean(what, from), &clean(trace, from), true);
}

/// Whether something has gone wrong under our hands. Otherwise it is a no in our own words, and the person has read it.
pub fn is_mistake(problem: &anyhow::Error) -> bool {
    problem.chain().any(|cause| {
        cause.is::<rusqlite::Error>()
            || cause.is::<std::io::Error>()
            || cause.is::<serde_json::Error>()
            || cause.is::<tokio::task::JoinError>()
    })
}

/// Something has broken on a page. `place` is a short word of ours for the part of it, `chat` the one that was open, and `browser`
/// what the browser calls itself.
pub fn of_a_page(place: &str, what: &str, trace: &str, browser: &str, chat: Option<&str>) {
    // What does not look like one of our words is not believed.
    let plain = |words: &str, also: &str, most: usize| -> String {
        words.chars().filter(|letter| letter.is_ascii_alphanumeric() || also.contains(*letter)).take(most).collect()
    };
    let trace = format!("{}\nin {}", clean(trace, Speaker::Page).trim_end(), plain(browser, " ;:,./()_-", 200));
    let place = format!("page {}", plain(place, "/_-", 40));
    write_down(&about(place.trim(), chat), &clean(what, Speaker::Page), &trace, true);
}

/// `gorynych_core::line` and `349` are `core line:349`.
pub fn place(module: &str, line: u32) -> String {
    let (krate, module) = module.split_once("::").unwrap_or((module, "main"));
    let part = match krate {
        "gorynych_core" => "core",
        "gorynych_mac" => "app",
        _ => "service",
    };
    format!("{part} {}:{line}", module.replace("::", "/"))
}

fn now() -> ZonedDateTime {
    Timestamp::now().to_zoned_datetime(TimeZone::system())
}

fn lock() -> MutexGuard<'static, Option<Log>> {
    LOG.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A panic may have come in the middle of writing something else down, and then nobody lets go of the lock any more.
fn lock_in_time() -> Option<MutexGuard<'static, Option<Log>>> {
    for _ in 0..50 {
        match LOG.try_lock() {
            Ok(log) => return Some(log),
            Err(TryLockError::Poisoned(log)) => return Some(log.into_inner()),
            Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(10)),
        }
    }
    None
}

fn write_down(place: &str, what: &str, trace: &str, mistake: bool) {
    let Some(mut log) = lock_in_time() else { return };
    if let Some(log) = log.as_mut() {
        log.add(&now(), place, what, trace, mistake);
    }
}

impl Log {
    fn add(&mut self, now: &ZonedDateTime, place: &str, what: &str, trace: &str, mistake: bool) {
        if self.day != now.date() {
            self.day = now.date();
            self.seen.clear();
            sweep(&self.folder, self.day);
        }
        let mut name = DefaultHasher::new();
        (place, what).hash(&mut name);
        if self.seen.len() > MOST_KINDS {
            self.seen.clear();
        }
        let seen = self.seen.entry(name.finish()).or_default();
        *seen += 1;
        let times = *seen;
        // Something that goes wrong ten times a second must not push out everything else.
        if !times.is_multiple_of(10_u32.pow(times.ilog10())) {
            return;
        }
        let mut lines = what.trim().lines();
        let first = shortened(lines.next().unwrap_or_default(), LONGEST_WORDS);
        let kind = if mistake { "mistake" } else { "event" };
        let count = if times > 1 { format!(" x{times}") } else { String::new() };
        let at = now.strftime("%Y-%m-%d %H:%M:%S%.3f%:z");
        let mut entry = [&*at.to_string(), &format!("{kind}{count}"), VERSION, place, &first].join(GAP);
        let rest = lines.chain(trace.trim_end().lines()).map(str::trim_end).filter(|line| !line.is_empty());
        for line in shortened(&rest.collect::<Vec<_>>().join("\n"), LONGEST_TRACE).lines() {
            entry.push_str("\n    ");
            entry.push_str(line);
        }
        entry.push('\n');
        let _ = std::fs::create_dir_all(&self.folder);
        let path = self.folder.join(name_of(self.day));
        let size = std::fs::metadata(&path).map_or(0, |file| file.len());
        if size < LARGEST {
            // In one piece: the service may write into the same file as the app.
            let file = std::fs::OpenOptions::new().create(true).append(true).open(path);
            let _ = file.and_then(|mut file| file.write_all(entry.as_bytes()));
        }
    }
}

fn name_of(day: Date) -> String {
    format!("{day}.log")
}

/// What nobody will look into any more. Nothing in that folder is touched that we have not written.
fn sweep(folder: &Path, today: Date) {
    for file in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        let day = name.strip_suffix(".log").and_then(|day| day.parse::<Date>().ok());
        let is_old = day.is_some_and(|day| day.until(today).is_ok_and(|age| age.get_days() >= DAYS as i32));
        if is_old {
            let _ = std::fs::remove_file(file.path());
        }
    }
}

/// What was written down last, the newest first.
pub fn last(most: usize) -> Vec<Entry> {
    folder().map(|folder| last_in(&folder, most)).unwrap_or_default()
}

/// Today's, or that of the last day on which anything was written.
pub fn last_file() -> Option<PathBuf> {
    let folder = folder()?;
    days_in(&folder).pop()
}

/// They are called by their days.
fn days_in(folder: &Path) -> Vec<PathBuf> {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|file| file.path());
    let mut days: Vec<PathBuf> = files.filter(|path| path.extension().is_some_and(|end| end == "log")).collect();
    days.sort();
    days
}

fn last_in(folder: &Path, most: usize) -> Vec<Entry> {
    let mut found = Vec::new();
    for day in days_in(folder).iter().rev() {
        let mut entries = read(&String::from_utf8_lossy(&std::fs::read(day).unwrap_or_default()));
        entries.reverse();
        found.extend(entries);
        if found.len() >= most {
            break;
        }
    }
    found.truncate(most);
    found
}

fn read(log: &str) -> Vec<Entry> {
    let mut found: Vec<Entry> = Vec::new();
    for line in log.lines() {
        if let Some(more) = line.strip_prefix("    ") {
            if let Some(last) = found.last_mut() {
                last.trace.push_str(more);
                last.trace.push('\n');
            }
            continue;
        }
        let mut parts = line.splitn(5, GAP);
        let (Some(at), Some(kind), Some(version), Some(place), Some(what)) =
            (parts.next(), parts.next(), parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let (kind, times) = kind.split_once(" x").unwrap_or((kind, "1"));
        found.push(Entry {
            at: at.into(),
            version: version.into(),
            mistake: kind == "mistake",
            times: times.parse().unwrap_or(1),
            place: place.into(),
            what: what.into(),
            trace: String::new(),
        });
    }
    found
}

fn shortened(words: &str, most: usize) -> String {
    match words.char_indices().nth(most) {
        Some((at, _)) => format!("{}…", &words[..at]),
        None => words.to_owned(),
    }
}

/// `/Users/x/work/crates/core/src/line.rs:12` is `core/src/line.rs:12`: whose folder it was built in is nobody's concern.
fn tail_of(path: &str) -> String {
    let parts: Vec<&str> = path.split('/').collect();
    parts[parts.len().saturating_sub(4)..].join("/").trim_start_matches("crates/").to_owned()
}

/// Hosts that everybody has, and that say who could not be reached.
const KNOWN_HOSTS: [&str; 10] = [
    "anthropic.com",
    "claude.ai",
    "claude.com",
    "openai.com",
    "chatgpt.com",
    "googleapis.com",
    "google.com",
    "github.com",
    "tailscale.com",
    "apple.com",
];
/// Files of ours.
const KNOWN_FILES: [&str; 6] = ["gorynych.db", "shtab.db", "library.db", "before.db", "about.json", "chats.db"];
/// How keys begin that are easily known.
const KEYS: [&str; 7] = ["sk-", "ghp_", "gho_", "ghs_", "github_pat_", "tskey-", "ya29."];

/// Without what belongs to the person: whatever stands in quotes, paths and names of files, addresses, mails and keys. It
/// rather takes too much. What stays says what was wrong.
pub fn clean(words: &str, from: Speaker) -> String {
    let user = std::env::home_dir().and_then(|home| Some(home.file_name()?.to_string_lossy().into_owned()));
    clean_for(words, from, user.as_deref())
}

fn clean_for(words: &str, from: Speaker, user: Option<&str>) -> String {
    let unquoted = without_quotes(words, from);
    let lines = unquoted.lines().map(|line| {
        let indent = &line[..line.len() - line.trim_start().len()];
        let words: Vec<&str> = line.split_whitespace().collect();
        let mut said: Vec<String> = Vec::new();
        let mut at = 0;
        while let Some(word) = words.get(at) {
            let end = at + if is_path(word) { end_of_path(&words[at..]) } else { 0 };
            let cleaned = clean_word(word, from, user);
            // What stands behind the name belongs to the sentence.
            let behind = if end > at { &words[end][words[end].trim_end_matches(is_edge).len()..] } else { "" };
            said.push(cleaned + behind);
            at = end + 1;
        }
        format!("{indent}{}", said.join(" "))
    });
    lines.collect::<Vec<_>>().join("\n")
}

/// Whoever puts something in quotes has it from somewhere else: a title, the name of a file, the words of a message.
fn without_quotes(words: &str, from: Speaker) -> String {
    const PAIRS: [(char, char); 5] = [('«', '»'), ('“', '”'), ('„', '“'), ('"', '"'), ('\'', '\'')];
    let mut said = String::new();
    let mut open: Option<(char, String)> = None;
    let mut chars = words.chars().peekable();
    let mut before = ' ';
    while let Some(letter) = chars.next() {
        match &mut open {
            Some((_, inside)) if letter == '\\' => {
                inside.push(letter);
                inside.extend(chars.next());
            }
            // The apostrophe of a word is no quote.
            Some((close, inside))
                if letter == *close && (letter != '\'' || !chars.peek().is_some_and(|next| next.is_alphanumeric())) =>
            {
                let is_code = letter == '\'' && from == Speaker::Page && inside.is_ascii();
                said.push_str(if is_code { inside } else { "…" });
                said.push(letter);
                open = None;
            }
            Some((_, inside)) => inside.push(letter),
            None => {
                said.push(letter);
                let pair = PAIRS.iter().find(|(first, _)| *first == letter);
                if let Some((_, close)) = pair.filter(|_| letter != '\'' || !before.is_alphanumeric()) {
                    open = Some((*close, String::new()));
                }
            }
        }
        before = letter;
    }
    if open.is_some() {
        // Cut off in the middle. Nobody knows where it would have ended.
        said.push('…');
    }
    said
}

/// What may stand beside a word without being a part of it.
fn is_edge(letter: char) -> bool {
    "()[]{}<>'\"«»“”,.;:!?".contains(letter)
}

fn is_path(word: &str) -> bool {
    let word = word.trim_start_matches(is_edge);
    word.starts_with('/') || word.starts_with("~/")
}

/// Names have spaces, and nothing says where such a path is over. So it goes on for as long as it looks like one, up to the
/// first colon, comma or bracket or to another path: to the last word with a slash, and then over every word that no sentence would go on with.
fn end_of_path(words: &[&str]) -> usize {
    let is_end = |word: &str| word.ends_with([':', ',', ';', ')']);
    let next = words.iter().skip(1).position(|word| is_path(word)).unwrap_or(words.len() - 1);
    let sentence = words.iter().position(|word| is_end(word)).map_or(next, |end| end.min(next));
    let goes_on = |word: &&str| word.contains('/') && !is_path(word) && !word.contains("://");
    let mut end = (0..=sentence).rev().find(|at| *at > 0 && goes_on(&words[*at])).unwrap_or(0);
    while end < sentence
        && words[end + 1].chars().next().is_some_and(|first| !first.is_ascii_lowercase() && first != '(')
    {
        end += 1;
    }
    end
}

fn clean_word(word: &str, from: Speaker, user: Option<&str>) -> String {
    let start = word.len() - word.trim_start_matches(|letter| is_edge(letter) && letter != '.' && letter != '[').len();
    let core = word[start..].trim_end_matches(is_edge);
    let end = start + core.len();
    let with = |instead: &str| format!("{}{instead}{}", &word[..start], &word[end..]);
    if core.is_empty() || (core.starts_with('<') && core.ends_with('>')) {
        return word.to_owned();
    }
    if let Some(at) = core.find("://") {
        // `Lane@http://localhost:8800/assets/chat-1a2b.js:1:234`: which file of ours it was says where to look.
        let before = core[..at].char_indices().rfind(|(_, letter)| !letter.is_ascii_alphanumeric());
        // An arrow, or the colon of a Chinese sentence: it may be longer than one byte.
        let scheme = before.map_or(0, |(place, letter)| place + letter.len_utf8());
        let named = &core[..scheme];
        let named = if named.is_ascii() { named } else { "" };
        return match core.find("/assets/") {
            Some(ours) => with(&format!("{named}{}", core[ours + 1..].split('?').next().unwrap_or_default())),
            None => with(&format!("{named}<address>")),
        };
    }
    if from == Speaker::Page && core.contains("assets/") {
        return word.to_owned();
    }
    let has_after_at = |at: usize| at > 0 && core[at + 1..].contains('.');
    if core.find('@').is_some_and(has_after_at) {
        return with("<mail>");
    }
    if from == Speaker::Helper && is_place_in_code(core) {
        return with(&tail_of(core));
    }
    // `net/http.(*conn).serve` is a function.
    if core.contains('\\') || is_path(core) || (core.contains('/') && from != Speaker::Helper) {
        return with("<path>");
    }
    if KEYS.iter().any(|key| core.starts_with(key)) {
        return with("<key>");
    }
    if is_address(core) || core.ends_with(".ts.net") || core.contains(".ts.net:") {
        return with("<address>");
    }
    if let Some(id) = short_id(core) {
        return with(&id);
    }
    if user.is_some_and(|user| user.eq_ignore_ascii_case(core)) {
        return with("<name>");
    }
    let has_both =
        |of: &str| of.bytes().any(|byte| byte.is_ascii_digit()) && of.bytes().any(|b| b.is_ascii_alphabetic());
    let is_plain = |byte: u8| byte.is_ascii_alphanumeric() || b"-_=+.".contains(&byte);
    if core.len() >= 24 && core.bytes().all(is_plain) && has_both(core) && !core.contains("::") {
        return with("<key>");
    }
    let is_known = || {
        let host = core.split(':').next().unwrap_or_default();
        KNOWN_FILES.contains(&core)
            || KNOWN_HOSTS.iter().any(|known| host == *known || host.ends_with(&format!(".{known}")))
    };
    if !matches!(from, Speaker::Page | Speaker::Helper) && looks_like_a_file(core) && !is_known() {
        return with("<name>");
    }
    word.to_owned()
}

/// `/a/b/tunnel/main.go:120`
fn is_place_in_code(word: &str) -> bool {
    let Some((file, line)) = word.rsplit_once(':') else { return false };
    line.parse::<u32>().is_ok() && [".go", ".rs", ".cpp", ".h", ".m"].iter().any(|end| file.ends_with(end))
}

/// `10.0.0.7:443` and `[fe80::1]`. Neither a version nor the time of a clock is one.
fn is_address(word: &str) -> bool {
    let bare = word.trim_start_matches('[');
    let four: Vec<&str> = bare.split(':').next().unwrap_or_default().split('.').collect();
    if four.len() == 4 && four.iter().all(|part| part.parse::<u8>().is_ok()) {
        return true;
    }
    let host = bare.split(']').next().unwrap_or_default();
    host.matches(':').count() >= 2
        && host.contains("::") | (host.matches(':').count() == 7)
        && host.bytes().all(|byte| byte.is_ascii_hexdigit() || byte == b':')
}

fn short_id(word: &str) -> Option<String> {
    let lengths: Vec<usize> = word.split('-').map(str::len).collect();
    let is_id = lengths == [8, 4, 4, 4, 12] && word.bytes().all(|byte| byte == b'-' || byte.is_ascii_hexdigit());
    is_id.then(|| format!("<id {}>", &word[..NAME]))
}

/// `report.docx`, but neither `0.12.0` nor `e.g.`
fn looks_like_a_file(word: &str) -> bool {
    word.rsplit_once('.').is_some_and(|(name, end)| {
        name.chars().count() > 1
            && (1..=8).contains(&end.len())
            && end.bytes().all(|byte| byte.is_ascii_alphanumeric())
            && end.bytes().any(|byte| byte.is_ascii_alphabetic())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(time: &str) -> ZonedDateTime {
        format!("{time}[Europe/Moscow]").parse().unwrap()
    }

    fn log(folder: &Path, day: &str) -> Log {
        Log { folder: folder.to_owned(), day: day.parse().unwrap(), seen: HashMap::new() }
    }

    #[test]
    fn what_was_written_down_can_be_read_by_eyes_and_taken_apart_again() {
        let dir = tempfile::tempdir().unwrap();
        let mut log = log(dir.path(), "2026-12-25");
        log.add(&at("2026-12-25T16:31:02.123+03:00"), "app", "started", "", false);
        log.add(&at("2026-12-25T16:31:05+03:00"), "page chat", "TypeError: x is null\nin Lane", "  at Lane\n\n", true);
        let written = std::fs::read_to_string(dir.path().join("2026-12-25.log")).unwrap();
        let lines: Vec<&str> = written.lines().collect();
        assert_eq!(lines[0], format!("2026-12-25 16:31:02.123+03:00  event  {VERSION}  app  started"));
        assert_eq!(
            lines[1..],
            [
                &*format!("2026-12-25 16:31:05.000+03:00  mistake  {VERSION}  page chat  TypeError: x is null"),
                "    in Lane",
                "      at Lane",
            ]
        );
        let [second, first] = &last_in(dir.path(), 10)[..] else { panic!("{written}") };
        assert_eq!((first.mistake, &*first.what, &*first.trace), (false, "started", ""));
        assert_eq!((&*second.place, second.times, &*second.trace), ("page chat", 1, "in Lane\n  at Lane\n"));
        assert_eq!(last_in(dir.path(), 1).len(), 1);
    }

    #[test]
    fn a_mistake_that_comes_a_thousand_times_takes_a_few_lines_and_says_how_often() {
        let dir = tempfile::tempdir().unwrap();
        let mut log = log(dir.path(), "2026-12-25");
        for _ in 0..1000 {
            log.add(&at("2026-12-25T10:00:00+03:00"), "core line:1", "the line did not go on", "", true);
            log.add(&at("2026-12-25T10:00:00+03:00"), "core line:2", "neither did this one", "", true);
        }
        let mut times: Vec<u32> = last_in(dir.path(), 1000)
            .iter()
            .filter(|entry| entry.place == "core line:1")
            .map(|entry| entry.times)
            .collect();
        times.reverse();
        let tens = |by: u32| (1..=9).map(move |n| n * by);
        let expected: Vec<u32> =
            (1..=3).chain(4..=9).filter(|n| *n <= 9).chain(tens(10)).chain(tens(100)).chain([1000]).collect();
        assert_eq!(times, expected);
        // On another day it is said again.
        log.add(&at("2026-12-26T10:00:00+03:00"), "core line:1", "the line did not go on", "", true);
        assert_eq!((last_in(dir.path(), 1)[0].times, &last_in(dir.path(), 1)[0].at[..10]), (1, "2026-12-26"));
    }

    #[test]
    fn a_week_is_kept_and_what_is_not_ours_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["2026-12-18.log", "2026-12-19.log", "2026-12-25.log", "notes.log", "2026-12-01.txt"] {
            std::fs::write(dir.path().join(name), "x").unwrap();
        }
        sweep(dir.path(), "2026-12-25".parse().unwrap());
        let mut left: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|file| file.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["2026-12-01.txt", "2026-12-19.log", "2026-12-25.log", "notes.log"]);
    }

    #[test]
    fn a_day_on_which_everything_goes_wrong_does_not_fill_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let mut log = log(dir.path(), "2026-12-25");
        let trace = "a line of a trace\n".repeat(400);
        for n in 0..1000 {
            log.add(&at("2026-12-25T10:00:00+03:00"), "page chat", &format!("mistake number {n}"), &trace, true);
        }
        let size = std::fs::metadata(dir.path().join("2026-12-25.log")).unwrap().len();
        assert!((LARGEST..LARGEST + 20_000).contains(&size), "{size}");
    }

    #[test]
    fn nothing_of_the_person_gets_into_the_log() {
        for (said, left) in [
            ("no file: /Users/anna/Документы/Договор Иванов.docx: No such file", "no file: <path>: No such file"),
            ("cannot read ~/work/plan.md (os error 2)", "cannot read <path> (os error 2)"),
            ("the draft «Письмо Антону» is gone", "the draft «…» is gone"),
            (r#"invalid type: string "Привет, \"Аня\"", expected u32"#, r#"invalid type: string "…", expected u32"#),
            (r#"expected value at "Он сказал, что"#, r#"expected value at "…"#),
            ("open 'мой план.txt' failed, don't retry", "open '…' failed, don't retry"),
            ("connect to 192.168.1.7:443 failed after 16:31:02", "connect to <address> failed after 16:31:02"),
            ("dial [fe80::1c2:3]:443", "dial <address>"),
            ("/Users/anna/my secret plan/notes.txt was not found", "<path> was not found"),
            ("copied ~/a b/c.txt to /Volumes/Disk One/d (2 files)", "copied <path> to <path> (2 files)"),
            ("lookup gorynych.tail1a2b3c.ts.net: no such host", "lookup <address>: no such host"),
            ("https://api.anthropic.com/v1/messages said 529", "<address> said 529"),
            ("no answer from api.anthropic.com:443", "no answer from api.anthropic.com:443"),
            ("Local: →http://localhost:5173", "Local: <address>"),
            ("not there：https://example.com/a", "not <address>"),
            ("mail to anna@example.com was refused", "mail to <mail> was refused"),
            ("key sk-ant-api03-abc is wrong", "key <key> is wrong"),
            ("Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "Bearer <key>"),
            ("chat 3f2a9c1e-8d4b-4c1a-9f00-aabbccddeeff has no member", "chat <id 3f2a9c1e> has no member"),
            ("report.docx is open elsewhere, 0.12.0", "<name> is open elsewhere, 0.12.0"),
            ("gorynych.db is locked by anna", "gorynych.db is locked by <name>"),
            ("Программа закрылась посреди ответа", "Программа закрылась посреди ответа"),
        ] {
            assert_eq!(clean_for(said, Speaker::Us, Some("anna")), left);
        }
    }

    #[test]
    fn of_a_mistake_of_the_page_the_place_in_our_code_stays() {
        for (said, left) in [
            (
                "undefined is not an object (evaluating 'e.events.at(-1).body')",
                "undefined is not an object (evaluating 'e.events.at(-1).body')",
            ),
            (
                "Lane@https://gorynych.tail1a2b3c.ts.net/assets/chat-Cok_G2.js:1:2345",
                "Lane@assets/chat-Cok_G2.js:1:2345",
            ),
            (
                "    at Lane (http://127.0.0.1:8800/assets/chat-Cok_G2.js:1:2)",
                "    at Lane (assets/chat-Cok_G2.js:1:2)",
            ),
            (r#"Unexpected token, "Привет, Аня" is not valid JSON"#, r#"Unexpected token, "…" is not valid JSON"#),
            ("no key 'Письмо Антону'", "no key '…'"),
        ] {
            assert_eq!(clean_for(said, Speaker::Page, Some("anna")), left);
        }
    }

    #[test]
    fn of_a_helper_that_broke_the_place_stays_and_of_a_program_it_does_not() {
        let said = "panic: no net\n\nnet/http.(*conn).serve(...)\n\t/Users/anna/work/helpers/tunnel/main.go:120 +0x1d";
        let left = clean_for(said, Speaker::Helper, Some("anna"));
        assert_eq!(left, "panic: no net\n\nnet/http.(*conn).serve(...)\n\twork/helpers/tunnel/main.go:120");
        assert_eq!(clean_for("at /Users/anna/shop/pay.go:12", Speaker::Program, None), "at <path>");
    }

    #[test]
    fn a_place_says_which_chat_it_was_in_and_only_this_mac_knows_that_chat() {
        let named = |place: &str| Entry {
            at: String::new(),
            version: String::new(),
            mistake: true,
            times: 1,
            place: place.into(),
            what: String::new(),
            trace: String::new(),
        };
        let place = about("page thread", Some("3f2a9c1e-8d4b-4c1a-9f00-aabbccddeeff"));
        assert_eq!((&*place, named(&place).name()), ("page thread 3f2a9c1e", Some("3f2a9c1e")));
        // What is no name of ours is not written down.
        for told in [None, Some("Письмо Антону"), Some("../../etc/passwd"), Some("3f2a9c1e")] {
            assert_eq!(about("page thread", told), "page thread");
        }
        for place in ["app", "core line:349", "service POST /api/trouble", "panic tests/log.rs:12"] {
            assert_eq!(named(place).name(), None, "{place}");
        }
    }

    #[test]
    fn a_place_is_called_by_its_part_and_its_file() {
        assert_eq!(place("gorynych_core::line", 349), "core line:349");
        assert_eq!(place("gorynych_server::api", 7), "service api:7");
        assert_eq!(place("gorynych_mac::app", 1), "app app:1");
        assert_eq!(tail_of("/Users/x/work/crates/core/src/line.rs:12"), "core/src/line.rs:12");
        assert_eq!(tail_of("crates/core/src/line.rs:12"), "core/src/line.rs:12");
    }
}
