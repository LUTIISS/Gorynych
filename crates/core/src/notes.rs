//! Notes of a project that lie in folders with context (`context.rs`): a vault of Obsidian, records of calls. They are read
//! here and never written.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use anyhow::{Context as _, Result};
use serde::Serialize;

use crate::context::{Access, Found};
use crate::core::Core;
use crate::search::{self, hit};
use crate::word;

const LONGEST: u64 = 600 * 1024;
/// More than anybody writes. Whoever connects everything there is does not wait for all of it.
pub const MOST_FILES: usize = 6_000;
const MOST_LOOKED_AT: usize = 200_000;
const MOST_BYTES: usize = 60 * 1024 * 1024;
const DEEPEST: usize = 8;
/// What is written by hand, and what programs write down of a call.
const TEXTS: &[&str] = &["md", "markdown", "txt", "vtt", "srt"];

pub struct Note {
    pub path: PathBuf,
    pub changed: SystemTime,
    pub text: String,
    /// In small letters, for looking something up.
    folded: String,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteRow {
    pub path: String,
    pub name: String,
    pub changed: String,
    /// A piece around the words that were looked for, or the beginning.
    pub text: String,
    /// In UTF-16 units.
    pub marks: Vec<[usize; 2]>,
}

/// Everything that was read, by path, so that only changed files are read again.
#[derive(Default)]
pub struct Shelf(HashMap<PathBuf, Arc<Note>>);

fn small(text: &str) -> String {
    search::fold(text).into_iter().collect()
}

impl Note {
    pub fn name(&self) -> String {
        self.path.file_stem().unwrap_or_default().to_string_lossy().into_owned()
    }

    fn row(&self, text: String, marks: Vec<[usize; 2]>) -> NoteRow {
        let changed = jiff::Timestamp::try_from(self.changed).map(|moment| moment.to_string()).unwrap_or_default();
        NoteRow { path: self.path.to_string_lossy().into_owned(), name: self.name(), changed, text, marks }
    }

    pub fn has(&self, word: &str) -> bool {
        self.folded.contains(word)
    }

    /// `#12` and not the beginning of `#123`, or the address of the same task.
    pub fn names_task(&self, number: u64, url: &str) -> bool {
        let sign = format!("#{number}");
        let by_number = self
            .text
            .match_indices(&sign)
            .any(|(at, _)| !self.text[at + sign.len()..].starts_with(|letter: char| letter.is_ascii_digit()));
        by_number || !url.is_empty() && self.text.contains(url)
    }
}

fn newest_first(notes: &mut [(PathBuf, SystemTime)]) {
    notes.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
}

/// What is in a folder: the files with text, the newest first, or why nobody can look into it.
pub fn look(folder: &Path) -> Found {
    let access = match std::fs::read_dir(folder) {
        Ok(_) => Access::There,
        Err(problem) if problem.kind() == std::io::ErrorKind::PermissionDenied => Access::Refused,
        Err(_) => Access::Gone,
    };
    let mut notes = Vec::new();
    let mut waiting = vec![(folder.to_owned(), 0)];
    let mut looked_at = 0;
    while let Some((folder, depth)) = waiting.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            looked_at += 1;
            let (path, name) = (entry.path(), entry.file_name());
            let Ok(kind) = entry.file_type() else { continue };
            if name.to_string_lossy().starts_with('.') || name == "node_modules" {
                continue;
            }
            let is_text =
                || path.extension().is_some_and(|end| TEXTS.iter().any(|text| end.eq_ignore_ascii_case(text)));
            if kind.is_dir() && depth < DEEPEST && looked_at < MOST_LOOKED_AT {
                waiting.push((path, depth + 1));
            } else if kind.is_file() && is_text() {
                let Ok(about) = entry.metadata() else { continue };
                if about.len() <= LONGEST {
                    notes.push((path, about.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
                }
            }
        }
    }
    newest_first(&mut notes);
    Found { access, notes }
}

/// The newest of all folders. One folder may lie in another, and its notes are there once all the same.
fn files(folders: &[PathBuf]) -> Vec<(PathBuf, SystemTime)> {
    let mut found: Vec<_> = folders.iter().flat_map(|folder| look(folder).notes).collect();
    newest_first(&mut found);
    found.dedup();
    found.truncate(MOST_FILES);
    found
}

impl Shelf {
    pub fn read(&mut self, folders: &[PathBuf]) -> Vec<Arc<Note>> {
        let mut bytes = 0;
        let mut notes = Vec::new();
        for (path, changed) in files(folders) {
            let known = self.0.get(&path).filter(|note| note.changed == changed).cloned();
            let note = known.or_else(|| {
                let text = String::from_utf8_lossy(&std::fs::read(&path).ok()?).into_owned();
                Some(Arc::new(Note { folded: small(&text), path: path.clone(), changed, text }))
            });
            let Some(note) = note else { continue };
            bytes += note.text.len();
            if bytes > MOST_BYTES {
                break;
            }
            self.0.insert(path, note.clone());
            notes.push(note);
        }
        notes
    }
}

/// Notes that are likely to be about a title. Common words say nothing, rare ones a lot.
pub fn about<'a>(title: &str, notes: &'a [Arc<Note>]) -> Vec<&'a Arc<Note>> {
    let title = small(title);
    // The first letters are enough: Russian words end in many ways.
    let begins: HashSet<String> = title
        .split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| word.chars().count() >= 4)
        .map(|word| word.chars().take(6).collect())
        .collect();
    if begins.len() < 2 || notes.is_empty() {
        return Vec::new();
    }
    let all = notes.len() as f64;
    let weights: Vec<(String, f64)> = begins
        .into_iter()
        .map(|word| {
            // A word that no note has tells nothing about which one is meant.
            let with = notes.iter().filter(|note| note.has(&word)).count().max(1) as f64;
            let weight = ((all + 1.0) / (with + 0.5)).ln().max(0.0);
            (word, weight)
        })
        .collect();
    let whole: f64 = weights.iter().map(|(_, weight)| weight).sum();
    let mut good: Vec<(f64, &Arc<Note>)> = notes
        .iter()
        .filter_map(|note| {
            let there: Vec<f64> =
                weights.iter().filter(|(word, _)| note.has(word)).map(|(_, weight)| *weight).collect();
            let share = there.iter().sum::<f64>() / whole.max(f64::EPSILON);
            (there.len() >= 2 && share >= 0.6).then_some((share, note))
        })
        .collect();
    good.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| b.1.changed.cmp(&a.1.changed)));
    good.into_iter().map(|(_, note)| note).take(3).collect()
}

