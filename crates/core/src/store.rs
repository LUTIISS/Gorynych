//! What outlives the core: chats, their events, projects and connected devices, in one SQLite file. The programs keep
//! their own side of every conversation; the events here are what the person sees.

use std::cell::RefCell;
use std::collections::HashSet;
use std::ops::Deref;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use rusqlite::trace::{TraceEvent, TraceEventCodes};
use rusqlite::{Connection, OpenFlags, Row, params};

use crate::core::Listeners;
use crate::language;
use crate::log;
use crate::model::{Body, ChatEvent, Push};
use crate::{note, say, word};

mod chats;
pub mod copy;
mod doors;
mod events;
mod line;
mod members;
mod own;
mod patient;
mod projects;
mod smaller;
mod ways;

pub use chats::{Among, ChatRow};
pub use doors::{DeviceRow, Presence, PushTo};
pub use events::{Imported, OpenAsk};
pub use line::LineRow;
pub use members::MemberRow;
pub use own::Draft;
pub use ways::{Knows, Light, WayRow};

use patient::{PATIENCE, Patient};

pub struct Store {
    db: Patient,
    /// What agents have said while there was no room on the disk, with the numbers that it will have.
    owed: RefCell<Vec<Owed>>,
    /// Who has finished meanwhile.
    rested: RefCell<HashSet<String>>,
    /// What everybody hears as soon as all that belongs to it is in the file, and who they are.
    told: RefCell<Vec<Push>>,
    listeners: Option<Arc<Listeners>>,
}

#[derive(Clone)]
struct Owed {
    event: ChatEvent,
    with: Option<With>,
}

/// What belongs to an event and is in the file together with it, like the place of a conversation at the end of an answer. It gets its number.
pub(crate) type With = Arc<dyn Fn(&Writing, i64) -> Result<()> + Send + Sync>;

/// The one door to whatever changes the file. Only `Store::write` opens it, so whoever changes two things says there whether they belong together: all of
/// it is in the file afterwards, or nothing. It reads as the store does, and sees what was written with it a moment ago.
pub struct Writing<'a>(&'a Store);

impl Deref for Writing<'_> {
    type Target = Store;

    fn deref(&self) -> &Store {
        self.0
    }
}

impl Writing<'_> {
    /// Everybody hears it when all of it is in the file, under the same lock, and nobody when it comes to nothing.
    pub fn tell(&self, push: Push) {
        self.told.borrow_mut().push(push);
    }
}

pub fn seconds() -> i64 {
    jiff::Timestamp::now().as_second()
}

/// Grows when the tables change. A change comes with the way from the version before it, and new data goes the same way,
/// so there is only one.
const VERSION: i64 = 7;
/// More than there are in this file.
const STATEMENTS: usize = 300;

