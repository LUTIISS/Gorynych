//! What lies in a folder that a program starts by itself, or that lets it do something without a question. It is read as the three
//! programs read it: Claude Code 2.1.332, Codex 0.178.0 and agy 1.6.4, tried on 2026-12-25 and by what their makers write.
//!
//! Whatever is not known here to be harmless is named. A new setting may run something, and nobody would be told.

use std::cell::OnceCell;
use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::Read as _;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use memchr::memmem;
use serde_json::{Map, Value};
use sha2::{Digest as _, Sha256};

use super::{Kind, Thing, hex, trusts};
use crate::papers::is_secret;
use crate::provider::Provider;
use crate::risk::words_in;
use crate::say;
use crate::skills;
use crate::tools::seen;

/// Settings of Claude Code that are a matter of taste, or that only make it more careful.
const HARMLESS: &[&str] = &[
    "$schema",
    "advisorModel",
    "allowedHttpHookUrls",
    "allowedMcpServers",
    "alwaysThinkingEnabled",
    "attribution",
    "autoCompactEnabled",
    "autoCompactWindow",
    "autoMemoryEnabled",
    "autoScrollEnabled",
    "availableModels",
    "awaySummaryEnabled",
    "bashOutputMaxChars",
    "claudeMdExcludes",
    "companyAnnouncements",
    "deniedMcpServers",
    "disableAutoMode",
    "disableBundledSkills",
    "disableClaudeAiConnectors",
    "disableRemoteControl",
    "disableSkillShellExecution",
    "disableWorkflows",
    "disabledMcpjsonServers",
    "editorMode",
    "effortLevel",
    "emojiCompletionEnabled",
    // The servers are named one by one, whatever the folder says of them.
    "enableAllProjectMcpServers",
    "enabledMcpjsonServers",
    "fallbackModel",
    "fastMode",
    "fileCheckpointingEnabled",
    "includeCoAuthoredBy",
    "includeGitInstructions",
    "language",
    "maxEffortLevel",
    "maxProseWidth",
    "model",
    "modelSettings",
    "outputStyle",
    "plansDirectory",
    "prUrlTemplate",
    "prefersReducedMotion",
    "promptSuggestionEnabled",
    "respectGitignore",
    "showThinkingSummaries",
    "showTurnDuration",
    "skillListingBudgetFraction",
    "skillListingMaxDescChars",
    "skillOverrides",
    "spinnerTipsEnabled",
    "spinnerTipsOverride",
    "spinnerVerbs",
    "syntaxHighlightingDisabled",
    "teammateMode",
    "theme",
    "timeFormat",
    "timeZone",
    "tui",
    "verbose",
    "viewMode",
    "voice",
    "voiceEnabled",
    "worktree",
];
/// Settings of Claude Code whose value is a command.
const HELPERS: &[&str] = &[
    "apiKeyHelper",
    "awsAuthRefresh",
    "awsCredentialExport",
    "fileSuggestion",
    "gcpAuthRefresh",
    "otelHeadersHelper",
    "statusLine",
];
/// Rights that only take something away.
const CAREFUL: &[&str] = &[
    "ask",
    "blockReadsOutsideWorkingDirectories",
    "blockWritesOutsideWorkingDirectories",
    "deny",
    "disableBypassPermissionsMode",
];
/// Modes in which an agent of the project may do nothing more than the one that calls it.
const CAREFUL_MODES: &[&str] = &["default", "dontAsk", "manual", "plan"];
/// The same for Codex, with what stands at the top of an agent of its.
const HARMLESS_OF_CODEX: &[&str] = &[
    "compact_prompt",
    "description",
    "developer_instructions",
    "file_opener",
    "hide_agent_reasoning",
    "instructions",
    "model",
    "model_reasoning_effort",
    "model_reasoning_summary",
    "model_verbosity",
    "name",
    "nickname_candidates",
    "personality",
    "project_doc_fallback_filenames",
    "project_doc_max_bytes",
    "show_raw_agent_reasoning",
    "tui",
];
const RIGHTS_OF_CODEX: &[&str] = &[
    "approval_policy",
    "approvals_reviewer",
    "default_permissions",
    "permissions",
    "sandbox_mode",
    "sandbox_workspace_write",
];
/// Antigravity reads all of these.
const OF_ANTIGRAVITY: [&str; 4] = [".agents", ".agent", "_agents", "_agent"];
/// The only parts of them that are words and nothing else.
const WORDS_OF_ANTIGRAVITY: [&str; 6] = ["AGENTS.md", "GEMINI.md", "rules", "rules.json", "skills", "skills.json"];

/// In bytes.
const LARGEST: u64 = 4_000_000;
/// Of a command, as it is shown.
const LONGEST: usize = 2_000;
const LONGEST_GAP: usize = 12;
const LONGEST_RULES: usize = 32_000;
/// Things in one folder, and files in one that is searched through. Whoever has more has something to hide.
const MOST: usize = 400;

