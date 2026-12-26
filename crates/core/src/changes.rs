//! What has changed in the folder of a chat since the chat began: which lines, whose they are, why they were written, and what
//! was said about them. git knows the lines and the chat knows the rest. Nothing of it is kept: it is put together anew for a
//! page that asks, and only the words of the chat are remembered as far as they were read.
//!
//! Here is also the one place where the person writes into a file of the project by hand. It is written only when it is still
//! the file that the person has seen, and it becomes an event of the chat, so that the agents hear of it.

use std::collections::{HashMap, HashSet};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context as _, Result, bail};
use serde::Serialize;
use similar::{ChangeTag, TextDiff};

use crate::core::Core;
use crate::kinds::{self, Kind};
use crate::model::{Body, ChatEvent};
use crate::names;
use crate::papers::{self, Open, Reach, WRITES, Why};
use crate::tools;
use crate::trees::{git, say as ask_git};
use crate::word;

/// What stands in the folder now, beside what stood there when the chat began.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// Without git nobody knows how the files were before.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub no_git: bool,
    /// Those that agents of this chat have written first, in the order in which they did it, then all others.
    pub files: Vec<Change>,
    /// There are more than anybody would read.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub more: bool,
}

/// A file that is not as it was.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// The whole of it. Every request for the file takes this.
    pub path: String,
    /// Inside of the folder of the chat.
    pub name: String,
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<State>,
    /// How it was called before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    /// In lines.
    pub added: usize,
    pub removed: usize,
    /// Another one as soon as the file is another one. Missing when the file is gone.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// What was done to it in this chat, the oldest first, as far as something of it is still seen. Empty when nobody here has
    /// said so: a command has changed it, or somebody else.
    pub steps: Vec<Step>,
    pub places: Vec<Place>,
    /// What was said about a line of it.
    pub said: Vec<Remark>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub but: Option<But>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    New,
    Gone,
    Moved,
}

/// Why its lines are not told.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum But {
    /// Keys and logins.
    Secret,
    /// A picture and the like.
    Binary,
    /// There is too much of it. A page that wants it all the same asks for this file alone.
    Large,
}

/// One action of somebody who has written into the file.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub seq: i64,
    /// Missing for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    pub at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<Reason>,
}

/// What an agent has said right before it did something, or, if it did it in silence, after it.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Reason {
    pub seq: i64,
    pub text: String,
}

/// Lines that have changed, with a few around them.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Place {
    /// The number of its first line before and now.
    pub old: u32,
    pub now: u32,
    pub lines: Vec<Line>,
}

/// `" "`, `"+"` or `"-"`, the words, and by which of the steps it has come or gone.
pub type Line = (char, String, Option<usize>);

/// Somebody has named a line of a file and said something about it.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Remark {
    pub seq: i64,
    /// Missing for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    pub at: String,
    /// The number that it had then.
    pub line: u32,
    /// The last one, when several were meant.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<u32>,
    pub text: String,
}

/// So many files are told about, and so many lines of all of them together.
const MOST_FILES: usize = 300;
const MOST_LINES: usize = 6000;
/// What stands in one line of a packed script nobody reads to its end.
const LONGEST_LINE: usize = 2000;
const LONGEST_REASON: usize = 400;
const LONGEST_REMARK: usize = 1200;
/// Of so many chats it is remembered what was read out of them. Nobody looks at the code of more at a time.
const MOST_CHATS: usize = 12;

/// A repository may name programs that git has to run for it, and agents can write there as well. None of them is started.
const STILL: [&str; 4] = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off"];
const PLAINLY: [&str; 5] = ["--no-color", "--no-ext-diff", "--no-textconv", "--relative", "-M"];

/// What was read out of the events of one chat so far.
#[derive(Clone, Default)]
pub(crate) struct Told {
    read: i64,
    acts: Vec<Act>,
    said: Vec<Said>,
    /// The last words of everybody who is in the middle of an answer.
    words: HashMap<String, Reason>,
    /// Acts that were done in silence, until somebody says a word about them.
    silent: HashMap<String, Vec<usize>>,
}

#[derive(Clone)]
struct Act {
    step: Step,
    /// The files, as they stand in its title.
    files: Vec<String>,
    added: HashSet<String>,
    removed: HashSet<String>,
}

#[derive(Clone)]
struct Said {
    path: String,
    remark: Remark,
}

impl Told {
    fn hear(&mut self, event: &ChatEvent) {
        self.read = event.seq;
        let member = event.member_id.clone();
        match &event.body {
            Body::Tool { name, title, detail, failed: false, .. } if WRITES.contains(&name.as_str()) => {
                let why = member.as_ref().and_then(|member| self.words.get(member)).cloned();
                if let Some(member) = member.as_ref().filter(|_| why.is_none()) {
                    self.silent.entry(member.clone()).or_default().push(self.acts.len());
                }
                let (added, removed) = lines_in(detail.as_deref().unwrap_or_default());
                self.acts.push(Act {
                    step: Step { seq: event.seq, member_id: member, at: event.at.clone(), why },
                    files: title.split(", ").map(str::to_owned).collect(),
                    added,
                    removed,
                });
            }
            Body::Answer { text } => {
                if let Some(member) = &member {
                    for act in self.silent.remove(member).unwrap_or_default() {
                        self.acts[act].step.why =
                            block(text, true).map(|text| Reason { seq: event.seq, text: short(&text, LONGEST_REASON) });
                    }
                    if let Some(last) = block(text, false) {
                        let last = Reason { seq: event.seq, text: short(&last, LONGEST_REASON) };
                        self.words.insert(member.clone(), last);
                    }
                }
                self.note(event, names::in_answer(text), text);
            }
            Body::User { text, .. } => self.note(event, names::in_words(text), text),
            // What was said in the answer before says nothing about what is done in the next one.
            Body::Turn { .. } => {
                if let Some(member) = &member {
                    self.words.remove(member);
                    self.silent.remove(member);
                }
            }
            _ => {}
        }
    }

