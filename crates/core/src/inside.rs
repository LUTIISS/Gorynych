//! What lies in a folder or in an archive, to be read as a list. A folder shows only what the chat may open, and nothing at all
//! when it is one of those that hold a whole life: the desktop was named because a file lies there, and not for everything else.

use std::path::Path;

use serde::Serialize;
use unicode_normalization::UnicodeNormalization as _;

use crate::kinds::{self, Kind};
use crate::papers::is_secret;

/// What a page is told about it.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Inside {
    pub entries: Vec<Entry>,
    /// So many are there as well.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<usize>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Entry {
    /// In an archive with the folders before it.
    pub name: String,
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    /// With this it can be opened. What is in an archive has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

/// Longer lists nobody reads.
const MOST: usize = 500;

const LARGE: &[&str] =
    &["Applications", "Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures", "Public"];
/// The disk of iCloud, and those of others.
const DRIVES: &[&str] =
    &["Library/Mobile Documents", "Library/Mobile Documents/com~apple~CloudDocs", "Library/CloudStorage"];

/// The home folder, the desktop, a whole drive, the folders of macOS. `path` has no links in it.
pub(crate) fn is_wide(path: &Path, home: &Path) -> bool {
    if home.starts_with(path) {
        return true;
    }
    if let Ok(rest) = path.strip_prefix(home) {
        let is_drive = rest.starts_with("Library/CloudStorage") && rest.components().count() == 3;
        return is_drive || LARGE.iter().chain(DRIVES).any(|one| rest == Path::new(one));
    }
    let depth = path.components().count() - 1;
    let is_drive = path.starts_with("/Volumes") && depth <= 2;
    let is_temporary = path.starts_with("/private") && depth <= 2;
    depth <= 1 || is_drive || is_temporary || path.starts_with("/System") || path.starts_with("/Library")
}

/// Folders first and then files, each by their names, as people count: 2 comes before 10.
pub(crate) fn of_folder(folder: &Path, shown: &Path) -> std::io::Result<Inside> {
    let mut entries: Vec<Entry> = std::fs::read_dir(folder)?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = shown.join(&name);
            if name.starts_with('.') || is_secret(&path) {
                return None;
            }
            let about = std::fs::metadata(entry.path()).ok()?;
            let kind = if about.is_dir() && !kinds::is_package(&name) { Kind::Folder } else { kinds::by_name(&name) };
            let size = about.is_file().then_some(about.len());
            Some(Entry { name, kind, size, path: Some(path.to_string_lossy().into_owned()) })
        })
        .collect();
    entries.sort_by_cached_key(|entry| (entry.kind != Kind::Folder, in_order(&entry.name)));
    Ok(cut(entries))
}

fn cut(mut entries: Vec<Entry>) -> Inside {
    let more = entries.len().checked_sub(MOST).filter(|more| *more > 0);
    entries.truncate(MOST);
    Inside { entries, more }
}

/// Numbers in a name are compared as numbers.
fn in_order(name: &str) -> Vec<(u64, String)> {
    let mut parts = vec![(0, String::new())];
    let mut letters = name.chars().peekable();
    while let Some(letter) = letters.next() {
        if let Some(digit) = letter.to_digit(10) {
            let mut number = u64::from(digit);
            while let Some(digit) = letters.peek().and_then(|next| next.to_digit(10)) {
                number = number.saturating_mul(10).saturating_add(digit.into());
                letters.next();
            }
            parts.push((number, String::new()));
        } else if let Some((_, words)) = parts.last_mut() {
            words.extend(letter.to_lowercase());
        }
    }
    parts
}

