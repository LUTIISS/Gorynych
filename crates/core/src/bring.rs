//! Everything from the terminal at once. The conversations are added beside what is here, and where they come from nothing
//! changes. It goes on in the background, can be stopped, brings only what is missing when it is asked again, and can be taken
//! back as a whole. Claude Code erases its conversations after a month, so what was added is also kept.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::accounts::AccountRef;
use crate::core::Core;
use crate::model::{Mode, NewMember, Project, Push};
use crate::provider::Provider;
use crate::sessions::{self, Arrival, COPY_OF, Dialogue, Everything, Session, Story};
use crate::store::{self, Store, Writing};
use crate::{note, word};

/// What nobody has touched for longer lies in the archive at once: it is found there, and pushes nothing away.
const RECENT: SignedDuration = SignedDuration::from_hours(14 * 24);
const MONTH: SignedDuration = SignedDuration::from_hours(30 * 24);
/// Between two of them others have their turn at the store.
const BREATH: Duration = Duration::from_millis(3);
const TOLD_EVERY: Duration = Duration::from_millis(200);
/// New ones by themselves: how often, and how long nobody has said anything in them.
const LOOK_EVERY: Duration = Duration::from_secs(10 * 60);
const QUIET_FOR: SignedDuration = SignedDuration::from_mins(10);
/// Codex and Antigravity have to be started to be asked, so they are asked every so many times.
const ASK_EVERY: u32 = 6;
/// The person wants new ones to come by themselves. The value is the moment since when.
pub const SETTING: &str = "bringNew";

/// Names in the store of what was added last, so that it can be taken back.
const LAST: &str = "bringing";
const CHAT: &str = "brought-chat ";
const PROJECT: &str = "brought-project ";

/// What there is to add.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub total: usize,
    /// Of them, touched in the last month.
    pub month: usize,
    /// When something was said in the oldest one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub since: Option<String>,
    /// Those that are here already.
    pub here: usize,
    /// Where they were begun, the places with the most first.
    pub places: Vec<Place>,
}

/// A project, or a folder that is none yet.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub folder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub total: usize,
}

/// Which of them the person wants.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Wish {
    /// Only what was touched in the last month.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub month: bool,
    /// Only those of one place, as `Offer` calls it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// The programs are being asked what there is.
    Looking,
    Working,
    Done,
    Stopped,
}

/// How far it is, or how it has ended the last time.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bringing {
    pub id: String,
    pub stage: Stage,
    pub wish: Wish,
    pub total: usize,
    pub added: usize,
    /// Of those that were added.
    pub archived: usize,
    pub failed: usize,
    /// Why, of the last one that failed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// When it was begun, and when it has ended after that.
    pub at: String,
    /// The person has read how it has ended.
    #[serde(default)]
    pub seen: bool,
}

impl Bringing {
    fn goes_on(&self) -> bool {
        matches!(self.stage, Stage::Looking | Stage::Working)
    }
}

/// What was put back, and what stays because something was said there meanwhile.
#[derive(Debug, PartialEq, Serialize)]
pub struct TakenBack {
    pub gone: usize,
    pub kept: usize,
}

/// A chat of the last batch: with a later event in it than this one it is not the same any more.
#[derive(Serialize, Deserialize)]
struct Brought {
    last: i64,
    origin: String,
}

pub(crate) fn note(to: &Writing, chat: &str, last: i64, origin: &str) -> Result<()> {
    let brought = Brought { last, origin: origin.to_owned() };
    to.keep_own(&format!("{CHAT}{chat}"), &serde_json::to_vec(&brought)?)
}

/// A core that has ended in the middle has added what it has added, and does not go on by itself.
pub(crate) fn left_from_before(store: &Store) -> Result<Option<Bringing>> {
    let kept = store.own(LAST)?.and_then(|kept| serde_json::from_slice::<Bringing>(&kept).ok());
    let Some(kept) = kept else { return Ok(None) };
    if !kept.goes_on() {
        return Ok(Some(kept));
    }
    // It is told a few times a second how many there are, and some have come after the last time.
    let (mut added, mut archived) = (0, 0);
    for (name, _) in store.owns(CHAT)? {
        if let Some(chat) = store.chat(&name[CHAT.len()..])? {
            added += 1;
            archived += usize::from(chat.archived);
        }
    }
    Ok(Some(Bringing { stage: Stage::Stopped, added, archived, ..kept }))
}

