//! How the tools of the programs are shown to the person: a short name and one line that says what it is about.

use std::path::Path;

use serde_json::Value;

use crate::{say, word};

/// The actions that change a file and say which, in both languages: an old chat keeps the words it was written with.
pub const WRITES: [&str; 4] = ["Правка", "Новый файл", "Edit", "New file"];
pub const COMMANDS: [&str; 2] = ["Команда", "Command"];
/// Files that an agent has sent to the person.
pub const SENT: [&str; 2] = ["Файл для тебя", "File for you"];

const LONGEST_TITLE: usize = 300;
const LONGEST_DETAIL: usize = 6000;
/// A command may be a whole script, and one with a gap in it cannot be run again. The longest of 17,600 real ones had 54,000.
const LONGEST_WHOLE: usize = 60_000;

/// Whether an action changes nothing on this Mac, by the name that it has right now. Whatever is not named here may change any file.
pub fn only_looks(name: &str) -> bool {
    [
        word!("Чтение", "Read"),
        word!("Поиск", "Search"),
        word!("Страница", "Page"),
        word!("Поиск в сети", "Web search"),
        word!("Поиск инструмента", "Tool search"),
        word!("Список дел", "To-do list"),
        word!("План", "Plan"),
        word!("Вопрос", "Question"),
        word!("Сообщение", "Message"),
        word!("Помощники", "Helpers"),
        word!("Фоновая задача", "Background task"),
        word!("Уведомление", "Notification"),
        word!("Уведомления", "Notifications"),
        word!("Расписание", "Schedule"),
        word!(SENT[0], SENT[1]),
    ]
    .contains(&name)
}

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

/// All of it, when its title does not say all: it was too long for a line, or it has several.
pub fn whole(text: &str, title: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty() && text != title).then(|| shorten(text, LONGEST_WHOLE))
}