    fn note(&mut self, event: &ChatEvent, places: Vec<names::Place>, text: &str) {
        for place in places {
            let Some((reading, line)) = place.readings.iter().find_map(|reading| Some((reading, reading.line?))) else {
                continue;
            };
            let remark = Remark {
                seq: event.seq,
                member_id: event.member_id.clone(),
                at: event.at.clone(),
                line,
                to: last_line(&reading.said).filter(|to| *to > line),
                text: short(&about(text, place.at), LONGEST_REMARK),
            };
            self.said.push(Said { path: reading.path.clone(), remark });
        }
    }
}

fn short(text: &str, most: usize) -> String {
    match text.char_indices().nth(most) {
        Some((end, _)) => format!("{}…", text[..end].trim_end()),
        None => text.to_owned(),
    }
}

/// The first or the last piece of what was said that is no code.
fn block(text: &str, is_first: bool) -> Option<String> {
    let mut blocks = Vec::new();
    let mut is_code = false;
    let mut block: Vec<&str> = Vec::new();
    for line in text.lines().chain([""]) {
        if line.trim_start().starts_with("```") {
            is_code = !is_code;
            block.clear();
        } else if is_code {
        } else if line.trim().is_empty() {
            if !block.is_empty() {
                blocks.push(std::mem::take(&mut block).join("\n"));
            }
        } else {
            block.push(line.trim_end());
        }
    }
    if is_first { blocks.into_iter().next() } else { blocks.pop() }
}

/// The sign of a point in a list, with the room behind it.
fn point(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    let rest = if (1..=3).contains(&digits) {
        line[digits..].strip_prefix(['.', ')'])?
    } else {
        line.strip_prefix(['-', '*', '•'])?
    };
    rest.strip_prefix(' ').map(str::trim_start)
}

/// `app.tsx:42-50`, `app.tsx#L42-L50`.
fn last_line(said: &str) -> Option<u32> {
    let (_, last) = said.rsplit_once(['-', '–'])?;
    last.trim_start_matches('L').parse().ok()
}

/// A line that is only the name of a place, as the page writes it over what the person has to say: `src/app.tsx:42`.
fn is_name(line: &str) -> bool {
    let bare = line.trim_matches(['"', '«', '»', '`']);
    let is_whole = bare.len() < line.len() || !line.contains(' ');
    let number = bare.rsplit_once(':').map(|(_, number)| number).unwrap_or_default();
    is_whole && !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-')
}

/// What is said around a name: the point of a list, or the paragraph. A line that is only a name, and the lines of the file that
/// are quoted under it, are what is spoken of and not what is said.
fn about(text: &str, at: usize) -> String {
    let lines: Vec<&str> = text.split('\n').map(str::trim).collect();
    let is_border = |line: &str| line.is_empty() || line.starts_with('#') || line.starts_with("```");
    let here = text[..at].matches('\n').count();
    let mut first = here;
    while first > 0 && point(lines[first]).is_none() && !is_border(lines[first - 1]) {
        first -= 1;
    }
    let mut end = here + 1;
    while end < lines.len() && !is_border(lines[end]) && point(lines[end]).is_none() {
        end += 1;
    }
    let is_said = |line: &&str| !is_name(line) && !line.starts_with("> ") && *line != ">";
    let words = lines[first..end].iter().map(|line| point(line).unwrap_or(line));
    words.filter(is_said).collect::<Vec<_>>().join("\n")
}

/// Which lines have come and which have gone, by what a program says of its edit: a unified difference, the old words and the
/// new ones under the name of the file, or, of a new file, only what is in it.
fn lines_in(detail: &str) -> (HashSet<String>, HashSet<String>) {
    let (mut added, mut removed) = (HashSet::new(), HashSet::new());
    let lines: Vec<&str> = detail.lines().collect();
    let kept = |line: &str| line.trim_end().to_owned();
    if let Some(first) = lines.iter().position(|line| line.starts_with("@@ ")) {
        for line in &lines[first..] {
            match line.split_at_checked(1) {
                Some(("+", line)) => _ = added.insert(kept(line)),
                Some(("-", line)) => _ = removed.insert(kept(line)),
                _ => {}
            }
        }
        return (added, removed);
    }
    let is_pair = |line: &&str| line.starts_with("- ") || line.starts_with("+ ") || ["-", "+"].contains(line);
    if !(lines.len() > 2 && lines[1].is_empty() && is_pair(&lines[2])) {
        return (lines.into_iter().map(kept).collect(), removed);
    }
    // An agent repeats lines around the place that it changes. Those are in both and nobody has written them now.
    for both in lines.chunk_by(|one, next| is_pair(one) == is_pair(next)).filter(|lines| is_pair(&lines[0])) {
        let of = |sign: char| {
            both.iter()
                .filter_map(move |line| line.strip_prefix(sign))
                .map(|line| line.strip_prefix(' ').unwrap_or(line))
        };
        let (old, new): (Vec<&str>, Vec<&str>) = (of('-').collect(), of('+').collect());
        for change in TextDiff::from_slices(&old, &new).iter_all_changes() {
            match change.tag() {
                ChangeTag::Insert => _ = added.insert(kept(change.value())),
                ChangeTag::Delete => _ = removed.insert(kept(change.value())),
                ChangeTag::Equal => {}
            }
        }
    }
    (added, removed)
}

