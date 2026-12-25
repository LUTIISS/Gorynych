-- What the line of messages has added to the tables of version-4.sql. Never to be changed either.
BEGIN;
CREATE TABLE line(id TEXT PRIMARY KEY, chat TEXT NOT NULL, place INTEGER NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL,
    repeat TEXT, first INTEGER NOT NULL DEFAULT 0, gone TEXT);
CREATE INDEX line_chat ON line(chat, place);
ALTER TABLE chat ADD COLUMN goes_on TEXT;
PRAGMA user_version = 5;
COMMIT;
