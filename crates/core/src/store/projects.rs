//! Projects, the folders that their agents know beside them, and the overview of each.

use anyhow::Result;
use rusqlite::OptionalExtension as _;

use super::chats::{CHAT, ChatRow, chat};
use super::{NEWS, Store, Writing, now};
use crate::digest::Digest;
use crate::model::Project;

impl Store {
    pub fn projects(&self) -> Result<Vec<Project>> {
        let sql = "SELECT id, name, path FROM project WHERE gone = 0 ORDER BY name COLLATE NOCASE";
        let mut projects = self.all(sql, [], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                sources: Vec::new(),
                unwanted: Vec::new(),
            })
        })?;
        for project in &mut projects {
            project.sources = self.sources(&project.id)?;
            project.unwanted = self.unwanted(&project.id)?;
        }
        Ok(projects)
    }

    pub fn project_path(&self, id: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT path FROM project WHERE id = ?", [id], |row| row.get(0)).optional()?)
    }

    pub fn project_name(&self, id: &str) -> Result<Option<String>> {
        Ok(self.one("SELECT name FROM project WHERE id = ?", [id], |row| row.get(0)).optional()?)
    }

    /// Whether a folder is a project of its own, in the list at this moment.
    pub fn is_project(&self, folder: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM project WHERE path = ? AND gone = 0)";
        Ok(self.one(sql, [folder], |row| row.get(0))?)
    }

    fn project_at(&self, path: &str) -> Result<Project> {
        Ok(self.one("SELECT id, name, path FROM project WHERE path = ?", [path], |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                sources: Vec::new(),
                unwanted: Vec::new(),
            })
        })?)
    }

    /// Whether a chat of it is left that was not thrown away.
    pub fn has_chats(&self, project: &str) -> Result<bool> {
        let sql = "SELECT EXISTS(SELECT 1 FROM chat WHERE project = ? AND deleted IS NULL)";
        Ok(self.one(sql, [project], |row| row.get(0))?)
    }

    /// Every folder in which a chat has worked last, with its project.
    pub fn worked_in(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT DISTINCT p.id, coalesce(c.folder, p.path) FROM chat c JOIN project p ON p.id = c.project ORDER BY p.rowid";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    pub fn sources(&self, project: &str) -> Result<Vec<String>> {
        self.all("SELECT path FROM source WHERE project = ? ORDER BY rowid", [project], |row| row.get(0))
    }

    pub fn shared_sources(&self) -> Result<Vec<String>> {
        self.all("SELECT path FROM shared_source ORDER BY rowid", [], |row| row.get(0))
    }

    pub fn unwanted(&self, project: &str) -> Result<Vec<String>> {
        self.all("SELECT path FROM unwanted_source WHERE project = ? ORDER BY rowid", [project], |row| row.get(0))
    }

    /// Everything that the agents of a project know beside it: its own folders first, then those for all projects.
    pub fn context(&self, project: &str) -> Result<Vec<String>> {
        let mut folders = self.sources(project)?;
        let unwanted = self.unwanted(project)?;
        for folder in self.shared_sources()? {
            if !folders.contains(&folder) && !unwanted.contains(&folder) {
                folders.push(folder);
            }
        }
        Ok(folders)
    }

    /// When somebody has read there last, and who.
    pub fn reading(&self, folder: &str) -> Result<Option<(String, String)>> {
        let sql = "SELECT at, member FROM reading WHERE path = ?";
        Ok(self.one(sql, [folder], |row| Ok((row.get(0)?, row.get(1)?))).optional()?)
    }

    pub fn digest(&self, project: &str) -> Result<Digest> {
        let sql = "SELECT body FROM digest WHERE project = ?";
        let body: Option<String> = self.one(sql, [project], |row| row.get(0)).optional()?;
        Ok(body.and_then(|body| serde_json::from_str(&body).ok()).unwrap_or_default())
    }

    /// The last event in any chat of a project that says something.
    pub fn last_word(&self, project: &str) -> Result<i64> {
        let sql = format!(
            "SELECT coalesce(max(e.seq), 0) FROM chat c JOIN event e ON e.chat = c.id
            WHERE c.project = ? AND c.deleted IS NULL AND e.kind IN {NEWS}"
        );
        Ok(self.one(&sql, [project], |row| row.get(0))?)
    }

    /// Chats of a project in which something was said since then, the latest first.
    pub fn chats_of(&self, project: &str, since: &str) -> Result<Vec<ChatRow>> {
        let sql = format!("{CHAT} WHERE project = ? AND deleted IS NULL AND updated >= ? ORDER BY updated DESC");
        self.all(&sql, [project, since], chat)
    }

    /// What the person has said in every chat, as far as it may name a task by its number or its address, with the title. The
    /// chat, its project and the words, the lately used first.
    pub fn words_about_tasks(&self) -> Result<Vec<(String, String, String)>> {
        let sql = "SELECT c.id, c.project, c.title || ' ' || coalesce(e.body, '') FROM chat c
            LEFT JOIN event e ON e.chat = c.id AND e.kind = 'user'
                AND (e.body GLOB '*#[0-9]*' OR e.body GLOB '*/issues/[0-9]*' OR e.body GLOB '*/pull/[0-9]*')
            WHERE c.deleted IS NULL ORDER BY c.updated DESC";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
    }

    /// Chats that work in a copy, with its folder.
    pub fn chats_in_copies(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT id, folder FROM chat WHERE folder IS NOT NULL AND deleted IS NULL ORDER BY updated DESC";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }

    /// Ids and folders, the lately used first.
    pub fn projects_by_use(&self) -> Result<Vec<(String, String)>> {
        let sql = "SELECT p.id, p.path FROM project p LEFT JOIN chat c ON c.project = p.id AND c.deleted IS NULL
            WHERE p.gone = 0 GROUP BY p.id ORDER BY max(c.updated) DESC NULLS LAST, p.name COLLATE NOCASE";
        self.all(sql, [], |row| Ok((row.get(0)?, row.get(1)?)))
    }
}

