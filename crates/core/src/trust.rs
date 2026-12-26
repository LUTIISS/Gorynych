//! What a folder brings that runs by itself as soon as a program works in it: hooks, commands that fetch a key, servers, and the like.
//! A folder can come from a stranger, and so can a branch in a folder of one's own. In a terminal the programs ask once whether the
//! folder can be trusted. In the way they are started here they ask nobody and start everything.
//!
//! So we look before every message (`brings.rs`). What nobody has allowed stays away, and nobody has to wait for that: the program works
//! without it. A yes is for the commands as they are, together with the scripts of the project that they call, and it is kept for the
//! project. So a second working copy with the same ones asks nothing, and a branch that brings another one does.
//!
//! How a program is kept from it, tried on 2026-12-25 with models that only pretend:
//!
//! - Claude Code 2.1.332 leaves out the settings of the project, and still reads its CLAUDE.md and its rules;
//! - Codex 0.178.0 is told with the conversation that the folder is not trusted, and gets its AGENTS.md from us. With a yes it is told
//!   that too, or it would write one into the settings of the person for good;
//! - agy 1.6.4 has no switch, so it cannot read these files. Whatever it starts can.

mod brings;

use std::collections::{BTreeSet, HashMap};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::SystemTime;

use anyhow::{Context as _, Result, bail};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::core::{Core, Inner};
use crate::model::Push;
use crate::program;
use crate::provider::Provider;
use crate::store::Writing;
use crate::word;
use brings::Found;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// A command at a certain moment of the work: that is its name.
    Hook,
    /// A command that hands something over, like a key. Its name is the setting.
    Helper,
    /// For everything that runs there.
    Variables,
    /// What is done without a question.
    Rights,
    Server,
    Plugin,
    /// A skill that runs something as soon as it is called, or an agent with rights or commands of its own.
    Skill,
    /// Everything else that is no matter of taste.
    Settings,
    /// We cannot read it, and the program may be able to.
    Unreadable,
}

/// One thing that a folder brings.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Thing {
    pub of: Provider,
    pub kind: Kind,
    pub name: String,
    /// The command as it is written there, the address of a server, the names of the variables.
    pub what: String,
    pub file: String,
    /// Nobody has allowed it.
    pub is_new: bool,
    /// It takes the conversation somewhere else, or answers for the person.
    pub is_grave: bool,
    /// What a yes is for.
    #[serde(skip)]
    sum: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    /// There is nothing, or all of it is allowed.
    Open,
    /// The programs work without it, and the person has not said anything yet.
    Asks,
    /// The person wants it like this.
    Without,
}

/// What a folder brings, and what was answered.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Brought {
    pub state: State,
    /// Names all of it. An answer is only good for what was seen.
    pub version: String,
    pub things: Vec<Thing>,
}

/// Where a yes has come from.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum How {
    Person,
    /// Somebody had worked there before there was this question.
    Earlier,
    /// The person trusts the folder in a terminal.
    Terminal,
}

/// A project about which something was answered.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trusted {
    pub project_id: String,
    /// What lies in its folder now.
    #[serde(flatten)]
    pub brought: Brought,
    /// Missing while nothing was ever allowed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub how: Option<How>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// So much more is allowed for its other branches and working copies.
    pub elsewhere: usize,
}

/// What a program may take from the folder in which it works. Without a word about it, it takes everything, as in a folder of our own.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Trust {
    /// It gets nothing that runs by itself.
    pub is_closed: bool,
    /// There is something, and somebody has said yes to all of it.
    pub has_yes: bool,
    /// The person's own file beside the settings of the project may be read all the same.
    pub keeps_own: bool,
    /// The rules of the project, for a program that does not read them by itself then.
    pub rules: Option<String>,
    /// Every folder whose settings the program would take, the nearest first.
    pub folders: Vec<PathBuf>,
    /// The program does not only read them when it starts, but with every message.
    pub is_read_again: bool,
    /// Skills in folders below, which Claude Code finds only when it comes there. They were looked at like all the others.
    pub skills_below: BTreeSet<String>,
    /// The settings as they were. With others the program has to begin anew.
    pub version: String,
}