/// `}` and `</p>` stand everywhere and say nothing about who has written them.
fn says_something(line: &str) -> bool {
    line.chars().filter(|letter| letter.is_alphanumeric()).count() > 3
}

/// Says of every line by which act it has come or gone: the last one that has such a line. What stands between such lines goes
/// with them, and what is left, like lines that a formatter has broken anew, with the last act of all.
fn sign(places: &mut [Place], acts: &[&Act]) {
    let Some(last) = acts.len().checked_sub(1) else { return };
    let whose = |sign: char, words: &str| {
        let words = words.trim_end();
        let has = |act: &&Act| if sign == '+' { act.added.contains(words) } else { act.removed.contains(words) };
        if says_something(words) { acts.iter().rposition(has) } else { None }
    };
    for place in places {
        for run in place.lines.chunk_by_mut(|one, next| (one.0 == ' ') == (next.0 == ' ')) {
            if run[0].0 == ' ' {
                continue;
            }
            for (sign, words, by) in run.iter_mut() {
                *by = whose(*sign, words);
            }
            let mut near = run.iter().find_map(|line| line.2).unwrap_or(last);
            for (_, _, by) in run {
                near = *by.get_or_insert(near);
            }
        }
    }
}

/// A file that is not as it was, as git names it.
#[derive(Clone, PartialEq, Debug, Default)]
struct Found {
    name: String,
    from: Option<String>,
    state: Option<State>,
    /// git does not know it yet, so it is read by us.
    is_unknown: bool,
}

/// `git diff --raw -z`.
fn listed(said: &str) -> Vec<Found> {
    let mut files = Vec::new();
    let mut words = said.split('\0').filter(|word| !word.is_empty());
    while let Some(head) = words.next() {
        let Some(name) = words.next().map(str::to_owned) else { break };
        // `:100644 100644 1a2b 0000 M`
        let mut found = Found { name, ..Found::default() };
        match head.rsplit(' ').next().and_then(|state| state.chars().next()) {
            Some('A') => found.state = Some(State::New),
            Some('D') => found.state = Some(State::Gone),
            Some('R' | 'C') => {
                let Some(name) = words.next() else { break };
                (found.state, found.from) =
                    (Some(State::Moved), Some(std::mem::replace(&mut found.name, name.to_owned())));
            }
            _ => {}
        }
        files.push(found);
    }
    files
}

/// `git diff --numstat -z`: how many lines have come and gone, by the name of the file. `None` for what is no text.
fn counted(said: &str) -> HashMap<String, Option<(usize, usize)>> {
    let mut counts = HashMap::new();
    let mut words = said.split('\0').filter(|word| !word.is_empty());
    while let Some(count) = words.next() {
        let mut parts = count.splitn(3, '\t');
        let mut number = || parts.next().and_then(|word| word.parse::<usize>().ok());
        let count = (number(), number());
        let name = match parts.next().unwrap_or_default() {
            // The old name and the new one follow.
            "" => words.nth(1).unwrap_or_default(),
            name => name,
        };
        counts.insert(name.to_owned(), count.0.zip(count.1));
    }
    counts
}

/// What `git diff` prints, file by file.
fn places_in(said: &str) -> Vec<Vec<Place>> {
    let mut files: Vec<Vec<Place>> = Vec::new();
    let mut is_inside = false;
    for line in said.split('\n') {
        if line.starts_with("diff --git ") {
            files.push(Vec::new());
            is_inside = false;
            continue;
        }
        let Some(file) = files.last_mut() else { continue };
        if let Some(head) = line.strip_prefix("@@ -") {
            // `12,7 +12,9 @@ where it is`
            let number = |part: Option<&str>| part.and_then(|part| part.split(',').next()?.parse().ok()).unwrap_or(0);
            let mut parts = head.split(' ');
            let (old, now) = (number(parts.next()), number(parts.next().and_then(|part| part.strip_prefix('+'))));
            file.push(Place { old, now, lines: Vec::new() });
            is_inside = true;
        } else if is_inside && let Some(place) = file.last_mut() {
            let Some(sign) = line.chars().next().filter(|sign| [' ', '+', '-'].contains(sign)) else { continue };
            place.lines.push((sign, one_line(&line[1..]), None));
        }
    }
    files
}

fn one_line(line: &str) -> String {
    short(line.strip_suffix('\r').unwrap_or(line), LONGEST_LINE)
}

fn all_new(text: &str) -> Vec<Place> {
    let lines: Vec<Line> = text.lines().map(|line| ('+', one_line(line), None)).collect();
    if lines.is_empty() { Vec::new() } else { vec![Place { old: 0, now: 1, lines }] }
}

/// What the page has seen is not what is there any more.
#[derive(Debug)]
pub struct Outdated;

