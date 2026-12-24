-- What version 0.2.0 has made of the tables of 0.1.0 (version-1.sql). Never to be changed either.
BEGIN;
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
PRAGMA user_version = 2;
COMMIT;
