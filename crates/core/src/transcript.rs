//! The files in which Claude Code keeps its conversations, a line of JSON for everything that happens. They are only read:
//! the program itself goes on writing them. Such a file may have hundreds of megabytes, most of it nothing for a person.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead as _, BufReader, Read as _, Seek as _, SeekFrom};
use std::path::Path;

use anyhow::{Context as _, Result};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::Deserialize;
use serde_json::Value;

use crate::mind::{self, Works};
use crate::model::{Answers, Attachment, Body, Question, TurnStatus};
use crate::word;
use crate::{claude, talk, tools};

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

/// Makes a file of ours out of a picture. `None`: it cannot be shown.
pub type Keep<'a> = &'a dyn Fn(&[u8]) -> Option<Attachment>;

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
    /// How hard the model has thought for this.
    effort: Option<String>,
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
    model: Option<String>,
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
    Image {
        #[serde(default)]
        source: Option<Source>,
    },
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

/// A picture as it goes to the model.
#[derive(Deserialize)]
struct Source {
    /// In base64. One that lies on the web has none.
    #[serde(default)]
    data: String,
}

/// Beside the result of a question stands what the person has chosen, by the words of each question.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Chosen {
    tool_use_result: Choices,
}

#[derive(Deserialize)]
struct Choices {
    answers: HashMap<String, String>,
}

impl Chosen {
    /// Hardly any line has it, and most of them are long.
    fn in_line(line: &[u8]) -> Option<HashMap<String, String>> {
        let is_there = contains(line, b"\"answers\":{");
        is_there.then(|| serde_json::from_slice::<Self>(line).ok()).flatten().map(|line| line.tool_use_result.answers)
    }
}

/// What has come of an action.
#[derive(Default)]
struct End {
    has_failed: bool,
    chosen: Option<HashMap<String, String>>,
}

/// What the person has said, and the pictures that have gone along with it, in base64.
#[derive(Clone)]
struct Typed {
    words: String,
    pictures: Vec<String>,
}

impl Typed {
    /// As a message of a chat. A word stands for each picture that could not be kept.
    fn told(self, keep: Keep) -> Body {
        let kept = |picture: &String| {
            BASE64.decode(picture).ok().filter(|bytes| !bytes.is_empty()).and_then(|bytes| keep(&bytes))
        };
        let files: Vec<Attachment> = self.pictures.iter().filter_map(kept).collect();
        let lost = word!("[картинка]\n", "[picture]\n").repeat(self.pictures.len() - files.len());
        let text = format!("{lost}{}", self.words).trim().to_owned();
        Body::User { text, to: Vec::new(), files, repeated: false, offered: false }
    }
}

/// What of a line matters for the way from the last word to the first.
struct Step {
    parent: Option<String>,
    at: String,
    typed: Option<Typed>,
    said: Vec<Body>,
    /// Somebody has stopped the answer here.
    is_stop: bool,
    is_of_a_program: bool,
    /// Who has said it, by the name of the program.
    works: Option<Works>,
}

/// What an app of Claude puts beside the words of the person, for the model. Nobody has typed it.
const NOTES: [&str; 2] = ["artifact-view-context", "system-reminder"];

/// Only at the beginning and at the end: whoever writes about such a note means it.
fn without_notes(text: &str) -> &str {
    let without = |text: &'_ str, name: &str| -> Option<usize> {
        let end = text.starts_with(&format!("<{name}")).then(|| text.find(&format!("</{name}>")))??;
        Some(end + name.len() + 3)
    };
    let mut text = text.trim();
    while let Some(end) = NOTES.iter().find_map(|name| without(text, name)) {
        text = text[end..].trim_start();
    }
    while let Some(start) = NOTES
        .iter()
        .filter(|name| text.ends_with(&format!("</{name}>")))
        .find_map(|name| text.rfind(&format!("<{name}")))
    {
        text = text[..start].trim_end();
    }
    text
}

