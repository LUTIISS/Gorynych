//! What is kept of the folders: `before.db`, a file of its own beside the chats. Nothing in it is needed for a chat to go on, so it goes
//! into no copy, and whoever deletes it loses only the way back for files.
//!
//! Of each folder there is what the last look has seen, and a row of moments with what was another at each of them. How a file stood
//! at some moment is told by the first change of it after that: what it was before.

use std::collections::{BTreeMap, HashMap};
use std::io::{Read as _, Write as _};
use std::path::Path;
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result, ensure};
use flate2::Compression;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use rusqlite::{Connection, ErrorCode, OptionalExtension as _, params};

use super::look::{Last, Piece, Row, Seen, Stand};
use crate::word;

pub(crate) const NAME: &str = "before.db";
const VERSION: i64 = 1;
/// `at` is counted in microseconds, so that it can be compared.
const FIRST: &str = "
    CREATE TABLE place(id INTEGER PRIMARY KEY, folder TEXT NOT NULL UNIQUE, git INTEGER NOT NULL, head TEXT, branch TEXT, at INTEGER NOT NULL);
    CREATE TABLE stand(place INTEGER NOT NULL REFERENCES place ON DELETE CASCADE, path TEXT NOT NULL, stand TEXT NOT NULL,
        outside TEXT NOT NULL, PRIMARY KEY(place, path)) WITHOUT ROWID;
    CREATE TABLE moment(id INTEGER PRIMARY KEY AUTOINCREMENT, place INTEGER NOT NULL REFERENCES place ON DELETE CASCADE, chat TEXT,
        seq INTEGER, kind TEXT NOT NULL, at INTEGER NOT NULL, head TEXT, branch TEXT, breaks INTEGER NOT NULL);
    CREATE INDEX moment_of ON moment(chat, seq);
    CREATE INDEX moment_in ON moment(place, id);
    CREATE TABLE change(moment INTEGER NOT NULL REFERENCES moment ON DELETE CASCADE, path TEXT NOT NULL, was TEXT NOT NULL,
        now TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY(moment, path)) WITHOUT ROWID;
    CREATE TABLE left(way TEXT PRIMARY KEY, moment INTEGER NOT NULL REFERENCES moment ON DELETE CASCADE) WITHOUT ROWID;
    CREATE INDEX left_at ON left(moment);
    CREATE TABLE piece(sum TEXT PRIMARY KEY, size INTEGER NOT NULL, bytes BLOB NOT NULL);";

/// A moment is kept for so long, and all of it together takes no more room than this.
const LONGEST: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const MOST: i64 = 500 * 1024 * 1024;

pub(super) struct Kept {
    db: Connection,
}

/// Why a moment was kept.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Kind {
    /// A message is begun.
    Before,
    /// The same, but somebody was quicker than the look, so it is not known how the files were.
    Late,
    /// Somebody has done something, or has finished.
    After,
    /// The person asks how the files are.
    Asked,
    /// Files are about to be taken back, or a version is left.
    Left,
    /// They have been.
    Back,
}

impl Kind {
    /// Somebody may want to come back to this very moment, also when nothing has changed since the one before.
    pub fn is_a_place(self) -> bool {
        matches!(self, Self::Before | Self::Late | Self::Left)
    }

    fn name(self) -> &'static str {
        match self {
            Self::Before => "before",
            Self::Late => "late",
            Self::After => "after",
            Self::Asked => "asked",
            Self::Left => "left",
            Self::Back => "back",
        }
    }

    fn read(name: &str) -> Self {
        [Self::Before, Self::Late, Self::After, Self::Left, Self::Back]
            .into_iter()
            .find(|kind| kind.name() == name)
            .unwrap_or(Self::Asked)
    }
}

#[derive(Clone, PartialEq, Debug)]
pub(super) struct Moment {
    pub id: i64,
    pub folder: String,
    pub kind: Kind,
    pub at: SystemTime,
    pub head: Option<String>,
    pub branch: Option<String>,
}

