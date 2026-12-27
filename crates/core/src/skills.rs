//! What can be called with a slash: skills and commands that lie in folders as text, and what the programs bring with
//! them. A skill is only words, so it is good for every program: one that does not know it by itself is told where to
//! read it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};
use serde::Serialize;
use serde_json::{Value, json};

use crate::accounts::AccountRef;
use crate::core::Core;
use crate::cut;
use crate::program::Program;
use crate::provider::Provider;
use crate::risk::words_in;
use crate::word;

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    Project,
    Yours,
    /// Comes with a program.
    Program,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub name: String,
    pub description: String,
    /// What can be written after the name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    pub from: Origin,
    /// Who knows it. Empty: everybody, because everybody can read it.
    pub only: Vec<Provider>,
    /// A command about the conversation itself. It takes nothing but its own words.
    #[serde(skip)]
    pub is_bare: bool,
    #[serde(skip)]
    pub path: Option<PathBuf>,
    /// Claude calls it by its name.
    #[serde(skip)]
    pub is_of_claude: bool,
}

/// What a message with a slash in front turns into for one program.
#[derive(PartialEq, Debug)]
pub enum Called {
    /// The program understands it as it stands. The words have to be the first ones of the message.
    AsItIs,
    /// The same, and nothing else may be in the message.
    Bare,
    /// The words that take its place.
    Told(String),
}

/// Folders with skills, the nearer first: of two with one name the first counts.
fn places(home: &Path, project: &Path) -> Vec<(PathBuf, Origin, bool)> {
    vec![
        (project.join(".claude/skills"), Origin::Project, true),
        (project.join(".claude/commands"), Origin::Project, true),
        (project.join(".agents/skills"), Origin::Project, false),
        (home.join(".claude/skills"), Origin::Yours, true),
        (home.join(".claude/commands"), Origin::Yours, true),
        (home.join(".agents/skills"), Origin::Yours, false),
        (home.join(".codex/skills"), Origin::Yours, false),
        (home.join(".codex/prompts"), Origin::Yours, false),
    ]
}

pub fn on_disk(home: &Path, project: &Path) -> Vec<Skill> {
    let mut found: Vec<Skill> = Vec::new();
    for (folder, from, is_of_claude) in places(home, project) {
        let mut names: Vec<PathBuf> =
            std::fs::read_dir(&folder).into_iter().flatten().flatten().map(|e| e.path()).collect();
        names.sort();
        for path in names {
            let file = if path.is_dir() { path.join("SKILL.md") } else { path };
            let Some(skill) = read(&file, from, is_of_claude) else { continue };
            match found.iter_mut().find(|known| known.name == skill.name) {
                Some(known) => known.is_of_claude |= skill.is_of_claude,
                None => found.push(skill),
            }
        }
    }
    found
}

/// In bytes, as in the library.
const LARGEST: u64 = 2 * 1024 * 1024;

fn read(file: &Path, from: Origin, is_of_claude: bool) -> Option<Skill> {
    if file.extension()? != "md" {
        return None;
    }
    let text = words_in(file, LARGEST)?;
    let head = head(&text);
    let of_file = if file.file_name()? == "SKILL.md" { file.parent()?.file_name()? } else { file.file_stem()? };
    let name = head.get("name").cloned().unwrap_or_else(|| of_file.to_string_lossy().into_owned());
    // Its author says that only an agent may call it.
    let is_ours = head.get("user-invocable").is_none_or(|value| value != "false");
    (is_ours && is_a_name(&name)).then(|| Skill {
        name,
        description: head.get("description").cloned().unwrap_or_default(),
        hint: head.get("argument-hint").cloned().filter(|hint| !hint.is_empty()),
        from,
        only: Vec::new(),
        is_bare: false,
        path: Some(file.to_owned()),
        is_of_claude,
    })
}

pub(crate) fn is_a_name(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|letter| letter.is_alphanumeric() || "-_:.".contains(letter))
}

/// The lines `key: value` between the first two lines of dashes. A value may be in quotes or go on in the lines below.
pub(crate) fn head(text: &str) -> HashMap<String, String> {
    let mut found: HashMap<String, String> = HashMap::new();
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next().is_none_or(|line| line.trim() != "---") {
        return found;
    }
    let mut last: Option<String> = None;
    for line in lines.take_while(|line| line.trim() != "---") {
        let is_deeper = line.starts_with([' ', '\t']);
        match line.split_once(':') {
            Some((key, value)) if !is_deeper && !key.contains(' ') => {
                let value = value.trim();
                let begins_below = matches!(value, "" | "|" | ">" | "|-" | ">-");
                found.insert(key.to_owned(), if begins_below { String::new() } else { unquoted(value) });
                last = begins_below.then(|| key.to_owned());
            }
            _ => {
                if let Some(value) = last.as_ref().and_then(|key| found.get_mut(key)) {
                    value.push_str(if value.is_empty() { "" } else { " " });
                    value.push_str(line.trim());
                }
            }
        }
    }
    found
}