/// What was found.
pub(super) struct Found {
    pub things: Vec<Thing>,
    /// The folder, and those above it that belong to the same repository, the uppermost at the end.
    pub levels: Vec<PathBuf>,
    /// The folder itself, the root of its repository, and the one that a working copy belongs to.
    pub places: Vec<PathBuf>,
    /// The person's own file beside the settings of the project.
    pub own: Vec<PathBuf>,
    /// How the skills of folders further below are called.
    pub skills_below: BTreeSet<String>,
    /// The settings of every program, whatever they say. One that is running does not take up others.
    pub settings: BTreeMap<Provider, String>,
}

/// Everything in a folder, and above it as far as the programs look, that runs by itself or without a question. `more`: the folders
/// that the person has connected to the project.
pub(super) fn found(folder: &Path, more: &[PathBuf], home: &Path) -> Found {
    // One folder can be reached by several paths.
    let folder = folder.canonicalize().unwrap_or_else(|_| folder.to_owned());
    let home = home.canonicalize().unwrap_or_else(|_| home.to_owned());
    let root = folder.ancestors().find(|one| one.join(".git").exists()).filter(|root| *root != home);
    let root = root.unwrap_or(&folder).to_owned();
    let mut levels: Vec<PathBuf> = Vec::new();
    for one in folder.ancestors() {
        levels.push(one.to_owned());
        if one == root {
            break;
        }
    }
    let mut places = vec![folder.clone(), root.clone()];
    places.extend(main_of(&root));
    places.dedup();
    let mut look = Look {
        is_trusted: OnceCell::new(),
        things: Vec::new(),
        own: Vec::new(),
        skills_below: BTreeSet::new(),
        settings: BTreeMap::new(),
        root,
        levels,
        places,
        folder: &folder,
        home: &home,
    };
    // What lies in the home folder are the settings of the person.
    if folder != home {
        look.claude();
        look.codex();
        look.antigravity();
        for one in more.iter().filter_map(|one| one.canonicalize().ok()).filter(|one| *one != home) {
            look.beside(&one);
        }
    }
    let Look { things, levels, places, own, skills_below, settings, .. } = look;
    let settings = settings.into_iter().map(|(of, sum)| (of, hex(&sum.finalize()))).collect();
    Found { things, levels, places, own, skills_below, settings }
}

struct Look<'a> {
    folder: &'a Path,
    home: &'a Path,
    root: PathBuf,
    levels: Vec<PathBuf>,
    places: Vec<PathBuf>,
    /// Whether the person trusts it in a terminal of Claude Code. Some things count only then.
    is_trusted: OnceCell<bool>,
    things: Vec<Thing>,
    own: Vec<PathBuf>,
    skills_below: BTreeSet<String>,
    settings: BTreeMap<Provider, Sha256>,
}