/// For what the person is to say yes to. Some letters are not seen, and some turn all that follow around: with them a command reads
/// as another one than it is. Here they stand as what they are.
pub fn seen(text: &str) -> String {
    let mut seen = String::with_capacity(text.len());
    let mut letters = text.chars().peekable();
    while let Some(letter) = letters.next() {
        let is_hidden = match letter {
            '\n' | '\t' => false,
            '\r' => letters.peek() != Some(&'\n'),
            '\u{ad}'
            | '\u{61c}'
            | '\u{180e}'
            | '\u{200b}'..='\u{200f}'
            | '\u{2028}'..='\u{202e}'
            | '\u{2060}'..='\u{206f}' => true,
            '\u{3164}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e007f}' => true,
            letter => letter.is_control(),
        };
        if is_hidden { seen.extend(letter.escape_unicode()) } else { seen.push(letter) }
    }
    seen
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

/// Claude Code's own tools: what each of them is called here, and the fact about it. What the agent says of it itself is not
/// here but in `claude_words`.
pub fn claude(tool: &str, input: &Value, folder: &Path) -> (String, String) {
    let text = |key: &str| input[key].as_str().unwrap_or_default().to_owned();
    let path = |key: &str| short_path(&text(key), folder);
    // The first of them that says something.
    let one_of =
        |keys: &[&str]| keys.iter().map(|key| text(key)).find(|text| !text.trim().is_empty()).unwrap_or_default();
    let (name, about) = match tool {
        // The second one goes on beside the answer and tells when something happens. It is a command all the same.
        "Bash" | "Monitor" => (word!("Команда", "Command"), text("command")),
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
        "SendMessage" => (word!("Сообщение", "Message"), one_of(&["summary", "message", "content"])),
        "ListAgents" | "ListPeers" => {
            (word!("Помощники", "Helpers"), word!("кто работает", "who is at work").to_owned())
        }
        "TaskOutput" | "BashOutput" | "AgentOutputTool" => {
            (word!("Фоновая задача", "Background task"), word!("вывод", "output").to_owned())
        }
        "TaskStop" | "KillShell" | "KillBash" => {
            (word!("Фоновая задача", "Background task"), word!("остановка", "stop").to_owned())
        }
        "Skill" => (word!("Навык", "Skill"), text("skill")),
        "ToolSearch" => (word!("Поиск инструмента", "Tool search"), text("query").replace("select:", "")),
        "TodoWrite" | "TaskCreate" | "TaskUpdate" | "TaskList" | "TaskGet" => {
            (word!("Список дел", "To-do list"), text("subject"))
        }
        "EnterPlanMode" | "ExitPlanMode" => (word!("План", "Plan"), String::new()),
        // It is shown as a card.
        "AskUserQuestion" => (word!("Вопрос", "Question"), String::new()),
        "EnterWorktree" | "ExitWorktree" => (word!("Рабочая копия", "Working copy"), one_of(&["name", "path"])),
        "SendUserFile" => {
            let files = input["files"].as_array().into_iter().flatten().filter_map(Value::as_str);
            let files: Vec<String> = files.map(|file| short_path(file, folder)).collect();
            (word!(SENT[0], SENT[1]), files.join(", "))
        }
        "PushNotification" => (word!("Уведомление", "Notification"), text("message")),
        "ReadNotifications" => (word!("Уведомления", "Notifications"), String::new()),
        "CronCreate" | "CronList" | "ScheduleWakeup" => {
            (word!("Расписание", "Schedule"), one_of(&["prompt", "reason"]))
        }
        "CronDelete" => (word!("Расписание", "Schedule"), word!("удаление", "removal").to_owned()),
        // Whether it is put there, read or deleted has to be seen when it is asked about.
        "Artifact" | "ArtifactComments" | "ArtifactData" => {
            let file = path("file_path");
            let what = if file.is_empty() { one_of(&["url", "title"]) } else { file };
            (word!("Артефакт", "Artifact"), format!("{} {what}", text("action")).trim().to_owned())
        }
        // An app of Claude writes the first letter large when it brings a conversation over.
        _ => match tool.strip_prefix("mcp__").or(tool.strip_prefix("Mcp__")).and_then(|rest| rest.split_once("__")) {
            Some((_, "update_plan")) => (word!("Список дел", "To-do list"), text("scope")),
            Some((server, tool)) => return (word!("Инструмент", "Tool").into(), title(&format!("{server}: {tool}"))),
            None => return (tool.to_owned(), title(&short_input(input))),
        },
    };
    (name.to_owned(), title(&about))
}

/// What the agent says of an action in a few words, and all of what its title only begins. The words are for the person and prove
/// nothing: whatever decides something looks at the command.
pub fn claude_words(tool: &str, input: &Value, shown: &str) -> (Option<String>, Option<String>) {
    let text = |key: &str| input[key].as_str().unwrap_or_default();
    let (about, all) = match tool {
        "Bash" | "Monitor" => (text("description"), text("command")),
        "Task" | "Agent" => ("", text("prompt")),
        "SendMessage" => ("", text("message")),
        "SendUserFile" => (text("caption"), ""),
        "Artifact" => (text(if input["label"].is_string() { "label" } else { "description" }), ""),
        "CronCreate" => ("", text("prompt")),
        "PushNotification" => ("", text("message")),
        "ExitPlanMode" => ("", text("plan")),
        _ => return (None, None),
    };
    (Some(title(about)).filter(|about| !about.is_empty()), whole(all, shown))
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
        "Bash" | "Monitor" => text("command").to_owned(),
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
    fn whatever_is_not_known_to_only_look_may_change_a_file() {
        let name = |tool: &str| claude(tool, &json!({ "file_path": "/p/a.ts" }), Path::new("/p")).0;
        for tool in ["Read", "Grep", "WebFetch", "TodoWrite", "ExitPlanMode", "AskUserQuestion", "SendUserFile"] {
            assert!(only_looks(&name(tool)), "{tool}");
        }
        for tool in
            ["Bash", "Edit", "Write", "NotebookEdit", "Agent", "Skill", "EnterWorktree", "mcp__a__b", "NewThing"]
        {
            assert!(!only_looks(&name(tool)), "{tool}");
        }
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
    fn a_command_is_told_in_the_words_of_its_agent_and_nothing_of_it_is_lost() {
        let command = format!("cd web &&\n  pnpm test {}", "a.spec.ts ".repeat(60));
        let input = json!({ "command": command, "description": " Run the tests\nof the page " });
        for tool in ["Bash", "Monitor"] {
            let (name, title) = claude(tool, &input, Path::new("/p"));
            assert_eq!(name, "Команда");
            assert!(title.starts_with("cd web && pnpm test a.spec.ts") && title.ends_with('…'), "the fact stays one");
            let (about, whole) = claude_words(tool, &input, &title);
            assert_eq!(about.as_deref(), Some("Run the tests of the page"));
            assert_eq!(whole.as_deref(), Some(command.trim()), "with its lines, so that it can be run again");
            assert_eq!(claude_ask(tool, &input), command, "a yes is given to the command and not to the words");
        }
        let of = |input: Value| claude_words("Bash", &input, &claude("Bash", &input, Path::new("/p")).1);
        assert_eq!(of(json!({"command": "ls -la"})), (None, None), "the title says all of it");
        assert_eq!(of(json!({"command": "ls", "description": "  "})), (None, None));
        assert_eq!(of(json!({"description": 3})), (None, None));
        let long = of(json!({"command": "я".repeat(70_000)})).1.unwrap();
        assert!(long.chars().count() < LONGEST_WHOLE + 60 && long.contains("пропущено знаков: 10000"));
    }

    #[test]
    fn what_is_said_and_sent_beside_the_answer_has_names_that_a_person_knows() {
        let told = |tool: &str, input: Value| {
            let (name, title) = claude(tool, &input, Path::new("/p"));
            let (about, whole) = claude_words(tool, &input, &title);
            [name, title, about.unwrap_or_default(), whole.unwrap_or_default()].join("|")
        };
        let letter = json!({"to": "main", "summary": "Тесты прошли", "message": "Все 40.\nДальше экран."});
        assert_eq!(told("SendMessage", letter), "Сообщение|Тесты прошли||Все 40.\nДальше экран.");
        assert_eq!(told("SendMessage", json!({"to": "main", "message": "Готово"})), "Сообщение|Готово||");
        let helper = json!({"description": "Найти ошибку", "prompt": "Посмотри вход", "subagent_type": "Explore"});
        assert_eq!(told("Agent", helper), "Помощник|Найти ошибку||Посмотри вход");
        let files = json!({"files": ["/p/look/a.png", "/Users/me/b.pdf"], "caption": "Вот экран", "status": "normal"});
        assert_eq!(told("SendUserFile", files), "Файл для тебя|look/a.png, /Users/me/b.pdf|Вот экран|");
        let page = json!({"action": "publish", "file_path": "/p/case.html", "label": "Второй черновик", "description": "Кейс"});
        assert_eq!(told("Artifact", page), "Артефакт|publish case.html|Второй черновик|");
        assert_eq!(told("Artifact", json!({"action": "list", "limit": 3})), "Артефакт|list||");
        assert_eq!(told("TaskStop", json!({"task_id": "b79v2eadm"})), "Фоновая задача|остановка||");
        assert_eq!(
            told("ToolSearch", json!({"query": "select:Monitor", "max_results": 3})),
            "Поиск инструмента|Monitor||"
        );
        assert_eq!(told("ListAgents", json!({})), "Помощники|кто работает||");
        assert_eq!(told("PushNotification", json!({"message": "Готово"})), "Уведомление|Готово||");
        assert_eq!(told("CronList", json!({})), "Расписание|||");
        assert_eq!(told("ExitPlanMode", json!({"plan": "1. Вход\n2. Оплата"})), "План|||1. Вход\n2. Оплата");
        let gone = json!({"action": "delete", "url": "https://claude.ai/artifact/x"});
        assert_eq!(
            told("Artifact", gone),
            "Артефакт|delete https://claude.ai/artifact/x||",
            "what is asked about is said"
        );
        let plan = json!({"scope": "Кейс", "items": [{"content": "a", "status": "pending"}]});
        assert_eq!(told("mcp__ccd_turn__update_plan", plan), "Список дел|Кейс||");
        assert_eq!(told("Mcp__ccd_turn__update_plan", json!({"advance": true})), "Список дел|||");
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
