//! The file of the chats gets smaller when something was erased. By itself SQLite keeps what is free and uses it again, so whoever empties the
//! trash because the disk is full would gain nothing.
//!
//! It is given back in small steps. Each of them is done whole or not at all, and none needs any room. Only a file that was made for it can do so:
//! every new one is, and one from before is made anew once (`make_anew`). That holds the lock for seconds and needs twice as much room as the file has,
//! so it is done long before the disk is full, after the copy of the day, while nobody works (`make_store_anew` in `copies.rs`).

use anyhow::Result;
use rusqlite::Connection;

use super::Store;

/// In pages of 4 KB: a megabyte takes some milliseconds.
const STEP: i64 = 256;
/// So much stays for what is said next.
const LEFT: i64 = 512;
const INCREMENTAL: i64 = 2;

fn number(db: &Connection, name: &str) -> Result<i64> {
    Ok(db.pragma_query_value(None, name, |row| row.get(0))?)
}

/// Counts only before the first table, or together with `VACUUM`.
pub(super) fn begin(db: &Connection) -> Result<()> {
    Ok(db.pragma_update(None, "auto_vacuum", "INCREMENTAL")?)
}

impl Store {
    pub fn can_shrink(&self) -> Result<bool> {
        Ok(number(&self.db, "auto_vacuum")? == INCREMENTAL)
    }

    /// In bytes, with what is free in it.
    pub fn size(&self) -> Result<u64> {
        Ok((number(&self.db, "page_count")? * number(&self.db, "page_size")?).unsigned_abs())
    }

    /// One step. `false`: there is not enough to give, or this file cannot.
    pub fn give_back(&self) -> Result<bool> {
        let free = number(&self.db, "freelist_count")? - LEFT;
        if free <= 0 || !self.can_shrink()? {
            return Ok(false);
        }
        let mut step = self.db.prepare(&format!("PRAGMA incremental_vacuum({})", free.min(STEP)))?;
        // It gives back a page with every row.
        let mut pages = step.query([])?;
        while pages.next()?.is_some() {}
        Ok(true)
    }

    /// Everything stays as it was until the last moment, so nothing is lost when the Mac is switched off in the middle.
    pub fn make_anew(&self) -> Result<()> {
        self.write_owed()?;
        begin(&self.db)?;
        self.db.execute_batch("VACUUM")?;
        self.settle()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Body;

    /// Forty chats, each with a hundred kilobytes.
    fn fill(store: &Store) {
        store.write(|to| to.add_project("p", "сайт", "/tmp/x")).unwrap();
        for chat in 0..40 {
            store.write(|to| to.add_chat(&format!("c{chat}"), "p", "Шапка", None)).unwrap();
            for n in 0..50 {
                let said = Body::Note { text: format!("{n} {}", "x".repeat(2000)) };
                store.write(|to| to.add_event(&format!("c{chat}"), None, &said)).unwrap();
            }
        }
        store.settle().unwrap();
    }

    fn erase_most(store: &mut Store) {
        (0..36).for_each(|chat| store.write(|to| to.erase_chat(&format!("c{chat}"))).unwrap());
        while store.give_back().unwrap() {}
        store.settle().unwrap();
    }

    #[test]
    fn what_was_erased_makes_the_file_smaller() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        let mut store = Store::open(&path).unwrap();
        fill(&store);
        let before = path.metadata().unwrap().len();
        erase_most(&mut store);
        let after = path.metadata().unwrap().len();
        assert!(after * 2 < before, "{before} bytes before, {after} after");
        assert_eq!(store.page("c39", i64::MAX, 100).unwrap().len(), 50);
    }

    #[test]
    fn a_file_from_before_gives_nothing_back_until_it_is_made_anew() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gorynych.db");
        // With the first table it is decided.
        Connection::open(&path).unwrap().execute_batch("CREATE TABLE a(b); DROP TABLE a").unwrap();
        let mut store = Store::open(&path).unwrap();
        assert!(!store.can_shrink().unwrap());
        fill(&store);
        for key in ["a", "b", "c"] {
            store.write(|to| to.remember(key, "1")).unwrap();
        }
        store.db.execute("DELETE FROM done WHERE key = 'b'", []).unwrap();
        // Some orders are kept in these numbers alone.
        let rows = |store: &Store| store.all("SELECT rowid FROM done", [], |row| row.get::<_, i64>(0)).unwrap();
        let before = rows(&store);
        store.make_anew().unwrap();
        assert_eq!((store.can_shrink().unwrap(), rows(&store)), (true, before));
        let large = path.metadata().unwrap().len();
        erase_most(&mut store);
        assert!(path.metadata().unwrap().len() * 2 < large);
        assert_eq!(store.last_of("c39").unwrap(), 2000);
    }
}
