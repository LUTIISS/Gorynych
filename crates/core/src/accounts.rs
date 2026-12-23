//! An account is a folder: `<root>/claude/<name>` is a `CLAUDE_CONFIG_DIR`, `<root>/codex/<name>` a `CODEX_HOME`.
//! The program keeps its login, settings and history there, so accounts cannot mix. The list of accounts is the list
//! of folders; there is no database of them. "own" is the login that the program already has on this Mac.
//!
//! The idea and the rules for names come from Luna, (c) 2026 Nikita Rubin-Mosin, MIT (see THIRD-PARTY.md).

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use anyhow::{Context as _, Result, bail};

use crate::provider::Provider;

pub const OWN: &str = "own";

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct AccountRef {
    pub provider: Provider,
    pub name: String,
}

impl AccountRef {
    pub fn own(provider: Provider) -> Self {
        Self { provider, name: OWN.into() }
    }

    pub fn id(&self) -> String {
        format!("{}/{}", self.provider.key(), self.name)
    }

    pub fn parse(id: &str) -> Result<Self> {
        let (key, name) = id.split_once('/').context("Такой подписки нет")?;
        let provider = Provider::ALL.into_iter().find(|provider| provider.key() == key);
        let account = Self { provider: provider.context("Такой подписки нет")?, name: name.into() };
        // The id comes from the page, and the name becomes a part of a path.
        if !account.is_own() {
            validate_name(name)?;
        }
        Ok(account)
    }

    pub fn is_own(&self) -> bool {
        self.name == OWN
    }

    pub fn shown_name(&self) -> &str {
        if self.is_own() { "Основная" } else { &self.name }
    }
}

#[derive(Clone, Debug)]
pub struct Accounts {
    root: PathBuf,
}

impl Accounts {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn folder(&self, account: &AccountRef) -> Option<PathBuf> {
        (!account.is_own()).then(|| self.root.join(account.provider.key()).join(&account.name))
    }

    /// What the program needs in its environment to run on this account.
    pub fn environment(&self, account: &AccountRef) -> Option<(&'static str, OsString)> {
        Some((account.provider.folder_variable()?, self.folder(account)?.into_os_string()))
    }

    pub fn exists(&self, account: &AccountRef) -> bool {
        self.folder(account).is_none_or(|folder| folder.is_dir())
    }

    pub fn list(&self) -> Vec<AccountRef> {
        let mut found: Vec<AccountRef> = Provider::ALL.into_iter().map(AccountRef::own).collect();
        for provider in Provider::ALL.into_iter().filter(|provider| provider.folder_variable().is_some()) {
            let Ok(folders) = std::fs::read_dir(self.root.join(provider.key())) else { continue };
            let names = folders.flatten().filter(|entry| entry.path().is_dir());
            let names = names.filter_map(|entry| entry.file_name().into_string().ok());
            let names = names.filter(|name| name != OWN && validate_name(name).is_ok());
            let mut names: Vec<String> = names.collect();
            names.sort_by_key(|name| name.to_lowercase());
            found.extend(names.into_iter().map(|name| AccountRef { provider, name }));
        }
        found
    }

    pub fn create(&self, provider: Provider, name: &str) -> Result<AccountRef> {
        let name = name.trim();
        validate_name(name)?;
        if provider.folder_variable().is_none() {
            bail!("У {} пока может быть только одна подписка на этом Mac", provider.title());
        }
        // Folder names on a Mac do not tell capitals apart.
        let taken =
            self.list().into_iter().any(|a| a.provider == provider && a.name.to_lowercase() == name.to_lowercase());
        if taken || name.to_lowercase() == OWN {
            bail!("Подписка с именем «{name}» уже есть");
        }
        let account = AccountRef { provider, name: name.into() };
        let folder = self.folder(&account).context("no folder")?;
        std::fs::create_dir_all(&folder).with_context(|| format!("Не удалось создать папку {}", folder.display()))?;
        private(&folder)?;
        Ok(account)
    }

    /// The folder is set aside, not erased: it holds the history of every conversation on this account.
    pub fn remove(&self, account: &AccountRef) -> Result<()> {
        let folder = self.folder(account).context("Основную подписку этого Mac убрать нельзя")?;
        let aside = self.root.join("removed");
        std::fs::create_dir_all(&aside)?;
        private(&aside)?;
        let when = jiff::Timestamp::now().strftime("%Y-%m-%d_%H-%M-%S");
        let to = aside.join(format!("{}-{}-{when}", account.provider.key(), account.name));
        std::fs::rename(&folder, to).context("Не удалось убрать папку подписки")
    }
}