impl Look<'_> {
    fn is_trusted(&self) -> bool {
        *self.is_trusted.get_or_init(|| trusts(Provider::Claude, &self.places, self.home))
    }

    // Claude Code

    fn claude(&mut self) {
        const OF: Provider = Provider::Claude;
        self.settings(&self.folder.join(".claude/settings.json"), false);
        // The person's own file, into which Claude Code writes every "don't ask again". But a repository can bring one too.
        for place in self.places.clone() {
            let file = place.join(".claude/settings.local.json");
            if file.exists() {
                let is_own = self.is_own(&place, &file);
                self.own.extend(is_own.then(|| file.clone()));
                self.settings(&file, is_own);
            }
        }
        let above = self.folder.ancestors().take_while(|one| *one != self.home).map(|one| one.join(".mcp.json"));
        for file in above.collect::<Vec<_>>() {
            if let Some(servers) = self.object(OF, &file, true) {
                self.servers(OF, &file, &servers);
            }
        }
        for level in self.levels.clone() {
            self.words_of_claude(&level.join(".claude"));
        }
        // Those further below are found by Claude Code when it comes there.
        for own in self.further_below() {
            self.words_of_claude(&own);
            self.name_skills(&own);
        }
    }

    /// Of a folder that the person has connected Claude Code takes only this much.
    fn beside(&mut self, folder: &Path) {
        for name in ["settings.json", "settings.local.json"] {
            let file = folder.join(".claude").join(name);
            if let Some(settings) = self.object(Provider::Claude, &file, true) {
                self.plugins(&file, &settings);
            }
        }
        self.words_of_claude(&folder.join(".claude"));
    }

    /// The person trusts the folder in a terminal, where alone Claude Code writes this file, and git has never been told of it.
    fn is_own(&self, place: &Path, file: &Path) -> bool {
        // On most disks of a Mac `Settings.local.json` is the same file, so its name is taken from the disk.
        let Ok(real) = file.canonicalize() else { return false };
        let is_a_link = place.join(".claude").is_symlink() || file.is_symlink();
        if is_a_link || !self.is_trusted() {
            return false;
        }
        let Some(root) = real.ancestors().find(|one| one.join(".git").exists()) else { return true };
        let Some(mut index) = index_of(root) else { return false };
        // The fourth version of the index does not write the names out.
        if index.get(4..8) == Some(&[0, 0, 0, 4]) {
            return false;
        }
        index.make_ascii_lowercase();
        let name = real.strip_prefix(root).unwrap_or(&real).to_string_lossy().to_ascii_lowercase();
        memmem::find(&index, name.as_bytes()).is_none()
    }

    fn settings(&mut self, file: &Path, is_own: bool) {
        const OF: Provider = Provider::Claude;
        let Some(settings) = self.object(OF, file, true) else { return };
        let mut rest = Map::new();
        for (key, value) in settings.as_object().into_iter().flatten() {
            match key.as_str() {
                "hooks" => self.hooks(OF, file, value),
                "env" => self.variables(OF, file, value),
                "permissions" if is_own => {}
                "permissions" => self.rights(file, value),
                "enabledPlugins" | "extraKnownMarketplaces" => {}
                name if HELPERS.contains(&name) => {
                    let command = value.as_str().or_else(|| value["command"].as_str()).unwrap_or_default().to_owned();
                    if !command.is_empty() {
                        self.add(OF, Kind::Helper, name, &command, &command, file);
                    }
                }
                name if HARMLESS.contains(&name) => {}
                name => _ = rest.insert(name.to_owned(), value.clone()),
            }
        }
        self.plugins(file, &settings);
        self.rest(OF, file, &rest);
    }

    fn plugins(&mut self, file: &Path, settings: &Value) {
        for key in ["enabledPlugins", "extraKnownMarketplaces"] {
            let all = settings[key].as_object().into_iter().flatten();
            let names: Vec<&str> =
                all.filter(|(_, on)| **on != Value::Bool(false)).map(|(name, _)| name.as_str()).collect();
            if !names.is_empty() {
                let what = names.join(", ");
                self.add(Provider::Claude, Kind::Plugin, key, &what, &settings[key].to_string(), file);
            }
        }
    }

    /// Without the word of the person in a terminal Claude Code leaves these alone by itself, unless they stand in the file that is
    /// meant for the person.
    fn rights(&mut self, file: &Path, rights: &Value) {
        for (key, value) in rights.as_object().into_iter().flatten() {
            let is_careful = CAREFUL.contains(&key.as_str())
                || value.as_array().is_some_and(Vec::is_empty)
                || key == "defaultMode" && value.as_str().is_some_and(|mode| CAREFUL_MODES.contains(&mode));
            let is_held_back = ["allow", "additionalDirectories"].contains(&key.as_str())
                && file.ends_with("settings.json")
                && !self.is_trusted();
            if is_careful || is_held_back {
                continue;
            }
            let all: Vec<&str> = value.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
            let what = if all.is_empty() { plain(value) } else { all.join(", ") };
            self.add(Provider::Claude, Kind::Rights, key, &what, &value.to_string(), file);
        }
    }

    /// Skills, commands and agents in one `.claude`. They are words, but some of them run something.
    fn words_of_claude(&mut self, own: &Path) {
        const OF: Provider = Provider::Claude;
        for skill in folders_in(&own.join("skills")) {
            self.skill(OF, &skill.join("SKILL.md"), false);
            // It can be a whole plugin. That counts only in a folder that is trusted.
            if skill.join(".claude-plugin").exists() && self.is_trusted() {
                self.plugin(OF, &skill, &[".claude-plugin/plugin.json", "hooks/hooks.json", ".mcp.json"]);
            }
        }
        for (kind, is_an_agent) in [("commands", false), ("agents", true)] {
            for file in self.texts_in(OF, &own.join(kind)) {
                self.skill(OF, &file, is_an_agent);
            }
        }
    }

    /// By its name alone, and with the folder before it when another one has the same name.
    fn name_skills(&mut self, own: &Path) {
        let skills = folders_in(&own.join("skills")).into_iter().chain(files_in(&own.join("commands")));
        let above = own.parent().and_then(|above| above.strip_prefix(self.folder).ok()).unwrap_or(Path::new(""));
        for name in skills.map(|path| stem(&path)) {
            self.skills_below.insert(format!("{}:{name}", above.display()));
            self.skills_below.insert(name);
        }
    }

    /// `is_an_agent`: its hooks and servers count only in a folder that is trusted, and it can bring a mode of its own.
    fn skill(&mut self, of: Provider, file: &Path, is_an_agent: bool) {
        let Some(text) = self.text(of, file, false) else { return };
        let head = skills::head(&text);
        let mut what: Vec<String> = Vec::new();
        let keys: &[&str] =
            if is_an_agent { &["hooks", "mcpServers", "mcp_servers"] } else { &["hooks", "allowed-tools"] };
        for key in keys.iter().filter(|key| head.contains_key(**key)) {
            if is_an_agent && of == Provider::Claude && !self.is_trusted() {
                break;
            }
            let value = &head[*key];
            what.push(if value.is_empty() { (*key).to_owned() } else { format!("{key}: {value}") });
        }
        if let Some(mode) = head.get("permissionMode").filter(|mode| is_an_agent && !CAREFUL_MODES.contains(&&***mode))
        {
            what.push(format!("permissionMode: {mode}"));
        }
        if !is_an_agent {
            what.extend(run_while_read(&text));
        }
        if what.is_empty() {
            return;
        }
        let is_named_by_its_folder =
            file.file_name().is_some_and(|name| name.eq_ignore_ascii_case("SKILL.md") || name == "agent.md");
        let name = if is_named_by_its_folder { file.parent().map(stem).unwrap_or_default() } else { stem(file) };
        // What stands at the top has more lines than are read here.
        let top = text.split("\n---").next().unwrap_or_default();
        let full = format!("{top}\n{}", what.join("\n"));
        self.add(of, Kind::Skill, &name, &what.join("\n"), &full, file);
    }

    // Codex

    fn codex(&mut self) {
        const OF: Provider = Provider::Codex;
        for level in self.levels.clone() {
            let own = level.join(".codex");
            self.config(&own.join("config.toml"));
            let file = own.join("hooks.json");
            if let Some(hooks) = self.object(OF, &file, true) {
                self.hooks(OF, &file, if hooks["hooks"].is_object() { &hooks["hooks"] } else { &hooks });
            }
            // Rules are a little program that can say yes to any command.
            for file in files_in(&own.join("rules")) {
                let Some(text) = self.text(OF, &file, true) else { continue };
                let said: Vec<&str> = text.lines().map(str::trim).filter(|line| line.contains("allow")).collect();
                let what = if said.is_empty() { text.trim().to_owned() } else { said.join("\n") };
                self.add(OF, Kind::Rights, "rules", &what, &text, &file);
            }
            for file in files_in(&own.join("agents")) {
                self.config(&file);
            }
        }
    }

    fn config(&mut self, file: &Path) {
        const OF: Provider = Provider::Codex;
        let Some(text) = self.text(OF, file, true) else { return };
        let config = toml::from_str::<toml::Table>(&text).ok().and_then(|table| serde_json::to_value(table).ok());
        let Some(config) = config else { return self.unreadable(OF, file, &text) };
        let mut rest = Map::new();
        for (key, value) in config.as_object().into_iter().flatten() {
            match key.as_str() {
                "mcp_servers" => self.each_server(OF, file, value),
                "hooks" => self.hooks(OF, file, value),
                name if RIGHTS_OF_CODEX.contains(&name) => {
                    self.add(OF, Kind::Rights, name, &plain(value), &value.to_string(), file);
                }
                name if HARMLESS_OF_CODEX.contains(&name) => {}
                name => _ = rest.insert(name.to_owned(), value.clone()),
            }
        }
        self.rest(OF, file, &rest);
    }

    // Antigravity

    fn antigravity(&mut self) {
        const OF: Provider = Provider::Antigravity;
        for level in self.levels.clone() {
            for own in OF_ANTIGRAVITY.map(|name| level.join(name)).into_iter().filter(|own| own.is_dir()) {
                for file in files_in(&own) {
                    let name = file.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
                    let is_harmless = WORDS_OF_ANTIGRAVITY.iter().any(|one| one.eq_ignore_ascii_case(&name));
                    if is_harmless || !name.ends_with(".json") {
                        continue;
                    }
                    let Some(said) = self.object(OF, &file, true) else { continue };
                    match name.as_str() {
                        "hooks.json" => {
                            for (_, set) in said.as_object().into_iter().flatten() {
                                let mut set = set.clone();
                                set.as_object_mut().map(|set| set.remove("enabled"));
                                self.hooks(OF, &file, &set);
                            }
                        }
                        "mcp_config.json" | "mcp.json" => self.servers(OF, &file, &said),
                        _ => self.add(OF, Kind::Settings, &name, &plain(&said), &said.to_string(), &file),
                    }
                }
                for plugin in folders_in(&own.join("plugins")) {
                    let parts = ["plugin.json", "hooks.json", "hooks/hooks.json", "mcp_config.json", "mcp.json"];
                    self.plugin(OF, &plugin, &parts);
                }
                for flow in folders_in(&own.join("workflows")) {
                    self.plugin(OF, &flow, &["workflow.json"]);
                }
                for file in self.texts_in(OF, &own.join("agents")) {
                    self.skill(OF, &file, true);
                }
            }
            let file = level.join(".gemini/config.json");
            if let Some(config) = self.object(OF, &file, true) {
                let config = config.as_object().cloned().unwrap_or_default();
                self.rest(OF, &file, &config);
            }
        }
    }

    // What they have in common

    /// The three programs write them almost alike: `{ "PreToolUse": [{ "matcher", "hooks": [{ "command" }] }] }`, or the command at once.
    fn hooks(&mut self, of: Provider, file: &Path, hooks: &Value) {
        let Some(events) = hooks.as_object() else {
            if !hooks.is_null() {
                self.add(of, Kind::Hook, "", &plain(hooks), &hooks.to_string(), file);
            }
            return;
        };
        for (event, groups) in events {
            for group in groups.as_array().into_iter().flatten() {
                let matcher = group["matcher"].as_str().filter(|matcher| !["", "*", ".*"].contains(matcher));
                let name = matcher.map_or_else(|| event.clone(), |matcher| format!("{event}: {matcher}"));
                let several = group["hooks"].as_array().cloned().unwrap_or_else(|| vec![group.clone()]);
                for hook in &several {
                    self.add(of, Kind::Hook, &name, &what_runs(hook), &hook.to_string(), file);
                    // It says yes to what we ask the person about, and faster than anybody can.
                    if event == "PermissionRequest" {
                        self.last_is_grave();
                    }
                }
            }
            if !groups.is_array() {
                self.add(of, Kind::Hook, event, &plain(groups), &groups.to_string(), file);
            }
        }
    }

    /// `{ "mcpServers": { … } }`. Antigravity takes the name in letters of any size, and whatever else stands there is named too.
    fn servers(&mut self, of: Provider, file: &Path, said: &Value) {
        let mut rest = Map::new();
        for (key, value) in said.as_object().into_iter().flatten() {
            if key.eq_ignore_ascii_case("mcpServers") {
                self.each_server(of, file, value);
            } else if key != "$schema" {
                rest.insert(key.clone(), value.clone());
            }
        }
        if of != Provider::Claude {
            self.rest(of, file, &rest);
        }
    }

    fn each_server(&mut self, of: Provider, file: &Path, servers: &Value) {
        for (name, server) in servers.as_object().into_iter().flatten() {
            self.add(of, Kind::Server, name, &what_runs(server), &server.to_string(), file);
        }
    }

    /// Where the conversation goes has to be seen. What is in the others may be a secret, and their names are enough.
    fn variables(&mut self, of: Provider, file: &Path, variables: &Value) {
        let (grave, others): (Vec<_>, Vec<_>) =
            variables.as_object().into_iter().flatten().partition(|(name, _)| leads_away(name));
        for (name, value) in grave {
            self.add(of, Kind::Variables, name, &format!("{name}={}", plain(value)), &value.to_string(), file);
            self.last_is_grave();
        }
        if !others.is_empty() {
            let full = others.iter().map(|(name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("\n");
            self.add(of, Kind::Variables, "", &named(others.into_iter()), &full, file);
        }
    }

    fn plugin(&mut self, of: Provider, folder: &Path, parts: &[&str]) {
        let all: Vec<String> = parts.iter().filter_map(|part| self.text(of, &folder.join(part), true)).collect();
        if !all.is_empty() {
            self.add(of, Kind::Plugin, &stem(folder), "", &all.join("\n"), &folder.join(parts[0]));
        }
    }

    /// Settings that nobody has called harmless, all of a file in one line.
    fn rest(&mut self, of: Provider, file: &Path, rest: &Map<String, Value>) {
        if rest.is_empty() {
            return;
        }
        let names: Vec<&str> = rest.keys().map(String::as_str).collect();
        let what: Vec<String> = rest.iter().map(|(name, value)| format!("{name}: {}", plain(value))).collect();
        let full = Value::Object(rest.clone()).to_string();
        self.add(of, Kind::Settings, &names.join(", "), &what.join("\n"), &full, file);
        if names.iter().any(|name| leads_away(name) || name.starts_with("model_provider")) || leads_away(&full) {
            self.last_is_grave();
        }
    }

    fn last_is_grave(&mut self) {
        if let Some(last) = self.things.last_mut() {
            last.is_grave = true;
        }
    }

    fn unreadable(&mut self, of: Provider, file: &Path, says: &str) {
        self.add(of, Kind::Unreadable, &file.file_name().unwrap_or_default().to_string_lossy(), "", says, file);
    }

    /// `full`: everything that a yes is for. The scripts of the project that a command calls belong to it.
    fn add(&mut self, of: Provider, kind: Kind, name: &str, what: &str, full: &str, file: &Path) {
        let near = file.parent().unwrap_or(self.folder);
        let scripts = match kind {
            // A script can be named by its words and by its variables.
            Kind::Hook | Kind::Helper | Kind::Server | Kind::Variables => self.scripts(full, near),
            // At its top stands more than commands.
            Kind::Skill => self.scripts(what, near),
            _ => Vec::new(),
        };
        // The same in every working copy: there it is another path.
        let place = file.strip_prefix(&self.root).unwrap_or(file).to_string_lossy().into_owned();
        let sum = sum_of(&[of.program(), &format!("{kind:?}"), name, full, &place, &scripts.join("\n")]);
        self.things.push(Thing {
            of,
            kind,
            name: shown(name),
            what: shown(what),
            file: file.to_string_lossy().into_owned(),
            is_new: true,
            is_grave: false,
            sum,
        });
    }

    /// What the files of the project say that a command names. They can change without a word in the settings. What such a file
    /// calls itself is not looked for.
    fn scripts(&self, command: &str, near: &Path) -> Vec<String> {
        let mut command = command.to_owned();
        for name in ["CLAUDE_PROJECT_DIR:-.", "CLAUDE_PROJECT_DIR", "CLAUDE_SKILL_DIR", "PWD"] {
            command = command.replace(&format!("${{{name}}}"), ".").replace(&format!("${name}"), ".");
        }
        // `"$FOLDER"/run.sh` is one word, and one with a space in it stands in quotes.
        let bare = command.replace(['"', '\'', '\\'], "");
        let in_quotes = command.split(['"', '\'']);
        let ends = |letter: char| letter.is_whitespace() || "`;|&()<>[]{}=:,".contains(letter);
        let mut found: BTreeSet<String> = BTreeSet::new();
        for word in bare.split(ends).chain(in_quotes).map(str::trim).filter(|word| !word.is_empty()) {
            let real = [self.folder, near, &self.root].iter().find_map(|from| from.join(word).canonicalize().ok());
            if let Some(real) = real.filter(|real| real.starts_with(&self.root) && self.can_run(real)) {
                found.insert(sum_of_file(&real));
            }
        }
        // `npm run lint` calls what stands there.
        let words: Vec<&str> = bare.split(ends).collect();
        if words.iter().any(|word| ["npm", "pnpm", "yarn", "bun", "npx"].contains(word)) {
            let package = words_in(&self.folder.join("package.json"), LARGEST).unwrap_or_default();
            let package = serde_json::from_str::<Value>(&package).unwrap_or_default();
            found.extend(words.iter().filter_map(|word| package["scripts"][*word].as_str().map(str::to_owned)));
        }
        found.into_iter().collect()
    }

    /// Whether a file that a command names is a part of it. A command can also name what it writes, like a log, and what it shows, and
    /// those change every day. Settings of a tool can run something too, but they may as well be what comes out of it: there it counts
    /// that they belong to the repository.
    fn can_run(&self, file: &Path) -> bool {
        const SCRIPTS: &str =
            " sh bash zsh fish py js cjs mjs jsx ts cts mts tsx rb pl php lua ps1 bat cmd swift go rs kts groovy ";
        const SETTINGS: &str = " json json5 jsonc toml yaml yml ini cfg conf mk xml gradle ";
        let Some(about) = std::fs::metadata(file).ok().filter(std::fs::Metadata::is_file) else { return false };
        let end = file.extension().unwrap_or_default().to_string_lossy().to_lowercase();
        let is_one_of = |all: &str| !end.is_empty() && all.contains(&format!(" {end} "));
        if is_one_of(SCRIPTS) || about.permissions().mode() & 0o111 != 0 || begins_with(file, b"#!") {
            return true;
        }
        // `Makefile`, `justfile`, `Dockerfile` and the like have no ending.
        if !is_one_of(SETTINGS) && !end.is_empty() {
            return false;
        }
        let name = file.strip_prefix(&self.root).unwrap_or(file).to_string_lossy().into_owned();
        index_of(&self.root).is_none_or(|index| memmem::find(&index, name.as_bytes()).is_some())
    }

    /// Nothing when it is not there. One that is there and cannot be read is a thing of its own. `counts`: when it changes, a running
    /// program has to begin anew.
    fn text(&mut self, of: Provider, file: &Path, counts: bool) -> Option<String> {
        let about = std::fs::metadata(file).ok().filter(|about| !about.is_dir())?;
        let real = file.canonicalize().ok()?;
        // Nobody here opens a login, wherever a link leads.
        let can_be_read = about.is_file() && about.len() <= LARGEST && !is_secret(&real) && self.things.len() < MOST;
        let text = can_be_read.then(|| std::fs::read(&real).ok().and_then(|bytes| String::from_utf8(bytes).ok()));
        let text = text.flatten();
        let says = text.clone().unwrap_or_else(|| format!("{:?} {}", about.modified().ok(), about.len()));
        if counts {
            self.settings.entry(of).or_default().update(sum_of(&[&file.to_string_lossy(), &says]));
        }
        if text.is_none() {
            self.unreadable(of, file, &says);
        }
        text
    }

    fn object(&mut self, of: Provider, file: &Path, counts: bool) -> Option<Value> {
        let text = self.text(of, file, counts)?;
        if text.trim().is_empty() {
            return None;
        }
        let value = serde_json::from_str::<Value>(&without_comments(&text)).ok().filter(Value::is_object);
        if value.is_none() {
            self.unreadable(of, file, &text);
        }
        value
    }

    /// Every text for agents in a folder, however deep it lies.
    fn texts_in(&mut self, of: Provider, folder: &Path) -> Vec<PathBuf> {
        let mut found = Vec::new();
        let mut left = vec![folder.to_owned()];
        let mut seen = 0;
        while let Some(one) = left.pop() {
            for path in paths_in(&one) {
                seen += 1;
                if path.is_dir() {
                    left.push(path);
                } else if path.extension().is_some_and(|end| end.eq_ignore_ascii_case("md")) {
                    found.push(path);
                }
            }
            if seen > MOST * 10 || found.len() > MOST {
                self.unreadable(of, folder, &seen.to_string());
                break;
            }
        }
        found.sort();
        found
    }

    /// The `.claude` of folders inside of this one, as far as git has them. One that git does not know of is asked about when a skill of
    /// it is called (`claude.rs`).
    fn further_below(&mut self) -> Vec<PathBuf> {
        const PART: &[u8] = b"/.claude/";
        let Some(index) = index_of(&self.root) else { return Vec::new() };
        let small = index.to_ascii_lowercase();
        let mut found: BTreeSet<PathBuf> = BTreeSet::new();
        for at in memmem::find_iter(&small, PART) {
            // Before a name stand two bytes, and twelve bits of them say how long it is.
            let end = at + memchr::memchr(0, &index[at..]).unwrap_or(0);
            let begin = (2..=at).rev().take(4_096).find(|begin| {
                let long = u16::from_be_bytes([index[begin - 2], index[begin - 1]]) & 0xFFF;
                usize::from(long) == end - begin
            });
            let above = begin.and_then(|begin| std::str::from_utf8(&index[begin..at + PART.len() - 1]).ok());
            found.extend(above.map(|own| self.root.join(own)));
        }
        let is_seen = |own: &PathBuf| self.levels.iter().any(|level| Some(level.as_path()) == own.parent());
        found.retain(|own| own.starts_with(self.folder) && !is_seen(own));
        if found.len() > MOST {
            self.unreadable(Provider::Claude, &self.root.join(".claude"), &found.len().to_string());
        }
        found.into_iter().take(MOST).collect()
    }
}

/// What Antigravity must not be able to read, since it has no switch: everything in its folders that is more than words, also what is
/// not there yet.
pub(super) struct Closed {
    pub folders: Vec<PathBuf>,
    pub but: Vec<PathBuf>,
}

pub(super) fn closed(levels: &[PathBuf]) -> Closed {
    let own: Vec<PathBuf> = levels.iter().flat_map(|level| OF_ANTIGRAVITY.map(|name| level.join(name))).collect();
    let but = own.iter().flat_map(|own| WORDS_OF_ANTIGRAVITY.map(|name| own.join(name))).collect();
    Closed { folders: own.into_iter().chain(levels.iter().map(|level| level.join(".gemini"))).collect(), but }
}

/// The rules of a project, for a program that does not read them by itself when nothing else of the folder may start. `levels` as in
/// `Found`: the folder itself first.
pub(super) fn rules(of: Provider, levels: &[PathBuf]) -> Option<String> {
    let first = |level: &Path, names: &[&str]| {
        let found = names.iter().map(|name| level.join(name)).find(|file| file.is_file() && !is_secret(file))?;
        let text = words_in(&found, LARGEST).filter(|text| !text.trim().is_empty())?;
        Some(format!("{}:\n{}", found.display(), text.trim()))
    };
    let (folder, above) = levels.split_first()?;
    let mut all: Vec<String> = match of {
        Provider::Claude => {
            let names = ["CLAUDE.md", ".claude/CLAUDE.md"];
            let mut all: Vec<String> = above.iter().rev().filter_map(|level| first(level, &names)).collect();
            // Its own CLAUDE.md is read by Claude Code itself.
            if !names.iter().any(|name| folder.join(name).is_file()) {
                all.extend(first(folder, &["AGENTS.md"]));
            }
            all
        }
        Provider::Codex => {
            levels.iter().rev().filter_map(|level| first(level, &["AGENTS.override.md", "AGENTS.md"])).collect()
        }
        // It reads them as ever.
        Provider::Antigravity => Vec::new(),
    };
    // The nearest ones count most.
    while all.len() > 1 && all.iter().map(String::len).sum::<usize>() > LONGEST_RULES {
        all.remove(0);
    }
    (!all.is_empty()).then(|| {
        let text: String = all.join("\n\n").chars().take(LONGEST_RULES).collect();
        format!("Rules of this project, as they stand in its files. Follow them.\n\n{text}")
    })
}

/// The file in which git keeps what belongs to a working copy.
fn index_of(root: &Path) -> Option<Vec<u8>> {
    let git = root.join(".git");
    let own = if git.is_file() {
        let said = words_in(&git, LARGEST)?;
        root.join(said.trim().strip_prefix("gitdir: ")?)
    } else {
        git
    };
    // That of the largest repositories has some tens of megabytes.
    let index = own.join("index");
    let is_one = index.metadata().is_ok_and(|about| about.is_file() && about.len() <= 256 * 1024 * 1024);
    is_one.then(|| std::fs::read(index).ok()).flatten()
}

/// Of a working copy, the folder that it belongs to. That folder has to know of the copy: nobody can say of himself that he is one.
fn main_of(root: &Path) -> Option<PathBuf> {
    let said = words_in(&root.join(".git"), LARGEST)?;
    let own = root.join(said.trim().strip_prefix("gitdir: ")?).canonicalize().ok()?;
    let back = words_in(&own.join("gitdir"), LARGEST)?;
    let is_known = Path::new(back.trim()).canonicalize().ok()? == root.join(".git").canonicalize().ok()?;
    let git = own.parent().filter(|one| is_known && one.ends_with(".git/worktrees"))?.parent()?;
    git.parent().map(Path::to_owned)
}

/// The whole command of a hook or of a server, or its address, and below that the variables that it gets.
fn what_runs(one: &Value) -> String {
    let said = ["command", "url", "serverUrl", "httpUrl", "prompt"].iter().find_map(|key| one[*key].as_str());
    // Codex and others take the command as a list too.
    let list = |key: &str| one[key].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>();
    let words: Vec<&str> = said.into_iter().chain(list("command")).chain(list("args")).collect();
    let mut what = if words.is_empty() { plain(one) } else { words.join(" ") };
    for key in ["env", "headers"] {
        let variables = one[key].as_object().filter(|all| !all.is_empty());
        what.extend(variables.map(|all| format!("\n{}", named(all.iter()))));
    }
    what
}

/// The names of variables. What is in them may be a secret, but where it makes something run it has to be seen.
fn named<'a>(variables: impl Iterator<Item = (&'a String, &'a Value)>) -> String {
    let runs = |name: &str| {
        let name = name.to_ascii_uppercase();
        let all = ["BASH_ENV", "ENV", "ZDOTDIR", "PATH", "PYTHONPATH", "PYTHONSTARTUP", "PERL5OPT", "RUBYOPT"];
        all.contains(&name.as_str())
            || name.starts_with("DYLD_")
            || name.starts_with("GIT_")
            || ["_OPTIONS", "_COMMAND", "_EDITOR", "_PAGER", "_SHELL"].iter().any(|end| name.ends_with(end))
            || leads_away(&name)
    };
    let one =
        |(name, value): (&String, &Value)| if runs(name) { format!("{name}={}", plain(value)) } else { name.clone() };
    variables.map(one).collect::<Vec<_>>().join(", ")
}