fn ago(age: SignedDuration) -> Timestamp {
    Timestamp::now() - age
}

/// Without a moment of its own it is old.
fn is_since(at: &str, moment: Timestamp) -> bool {
    at.parse::<Timestamp>().is_ok_and(|at| at >= moment)
}

/// One that is not here yet, and how it has gone.
enum Came {
    /// It lies among the chats, or in the archive.
    Added { archived: bool },
    /// It is here already, or nothing was said in it.
    Not,
}

/// What has come of many.
#[derive(Clone, Default)]
struct Count {
    added: usize,
    archived: usize,
    failed: usize,
    problem: Option<String>,
}

/// Whether it was never here, neither now nor before: what the person has thrown away here does not come back with all the
/// others. Of what was taken back together only an empty name is left.
fn is_missing(store: &Store, provider: Provider, id: &str) -> Result<bool> {
    Ok(store.own(&sessions::origin(provider, id))?.is_none_or(|chat| chat.is_empty()))
}

impl Core {
    fn missing(&self, mut sessions: Vec<Session>) -> Result<Vec<Session>> {
        let inner = self.lock();
        let mut problem = None;
        sessions.retain(|session| {
            let is_missing = is_missing(&inner.store, session.provider, &session.id);
            is_missing.unwrap_or_else(|why| {
                problem = Some(why);
                false
            })
        });
        problem.map_or(Ok(sessions), Err)
    }

    /// What there is to add of all these.
    pub(crate) fn offer(&self, sessions: &[Session]) -> Result<Offer> {
        let missing = self.missing(sessions.to_vec())?;
        let mut places: Vec<Place> = Vec::new();
        for Session { folder, project_id, .. } in &missing {
            let is_here = |place: &&mut Place| match (&place.project_id, project_id) {
                (Some(one), Some(other)) => one == other,
                (None, None) => place.folder == *folder,
                _ => false,
            };
            match places.iter_mut().find(is_here) {
                Some(place) => place.total += 1,
                None => places.push(Place { folder: folder.clone(), project_id: project_id.clone(), total: 1 }),
            }
        }
        places.sort_by_key(|place| std::cmp::Reverse(place.total));
        let month = ago(MONTH);
        Ok(Offer {
            total: missing.len(),
            month: missing.iter().filter(|session| is_since(&session.at, month)).count(),
            since: missing.iter().map(|session| session.at.clone()).filter(|at| !at.is_empty()).min(),
            here: sessions.iter().filter(|session| session.chat_id.is_some()).count(),
            places,
        })
    }

    /// Begins to add them and answers at once. One that was stopped goes on, and is taken back together with what comes now.
    pub fn bring(self: &Arc<Self>, wish: Wish, mode: Mode) -> Result<Bringing> {
        let mut inner = self.lock();
        let before = inner.bringing.take();
        if before.as_ref().is_some_and(Bringing::goes_on) {
            inner.bringing = before;
            bail!(word!("Разговоры уже добавляются", "Conversations are being added already"));
        }
        let goes_on = before.filter(|before| before.stage == Stage::Stopped && before.wish == wish);
        let is_another = goes_on.is_none();
        let begun = match goes_on {
            Some(before) => Bringing { stage: Stage::Looking, failed: 0, problem: None, seen: false, ..before },
            None => Bringing {
                id: Uuid::new_v4().to_string(),
                stage: Stage::Looking,
                wish: wish.clone(),
                total: 0,
                added: 0,
                archived: 0,
                failed: 0,
                problem: None,
                at: store::now(),
                seen: false,
            },
        };
        inner.store.write(|to| {
            if is_another {
                // Only the last ones can be taken back.
                forget_batch(to)?;
            }
            to.keep_own(LAST, &serde_json::to_vec(&begun)?)?;
            to.tell(Push::Bringing { bringing: Some(begun.clone()) });
            Ok(())
        })?;
        inner.bringing = Some(begun.clone());
        drop(inner);
        self.enough.store(false, Ordering::Relaxed);
        let core = self.clone();
        tokio::spawn(async move {
            let ended = core.bring_all(&wish, mode).await;
            let is_done = ended.is_ok() && !core.enough.load(Ordering::Relaxed);
            core.tell_bringing(|bringing| {
                bringing.at = store::now();
                bringing.stage = if is_done { Stage::Done } else { Stage::Stopped };
                if let Err(problem) = ended {
                    bringing.problem = Some(format!("{problem:#}"));
                }
            });
        });
        Ok(begun)
    }