/// What the person has typed, or nothing if a program has written it in the name of the person.
fn typed(text: &str, is_human: bool) -> Option<String> {
    // It may have gone on in a chat here before.
    let text = without_notes(talk::without_ours(text));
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

fn by_the_person(line: &Line) -> Option<Typed> {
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

fn words_of(content: &Content, is_human: bool) -> Option<Typed> {
    match content {
        Content::Text(text) => typed(text, is_human).map(|words| Typed { words, pictures: Vec::new() }),
        Content::Parts(parts) => {
            let words = parts.iter().filter_map(|part| if let Part::Text { text } = part { Some(text) } else { None });
            let words = words.map(String::as_str).collect::<Vec<_>>().join("\n\n");
            let words = typed(&words, is_human).unwrap_or_default();
            let pictures = parts.iter().filter_map(|part| match part {
                Part::Image { source } => Some(source.as_ref().map(|it| it.data.clone()).unwrap_or_default()),
                _ => None,
            });
            Some(Typed { words, pictures: pictures.collect() })
                .filter(|it| !it.words.is_empty() || !it.pictures.is_empty())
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
            head.title = by_the_person(&line).map_or_else(String::new, |it| match it.words.as_str() {
                "" => word!("[картинка]", "[picture]").to_owned(),
                words => tools::title(words),
            });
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
pub fn read(path: &Path, folder: &Path, keep: Keep) -> Result<Vec<Said>> {
    let (way, ends) = way(path, folder)?;
    Ok(in_rounds(way, &ends, keep))
}

/// What was said in a terminal after this moment.
pub fn read_after(path: &Path, folder: &Path, moment: &str, keep: Keep) -> Result<Vec<Said>> {
    let (mut way, ends) = way(path, folder)?;
    way.retain(|step| step.at.as_str() > moment && !step.is_of_a_program);
    // A question that is still open there comes later, with its answer.
    if let Some(last) = way.last_mut() {
        last.said.retain(|body| !matches!(body, Body::Ask { id, .. } if !ends.contains_key(id)));
    }
    Ok(in_rounds(way, &ends, keep))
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

/// What the file of a conversation still knows about a chat that an older Gorynych has made of it.
#[derive(Default)]
pub struct Known {
    /// Every action by the number that the program has given it: how it is called there, and how it is told here.
    actions: HashMap<String, (String, Body)>,
    /// What the person has said, by the moments.
    messages: HashMap<String, Typed>,
    ends: HashMap<String, End>,
}

impl Known {
    pub fn read(path: &Path, folder: &Path) -> Result<Self> {
        let mut lines = BufReader::with_capacity(1 << 20, File::open(path)?);
        let mut known = Self::default();
        let mut line = Vec::new();
        while {
            line.clear();
            lines.read_until(b'\n', &mut line)? > 0
        } {
            let chosen = Chosen::in_line(&line);
            let is_wanted = chosen.is_some()
                || contains(&line, b"\"tool_use\"")
                || contains(&line, b"\"type\":\"image\"")
                || NOTES.iter().any(|name| contains(&line, name.as_bytes()));
            if !is_wanted {
                continue;
            }
            let Ok(line) = serde_json::from_slice::<Line>(&line) else { continue };
            if let Some((at, typed)) = line.timestamp.clone().zip(by_the_person(&line)) {
                known.messages.insert(at, typed);
            }
            let Some(Message { content: Some(Content::Parts(parts)), .. }) = line.message else { continue };
            for part in parts {
                match part {
                    Part::ToolUse { id, name, input } => {
                        let body = action(&id, &name, &input, folder);
                        known.actions.insert(id, (name, body));
                    }
                    Part::ToolResult { tool_use_id, is_error } if chosen.is_some() => {
                        known.ends.insert(tool_use_id, End { has_failed: is_error, chosen: chosen.clone() });
                    }
                    _ => {}
                }
            }
        }
        Ok(known)
    }

    /// The same event with what was missing in it, or nothing when nothing was. What has come of an action and where it stands is
    /// not touched, nor a name that was known then.
    pub fn complete(&self, at: &str, stored: Body, keep: Keep) -> Option<Body> {
        match stored {
            Body::Tool { id, name, title, about: None, whole: None, detail, failed } => {
                let (there, told) = self.actions.get(&id)?;
                let (named, fact, about, whole) = match told {
                    Body::Tool { name, title, about, whole, .. } => {
                        (name.clone(), title.clone(), about.clone(), whole.clone())
                    }
                    // It has become an action then, and one event is not made into the two that it would be today.
                    Body::Ask { tool, questions: Some(questions), .. } => {
                        let first = questions.first().map(|one| tools::title(&one.question)).unwrap_or_default();
                        (tool.clone(), first, None, Some(in_words(questions, self.ends.get(&id))))
                    }
                    _ => return None,
                };
                let is_unknown = name == *there;
                let is_better = is_unknown || about.is_some() || whole.is_some();
                let (name, title) = if is_unknown { (named, fact) } else { (name, title) };
                is_better.then_some(Body::Tool { id, name, title, about, whole, detail, failed })
            }
            Body::User { text, to, files, repeated, offered } if files.is_empty() => {
                let Body::User { text: anew, files, .. } = self.messages.get(at)?.clone().told(keep) else {
                    return None;
                };
                let is_better = !files.is_empty() || anew != text;
                is_better.then_some(Body::User { text: anew, to, files, repeated, offered })
            }
            _ => None,
        }
    }
}

/// Questions with their answers, where there is no room for a card.
fn in_words(questions: &[Question], end: Option<&End>) -> String {
    let answers = answers_to(questions, end).unwrap_or_default();
    let one = |question: &Question| {
        let answer = answers.get(&question.id).map(|labels| labels.join(", "));
        format!("{}\n{}", question.question, answer.unwrap_or_else(|| word!("Без ответа", "No answer").into()))
    };
    questions.iter().map(one).collect::<Vec<_>>().join("\n\n")
}

/// What was chosen, as a chat keeps it: by the numbers of the questions.
fn answers_to(questions: &[Question], end: Option<&End>) -> Option<Answers> {
    let chosen = end?.chosen.as_ref()?;
    let of = |question: &Question| {
        // Claude Code says so in words when a question was passed over.
        let said = chosen.get(&question.question).filter(|said| !said.starts_with("[User did not answer"))?;
        let labels: Vec<String> = said.split(", ").map(str::to_owned).collect();
        let is_label = |label: &String| question.options.iter().any(|option| option.label == *label);
        let labels = if question.many && labels.iter().all(is_label) { labels } else { vec![said.clone()] };
        Some((question.id.clone(), labels))
    };
    Some(questions.iter().filter_map(of).collect())
}

/// Whether it has failed is known only later.
fn action(id: &str, tool: &str, input: &Value, folder: &Path) -> Body {
    if tool == claude::QUESTION {
        let title = word!("Вопрос", "Question").to_owned();
        let questions = Some(claude::questions(input));
        let (tool, detail) = (title.clone(), String::new());
        return Body::Ask {
            id: id.to_owned(),
            tool,
            title,
            detail,
            questions,
            always: None,
            beyond: Vec::new(),
            light: false,
        };
    }
    let detail = tools::claude_change(tool, input).as_deref().and_then(tools::detail);
    let (name, title) = tools::claude(tool, input, folder);
    let (about, whole) = tools::claude_words(tool, input, &title);
    Body::Tool { id: id.to_owned(), name, title, about, whole, detail, failed: false }
}

/// The way from the first word to the last one: what the person has gone back from is left out.
fn way(path: &Path, folder: &Path) -> Result<(Vec<Step>, HashMap<String, End>)> {
    let mut lines = BufReader::with_capacity(
        1 << 20,
        File::open(path).context(word!("Такого разговора больше нет", "This conversation is gone"))?,
    );
    let mut steps: HashMap<String, Step> = HashMap::new();
    let mut ends: HashMap<String, End> = HashMap::new();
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
        let chosen = Chosen::in_line(&line);
        let Ok(line) = serde_json::from_slice::<Line>(&line) else { continue };
        let Some(id) = line.uuid.clone().filter(|_| !line.is_sidechain) else { continue };
        let is_stop = matches!(&line.message, Some(Message { content: Some(content), .. })
            if texts(content).any(|text| text.starts_with("[Request interrupted")));
        let typed = by_the_person(&line);
        let is_of_a_program = line.is_of_a_program();
        let model = line.message.as_ref().filter(|_| line.kind == "assistant").and_then(|said| said.model.clone());
        let works = model.filter(|model| claude::is_a_model(model));
        let works = works.map(|model| Works { model, effort: line.effort.as_deref().map(mind::name_of) });
        let mut said = Vec::new();
        if let Some(Message { content: Some(Content::Parts(parts)), .. }) = line.message {
            for part in parts {
                match part {
                    Part::Text { text } if line.kind == "assistant" && !text.trim().is_empty() => {
                        said.push(Body::Answer { text });
                    }
                    Part::ToolUse { id, name, input } => said.push(action(&id, &name, &input, folder)),
                    Part::ToolResult { tool_use_id, is_error } => {
                        ends.insert(tool_use_id, End { has_failed: is_error, chosen: chosen.clone() });
                    }
                    _ => {}
                }
            }
        }
        if line.kind == "user" || line.kind == "assistant" || typed.is_some() || !said.is_empty() {
            last = Some(id.clone());
        }
        let parent = line.parent_uuid.or(line.logical_parent_uuid);
        let at = line.timestamp.unwrap_or_default();
        steps.insert(id, Step { parent, at, typed, said, is_stop, is_of_a_program, works });
    }
    let mut way = Vec::new();
    // Taken out one by one, so that a file with a circle in it has an end as well.
    while let Some(step) = last.take().and_then(|id: String| steps.remove(&id)) {
        last.clone_from(&step.parent);
        way.push(step);
    }
    way.reverse();
    Ok((way, ends))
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
fn in_rounds(way: Vec<Step>, ends: &HashMap<String, End>, keep: Keep) -> Vec<Said> {
    let mut all: Vec<Said> = Vec::new();
    let mut is_open = false;
    // Whoever has said the last of an answer.
    let mut last = None;
    let end = |status, works| Body::Turn { status, problem: None, works };
    for Step { at, typed, said, is_stop, works, .. } in way {
        if is_stop && std::mem::take(&mut is_open) {
            all.push((at.clone(), end(TurnStatus::Stopped, last.take())));
        }
        last = works.or(last);
        for body in typed.map(|typed| typed.told(keep)).into_iter().chain(said) {
            match body {
                Body::User { .. } => {
                    if std::mem::take(&mut is_open) {
                        let before = all.last().map_or(at.clone(), |(at, _)| at.clone());
                        all.push((before, end(TurnStatus::Done, last.take())));
                    }
                    is_open = true;
                    all.push((at.clone(), body));
                }
                Body::Tool { id, name, title, about, whole, detail, .. } => {
                    is_open = true;
                    let failed = ends.get(&id).is_some_and(|end| end.has_failed);
                    all.push((at.clone(), Body::Tool { id, name, title, about, whole, detail, failed }));
                }
                Body::Ask { ref id, ref questions, .. } => {
                    is_open = true;
                    let end = ends.get(id);
                    let answers = answers_to(questions.as_deref().unwrap_or_default(), end);
                    // Without a result the agent was stopped before anybody had answered.
                    let (allowed, withdrawn) = (answers.is_some(), end.is_none());
                    let done = Body::AskDone { id: id.clone(), allowed, answers, withdrawn, auto: false };
                    all.push((at.clone(), body));
                    all.push((at.clone(), done));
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
        all.push((at, end(TurnStatus::Done, last)));
    }
    all
}

fn contains(line: &[u8], what: &[u8]) -> bool {
    memchr::memmem::find(line, what).is_some()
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
                Body::User { text, files, .. } => {
                    let files = files.iter().map(|file| format!(" + {}", file.name)).collect::<String>();
                    format!("я: {text}{files}")
                }
                Body::Ask { questions, .. } => {
                    let questions = questions.unwrap().into_iter().map(|one| one.question).collect::<Vec<_>>();
                    format!("спрашивает: {}", questions.join(" "))
                }
                Body::AskDone { allowed, withdrawn, answers, .. } => {
                    let answers = answers.unwrap_or_default().into_iter();
                    let answers = answers.map(|(place, labels)| format!(" {place}={}", labels.join("|")));
                    let end = if withdrawn {
                        "остановлен"
                    } else if allowed {
                        "ответ"
                    } else {
                        "не ответил"
                    };
                    format!("{end}{}", answers.collect::<String>())
                }
                Body::Answer { text } => format!("он: {text}"),
                Body::Tool { name, title, failed, .. } => {
                    format!("{name}: {title}{}", if failed { " (нет)" } else { "" })
                }
                Body::Turn { status, .. } => format!("{status:?}"),
                other => panic!("{other:?}"),
            };
            let said = read(self.keep().path(), Path::new("/p"), &kept).unwrap();
            said.into_iter().map(|(_, body)| shown(body)).collect()
        }
    }

    /// Only one picture can be shown here.
    fn kept(bytes: &[u8]) -> Option<Attachment> {
        let file = Attachment { id: "1".into(), name: "вход.png".into(), size: bytes.len() as u64, picture: None };
        (bytes == b"PNG").then_some(file)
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

    /// As Claude Code 2.1.332 wrote it on 2026-12-27.
    #[test]
    fn every_answer_says_which_model_has_given_it_and_how_hard_it_thought() {
        let by = |model: &str, effort: Option<&str>| json!({"message":{"role":"assistant","model":model,"content":[text("Да")]},"effort":effort});
        let mut talk = Talk(Vec::new());
        talk.person("1", None, "Раз")
            .line("assistant", "2", Some("1"), by("claude-opus-5-5", Some("xhigh")))
            .line("assistant", "3", Some("2"), by("<synthetic>", None))
            .person("4", Some("3"), "Два")
            .line("assistant", "5", Some("4"), by("claude-haiku-4-5", None))
            .person("6", Some("5"), "Три");
        let said = read(talk.keep().path(), Path::new("/p"), &kept).unwrap();
        let works = said.into_iter().filter_map(|(_, body)| match body {
            Body::Turn { works, .. } => Some(works.map(|works| (works.model, works.effort.unwrap_or_default()))),
            _ => None,
        });
        let is = |model: &str, effort: &str| Some((model.to_owned(), effort.to_owned()));
        assert_eq!(
            works.collect::<Vec<_>>(),
            [is("claude-opus-5-5", "Extra high"), is("claude-haiku-4-5", ""), None],
            "nobody has answered the last one"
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
    fn pictures_come_along_with_the_words_and_what_the_program_has_put_beside_them_does_not() {
        let picture =
            |data: &str| json!({"type":"image","source":{"type":"base64","media_type":"image/png","data":data}});
        let of = |content: Value| {
            let mut talk = Talk(Vec::new());
            talk.line("user", "1", None, json!({"origin":{"kind":"human"},"message":{"content":content}}));
            let mut all = talk.read();
            assert_eq!(all.pop().as_deref().unwrap_or("Done"), "Done");
            all.pop()
        };
        let good = BASE64.encode("PNG");
        assert_eq!(of(json!([picture(&good), text("Вот так")])).as_deref(), Some("я: Вот так + вход.png"));
        // One that cannot be shown is still named.
        let three = json!([text("Вот"), picture(&good), picture("not base64"), picture(&good)]);
        assert_eq!(of(three).as_deref(), Some("я: [картинка]\nВот + вход.png + вход.png"));
        assert_eq!(of(json!([picture(&good)])).as_deref(), Some("я:  + вход.png"));

        let seen = "<artifact-view-context url=\"x\">\nопределения\n</artifact-view-context>";
        assert_eq!(of(json!(format!("{seen}\n\nА тут криво"))).as_deref(), Some("я: А тут криво"));
        let told = "<system-reminder>\nне для людей\n</system-reminder>";
        assert_eq!(of(json!([text(told), text("Почини"), text(told)])).as_deref(), Some("я: Почини"));
        assert_eq!(of(json!(told)), None, "nobody has said anything");
        let about = "Что такое <system-reminder>x</system-reminder> в файле?";
        assert_eq!(of(json!(about)), Some(format!("я: {about}")), "whoever writes about it means it");
        assert_eq!(of(json!("<system-reminder> без конца")).as_deref(), Some("я: <system-reminder> без конца"));
    }

    #[test]
    fn a_question_with_buttons_comes_with_what_was_chosen() {
        let asked = |id: &str, many: bool| {
            json!({"type":"tool_use","id":id,"name":"AskUserQuestion","input":{"questions":[
                {"question":"Какой цвет?","header":"Цвет","multiSelect":many,"options":[{"label":"Синий"},{"label":"Белый, тёплый"},{"label":"Зелёный"}]},
                {"question":"Что ещё?","multiSelect":false,"options":[{"label":"Ничего"}]}
            ]}})
        };
        let answered = |id: &str, answers: Value| {
            json!({"message":{"content":[{"type":"tool_result","tool_use_id":id,"content":"Your questions have been answered"}]},
                "toolUseResult":{"questions":[],"answers":answers}})
        };
        let mut talk = Talk(Vec::new());
        talk.person("1", None, "Покрась")
            .claude("2", "1", asked("a", false))
            .line("user", "3", Some("2"), answered("a", json!({"Какой цвет?":"Белый, тёплый","Что ещё?":"тень"})))
            .claude("4", "3", asked("b", true))
            .line("user", "5", Some("4"), answered("b", json!({"Какой цвет?":"Синий, Зелёный","Что ещё?":"[User did not answer this question]"})))
            .claude("6", "5", asked("c", false))
            .line("user", "7", Some("6"), json!({"message":{"content":[{"type":"tool_result","tool_use_id":"c","is_error":true}]},"toolUseResult":"Error: said no"}))
            .claude("8", "7", asked("d", false));
        let asks = "спрашивает: Какой цвет? Что ещё?";
        assert_eq!(
            talk.read(),
            [
                "я: Покрась",
                asks,
                "ответ 0=Белый, тёплый 1=тень",
                asks,
                "ответ 0=Синий|Зелёный",
                asks,
                "не ответил",
                asks,
                "остановлен",
                "Done"
            ]
        );
        // While it is still open in the terminal it is no news yet.
        let news =
            |talk: &Talk| read_after(talk.keep().path(), Path::new("/p"), "2026-12-24T09:00:06Z", &kept).unwrap();
        assert!(news(&talk).is_empty());
        talk.line("user", "9", Some("8"), answered("d", json!({"Какой цвет?":"Синий"})));
        let news = news(&talk);
        let [(_, Body::Ask { .. }), (_, Body::AskDone { answers: Some(answers), .. }), (_, Body::Turn { .. })] =
            news.as_slice()
        else {
            panic!("{news:?}")
        };
        assert_eq!(answers["0"], ["Синий"]);
    }

    #[test]
    fn a_chat_of_an_older_gorynych_gets_what_was_missing_in_it() {
        let mut talk = Talk(Vec::new());
        let picture = json!({"type":"image","source":{"data":BASE64.encode("PNG")}});
        let question = json!({"questions":[{"question":"Какой цвет?","options":[{"label":"Синий"}]},{"question":"Что ещё?","options":[]}]});
        talk.line("user", "1", None, json!({"origin":{"kind":"human"},"message":{"content":[picture, text("Вот")]}}))
            .claude("2", "1", json!({"type":"tool_use","id":"t","name":"Bash","input":{"command":"ls","description":"Look around"}}))
            .claude("3", "2", json!({"type":"tool_use","id":"m","name":"TaskStop","input":{"task_id":"x"}}))
            .claude("4", "3", json!({"type":"tool_use","id":"q","name":"AskUserQuestion","input":question}))
            .line("user", "5", Some("4"), json!({"message":{"content":[{"type":"tool_result","tool_use_id":"q"}]},"toolUseResult":{"answers":{"Какой цвет?":"Синий"}}}));
        let known = Known::read(talk.keep().path(), Path::new("/p")).unwrap();
        let tool = |id: &str, name: &str, title: &str, about: Option<&str>, whole: Option<&str>| {
            let [id, name, title] = [id, name, title].map(str::to_owned);
            let [about, whole] = [about, whole].map(|words| words.map(str::to_owned));
            Body::Tool { id, name, title, about, whole, detail: Some("как было".into()), failed: true }
        };
        let complete = |stored: Body| known.complete("2026-12-24T09:00:00Z", stored, &kept);
        // In the words of its day, which may be of another language.
        let told = tool("t", "Command", "ls", Some("Look around"), None);
        assert_eq!(complete(tool("t", "Command", "ls", None, None)), Some(told.clone()));
        assert_eq!(complete(told), None, "nothing is missing any more");
        let named = tool("m", "Фоновая задача", "остановка", None, None);
        assert_eq!(complete(tool("m", "TaskStop", "task_id: x", None, None)), Some(named));
        let asked = tool("q", "Вопрос", "Какой цвет?", None, Some("Какой цвет?\nСиний\n\nЧто ещё?\nБез ответа"));
        assert_eq!(complete(tool("q", "AskUserQuestion", "", None, None)), Some(asked));
        assert_eq!(complete(tool("of another", "Команда", "ls", None, None)), None);

        let message = |text: &str, files: Vec<Attachment>| Body::User {
            text: text.into(),
            to: vec!["я".into()],
            files,
            repeated: false,
            offered: false,
        };
        let seen = message("Вот", vec![kept(b"PNG").unwrap()]);
        assert_eq!(complete(message("[картинка]\nВот", Vec::new())), Some(seen.clone()));
        assert_eq!(complete(seen), None);
        assert_eq!(known.complete("2026-12-24T09:00:07Z", message("[картинка]", Vec::new()), &kept), None);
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
            let said = read_after(file.path(), Path::new("/p"), moment, &kept).unwrap();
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