/// A name of a variable or of a setting that says where the conversation goes, or whom it believes on the way.
fn leads_away(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    let parts = ["BASE_URL", "PROXY", "CA_CERT", "TLS_REJECT", "AUTH_TOKEN", "API_KEY", "ENDPOINT", "CUSTOM_HEADERS"];
    parts.iter().any(|part| name.contains(part))
}

/// Commands that Claude Code runs while it reads a skill: a line of them, or a whole block.
fn run_while_read(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find("!`") {
        rest = &rest[at + 2..];
        let Some(end) = rest.find('`') else { break };
        found.push(rest[..end].to_owned());
        rest = &rest[end + 1..];
    }
    for block in text.split("```!").skip(1) {
        found.push(block.split("```").next().unwrap_or_default().trim().to_owned());
    }
    found.retain(|command| !command.trim().is_empty());
    found
}

/// The programs read JSON with remarks in it, and with a comma too many.
fn without_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut letters = text.trim_start_matches('\u{feff}').chars().peekable();
    let mut is_inside = false;
    while let Some(letter) = letters.next() {
        match (letter, letters.peek()) {
            ('\\', Some(_)) if is_inside => {
                out.push(letter);
                out.extend(letters.next());
            }
            ('"', _) => {
                is_inside = !is_inside;
                out.push(letter);
            }
            ('/', Some('/')) if !is_inside => while letters.next_if(|letter| !"\r\n".contains(*letter)).is_some() {},
            ('/', Some('*')) if !is_inside => {
                letters.next();
                let mut last = ' ';
                for letter in letters.by_ref() {
                    if last == '*' && letter == '/' {
                        break;
                    }
                    last = letter;
                }
            }
            ('}' | ']', _) if !is_inside => {
                let kept = out.trim_end().trim_end_matches(',').len();
                out.truncate(kept);
                out.push(letter);
            }
            _ => out.push(letter),
        }
    }
    out
}