/// What `tar -tv` has said of an archive, line by line:
/// `-rw-r--r--  0 me     staff    4100 Dec 24 20:00 site/index.html`.
pub(crate) fn of_archive(said: &str) -> Inside {
    let entries = said.lines().filter_map(|line| {
        let is_folder = line.starts_with('d');
        let mut rest = line;
        let mut words = [""; 8];
        for word in &mut words {
            rest = rest.trim_start();
            let end = rest.find(' ')?;
            (*word, rest) = rest.split_at(end);
        }
        // Behind an arrow stands where a link leads.
        let name = rest.strip_prefix(' ')?.split(" -> ").next()?.trim_end_matches('/');
        let last = name.rsplit('/').next().unwrap_or_default();
        // What macOS packs along for itself.
        if name.is_empty() || name.starts_with("__MACOSX") || last == ".DS_Store" || last.starts_with("._") {
            return None;
        }
        let kind = if is_folder { Kind::Folder } else { kinds::by_name(name) };
        let size = words[4].parse().ok().filter(|_| !is_folder);
        // On a Mac `tar` takes letters like "й" to pieces.
        Some(Entry { name: name.nfc().collect(), kind, size, path: None })
    });
    // Folders are in the names of what lies in them already.
    cut(entries.filter(|entry| entry.kind != Kind::Folder).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_that_holds_a_whole_life_is_not_told_apart_by_its_name() {
        let home = Path::new("/Users/me");
        for wide in [
            "/",
            "/Users",
            "/Users/me",
            "/Users/me/Desktop",
            "/Users/me/Library",
            "/Volumes/HDD",
            "/private/tmp",
            "/System/Library",
            "/Users/me/Library/Mobile Documents/com~apple~CloudDocs",
            "/Users/me/Library/CloudStorage/Dropbox",
            "/usr",
        ] {
            assert!(is_wide(Path::new(wide), home), "{wide}");
        }
        for narrow in [
            "/Users/me/Desktop/Отчёты",
            "/Users/me/Projects",
            "/Volumes/HDD/Съёмка",
            "/private/tmp/shots",
            "/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Отчёты",
            "/Users/other/Desktop",
        ] {
            assert!(!is_wide(Path::new(narrow), home), "{narrow}");
        }
    }

    #[test]
    fn a_folder_shows_folders_first_counts_as_people_do_and_keeps_keys_to_itself() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["слайд 10.png", "слайд 2.png", "план.md", ".скрытое", "server.pem"] {
            std::fs::write(dir.path().join(name), "ab").unwrap();
        }
        std::fs::create_dir(dir.path().join("я папка")).unwrap();
        let inside = of_folder(dir.path(), Path::new("/показано")).unwrap();
        let names: Vec<_> = inside.entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, ["я папка", "план.md", "слайд 2.png", "слайд 10.png"]);
        let plan = &inside.entries[1];
        assert_eq!((plan.kind, plan.size, plan.path.as_deref()), (Kind::Markdown, Some(2), Some("/показано/план.md")));
        assert_eq!(inside.more, None);
    }

    #[test]
    fn an_archive_is_read_as_tar_tells_it() {
        let said = "drwxr-xr-x  0 me     staff       0 Dec 24 20:00 site/\n\
            -rw-r--r--  0 me     staff    4100 Dec 24 20:00 site/index.html\n\
            -rw-r--r--  0 0      0          12 Jan  5  2025 site/мои\u{306} план.md\n\
            lrwxr-xr-x  0 me     staff       0 Dec 24 20:00 site/last -> index.html\n\
            -rw-r--r--  0 0      0          12 Jan  5  2025 __MACOSX/site/._index.html\n\
            -rw-r--r--  0 me     staff     163 Dec 24 20:00 site/._index.html\n\
            nothing that anybody knows\n";
        let inside = of_archive(said);
        let seen: Vec<_> = inside.entries.iter().map(|entry| (entry.name.as_str(), entry.kind, entry.size)).collect();
        assert_eq!(
            seen,
            [
                ("site/index.html", Kind::Page, Some(4100)),
                ("site/мой план.md", Kind::Markdown, Some(12)),
                ("site/last", Kind::Other, Some(0)),
            ]
        );
        let many: String = (0..700).map(|n| format!("-rw-r--r--  0 0  0  1 Jan  5  2025 a/{n}.txt\n")).collect();
        let inside = of_archive(&many);
        assert_eq!((inside.entries.len(), inside.more), (500, Some(200)));
    }
}
