-- What the versions up to 0.8.0 have made of the tables of version-2.sql. Never to be changed either.
BEGIN;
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
PRAGMA user_version = 3;
COMMIT;
