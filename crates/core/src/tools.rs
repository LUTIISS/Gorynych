//! How the tools of the programs are shown to the person: a short name and one line that says what it is about.

use std::path::Path;

use serde_json::Value;

use crate::{say, word};

/// The actions that change a file and say which, in both languages: an old chat keeps the words it was written with.
pub const WRITES: [&str; 4] = ["Правка", "Новый файл", "Edit", "New file"];
pub const COMMANDS: [&str; 2] = ["Команда", "Command"];

const LONGEST_TITLE: usize = 300;
const LONGEST_DETAIL: usize = 6000;

/// Keeps the beginning and the end: an error is usually at the end.
pub fn shorten(text: &str, most: usize) -> String {
    let count = text.chars().count();
    if count <= most {
        return text.to_owned();
    }
    let head = most * 2 / 3;
    let tail = most - head;
    let start: String = text.chars().take(head).collect();
    let end: String = text.chars().skip(count - tail).collect();
    say!("{start}\n… пропущено знаков: {} …\n{end}", "{start}\n… {} characters left out …\n{end}", count - most)
}

pub fn title(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(LONGEST_TITLE) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line,
    }
}

pub fn detail(text: &str) -> Option<String> {
    let text = text.trim_end();
    (!text.trim().is_empty()).then(|| shorten(text, LONGEST_DETAIL))
}

/// Paths inside the project are shown without the way to it.
pub fn short_path(path: &str, folder: &Path) -> String {
    let inside = Path::new(path).strip_prefix(folder).ok().filter(|rest| !rest.as_os_str().is_empty());
    inside.map_or_else(|| path.to_owned(), |rest| rest.to_string_lossy().into_owned())
}

/// Claude Code's own tools.
pub fn claude(tool: &str, input: &Value, folder: &Path) -> (String, String) {
    let text = |key: &str| input[key].as_str().unwrap_or_default().to_owned();
    let path = |key: &str| short_path(&text(key), folder);
    let (name, about) = match tool {
        "Bash" => (word!("Команда", "Command"), text("command")),
        "Read" => (word!("Чтение", "Read"), path("file_path")),
        "Edit" | "MultiEdit" => (word!("Правка", "Edit"), path("file_path")),
        "Write" => (word!("Новый файл", "New file"), path("file_path")),
        "NotebookEdit" => (word!("Правка", "Edit"), path("notebook_path")),
        "Glob" | "Grep" => {
            let (pattern, place) = (text("pattern"), text("path"));
            let is_here = place.is_empty() || Path::new(&place).starts_with(folder) || Path::new(&place).is_relative();
            let far = || say!("{pattern} в {place}", "{pattern} in {place}");
            (word!("Поиск", "Search"), if is_here { pattern.clone() } else { far() })
        }
        "WebFetch" => (word!("Страница", "Page"), text("url")),
        "WebSearch" => (word!("Поиск в сети", "Web search"), text("query")),
        "Task" | "Agent" => (word!("Помощник", "Helper"), text("description")),
        "Skill" => (word!("Навык", "Skill"), text("skill")),
        "TodoWrite" | "TaskCreate" | "TaskUpdate" => (word!("Список дел", "To-do list"), text("subject")),
        "ExitPlanMode" => (word!("План", "Plan"), String::new()),
        _ => match tool.strip_prefix("mcp__").and_then(|rest| rest.split_once("__")) {
            Some((server, tool)) => return (word!("Инструмент", "Tool").into(), title(&format!("{server}: {tool}"))),
            None => return (tool.to_owned(), title(&short_input(input))),
        },
    };
    (name.to_owned(), title(&about))
}

fn short_input(input: &Value) -> String {
    let Some(fields) = input.as_object() else { return String::new() };
    let fields = fields.iter().filter_map(|(key, value)| match value {
        Value::String(text) => Some(format!("{key}: {text}")),
        Value::Number(_) | Value::Bool(_) => Some(format!("{key}: {value}")),
        _ => None,
    });
    fields.collect::<Vec<_>>().join(", ")
}

/// What the person has to see before saying yes: the whole command, or the whole change.
pub fn claude_ask(tool: &str, input: &Value) -> String {
    let text = |key: &str| input[key].as_str().unwrap_or_default();
    match tool {
        "Bash" => text("command").to_owned(),
        "Edit" => format!("{}\n\n{}", text("file_path"), change(text("old_string"), text("new_string"))),
        "Write" => format!("{}\n\n{}", text("file_path"), text("content")),
        "ExitPlanMode" => text("plan").to_owned(),
        _ => serde_json::to_string_pretty(input).unwrap_or_default(),
    }
}

