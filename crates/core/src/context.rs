//! Folders with context: calls, plans and notes that agents should know beside the project. Some belong to one project,
//! others to all of them, and a project can say no to those. They are only read here, and agents change nothing in them
//! without a yes (`risk.rs`).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, mpsc};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, bail};
use serde::Serialize;

use crate::core::{Core, Inner};
use crate::model::Push;
use crate::notes::{self, MOST_FILES};
use crate::provider::Provider;
use crate::tools;
use crate::{say, word};

/// For one project, and for all of them.
const MOST: usize = 12;
/// How long a message waits for a drive that has to wake up.
const PATIENCE: Duration = Duration::from_millis(700);

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    #[default]
    There,
    /// Somebody has moved it, or its drive is not connected.
    Gone,
    /// macOS does not let the app in.
    Refused,
}

/// What somebody who looks into a folder finds.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Found {
    pub access: Access,
    /// With the time of the last change, the newest first.
    pub notes: Vec<(PathBuf, SystemTime)>,
}

/// The last look into each folder, and those that somebody is looking into right now.
#[derive(Default)]
pub struct Seen {
    found: HashMap<PathBuf, Arc<Found>>,
    looking: HashSet<PathBuf>,
}

/// A folder as an agent hears of it. Nothing is known about one that nobody has been able to look into yet.
pub type Known = (PathBuf, Option<Arc<Found>>);

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextFolder {
    pub path: String,
    pub access: Access,
    pub notes: usize,
    /// There are more, and only so many of the newest are looked through here. Agents look through all of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub most: Option<usize>,
    /// When the newest one was changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read: Option<Reading>,
}

/// Which agent has looked into a folder last.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub at: String,
    pub chat_id: String,
    pub provider: Provider,
}

/// What a conversation is told once about its folders, and the same without what changes every day: that is what it is
/// compared with, so that nothing is said twice.
pub fn words(folders: &[Known]) -> Option<(String, String)> {
    if folders.is_empty() {
        return None;
    }
    let beginning = "Folders with context, beside the project: calls, plans and notes of the person.";
    let list = |line: &dyn Fn(&Known) -> String| {
        folders.iter().map(|folder| format!("\n- {}", line(folder))).collect::<String>()
    };
    let plain = list(&|(path, _)| tools::title(&path.to_string_lossy()));
    let whole = list(&|(path, found)| {
        let path_said = tools::title(&path.to_string_lossy());
        match found.as_deref() {
            None => path_said,
            Some(Found { access: Access::Gone, .. }) => format!("{path_said} (not there at the moment)"),
            Some(Found { access: Access::Refused, .. }) => format!("{path_said} (macOS does not let this app in)"),
            Some(Found { notes, .. }) if notes.is_empty() => {
                format!("{path_said} (no text notes, but maybe other files)")
            }
            Some(Found { notes, .. }) => {
                let newest: Vec<String> = notes.iter().take(3).map(|note| name(path, note)).collect();
                format!("{path_said} ({} notes, the newest: {})", notes.len(), newest.join(", "))
            }
        }
    });
    let how = "Look there on your own when the task touches something that may have been said, planned or decided, and before \
               you ask the person about it. Search by words (`rg -il WORD FOLDER`) and by the dates of the files instead of \
               reading everything. When two notes disagree, the newer one counts. Say which note you rely on. Change nothing \
               there unless the person asks for it.";
    Some((format!("{beginning}{whole}\n{how}"), format!("{beginning}{plain}")))
}

/// A moment as the store keeps it.
pub fn moment(at: &str) -> Option<SystemTime> {
    let at = at.parse::<jiff::Timestamp>().ok()?.as_millisecond();
    Some(SystemTime::UNIX_EPOCH + Duration::from_millis(at.try_into().ok()?))
}

/// What has come into the folders since the conversation was given its last message.
pub fn news(folders: &[Known], since: SystemTime) -> Option<String> {
    let new = |(path, found): &Known| {
        let notes = found.as_deref().map(|found| found.notes.as_slice()).unwrap_or_default();
        let new = notes.iter().take_while(|(_, changed)| *changed > since);
        new.map(|note| (note.1, format!("{} in {}", name(path, note), tools::title(&path.to_string_lossy()))))
            .collect::<Vec<_>>()
    };
    let mut all: Vec<(SystemTime, String)> = folders.iter().flat_map(new).collect();
    all.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    let named: Vec<&str> = all.iter().take(3).map(|(_, name)| name.as_str()).collect();
    let rest = all.len() - named.len();
    let more = if rest > 0 { format!(", and {rest} more") } else { String::new() };
    (!named.is_empty()).then(|| {
        format!("New or changed in the folders with context since your last message: {}{more}.", named.join(", "))
    })
}

