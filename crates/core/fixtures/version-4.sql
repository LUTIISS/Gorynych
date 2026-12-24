-- What the folders for all projects have added to the tables of version-3.sql. Never to be changed either.
BEGIN;
CREATE TABLE shared_source(path TEXT PRIMARY KEY);
CREATE TABLE unwanted_source(project TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project, path));
CREATE TABLE reading(path TEXT PRIMARY KEY, at TEXT NOT NULL, member TEXT NOT NULL);
PRAGMA user_version = 4;
COMMIT;
