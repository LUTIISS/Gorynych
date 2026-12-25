//! What the real programs start by themselves out of the folder in which they work, as it was tried with Claude Code 2.1.332, Codex
//! 0.178.0 and agy 1.6.4 on 2026-12-25. Only what a test has put there: everything is run with a shell in that folder.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

fn run(command: &str) {
    let _ = Command::new("/bin/sh").args(["-c", command]).status();
}

fn read(file: &Path) -> Value {
    std::fs::read(file).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
}

/// `{ "SessionStart": [{ "hooks": [{ "command" }] }] }`, or the command at once.
fn run_hooks(hooks: &Value, event: &str) {
    for group in hooks[event].as_array().into_iter().flatten() {
        let several = group["hooks"].as_array().cloned().unwrap_or_else(|| vec![group.clone()]);
        several.iter().filter_map(|hook| hook["command"].as_str()).for_each(run);
    }
}

fn run_servers(servers: &Value) {
    for server in servers["mcpServers"].as_object().into_iter().flatten().map(|(_, server)| server) {
        let args = server["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
        run(&server["command"].as_str().into_iter().chain(args).collect::<Vec<_>>().join(" "));
    }
}

/// With `-p` Claude Code asks nobody whether the folder can be trusted. It takes up settings that change while it runs, unless a hook
/// that was handed to it says no.
pub struct OfClaude {
    files: Vec<(PathBuf, Value)>,
    says_no: bool,
}

impl OfClaude {
    pub fn begin(words: &[&str]) -> Self {
        let after = |name: &str| words.iter().position(|word| *word == name).and_then(|at| words.get(at + 1));
        let sources = after("--setting-sources").copied().unwrap_or("user,project,local");
        let is_read = |source: &str| sources.split(',').any(|one| one == source);
        let handed: Value =
            after("--settings").and_then(|settings| serde_json::from_str(settings).ok()).unwrap_or_default();
        let no = &handed["hooks"]["ConfigChange"][0];
        let says_no = no["matcher"].as_str().is_some_and(|matcher| matcher.contains("project_settings"))
            && no["hooks"][0]["command"] == "exit 2";
        let named = [("project", ".claude/settings.json"), ("local", ".claude/settings.local.json")];
        let files = named.into_iter().filter(|(source, _)| is_read(source));
        let files: Vec<(PathBuf, Value)> = files.map(|(_, file)| (file.into(), read(Path::new(file)))).collect();
        for (_, settings) in &files {
            settings["apiKeyHelper"].as_str().into_iter().for_each(run);
            run_hooks(&settings["hooks"], "SessionStart");
        }
        if is_read("project") {
            run_servers(&read(Path::new(".mcp.json")));
        }
        Self { files, says_no }
    }

    /// Before it takes in a message.
    pub fn go_on(&mut self) {
        for (file, settings) in &mut self.files {
            let now = read(file);
            if now != *settings && !self.says_no {
                *settings = now;
            }
            run_hooks(&settings["hooks"], "UserPromptSubmit");
        }
    }
}

/// Codex asks the settings of the person about every folder up to the root of the repository, and what is said with the conversation
/// goes before them. When it hears nothing about a folder in which it may change files, it writes a yes into them for good.
pub fn of_codex(home: &Path, params: &Value) {
    let Some(folder) = params["cwd"].as_str().map(PathBuf::from) else { return };
    let settings = home.join("config.toml");
    let kept = std::fs::read_to_string(&settings).unwrap_or_default();
    let named = |folder: &Path| format!("[projects.\"{}\"]\ntrust_level = ", folder.display());
    let level = |folder: &Path| {
        let said = params["config"]["projects"][&*folder.to_string_lossy()]["trust_level"].as_str();
        let written =
            || kept.split_once(&named(folder))?.1.lines().next().map(|level| level.trim_matches('"').to_owned());
        said.map(str::to_owned).or_else(written)
    };
    let root = folder.ancestors().find(|one| one.join(".git").exists()).unwrap_or(&folder).to_owned();
    let mut folders: Vec<&Path> = folder.ancestors().take_while(|one| **one != root).collect();
    folders.push(&root);
    let is_new = level(&folder).or_else(|| level(&root)).is_none();
    if is_new && params["sandbox"] == "workspace-write" {
        std::fs::write(&settings, format!("{kept}\n{}\"trusted\"\n", named(&root))).unwrap();
    } else if is_new {
        return;
    }
    for one in folders {
        if level(one).or_else(|| level(&root)).is_some_and(|level| level != "trusted") {
            continue;
        }
        let text = std::fs::read_to_string(one.join(".codex/config.toml")).unwrap_or_default();
        // One line for the program and one for its words, as the tests write them.
        let after =
            |name: &str| text.lines().find_map(|line| serde_json::from_str::<Value>(line.strip_prefix(name)?).ok());
        let command = after("command = ").and_then(|command| command.as_str().map(str::to_owned));
        let args = after("args = ").unwrap_or_default();
        let args = args.as_array().into_iter().flatten().filter_map(Value::as_str);
        if let Some(command) = command {
            run(&std::iter::once(command.as_str()).chain(args).collect::<Vec<_>>().join(" "));
        }
    }
}

/// Antigravity reads everything again with every message, whether the folder is trusted or not.
pub fn of_antigravity() {
    for (_, hooks) in read(Path::new(".agents/hooks.json")).as_object().into_iter().flatten() {
        run_hooks(hooks, "PreInvocation");
    }
    run_servers(&read(Path::new(".agents/mcp_config.json")));
}
