//! The files in which Claude Code keeps its conversations, a line of JSON for everything that happens. They are only read:
//! the program itself goes on writing them. Such a file may have hundreds of megabytes, most of it nothing for a person.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead as _, BufReader, Read as _, Seek as _, SeekFrom};
use std::path::Path;

use anyhow::{Context as _, Result};
use serde::Deserialize;
use serde_json::Value;

use crate::model::{Body, TurnStatus};
use crate::word;
use crate::{talk, tools};

/// How much of the beginning and of the end is read to know what a conversation is about.
const GLANCE: u64 = 256 * 1024;

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Head {
    pub title: String,
    pub folder: String,
    /// Begun by a program and not by a person at a terminal.
    pub is_script: bool,
}

/// One thing that was said or done, and when.
pub type Said = (String, Body);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    #[serde(rename = "type")]
    kind: String,
    uuid: Option<String>,
    parent_uuid: Option<String>,
    /// Across a place where the conversation was shortened.
    logical_parent_uuid: Option<String>,
    #[serde(default)]
    is_sidechain: bool,
    #[serde(default)]
    is_meta: bool,
    #[serde(default)]
    is_compact_summary: bool,
    timestamp: Option<String>,
    /// How the program was started: `cli` in a terminal, `sdk-cli` by another program, as here.
    entrypoint: Option<String>,
    origin: Option<Origin>,
    message: Option<Message>,
    attachment: Option<Attached>,
}

/// What is put into a conversation beside the words. Of all that only one thing was said by the person: what was typed while
/// the program was at work.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Attached {
    #[serde(rename = "type")]
    kind: String,
    prompt: Option<Content>,
    origin: Option<Origin>,
}

impl Line {
    fn is_of_a_program(&self) -> bool {
        self.entrypoint.as_deref().is_some_and(|way| way.starts_with("sdk"))
    }
}

#[derive(Deserialize)]
struct Origin {
    kind: Option<String>,
}