impl Writing<'_> {
    /// A folder that was taken off the list and comes back is the same project, with its chats.
    pub fn add_project(&self, id: &str, name: &str, path: &str) -> Result<Project> {
        self.db.execute(
            "INSERT INTO project(id, name, path) VALUES(?, ?, ?) ON CONFLICT(path) DO UPDATE SET gone = 0",
            [id, name, path],
        )?;
        self.project_at(path)
    }

    /// The project of a folder, without a place in the list if it had none: for a chat that only lies in the archive.
    pub fn know_project(&self, id: &str, name: &str, path: &str) -> Result<Project> {
        self.db.execute("INSERT OR IGNORE INTO project(id, name, path, gone) VALUES(?, ?, ?, 1)", [id, name, path])?;
        self.project_at(path)
    }

    pub fn remove_project(&self, id: &str) -> Result<()> {
        self.db.execute("UPDATE project SET gone = 1 WHERE id = ?", [id])?;
        Ok(())
    }

    pub fn set_sources(&self, project: &str, folders: &[String]) -> Result<()> {
        self.whole(|| {
            self.db.execute("DELETE FROM source WHERE project = ?", [project])?;
            for folder in folders {
                self.db.execute("INSERT OR IGNORE INTO source(project, path) VALUES(?, ?)", [project, folder])?;
            }
            Ok(())
        })
    }

    /// What no project has any more, none of them has to say no to.
    pub fn set_shared_sources(&self, folders: &[String]) -> Result<()> {
        self.whole(|| {
            self.db.execute("DELETE FROM shared_source", [])?;
            for folder in folders {
                self.db.execute("INSERT OR IGNORE INTO shared_source(path) VALUES(?)", [folder])?;
            }
            self.db.execute("DELETE FROM unwanted_source WHERE path NOT IN (SELECT path FROM shared_source)", [])?;
            Ok(())
        })
    }

    pub fn set_unwanted(&self, project: &str, folders: &[String]) -> Result<()> {
        self.whole(|| {
            self.db.execute("DELETE FROM unwanted_source WHERE project = ?", [project])?;
            for folder in folders {
                let sql = "INSERT OR IGNORE INTO unwanted_source(project, path)
                    SELECT ?, path FROM shared_source WHERE path = ?";
                self.db.execute(sql, [project, folder])?;
            }
            Ok(())
        })
    }

    pub fn keep_reading(&self, folder: &str, member: &str) -> Result<()> {
        let sql = "INSERT OR REPLACE INTO reading(path, at, member) VALUES(?, ?, ?)";
        self.db.execute(sql, [folder, &now(), member])?;
        Ok(())
    }

    pub fn keep_digest(&self, project: &str, digest: &Digest) -> Result<()> {
        let body = serde_json::to_string(digest)?;
        self.db.execute("INSERT OR REPLACE INTO digest(project, body) VALUES(?, ?)", [project, &body])?;
        Ok(())
    }
}