impl std::fmt::Display for Outdated {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(word!(
            "Файл успел измениться. Посмотри, что в нём теперь, и сделай ещё раз",
            "The file has changed meanwhile. Look at what is in it now and do it again"
        ))
    }
}

impl std::error::Error for Outdated {}

/// What the person has written into a file.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Mended {
    pub version: String,
    /// The lines that stood there before. With them it can be undone.
    pub was: Vec<String>,
}

/// Where the lines `from` to `to` begin and end, in bytes, and what ends a line here. They are counted from 1. With `to` right
/// before `from` it is the place between two lines.
fn span(bytes: &[u8], from: usize, to: usize) -> Option<(usize, usize, &'static [u8])> {
    let mut starts = vec![0];
    starts.extend(bytes.iter().enumerate().filter(|(_, byte)| **byte == b'\n').map(|(at, _)| at + 1));
    // Behind the last end of a line there is no line any more.
    let lines = starts.len() - usize::from(starts.last() == Some(&bytes.len()));
    if from == 0 || from > lines + 1 || to > lines || to + 1 < from {
        return None;
    }
    let start = |line: usize| starts.get(line - 1).copied().unwrap_or(bytes.len());
    let end: &[u8] = if bytes.windows(2).any(|pair| pair == b"\r\n") { b"\r\n" } else { b"\n" };
    Some((start(from), if to < from { start(from) } else { start(to + 1) }, end))
}

/// The bytes with other lines in one place. Everything else stays as it is, also how the last line ends.
fn mended(bytes: &[u8], from: usize, to: usize, lines: &[String]) -> Option<(Vec<u8>, Vec<String>)> {
    let (start, stop, end) = span(bytes, from, to)?;
    let old = &bytes[start..stop];
    let was = std::str::from_utf8(old).ok()?.lines().map(str::to_owned).collect();
    let mut new = bytes[..start].to_vec();
    // The last line has no end of its own, and now another one follows.
    if !lines.is_empty() && !new.is_empty() && !new.ends_with(b"\n") {
        new.extend(end);
    }
    let is_last = stop == bytes.len();
    for (place, line) in lines.iter().enumerate() {
        new.extend(line.as_bytes());
        let ends_like_before = !old.is_empty() && !old.ends_with(b"\n");
        if !(is_last && ends_like_before && place + 1 == lines.len()) {
            new.extend(end);
        }
    }
    new.extend(&bytes[stop..]);
    Some((new, was))
}

/// Some files in a project are orders for a program: what git runs by itself, or what an agent may do without asking. They are read
/// here and written elsewhere.
pub(crate) fn is_order(name: &Path) -> bool {
    let parts: Vec<String> = name.components().map(|part| part.as_os_str().to_string_lossy().to_lowercase()).collect();
    let is_in = |folder: &str| parts.iter().any(|part| part == folder);
    is_in(".git")
        || is_in(".husky")
        || is_in(".claude")
        || is_in(".codex")
        || is_in(".gemini")
        || parts.last().is_some_and(|name| name == ".mcp.json")
}

fn no_order(name: &Path) -> Result<()> {
    if is_order(name) {
        bail!(word!(
            "Этот файл управляет программами, поэтому руками его меняют в редакторе, а не здесь",
            "This file tells programs what to do, so it is changed by hand in an editor and not here"
        ));
    }
    Ok(())
}

impl Core {
    fn told(&self, chat: &str) -> Result<Arc<Told>> {
        let known = self.changes().get(chat).cloned().unwrap_or_default();
        // Also what was put aside: the lines that were written then are still there.
        let news = self.lock().store.ever_after(chat, known.read)?;
        if news.is_empty() {
            return Ok(known);
        }
        let mut told = Arc::unwrap_or_clone(known);
        news.iter().for_each(|event| told.hear(event));
        let told = Arc::new(told);
        let mut all = self.changes();
        if all.len() >= MOST_CHATS {
            all.clear();
        }
        all.insert(chat.to_owned(), told.clone());
        Ok(told)
    }