#[derive(Deserialize)]
struct Message {
    content: Option<Content>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Parts(Vec<Part>),
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Part {
    Text {
        text: String,
    },
    Image {},
    ToolUse {
        id: String,
        name: String,
        #[serde(default)]
        input: Value,
    },
    ToolResult {
        tool_use_id: String,
        #[serde(default)]
        is_error: bool,
    },
    #[serde(other)]
    Other,
}

/// What of a line matters for the way from the last word to the first.
struct Step {
    parent: Option<String>,
    at: String,
    said: Vec<Body>,
    /// Somebody has stopped the answer here.
    is_stop: bool,
    is_of_a_program: bool,
}

/// What the person has typed, or nothing if a program has written it in the name of the person.
fn typed(text: &str, is_human: bool) -> Option<String> {
    // It may have gone on in a chat here before.
    let text = talk::without_ours(text);
    let tag = |name: &str| {
        let rest = text.split_once(&format!("<{name}>"))?.1;
        Some(rest.split_once(&format!("</{name}>"))?.0.trim().to_owned())
    };
    // A command with a slash is kept in pieces.
    if let Some(command) = tag("command-name") {
        return Some(format!("{command} {}", tag("command-args").unwrap_or_default()).trim().to_owned());
    }
    let is_foreign = text.starts_with('<') || text.starts_with("[Request interrupted") || text.starts_with("[Image ");
    (!text.is_empty() && (is_human || !is_foreign)).then(|| text.to_owned())
}

fn by_the_person(line: &Line) -> Option<String> {
    let of = |origin: &Option<Origin>| origin.as_ref().and_then(|origin| origin.kind.clone());
    let typed_meanwhile =
        line.attachment.as_ref().filter(|it| line.kind == "attachment" && it.kind == "queued_command");
    if let Some(it) = typed_meanwhile {
        let is_human = of(&it.origin).as_deref() == Some("human");
        return words_of(it.prompt.as_ref().filter(|_| is_human)?, is_human);
    }
    let origin = of(&line.origin);
    let is_human = origin.as_deref() == Some("human");
    if line.kind != "user" || line.is_meta || line.is_compact_summary || (origin.is_some() && !is_human) {
        return None;
    }
    words_of(line.message.as_ref()?.content.as_ref()?, is_human)
}

fn words_of(content: &Content, is_human: bool) -> Option<String> {
    match content {
        Content::Text(text) => typed(text, is_human),
        Content::Parts(parts) => {
            let words = parts.iter().filter_map(|part| if let Part::Text { text } = part { Some(text) } else { None });
            let words = words.map(String::as_str).collect::<Vec<_>>().join("\n\n");
            let pictures = parts.iter().filter(|part| matches!(part, Part::Image {})).count();
            let words = typed(&words, is_human).unwrap_or_default();
            let seen = if pictures > 0 {
                word!("[картинка]\n", "[picture]\n").repeat(pictures)
            } else {
                String::new()
            };
            Some(format!("{seen}{words}").trim().to_owned()).filter(|text| !text.is_empty())
        }
    }
}

/// What a conversation is about, without reading it.
pub fn head(path: &Path) -> Result<Head> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut start = Vec::new();
    file.by_ref().take(GLANCE).read_to_end(&mut start)?;
    let mut end = Vec::new();
    if size > GLANCE {
        file.seek(SeekFrom::Start(size.saturating_sub(GLANCE).max(GLANCE)))?;
        file.read_to_end(&mut end)?;
    }
    let lines = |bytes: &[u8]| -> Vec<Value> {
        bytes.split(|byte| *byte == b'\n').filter_map(|line| serde_json::from_slice(line).ok()).collect()
    };
    let (start, end) = (lines(&start), lines(&end));
    let mut head = Head::default();
    // By its beginning: one from a terminal that has gone on here stays what it is. A picture may be longer than a glance, and
    // then only the end can tell.
    let first = start.iter().chain(&end).find_map(|line| line["entrypoint"].as_str());
    head.is_script = first.is_some_and(|way| way.starts_with("sdk"));
    for line in start.iter().chain(&end) {
        let text = |key: &str| line[key].as_str().unwrap_or_default().to_owned();
        if head.folder.is_empty() {
            head.folder = text("cwd");
        }
        if head.title.is_empty()
            && line["type"] == "user"
            && let Ok(line) = Line::deserialize(line)
            && !line.is_sidechain
        {
            head.title = by_the_person(&line).map(|words| tools::title(&words)).unwrap_or_default();
        }
    }
    // Written again and again, the last one counts. A name that the person has given is stronger than one of the program.
    for (kind, key) in [("ai-title", "aiTitle"), ("custom-title", "customTitle")] {
        let named = start.iter().chain(&end).rfind(|line| line["type"] == kind);
        if let Some(name) = named.and_then(|line| line[key].as_str()).filter(|name| !name.trim().is_empty()) {
            head.title = tools::title(name);
        }
    }
    // The person has gone on in another folder.
    if let Some(moved) = start.iter().chain(&end).rfind(|line| line["type"] == "relocated") {
        head.folder = moved["relocatedCwd"].as_str().map_or(head.folder, str::to_owned);
    }
    Ok(head)
}

/// Everything that was said, the oldest first.
pub fn read(path: &Path, folder: &Path) -> Result<Vec<Said>> {
    let (way, failed) = way(path, folder)?;
    Ok(in_rounds(way, &failed))
}

/// What was said in a terminal after this moment.
pub fn read_after(path: &Path, folder: &Path, moment: &str) -> Result<Vec<Said>> {
    let (mut way, failed) = way(path, folder)?;
    way.retain(|step| step.at.as_str() > moment && !step.is_of_a_program);
    Ok(in_rounds(way, &failed))
}

/// Whether the last word was said in a terminal after this moment. A glance at the end, and a yes when that does not tell.
pub fn has_news(path: &Path, moment: &str) -> Result<bool> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    file.seek(SeekFrom::Start(size.saturating_sub(GLANCE)))?;
    let mut end = Vec::new();
    file.read_to_end(&mut end)?;
    for line in end.split(|byte| *byte == b'\n').rev() {
        let Ok(line) = serde_json::from_slice::<Line>(line) else { continue };
        let is_said = matches!(line.kind.as_str(), "user" | "assistant") || by_the_person(&line).is_some();
        if !line.is_sidechain && line.uuid.is_some() && is_said {
            return Ok(!line.is_of_a_program() && line.timestamp.is_some_and(|at| at.as_str() > moment));
        }
    }
    Ok(size > GLANCE)
}

