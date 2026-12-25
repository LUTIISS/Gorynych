//! The folders that a project knows: its own one, the working copies in which its chats work, and those beside it that the
//! person has connected to it. Whatever has to be decided by where a file lies is decided here.

use std::path::{Path, PathBuf};

use anyhow::{Context as _, Result};

use crate::core::Core;
use crate::word;

#[derive(Clone, Debug)]
pub(crate) struct Ground {
    /// From here an agent counts when it writes `src/app.tsx`: the working copy first, then the project.
    pub folders: Vec<PathBuf>,
    /// Where the chat has worked before. What was said there counts from there, and nothing else in them belongs to it any more.
    pub former: Vec<PathBuf>,
    /// Beside the project: calls, plans, notes, its own ones and those for all projects (`context.rs`).
    beside: Vec<PathBuf>,
    pub home: PathBuf,
}

impl Core {
    /// What the project of a chat knows, with the working copy of this chat.
    pub(crate) fn ground_of_chat(&self, chat: &str) -> Result<Ground> {
        let inner = self.lock();
        let known = inner.store.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
        let folder = inner.store.folder_of(chat)?.context(word!("Такого проекта нет", "There is no such project"))?;
        let project = inner.store.project_path(&known.project)?.unwrap_or_else(|| folder.clone());
        let mut folders = vec![PathBuf::from(folder), PathBuf::from(project)];
        folders.dedup();
        let beside = inner.store.context(&known.project)?.into_iter().map(PathBuf::from).collect();
        // The last one first.
        let former = inner.store.former_folders(chat)?.into_iter().rev().map(|(_, folder)| folder.into()).collect();
        Ok(Ground { folders, former, beside, home: self.home().to_owned() })
    }
}

impl Core {
    /// All folders of a project: its own one, every working copy of it, and those with context.
    pub(crate) async fn ground_of_project(&self, project: &str) -> Result<Ground> {
        let folder = self.project_folder(project)?;
        let beside: Vec<PathBuf> = self.lock().store.context(project)?.into_iter().map(PathBuf::from).collect();
        let copies = self.copies_of(project).await?;
        let folders =
            std::iter::once(folder.clone()).chain(copies.into_iter().filter(|copy| *copy != folder)).collect();
        Ok(Ground { folders, former: Vec::new(), beside, home: self.home().to_owned() })
    }
}

impl Ground {
    #[cfg(test)]
    pub fn new(folder: &str, beside: &str, home: &str) -> Self {
        Self { folders: vec![folder.into()], former: Vec::new(), beside: vec![beside.into()], home: home.into() }
    }

    /// Whether a path is or lies in a folder that this project knows, by the letter. The home folder can be a project too: what
    /// programs keep there for themselves is still not a part of it.
    pub fn holds(&self, path: &Path) -> bool {
        let is_of_the_mac = |root: &Path| {
            let first = path.strip_prefix(&self.home).ok().and_then(|rest| rest.components().next());
            let Some(first) = first else { return false };
            let is_hidden = first.as_os_str().to_string_lossy().starts_with('.') || first.as_os_str() == "Library";
            is_hidden && !root.starts_with(self.home.join(first))
        };
        let mut all = self.folders.iter().chain(&self.beside);
        all.any(|root| path.starts_with(root) && !is_of_the_mac(root))
    }

    /// The same for a path without links in it: the folders themselves may be links, and those are followed.
    pub fn really_holds(&self, real: &Path) -> bool {
        let follow = |folders: &[PathBuf]| -> Vec<PathBuf> {
            folders.iter().filter_map(|folder| folder.canonicalize().ok()).collect()
        };
        let home = self.home.canonicalize().unwrap_or_else(|_| self.home.clone());
        Self { folders: follow(&self.folders), former: Vec::new(), beside: follow(&self.beside), home }.holds(real)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_project_that_is_the_whole_home_folder_has_nothing_of_the_mac_in_it() {
        let ground = |folder: &str| Ground::new(folder, "/Volumes/Заметки", "/Users/me");
        let home = ground("/Users/me");
        for (path, yes) in [
            ("/Users/me", true),
            ("/Users/me/Desktop/a.pdf", true),
            ("/Users/me/Library/Caches/a.png", false),
            ("/Users/me/.zshrc", false),
            ("/Users/other/a.pdf", false),
            ("/Volumes/Заметки/a.md", true),
            ("/Volumes/Заметки два/a.md", false),
        ] {
            assert_eq!(home.holds(Path::new(path)), yes, "{path}");
        }
        // Somebody who makes such a folder a project means it.
        assert!(ground("/Users/me/.config/fish").holds(Path::new("/Users/me/.config/fish/config.fish")));
    }
}