    fn tell_bringing(&self, change: impl FnOnce(&mut Bringing)) {
        let mut inner = self.lock();
        let Some(mut bringing) = inner.bringing.clone() else { return };
        change(&mut bringing);
        if let Ok(kept) = serde_json::to_vec(&bringing) {
            let _ = inner.store.write(|to| to.keep_own(LAST, &kept));
        }
        inner.bringing = Some(bringing.clone());
        self.send(Push::Bringing { bringing: Some(bringing) });
    }

    async fn bring_all(self: &Arc<Self>, wish: &Wish, mode: Mode) -> Result<()> {
        let Everything { sessions, problems } = self.everywhere().await?;
        let missing = self.missing(sessions)?;
        let month = ago(MONTH);
        let project = {
            let projects = self.lock().store.projects()?;
            let of = |folder: &String| sessions::project_of(&projects, Path::new(folder)).map(|one| one.id.clone());
            wish.folder.as_ref().and_then(of)
        };
        let is_wanted = |session: &Session| {
            let is_there = match (&wish.folder, &project) {
                (Some(_), Some(project)) => session.project_id.as_ref() == Some(project),
                (Some(folder), None) => session.project_id.is_none() && session.folder == *folder,
                (None, _) => true,
            };
            is_there && (!wish.month || is_since(&session.at, month))
        };
        let wanted: Vec<Session> = missing.into_iter().filter(is_wanted).collect();
        let mut before = Count::default();
        self.tell_bringing(|bringing| {
            before = Count { added: bringing.added, archived: bringing.archived, ..Count::default() };
            bringing.stage = Stage::Working;
            bringing.total = bringing.added + wanted.len();
            // A program that could not be asked has perhaps more.
            bringing.problem = problems.first().map(|silent| silent.problem.clone());
        });
        let mut told = Instant::now();
        let count = self
            .add_all(&wanted, mode, true, &mut |count| {
                if told.elapsed() >= TOLD_EVERY {
                    told = Instant::now();
                    self.tell_bringing(|bringing| tell(bringing, &before, count));
                }
            })
            .await?;
        self.lock().store.settle()?;
        self.tell_bringing(|bringing| tell(bringing, &before, &count));
        Ok(())
    }

    /// `is_batch`: the person has asked for them, can stop it, and can take them back together.
    async fn add_all(
        self: &Arc<Self>,
        wanted: &[Session],
        mode: Mode,
        is_batch: bool,
        tell: &mut (dyn FnMut(&Count) + Send),
    ) -> Result<Count> {
        let mut count = Count::default();
        let is_enough = || (is_batch && self.enough.load(Ordering::Relaxed)) || self.is_closing();
        let mut accounts: Vec<&str> = Vec::new();
        for session in wanted {
            if !accounts.contains(&session.account_id.as_str()) {
                accounts.push(&session.account_id);
            }
        }
        for id in accounts {
            let account = AccountRef::parse(id)?;
            let _at_work = self.at_work();
            // One program tells all of its conversations.
            let mut talk: Option<Dialogue> = None;
            for session in wanted.iter().filter(|session| session.account_id == id) {
                if is_enough() {
                    break;
                }
                match self.read_and_add(session, &account, &mut talk, mode, is_batch).await {
                    Ok(Came::Added { archived }) => {
                        count.added += 1;
                        count.archived += usize::from(archived);
                    }
                    Ok(Came::Not) => {}
                    Err(why) => {
                        count.failed += 1;
                        count.problem = Some(format!("«{}»: {why:#}", session.title));
                    }
                }
                tell(&count);
                tokio::time::sleep(BREATH).await;
            }
            if let Some(talk) = talk {
                talk.close().await;
            }
        }
        Ok(count)
    }

    async fn read_and_add(
        self: &Arc<Self>,
        session: &Session,
        account: &AccountRef,
        talk: &mut Option<Dialogue>,
        mode: Mode,
        is_batch: bool,
    ) -> Result<Came> {
        let story = if account.provider == Provider::Claude {
            let (core, account, id) = (self.clone(), account.clone(), session.id.clone());
            tokio::task::spawn_blocking(move || core.story_of_claude(&account, &id)).await??
        } else {
            if talk.is_none() {
                *talk = Some(Dialogue::open(self, account).await?);
            }
            let told = talk.as_mut().context("no program")?.tell(session).await;
            if told.is_err() {
                // It may have ended in the middle. The next one is told by another.
                if let Some(talk) = talk.take() {
                    talk.close().await;
                }
            }
            told?
        };
        self.add_one(story, account, session, mode, is_batch).await
    }