/// `"Calls/2026-12-24 Team.md" 2026-12-24`
fn name(folder: &Path, (path, changed): &(PathBuf, SystemTime)) -> String {
    let name = tools::title(&path.strip_prefix(folder).unwrap_or(path).to_string_lossy());
    let here = jiff::tz::TimeZone::system();
    let day = jiff::Timestamp::try_from(*changed).map(|at| at.to_zoned_datetime(here).strftime("%Y-%m-%d").to_string());
    format!("\"{name}\" {}", day.unwrap_or_default())
}

/// The Mac keeps some names with "й" in two pieces, and a browser may tell them in one.
pub fn whole_letters(name: &str) -> String {
    use unicode_normalization::UnicodeNormalization as _;
    name.nfc().collect()
}

/// Whether the words of an action lead into a folder.
fn leads_into(words: &str, folder: &Path, home: &Path) -> bool {
    let is_there = |path: &str| {
        // `/Users/me/Notes` is not in `/Users/me/Notes-old`.
        let goes_on = |next: char| next.is_alphanumeric() || "-_.".contains(next);
        words.match_indices(path).any(|(at, _)| !words[at + path.len()..].starts_with(goes_on))
    };
    let short = folder.strip_prefix(home).map(|rest| format!("~/{}", rest.display()));
    is_there(&folder.to_string_lossy()) || short.is_ok_and(|short| is_there(&short))
}

impl Core {
    /// Folders beside a project that belong to it. Its agents are told about them.
    pub fn set_sources(&self, project: &str, paths: &[String]) -> Result<()> {
        let inner = self.lock();
        let folder =
            inner.store.project_path(project)?.context(word!("Такого проекта нет", "There is no such project"))?;
        let known = inner.store.sources(project)?;
        drop(inner);
        let folders = self.checked(paths, &known, Some(Path::new(&folder)))?;
        let inner = self.lock();
        inner.store.write(|to| {
            to.set_sources(project, &folders)?;
            to.tell(Push::Projects { projects: to.projects()? });
            Ok(())
        })
    }

    /// Folders that all projects know.
    pub fn set_shared_sources(&self, paths: &[String]) -> Result<()> {
        let known = self.lock().store.shared_sources()?;
        let sources = self.checked(paths, &known, None)?;
        let inner = self.lock();
        inner.store.write(|to| {
            to.set_shared_sources(&sources)?;
            to.tell(Push::Sources { sources });
            // What nobody has any more, nobody can say no to.
            to.tell(Push::Projects { projects: to.projects()? });
            Ok(())
        })
    }

    /// Those of the folders for all projects that this one does not want.
    pub fn set_unwanted(&self, project: &str, paths: &[String]) -> Result<()> {
        let inner = self.lock();
        inner.store.project_path(project)?.context(word!("Такого проекта нет", "There is no such project"))?;
        inner.store.write(|to| {
            to.set_unwanted(project, paths)?;
            to.tell(Push::Projects { projects: to.projects()? });
            Ok(())
        })
    }

    /// The folders as they are kept: whole paths, each of them once. One that is known already stays, also while its drive
    /// is away, or nobody could connect another one until it is back.
    fn checked(&self, paths: &[String], known: &[String], project: Option<&Path>) -> Result<Vec<String>> {
        if paths.len() > MOST {
            bail!(say!("Не больше {MOST} папок", "No more than {MOST} folders"));
        }
        let mut folders: Vec<String> = Vec::new();
        for path in paths {
            let folder = if known.contains(path) { path.clone() } else { self.taken(path, project)? };
            if !folders.contains(&folder) {
                folders.push(folder);
            }
        }
        Ok(folders)
    }