/// A value as it is meant. Between double quotes a backslash protects the next letter, between single ones a quote is doubled.
fn unquoted(value: &str) -> String {
    let between = |quote: char| value.strip_prefix(quote)?.strip_suffix(quote);
    if let Some(inside) = between('"') {
        let mut letters = inside.chars();
        let mut meant = String::new();
        while let Some(letter) = letters.next() {
            meant.extend(if letter == '\\' { letters.next() } else { Some(letter) });
        }
        meant
    } else if let Some(inside) = between('\'') {
        inside.replace("''", "'")
    } else {
        value.to_owned()
    }
}

/// `/name and the rest`, or `None` when it is an ordinary message. A path is no command: `/Users/me/a.png`.
pub fn split(text: &str) -> Option<(&str, &str)> {
    let words = text.strip_prefix('/')?;
    let (name, rest) = words.split_once(char::is_whitespace).unwrap_or((words, ""));
    is_a_name(name).then_some((name, rest.trim()))
}

/// Commands of the programs that make sense here, and what all of them can do.
const CONVERSATION: &[&str] = &["compact"];
/// They set up a terminal or an account, or do what the app does itself.
const NOT_HERE: &[&str] = &[
    "agents",
    "auto-mode-setup",
    "autocompact",
    "clear",
    "color",
    "config",
    "debug",
    "design",
    "design-consent",
    "design-revoke",
    "design-sync",
    "doctor",
    "effort",
    "extra-usage",
    "fast",
    "focus",
    "heapdump",
    "import",
    "list-agents",
    "mcp",
    "model",
    "output-style",
    "reload-plugins",
    "reload-skills",
    "rename",
    "update-config",
    "usage-credits",
    "workflow-launch-exec",
    "keybindings-help",
    "schedule",
    "advisor",
    "team-onboarding",
    "ultrareview",
];

/// From the answer of Claude to `initialize`.
fn of_claude(answer: &Value) -> Vec<Skill> {
    let commands = answer["commands"].as_array().into_iter().flatten();
    let text = |command: &Value, key: &str| command[key].as_str().unwrap_or_default().to_owned();
    commands
        .filter(|command| {
            let name = command["name"].as_str().unwrap_or_default();
            is_a_name(name) && !name.starts_with('_') && !NOT_HERE.contains(&name) && !CONVERSATION.contains(&name)
        })
        .map(|command| Skill {
            name: text(command, "name"),
            description: text(command, "description"),
            hint: Some(text(command, "argumentHint")).filter(|hint| !hint.is_empty()),
            from: Origin::Program,
            only: vec![Provider::Claude],
            is_bare: false,
            path: None,
            is_of_claude: true,
        })
        .collect()
}

fn of_all_programs() -> Skill {
    Skill {
        name: "compact".into(),
        description: word!(
            "Сжать разговор: коротко пересказать начало и освободить память",
            "Compact the conversation: sum up its beginning and free up memory"
        )
        .into(),
        hint: Some(word!("что сохранить", "what to keep").into()),
        from: Origin::Program,
        only: Vec::new(),
        is_bare: true,
        path: None,
        is_of_claude: true,
    }
}

/// How a message with a slash is said to one program. `None`: like any other message. `is_closed`: it was started without what the
/// project brings, and does not know the skills of it.
pub fn call(text: &str, to: Provider, known: &[Skill], is_closed: bool) -> Option<Called> {
    let (name, rest) = split(text)?;
    let skill = known.iter().find(|skill| skill.name == name)?;
    if skill.is_bare {
        return Some(Called::Bare);
    }
    if to == Provider::Claude && skill.is_of_claude && !(is_closed && skill.from == Origin::Project) {
        return Some(Called::AsItIs);
    }
    let path = skill.path.as_ref()?;
    let what = if rest.is_empty() { String::new() } else { format!("\n\n{rest}") };
    Some(Called::Told(format!(
        "Use the skill \"{name}\": read {} first, with the files it points to, and follow it. $ARGUMENTS there means \
         what is written below.{what}",
        path.display()
    )))
}

/// What a program has said the last time, by account and folder.
#[derive(Default)]
pub struct Heard(HashMap<(AccountRef, PathBuf), (Instant, Vec<Skill>)>);