const FIRST: &str = "
CREATE TABLE project(id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, gone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE chat(id TEXT PRIMARY KEY, project TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL,
    updated TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE member(place INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, chat TEXT NOT NULL, account TEXT NOT NULL,
    model TEXT, mode TEXT NOT NULL, session TEXT, seen INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0,
    gone INTEGER NOT NULL DEFAULT 0);
CREATE INDEX member_chat ON member(chat);
CREATE TABLE event(seq INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, member TEXT, at TEXT NOT NULL,
    kind TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX event_chat ON event(chat, seq);
CREATE TABLE done(key TEXT PRIMARY KEY, answer TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE device(id TEXT PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, created TEXT NOT NULL, seen TEXT NOT NULL,
    passkey TEXT, born INTEGER NOT NULL, proven INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE passkey(id TEXT PRIMARY KEY, key BLOB NOT NULL, counter INTEGER NOT NULL);
CREATE TABLE link(code TEXT PRIMARY KEY, expires INTEGER NOT NULL, device TEXT);
";

/// The trash, what the person has looked at, settings, what the service keeps for itself, where to send news, the index of everything that was said, and how the limits were
/// spent.
const SECOND: &str = "
ALTER TABLE chat ADD COLUMN deleted TEXT;
ALTER TABLE member ADD COLUMN after_plan TEXT;
ALTER TABLE chat ADD COLUMN looked INTEGER NOT NULL DEFAULT 0;
UPDATE chat SET looked = (SELECT coalesce(max(seq), 0) FROM event WHERE event.chat = chat.id);
CREATE TABLE setting(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE own(name TEXT PRIMARY KEY, value BLOB NOT NULL);
CREATE TABLE push(device TEXT PRIMARY KEY, endpoint TEXT NOT NULL, key BLOB NOT NULL, secret BLOB NOT NULL);
CREATE VIRTUAL TABLE words USING fts5(text, chat UNINDEXED, tokenize = 'trigram');
CREATE TABLE spent(account TEXT NOT NULL, key TEXT NOT NULL, used REAL NOT NULL, resets TEXT, at INTEGER NOT NULL);
CREATE INDEX spent_account ON spent(account, key, at);
";

/// Parts, who checks whom, what is repeated, the place on the board, working copies, folders with notes, overviews. `told` is how far a conversation knows what the others
/// have said; before, that was always the last message it was given.
const THIRD: &str = "
ALTER TABLE member ADD COLUMN told INTEGER;
ALTER TABLE member ADD COLUMN role TEXT;
ALTER TABLE member ADD COLUMN role_told TEXT;
ALTER TABLE chat ADD COLUMN checked_by TEXT;
ALTER TABLE chat ADD COLUMN rounds INTEGER NOT NULL DEFAULT 2;
ALTER TABLE chat ADD COLUMN stage TEXT;
ALTER TABLE chat ADD COLUMN folder TEXT;
CREATE TABLE role(place INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, words TEXT NOT NULL, mode TEXT);
CREATE TABLE repeat(id TEXT PRIMARY KEY, chat TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE source(project TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project, path));
CREATE TABLE digest(project TEXT PRIMARY KEY, body TEXT NOT NULL);
";

/// Folders with context for all projects, the projects that do not want one of them, and who has read in one last.
const FOURTH: &str = "
CREATE TABLE shared_source(path TEXT PRIMARY KEY);
CREATE TABLE unwanted_source(project TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project, path));
CREATE TABLE reading(path TEXT PRIMARY KEY, at TEXT NOT NULL, member TEXT NOT NULL);
";

/// What the person has said while somebody was at work, until it is said. `first`: it goes also when the last answer has not
/// ended well. `goes_on`: when the line of a chat goes on after a limit has run out.
const FIFTH: &str = "
CREATE TABLE line(id TEXT PRIMARY KEY, chat TEXT NOT NULL, place INTEGER NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL,
    repeat TEXT, first INTEGER NOT NULL DEFAULT 0, gone TEXT);
CREATE INDEX line_chat ON line(chat, place);
ALTER TABLE chat ADD COLUMN goes_on TEXT;
";

/// Where the conversations of the members stood at events of theirs: at the end of an answer, or where another message was read
/// in the middle of it (`place` is missing when the program has not said it), and what they knew then. The parts of chats that
/// were put aside, who has to hear of it, and the chats that branch off from others.
const SIXTH: &str = "
CREATE TABLE turn(seq INTEGER PRIMARY KEY, member TEXT NOT NULL, session TEXT NOT NULL, place TEXT, seen INTEGER NOT NULL,
    told INTEGER NOT NULL, role_told TEXT);
CREATE INDEX turn_session ON turn(session, seq);
CREATE TABLE way(id TEXT PRIMARY KEY, chat TEXT NOT NULL, line TEXT NOT NULL, after INTEGER NOT NULL, member TEXT,
    first INTEGER NOT NULL, until INTEGER NOT NULL, picks TEXT NOT NULL, knows TEXT NOT NULL);
CREATE INDEX way_line ON way(line);
ALTER TABLE member ADD COLUMN back TEXT;
ALTER TABLE chat ADD COLUMN turned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat ADD COLUMN branch_of TEXT;
ALTER TABLE chat ADD COLUMN branch_at INTEGER;
ALTER TABLE chat ADD COLUMN branch_end INTEGER;
";

/// The key of another Gorynych, which has no face to show. Empty for a phone or a browser.
const SEVENTH: &str = "
ALTER TABLE device ADD COLUMN mac BLOB;
";

/// Always with three digits behind the seconds: moments are sorted as words, and there `.1Z` comes after `.105Z`.
pub fn now() -> String {
    format!("{:.3}", jiff::Timestamp::now())
}

fn text_of<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_default()
}

fn event(row: &Row) -> rusqlite::Result<ChatEvent> {
    let body: String = row.get(4)?;
    let body = serde_json::from_str(&body).unwrap_or(Body::Note {
        text: word!("Эту запись не прочитать", "This entry cannot be read").into(),
    });
    Ok(ChatEvent { seq: row.get(0)?, chat_id: row.get(1)?, member_id: row.get(2)?, at: row.get(3)?, body })
}

/// What can be looked for.
pub fn words_of(body: &Body) -> Option<&str> {
    match body {
        Body::User { text, .. } | Body::Answer { text } => Some(text),
        _ => None,
    }
}

/// People write "е" for "ё" and expect to find both. Large and small letters are the business of the index.
fn fold(text: &str) -> String {
    text.replace('ё', "е").replace('Ё', "Е")
}

const INDEX: &str = "INSERT INTO words(rowid, text, chat) VALUES(?, ?, ?)";
const EVENT: &str = "SELECT seq, chat, member, at, body FROM event";

// Kinds of events that stand together in several questions. The compiler does not see that a new one is missing here: a test asks for it.
/// Words that can be looked for, as `words_of` has them.
const SAID: &str = "('user', 'answer')";
/// What members are told to do.
const TOLD: &str = "('user', 'relay')";
/// With these there is something new for the overview of a project.
const NEWS: &str = "('user', 'answer', 'turn')";

fn note_what_is_slow(said: TraceEvent) {
    if let TraceEvent::Profile(statement, took) = said {
        log::stored(took, &statement.sql());
    }
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut db = Connection::open(path)
            .with_context(|| say!("Не удалось открыть {}", "{} could not be opened", path.display()))?;
        db.trace_v2(TraceEventCodes::SQLITE_TRACE_PROFILE, Some(note_what_is_slow))?;
        // The `gorynych link` command writes into the same file while the core runs.
        db.busy_timeout(PATIENCE)?;
        // To read one line again costs more than to look it up, and one chat is asked for in a dozen of them. Usually only 16 are kept.
        db.set_prepared_statement_cache_capacity(STATEMENTS);
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            smaller::begin(&db)?;
        }
        db.pragma_update(None, "journal_mode", "WAL")?;
        if version > VERSION {
            bail!(word!(
                "Эти данные записал более новый Горыныч. Обнови приложение",
                "This data was written by a newer Gorynych. Update the app"
            ));
        }
        let mut store = Self::over(db);
        if version < VERSION {
            store.renew(version, path)?;
        }
        Ok(store)
    }

    fn over(db: Connection) -> Self {
        let (owed, rested, told) = Default::default();
        Self { db: Patient::new(db), owed, rested, told, listeners: None }
    }

    /// Who hears of what is written from now on (`Writing::tell`).
    pub(crate) fn tells(&mut self, listeners: Arc<Listeners>) {
        self.listeners = Some(listeners);
    }

    /// Eyes of their own for what takes long to look for, while the one with the lock goes on. Nothing can be changed with them.
    pub fn open_to_look(path: &Path) -> Result<Self> {
        let mut db =
            Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        db.trace_v2(TraceEventCodes::SQLITE_TRACE_PROFILE, Some(note_what_is_slow))?;
        db.busy_timeout(PATIENCE)?;
        Ok(Self::over(db))
    }

    fn renew(&mut self, from: i64, path: &Path) -> Result<()> {
        if from > 0 {
            // The way there is tested, and still these are the only chats there are.
            let copy = path.with_file_name(format!("before-version-{VERSION}.db"));
            let _ = std::fs::remove_file(&copy);
            self.db
                .execute("VACUUM INTO ?", [copy.to_string_lossy()])
                .context(word!("Не удалось сделать копию чатов", "A copy of the chats could not be made"))?;
        }
        // All or nothing: a Mac that loses its power in the middle must not leave half of it.
        let change = self.db.transaction()?;
        if from < 1 {
            change.execute_batch(FIRST)?;
        }
        if from < 2 {
            change.execute_batch(SECOND)?;
            let mut said = change.prepare(&format!("{EVENT} WHERE kind IN {SAID}"))?;
            let mut index = change.prepare(INDEX)?;
            for event in said.query_map([], event)? {
                let event = event?;
                if let Some(text) = words_of(&event.body) {
                    index.execute(params![event.seq, fold(text), event.chat_id])?;
                }
            }
        }
        if from < 3 {
            change.execute_batch(THIRD)?;
            for (id, name, mode, words) in crate::roles::first(language::now()) {
                let sql = "INSERT INTO role(id, name, words, mode) VALUES(?, ?, ?, ?)";
                change.execute(sql, params![id, name, words, mode.map(|mode| text_of(&mode))])?;
            }
        }
        if from < 4 {
            change.execute_batch(FOURTH)?;
        }
        if from < 5 {
            change.execute_batch(FIFTH)?;
        }
        if from < 6 {
            change.execute_batch(SIXTH)?;
        }
        if from < 7 {
            change.execute_batch(SEVENTH)?;
        }
        if from == 0 {
            // Without this setting the data are from before the app had more than one language (language.rs).
            let system = serde_json::Value::from(language::SYSTEM).to_string();
            change.execute("INSERT INTO setting(name, value) VALUES(?, ?)", [language::SETTING, &system])?;
        }
        change.pragma_update(None, "user_version", VERSION)?;
        change.commit()?;
        Ok(())
    }

    fn one<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        read: impl FnOnce(&Row) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<T> {
        self.db.prepare_cached(sql)?.query_row(params, read)
    }

    fn all<T>(
        &self,
        sql: &str,
        params: impl rusqlite::Params,
        read: fn(&Row) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>> {
        let mut query = self.db.prepare_cached(sql)?;
        let found = query.query_map(params, read)?.collect::<rusqlite::Result<Vec<T>>>()?;
        Ok(found)
    }

    /// Its answer is over, whether that can be written down now or later.
    pub fn rest(&self, id: &str) {
        if self.write(|to| to.set_busy(id, false)).is_err() {
            self.rested.borrow_mut().insert(id.to_owned());
        }
    }

    /// For what an agent has said and done, which nobody can say again. Without room on the disk it waits in memory with the
    /// number that it will have, everybody sees it already, and nothing else is written before it.
    pub fn keep_event(&self, chat: &str, member: Option<&str>, body: &Body) -> ChatEvent {
        self.keep_events(chat, member, std::slice::from_ref(body), None).remove(0)
    }

    /// Several of them in their order, and what belongs to the last one. Either all of it is in the file, or all of it waits.
    pub fn keep_events(&self, chat: &str, member: Option<&str>, bodies: &[Body], with: Option<With>) -> Vec<ChatEvent> {
        let kept = self.write(|to| {
            let events = bodies.iter().map(|body| to.add_event(chat, member, body)).collect::<Result<Vec<_>>>()?;
            if let (Some(with), Some(last)) = (&with, events.last()) {
                with(to, last.seq)?;
            }
            Ok(events)
        });
        kept.unwrap_or_else(|problem| {
            note!("an event waits to be stored: {problem:#}");
            let waits = |body: &Body| {
                let (chat_id, member_id) = (chat.to_owned(), member.map(str::to_owned));
                let event = ChatEvent { seq: self.next_seq(), chat_id, member_id, at: now(), body: body.clone() };
                self.owed.borrow_mut().push(Owed { event: event.clone(), with: None });
                event
            };
            let events = bodies.iter().map(waits).collect();
            if let Some(last) = self.owed.borrow_mut().last_mut() {
                last.with = with;
            }
            events
        })
    }

    fn next_seq(&self) -> i64 {
        // Numbers of what was erased are not given out again.
        let given = self.one("SELECT seq FROM sqlite_sequence WHERE name = 'event'", [], |row| row.get(0));
        self.owed.borrow().last().map_or(given.unwrap_or(0), |last| last.event.seq) + 1
    }

    /// Writes down what had to wait. An error says that there is still no room.
    pub fn write_owed(&self) -> Result<()> {
        if self.owed.borrow().is_empty() && self.rested.borrow().is_empty() {
            return Ok(());
        }
        loop {
            let Some(Owed { event, with }) = self.owed.borrow().first().cloned() else { break };
            let ChatEvent { seq, chat_id, member_id, at, body } = &event;
            let to = Writing(self);
            let alone = || to.write_event(Some(*seq), chat_id, member_id.as_deref(), at, body);
            let both = self.whole(|| {
                alone()?;
                with.as_ref().map_or(Ok(()), |with| with(&to, *seq))
            });
            // Whatever is wrong with what belongs to it does not keep the words out for ever.
            both.or_else(|_| alone().map(drop))?;
            self.owed.borrow_mut().remove(0);
        }
        let rested: Vec<String> = self.rested.borrow().iter().cloned().collect();
        for id in rested {
            Writing(self).set_busy(&id, false)?;
            self.rested.borrow_mut().remove(&id);
        }
        Ok(())
    }

    /// For somebody else who writes into the same file.
    pub fn waits(&self, how_long: Duration) -> Result<()> {
        Ok(self.db.busy_timeout(how_long)?)
    }

    /// How much waits to be written down.
    pub fn owes(&self) -> usize {
        self.owed.borrow().len()
    }

    /// Those that wait to be written down come after all others.
    fn with_owed(&self, mut found: Vec<ChatEvent>, belongs: impl Fn(&ChatEvent) -> bool) -> Vec<ChatEvent> {
        found.extend(self.owed.borrow().iter().map(|owed| &owed.event).filter(|event| belongs(event)).cloned());
        found
    }

    /// Changes something: all of it is in the file afterwards, or nothing, and only then everybody hears of it. One may be inside of another, and then the
    /// outer one decides. What must not be lost whatever comes (`keep_event`, `rest`) is not said in here.
    pub fn write<T>(&self, act: impl FnOnce(&Writing) -> Result<T>) -> Result<T> {
        let before = self.in_memory();
        let done = self.whole(|| act(&Writing(self)));
        if done.is_err() {
            self.is_again(before);
        } else if self.db.is_autocommit() {
            let told = self.told.take();
            if let Some(listeners) = &self.listeners {
                told.into_iter().for_each(|push| listeners.tell(push));
            }
        }
        done
    }

    /// What waits here for the file or for its listeners.
    fn in_memory(&self) -> (Vec<Owed>, HashSet<String>, usize) {
        (self.owed.borrow().clone(), self.rested.borrow().clone(), self.told.borrow().len())
    }

    /// What was written goes back. What had waited for room and was written on the way has to wait again, and nobody hears of the rest.
    fn is_again(&self, (owed, rested, told): (Vec<Owed>, HashSet<String>, usize)) {
        (*self.owed.borrow_mut(), *self.rested.borrow_mut()) = (owed, rested);
        self.told.borrow_mut().truncate(told);
    }

    fn whole<T>(&self, write: impl FnOnce() -> Result<T>) -> Result<T> {
        self.db.execute_batch("SAVEPOINT whole")?;
        let done = write().and_then(|done| Ok(self.db.execute_batch("RELEASE whole").map(|()| done)?));
        if done.is_err() {
            self.go_back_to("whole");
        }
        done
    }

    /// What counts for whoever hears of it is why it was not done, and not how this has gone.
    fn go_back_to(&self, name: &str) {
        let is_back = self.db.execute_batch(&format!("ROLLBACK TO {name}; RELEASE {name}")).is_ok();
        // Without any room on the disk SQLite takes back everything by itself, and then it knows no such name. After a large write it
        // may leave a transaction open with that. Nobody would ever end it, and whatever is said later would be on the pages and in no
        // file, until the app ends and it is gone.
        if !is_back && !self.db.is_autocommit() {
            let _ = self.db.execute_batch("ROLLBACK");
        }
    }

    /// What was written lately is put in its place. After very much of it at once everything is read slowly until then.
    pub fn settle(&self) -> Result<()> {
        Ok(self.one("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?)
    }

    pub fn last_seq(&self) -> Result<i64> {
        let last = self.one("SELECT coalesce(max(seq), 0) FROM event", [], |row| row.get(0))?;
        Ok(self.owed.borrow().last().map_or(last, |owed| owed.event.seq))
    }

    /// The first events of a chat after this one.
    pub fn next(&self, chat: &str, after: i64, most: usize) -> Result<Vec<ChatEvent>> {
        let sql = format!("{EVENT} WHERE chat = ? AND seq > ? ORDER BY seq LIMIT ?");
        let found = self.all(&sql, params![chat, after, most as i64], event)?;
        let mut found = self.with_owed(found, |owed| owed.chat_id == chat && owed.seq > after);
        found.truncate(most);
        Ok(found)
    }

    /// Everything that was seen of a try is as it was before, and nobody hears of it.
    pub fn as_if<T>(&self, act: impl FnOnce(&Writing) -> Result<T>) -> Result<T> {
        let before = self.in_memory();
        self.db.execute_batch("SAVEPOINT try")?;
        let done = act(&Writing(self));
        self.go_back_to("try");
        self.is_again(before);
        done
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::events::missed;
    use super::*;
    use crate::accounts::AccountRef;
    use crate::model::{Mode, TurnStatus};

    /// Whoever brings a new kind of event says here what it counts for, and goes through the third point of docs/how-to/event.md.
    #[test]
    fn for_every_kind_of_event_it_is_said_what_it_counts_for() {
        let known = [
            (r#"{"kind":"user","text":"x","to":[]}"#, "said told news"),
            (r#"{"kind":"relay","what":"check","text":"x","to":[],"of":[],"round":1,"rounds":2}"#, "told"),
            (r#"{"kind":"answer","text":"x"}"#, "said news"),
            (r#"{"kind":"tool","id":"t","name":"Bash","title":"ls","failed":false}"#, ""),
            (r#"{"kind":"ask","id":"a","tool":"Bash","title":"ls","detail":""}"#, ""),
            (r#"{"kind":"ask_done","id":"a","allowed":true}"#, ""),
            (r#"{"kind":"refused","id":"r","tool":"Bash","title":"ls","beyond":[]}"#, ""),
            (r#"{"kind":"read","of":1}"#, ""),
            (r#"{"kind":"turn","status":"done"}"#, "news"),
            (r#"{"kind":"note","text":"x"}"#, ""),
            (
                r#"{"kind":"moved","from":{"projectId":"p","name":"","folder":""},"to":{"projectId":"q","name":"","folder":""}}"#,
                "",
            ),
            (r#"{"kind":"returned","files":[]}"#, ""),
        ];
        // serde names all of them when it is given one that it does not know.
        let all = serde_json::from_str::<Body>(r#"{"kind":"-"}"#).unwrap_err().to_string();
        let is_known = |name: &str| known.iter().any(|(body, _)| body.contains(&format!(r#"{{"kind":"{name}""#)));
        let new: Vec<&str> = all.split('`').skip(3).step_by(2).filter(|name| !is_known(name)).collect();
        assert!(new.is_empty() && all.contains("`returned`"), "what does it count for: {new:?} of {all}");
        for (body, counts) in known {
            let name = body.split('"').nth(3).unwrap();
            let lists = [("said", SAID), ("told", TOLD), ("news", NEWS)];
            let lists = lists.into_iter().filter(|(_, kinds)| kinds.contains(&format!("'{name}'")));
            assert_eq!(lists.map(|(list, _)| list).collect::<Vec<_>>().join(" "), counts, "{name}");
            let is_found = words_of(&serde_json::from_str(body).unwrap()).is_some();
            assert_eq!(is_found, counts.starts_with("said"), "{name} is found at once, and after a copy as well");
        }
    }

    fn with_a_chat(store: &Store) {
        let made = store.write(|to| {
            to.add_project("p", "сайт", "/tmp/x")?;
            to.add_chat("c", "p", "Шапка", None)
        });
        made.unwrap();
    }

    #[test]
    fn moments_that_are_sorted_as_words_stay_in_their_order() {
        let mut moments = Vec::new();
        while moments.len() < 60 {
            moments.push(now());
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        assert!(moments.is_sorted(), "{moments:?}");
        assert!(moments.iter().all(|at| at.len() == moments[0].len()));
    }

    #[test]
    fn a_page_that_comes_back_costs_what_it_has_missed_and_not_what_there_is() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        let plan = format!("EXPLAIN QUERY PLAN {}", missed());
        let plan = store.all(&plan, params![0, 10], |row| row.get::<_, String>(3)).unwrap().join("; ");
        assert!(plan.contains("event USING INTEGER PRIMARY KEY") && !plan.contains("TEMP B-TREE"), "{plan}");
    }

    #[test]
    fn whoever_else_holds_the_file_is_waited_for_once_and_not_with_every_word() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        let store = Store::open(&path).unwrap();
        with_a_chat(&store);
        let other = Connection::open(&path).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        let waits = || store.db.pragma_query_value::<i64, _>(None, "busy_timeout", |row| row.get(0)).unwrap();
        let first = waits();
        // With each request of a page it is noted that this device was there.
        assert!(store.write(|to| to.seen_device("phone")).is_err());
        assert!(first > 0 && waits() == 0, "{} ms for each of them, and everybody waits along", waits());
        let said = |n: usize| store.keep_event("c", Some("m"), &Body::Answer { text: format!("слово {n}") }).seq;
        let kept: Vec<i64> = (0..8).map(said).collect();
        let problem = store.write(|to| to.add_event("c", None, &Body::Note { text: "и я".into() })).unwrap_err();
        assert!(crate::room::in_words(&problem).contains("другой программ"), "{problem:#}");
        other.execute_batch("ROLLBACK").unwrap();
        store.write(|to| to.add_event("c", None, &Body::Note { text: "и я".into() })).unwrap();
        let there: Vec<i64> = store.page("c", i64::MAX, 100).unwrap().iter().map(|event| event.seq).collect();
        assert_eq!((&there[..8], there.len(), store.owes()), (&kept[..], 9, 0));
        assert_eq!(waits(), first, "the next one is waited for again");
    }

    #[test]
    fn data_of_a_newer_version_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        Store::open(&path).unwrap();
        assert!(Store::open(&path).is_ok(), "the same version opens again");
        Connection::open(&path).unwrap().pragma_update(None, "user_version", VERSION + 1).unwrap();
        let problem = Store::open(&path).err().unwrap().to_string();
        assert!(problem.contains("более новый Горыныч"), "{problem}");
    }

    #[test]
    fn on_a_full_disk_an_event_is_stored_whole_or_not_at_all() {
        for room in 0..30 {
            let dir = tempfile::tempdir().unwrap();
            let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
            with_a_chat(&store);
            // SQLite says that the disk is full when it needs one page more than this.
            let pages: i64 = store.db.pragma_query_value(None, "page_count", |row| row.get(0)).unwrap();
            store.db.pragma_update(None, "max_page_count", pages + room).unwrap();
            let refused = (0..2000).find(|n| {
                let text = format!("сообщение номер {n} с какими-то словами {}", n * 7919);
                let body =
                    Body::User { text, to: vec!["m".into()], files: Vec::new(), repeated: false, offered: false };
                let said = store.write(|to| to.add_event("c", None, &body));
                // The page has words for this and says what to do about it.
                let is_told = said.as_ref().err().is_none_or(crate::room::is_full);
                assert!(is_told, "with room for {room} more: {:#}", said.unwrap_err());
                said.is_err()
            });
            let stored = store.page("c", i64::MAX, 5000).unwrap().len();
            assert_eq!(Some(stored), refused, "the one that was refused is there all the same");
        }
    }

    #[test]
    fn whatever_belongs_together_is_written_whole_or_not_at_all_and_is_heard_of_only_then() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        with_a_chat(&store);
        let listeners = Arc::new(Listeners::new());
        store.tells(listeners.clone());
        let mut heard = listeners.listen();
        let mut hears = || match heard.try_recv().ok().as_deref() {
            Some(Push::ChatGone { id }) => id.clone(),
            other => format!("{other:?}"),
        };
        let word = |id: &str| Push::ChatGone { id: id.into() };
        let title = || store.chat("c").unwrap().unwrap().title;
        let done = store.write(|to| {
            to.change_chat("c", Some("Раз"), None)?;
            to.tell(word("one"));
            Ok(hears())
        });
        assert_eq!((done.unwrap().as_str(), title().as_str(), hears().as_str()), ("None", "Раз", "one"));
        let nothing = store.write(|to| {
            to.change_chat("c", Some("Два"), None)?;
            to.tell(word("two"));
            bail!("the second half has found no room") as Result<()>
        });
        assert_eq!((nothing.is_err(), title().as_str(), hears().as_str()), (true, "Раз", "None"));
        // One inside of another: the outer one decides, and what has come to nothing in the middle takes nobody with it.
        let outer = store.write(|to| {
            to.write(|to| {
                to.tell(word("three"));
                Ok(())
            })?;
            let inner = to.write(|to| {
                to.change_chat("c", Some("Три"), None)?;
                to.tell(word("four"));
                bail!("no") as Result<()>
            });
            to.tell(word("five"));
            Ok((inner.is_err(), hears()))
        });
        assert_eq!(outer.unwrap(), (true, "None".into()), "it was told before all of it was there");
        assert_eq!(
            (title().as_str(), hears().as_str(), hears().as_str(), hears().as_str()),
            ("Раз", "three", "five", "None")
        );
    }

    /// Data of version 0.1.0 with one chat in it.
    fn first_version(path: &Path) {
        let db = Connection::open(path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-1.sql")).unwrap();
        db.execute_batch(
            r#"INSERT INTO project(id, name, path) VALUES('p', 'сайт', '/tmp/сайт');
            INSERT INTO chat(id, project, title, created, updated) VALUES('c', 'p', 'Шапка', '2026-12-23T20:00:00Z', '2026-12-23T20:05:00Z');
            INSERT INTO member(id, chat, account, mode, session, seen) VALUES('m', 'c', 'claude/own', 'auto', 's', 1);
            INSERT INTO event(chat, member, at, kind, body) VALUES
                ('c', NULL, '2026-12-23T20:00:00Z', 'user', '{"kind":"user","text":"Сделай ёлку","to":["m"]}'),
                ('c', 'm', '2026-12-23T20:04:00Z', 'answer', '{"kind":"answer","text":"Готово, ёлка в углу"}'),
                ('c', 'm', '2026-12-23T20:05:00Z', 'turn', '{"kind":"turn","status":"done"}');"#,
        )
        .unwrap();
    }

    #[test]
    fn chats_of_the_first_version_come_along() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        for _ in 0..2 {
            let store = Store::open(&path).unwrap();
            let chat = store.chat("c").unwrap().unwrap();
            assert_eq!((chat.title.as_str(), chat.deleted), ("Шапка", None));
            assert_eq!(store.page("c", i64::MAX, 100).unwrap().len(), 3);
            let member = store.member("m").unwrap().unwrap();
            assert_eq!((member.session.as_deref(), member.mode), (Some("s"), Mode::Auto));
            let found = store.find(&["елк".into()], Among::Chats, 10).unwrap();
            assert_eq!(
                found.iter().map(|event| event.seq).collect::<Vec<_>>(),
                [2, 1],
                "what was said before is found too"
            );
        }
        let copy = Connection::open(dir.path().join(format!("before-version-{VERSION}.db"))).unwrap();
        let version: i64 = copy.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        let events: i64 = copy.query_row("SELECT count(*) FROM event", [], |row| row.get(0)).unwrap();
        assert_eq!((version, events), (1, 3), "a copy from before stays");
    }

    #[test]
    fn a_conversation_of_the_second_version_is_told_what_it_has_missed_and_not_everything_again() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute("UPDATE member SET seen = 3, mode = 'plan', after_plan = 'edits'", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told, member.after_plan), (3, 3, Some(Mode::Edits)));
        assert_eq!((member.role, store.chat("c").unwrap().unwrap().check), (None, None));
        let roles: Vec<String> = store.roles().unwrap().into_iter().map(|role| role.name).collect();
        assert_eq!(roles, ["Исполнитель", "Проверяющий", "Планировщик", "Дизайнер"]);
        // A command about the conversation is given, and what the others have said is still to be told.
        store.write(|to| to.begin("m", 5, None)).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told), (5, 3));
        store.write(|to| to.begin("m", 7, Some(&Some("part".into())))).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert_eq!((member.seen, member.told, member.role_told.as_deref()), (7, 7, Some("part")));
    }

    #[test]
    fn folders_of_the_third_version_come_along_and_can_be_for_all_projects() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute("INSERT INTO source(project, path) VALUES('p', '/Users/me/Notes')", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        store.write(|to| to.add_project("q", "другой", "/tmp/другой")).unwrap();
        assert_eq!(store.context("p").unwrap(), ["/Users/me/Notes"]);
        assert!(store.context("q").unwrap().is_empty());
        let shared = ["/Users/me/Calls".to_owned(), "/Users/me/Notes".to_owned()];
        store.write(|to| to.set_shared_sources(&shared)).unwrap();
        assert_eq!(store.context("p").unwrap(), ["/Users/me/Notes", "/Users/me/Calls"], "each of them once");
        store.write(|to| to.set_unwanted("q", &[shared[1].clone(), "/etc".into()])).unwrap();
        assert_eq!(
            (store.context("q").unwrap(), store.unwanted("q").unwrap()),
            (vec![shared[0].clone()], vec![shared[1].clone()])
        );
        // Somebody who connects it again some day begins with a yes.
        store.write(|to| to.set_shared_sources(&shared[..1])).unwrap();
        assert!(store.unwanted("q").unwrap().is_empty());
        store.write(|to| to.keep_reading(&shared[0], "m")).unwrap();
        assert_eq!(store.reading(&shared[0]).unwrap().unwrap().1, "m");
    }

    #[test]
    fn what_waited_in_the_fourth_version_is_still_said_and_the_line_is_empty() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        // Before there was a line, a message that waited was an event like any other.
        db.execute("UPDATE member SET seen = 0", []).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let member = store.member("m").unwrap().unwrap();
        assert!(!store.queue(&member).unwrap().is_empty());
        assert!(store.line("c").unwrap().is_empty() && store.goes_on("c").unwrap().is_none());
        let body = |text: &str| Body::User {
            text: text.into(),
            to: vec!["m".into()],
            files: Vec::new(),
            repeated: false,
            offered: false,
        };
        store.write(|to| to.put_in_line("one", "c", &body("раз"), None)).unwrap();
        store.write(|to| to.put_in_line("two", "c", &body("два"), Some("r"))).unwrap();
        store.write(|to| to.order_line(&["two".into(), "one".into()])).unwrap();
        let line: Vec<_> = store.line("c").unwrap().into_iter().map(|row| (row.id, row.repeat)).collect();
        assert_eq!(line, [("two".into(), Some("r".into())), ("one".into(), None)]);
        store.write(|to| to.take_from_line("two", true)).unwrap();
        assert_eq!((store.line("c").unwrap().len(), store.write(|to| to.sweep_line("2000")).unwrap().len()), (1, 0));
        assert_eq!(store.write(|to| to.sweep_line("9999")).unwrap().len(), 1);
        assert!(store.waiting("two").unwrap().is_none());
    }

    #[test]
    fn chats_of_the_fifth_version_have_one_way_only_and_can_get_more() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-5.sql")).unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        let chat = store.chat("c").unwrap().unwrap();
        assert_eq!((chat.turned, chat.branch, store.ways("c").unwrap()), (0, None, vec![]));
        let member = store.member("m").unwrap().unwrap();
        let last = store.page("c", i64::MAX, 9).unwrap().last().unwrap().seq;
        assert_eq!(
            (member.back.as_deref(), store.knew(last).unwrap()),
            (None, None),
            "nobody knows the places of old answers"
        );

        let end = Body::Turn { status: TurnStatus::Done, problem: None, works: None };
        let end = store.write(|to| to.add_event("c", Some("m"), &end)).unwrap().seq;
        store.write(|to| to.keep_place(&member, end, None)).unwrap();
        assert_eq!((store.knew(end).unwrap(), store.has_answered_in("m", "s", end - 1).unwrap()), (None, true));
        store.write(|to| to.keep_place(&member, end, Some("entry"))).unwrap();
        let knew = Knows { session: Some("copy-of:s@entry".into()), ..Knows::of(&member) };
        assert_eq!((store.knew(end).unwrap(), store.has_answered_in("m", "s", end).unwrap()), (Some(knew), false));
        assert_eq!(store.sessions().unwrap(), HashSet::from(["s".to_owned()]));

        let seqs: Vec<i64> = store.page("c", i64::MAX, 9).unwrap().iter().map(|event| event.seq).collect();
        let way = WayRow {
            id: "w".into(),
            chat: "c".into(),
            line: "c".into(),
            after: 0,
            member: None,
            first: seqs[0],
            until: end,
            picks: BTreeMap::new(),
            knows: BTreeMap::from([("m".into(), Knows::of(&member))]),
            place: 1,
        };
        store.write(|to| to.add_way(&way, &seqs)).unwrap();
        assert_eq!((store.page("c", i64::MAX, 9).unwrap().len(), store.ways("c").unwrap()), (0, vec![way.clone()]));
        assert!(
            store.events_after(0, 9, 1000).unwrap().is_some_and(|missed| missed.is_empty()),
            "a page would not know what to do with it"
        );
        assert_eq!(store.these("c", &seqs).unwrap().len(), seqs.len(), "it can still be read");
        assert_eq!(store.ever_after("c", seqs[0]).unwrap().len(), seqs.len() - 1);
        store.write(|to| to.bring_back(&way)).unwrap();
        assert_eq!((store.page("c", i64::MAX, 9).unwrap().len(), store.ways("c").unwrap().len()), (seqs.len(), 0));
    }

    #[test]
    fn the_files_that_a_way_has_changed_are_known_by_name_and_what_a_command_did_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        let tool = |name: &str, title: &str, failed| {
            let body = Body::Tool {
                id: "t".into(),
                name: name.into(),
                title: title.into(),
                about: None,
                whole: None,
                detail: None,
                failed,
            };
            store.write(|to| to.add_event("w", Some("m"), &body)).unwrap();
        };
        tool("Чтение", "read.ts", false);
        tool("Правка", "a.ts, b.ts", false);
        tool("Edit", "a.ts", false);
        tool("Новый файл", "refused.ts", true);
        let ways = ["w".to_owned()];
        assert_eq!(store.changed_in(&ways).unwrap(), (vec!["a.ts".into(), "b.ts".into()], false));
        tool("Command", "pnpm format", false);
        assert!(store.changed_in(&ways).unwrap().1);
        assert_eq!(store.changed_in(&[]).unwrap(), (vec![], false));
    }

    #[test]
    fn a_phone_that_could_not_be_taken_off_the_list_still_stands_there() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        store.write(|to| to.add_device("phone", "iPhone", "token", Some("key"))).unwrap();
        let phone = PushTo { endpoint: "https://push.example/1".into(), key: vec![1], secret: vec![2] };
        store.write(|to| to.set_push("phone", Some(&phone))).unwrap();
        let full = "CREATE TRIGGER full BEFORE DELETE ON push BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        store.db.execute_batch(full).unwrap();
        assert!(store.write(|to| to.remove_device("phone")).is_err());
        assert_eq!(store.devices().unwrap().len(), 1, "nobody could take it off any more, and it goes on getting news");
        store.db.execute_batch("DROP TRIGGER full").unwrap();
        assert_eq!(store.write(|to| to.remove_device("phone")).unwrap(), ["phone"]);
        assert!(store.pushes().unwrap().is_empty());
    }

    #[test]
    fn phones_of_the_sixth_version_stay_connected_and_another_mac_comes_with_a_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../fixtures/version-2.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-3.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-4.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-5.sql")).unwrap();
        db.execute_batch(include_str!("../fixtures/version-6.sql")).unwrap();
        db.execute(
            "INSERT INTO device(id, name, token, created, seen, born) VALUES('p', 'iPhone', 't', '', '', 1)",
            [],
        )
        .unwrap();
        drop(db);
        let store = Store::open(&path).unwrap();
        assert_eq!(store.device_of("t").unwrap().unwrap().device, "p");
        assert_eq!(store.write(|to| to.add_mac("m", "Mac mini", &[4; 65])).unwrap(), "m");
        assert_eq!((store.mac_of("m").unwrap(), store.mac_of("p").unwrap()), (Some(vec![4; 65]), None));
        assert_eq!(
            store.write(|to| to.add_mac("n", "Mac mini 2", &[4; 65])).unwrap(),
            "m",
            "by its key it is the same one"
        );
        let macs: Vec<bool> = store.devices().unwrap().iter().map(|device| device.mac).collect();
        assert_eq!(macs, [true, false], "the last one that was here stands first");
        assert_eq!(store.write(|to| to.remove_device("m")).unwrap(), ["m"]);
        assert!(store.mac_of("m").unwrap().is_none() && store.device_of("t").unwrap().is_some());
    }

    /// Somebody has emptied the trash of the Mac, and everything goes on.
    #[test]
    fn what_is_said_after_a_full_disk_is_really_written_down() {
        for room in 0..30 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("gorynych.db");
            let store = Store::open(&path).unwrap();
            with_a_chat(&store);
            let pages: i64 = store.db.pragma_query_value(None, "page_count", |row| row.get(0)).unwrap();
            store.db.pragma_update(None, "max_page_count", pages + room).unwrap();
            let say = |n: usize| {
                let text = format!("сообщение номер {n} с какими-то словами {}", n * 7919);
                store.write(|to| to.add_event("c", None, &Body::Answer { text }))
            };
            assert!((0..2000).any(|n| say(n).is_err()));
            store.db.pragma_update(None, "max_page_count", 1_000_000).unwrap();
            let seq = say(3000).unwrap_or_else(|problem| panic!("with room for {room} more: {problem:#}")).seq;
            // Whoever opens the app after its end finds only this.
            let after = Connection::open(&path).unwrap();
            let there: i64 =
                after.query_row("SELECT count(*) FROM event WHERE seq = ?", [seq], |row| row.get(0)).unwrap();
            assert_eq!(there, 1, "with room for {room} more: it is in no file, and everything after it is not either");
        }
    }

    #[test]
    fn what_has_waited_for_room_is_still_there_when_something_else_is_taken_back() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        with_a_chat(&store);
        let full = "CREATE TRIGGER full BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        store.db.execute_batch(full).unwrap();
        store.keep_event("c", Some("m"), &Body::Answer { text: "Готово".into() });
        store.db.execute_batch("DROP TRIGGER full").unwrap();
        // As when a chat moves into another project, and that is where the room is over again.
        let moved = store.write(|to| {
            to.add_event("c", None, &Body::Note { text: "Переехал".into() })?;
            bail!("no room for the rest") as Result<()>
        });
        assert!(moved.is_err());
        let there: Vec<Body> = store.page("c", i64::MAX, 9).unwrap().into_iter().map(|event| event.body).collect();
        assert_eq!(there, [Body::Answer { text: "Готово".into() }], "nobody can make the agent say it again");
    }

    /// With the end alone in the file an answer that is over would go on by itself after a sudden end of the app.
    #[test]
    fn the_end_of_an_answer_is_in_the_file_together_with_all_that_belongs_to_it_or_it_waits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        let store = Store::open(&path).unwrap();
        with_a_chat(&store);
        let begun = store.write(|to| {
            to.add_member("m", "c", &AccountRef::own(crate::provider::Provider::Claude), None, Mode::Ask, 0)?;
            to.begin("m", 0, None)
        });
        begun.unwrap();
        let after_a_sudden_end = || -> (i64, bool) {
            let file = Connection::open(&path).unwrap();
            let ends = file.query_row("SELECT count(*) FROM event WHERE kind = 'turn'", [], |row| row.get(0)).unwrap();
            (ends, file.query_row("SELECT busy FROM member", [], |row| row.get(0)).unwrap())
        };
        let full = "CREATE TRIGGER full BEFORE UPDATE OF busy ON member BEGIN SELECT RAISE(ABORT, 'no room'); END;";
        store.db.execute_batch(full).unwrap();
        let end = [Body::Turn { status: TurnStatus::Done, problem: None, works: None }];
        let place =
            |to: &Writing| to.member("m").unwrap().map(|member| MemberRow { session: Some("s".into()), ..member });
        let with: With = Arc::new(move |to, end| {
            to.set_busy("m", false)?;
            place(to).map_or(Ok(()), |member| to.keep_place(&member, end, Some("place")))
        });
        store.keep_events("c", Some("m"), &end, Some(with));
        store.rest("m");
        assert_eq!(after_a_sudden_end(), (0, true), "half of it is there");
        assert_eq!((store.owes(), store.member("m").unwrap().unwrap().busy), (1, false), "here it is over");
        store.db.execute_batch("DROP TRIGGER full").unwrap();
        store.write_owed().unwrap();
        assert_eq!((after_a_sudden_end(), store.owes()), ((1, false), 0));
        let kept: (i64, String) =
            store.one("SELECT seq, place FROM turn", [], |row| Ok((row.get(0)?, row.get(1)?))).unwrap();
        assert_eq!(kept, (store.last_seq().unwrap(), "place".into()), "what belongs to it has waited with it");
    }

    #[test]
    fn data_that_could_not_be_renewed_stays_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        first_version(&path);
        // Something in the way of the second step.
        Connection::open(&path).unwrap().execute_batch("CREATE TABLE spent(x)").unwrap();
        assert!(Store::open(&path).is_err());
        let db = Connection::open(&path).unwrap();
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        let columns = db.prepare("SELECT * FROM chat").unwrap().column_count();
        assert_eq!((version, columns), (1, 6), "half of a change was left");
    }

    #[test]
    fn how_the_limits_were_spent_is_kept_without_repeating_itself() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("gorynych.db")).unwrap();
        for used in [10.0, 10.2, 10.4, 12.0, 0.0] {
            store.write(|to| to.note_spent("claude/own", "five_hour", used, None)).unwrap();
        }
        let kept = store.all("SELECT used FROM spent ORDER BY rowid", [], |row| row.get::<_, f64>(0)).unwrap();
        assert_eq!(kept, [10.0, 12.0, 0.0]);
    }
}