/// What was answered for a project, by the sums of the things.
#[derive(Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    allowed: BTreeSet<String>,
    refused: BTreeSet<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    how: Option<How>,
    #[serde(skip_serializing_if = "Option::is_none")]
    at: Option<String>,
    /// Where the word of a terminal was taken over. Once: what comes there later is asked about.
    taken: BTreeSet<String>,
    /// Folders in which somebody had worked before, and that nobody has looked into since.
    earlier: BTreeSet<PathBuf>,
}

impl Kept {
    fn allow<'a>(&mut self, things: impl IntoIterator<Item = &'a Thing>, how: How) {
        for thing in things {
            self.refused.remove(&thing.sum);
            if self.allowed.insert(thing.sum.clone()) {
                (self.how, self.at) = (Some(how), Some(Timestamp::now().to_string()));
            }
        }
    }

    fn state(&self, things: &[Thing]) -> State {
        let new: Vec<&Thing> = things.iter().filter(|thing| thing.is_new).collect();
        if new.is_empty() {
            State::Open
        } else if new.iter().all(|thing| self.refused.contains(&thing.sum)) {
            State::Without
        } else {
            State::Asks
        }
    }
}

/// The store has them under names that begin like this. They stay on this Mac, a copy of the chats does not take them along.
const KEPT: &str = "trust/";
/// The folders of earlier times are known.
const BEGUN: &str = "trust-begun";

/// What the pages were told last, by chat.
pub(crate) type Told = Mutex<HashMap<String, (State, String)>>;

impl Inner {
    /// What a newer version of the app has written and this one cannot read counts as nothing.
    fn trust_in(&self, project: &str) -> Result<Kept> {
        let kept = self.store.own(&format!("{KEPT}{project}"))?;
        Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    /// A folder that was a part of a project until now brings nothing that has not been answered.
    pub(crate) fn pass_trust_on(&self, to: &Writing, from: &str, made: &str) -> Result<()> {
        let kept = self.trust_in(from)?;
        if kept != Kept::default() && self.trust_in(made)? == Kept::default() {
            keep(to, made, &kept)?;
        }
        Ok(())
    }
}

fn keep(to: &Writing, project: &str, kept: &Kept) -> Result<()> {
    let name = format!("{KEPT}{project}");
    if *kept == Kept::default() {
        return to.forget_own(&name);
    }
    to.keep_own(&name, &serde_json::to_vec(kept)?)
}

#[derive(Clone, Copy, PartialEq)]
enum Answer {
    Yes,
    /// Not what is new there.
    Without,
    /// Nothing at all any more, in whatever branch or working copy it lies.
    TakeBack,
}

/// Where a chat works.
struct Place {
    project: String,
    folder: PathBuf,
    more: Vec<PathBuf>,
    /// The programs that answer there.
    of: BTreeSet<Provider>,
}

impl Core {
    fn place_of(&self, chat: &str) -> Result<Place> {
        let inner = self.lock();
        let row = inner.store.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
        let folder = inner.store.folder_of(chat)?;
        let folder = folder.context(word!("Такого проекта нет", "There is no such project"))?;
        let more = inner.store.context(&row.project)?.into_iter().map(PathBuf::from).collect();
        let of = inner.store.members(chat)?.into_iter().map(|member| member.account.provider).collect();
        Ok(Place { project: row.project, folder: PathBuf::from(folder), more, of })
    }