    async fn add_one(
        self: &Arc<Self>,
        story: Story,
        account: &AccountRef,
        session: &Session,
        mode: Mode,
        is_batch: bool,
    ) -> Result<Came> {
        if story.said.is_empty() {
            return Ok(Came::Not);
        }
        // The person may be opening one of them at the same moment.
        let _one = self.opening.lock().await;
        let origin = sessions::origin(session.provider, &session.id);
        let folder = Path::new(&story.folder);
        let (project, is_used) = {
            let inner = self.lock();
            if !is_missing(&inner.store, session.provider, &session.id)? {
                return Ok(Came::Not);
            }
            let projects = inner.store.projects()?;
            (sessions::project_of(&projects, folder).cloned(), inner.store.is_used(&session.id)?)
        };
        // Without its folder nobody can go on with it, but it can still be read.
        let is_recent = is_since(&story.at, ago(RECENT)) && folder.is_dir();
        let (project, archived) = match project {
            Some(project) => (project, !is_recent),
            None => match is_recent.then(|| self.add_project(&story.folder)) {
                Some(Ok(project)) => {
                    if is_batch {
                        self.lock().store.write(|to| to.keep_own(&format!("{PROJECT}{}", project.id), b""))?;
                    }
                    (project, false)
                }
                // The disk as a whole, for example, is no project.
                _ => (self.know_project(&story.folder)?, true),
            },
        };
        let member = NewMember { account_id: account.id(), model: None, effort: None, mode, role: None };
        // What goes on in another chat is left to that one. Whether a terminal is using it is looked at with the first message:
        // by then it may be closed, and it is the same conversation in both places.
        let memory = if is_used { format!("{COPY_OF}{}", session.id) } else { session.id.clone() };
        // Whoever adds everything wants all of it, however long.
        let how = Arrival { key: None, archived, is_batch, most: usize::MAX };
        self.import(story, &project, account, &[member], vec![Some(memory)], &origin, &how)?;
        Ok(Came::Added { archived })
    }

    /// A folder that is no project of the person and does not become one, because its chat only lies in the archive.
    fn know_project(&self, folder: &str) -> Result<Project> {
        let name = Path::new(folder).file_name().map_or_else(|| folder.into(), |name| name.to_string_lossy());
        self.lock().store.write(|to| to.know_project(&Uuid::new_v4().to_string(), &name, folder))
    }

    pub fn stop_bringing(&self) {
        self.enough.store(true, Ordering::Relaxed);
    }

    /// How it has ended was read. It can still be taken back.
    pub fn saw_bringing(&self) {
        self.tell_bringing(|bringing| bringing.seen = !bringing.goes_on());
    }

    /// The whole batch goes to the trash, from where each can still be taken for a month: the program may have erased its own
    /// one by then. A chat in which something was said since stays.
    pub fn take_back(&self) -> Result<TakenBack> {
        let mut inner = self.lock();
        if inner.bringing.as_ref().is_some_and(Bringing::goes_on) {
            bail!(word!("Сначала останови", "Stop it first"));
        }
        let mut told = Vec::new();
        let done = inner.store.write(|to| {
            let mut done = TakenBack { gone: 0, kept: 0 };
            for (name, brought) in inner.store.owns(CHAT)? {
                let chat = &name[CHAT.len()..];
                let brought: Brought = serde_json::from_slice(&brought)?;
                let is_there = inner.store.chat(chat)?.is_some_and(|chat| chat.deleted.is_none());
                if is_there && inner.store.last_of(chat)? == brought.last {
                    to.throw_away(chat, true)?;
                    // Asked again, it comes again.
                    to.keep_own(&brought.origin, b"")?;
                    told.push(chat.to_owned());
                    done.gone += 1;
                } else {
                    done.kept += usize::from(is_there);
                }
            }
            for (name, _) in inner.store.owns(PROJECT)? {
                let project = &name[PROJECT.len()..];
                if !inner.store.has_chats(project)? {
                    to.remove_project(project)?;
                }
            }
            forget_batch(to)?;
            to.forget_own(LAST)?;
            Ok(done)
        })?;
        inner.bringing = None;
        for chat in told {
            self.send(Push::Chat { chat: inner.chat(&chat)? });
        }
        self.send(Push::Projects { projects: inner.store.projects()? });
        self.send(Push::Bringing { bringing: None });
        Ok(done)
    }