impl Core {
    pub(crate) async fn all_notes(self: &Arc<Self>, project: &str) -> Result<Vec<Arc<Note>>> {
        let folders: Vec<PathBuf> = self.lock().store.context(project)?.into_iter().map(PathBuf::from).collect();
        if folders.is_empty() {
            return Ok(Vec::new());
        }
        let core = self.clone();
        Ok(tokio::task::spawn_blocking(move || core.shelf().read(&folders)).await?)
    }

    /// The whole path of a note of this project.
    pub async fn is_note(self: &Arc<Self>, project: &str, path: &str) -> Result<PathBuf> {
        let note = self.all_notes(project).await?.into_iter().find(|note| note.path == Path::new(path));
        Ok(note.context(word!("Такой заметки у проекта нет", "The project has no such note"))?.path.clone())
    }

    /// The newest, or those with all of the words.
    pub async fn notes(self: &Arc<Self>, project: &str, asked: &str) -> Result<Vec<NoteRow>> {
        const MOST: usize = 40;
        let notes = self.all_notes(project).await?;
        let words = search::words(asked);
        if words.is_empty() {
            let beginning = |note: &Arc<Note>| {
                let lines =
                    note.text.lines().map(str::trim).filter(|line| !line.is_empty() && !line.starts_with("---"));
                crate::tools::shorten(&lines.take(3).collect::<Vec<_>>().join(" "), 160)
            };
            return Ok(notes.iter().take(MOST).map(|note| note.row(beginning(note), Vec::new())).collect());
        }
        let found = notes.iter().filter_map(|note| {
            let name = note.name();
            let place = hit(&format!("{name}. {}", note.text), &words)?;
            Some(note.row(place.0, place.1))
        });
        Ok(found.take(MOST).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(folder: &Path, name: &str, text: &str) {
        let path = folder.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn a_task_finds_its_calls_by_number_and_by_rare_words() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            "Созвоны/2026-12-20 Команда.md",
            "Обсудили обмен контактами между участниками, решили через QR.",
        );
        write(
            dir.path(),
            "Созвоны/2026-12-21 Команда.md",
            "Говорили про участников и оплату. Задача #12 на этой неделе.",
        );
        write(dir.path(), "Заметки/план.md", "Участники, сайт, #123, https://github.com/a/b/issues/7");
        write(dir.path(), ".obsidian/app.md", "обмен контактами");
        write(dir.path(), "фото.png", "обмен контактами");
        assert_eq!(look(&dir.path().join("Созвоны")).notes.len(), 2);
        assert_eq!(look(&dir.path().join("нет такой")), Found { access: Access::Gone, notes: Vec::new() });
        let mut shelf = Shelf::default();
        let notes = shelf.read(&[dir.path().to_owned()]);
        assert_eq!(notes.len(), 3, "only what a person has written");
        let names = |found: Vec<&Arc<Note>>| found.iter().map(|note| note.name()).collect::<Vec<_>>();
        assert_eq!(names(about("Обмен контактами участников", &notes)), ["2026-12-20 Команда"]);
        assert!(about("Участники", &notes).is_empty(), "one common word says nothing");
        assert!(about("Новый логотип", &notes).is_empty());
        let by = |number: u64, url: &str| {
            notes.iter().filter(|note| note.names_task(number, url)).map(|note| note.name()).collect::<Vec<_>>()
        };
        assert_eq!(by(12, ""), ["2026-12-21 Команда"], "and not #123");
        assert_eq!(by(7, "https://github.com/a/b/issues/7"), ["план"]);
        // A file that has changed is read again, the others are not.
        let before = notes.iter().find(|note| note.name() == "план").unwrap().clone();
        write(dir.path(), "Созвоны/2026-12-22 Команда.md", "Логотип новый, старый логотип убрать.");
        let after = shelf.read(&[dir.path().to_owned()]);
        assert!(after.iter().any(|note| Arc::ptr_eq(note, &before)) && after.len() == 4);
        assert_eq!(names(about("Новый логотип", &after)), ["2026-12-22 Команда"]);
    }
}