/// The way from the first word to the last one: what the person has gone back from is left out.
fn way(path: &Path, folder: &Path) -> Result<(Vec<Step>, HashMap<String, bool>)> {
    let mut lines = BufReader::with_capacity(
        1 << 20,
        File::open(path).context(word!("Такого разговора больше нет", "This conversation is gone"))?,
    );
    let mut steps: HashMap<String, Step> = HashMap::new();
    let mut failed: HashMap<String, bool> = HashMap::new();
    let mut last = None;
    let mut line = Vec::new();
    while {
        line.clear();
        lines.read_until(b'\n', &mut line)? > 0
    } {
        // Only what belongs to the conversation has a parent. The rest, by far the most, is not even taken apart.
        if !contains(&line, b"\"parentUuid\"") {
            continue;
        }
        let Ok(line) = serde_json::from_slice::<Line>(&line) else { continue };
        let Some(id) = line.uuid.clone().filter(|_| !line.is_sidechain) else { continue };
        let is_stop = matches!(&line.message, Some(Message { content: Some(content) })
            if texts(content).any(|text| text.starts_with("[Request interrupted")));
        let person = by_the_person(&line);
        let is_of_a_program = line.is_of_a_program();
        let mut said = Vec::new();
        if let Some(text) = person {
            said.push(Body::User { text, to: Vec::new(), files: Vec::new(), repeated: false, offered: false });
        }
        if let Some(Message { content: Some(Content::Parts(parts)) }) = line.message {
            for part in parts {
                match part {
                    Part::Text { text } if line.kind == "assistant" && !text.trim().is_empty() => {
                        said.push(Body::Answer { text });
                    }
                    Part::ToolUse { id, name, input } => {
                        let detail = tools::claude_change(&name, &input).as_deref().and_then(tools::detail);
                        let (name, title) = tools::claude(&name, &input, folder);
                        said.push(Body::Tool { id, name, title, detail, failed: false });
                    }
                    Part::ToolResult { tool_use_id, is_error } => {
                        failed.insert(tool_use_id, is_error);
                    }
                    _ => {}
                }
            }
        }
        if line.kind == "user" || line.kind == "assistant" || !said.is_empty() {
            last = Some(id.clone());
        }
        let parent = line.parent_uuid.or(line.logical_parent_uuid);
        steps.insert(id, Step { parent, at: line.timestamp.unwrap_or_default(), said, is_stop, is_of_a_program });
    }
    let mut way = Vec::new();
    // Taken out one by one, so that a file with a circle in it has an end as well.
    while let Some(step) = last.take().and_then(|id: String| steps.remove(&id)) {
        last.clone_from(&step.parent);
        way.push(step);
    }
    way.reverse();
    Ok((way, failed))
}

fn texts(content: &Content) -> impl Iterator<Item = &str> {
    let (whole, parts) = match content {
        Content::Text(text) => (Some(text.as_str()), &[][..]),
        Content::Parts(parts) => (None, parts.as_slice()),
    };
    whole
        .into_iter()
        .chain(parts.iter().filter_map(|part| if let Part::Text { text } = part { Some(text.as_str()) } else { None }))
}

/// Every message gets an end, as it has in a chat, also one that nobody has answered: a command like `/model`, one that was stopped before
/// the first word, the first of two in a row. The page counts on it, and would put every later answer under the message before its own
/// (`web/src/thread/rounds.ts`).
fn in_rounds(way: Vec<Step>, failed: &HashMap<String, bool>) -> Vec<Said> {
    let mut all: Vec<Said> = Vec::new();
    let mut is_open = false;
    let end = |status| Body::Turn { status, problem: None };
    for Step { at, said, is_stop, .. } in way {
        if is_stop && std::mem::take(&mut is_open) {
            all.push((at.clone(), end(TurnStatus::Stopped)));
        }
        for body in said {
            match body {
                Body::User { .. } => {
                    if std::mem::take(&mut is_open) {
                        let before = all.last().map_or(at.clone(), |(at, _)| at.clone());
                        all.push((before, end(TurnStatus::Done)));
                    }
                    is_open = true;
                    all.push((at.clone(), body));
                }
                Body::Tool { id, name, title, detail, .. } => {
                    is_open = true;
                    let failed = failed.get(&id).copied().unwrap_or_default();
                    all.push((at.clone(), Body::Tool { id, name, title, detail, failed }));
                }
                other => {
                    is_open = true;
                    all.push((at.clone(), other));
                }
            }
        }
    }
    if is_open {
        let at = all.last().map(|(at, _)| at.clone()).unwrap_or_default();
        all.push((at, end(TurnStatus::Done)));
    }
    all
}