    /// What has changed in the folder of a chat, or only what has changed in one file of it, and then all of that.
    pub async fn changes_of(self: &Arc<Self>, chat: &str, only: Option<&str>) -> Result<Changes> {
        let reach = self.reach(chat)?;
        let folder = reach.folder().to_owned();
        if !git(&folder, &["rev-parse", "--is-inside-work-tree"]).await?.status.success() {
            return Ok(Changes { no_git: true, ..Changes::default() });
        }
        let begun = self.lock().store.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?.created;
        let base = before(&folder, &begun).await?;
        let told = self.told(chat)?;

        let ask = async |words: &[&str], names: &[String]| {
            let names: Vec<&str> = names.iter().map(String::as_str).collect();
            ask_git(&folder, &[&STILL[..], &["diff"], words, &PLAINLY, &[&base, "--"], &names].concat()).await
        };
        let mut found = listed(&ask(&["--raw", "-z"], &[]).await?);
        let unknown = [&STILL[..], &["ls-files", "--others", "--exclude-standard", "-z"]].concat();
        let unknown = ask_git(&folder, &unknown).await?;
        // A folder that is a repository of its own ends with a slash.
        let unknown = unknown.split('\0').filter(|name| !name.is_empty() && !name.ends_with('/'));
        found.extend(unknown.map(|name| Found {
            name: name.to_owned(),
            state: Some(State::New),
            is_unknown: true,
            ..Found::default()
        }));
        if let Some(only) = only {
            found.retain(|file| folder.join(&file.name) == Path::new(only));
        }

        let by_whom = |file: &Found| -> Vec<&Act> {
            let places: Vec<PathBuf> =
                [Some(&file.name), file.from.as_ref()].into_iter().flatten().map(|name| folder.join(name)).collect();
            let is_it = |said: &String| reach.whole(said).iter().any(|path| places.contains(path));
            told.acts.iter().filter(|act| act.files.iter().any(is_it)).collect()
        };
        let mut files: Vec<(Found, Vec<&Act>)> = found.into_iter().map(|file| (file.clone(), by_whom(&file))).collect();
        // Those of this chat in the order in which they were written. The others stay as git tells them, by their names.
        files.sort_by_key(|(_, acts)| acts.first().map_or(i64::MAX, |act| act.step.seq));
        let more = files.len() > MOST_FILES;
        files.truncate(MOST_FILES);

        let is_secret = |file: &Found| {
            [Some(&file.name), file.from.as_ref()]
                .into_iter()
                .flatten()
                .any(|name| papers::is_secret(&folder.join(name)))
        };
        // A name may have a star in it, and is no pattern.
        let exactly = |files: &[&Found]| -> Vec<String> {
            let names = files.iter().flat_map(|file| [file.from.as_ref(), Some(&file.name)]).flatten();
            names.map(|name| format!(":(literal){name}")).collect()
        };
        let known: Vec<&Found> =
            files.iter().map(|(file, _)| file).filter(|file| !file.is_unknown && !is_secret(file)).collect();
        let counts = if known.is_empty() {
            HashMap::new()
        } else {
            counted(&ask(&["--numstat", "-z"], &exactly(&known)).await?)
        };
        let mut left = if only.is_some() { usize::MAX } else { MOST_LINES };
        let fits = known.into_iter().filter(|file| {
            let Some(Some((added, removed))) = counts.get(&file.name) else { return false };
            let takes = added + removed <= left;
            left -= if takes { added + removed } else { 0 };
            takes
        });
        let fits: Vec<&Found> = fits.collect();
        let mut places: HashMap<&str, Vec<Place>> = HashMap::new();
        if !fits.is_empty() {
            let said = places_in(&ask(&["--unified=3"], &exactly(&fits)).await?);
            // They come by their names, and the names are written in too many ways to be read.
            let mut names: Vec<&str> = fits.iter().map(|file| file.name.as_str()).collect();
            names.sort_unstable();
            if names.len() == said.len() {
                places.extend(names.into_iter().zip(said));
            }
        }

        let said: Vec<(Vec<PathBuf>, &Remark)> =
            told.said.iter().map(|said| (reach.whole(&said.path), &said.remark)).collect();
        let mut changes = Changes { more, ..Changes::default() };
        for (file, acts) in &files {
            let path = folder.join(&file.name);
            let count = counts.get(&file.name).copied().flatten().unwrap_or_default();
            let mut change = Change {
                name: file.name.clone(),
                kind: kinds::by_name(&file.name),
                state: file.state,
                from: file.from.clone(),
                added: count.0,
                removed: count.1,
                version: None,
                steps: Vec::new(),
                places: places.remove(file.name.as_str()).unwrap_or_default(),
                said: said.iter().filter(|(whole, _)| whole.contains(&path)).map(|(_, said)| (*said).clone()).collect(),
                but: None,
                path: path.to_string_lossy().into_owned(),
            };
            if is_secret(file) {
                change.but = Some(But::Secret);
            } else {
                if !file.is_unknown && change.places.is_empty() && count != (0, 0) {
                    change.but = Some(But::Large);
                } else if counts.get(&file.name) == Some(&None) {
                    change.but = Some(But::Binary);
                }
                look(&reach, &path, file, &mut change, &mut left).await;
            }
            sign(&mut change.places, acts);
            keep_steps(&mut change, acts);
            changes.files.push(change);
        }
        Ok(changes)
    }

