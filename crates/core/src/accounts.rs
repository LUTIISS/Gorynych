//! An account is a folder: `<root>/claude/<name>` is a `CLAUDE_CONFIG_DIR`, `<root>/codex/<name>` a `CODEX_HOME`.
//! The program keeps its login, settings and history there, so accounts cannot mix. The list of accounts is the list
//! of folders; there is no database of them. "own" is the login that the program already has on this Mac.

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

use anyhow::{Context as _, Result, bail, ensure};

use crate::provider::Provider;
use crate::{say, word};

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
        let (key, name) = id.split_once('/').context(word!("Такой подписки нет", "There is no such subscription"))?;
        let provider = Provider::ALL.into_iter().find(|provider| provider.key() == key);
        let account = Self {
            provider: provider.context(word!("Такой подписки нет", "There is no such subscription"))?,
            name: name.into(),
        };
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
        if self.is_own() { word!("Основная", "Main") } else { &self.name }
    }
}

#[derive(Clone, Debug)]
pub struct Accounts {
    root: PathBuf,
    /// Where the programs keep what belongs to the account of this Mac.
    home: PathBuf,
}

/// What the person has set up once and expects everywhere: rules, skills, commands, settings with their guards. Never
/// a login, and never a conversation.
fn shared(provider: Provider) -> (&'static str, &'static [&'static str]) {
    match provider {
        Provider::Claude => {
            (".claude", &["CLAUDE.md", "settings.json", "skills", "commands", "agents", "plugins", "output-styles"])
        }
        Provider::Codex => (".codex", &["AGENTS.md", "config.toml", "skills", "prompts", "rules"]),
        Provider::Antigravity => ("", &[]),
    }
}

impl Accounts {
    pub fn new(root: PathBuf, home: PathBuf) -> Self {
        Self { root, home }
    }

    /// An account of ours works by the same rules as the main one. These are links, so there is one copy and a change
    /// counts everywhere. What the account has of its own stays.
    pub fn share(&self, account: &AccountRef) -> Result<()> {
        let Some(folder) = self.folder(account) else { return Ok(()) };
        let (of_main, names) = shared(account.provider);
        for name in names {
            let (from, to) = (self.home.join(of_main).join(name), folder.join(name));
            // `exists` follows a link, so one that leads nowhere is made anew.
            if from.exists() && !to.exists() {
                let _ = std::fs::remove_file(&to);
                std::os::unix::fs::symlink(&from, &to)?;
            }
        }
        Ok(())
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
            bail!(say!(
                "У {} пока может быть только одна подписка на этом Mac",
                "{} can only have one subscription on this Mac for now",
                provider.title()
            ));
        }
        // Folder names on a Mac do not tell capitals apart.
        let taken =
            self.list().into_iter().any(|a| a.provider == provider && a.name.to_lowercase() == name.to_lowercase());
        if taken || name.to_lowercase() == OWN {
            bail!(say!("Подписка с именем «{name}» уже есть", "There is already a subscription called “{name}”"));
        }
        let account = AccountRef { provider, name: name.into() };
        let folder = self.folder(&account).context("no folder")?;
        std::fs::create_dir_all(&folder).with_context(|| {
            say!("Не удалось создать папку {}", "The folder {} could not be made", folder.display())
        })?;
        private(&folder)?;
        Ok(account)
    }

    /// The folder is set aside, not erased: it holds the history of every conversation on this account.
    pub fn remove(&self, account: &AccountRef) -> Result<()> {
        let folder = self.folder(account).context(word!(
            "Основную подписку этого Mac убрать нельзя",
            "The main subscription of this Mac cannot be removed"
        ))?;
        let aside = self.root.join("removed");
        std::fs::create_dir_all(&aside)?;
        private(&aside)?;
        let when = jiff::Timestamp::now().strftime("%Y-%m-%d_%H-%M-%S");
        let to = aside.join(format!("{}-{}-{when}", account.provider.key(), account.name));
        std::fs::rename(&folder, to)
            .context(word!("Не удалось убрать папку подписки", "The folder of the subscription could not be removed"))
    }
}

/// The folder holds logins, so nobody else on this Mac may look inside.
pub fn private(folder: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o700))?;
    Ok(())
}

/// The name of a folder becomes of it, right below our own, and it has to be readable in a list and in the Finder.
pub fn validate_name(name: &str) -> Result<()> {
    const LONGEST: usize = 40;
    ensure!(
        (1..=LONGEST).contains(&name.chars().count()),
        word!("Имя подписки должно быть от 1 до 40 знаков", "The name of a subscription has 1 to 40 characters")
    );
    let mut parts = Path::new(name).components();
    let is_one_folder = matches!((parts.next(), parts.next()), (Some(Component::Normal(one)), None) if one == name);
    // The Finder hides what begins with a dot and shows a colon as a slash, and in a terminal the other slash means something else.
    let is_readable = !name.starts_with('.') && !name.contains([':', '\\']) && !name.contains(char::is_control);
    ensure!(
        is_one_folder && is_readable,
        word!(
            "В имени подписки нельзя использовать косую черту, двоеточие и точку в начале",
            "The name of a subscription cannot have a slash or a colon in it, or begin with a dot"
        )
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accounts() -> (tempfile::TempDir, Accounts) {
        let dir = tempfile::tempdir().unwrap();
        let accounts = Accounts::new(dir.path().join("accounts"), dir.path().join("home"));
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

    #[test]
    fn another_account_works_by_the_rules_of_the_main_one_and_keeps_its_login() {
        let (dir, accounts) = accounts();
        let main = dir.path().join("home/.claude");
        std::fs::create_dir_all(main.join("skills/dance")).unwrap();
        for file in ["CLAUDE.md", "settings.json", ".credentials.json", "history.jsonl"] {
            std::fs::write(main.join(file), "main").unwrap();
        }
        let account = accounts.create(Provider::Claude, "work").unwrap();
        let folder = accounts.folder(&account).unwrap();
        std::fs::write(folder.join("settings.json"), "its own").unwrap();
        std::os::unix::fs::symlink("/nowhere", folder.join("skills")).unwrap();
        for _ in 0..2 {
            accounts.share(&account).unwrap();
            assert!(folder.join("skills/dance").is_dir());
            assert_eq!(std::fs::read_to_string(folder.join("CLAUDE.md")).unwrap(), "main");
            assert_eq!(std::fs::read_to_string(folder.join("settings.json")).unwrap(), "its own");
            assert!(!folder.join(".credentials.json").exists() && !folder.join("history.jsonl").exists());
        }
        std::fs::write(main.join("CLAUDE.md"), "new").unwrap();
        assert_eq!(std::fs::read_to_string(folder.join("CLAUDE.md")).unwrap(), "new");
        // Taking the account away takes the links, and what they lead to stays.
        accounts.remove(&account).unwrap();
        assert!(main.join("skills/dance").is_dir());
        accounts.share(&AccountRef::own(Provider::Claude)).unwrap();
    }
}