    /// What lies in a folder, compared with what was answered for the project. Never under the lock: a drive that sleeps takes its time.
    fn judge(&self, project: &str, folder: &Path, more: &[PathBuf]) -> Result<(Found, Kept)> {
        let mut found = brings::found(folder, more, self.home());
        let mut kept = self.lock().trust_in(project)?;
        let is_open =
            |kept: &Kept, thing: &Thing| kept.allowed.contains(&thing.sum) || kept.refused.contains(&thing.sum);
        // A terminal trusts a repository, whichever of its working copies this is.
        let repository = found.places.last().cloned().unwrap_or_default();
        let named = |of: Provider| format!("{} {}", of.program(), repository.display());
        let asked: BTreeSet<Provider> =
            found.things.iter().filter(|thing| !is_open(&kept, thing)).map(|thing| thing.of).collect();
        let trusting: Vec<Provider> = asked
            .into_iter()
            .filter(|of| !kept.taken.contains(&named(*of)) && trusts(*of, &found.places, self.home()))
            .collect();
        if !trusting.is_empty() || kept.earlier.contains(folder) {
            // Its word is for the folder that the person knows, and not for whatever branch lies in a copy of it.
            let inside =
                found.levels.first().zip(found.levels.last()).and_then(|(own, root)| own.strip_prefix(root).ok());
            let is_a_copy = found.levels.last() != Some(&repository);
            let known = match inside.filter(|_| is_a_copy) {
                Some(inside) => brings::found(&repository.join(inside), more, self.home()).things,
                None => found.things.clone(),
            };
            let inner = self.lock();
            // Somebody may have answered meanwhile.
            kept = inner.trust_in(project)?;
            if kept.earlier.remove(folder) {
                kept.allow(&found.things, How::Earlier);
            }
            for of in trusting {
                if kept.taken.insert(named(of)) {
                    kept.allow(known.iter().filter(|thing| thing.of == of), How::Terminal);
                }
            }
            inner.store.write(|to| keep(to, project, &kept))?;
        }
        for thing in &mut found.things {
            thing.is_new = !kept.allowed.contains(&thing.sum);
        }
        Ok((found, kept))
    }

    /// What the program of a member may take from the folder now.
    pub(crate) fn trust_for(&self, member: &str) -> Result<Trust> {
        let row = self.lock().store.member(member)?;
        let row = row.context(word!("Такого участника нет", "There is no such member"))?;
        let place = self.place_of(&row.chat)?;
        let (found, kept) = self.judge(&place.project, &place.folder, &place.more)?;
        let of = row.account.provider;
        let is_new = |thing: &&Thing| thing.is_new && thing.of == of;
        let is_closed = found.things.iter().any(|thing| is_new(&thing));
        let own: Vec<String> = found.own.iter().map(|file| file.to_string_lossy().into_owned()).collect();
        let rules = is_closed.then(|| brings::rules(of, &found.levels)).flatten();
        let trust = Trust {
            is_closed,
            has_yes: !is_closed && found.things.iter().any(|thing| thing.of == of),
            keeps_own: !own.is_empty() && !found.things.iter().any(|thing| is_new(&thing) && own.contains(&thing.file)),
            rules: rules.map(|rules| if of == Provider::Codex { with_own_words(rules, self.home()) } else { rules }),
            folders: found
                .levels
                .iter()
                .chain(found.places.last().filter(|last| !found.levels.contains(last)))
                .cloned()
                .collect(),
            is_read_again: of == Provider::Antigravity,
            skills_below: if is_closed { BTreeSet::new() } else { found.skills_below },
            version: format!(
                "{:?} {}",
                found.settings.get(&of),
                version_of(found.things.iter().filter(|thing| thing.of == of))
            ),
        };
        self.notice(&row.chat, &place, &brought(&kept, found.things, |thing| place.of.contains(&thing.of)));
        Ok(trust)
    }

    /// Whoever looks at the chat hears that there is something else to be answered now.
    fn notice(&self, chat: &str, place: &Place, now: &Brought) {
        let now = (now.state, now.version.clone());
        let before = self.told_of_trust().insert(chat.to_owned(), now.clone());
        // Nobody has asked yet, and then there is nothing to be told while everything is as usual.
        if before.as_ref().map_or(now.0 != State::Open, |before| *before != now) {
            self.send(Push::Trust { project_id: place.project.clone() });
        }
    }