    /// Puts other lines in the place of some lines of a file, by the hand of the person. `version` is the file that they have seen.
    pub async fn mend(
        self: &Arc<Self>,
        chat: &str,
        path: &str,
        version: &str,
        from: usize,
        to: usize,
        lines: Vec<String>,
    ) -> Result<Mended> {
        if self.lock().store.chat(chat)?.is_none_or(|chat| chat.deleted.is_some()) {
            bail!(word!("Чат в корзине. Верни его, чтобы продолжить", "The chat is in the trash. Restore it to go on"));
        }
        let reach = self.reach(chat)?;
        let top = reach.folder().to_owned();
        let name = Path::new(path).strip_prefix(&top).map_err(|_| Why::NotNamed)?.to_owned();
        no_order(&name)?;
        if lines.iter().any(|line| line.contains(['\n', '\r', '\0'])) {
            bail!("a line has no other lines in it");
        }
        let (place, folder) = (PathBuf::from(path), top.clone());
        let seen = version.to_owned();
        let new = lines.clone();
        let write = move || -> Result<(String, Vec<String>)> {
            let Open { mut file, about, real, .. } = reach.open_own(&place)?;
            // A link inside of the project may lead to a folder with notes. Those are read, and nobody writes there from here.
            let folder = folder.canonicalize().map_err(|_| Why::Gone)?;
            no_order(real.strip_prefix(folder).map_err(|_| Why::Gone)?)?;
            if papers::version_of(&about) != seen {
                return Err(Outdated.into());
            }
            let mut bytes = Vec::new();
            std::io::Read::read_to_end(&mut file, &mut bytes)?;
            if std::str::from_utf8(&bytes).is_err() {
                bail!(word!(
                    "Этот файл записан не в UTF-8, и здесь его не изменить",
                    "This file is not written in UTF-8 and cannot be changed here"
                ));
            }
            let (bytes, was) = mended(&bytes, from, to, &new).ok_or(Outdated)?;
            let folder = real.parent().context("a file without a folder")?;
            // Whole or not at all: it is written beside the old one and then takes its place.
            let failed = || word!("Не записалось", "Could not be written");
            let mut next = tempfile::Builder::new().prefix(".new-").tempfile_in(folder).context(failed())?;
            next.write_all(&bytes).context(failed())?;
            next.as_file().set_permissions(about.permissions())?;
            // An agent may have written meanwhile, and its work must not be lost.
            if real.metadata().map(|now| papers::version_of(&now)).ok().as_deref() != Some(seen.as_str()) {
                return Err(Outdated.into());
            }
            next.persist(&real).context(failed())?;
            Ok((papers::version_of(&real.metadata()?), was))
        };
        let (version, was) = tokio::task::spawn_blocking(write).await??;
        // It stands there now, and nothing that does not work from here on may say that it does not.
        self.has_written_by_hand(&top, Path::new(path));
        let detail = format!("{path}\n\n{}", tools::change(&was.join("\n"), &lines.join("\n")));
        let title = name.to_string_lossy().into_owned();
        let id = uuid::Uuid::new_v4().to_string();
        let name = word!("Правка", "Edit").to_owned();
        let detail = tools::detail(&detail);
        self.keep_done(chat, &Body::Tool { id, name, title, about: None, whole: None, detail, failed: false });
        Ok(Mended { version, was })
    }
}

/// The last commit from before the chat, or nothing at all when the chat is older than all of them.
async fn before(folder: &Path, begun: &str) -> Result<String> {
    let seconds = begun.parse::<jiff::Timestamp>().map_or(0, |begun| begun.as_second());
    let said = git(folder, &["rev-list", "-1", &format!("--before={seconds}"), "HEAD"]).await?;
    let commit = String::from_utf8_lossy(&said.stdout).trim().to_owned();
    if said.status.success() && !commit.is_empty() {
        return Ok(commit);
    }
    Ok(ask_git(folder, &["hash-object", "-t", "tree", "/dev/null"]).await?.trim().to_owned())
}

/// What the file itself says: its version, and, when git does not know it yet, everything that is in it.
async fn look(reach: &Reach, path: &Path, file: &Found, change: &mut Change, left: &mut usize) {
    if file.state == Some(State::Gone) {
        return;
    }
    let (reach, path, is_wanted) = (reach.clone(), path.to_owned(), file.is_unknown && *left > 0);
    let read = move || {
        let open = reach.open_own(&path)?;
        let text = is_wanted.then(|| open.text());
        Ok::<_, Why>((papers::version_of(&open.about), open.kind, text))
    };
    let (version, kind, text) = match tokio::task::spawn_blocking(read).await {
        Ok(Ok(seen)) => seen,
        // A key may lie in a file with any name.
        Ok(Err(Why::Secret)) => {
            (change.but, change.places) = (Some(But::Secret), Vec::new());
            return;
        }
        _ => {
            change.but = change.but.or(file.is_unknown.then_some(But::Binary));
            return;
        }
    };
    (change.version, change.kind) = (Some(version), kind);
    if !file.is_unknown {
        return;
    }
    change.but = match text {
        Some(Ok(text)) if !text.cut => {
            change.added = text.text.lines().count();
            if change.added <= *left {
                *left -= change.added;
                change.places = all_new(&text.text);
                None
            } else {
                Some(But::Large)
            }
        }
        Some(Err(_)) => Some(But::Binary),
        _ => Some(But::Large),
    };
}