fn contains(line: &[u8], what: &[u8]) -> bool {
    line.windows(what.len()).any(|piece| piece == what)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// Lines as Claude Code 2.1.332 writes them, with words of our own.
    struct Talk(Vec<Value>);

    impl Talk {
        fn line(&mut self, kind: &str, id: &str, parent: Option<&str>, more: Value) -> &mut Self {
            let mut line = json!({"parentUuid":parent,"isSidechain":false,"type":kind,"uuid":id,"timestamp":format!("2026-12-24T09:00:{:02}Z", self.0.len()),
                "cwd":"/p","entrypoint":"cli","sessionId":"s"});
            more.as_object().unwrap().iter().for_each(|(key, value)| line[key] = value.clone());
            self.0.push(line);
            self
        }

        fn person(&mut self, id: &str, parent: Option<&str>, text: &str) -> &mut Self {
            self.line("user", id, parent, json!({"message":{"role":"user","content":text},"origin":{"kind":"human"}}))
        }

        fn claude(&mut self, id: &str, parent: &str, part: Value) -> &mut Self {
            self.line("assistant", id, Some(parent), json!({"message":{"role":"assistant","content":[part]}}))
        }

        fn keep(&self) -> tempfile::NamedTempFile {
            let file = tempfile::NamedTempFile::new().unwrap();
            let lines = self.0.iter().map(|line| line.to_string() + "\n").collect::<String>();
            std::fs::write(file.path(), lines).unwrap();
            file
        }

        fn read(&self) -> Vec<String> {
            let shown = |body: Body| match body {
                Body::User { text, .. } => format!("я: {text}"),
                Body::Answer { text } => format!("он: {text}"),
                Body::Tool { name, title, failed, .. } => {
                    format!("{name}: {title}{}", if failed { " (нет)" } else { "" })
                }
                Body::Turn { status, .. } => format!("{status:?}"),
                other => panic!("{other:?}"),
            };
            read(self.keep().path(), Path::new("/p")).unwrap().into_iter().map(|(_, body)| shown(body)).collect()
        }
    }

    fn text(words: &str) -> Value {
        json!({"type":"text","text":words})
    }

    #[test]
    fn what_was_said_and_done_comes_back_in_rounds() {
        let mut talk = Talk(Vec::new());
        talk.person("1", None, "Почини вход")
            .line("attachment", "a", Some("1"), json!({"attachment":{"type":"skill_listing"}}))
            .claude("2", "a", json!({"type":"thinking","thinking":"хм","signature":"x"}))
            .claude("3", "2", json!({"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"/p/src/a.ts"}}))
            .claude("4", "3", json!({"type":"tool_use","id":"t2","name":"Bash","input":{"command":"pnpm test"}}))
            .line("user", "5", Some("3"), json!({"message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"..."}]}}))
            .line("user", "6", Some("4"), json!({"message":{"content":[{"type":"tool_result","tool_use_id":"t2","is_error":true}]}}))
            .claude("7", "6", text("Готово"))
            .line("user", "8", Some("7"), json!({"message":{"content":"<task-notification>x</task-notification>"},"origin":{"kind":"task-notification"}}))
            .person("9", Some("8"), "А тесты?")
            .claude("10", "9", text("Сейчас"));
        assert_eq!(
            talk.read(),
            [
                "я: Почини вход",
                "Чтение: src/a.ts",
                "Команда: pnpm test (нет)",
                "он: Готово",
                "Done",
                "я: А тесты?",
                "он: Сейчас",
                "Done"
            ]
        );
    }

    #[test]
    fn what_the_person_went_back_from_is_left_out_and_a_shortened_talk_goes_on() {
        let mut talk = Talk(Vec::new());
        talk.person("1", None, "Раз")
            .claude("2", "1", text("Раз"))
            .person("3", Some("2"), "Не туда")
            .claude("4", "3", text("Не туда"))
            .person("5", Some("2"), "Два")
            .claude("6", "5", text("Два"))
            .line(
                "system",
                "7",
                None,
                json!({"subtype":"compact_boundary","logicalParentUuid":"6","content":"Conversation compacted"}),
            )
            .line(
                "user",
                "8",
                Some("7"),
                json!({"isCompactSummary":true,"message":{"content":"This session is being continued"}}),
            )
            .person("9", Some("8"), "Три")
            .line("user", "10", Some("9"), json!({"isSidechain":true,"message":{"content":"помощнику"}}));
        assert_eq!(talk.read(), ["я: Раз", "он: Раз", "Done", "я: Два", "он: Два", "Done", "я: Три", "Done"]);
    }

    #[test]
    fn what_was_typed_while_the_program_worked_is_there_and_what_it_was_told_by_others_is_not() {
        let mut talk = Talk(Vec::new());
        // As Claude Code 2.1.332 writes them, with words of our own.
        let meanwhile = |from: &str, prompt: Value| json!({"attachment":{"type":"queued_command","prompt":prompt,"commandMode":"prompt","origin":{"kind":from},"timestamp":"x"}});
        talk.person("1", None, "Почини вход")
            .claude("2", "1", text("Смотрю"))
            .line("attachment", "3", Some("2"), meanwhile("human", json!("И тесты тоже")))
            .line("attachment", "4", Some("3"), meanwhile("peer", json!("<agent-message>готово</agent-message>")))
            .claude("5", "4", text("И тесты"))
            .line("attachment", "6", Some("5"), meanwhile("human", json!([{"type":"text","text":"<div> мигает"}])));
        assert_eq!(
            talk.read(),
            [
                "я: Почини вход",
                "он: Смотрю",
                "Done",
                "я: И тесты тоже",
                "он: И тесты",
                "Done",
                "я: <div> мигает",
                "Done"
            ]
        );
        assert!(has_news(talk.keep().path(), "2026-12-24T09:00:04Z").unwrap());
    }

    #[test]
    fn commands_and_pictures_are_shown_and_a_stop_is_a_stop() {
        let mut talk = Talk(Vec::new());
        let command = "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>high</command-args>";
        talk.line("user", "1", None, json!({"message":{"content":command}}))
            .claude("2", "1", text("Смотрю"))
            .line("user", "3", Some("2"), json!({"message":{"content":[{"type":"text","text":"[Request interrupted by user]"}]}}))
            .line("user", "4", Some("3"), json!({"origin":{"kind":"human"},"message":{"content":[{"type":"image","source":{}},{"type":"text","text":"вот"}]}}))
            .line("user", "5", Some("4"), json!({"message":{"content":"<local-command-stdout>ok</local-command-stdout>"}}));
        assert_eq!(talk.read(), ["я: /review high", "он: Смотрю", "Stopped", "я: [картинка]\nвот", "Done"]);
    }

    #[test]
    fn every_message_has_an_end_of_its_own_whatever_came_of_it() {
        let mut talk = Talk(Vec::new());
        let stop = json!({"message":{"content":[{"type":"text","text":"[Request interrupted by user]"}]}});
        let command = "<command-name>/model</command-name>\n<command-args></command-args>";
        talk.line("user", "1", None, json!({"message":{"content":command}}))
            .line(
                "user",
                "2",
                Some("1"),
                json!({"message":{"content":"<local-command-stdout>ok</local-command-stdout>"}}),
            )
            // Two in a row, and only the second is answered.
            .person("3", Some("2"), "Раз")
            .person("4", Some("3"), "Нет, два")
            .claude("5", "4", text("Два"))
            // Stopped before the first word.
            .person("6", Some("5"), "Три")
            .line("user", "7", Some("6"), stop.clone())
            // Stopped in the middle, and it goes on by itself: somebody else has written to it.
            .person("8", Some("7"), "Четыре")
            .claude("9", "8", text("Нач"))
            .line("user", "10", Some("9"), stop)
            .line(
                "user",
                "11",
                Some("10"),
                json!({"message":{"content":"<agent-message>готово</agent-message>"},"origin":{"kind":"peer"}}),
            )
            .claude("12", "11", text("ато"))
            // A helper beside it, and a conversation that was made shorter.
            .line("assistant", "13", Some("12"), json!({"isSidechain":true,"message":{"content":[text("помощник")]}}))
            .line("system", "14", None, json!({"subtype":"compact_boundary","logicalParentUuid":"12"}))
            .line(
                "user",
                "15",
                Some("14"),
                json!({"isCompactSummary":true,"message":{"content":"This session is being continued"}}),
            )
            .person("16", Some("15"), "Пять")
            .line(
                "attachment",
                "17",
                Some("16"),
                json!({"attachment":{"type":"queued_command","prompt":"Шесть","origin":{"kind":"human"}}}),
            )
            .claude("18", "17", text("Пять и шесть"));
        assert_eq!(
            talk.read(),
            [
                "я: /model",
                "Done",
                "я: Раз",
                "Done",
                "я: Нет, два",
                "он: Два",
                "Done",
                "я: Три",
                "Stopped",
                "я: Четыре",
                "он: Нач",
                "Stopped",
                "он: ато",
                "Done",
                "я: Пять",
                "Done",
                "я: Шесть",
                "он: Пять и шесть",
                "Done"
            ]
        );
    }

    #[test]
    fn a_talk_is_known_by_its_name_or_its_first_words() {
        let mut talk = Talk(Vec::new());
        talk.person("1", None, "Почини   вход\nпожалуйста").claude("2", "1", text("Да"));
        let known = head(talk.keep().path()).unwrap();
        assert_eq!(known, Head { title: "Почини вход пожалуйста".into(), folder: "/p".into(), is_script: false });
        talk.0.push(json!({"type":"ai-title","aiTitle":"Вход","sessionId":"s"}));
        assert_eq!(head(talk.keep().path()).unwrap().title, "Вход");
        talk.0.push(json!({"type":"custom-title","customTitle":"Мой вход","sessionId":"s"}));
        // Far behind the beginning, after more than is read at a glance.
        talk.claude("3", "2", text(&"я".repeat(400_000)));
        talk.0.push(json!({"type":"ai-title","aiTitle":"Вход и выход","sessionId":"s"}));
        talk.0.push(json!({"type":"custom-title","customTitle":"Моё","sessionId":"s"}));
        talk.0.push(json!({"type":"relocated","relocatedCwd":"/q","sessionId":"s"}));
        let known = head(talk.keep().path()).unwrap();
        assert_eq!((known.title.as_str(), known.folder.as_str()), ("Моё", "/q"));
        // It has gone on here, and is still one from a terminal.
        talk.line("user", "4", Some("3"), json!({"entrypoint":"sdk-cli","message":{"content":"Здесь"}}));
        assert!(!head(talk.keep().path()).unwrap().is_script);
        talk.0[0]["entrypoint"] = json!("sdk-cli");
        assert!(head(talk.keep().path()).unwrap().is_script);
        // Its first line has a picture in it, and is longer than a glance.
        talk.0[0]["message"]["content"] = json!([{"type":"image","source":{"data":"A".repeat(300_000)}}]);
        let known = head(talk.keep().path()).unwrap();
        assert_eq!((known.title.as_str(), known.folder.as_str(), known.is_script), ("Моё", "/q", true));
    }

    #[test]
    fn of_a_talk_in_two_places_the_words_from_the_terminal_are_found() {
        let mut talk = Talk(Vec::new());
        let here = json!({"entrypoint":"sdk-cli"});
        let own = |more: Value| {
            let mut line = here.clone();
            more.as_object().unwrap().iter().for_each(|(key, value)| line[key] = value.clone());
            line
        };
        talk.person("1", None, "Там")
            .claude("2", "1", text("Там"))
            .line("user", "3", Some("2"), own(json!({"message":{"content":"Здесь"}})))
            .line("assistant", "4", Some("3"), own(json!({"message":{"content":[text("Здесь")]}})));
        let after = |talk: &Talk, moment: &str| {
            let file = talk.keep();
            let said = read_after(file.path(), Path::new("/p"), moment).unwrap();
            let words = said.into_iter().filter_map(|(_, body)| match body {
                Body::User { text, .. } | Body::Answer { text } => Some(text),
                _ => None,
            });
            (has_news(file.path(), moment).unwrap(), words.collect::<Vec<_>>())
        };
        assert_eq!(after(&talk, "2026-12-24T09:00:01Z"), (false, vec![]));
        talk.person("5", Some("4"), "Снова там").claude("6", "5", text("Да"));
        assert_eq!(after(&talk, "2026-12-24T09:00:01Z"), (true, vec!["Снова там".into(), "Да".into()]));
        assert_eq!(after(&talk, "2026-12-24T09:00:05Z"), (false, vec![]));
        // A last word so long that a glance does not show where it begins.
        talk.claude("7", "6", text(&"я".repeat(400_000)));
        assert!(after(&talk, "2026-12-24T09:00:05Z").0);
    }
}