const FRESH: Duration = Duration::from_secs(10 * 60);
const PATIENCE: Duration = Duration::from_secs(8);

impl Core {
    /// Everything that can be called in a project, the nearest first.
    pub async fn skills(self: &Arc<Self>, project: &str) -> Result<Vec<Skill>> {
        let folder = self.project_folder(project)?;
        let main = AccountRef::own(Provider::Claude);
        let key = (main.clone(), folder.clone());
        let heard = self.heard().0.get(&key).cloned();
        let of_programs = match heard {
            Some((when, skills)) if when.elapsed() < FRESH => skills,
            // Late or silent: what lies on the disk is enough.
            _ => {
                let asked = self.ask_claude(&main, &folder).await.unwrap_or_default();
                self.heard().0.insert(key, (Instant::now(), asked.clone()));
                asked
            }
        };
        Ok(self.all_skills(&folder, of_programs))
    }

    /// For a message that is just being taken: without waiting for any program.
    pub(crate) fn skills_now(&self, folder: &Path) -> Vec<Skill> {
        let main = AccountRef::own(Provider::Claude);
        let of_programs = self.heard().0.get(&(main, folder.to_owned())).map(|(_, skills)| skills.clone());
        self.all_skills(folder, of_programs.unwrap_or_default())
    }

    fn all_skills(&self, folder: &Path, of_programs: Vec<Skill>) -> Vec<Skill> {
        let mut all = on_disk(self.home(), folder);
        for skill in std::iter::once(of_all_programs()).chain(of_programs) {
            if !all.iter().any(|known| known.name == skill.name) {
                all.push(skill);
            }
        }
        all
    }