/// One step of a file.
#[derive(Clone, PartialEq, Debug)]
pub(super) struct Step {
    pub path: String,
    pub was: Stand,
    pub now: Stand,
    /// As `Who::written` has written it.
    pub who: String,
}

pub(super) fn pressed(bytes: &[u8]) -> Result<Vec<u8>> {
    let mut pressed = ZlibEncoder::new(Vec::new(), Compression::fast());
    pressed.write_all(bytes)?;
    Ok(pressed.finish()?)
}

fn micros(at: SystemTime) -> i64 {
    let since = at.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default();
    i64::try_from(since.as_micros()).unwrap_or(i64::MAX)
}

fn moment_of(micros: i64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_micros(u64::try_from(micros).unwrap_or(0))
}

impl Kept {
    /// One that is broken is begun anew: nobody can mend it, and all that is lost is the way back.
    pub fn open(data: &Path) -> Result<Self> {
        let path = data.join(NAME);
        Self::open_at(&path).or_else(|problem| {
            let code = problem.downcast_ref::<rusqlite::Error>().and_then(rusqlite::Error::sqlite_error_code);
            if !matches!(code, Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)) {
                return Err(problem);
            }
            for end in ["", "-wal", "-shm"] {
                let _ = std::fs::remove_file(data.join(format!("{NAME}{end}")));
            }
            Self::open_at(&path)
        })
    }

    fn open_at(path: &Path) -> Result<Self> {
        let db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        // A sudden end of the Mac may cost the last look, and nobody misses it.
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        let known: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        ensure!(
            known <= VERSION,
            word!(
                "Файлы до сообщений сохранял более новый Горыныч. Обнови приложение",
                "The files before messages were kept by a newer Gorynych. Update the app"
            )
        );
        if known < VERSION {
            // Counts only before the first table: afterwards the file would never become smaller.
            db.pragma_update(None, "auto_vacuum", "INCREMENTAL")?;
            let change = db.unchecked_transaction()?;
            change.execute_batch(FIRST)?;
            change.pragma_update(None, "user_version", VERSION)?;
            change.commit()?;
        }
        Ok(Self { db })
    }

    pub fn last(&self, folder: &str) -> Result<Option<Last>> {
        type Place = (i64, bool, Option<String>, Option<String>, i64);
        let sql = "SELECT id, git, head, branch, at FROM place WHERE folder = ?";
        let read = |row: &rusqlite::Row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?));
        let found: Option<Place> = self.db.query_row(sql, [folder], read).optional()?;
        let Some((place, git, head, branch, at)) = found else { return Ok(None) };
        let mut files = self.db.prepare_cached("SELECT path, stand, outside FROM stand WHERE place = ?")?;
        let files = files.query_map([place], |row| {
            Ok((row.get(0)?, Row { stand: Stand::read(&row.get::<_, String>(1)?), outside: row.get(2)? }))
        })?;
        let files = files.collect::<Result<BTreeMap<_, _>, _>>()?;
        Ok(Some(Last { at: moment_of(at), git, head, branch, files }))
    }

    /// Writes down what a look has seen. `who`: for each of its changes. Gives the moment.
    pub fn keep(&self, folder: &str, seen: &Seen, who: &[String], (chat, seq, kind): (&str, i64, Kind)) -> Result<i64> {
        let Seen { now: Last { at, git, head, branch, files }, changes, pieces, breaks } = seen;
        let at = micros(*at);
        let change = self.db.unchecked_transaction()?;
        let place: i64 = change.query_row(
            "INSERT INTO place(folder, git, head, branch, at) VALUES(?, ?, ?, ?, ?) ON CONFLICT(folder) DO UPDATE
                SET git = excluded.git, head = excluded.head, branch = excluded.branch, at = excluded.at RETURNING id",
            params![folder, git, head, branch, at],
            |row| row.get(0),
        )?;
        {
            let mut put = change.prepare("INSERT OR IGNORE INTO piece(sum, size, bytes) VALUES(?, ?, ?)")?;
            for (sum, Piece { size, pressed }) in &pieces.all {
                put.execute(params![sum, i64::try_from(*size)?, pressed])?;
            }
        }
        {
            let mut known = change.prepare("SELECT path, stand || ' ' || outside FROM stand WHERE place = ?")?;
            let mut known: HashMap<String, String> =
                known.query_map([place], |row| Ok((row.get(0)?, row.get(1)?)))?.collect::<Result<_, _>>()?;
            let mut put =
                change.prepare("INSERT OR REPLACE INTO stand(place, path, stand, outside) VALUES(?, ?, ?, ?)")?;
            for (path, Row { stand, outside }) in files {
                let stand = stand.written();
                if known.remove(path).is_none_or(|known| known != format!("{stand} {outside}")) {
                    put.execute(params![place, path, stand, outside])?;
                }
            }
            let mut forget = change.prepare("DELETE FROM stand WHERE place = ? AND path = ?")?;
            for path in known.into_keys() {
                forget.execute(params![place, path])?;
            }
        }
        change.execute(
            "INSERT INTO moment(place, chat, seq, kind, at, head, branch, breaks) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
            params![place, chat, seq, kind.name(), at, head, branch, breaks],
        )?;
        let moment = change.last_insert_rowid();
        {
            let mut put = change.prepare("INSERT INTO change(moment, path, was, now, who) VALUES(?, ?, ?, ?, ?)")?;
            for (one, who) in changes.iter().zip(who) {
                put.execute(params![moment, one.path, one.was.written(), one.now.written(), who])?;
            }
        }
        change.commit()?;
        Ok(moment)
    }

    fn moment(&self, which: &str, about: impl rusqlite::Params) -> Result<Option<Moment>> {
        let sql = format!(
            "SELECT m.id, p.folder, m.kind, m.at, m.head, m.branch FROM moment m JOIN place p ON p.id = m.place WHERE {which}
                ORDER BY m.id LIMIT 1"
        );
        let read = |row: &rusqlite::Row| {
            Ok(Moment {
                id: row.get(0)?,
                folder: row.get(1)?,
                kind: Kind::read(&row.get::<_, String>(2)?),
                at: moment_of(row.get(3)?),
                head: row.get(4)?,
                branch: row.get(5)?,
            })
        };
        Ok(self.db.query_row(&sql, about, read).optional()?)
    }

    /// The moment before a message was begun.
    pub fn before(&self, chat: &str, seq: i64) -> Result<Option<Moment>> {
        self.moment("m.chat = ? AND m.seq = ? AND m.kind IN ('before', 'late')", params![chat, seq])
    }

    /// One of this very chat.
    pub fn by_id(&self, id: i64, chat: &str) -> Result<Option<Moment>> {
        self.moment("m.id = ? AND m.chat = ?", params![id, chat])
    }

    /// How the files were when this version of a chat was left.
    pub fn left(&self, way: &str) -> Result<Option<Moment>> {
        self.moment("m.id = (SELECT moment FROM left WHERE way = ?)", [way])
    }

    pub fn leaves(&self, ways: &[String], moment: i64) -> Result<()> {
        for way in ways {
            self.db.execute("INSERT OR REPLACE INTO left(way, moment) VALUES(?, ?)", params![way, moment])?;
        }
        Ok(())
    }

    /// The commit and the branch at the last look.
    pub fn now(&self, folder: &str) -> Result<(Option<String>, Option<String>)> {
        let sql = "SELECT head, branch FROM place WHERE folder = ?";
        let found = self.db.query_row(sql, [folder], |row| Ok((row.get(0)?, row.get(1)?))).optional()?;
        Ok(found.unwrap_or_default())
    }

    /// Everything that has happened in the folder of a moment since then, in its order. `None`: at some point nobody could say what.
    pub fn since(&self, moment: &Moment) -> Result<Option<Vec<Step>>> {
        let sql = "SELECT EXISTS(SELECT 1 FROM moment WHERE id > ?1 AND breaks AND place = (SELECT place FROM moment WHERE id = ?1))";
        if self.db.query_row(sql, [moment.id], |row| row.get(0))? {
            return Ok(None);
        }
        let mut found = self.db.prepare_cached(
            "SELECT c.path, c.was, c.now, c.who FROM change c JOIN moment m ON m.id = c.moment
                WHERE m.id > ?1 AND m.place = (SELECT place FROM moment WHERE id = ?1) ORDER BY m.id",
        )?;
        let steps = found.query_map([moment.id], |row| {
            let stand = |place: usize| row.get::<_, String>(place).map(|written| Stand::read(&written));
            Ok(Step { path: row.get(0)?, was: stand(1)?, now: stand(2)?, who: row.get(3)? })
        })?;
        Ok(Some(steps.collect::<Result<_, _>>()?))
    }

    pub fn has(&self, sum: &str) -> Result<bool> {
        Ok(self.db.query_row("SELECT EXISTS(SELECT 1 FROM piece WHERE sum = ?)", [sum], |row| row.get(0))?)
    }

    pub fn piece(&self, sum: &str) -> Result<Vec<u8>> {
        let found = self.db.query_row("SELECT bytes FROM piece WHERE sum = ?", [sum], |row| row.get::<_, Vec<u8>>(0));
        let pressed = found.optional()?.context("this piece is not kept")?;
        let mut bytes = Vec::new();
        ZlibDecoder::new(&pressed[..]).read_to_end(&mut bytes)?;
        Ok(bytes)
    }

    /// How much room it takes, in bytes. An empty file has some pages too, and nobody wants to hear of them.
    pub fn size(&self) -> Result<i64> {
        if !self.db.query_row("SELECT EXISTS(SELECT 1 FROM place)", [], |row| row.get(0))? {
            return Ok(0);
        }
        let pages: i64 = self.db.pragma_query_value(None, "page_count", |row| row.get(0))?;
        let free: i64 = self.db.pragma_query_value(None, "freelist_count", |row| row.get(0))?;
        let each: i64 = self.db.pragma_query_value(None, "page_size", |row| row.get(0))?;
        Ok((pages - free) * each)
    }

    /// What is too old goes, and when there is still too much, more of the oldest.
    pub fn tidy(&self) -> Result<()> {
        self.tidy_to(SystemTime::now() - LONGEST, MOST)
    }

    fn tidy_to(&self, oldest: SystemTime, most: i64) -> Result<()> {
        let oldest = micros(oldest);
        self.db.execute("DELETE FROM moment WHERE at < ?", [oldest])?;
        // Nobody has worked there since then.
        self.db.execute("DELETE FROM place WHERE at < ?", [oldest])?;
        self.sweep()?;
        while self.size()? > most {
            let sql = "DELETE FROM moment WHERE id IN (SELECT id FROM moment ORDER BY id LIMIT 1 + (SELECT count(*) / 4 FROM moment))";
            // Only what the folders are now may be left, and that is too much by itself.
            if self.db.execute(sql, [])? == 0 && self.db.execute("DELETE FROM place", [])? == 0 {
                break;
            }
            self.sweep()?;
        }
        Ok(())
    }

    /// The chats that somebody could go back in.
    pub fn chats(&self) -> Result<Vec<String>> {
        let mut found = self.db.prepare("SELECT DISTINCT chat FROM moment WHERE chat IS NOT NULL")?;
        Ok(found.query_map([], |row| row.get(0))?.collect::<Result<_, _>>()?)
    }

    /// Nobody goes back in a chat that is gone. What has changed at its moments is still needed for those of other chats in the same
    /// folder that are older.
    pub fn forget(&self, chat: &str) -> Result<()> {
        self.db.execute("UPDATE moment SET chat = NULL, seq = NULL WHERE chat = ?", [chat])?;
        let sql = "DELETE FROM moment WHERE chat IS NULL AND NOT EXISTS
            (SELECT 1 FROM moment older WHERE older.place = moment.place AND older.id < moment.id AND older.chat IS NOT NULL)";
        self.db.execute(sql, [])?;
        Ok(())
    }

    /// Everything goes: the person does not want it kept.
    pub fn clear(&self) -> Result<()> {
        self.db.execute("DELETE FROM place", [])?;
        self.sweep()
    }

    /// Pieces that nobody names any more.
    fn sweep(&self) -> Result<()> {
        self.db.execute(
            "DELETE FROM piece WHERE sum NOT IN (SELECT substr(was, 5) FROM change UNION SELECT substr(now, 5) FROM change
                UNION SELECT substr(stand, 5) FROM stand)",
            [],
        )?;
        // It gives back a page with every row.
        let mut free = self.db.prepare("PRAGMA incremental_vacuum")?;
        let mut pages = free.query([])?;
        while pages.next()?.is_some() {}
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::before::look::{Change, Pieces};

    fn at(seconds: u64) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000 + seconds)
    }

    /// `files`: what stands in each of them now, `-` for one that is gone. Those that are named have changed.
    fn seen(seconds: u64, before: &[(&str, &str)], files: &[(&str, &str)]) -> Seen {
        let mut pieces = Pieces::default();
        let mut stand = |text: &str| match text {
            "-" => Stand::Nothing,
            text => Stand::File { sum: pieces.take(text.as_bytes()).unwrap(), runs: false },
        };
        let mut changes = Vec::new();
        let mut rows = BTreeMap::new();
        for (path, text) in files {
            let now = stand(text);
            let was = before.iter().find(|(name, _)| name == path).map_or(Stand::Nothing, |(_, text)| stand(text));
            changes.push(Change { path: path.to_string(), was, now: now.clone(), at: None });
            rows.insert(path.to_string(), Row { stand: now, outside: seconds.to_string() });
        }
        let now = Last { at: at(seconds), git: false, head: Some("1a2b".into()), branch: None, files: rows };
        Seen { now, changes, pieces, breaks: false }
    }

    fn keep(kept: &Kept, seen: &Seen, chat: &str, seq: i64, kind: Kind) -> i64 {
        let who = vec!["?".to_owned(); seen.changes.len()];
        kept.keep("/p", seen, &who, (chat, seq, kind)).unwrap()
    }

    #[test]
    fn how_a_file_was_is_told_by_its_first_change_after_that_moment() {
        let dir = tempfile::tempdir().unwrap();
        let kept = Kept::open(dir.path()).unwrap();
        keep(&kept, &seen(0, &[], &[]), "chat", 5, Kind::Before);
        keep(&kept, &seen(1, &[("a", "one")], &[("a", "two")]), "chat", 5, Kind::After);
        keep(&kept, &seen(2, &[], &[]), "chat", 9, Kind::Before);
        keep(&kept, &seen(3, &[("a", "two")], &[("a", "three"), ("b", "new")]), "chat", 9, Kind::After);
        // It is all there for the next run of the app.
        drop(kept);
        let kept = Kept::open(dir.path()).unwrap();
        let first = kept.before("chat", 5).unwrap().unwrap();
        assert_eq!((first.kind, first.at, first.folder.as_str()), (Kind::Before, at(0), "/p"));
        let steps = kept.since(&first).unwrap().unwrap();
        assert_eq!(steps.iter().map(|step| step.path.as_str()).collect::<Vec<_>>(), ["a", "a", "b"]);
        assert_eq!(kept.piece(steps[0].was.sum().unwrap()).unwrap(), b"one");
        let second = kept.since(&kept.before("chat", 9).unwrap().unwrap()).unwrap().unwrap();
        assert_eq!(kept.piece(second[0].was.sum().unwrap()).unwrap(), b"two");
        assert_eq!(second[1].was, Stand::Nothing);
        assert!(kept.before("other", 5).unwrap().is_none() && kept.by_id(first.id, "other").unwrap().is_none());
        let last = kept.last("/p").unwrap().unwrap();
        assert_eq!((last.at, last.files.len(), last.head.as_deref()), (at(3), 2, Some("1a2b")));
    }

    #[test]
    fn when_nobody_could_say_what_has_changed_nothing_before_that_is_offered() {
        let dir = tempfile::tempdir().unwrap();
        let kept = Kept::open(dir.path()).unwrap();
        keep(&kept, &seen(0, &[], &[]), "chat", 5, Kind::Before);
        keep(&kept, &Seen { breaks: true, ..seen(1, &[], &[]) }, "chat", 9, Kind::Before);
        assert_eq!(kept.since(&kept.before("chat", 5).unwrap().unwrap()).unwrap(), None);
        assert_eq!(kept.since(&kept.before("chat", 9).unwrap().unwrap()).unwrap(), Some(Vec::new()));
    }

    #[test]
    fn what_is_too_old_or_too_much_goes_with_what_only_it_has_named() {
        let dir = tempfile::tempdir().unwrap();
        let kept = Kept::open(dir.path()).unwrap();
        // Letters without an order cannot be pressed.
        let long = |start: u32| -> String {
            (0..60_000_u32)
                .map(|n| char::from(33 + ((n.wrapping_add(start).wrapping_mul(2_654_435_761) >> 13) % 90) as u8))
                .collect()
        };
        let texts: Vec<String> = (0..4).map(|n| long(n * 1_000_003)).collect();
        for (n, text) in texts.iter().enumerate() {
            let before = [("a", if n == 0 { "first" } else { texts[n - 1].as_str() })];
            let number = n as u64;
            keep(&kept, &seen(number * 10, &before, &[("a", text)]), "chat", n as i64 + 1, Kind::Before);
        }
        let has = |text: &str| kept.piece(&super::super::look::sum_of(text.as_bytes())).is_ok();
        assert!(has("first") && texts.iter().all(|text| has(text)));
        let whole = kept.size().unwrap();

        kept.tidy_to(at(10), MOST).unwrap();
        assert!(kept.before("chat", 1).unwrap().is_none() && kept.before("chat", 2).unwrap().is_some());
        assert!(!has("first") && has(&texts[0]), "the second one still needs it");

        kept.tidy_to(at(0), whole * 2 / 3).unwrap();
        assert!(kept.size().unwrap() <= whole * 2 / 3, "{} of {whole}", kept.size().unwrap());
        assert!(kept.before("chat", 2).unwrap().is_none() && has(&texts[3]), "what stands there now is kept longest");
        assert!(std::fs::metadata(dir.path().join(NAME)).unwrap().len() <= whole as u64, "the disk has it back");

        kept.clear().unwrap();
        assert!(!has(&texts[3]) && kept.last("/p").unwrap().is_none());
    }

    #[test]
    fn a_chat_that_is_gone_takes_along_only_what_no_other_chat_needs() {
        let dir = tempfile::tempdir().unwrap();
        let kept = Kept::open(dir.path()).unwrap();
        keep(&kept, &seen(0, &[], &[("a", "one")]), "gone", 1, Kind::Before);
        keep(&kept, &seen(1, &[("a", "one")], &[("a", "two")]), "stays", 2, Kind::Before);
        keep(&kept, &seen(2, &[("a", "two")], &[("a", "three")]), "gone", 3, Kind::After);
        kept.forget("gone").unwrap();
        assert_eq!(kept.chats().unwrap(), ["stays"]);
        let steps = kept.since(&kept.before("stays", 2).unwrap().unwrap()).unwrap().unwrap();
        assert_eq!(kept.piece(steps[0].was.sum().unwrap()).unwrap(), b"two");
        kept.forget("stays").unwrap();
        assert_eq!(kept.db.query_row("SELECT count(*) FROM moment", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
    }

    #[test]
    fn a_broken_file_is_begun_anew_and_one_of_a_newer_app_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(NAME), "nothing that SQLite has written".repeat(100)).unwrap();
        let kept = Kept::open(dir.path()).unwrap();
        keep(&kept, &seen(0, &[], &[]), "chat", 5, Kind::Before);
        kept.db.pragma_update(None, "user_version", VERSION + 1).unwrap();
        drop(kept);
        assert!(Kept::open(dir.path()).is_err());
        assert!(std::fs::metadata(dir.path().join(NAME)).unwrap().len() > 0);
    }
}