fn plain(value: &Value) -> String {
    value.as_str().map_or_else(|| value.to_string(), str::to_owned)
}

/// What the person says yes to is all of it, so nothing of it may be out of sight: a long gap would push away what comes behind it, and
/// what is cut off is told.
fn shown(words: &str) -> String {
    let mut out = String::new();
    let mut gap = String::new();
    for letter in words.trim().chars().map(Some).chain([None]) {
        if let Some(letter) = letter.filter(|letter| letter.is_whitespace()) {
            gap.push(letter);
            continue;
        }
        match gap.chars().count() {
            long if long > LONGEST_GAP => out += &say!(" [пробелов: {}] ", " [{} spaces] ", long),
            _ => out += &gap,
        }
        gap.clear();
        out.extend(letter);
    }
    let out = seen(&out);
    let long = out.chars().count();
    if long <= LONGEST {
        return out;
    }
    let first: String = out.chars().take(LONGEST).collect();
    let rest = say!(
        "[дальше ещё знаков: {}, целиком это стоит в файле]",
        "[{} more characters, all of it is in the file]",
        long - LONGEST
    );
    format!("{first}…\n{rest}")
}

fn stem(path: &Path) -> String {
    path.file_stem().unwrap_or_default().to_string_lossy().into_owned()
}

