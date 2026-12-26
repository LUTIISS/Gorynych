-- What going back in a chat has added to the tables of version-5.sql. Never to be changed either.
BEGIN;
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
PRAGMA user_version = 6;
COMMIT;