    /// What the folder of a chat brings for the programs that answer there.
    pub fn brought_to(&self, chat: &str) -> Result<Brought> {
        let place = self.place_of(chat)?;
        let (found, kept) = self.judge(&place.project, &place.folder, &place.more)?;
        let brought = brought(&kept, found.things, |thing| place.of.contains(&thing.of));
        self.told_of_trust().insert(chat.to_owned(), (brought.state, brought.version.clone()));
        Ok(brought)
    }

    /// The person has said yes or no to what stood there under this name. When it is something else by now, nothing is kept, and the
    /// answer says what it is.
    pub fn answer_what_was_brought(&self, chat: &str, version: &str, allow: bool) -> Result<Brought> {
        let place = self.place_of(chat)?;
        let answer = if allow { Answer::Yes } else { Answer::Without };
        let is_here = |thing: &Thing| place.of.contains(&thing.of);
        self.keep_answer(&place.project, &place.folder, &place.more, version, answer, is_here)?;
        self.brought_to(chat)
    }

    fn keep_answer(
        &self,
        project: &str,
        folder: &Path,
        more: &[PathBuf],
        version: &str,
        answer: Answer,
        is_here: impl Fn(&Thing) -> bool,
    ) -> Result<()> {
        let (found, kept) = self.judge(project, folder, more)?;
        let now = brought(&kept, found.things, is_here);
        if now.version != version {
            return Ok(());
        }
        let inner = self.lock();
        let mut kept = inner.trust_in(project)?;
        if answer == Answer::Yes {
            kept.allow(&now.things, How::Person);
        } else {
            if answer == Answer::TakeBack {
                kept.refused.append(&mut kept.allowed);
                (kept.how, kept.at) = (None, None);
            }
            // What was there before a new one came is still allowed where it is alone.
            kept.refused
                .extend(now.things.iter().filter(|one| !kept.allowed.contains(&one.sum)).map(|one| one.sum.clone()));
        }
        inner.store.write(|to| {
            keep(to, project, &kept)?;
            to.tell(Push::Trust { project_id: project.to_owned() });
            Ok(())
        })
    }

    /// The projects about which something was answered, by the person or for them.
    pub fn trusted(&self) -> Result<Vec<Trusted>> {
        let projects: Vec<(String, PathBuf, Vec<PathBuf>)> = {
            let inner = self.lock();
            let more = |id: &str| -> Result<Vec<PathBuf>> {
                Ok(inner.store.context(id)?.into_iter().map(PathBuf::from).collect())
            };
            let all = inner.store.projects()?.into_iter();
            all.map(|project| Ok((project.id.clone(), PathBuf::from(&project.path), more(&project.id)?)))
                .collect::<Result<_>>()?
        };
        let mut all = Vec::new();
        for (project_id, folder, more) in projects {
            let is_known = {
                let kept = self.lock().trust_in(&project_id)?;
                !kept.allowed.is_empty() || !kept.refused.is_empty()
            };
            if is_known {
                all.extend(self.trusted_in(&project_id, &folder, &more)?);
            }
        }
        Ok(all)
    }

    /// Nothing when there is nothing left to be said about it.
    fn trusted_in(&self, project: &str, folder: &Path, more: &[PathBuf]) -> Result<Option<Trusted>> {
        let (found, kept) = self.judge(project, folder, more)?;
        let here: BTreeSet<&String> = found.things.iter().map(|thing| &thing.sum).collect();
        let elsewhere = kept.allowed.iter().filter(|sum| !here.contains(sum)).count();
        if found.things.is_empty() && elsewhere == 0 {
            return Ok(None);
        }
        let brought = brought(&kept, found.things, |_| true);
        Ok(Some(Trusted { project_id: project.to_owned(), brought, how: kept.how, at: kept.at, elsewhere }))
    }