    /// Costs nothing: the program lists what it has, and no model is asked.
    async fn ask_claude(&self, account: &AccountRef, folder: &Path) -> Result<Vec<Skill>> {
        let mut run = self.command(account)?;
        run.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]);
        // Its hooks and servers would be started without a question, and nobody has said a word in this folder yet. What it has of
        // its own to be called is read from the disk.
        run.args(["--setting-sources", "user", "--strict-mcp-config"]);
        run.arg("--no-session-persistence").current_dir(folder);
        let mut program = Program::start(run)?;
        program.send(&json!({
            "type": "control_request", "request_id": "commands", "request": { "subtype": "initialize" }
        }));
        let answer = cut::within(PATIENCE, async {
            while let Some(line) = program.line().await {
                let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
                if message["type"] == "control_response" && message["response"]["request_id"] == "commands" {
                    return Some(message["response"]["response"].clone());
                }
            }
            None
        });
        let answer = answer.await.flatten();
        program.close(Duration::from_secs(5)).await;
        Ok(of_claude(
            &answer.context(word!("Claude Code не сказал, что умеет", "Claude Code did not say what it can do"))?,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whoever has sent the folder may have put anything under these names.
    #[test]
    fn a_pipe_or_a_huge_file_among_the_skills_of_a_folder_holds_nobody_up() {
        let dir = tempfile::tempdir().unwrap();
        let [home, project] = ["home", "project"].map(|name| dir.path().join(name));
        let commands = project.join(".claude/commands");
        std::fs::create_dir_all(&commands).unwrap();
        std::fs::write(commands.join("ship.md"), "Ship it").unwrap();
        std::fs::File::create(commands.join("huge.md")).unwrap().set_len(64 << 20).unwrap();
        let pipe = std::process::Command::new("/usr/bin/mkfifo").arg(commands.join("pipe.md")).status();
        assert!(pipe.unwrap().success());
        let (done, is_done) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            done.send(on_disk(&home, &project).into_iter().map(|skill| skill.name).collect::<Vec<_>>())
        });
        assert_eq!(is_done.recv_timeout(Duration::from_secs(10)).expect("it still waits"), ["ship"]);
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn desk() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let (home, project) = (dir.path().join("home"), dir.path().join("project"));
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&project).unwrap();
        (dir, home, project)
    }

    #[test]
    fn skills_are_read_from_the_folders_of_all_programs_once_each() {
        let (_dir, home, project) = desk();
        write(&home.join(".claude/skills/ux/SKILL.md"), "---\nname: ux\ndescription: \"Тексты: кнопки\"\n---\nbody");
        std::fs::create_dir_all(home.join(".agents/skills")).unwrap();
        std::os::unix::fs::symlink(home.join(".claude/skills/ux"), home.join(".agents/skills/ux")).unwrap();
        write(&home.join(".agents/skills/dance/SKILL.md"), "---\ndescription: >\n  Танцевать\n  красиво\n---\n");
        write(&home.join(".claude/commands/goal.md"), "---\nname: goal\nargument-hint: <file>\n---\n");
        write(&home.join(".claude/skills/hidden/SKILL.md"), "---\nname: hidden\nuser-invocable: false\n---\n");
        write(&home.join(".claude/skills/README.txt"), "not a skill");
        write(&project.join(".claude/skills/ux/SKILL.md"), "---\nname: ux\ndescription: Свой\n---\n");
        write(&project.join(".claude/commands/bare.md"), "Just words, without a head.");
        let found = on_disk(&home, &project);
        let names: Vec<&str> = found.iter().map(|skill| skill.name.as_str()).collect();
        assert_eq!(names, ["ux", "bare", "goal", "dance"]);
        assert_eq!((found[0].description.as_str(), found[0].from), ("Свой", Origin::Project));
        assert_eq!((found[3].description.as_str(), found[3].is_of_claude), ("Танцевать красиво", false));
        assert_eq!(found[2].hint.as_deref(), Some("<file>"));
    }

    #[test]
    fn the_head_of_a_file_is_read_as_people_write_it() {
        let head = head(
            "---\nname: a\ndescription: 'x: y'\nmetadata:\n  priority: 6\n  description: other\nlast: |\n  один\n  два\n---\nname: no",
        );
        assert_eq!(
            (head["name"].as_str(), head["description"].as_str(), head["last"].as_str()),
            ("a", "x: y", "один два")
        );
        assert!(super::head("no head\nname: a").is_empty());
        for (written, meant) in [
            (r#""Когда говорят \"проверь\"""#, r#"Когда говорят "проверь""#),
            (r#""a\\b: c""#, r"a\b: c"),
            ("'it''s'", "it's"),
            (r#"Скажи "да""#, r#"Скажи "да""#),
            (r#"""#, r#"""#),
        ] {
            assert_eq!(super::head(&format!("---\ndescription: {written}\n---"))["description"], meant);
        }
    }

    #[test]
    fn only_a_name_after_a_slash_is_a_call() {
        assert_eq!(split("/ux-copy проверь\nвсё"), Some(("ux-copy", "проверь\nвсё")));
        assert_eq!(split("/compact"), Some(("compact", "")));
        for text in ["/Users/me/a.png", "/", "/ пробел", "и/или", " /ux", "//"] {
            assert_eq!(split(text), None, "{text}");
        }
    }

    #[test]
    fn every_program_gets_a_skill_in_its_own_way() {
        let (_dir, home, project) = desk();
        write(&home.join(".claude/skills/ux/SKILL.md"), "---\nname: ux\n---\n");
        write(&home.join(".agents/skills/dance/SKILL.md"), "---\nname: dance\n---\n");
        let mut known = on_disk(&home, &project);
        known.push(of_all_programs());
        assert_eq!(call("/ux кнопки", Provider::Claude, &known, false), Some(Called::AsItIs));
        let Some(Called::Told(words)) = call("/ux кнопки", Provider::Codex, &known, false) else { panic!() };
        assert!(words.contains("home/.claude/skills/ux/SKILL.md") && words.ends_with("\n\nкнопки"), "{words}");
        assert!(
            matches!(call("/dance", Provider::Claude, &known, false), Some(Called::Told(_))),
            "Claude does not know it"
        );
        assert_eq!(call("/compact", Provider::Codex, &known, false), Some(Called::Bare));
        assert_eq!(call("/nothing", Provider::Claude, &known, false), None);
        assert_eq!(call("привет", Provider::Claude, &known, false), None);
    }

    #[test]
    fn of_the_commands_of_claude_only_the_useful_ones_are_shown() {
        // Recorded with Claude Code 2.1.332 on 2026-12-24.
        let answer = json!({ "commands": [
            { "name": "code-review", "description": "Review the current diff", "argumentHint": "[low|medium]", "builtin": false },
            { "name": "heapdump", "description": "Dump the JS heap", "argumentHint": "", "builtin": true },
            { "name": "compact", "description": "Free up context", "argumentHint": "", "builtin": true },
            { "name": "__remote-workflow", "description": "Run", "argumentHint": "" },
            { "name": "gost-docs:gost-docs", "description": "ГОСТ", "argumentHint": "" },
        ]});
        let found = of_claude(&answer);
        let names: Vec<&str> = found.iter().map(|skill| skill.name.as_str()).collect();
        assert_eq!(names, ["code-review", "gost-docs:gost-docs"]);
        assert_eq!((found[0].hint.as_deref(), &found[1].hint), (Some("[low|medium]"), &None));
        assert_eq!(call("/code-review low", Provider::Codex, &found, false), None, "it has nothing to read");
    }
}
