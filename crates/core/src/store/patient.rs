//! Somebody else may write into the file with the chats: `gorynych link`, or a program with which the person looks into it. Whoever waits for them has the
//! lock of the core, and everybody waits along. So as soon as it was too long once nobody waits anew with each word and with each page that asks, until
//! something can be written again.

use std::cell::Cell;
use std::ops::{Deref, DerefMut};
use std::time::Duration;

use rusqlite::{Connection, ErrorCode, Params};

pub(super) const PATIENCE: Duration = Duration::from_secs(1);

pub(super) struct Patient {
    db: Connection,
    is_held: Cell<bool>,
}

impl Patient {
    /// One that has `PATIENCE` already.
    pub(super) fn new(db: Connection) -> Self {
        Self { db, is_held: Cell::new(false) }
    }

    /// In the place of the one that a connection has itself.
    pub(super) fn execute(&self, sql: &str, with: impl Params) -> rusqlite::Result<usize> {
        let done = self.db.execute(sql, with);
        let is_held = done.as_ref().is_err_and(|why| why.sqlite_error_code() == Some(ErrorCode::DatabaseBusy));
        if self.is_held.replace(is_held) != is_held {
            self.db.busy_timeout(if is_held { Duration::ZERO } else { PATIENCE })?;
        }
        done
    }
}

impl Deref for Patient {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        &self.db
    }
}

impl DerefMut for Patient {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.db
    }
}