    /// The same answer, given in the settings: for everything that lies in the folder of the project.
    pub fn answer_for_project(&self, project: &str, version: &str, allow: bool) -> Result<Option<Trusted>> {
        let (folder, more) = {
            let inner = self.lock();
            let folder = inner.store.project_path(project)?;
            let folder = folder.context(word!("Такого проекта нет", "There is no such project"))?;
            (PathBuf::from(folder), inner.store.context(project)?.into_iter().map(PathBuf::from).collect::<Vec<_>>())
        };
        let answer = if allow { Answer::Yes } else { Answer::TakeBack };
        self.keep_answer(project, &folder, &more, version, answer, |_| true)?;
        self.trusted_in(project, &folder, &more)
    }

    /// With the first version that asks. Where somebody has worked before, what is there now is allowed: they have had it running all the
    /// time. The folders on the disk of this Mac are looked into at once, so that whatever comes from now on is noticed, and those on
    /// another drive with the next message there.
    pub(crate) fn begin_to_ask(self: &Arc<Self>) -> Result<()> {
        let here: Vec<(String, PathBuf, Vec<PathBuf>)> = {
            let inner = self.lock();
            if inner.store.own(BEGUN)?.is_some() {
                return Ok(());
            }
            inner.store.write(|to| {
                let mut here = Vec::new();
                for (project, folder) in to.worked_in()? {
                    let mut kept = inner.trust_in(&project)?;
                    kept.earlier.insert(PathBuf::from(&folder));
                    keep(to, &project, &kept)?;
                    if !folder.starts_with("/Volumes/") {
                        let more = to.context(&project)?.into_iter().map(PathBuf::from).collect();
                        here.push((project, PathBuf::from(folder), more));
                    }
                }
                to.keep_own(BEGUN, b"1")?;
                Ok(here)
            })?
        };
        let core = Arc::downgrade(self);
        std::thread::spawn(move || {
            for (project, folder, more) in here {
                let Some(core) = core.upgrade() else { return };
                if folder.is_dir() {
                    let _ = core.judge(&project, &folder, &more);
                }
            }
        });
        Ok(())
    }

