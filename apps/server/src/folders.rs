//! Folders to choose a project from: the person's home and the drives beside it. Files are never shown.

use std::os::unix::ffi::OsStrExt as _;
use std::path::{Path, PathBuf};

use anyhow::{Context as _, Result, bail};
use serde::Serialize;

#[derive(Serialize)]
pub struct FolderList {
    path: PathBuf,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<PathBuf>,
    folders: Vec<FolderRow>,
}

#[derive(Serialize)]
struct FolderRow {
    name: String,
    path: PathBuf,
    git: bool,
}

/// macOS asks the person before a program looks into these. A look for `.git` must not bring up three questions at once
/// when the list is opened, so they are looked into only when the person goes there.
const ASKED_ABOUT: [&str; 6] = ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures"];

pub fn list(wanted: Option<&Path>) -> Result<FolderList> {
    list_in(&std::env::home_dir().context("no home folder")?, Path::new("/Volumes"), wanted)
}

fn list_in(home: &Path, drives: &Path, wanted: Option<&Path>) -> Result<FolderList> {
    let home = home.canonicalize()?;
    // The tests on GitHub run on Linux, where there is no such folder.
    let drives = drives.canonicalize().unwrap_or_else(|_| drives.to_owned());
    let path = wanted.unwrap_or(&home).canonicalize().context("Такой папки нет")?;
    let on_a_drive = path.starts_with(&drives) && path != drives;
    if !path.starts_with(&home) && !on_a_drive {
        bail!("Показываю только папки внутри {} и на дисках", home.display());
    }
    let Ok(entries) = std::fs::read_dir(&path) else {
        bail!(
            "macOS не пускает Штаб в эту папку. Разреши доступ в настройках: «Конфиденциальность и безопасность», «Файлы и папки»"
        );
    };
    let is_home = path == home;
    let mut folders: Vec<FolderRow> = entries
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .filter(|(name, _)| !name.starts_with('.') && name != "Library" && name != "node_modules")
        .map(|(name, path)| {
            let git = !(is_home && ASKED_ABOUT.contains(&name.as_str())) && path.join(".git").exists();
            FolderRow { name, path, git }
        })
        .collect();
    folders.sort_by_key(|row| row.name.to_lowercase());
    if is_home {
        folders.extend(drives_in(&drives));
    }
    let parent = if is_home {
        None
    } else if path.parent() == Some(&drives) {
        Some(home)
    } else {
        path.parent().map(Path::to_owned)
    };
    Ok(FolderList { path, parent, folders })
}

/// Drives to work on. The system's own is a link here, and an opened installer cannot be written to.
fn drives_in(drives: &Path) -> Vec<FolderRow> {
    let entries = std::fs::read_dir(drives).into_iter().flatten().flatten();
    let mut rows: Vec<FolderRow> = entries
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()) && can_be_written(&entry.path()))
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .filter(|(name, _)| !name.starts_with('.'))
        .map(|(name, path)| FolderRow { name: format!("Диск {name}"), path, git: false })
        .collect();
    rows.sort_by_key(|row| row.name.to_lowercase());
    rows
}

fn can_be_written(path: &Path) -> bool {
    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else { return false };
    // SAFETY: a valid string that ends with a zero, and `access` keeps nothing of it.
    unsafe { libc::access(path.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(test)]
mod tests {
    use std::fs::{Permissions, create_dir_all, set_permissions, write};
    use std::os::unix::fs::PermissionsExt as _;

    use super::*;

    struct Mac {
        home: PathBuf,
        drives: PathBuf,
        _dir: tempfile::TempDir,
    }

    fn mac() -> Mac {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let (home, drives) = (root.join("home"), root.join("Volumes"));
        for folder in
            ["Проекты/сайт/.git", "Проекты/сайт/node_modules", "Documents/.git", "Library", ".config", "code/.git"]
        {
            create_dir_all(home.join(folder)).unwrap();
        }
        write(home.join("заметка.txt"), "").unwrap();
        for folder in ["HDD/Работа/.git", "Installer"] {
            create_dir_all(drives.join(folder)).unwrap();
        }
        std::os::unix::fs::symlink("/", drives.join("Macintosh HD")).unwrap();
        set_permissions(drives.join("Installer"), Permissions::from_mode(0o555)).unwrap();
        Mac { home, drives, _dir: dir }
    }

    impl Mac {
        fn names(&self, wanted: Option<&Path>) -> Vec<String> {
            let list = list_in(&self.home, &self.drives, wanted).unwrap();
            list.folders.into_iter().map(|row| if row.git { format!("{} (git)", row.name) } else { row.name }).collect()
        }
    }

    #[test]
    fn home_shows_folders_and_drives_without_files_and_hidden_ones() {
        assert_eq!(mac().names(None), ["code (git)", "Documents", "Проекты", "Диск HDD"]);
    }

    #[test]
    fn a_project_is_marked_and_what_it_has_installed_is_not_shown() {
        let mac = mac();
        assert_eq!(mac.names(Some(&mac.home.join("Проекты"))), ["сайт (git)"]);
        assert!(mac.names(Some(&mac.home.join("Проекты/сайт"))).is_empty());
    }

    #[test]
    fn a_drive_can_be_walked_and_leads_back_home() {
        let mac = mac();
        let drive = mac.drives.join("HDD");
        assert_eq!(mac.names(Some(&drive)), ["Работа (git)"]);
        let parent = |path: &Path| list_in(&mac.home, &mac.drives, Some(path)).unwrap().parent;
        assert_eq!(parent(&drive), Some(mac.home.clone()));
        assert_eq!(parent(&drive.join("Работа")), Some(drive));
        assert_eq!(parent(&mac.home), None);
        assert_eq!(parent(&mac.home.join("Проекты")), Some(mac.home.clone()));
    }

    #[test]
    fn nothing_else_of_the_mac_is_shown() {
        let mac = mac();
        let elsewhere = ["/", "/etc", "/Users"].map(PathBuf::from);
        let around =
            [mac.drives.clone(), mac.drives.join("Macintosh HD"), mac.home.join(".."), mac.home.join("no such")];
        for path in elsewhere.iter().chain(&around) {
            assert!(list_in(&mac.home, &mac.drives, Some(path)).is_err(), "{}", path.display());
        }
    }
}
