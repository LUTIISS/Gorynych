//! Which chats were open in windows of their own, and where. After a restart of the app or of the whole Mac they are
//! there again.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use gorynych_core::note;

use crate::sheet::is_small_window;

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Kept {
    pub path: String,
    pub frame: String,
}

pub struct Keep {
    file: PathBuf,
    last: Vec<Kept>,
    /// There while the main window is closed and only the icon in the menu bar is left.
    closed: PathBuf,
}

impl Keep {
    /// What was open the last time. A file that cannot be read is no reason not to start.
    pub fn open(data: &Path) -> Self {
        let file = data.join("windows.json");
        let read = std::fs::read(&file).ok().and_then(|bytes| serde_json::from_slice::<Vec<Kept>>(&bytes).ok());
        let mut last = read.unwrap_or_default();
        last.retain(|window| is_small_window(&window.path));
        Self { file, last, closed: data.join("window-closed") }
    }

    pub fn last(&self) -> Vec<Kept> {
        self.last.clone()
    }

    /// Whether the main window was open at the end of the last run.
    pub fn was_shown(&self) -> bool {
        !self.closed.exists()
    }

    pub fn save_whether_shown(&self, is_shown: bool) {
        if is_shown == self.was_shown() {
            return;
        }
        let done = if is_shown { std::fs::remove_file(&self.closed) } else { std::fs::write(&self.closed, "") };
        if let Err(problem) = done {
            note!("whether the window is open was not kept: {problem}");
        }
    }

    pub fn save(&mut self, windows: Vec<Kept>) {
        if windows == self.last {
            return;
        }
        // Beside it first: a Mac that loses its power in the middle must not leave half a file.
        let fresh = self.file.with_extension("new");
        let written = serde_json::to_vec_pretty(&windows).map_err(std::io::Error::other);
        match written.and_then(|bytes| std::fs::write(&fresh, bytes)).and_then(|()| std::fs::rename(&fresh, &self.file))
        {
            Ok(()) => self.last = windows,
            Err(problem) => note!("the windows were not kept: {problem}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(path: &str) -> Kept {
        Kept { path: path.into(), frame: "10 20 560 780 0 0 1440 900 ".into() }
    }

    #[test]
    fn a_window_that_was_closed_stays_so_when_the_app_comes_back_by_itself() {
        let dir = tempfile::tempdir().unwrap();
        let keep = Keep::open(dir.path());
        assert!(keep.was_shown(), "at the very first start");
        for is_shown in [false, false, true, true, false] {
            keep.save_whether_shown(is_shown);
            assert_eq!(Keep::open(dir.path()).was_shown(), is_shown);
        }
    }

    #[test]
    fn windows_are_there_again_after_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(Keep::open(dir.path()).last(), []);
        let windows = vec![window("/w/a-1"), window("/w/b-2")];
        Keep::open(dir.path()).save(windows.clone());
        assert_eq!(Keep::open(dir.path()).last(), windows);
        Keep::open(dir.path()).save(Vec::new());
        assert_eq!(Keep::open(dir.path()).last(), []);
    }

    #[test]
    fn a_file_that_is_broken_or_foreign_opens_nothing() {
        let dir = tempfile::tempdir().unwrap();
        for words in ["", "{", "[1]", r#"[{"path":"/devices","frame":""},{"path":"https://example.com","frame":""}]"#] {
            std::fs::write(dir.path().join("windows.json"), words).unwrap();
            assert_eq!(Keep::open(dir.path()).last(), [], "{words}");
        }
    }
}