    fn told_of_trust(&self) -> MutexGuard<'_, HashMap<String, (State, String)>> {
        self.trust_told.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn brought(kept: &Kept, mut things: Vec<Thing>, is_here: impl Fn(&Thing) -> bool) -> Brought {
    things.retain(is_here);
    // What was not there before stands first, and of that what takes the conversation somewhere else.
    things.sort_by_key(|thing| (!thing.is_new, !thing.is_grave));
    Brought { state: kept.state(&things), version: version_of(&things), things }
}

fn version_of<'a>(things: impl IntoIterator<Item = &'a Thing>) -> String {
    let mut sums: Vec<&str> = things.into_iter().map(|thing| thing.sum.as_str()).collect();
    sums.sort_unstable();
    brings::sum_of(&sums)
}

fn hex(sum: &[u8]) -> String {
    sum.iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

/// Whether the person has told a program in a terminal that one of these folders can be trusted. In the files where it stands there are
/// logins too, so only this one word is taken out of them, and nothing of them is ever written down.
fn trusts(of: Provider, places: &[PathBuf], home: &Path) -> bool {
    let is_meant = |path: &str| places.iter().any(|place| place == Path::new(path));
    let open = |file: PathBuf| File::open(file).ok().map(BufReader::new);
    match of {
        Provider::Claude => {
            #[derive(Default, Deserialize)]
            #[serde(default)]
            struct Known {
                projects: HashMap<String, Folder>,
            }
            #[derive(Default, Deserialize)]
            #[serde(default, rename_all = "camelCase")]
            struct Folder {
                has_trust_dialog_accepted: bool,
            }
            // It is a large one, and read again only when it was written since.
            type Kept = (PathBuf, Option<(SystemTime, u64)>, Vec<String>);
            static KEPT: Mutex<Option<Kept>> = Mutex::new(None);
            let path = home.join(".claude.json");
            let Ok(about) = std::fs::metadata(&path) else { return false };
            let now = about.modified().ok().map(|at| (at, about.len()));
            let mut kept = KEPT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if kept.as_ref().is_none_or(|(of, at, _)| *of != path || *at != now) {
                let known = open(path.clone()).and_then(|file| serde_json::from_reader::<_, Known>(file).ok());
                let all = known.unwrap_or_default().projects.into_iter();
                let trusted = all.filter(|(_, folder)| folder.has_trust_dialog_accepted).map(|(path, _)| path);
                *kept = Some((path, now, trusted.collect()));
            }
            kept.as_ref().is_some_and(|(_, _, trusted)| trusted.iter().any(|path| is_meant(path)))
        }
        Provider::Codex => {
            #[derive(Default, Deserialize)]
            #[serde(default)]
            struct Known {
                projects: HashMap<String, Folder>,
            }
            #[derive(Default, Deserialize)]
            #[serde(default)]
            struct Folder {
                trust_level: String,
            }
            let text = std::fs::read_to_string(home.join(".codex/config.toml")).unwrap_or_default();
            let folders = toml::from_str::<Known>(&text).unwrap_or_default().projects;
            folders.iter().any(|(path, folder)| folder.trust_level == "trusted" && is_meant(path))
        }
        Provider::Antigravity => {
            #[derive(Default, Deserialize)]
            #[serde(default, rename_all = "camelCase")]
            struct Known {
                trusted_workspaces: Vec<String>,
            }
            let file = open(home.join(".gemini/antigravity-cli/settings.json"));
            let known = file.and_then(|file| serde_json::from_reader::<_, Known>(file).ok());
            known.unwrap_or_default().trusted_workspaces.iter().any(|path| is_meant(path))
        }
    }
}

/// Codex takes one text from us, and it takes the place of what the person has written into its settings.
fn with_own_words(rules: String, home: &Path) -> String {
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct Known {
        developer_instructions: String,
    }
    let text = std::fs::read_to_string(home.join(".codex/config.toml")).unwrap_or_default();
    let own = toml::from_str::<Known>(&text).unwrap_or_default().developer_instructions;
    if own.trim().is_empty() { rules } else { format!("{}\n\n{rules}", own.trim()) }
}

const BOX: &str = "/usr/bin/sandbox-exec";

/// Antigravity, so that it cannot read what makes something run in these folders, and as ever otherwise. Whatever it starts is free of
/// that: its own sandbox for commands would not work inside of another one, and neither would builds of Swift.
pub(crate) fn held(program: &Path, folders: &[PathBuf]) -> Result<Command> {
    if !Path::new(BOX).exists() {
        bail!(word!(
            "Antigravity нельзя запустить без команд этого проекта. Разреши их или убери его из чата",
            "Antigravity cannot be started without the commands of this project. Allow them, or take it out of the chat"
        ));
    }
    let program = program.canonicalize()?;
    let brings::Closed { folders, but } = brings::closed(folders);
    let mut run = program::worker(Path::new(BOX));
    let mut names = 0;
    // As parameters, whatever letters a path has.
    let mut all = |what: &str, paths: &[PathBuf]| {
        let mut rules = String::new();
        for path in paths {
            names += 1;
            let mut said = std::ffi::OsString::from(format!("P{names}="));
            said.push(path);
            run.arg("-D").arg(said);
            rules += &format!("({what} (param \"P{names}\"))");
        }
        rules
    };
    let (closed, there, words) = (all("subpath", &folders), all("literal", &folders), all("subpath", &but));
    let itself = all("literal", std::slice::from_ref(&program));
    // The last rule that fits counts. A link in the place of such a folder leads somewhere that is not known here.
    let rules = format!(
        "(version 1)(allow default)\
         (deny file-read* {closed})\
         (allow file-read* {there}{words})\
         (deny file-read* (require-all (vnode-type SYMLINK) (require-any {there})))\
         (allow process-exec* (with no-sandbox) (require-not (require-any {itself}(regex #\"/agy[^/]*$\"))))"
    );
    run.arg("-p").arg(rules).arg(&program);
    Ok(run)
}

#[cfg(test)]
mod tests;