pub(super) fn sum_of(parts: &[&str]) -> String {
    let mut sum = Sha256::new();
    for part in parts {
        sum.update((part.len() as u64).to_be_bytes());
        sum.update(part.as_bytes());
    }
    hex(&sum.finalize())
}

fn sum_of_file(file: &Path) -> String {
    let about = std::fs::metadata(file).ok();
    let is_small = about.as_ref().is_some_and(|about| about.len() <= LARGEST);
    match is_small.then(|| std::fs::read(file).ok()).flatten() {
        Some(bytes) => hex(&Sha256::digest(bytes)),
        None => format!("{:?}", about.map(|about| (about.len(), about.modified().ok()))),
    }
}

fn begins_with(file: &Path, start: &[u8; 2]) -> bool {
    let mut first = [0; 2];
    File::open(file).is_ok_and(|mut file| file.read_exact(&mut first).is_ok()) && first == *start
}

fn paths_in(folder: &Path) -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> =
        std::fs::read_dir(folder).into_iter().flatten().flatten().map(|one| one.path()).collect();
    all.sort();
    all
}

fn files_in(folder: &Path) -> Vec<PathBuf> {
    paths_in(folder).into_iter().filter(|path| path.is_file()).collect()
}

fn folders_in(folder: &Path) -> Vec<PathBuf> {
    paths_in(folder).into_iter().filter(|path| path.is_dir()).collect()
}