/// What an edit has changed, in the same words in which the other programs tell it. The program itself only says that it is done.
pub fn claude_change(tool: &str, input: &Value) -> Option<String> {
    let text = |of: &Value, key: &str| of[key].as_str().unwrap_or_default().to_owned();
    let path = text(input, if tool == "NotebookEdit" { "notebook_path" } else { "file_path" });
    let changes = match tool {
        "Edit" => vec![change(&text(input, "old_string"), &text(input, "new_string"))],
        "MultiEdit" => {
            let edits = input["edits"].as_array()?.iter();
            edits.map(|edit| change(&text(edit, "old_string"), &text(edit, "new_string"))).collect()
        }
        "Write" => vec![change("", &text(input, "content"))],
        "NotebookEdit" => vec![change("", &text(input, "new_source"))],
        _ => return None,
    };
    Some(format!("{path}\n\n{}", changes.join("\n\n")))
}

pub fn change(old: &str, new: &str) -> String {
    let old = old.lines().map(|line| format!("- {line}"));
    let new = new.lines().map(|line| format!("+ {line}"));
    old.chain(new).collect::<Vec<_>>().join("\n")
}

/// The result of a tool is a text or a list of parts, some of them pictures.
pub fn result_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(parts) => {
            let parts = parts.iter().map(|part| match part["type"].as_str() {
                Some("text") => part["text"].as_str().unwrap_or_default().to_owned(),
                Some("image") => word!("[картинка]", "[picture]").to_owned(),
                _ => String::new(),
            });
            parts.filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n")
        }
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_path_inside_the_project_is_shown_without_the_way_to_it() {
        let folder = Path::new("/Users/me/Проект");
        let input = json!({ "file_path": "/Users/me/Проект/src/main.rs" });
        assert_eq!(claude("Read", &input, folder), ("Чтение".into(), "src/main.rs".into()));
        assert_eq!(short_path("/etc/hosts", folder), "/etc/hosts");
        let look = |path: &str| claude("Grep", &json!({ "pattern": "вход", "path": path }), folder).1;
        assert_eq!((look("src"), look("/Users/me/Проект/src")), ("вход".into(), "вход".into()));
        assert_eq!(look("/Users/me/Notes"), "вход в /Users/me/Notes", "where somebody has looked outside is said");
        assert_eq!(short_path("/Users/me/Проект", folder), "/Users/me/Проект");
    }

    #[test]
    fn a_long_result_keeps_its_beginning_and_its_end() {
        let text = format!("начало{}конец", "я".repeat(9000));
        let short = shorten(&text, 100);
        assert!(short.starts_with("начало") && short.ends_with("конец"));
        assert!(short.contains("пропущено знаков: 8911"));
        assert_eq!(shorten("ё", 1), "ё");
    }

    #[test]
    fn a_title_is_one_line() {
        assert_eq!(title("cd web &&\n   pnpm test"), "cd web && pnpm test");
        assert!(title(&"я".repeat(900)).chars().count() == LONGEST_TITLE + 1);
    }

    #[test]
    fn a_tool_of_a_server_and_an_unknown_tool_are_readable() {
        let folder = Path::new("/p");
        assert_eq!(claude("mcp__figma__get_file", &json!({}), folder).1, "figma: get_file");
        assert_eq!(
            claude("NewThing", &json!({"a": "b", "n": 3, "x": {}}), folder),
            ("NewThing".into(), "a: b, n: 3".into())
        );
    }

    #[test]
    fn an_edit_tells_what_it_has_changed_and_other_tools_what_they_have_said() {
        let edit = json!({"file_path": "/p/a.css", "old_string": "a: 1;", "new_string": "a: 2;\nb: 3;"});
        assert_eq!(claude_change("Edit", &edit).as_deref(), Some("/p/a.css\n\n- a: 1;\n+ a: 2;\n+ b: 3;"));
        let write = json!({"file_path": "/p/b.css", "content": "a: 1;\n"});
        assert_eq!(claude_change("Write", &write).as_deref(), Some("/p/b.css\n\n+ a: 1;"));
        let several = json!({"file_path": "/p/a.css", "edits": [
            {"old_string": "a", "new_string": "b"}, {"old_string": "", "new_string": "c"}
        ]});
        assert_eq!(claude_change("MultiEdit", &several).as_deref(), Some("/p/a.css\n\n- a\n+ b\n\n+ c"));
        assert_eq!(claude_change("Bash", &json!({"command": "ls"})), None);
    }

    #[test]
    fn the_whole_command_is_shown_before_a_yes() {
        let long = format!("echo {}", "a".repeat(20_000));
        assert_eq!(claude_ask("Bash", &json!({ "command": long })), long);
        assert_eq!(
            claude_ask("Edit", &json!({"file_path": "a", "old_string": "x\ny", "new_string": "z"})),
            "a\n\n- x\n- y\n+ z"
        );
    }
}