    /// New ones come by themselves when the person wants it.
    pub fn bring_new_ones(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            for round in 1_u32.. {
                tokio::time::sleep(LOOK_EVERY).await;
                let Some(core) = core.upgrade() else { return };
                if let Err(problem) = core.look_for_new_ones(round % ASK_EVERY == 0, ago(QUIET_FOR)).await {
                    note!("new conversations of the terminal did not come: {problem:#}");
                }
            }
        });
    }

    /// What was begun since the person wants it, and where nobody has said anything since `quiet`. And what is here already
    /// and has gone on there. `asks`: also Codex and Antigravity.
    pub async fn look_for_new_ones(self: &Arc<Self>, asks: bool, quiet: Timestamp) -> Result<()> {
        let Some(Value::String(since)) = self.setting(SETTING) else { return Ok(()) };
        let since: Timestamp = since.parse()?;
        if self.lock().bringing.as_ref().is_some_and(Bringing::goes_on) {
            return Ok(());
        }
        let Everything { sessions, .. } = if asks { self.everywhere().await? } else { self.of_claude_alone().await? };
        let is_new =
            |session: &Session| session.live.is_none() && is_since(&session.at, since) && !is_since(&session.at, quiet);
        let new: Vec<Session> = sessions.into_iter().filter(is_new).collect();
        for chat in new.iter().filter_map(|session| session.chat_id.as_deref()) {
            self.catch_up(chat);
            if asks {
                self.follow_elsewhere(chat).await?;
            }
        }
        let mode = self.setting("mode").and_then(|mode| serde_json::from_value(mode).ok()).unwrap_or(Mode::Program);
        let count = self.add_all(&self.missing(new)?, mode, false, &mut |_| {}).await?;
        count.problem.map_or(Ok(()), |problem| Err(anyhow::anyhow!(problem)))
    }
}

fn tell(bringing: &mut Bringing, before: &Count, count: &Count) {
    bringing.added = before.added + count.added;
    bringing.archived = before.archived + count.archived;
    bringing.failed = count.failed;
    if count.problem.is_some() {
        bringing.problem.clone_from(&count.problem);
    }
}

fn forget_batch(to: &Writing) -> Result<()> {
    for (name, _) in to.owns(CHAT)?.into_iter().chain(to.owns(PROJECT)?) {
        to.forget_own(&name)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_moment_is_compared_as_a_moment_and_not_as_letters() {
        let moment = |at: &str| at.parse::<Timestamp>().unwrap();
        assert!(is_since("2026-12-24T10:00:00.5Z", moment("2026-12-24T10:00:00Z")));
        assert!(!is_since("2026-12-24T10:00:00Z", moment("2026-12-24T10:00:00.5Z")));
        assert!(is_since("2026-12-24T10:00:00Z", moment("2026-12-24T10:00:00Z")));
        assert!(!is_since("", moment("2026-12-24T10:00:00Z")));
    }

    #[test]
    fn what_was_cut_off_in_the_middle_is_stopped_and_not_done() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("x.db")).unwrap();
        assert_eq!(left_from_before(&store).unwrap(), None);
        let kept = json!({"id":"b","stage":"working","wish":{"month":true},"total":300,"added":1,"archived":0,"failed":1,
            "at":"2026-12-24T10:00:00Z"});
        store.write(|to| to.keep_own(LAST, kept.to_string().as_bytes())).unwrap();
        store.write(|to| to.add_project("p", "Проект", "/tmp/p")).unwrap();
        for (chat, archived) in [("one", false), ("two", true)] {
            store.write(|to| to.add_chat(chat, "p", "", None)).unwrap();
            store.write(|to| to.change_chat(chat, None, Some(archived))).unwrap();
            store.write(|to| note(to, chat, 0, chat)).unwrap();
        }
        let left = left_from_before(&store).unwrap().unwrap();
        assert_eq!((left.stage, left.total, left.wish.month), (Stage::Stopped, 300, true));
        assert_eq!((left.added, left.archived), (2, 1), "what is really there counts");
        // One that has ended says what it has said then.
        let done = Bringing { stage: Stage::Done, ..left };
        store.write(|to| to.keep_own(LAST, &serde_json::to_vec(&done).unwrap())).unwrap();
        assert_eq!(left_from_before(&store).unwrap(), Some(done));
    }
}