/// The folder holds logins, so nobody else on this Mac may look inside.
pub fn private(folder: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700))?;
    Ok(())
}

pub fn validate_name(name: &str) -> Result<()> {
    if name.is_empty() || name.chars().count() > 40 {
        bail!("Имя подписки должно быть от 1 до 40 знаков");
    }
    if name.starts_with('.') || name.chars().any(|c| matches!(c, '/' | '\\' | ':') || c.is_control()) {
        bail!("В имени подписки нельзя использовать косую черту, двоеточие и точку в начале");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accounts() -> (tempfile::TempDir, Accounts) {
        let dir = tempfile::tempdir().unwrap();
        let accounts = Accounts::new(dir.path().join("accounts"));
        (dir, accounts)
    }

    #[test]
    fn every_account_has_a_folder_of_its_own_and_the_macs_login_has_none() {
        let (_dir, accounts) = accounts();
        let work = accounts.create(Provider::Claude, "Рабочая").unwrap();
        let (variable, folder) = accounts.environment(&work).unwrap();
        assert_eq!(variable, "CLAUDE_CONFIG_DIR");
        assert!(Path::new(&folder).ends_with("claude/Рабочая"));
        assert_eq!(accounts.environment(&AccountRef::own(Provider::Claude)), None);
        assert_eq!(
            accounts.create(Provider::Codex, "x").map(|a| accounts.environment(&a).unwrap().0).unwrap(),
            "CODEX_HOME"
        );
    }

    #[test]
    fn the_list_is_what_lies_in_the_folder() {
        let (_dir, accounts) = accounts();
        accounts.create(Provider::Claude, "б").unwrap();
        accounts.create(Provider::Claude, "а").unwrap();
        std::fs::write(accounts.root.join("claude/file"), "").unwrap();
        let ids: Vec<String> = accounts.list().iter().map(AccountRef::id).collect();
        assert_eq!(ids, ["claude/own", "codex/own", "antigravity/own", "claude/а", "claude/б"]);
    }

    #[test]
    fn a_name_cannot_lead_out_of_the_folder() {
        for name in ["", ".", "..", "../x", "a/b", "a:b", ".hidden", "a\nb"] {
            assert!(validate_name(name).is_err(), "{name:?}");
            assert!(AccountRef::parse(&format!("claude/{name}")).is_err(), "{name:?}");
        }
        assert!(AccountRef::parse("claude/own").unwrap().is_own());
        assert!(AccountRef::parse("nobody/own").is_err());
    }

    #[test]
    fn the_same_name_twice_is_refused_whatever_the_capitals() {
        let (_dir, accounts) = accounts();
        accounts.create(Provider::Claude, "Work").unwrap();
        assert!(accounts.create(Provider::Claude, "work").is_err());
        assert!(accounts.create(Provider::Claude, "Own").is_err());
        accounts.create(Provider::Codex, "work").unwrap();
    }

    #[test]
    fn a_removed_account_keeps_its_history_aside() {
        let (_dir, accounts) = accounts();
        let work = accounts.create(Provider::Claude, "work").unwrap();
        std::fs::write(accounts.folder(&work).unwrap().join("history"), "x").unwrap();
        accounts.remove(&work).unwrap();
        assert!(!accounts.exists(&work));
        let aside = std::fs::read_dir(accounts.root.join("removed")).unwrap().next().unwrap().unwrap();
        assert!(aside.path().join("history").is_file());
        assert!(accounts.remove(&AccountRef::own(Provider::Claude)).is_err());
    }

    #[test]
    fn nobody_else_on_this_mac_can_look_into_an_account() {
        use std::os::unix::fs::PermissionsExt as _;
        let (_dir, accounts) = accounts();
        let work = accounts.create(Provider::Claude, "work").unwrap();
        let mode = std::fs::metadata(accounts.folder(&work).unwrap()).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
    }

    #[test]
    fn antigravity_has_one_account_only() {
        let (_dir, accounts) = accounts();
        assert!(accounts.create(Provider::Antigravity, "second").is_err());
    }
}