/// Only those of which something is still seen. Where there are no lines to be seen, the last one of everybody.
fn keep_steps(change: &mut Change, acts: &[&Act]) {
    let mut seen: Vec<usize> = change.places.iter().flat_map(|place| &place.lines).filter_map(|line| line.2).collect();
    if seen.is_empty() {
        let is_last = |at: &usize| acts[at + 1..].iter().all(|later| later.step.member_id != acts[*at].step.member_id);
        seen.extend((0..acts.len()).filter(is_last));
    }
    seen.sort_unstable();
    seen.dedup();
    for line in change.places.iter_mut().flat_map(|place| &mut place.lines) {
        line.2 = line.2.and_then(|by| seen.binary_search(&by).ok());
    }
    change.steps = seen.into_iter().map(|at| acts[at].step.clone()).collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(seq: i64, member: Option<&str>, body: Body) -> ChatEvent {
        ChatEvent { seq, chat_id: "chat".into(), member_id: member.map(str::to_owned), at: format!("{seq}"), body }
    }

    fn edit(seq: i64, member: &str, title: &str, detail: &str) -> ChatEvent {
        let (id, name) = ("t".into(), "Правка".into());
        event(
            seq,
            Some(member),
            Body::Tool {
                id,
                name,
                title: title.into(),
                about: None,
                whole: None,
                detail: Some(detail.into()),
                failed: false,
            },
        )
    }

    fn answer(seq: i64, member: &str, text: &str) -> ChatEvent {
        event(seq, Some(member), Body::Answer { text: text.into() })
    }

    fn told(events: &[ChatEvent]) -> Told {
        let mut told = Told::default();
        events.iter().for_each(|event| told.hear(event));
        told
    }

    fn set(lines: &[&str]) -> HashSet<String> {
        lines.iter().map(|line| line.to_string()).collect()
    }

    #[test]
    fn what_an_edit_has_brought_is_read_from_every_way_in_which_programs_tell_it() {
        // Codex: a difference, and of a new file only what is in it.
        assert_eq!(lines_in("@@ -1,2 +1,2 @@\n same\n-old\n+new  "), (set(&["new"]), set(&["old"])));
        assert_eq!(lines_in("import a\n\nconst b = 1;\n").0, set(&["import a", "", "const b = 1;"]));
        // Claude Code and Antigravity: the old words and the new ones. What is in both was only repeated.
        let pair = "/p/a.ts\n\n- one\n- two\n- three\n+ one\n+ zwei\n+ three";
        assert_eq!(lines_in(pair), (set(&["zwei"]), set(&["two"])));
        let several = "/p/a.ts\n\n- a1\n+ b1\n\n/p/c.ts\n\n+ c1\n+ \n+ c2";
        assert_eq!(lines_in(several), (set(&["b1", "c1", "", "c2"]), set(&["a1"])));
        assert_eq!(lines_in(""), (set(&[]), set(&[])));
    }

    #[test]
    fn the_words_before_an_edit_say_why_and_those_after_it_when_there_were_none() {
        let turn = |seq, member| {
            event(seq, Some(member), Body::Turn { status: crate::model::TurnStatus::Done, problem: None })
        };
        let told = told(&[
            answer(
                1,
                "c",
                "Посмотрел код.\n\n```ts\nconst a = 1;\n```\n\nКрасный только про ошибки, поэтому цвет свой.",
            ),
            edit(2, "c", "a.css", "x"),
            edit(3, "x", "b.ts", "y"),
            edit(4, "x", "c.ts", "y"),
            answer(5, "x", "Готово: запись ждёт чтения.\n\nТесты прошли."),
            turn(6, "c"),
            edit(7, "c", "d.ts", "z"),
        ]);
        let why = |at: usize| told.acts[at].step.why.as_ref().map(|why| (why.seq, why.text.as_str()));
        assert_eq!(why(0), Some((1, "Красный только про ошибки, поэтому цвет свой.")));
        assert_eq!(
            (why(1), why(2)),
            (Some((5, "Готово: запись ждёт чтения.")), Some((5, "Готово: запись ждёт чтения.")))
        );
        assert_eq!(why(3), None, "what was said before the last answer had ended is about something else");
    }

    #[test]
    fn a_remark_is_the_point_or_the_paragraph_around_the_name_of_a_line() {
        let said = |text: &str| {
            told(&[answer(1, "x", text)])
                .said
                .into_iter()
                .map(|said| (said.path, said.remark.line, said.remark.text))
                .collect::<Vec<_>>()
        };
        let found = said(
            "Доработать\n\n1. Число вылезает: `src/cart.tsx:12`,\n   ширина задана жёстко.\n2. Шрифт не встроен.\n",
        );
        assert_eq!(
            found,
            [("src/cart.tsx".into(), 12, "Число вылезает: `src/cart.tsx:12`,\nширина задана жёстко.".into())]
        );
        let found = said("Начало.\n\nСмотри src/a.ts:3 и src/b.ts:4.\n\nКонец.");
        assert_eq!(
            found.iter().map(|(path, line, _)| (path.as_str(), *line)).collect::<Vec<_>>(),
            [("src/a.ts", 3), ("src/b.ts", 4)]
        );
        assert_eq!(found[1].2, "Смотри src/a.ts:3 и src/b.ts:4.");
        assert_eq!(said("Без строки: src/a.ts"), []);
        let to = |text: &str| told(&[answer(1, "x", text)]).said[0].remark.to;
        assert_eq!((to("`src/a-2.ts:3-8`"), to("src/a.ts#L3-L8"), to("src/a-2.ts:3")), (Some(8), Some(8), None));
    }

    #[test]
    fn a_note_of_the_person_is_told_without_the_name_and_the_lines_above_it() {
        let words = "src/tokens.css:9\n> --radius: 8px;\nСкругление не трогай.\n\n«мои файлы/план.md:3»\n> раз\nДва";
        let body =
            Body::User { text: words.into(), to: vec!["c".into()], files: Vec::new(), repeated: false, offered: false };
        let told = told(&[event(1, None, body)]);
        let said: Vec<_> =
            told.said.iter().map(|said| (said.path.as_str(), said.remark.line, said.remark.text.as_str())).collect();
        assert_eq!(said, [("src/tokens.css", 9, "Скругление не трогай."), ("мои файлы/план.md", 3, "Два")]);
    }

    fn line(sign: char, words: &str) -> Line {
        (sign, words.into(), None)
    }

    #[test]
    fn every_line_is_signed_by_whoever_has_written_it_last() {
        let acts = [
            edit(1, "c", "a.css", "/p/a.css\n\n+ --badge: teal;\n+ }\n+ --written-by-both: 1;"),
            edit(2, "x", "a.css", "/p/a.css\n\n- --radius: 6px;\n+ --radius: 8px;\n+ --written-by-both: 1;"),
        ];
        let told = told(&acts);
        let acts: Vec<&Act> = told.acts.iter().collect();
        let lines = vec![
            line(' ', ":root {"),
            line('+', "--badge: teal;"),
            line('+', "}"),
            line(' ', ""),
            line('-', "--radius: 6px;"),
            line('+', "--radius: 8px;  "),
            line(' ', "}"),
            line('+', "--line-of-nobody: 1;"),
            line(' ', "}"),
            line('+', "--written-by-both: 1;"),
        ];
        let mut places = [Place { old: 1, now: 1, lines }];
        sign(&mut places, &acts);
        let by: Vec<Option<usize>> = places[0].lines.iter().map(|line| line.2).collect();
        assert_eq!(by, [None, Some(0), Some(0), None, Some(1), Some(1), None, Some(1), None, Some(1)]);
        sign(&mut places, &[]);
    }

    #[test]
    fn git_is_read_however_a_file_is_called() {
        let raw = ":100644 100644 a b M\0src/a.ts\0:000000 100644 0 b A\0нов\"ый.ts\0:100644 100644 a b R087\0old.ts\0new.ts\0:100644 000000 a 0 D\0gone.ts\0";
        let files = listed(raw);
        let short: Vec<_> = files.iter().map(|file| (file.name.as_str(), file.from.as_deref(), file.state)).collect();
        assert_eq!(
            short,
            [
                ("src/a.ts", None, None),
                ("нов\"ый.ts", None, Some(State::New)),
                ("new.ts", Some("old.ts"), Some(State::Moved)),
                ("gone.ts", None, Some(State::Gone)),
            ]
        );
        let counts = counted("3\t1\tsrc/a.ts\0-\t-\tlogo.png\09\t0\t\0old.ts\0new.ts\0");
        assert_eq!((counts["src/a.ts"], counts["logo.png"], counts["new.ts"]), (Some((3, 1)), None, Some((9, 0))));
    }

    #[test]
    fn the_lines_of_a_difference_keep_their_numbers() {
        let said = "diff --git a/a b/a\nindex 1..2 100644\n--- a/a\n+++ b/a\n@@ -12,3 +12,4 @@ fn main() {\n same\n-old\r\n+new\r\n+--- not a head\n\\ No newline at end of file\n@@ -40 +41,0 @@\n-x\ndiff --git a/logo.png b/logo.png\nBinary files differ\n";
        let files = places_in(said);
        assert_eq!(files.len(), 2);
        assert_eq!((files[0][0].old, files[0][0].now, files[0][1].old, files[0][1].now), (12, 12, 40, 41));
        assert_eq!(
            files[0][0].lines,
            [line(' ', "same"), line('-', "old"), line('+', "new"), line('+', "--- not a head")]
        );
        assert_eq!(files[0][1].lines, [line('-', "x")]);
        assert_eq!(files[1], []);
    }

    fn put(text: &str, from: usize, to: usize, lines: &[&str]) -> Option<(String, Vec<String>)> {
        let lines: Vec<String> = lines.iter().map(|line| line.to_string()).collect();
        mended(text.as_bytes(), from, to, &lines).map(|(bytes, was)| (String::from_utf8(bytes).unwrap(), was))
    }

    #[test]
    fn only_the_lines_that_are_meant_are_written_anew() {
        let was = |lines: &[&str]| lines.iter().map(|line| line.to_string()).collect::<Vec<_>>();
        assert_eq!(put("a\nb\nc\n", 2, 2, &["x", "y"]), Some(("a\nx\ny\nc\n".into(), was(&["b"]))));
        assert_eq!(put("a\nb\nc\n", 2, 1, &["x"]), Some(("a\nx\nb\nc\n".into(), was(&[]))), "between two lines");
        assert_eq!(put("a\nb\nc\n", 4, 3, &["x"]), Some(("a\nb\nc\nx\n".into(), was(&[]))), "behind the last one");
        assert_eq!(put("a\nb\nc\n", 1, 3, &[]), Some((String::new(), was(&["a", "b", "c"]))));
        assert_eq!(
            put("a\r\nb\r\n", 1, 1, &["x"]),
            Some(("x\r\nb\r\n".into(), was(&["a"]))),
            "lines end as they do here"
        );
        assert_eq!(
            put("a\nb", 2, 2, &["x"]),
            Some(("a\nx".into(), was(&["b"]))),
            "the last line has no end of its own"
        );
        assert_eq!(put("a\nb", 3, 2, &["x"]), Some(("a\nb\nx\n".into(), was(&[]))));
        assert_eq!(put("", 1, 0, &["x"]), Some(("x\n".into(), was(&[]))));
        for (from, to) in [(0, 1), (2, 5), (6, 5), (5, 2)] {
            assert_eq!(put("a\nb\nc\n", from, to, &[]), None, "{from}..{to}");
        }
    }

    #[test]
    fn what_programs_take_for_orders_is_not_written_from_here() {
        for (name, yes) in [
            (".git/hooks/pre-commit", true),
            ("web/.git/config", true),
            (".claude/settings.json", true),
            (".mcp.json", true),
            ("src/app.tsx", false),
            ("CLAUDE.md", false),
            ("docs/.gitignore", false),
        ] {
            assert_eq!(is_order(Path::new(name)), yes, "{name}");
        }
    }
}