    fn taken(&self, path: &str, project: Option<&Path>) -> Result<String> {
        let folder = std::fs::canonicalize(path.trim())
            .with_context(|| say!("Папки {path} нет", "There is no folder {path}"))?;
        if !folder.is_dir() || folder.starts_with(self.data()) || folder == Path::new("/") {
            bail!(say!("Эту папку подключить нельзя: {}", "This folder cannot be connected: {}", folder.display()));
        }
        // Whatever somebody has there would be asked about before it changes, and read by everybody.
        let home = std::env::home_dir().and_then(|home| std::fs::canonicalize(home).ok());
        if home.is_some_and(|home| home.starts_with(&folder)) {
            bail!(word!(
                "Это вся домашняя папка. Подключи одну из тех, что внутри неё",
                "That is the whole home folder. Connect one of those inside it"
            ));
        }
        if project.is_some_and(|project| folder == project) {
            bail!(word!(
                "Это папка самого проекта, её агенты и так знают",
                "That is the folder of the project itself, and its agents know it already"
            ));
        }
        Ok(folder.to_string_lossy().into_owned())
    }

    /// Everything that a member knows beside its project. Nothing for one that is gone.
    pub(crate) fn context_of(&self, member: &str) -> Vec<PathBuf> {
        let inner = self.lock();
        let project =
            inner.store.member(member).ok().flatten().and_then(|row| inner.store.chat(&row.chat).ok().flatten());
        let folders = project.and_then(|chat| inner.store.context(&chat.project).ok()).unwrap_or_default();
        folders.into_iter().map(PathBuf::from).collect()
    }

    /// What is in these folders at this moment. Whoever asks for a message does not wait long: what is not known in time is
    /// taken from the last look, and the next message finds it ready.
    pub(crate) fn look_into(&self, folders: Vec<PathBuf>, patience: Duration) -> Vec<Known> {
        let until = Instant::now() + patience;
        let (done, looked) = mpsc::channel();
        let mut looks = 0;
        for folder in &folders {
            if !seen(self.seen()).looking.insert(folder.clone()) {
                continue;
            }
            looks += 1;
            let (all, folder, done) = (self.seen().clone(), folder.clone(), done.clone());
            std::thread::spawn(move || {
                let found = Arc::new(notes::look(&folder));
                let mut all = seen(&all);
                all.looking.remove(&folder);
                all.found.insert(folder, found);
                drop(all);
                let _ = done.send(());
            });
        }
        for _ in 0..looks {
            if looked.recv_timeout(until.saturating_duration_since(Instant::now())).is_err() {
                break;
            }
        }
        let all = seen(self.seen());
        folders
            .into_iter()
            .map(|folder| {
                let found = all.found.get(&folder).cloned();
                (folder, found)
            })
            .collect()
    }

    pub(crate) fn look_for(&self, member: &str) -> Vec<Known> {
        self.look_into(self.context_of(member), PATIENCE)
    }

    /// How the folders of a project are, with those for all projects, or all there are.
    pub async fn context(self: &Arc<Self>, project: Option<&str>) -> Result<Vec<ContextFolder>> {
        let folders = {
            let inner = self.lock();
            let mut folders = match project {
                Some(project) => inner.store.sources(project)?,
                None => inner.store.projects()?.into_iter().flat_map(|project| project.sources).collect(),
            };
            folders.extend(inner.store.shared_sources()?);
            let mut before = HashSet::new();
            folders.retain(|folder| before.insert(folder.clone()));
            folders
        };
        let core = self.clone();
        let paths = folders.iter().map(PathBuf::from).collect();
        // A page can wait longer than a message, and says that it does.
        let known = tokio::task::spawn_blocking(move || core.look_into(paths, Duration::from_secs(8))).await?;
        let inner = self.lock();
        // One that nobody has been able to look into yet is left out: nothing is known about it.
        let known = known.into_iter().filter_map(|(path, found)| Some((path.to_string_lossy().into_owned(), found?)));
        known
            .map(|(path, found)| {
                let newest = found.notes.first().and_then(|(_, changed)| jiff::Timestamp::try_from(*changed).ok());
                Ok(ContextFolder {
                    access: found.access,
                    notes: found.notes.len(),
                    most: (found.notes.len() > MOST_FILES).then_some(MOST_FILES),
                    changed: newest.map(|at| at.to_string()),
                    read: inner.reading(&path)?,
                    path,
                })
            })
            .collect()
    }
}

fn seen(all: &Mutex<Seen>) -> std::sync::MutexGuard<'_, Seen> {
    all.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Inner {
    /// Remembers it when an action of an agent leads into one of its folders.
    pub(crate) fn note_reading(&self, home: &Path, member: &str, chat: &str, title: &str) {
        let project = self.store.chat(chat).ok().flatten().map(|chat| chat.project);
        let folders = project.and_then(|project| self.store.context(&project).ok()).unwrap_or_default();
        for folder in folders.iter().filter(|folder| leads_into(title, Path::new(folder), home)) {
            let _ = self.store.write(|to| to.keep_reading(folder, member));
        }
    }

    /// Nothing when the chat has been thrown out since.
    fn reading(&self, folder: &str) -> Result<Option<Reading>> {
        let Some((at, member)) = self.store.reading(folder)? else { return Ok(None) };
        let Some(row) = self.store.member(&member)? else { return Ok(None) };
        Ok(self.store.chat(&row.chat)?.map(|chat| Reading { at, chat_id: chat.id, provider: row.account.provider }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(names: &[(&str, u64)]) -> Option<Arc<Found>> {
        let day = |days: u64| {
            SystemTime::UNIX_EPOCH + Duration::from_secs(20_000 * 86_400 + 43_200) - Duration::from_secs(days * 86_400)
        };
        let notes = names.iter().map(|(name, days)| (Path::new("/Users/me/Notes").join(name), day(*days))).collect();
        Some(Arc::new(Found { access: Access::There, notes }))
    }

    #[test]
    fn an_agent_hears_what_is_in_a_folder_and_not_all_of_it() {
        let many = found(&[("Созвоны/2026-12-24 Команда.md", 0), ("План.md", 1), ("Идеи.md", 9), ("Старое.md", 400)]);
        let gone = Some(Arc::new(Found { access: Access::Gone, notes: Vec::new() }));
        let folders = [
            ("/Users/me/Notes".into(), many),
            ("/Volumes/Archive/Calls".into(), gone),
            ("/Users/me/Slow".into(), None),
        ];
        let (whole, plain) = words(&folders).unwrap();
        for part in [
            "4 notes",
            "\"Созвоны/2026-12-24 Команда.md\" 2024-10-04",
            "\"Идеи.md\"",
            "/Volumes/Archive/Calls (not there",
            "- /Users/me/Slow\n",
        ] {
            assert!(whole.contains(part), "{part} is missing in {whole}");
        }
        assert!(!whole.contains("Старое"), "the three newest are enough");
        assert!(whole.len() < 1_100, "{} letters before the first word of the person", whole.len());
        assert!(plain.contains("- /Users/me/Notes\n") && !plain.contains("4 notes"), "{plain}");
        assert!(words(&[]).is_none());
    }

    #[test]
    fn only_what_has_come_since_is_news() {
        let folders =
            [("/Users/me/Notes".into(), found(&[("a.md", 0), ("b.md", 1), ("c.md", 2), ("d.md", 3), ("e.md", 9)]))];
        let day = |days: u64| {
            SystemTime::UNIX_EPOCH + Duration::from_secs(20_000 * 86_400) - Duration::from_secs(days * 86_400)
        };
        let said = news(&folders, day(4)).unwrap();
        assert!(said.contains("\"a.md\"") && said.contains("\"c.md\"") && said.contains("and 1 more"), "{said}");
        assert!(!said.contains("e.md"));
        assert_eq!(news(&folders, day(0) + Duration::from_secs(86_400)), None);
    }

    #[test]
    fn an_action_leads_into_a_folder_by_its_path() {
        let (folder, home) = (Path::new("/Users/me/Notes"), Path::new("/Users/me"));
        for (words, is_there) in [
            ("/Users/me/Notes/Созвоны/2026-12-24.md", true),
            ("rg -il price ~/Notes", true),
            ("cd ~/Notes && ls", true),
            ("cat \"/Users/me/Notes/plan.md\" | head", true),
            ("/Users/me/Notes-old/plan.md", false),
            ("cat ~/Notes2/plan.md", false),
            ("src/Notes/plan.md", false),
        ] {
            assert_eq!(leads_into(words, folder, home), is_there, "{words}");
        }
    }
}
