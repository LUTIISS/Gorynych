//! Claude through Claude Code, the official program, in its mode for other programs: one JSON message per line both
//! ways. One process carries the conversation for as long as it is used, and `--resume` takes it up again later.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use uuid::Uuid;

use crate::agent::{Io, Launch, Message, Out, Picture, Protocol};
use crate::gate;
use crate::mind::Mind;
use crate::model::{Answers, Choice, LimitWindow, Mode, Question, TurnStatus};
use crate::risk::Need;
use crate::tools;
use crate::{say, word};

pub(crate) const QUESTION: &str = "AskUserQuestion";
const PLAN: &str = "ExitPlanMode";

pub struct Claude {
    folder: PathBuf,
    /// Messages whose text has come piece by piece. The whole message that follows repeats it.
    streamed: HashSet<String>,
    writing: bool,
    tools: HashMap<String, Option<String>>,
    asks: HashMap<String, Ask>,
    stopping: bool,
    requests: u32,
    /// How many times it was asked to take another mode and has not answered yet.
    changing: u32,
    /// The last thing that was written into the conversation.
    last: Option<String>,
    /// Whether it tells when it reads a message. Known with its first answer.
    tells: Option<bool>,
    /// What was said into its answer: the name it has there, and ours. Not read yet.
    given: Vec<(String, String)>,
    /// The same, until it is known what this version can do.
    early: Vec<(String, Message)>,
    /// What it has asked at the gate, by the name of the question: the call that it is about.
    before: HashMap<String, String>,
    /// Calls that somebody has said yes to there. It asks about them once more, the way it always does.
    allowed: HashSet<String>,
    /// The skills that it names when it begins. `None`: it names none.
    skills: Option<HashSet<String>>,
    /// Those of folders further below, that were looked into before it was started.
    below: BTreeSet<String>,
    /// What it works with, as it has said itself.
    works: Mind,
}

struct Ask {
    tool: String,
    input: Value,
}

impl Claude {
    pub fn new(folder: &Path) -> Self {
        Self {
            folder: folder.to_owned(),
            streamed: HashSet::new(),
            writing: false,
            tools: HashMap::new(),
            asks: HashMap::new(),
            stopping: false,
            requests: 0,
            changing: 0,
            last: None,
            tells: None,
            given: Vec::new(),
            early: Vec::new(),
            before: HashMap::new(),
            allowed: HashSet::new(),
            skills: None,
            below: BTreeSet::new(),
            works: Mind::default(),
        }
    }

    pub fn knowing(self, below: BTreeSet<String>) -> Self {
        Self { below, ..self }
    }

    /// It asks only about a skill that runs something or brings rights. One that was there when it began has been looked at. It also
    /// finds others, in whatever folder it goes to, and nobody knows what those run.
    fn is_strange(&self, skill: &Value) -> bool {
        let name = skill["skill"].as_str().unwrap_or_default().trim_start_matches('/');
        self.skills.as_ref().is_some_and(|known| !known.contains(name)) && !self.below.contains(name)
    }

    fn user(&self, uuid: &str, Message { text, pictures }: Message) -> Value {
        let source = |Picture { media, data, .. }| json!({ "type": "base64", "media_type": media, "data": data });
        let mut content: Vec<Value> =
            pictures.into_iter().map(|picture| json!({ "type": "image", "source": source(picture) })).collect();
        // The last: only there a slash calls a command.
        content.push(json!({ "type": "text", "text": text }));
        json!({ "type": "user", "uuid": uuid, "message": { "role": "user", "content": content } })
    }

    fn request(&mut self, name: &str, request: Value, io: &mut Io) {
        self.requests += 1;
        let id = format!("{name}{}", self.requests);
        io.write.push(json!({ "type": "control_request", "request_id": id, "request": request }));
    }

    /// How a message fares that was said into an answer. Recorded with 2.1.332.
    fn told(&mut self, message: &Value, io: &mut Io) {
        let Some(place) = self.given.iter().position(|(uuid, _)| message["command_uuid"] == uuid.as_str()) else {
            return;
        };
        match message["state"].as_str() {
            Some("started") => {
                self.end_text(io);
                // A copy that ends here does not know this message.
                io.out.extend(self.last.clone().map(Out::Place));
                io.out.push(Out::Taken(self.given.remove(place).1));
            }
            Some("cancelled" | "discarded" | "refused") => {
                let refused = message["state"] == "refused";
                io.out.push(Out::NotTaken { name: self.given.remove(place).1, refused });
            }
            _ => {}
        }
    }

    fn end_text(&mut self, io: &mut Io) {
        if std::mem::take(&mut self.writing) {
            io.out.push(Out::TextEnd);
        }
    }

    fn streamed_event(&mut self, event: &Value, io: &mut Io) {
        match event["type"].as_str() {
            Some("message_start") => {
                if let Some(id) = event["message"]["id"].as_str() {
                    self.streamed.insert(id.to_owned());
                }
            }
            Some("content_block_delta") if event["delta"]["type"] == "text_delta" => {
                self.writing = true;
                io.out.push(Out::Text(event["delta"]["text"].as_str().unwrap_or_default().to_owned()));
            }
            Some("content_block_stop") => self.end_text(io),
            _ => {}
        }
    }

    /// The answer to `get_settings` (`WORKS`). Of all that is in it only what counts at this moment is looked at.
    fn works_with(&mut self, applied: &Value, io: &mut Io) {
        let Some(model) = applied["model"].as_str() else { return };
        self.works = Mind { model: Some(model.to_owned()), effort: applied["effort"].as_str().map(str::to_owned) };
        io.out.push(Out::Works(self.works.clone()));
    }

    /// Another model has answered than the one it said, maybe because that one is overloaded or its limit is spent. How hard that one thinks
    /// it does not say.
    fn answers_as(&mut self, model: &Value, io: &mut Io) {
        let Some(model) = model.as_str().filter(|model| is_a_model(model)) else { return };
        if self.works.model.as_deref().is_some_and(|known| known != model) {
            self.works = Mind { model: Some(model.to_owned()), effort: None };
            io.out.push(Out::Works(self.works.clone()));
        }
    }

    fn assistant(&mut self, message: &Value, io: &mut Io) {
        self.answers_as(&message["model"], io);
        let known = message["id"].as_str().is_some_and(|id| self.streamed.contains(id));
        for block in message["content"].as_array().into_iter().flatten() {
            match block["type"].as_str() {
                // What the program says by itself, like a refusal of the service, does not come in pieces.
                Some("text") if !known => {
                    io.out.push(Out::Text(block["text"].as_str().unwrap_or_default().to_owned()));
                    io.out.push(Out::TextEnd);
                }
                Some("tool_use") => {
                    let tool = block["name"].as_str().unwrap_or_default();
                    // These two are shown as cards with buttons.
                    if tool == QUESTION || tool == PLAN {
                        continue;
                    }
                    let id = block["id"].as_str().unwrap_or_default().to_owned();
                    let (name, title) = tools::claude(tool, &block["input"], &self.folder);
                    let (about, whole) = tools::claude_words(tool, &block["input"], &title);
                    self.tools.insert(id.clone(), tools::claude_change(tool, &block["input"]));
                    io.out.push(Out::ToolStart { id, name, title, about, whole });
                }
                _ => {}
            }
        }
    }

    fn results(&mut self, message: &Value, io: &mut Io) {
        for block in message["content"].as_array().into_iter().flatten() {
            let id = block["tool_use_id"].as_str().unwrap_or_default();
            if block["type"] != "tool_result" {
                continue;
            }
            if let Some(change) = self.tools.remove(id) {
                let failed = block["is_error"] == true;
                let said = change.filter(|_| !failed).unwrap_or_else(|| tools::result_text(&block["content"]));
                io.out.push(Out::ToolEnd { id: id.to_owned(), detail: tools::detail(&said), failed });
            }
        }
    }

    fn asked(&mut self, message: &Value, io: &mut Io) {
        let request = &message["request"];
        let Some(id) = message["request_id"].as_str() else { return };
        if request["subtype"] != "can_use_tool" {
            // Nothing else is offered to the program, so whatever it asks for is not there.
            io.write.push(json!({ "type": "control_response", "response": {
                "subtype": "error", "request_id": id, "error": "not supported"
            }}));
            return;
        }
        let tool = request["tool_name"].as_str().unwrap_or_default().to_owned();
        let input = request["input"].clone();
        if request["tool_use_id"].as_str().is_some_and(|call| self.allowed.contains(call)) {
            return respond(id, &json!({ "behavior": "allow", "updatedInput": input }), io);
        }
        let (name, title) = tools::claude(&tool, &input, &self.folder);
        let questions = (tool == QUESTION).then(|| questions(&input));
        let (title, detail) = match tool.as_str() {
            QUESTION => (word!("Вопрос", "Question").to_owned(), String::new()),
            PLAN => (
                word!("План готов. Выполнять?", "The plan is ready. Go ahead?").to_owned(),
                tools::claude_ask(&tool, &input),
            ),
            _ => (title, tools::claude_ask(&tool, &input)),
        };
        let need = if tool == "Skill" && self.is_strange(&input) { Need::Other } else { need(&tool, &input) };
        self.asks.insert(id.to_owned(), Ask { tool, input });
        io.out.push(Out::Ask { id: id.to_owned(), tool: name, title, detail, questions, need });
    }

    fn ended(&mut self, message: &Value, io: &mut Io) {
        self.end_text(io);
        io.out.extend(self.last.take().map(Out::Place));
        self.streamed.clear();
        self.allowed.clear();
        for id in self.asks.drain().map(|(id, _)| id).chain(self.before.drain().map(|(name, _)| name)) {
            io.out.push(Out::AskGone(id));
        }
        let stopped = std::mem::take(&mut self.stopping);
        let said = message["result"].as_str().or(message["errors"][0].as_str()).unwrap_or_default().trim();
        io.out.push(if stopped {
            Out::Turn(TurnStatus::Stopped, None)
        } else if message["is_error"] == true || message["subtype"] != "success" {
            let said = if said.is_empty() {
                word!("Claude Code остановился с ошибкой", "Claude Code stopped with an error")
            } else {
                said
            };
            Out::Turn(TurnStatus::Failed, Some(said.to_owned()))
        } else {
            Out::Turn(TurnStatus::Done, None)
        });
    }
}

impl Protocol for Claude {
    fn arguments(&self, launch: &Launch) -> Vec<String> {
        let mut arguments: Vec<String> = [
            "-p",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--include-partial-messages",
            "--verbose",
            "--permission-prompt-tool",
            "stdio",
        ]
        .map(String::from)
        .into();
        let mut add = |name: &str, value: &str| arguments.extend([name.to_owned(), value.to_owned()]);
        if let Some(model) = &launch.mind.model {
            add("--model", model);
        }
        if let Some(effort) = &launch.mind.effort {
            add("--effort", effort);
        }
        if let Some(mode) = name_of(launch.mode) {
            add("--permission-mode", mode);
        }
        if launch.suggests {
            add("--prompt-suggestions", "true");
        }
        for folder in &launch.more {
            add("--add-dir", &folder.to_string_lossy());
        }
        // It wants all of them in one piece.
        let mut settings = json!({});
        if launch.fence.is_there && matches!(launch.mode, Mode::Auto | Mode::Full) {
            settings["permissions"] = json!({ "ask": ASKS });
            if let Some(hooks) = launch.gate.as_ref().and_then(gate::Way::hooks) {
                settings["hooks"] = hooks;
            }
        }
        if launch.trust.is_closed {
            // Also the servers of the project belong to its settings. The rules of a folder that was added are read as those of the one
            // in which it works, see `launch` in `core.rs`.
            add("--setting-sources", if launch.trust.keeps_own { "user,local" } else { "user" });
            add("--add-dir", &launch.folder.to_string_lossy());
            if let Some(rules) = &launch.trust.rules {
                add("--append-system-prompt", rules);
            }
        } else if !launch.is_bare {
            // It takes up changed settings while it runs, and with them hooks that nobody has looked at. They count from the next message.
            settings["hooks"]["ConfigChange"] = json!([{
                "matcher": "project_settings|local_settings",
                "hooks": [{ "type": "command", "command": "exit 2" }],
            }]);
        }
        if settings != json!({}) {
            add("--settings", &settings.to_string());
        }
        if launch.is_bare {
            add("--setting-sources", "");
            add("--tools", "");
            arguments.extend(
                ["--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"].map(String::from),
            );
            return arguments;
        }
        match &launch.session {
            Some(session) => add("--resume", session),
            // Named by us, so the conversation can be found even if the program dies before its first word.
            None => add("--session-id", &Uuid::new_v4().to_string()),
        }
        if launch.copies {
            arguments.push("--fork-session".into());
        }
        if let Some(place) = &launch.place {
            arguments.extend(["--resume-session-at".to_owned(), place.clone()]);
        }
        arguments
    }

    /// It does not say by itself how hard it thinks. Asked for it answers at once, without the net and before the first message.
    fn hello(&mut self, launch: &Launch, io: &mut Io) {
        if !launch.is_bare {
            self.request(WORKS, json!({ "subtype": "get_settings" }), io);
        }
    }

    fn read(&mut self, message: &Value, io: &mut Io) {
        // A helper that Claude has started inside its answer talks to Claude, not to the person.
        let from_helper = message["parent_tool_use_id"].is_string();
        if !from_helper && matches!(message["type"].as_str(), Some("assistant" | "user")) {
            self.last = message["uuid"].as_str().map(str::to_owned).or(self.last.take());
        }
        match message["type"].as_str() {
            Some("system") if message["subtype"] == "init" => {
                if let Some(session) = message["session_id"].as_str() {
                    io.out.push(Out::Session(session.to_owned()));
                }
                // It says this with every message, and later ones name what it has found since.
                if self.tells.is_none() && message["skills"].is_array() {
                    let named = ["skills", "slash_commands"].map(|key| message[key].as_array().into_iter().flatten());
                    let named = named.into_iter().flatten().filter_map(Value::as_str).map(str::to_owned);
                    self.skills = Some(named.collect());
                }
                let mut can = message["capabilities"].as_array().into_iter().flatten();
                self.tells = Some(can.any(|one| one == "msg_lifecycle_v1"));
                for (name, message) in std::mem::take(&mut self.early) {
                    self.add(name, message, io);
                }
            }
            Some("command_lifecycle") => self.told(message, io),
            Some("system") if message["subtype"] == "compact_boundary" => {
                let by_hand = message["compact_metadata"]["trigger"] == "manual";
                let words = if by_hand {
                    word!(
                        "Разговор сжат: начало осталось коротким пересказом",
                        "The conversation was compacted: its beginning is now a short summary"
                    )
                } else {
                    word!(
                        "Разговор стал длинным, и Claude сжал его начало",
                        "The conversation became long, and Claude compacted its beginning"
                    )
                };
                io.out.push(Out::Note(words.into()));
            }
            // While a change is on its way this is about the one before it, and the person has chosen another since.
            Some("system") if message["subtype"] == "status" && self.changing > 0 => {}
            Some("system") if message["subtype"] == "status" => {
                let now = [Mode::Ask, Mode::Edits, Mode::Plan]
                    .into_iter()
                    .find(|mode| name_of(*mode) == message["permissionMode"].as_str());
                io.out.extend(now.map(Out::Mode));
            }
            Some("control_response") => {
                let answer = &message["response"];
                let is_about = |what: &str| answer["request_id"].as_str().is_some_and(|id| id.starts_with(what));
                if is_about(WORKS) {
                    self.works_with(&answer["response"]["applied"], io);
                }
                let is_about_mode = is_about(MODE);
                self.changing = self.changing.saturating_sub(is_about_mode.into());
                if is_about_mode && answer["subtype"] == "error" {
                    let said = answer["error"].as_str().unwrap_or_default();
                    io.out.push(Out::ModeRefused(
                        say!("Claude не принял этот режим. {said}", "Claude did not accept this mode. {said}")
                            .trim()
                            .to_owned(),
                    ));
                }
            }
            Some("system") if message["subtype"] == "background_tasks_changed" => {
                io.out.push(Out::Background(message["tasks"].as_array().is_some_and(|tasks| !tasks.is_empty())));
            }
            Some("stream_event") if !from_helper => self.streamed_event(&message["event"], io),
            Some("assistant") if !from_helper => self.assistant(&message["message"], io),
            Some("user") if !from_helper && message["isReplay"] != true => self.results(&message["message"], io),
            Some("control_request") => self.asked(message, io),
            Some("control_cancel_request") => {
                if let Some(id) = message["request_id"].as_str()
                    && self.asks.remove(id).is_some()
                {
                    io.out.push(Out::AskGone(id.to_owned()));
                }
            }
            Some("prompt_suggestion") => {
                let words = message["suggestion"].as_str().map(str::trim).filter(|words| !words.is_empty());
                io.out.extend(words.map(|words| Out::Suggest(words.to_owned())));
            }
            Some("rate_limit_event") => {
                let windows = limits_of_event(&message["rate_limit_info"]);
                if !windows.is_empty() {
                    io.out.push(Out::Limits(windows));
                }
            }
            Some("result") => {
                if session_is_gone(message) {
                    io.out.push(Out::SessionLost);
                } else {
                    self.ended(message, io);
                }
            }
            _ => {}
        }
    }

    fn say(&mut self, message: Message, io: &mut Io) {
        io.write.push(self.user(&Uuid::new_v4().to_string(), message));
    }

    /// It reads what comes in the middle at the next pause of its answer. What comes too late for that begins another one.
    fn add(&mut self, name: String, message: Message, io: &mut Io) {
        match self.tells {
            None => self.early.push((name, message)),
            // It would read it too, but nobody would know when.
            Some(false) => io.out.push(Out::NotTaken { name, refused: true }),
            Some(true) => {
                let uuid = Uuid::new_v4().to_string();
                io.write.push(self.user(&uuid, message));
                self.given.push((uuid, name));
            }
        }
    }

    fn mode(&mut self, mode: Mode, io: &mut Io) {
        self.changing += 1;
        self.request(MODE, json!({ "subtype": "set_permission_mode", "mode": name_of(mode) }), io);
    }

    /// Both count for the message right behind them, and the model need not be looked up in the net first, as with `set_model`. The conversation is
    /// not read anew for another effort: recorded with 2.1.332 on 2026-12-27, 40 tokens were new and 21,687 came out of the cache.
    fn think(&mut self, mind: Mind, io: &mut Io) {
        let mut settings = json!({});
        for (name, value) in [("model", mind.model), ("effortLevel", mind.effort)] {
            settings.as_object_mut().expect("it is one").extend(value.map(|value| (name.to_owned(), json!(value))));
        }
        self.request("think-", json!({ "subtype": "apply_flag_settings", "settings": settings }), io);
        self.request(WORKS, json!({ "subtype": "get_settings" }), io);
    }

    /// The same rules as at its start, from this moment on. The hook of `gate.rs` has to wait for the next start. Tried with 2.1.332 on
    /// 2026-12-25, and a version that does not know this request loses nothing by it.
    fn fence(&mut self, io: &mut Io) {
        let settings = json!({ "permissions": { "ask": ASKS } });
        self.request("fence-", json!({ "subtype": "apply_flag_settings", "settings": settings }), io);
    }

    /// The hook knows where the last command has left it, which its own question does not say.
    fn before(&mut self, name: String, asked: &Value, io: &mut Io) {
        let (tool, input) = (asked["tool_name"].as_str().unwrap_or_default(), &asked["tool_input"]);
        let (kind, title) = tools::claude(tool, input, &self.folder);
        let need = match need(tool, input) {
            Need::Command(command, _) => Need::Command(command, asked["cwd"].as_str().map(PathBuf::from)),
            need => need,
        };
        self.before.insert(name.clone(), asked["tool_use_id"].as_str().unwrap_or_default().to_owned());
        io.out.push(Out::Before { id: name, tool: kind, title, detail: tools::claude_ask(tool, input), need });
    }

    fn pass(&mut self, name: &str, io: &mut Io) {
        if self.before.remove(name).is_some() {
            io.gate.push((name.to_owned(), None));
        }
    }

    fn stop(&mut self, io: &mut Io) {
        self.stopping = true;
        for (name, _) in std::mem::take(&mut self.early) {
            io.out.push(Out::NotTaken { name, refused: false });
        }
        // Otherwise it would begin with them after the stop.
        for (uuid, _) in self.given.clone() {
            self.request("back-", json!({ "subtype": "cancel_async_message", "message_uuid": uuid }), io);
        }
        self.request("stop-", json!({ "subtype": "interrupt" }), io);
    }

    fn answer(&mut self, id: &str, allow: bool, note: Option<&str>, answers: &Answers, io: &mut Io) {
        let no = || match note.map(str::trim).filter(|note| !note.is_empty()) {
            Some(note) => format!("The person said no: {note}"),
            None => "The person said no. Do not try the same thing in another way; ask if you need to know why.".into(),
        };
        if let Some(call) = self.before.remove(id) {
            let no = (!allow).then(|| denied(&no()));
            if allow && !call.is_empty() {
                self.allowed.insert(call);
            }
            return io.gate.push((id.to_owned(), no));
        }
        let Some(ask) = self.asks.remove(id) else { return };
        let response = if allow {
            let mut input = ask.input;
            if ask.tool == QUESTION {
                // Claude Code wants the words of the question as the key and the labels in one line.
                let chosen = questions(&input).into_iter().filter_map(|question| {
                    let chosen = answers.get(&question.id)?.join(", ");
                    Some((question.question, Value::from(chosen)))
                });
                input["answers"] = Value::Object(chosen.collect());
            }
            json!({ "behavior": "allow", "updatedInput": input })
        } else {
            json!({ "behavior": "deny", "message": no() })
        };
        respond(id, &response, io);
    }

    fn refuse(&mut self, id: &str, why: &str, io: &mut Io) {
        if self.before.remove(id).is_some() {
            return io.gate.push((id.to_owned(), Some(denied(why))));
        }
        if self.asks.remove(id).is_some() {
            respond(id, &json!({ "behavior": "deny", "message": why }), io);
        }
    }
}

/// A no of a hook. With an end of 2 the agent would read the whole line of the hook before the words.
fn denied(why: &str) -> String {
    let no = json!({ "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why });
    json!({ "hookSpecificOutput": no }).to_string()
}

fn respond(id: &str, response: &Value, io: &mut Io) {
    io.write.push(json!({ "type": "control_response", "response": {
        "subtype": "success", "request_id": id, "response": response
    }}));
}

/// What Claude Code does without a question when somebody has allowed it in its own settings, or because it only reads: a push, a
/// `cat .env`. Where there are boundaries it has to ask about these, and the core answers. A rule that asks counts before any that
/// allows. Beside the hook of `gate.rs`, for whoever has switched off all hooks: then nothing else can answer them. Tried with 2.1.332
/// on 2026-12-25, with a model that only pretends.
const ASKS: [&str; 15] = [
    "Bash",
    "Monitor",
    "Edit",
    "Write",
    "NotebookEdit",
    "WebFetch",
    "WebSearch",
    "mcp__*",
    "Read(//**/.env)",
    "Read(//**/.env.*)",
    "Read(//**/.envrc)",
    "Read(//**/*.pem)",
    "Read(//**/*.key)",
    "Read(//**/*.p12)",
    "Read(~/.ssh/**)",
];

/// `~/.claude/projects/-Users-me-site/memory/site.md`, or the same for a further account. It writes there without a question, until
/// our rules make it ask about every file (`ASKS`).
fn is_its_memory(path: &str) -> bool {
    let Some((folder, rest)) = path.split_once("/projects/") else { return false };
    let is_its_own = folder.ends_with("/.claude") || folder.contains("/accounts/claude/");
    is_its_own && !path.contains("/../") && rest.split('/').nth(1) == Some("memory")
}

fn need(tool: &str, input: &Value) -> Need {
    let text = |key: &str| input[key].as_str().unwrap_or_default().to_owned();
    match tool {
        QUESTION => Need::Question,
        PLAN => Need::Plan,
        "Bash" | "Monitor" => Need::Command(text("command"), None),
        "Edit" | "MultiEdit" | "Write" if is_its_memory(&text("file_path")) => Need::Look,
        "Edit" | "MultiEdit" | "Write" => Need::Edit(vec![text("file_path")]),
        "NotebookEdit" => Need::Edit(vec![text("notebook_path")]),
        "Read" => Need::Read(text("file_path")),
        "Grep" if input["path"].is_string() => Need::Read(text("path")),
        "WebFetch" | "WebSearch" => Need::Web,
        "Glob" | "Grep" | "LSP" => Need::Look,
        // What a helper or a skill wants to do is asked about in its turn.
        "Skill" | "Task" | "Agent" | "EnterWorktree" => Need::Look,
        "ListMcpResourcesTool" | "ReadMcpResourceTool" => Need::Look,
        _ => match tool.strip_prefix("mcp__").and_then(|rest| rest.split_once("__")) {
            Some((server, tool)) => Need::of_a_server(server, tool),
            None => Need::Other,
        },
    }
}

const MODE: &str = "mode-";
const WORKS: &str = "works-";

/// `None` leaves it to the settings of the program.
fn name_of(mode: Mode) -> Option<&'static str> {
    match mode {
        Mode::Program => None,
        // In all of these it asks about what it wants to do, and the core answers: always yes, or by our own rules, which
        // are the same for every program. In its own automatic mode Claude Code lets a push through and refuses other
        // things, without a word to the person. With `acceptEdits` it would accept its changes in the folders with context
        // too, and those are only there to be read. And the rights can be taken back in the middle of an answer.
        Mode::Ask | Mode::Edits | Mode::Auto | Mode::Full => Some("default"),
        Mode::Plan => Some("plan"),
    }
}

fn session_is_gone(result: &Value) -> bool {
    let errors = result["errors"].as_array().into_iter().flatten().filter_map(Value::as_str);
    let mut said = errors.chain(result["result"].as_str());
    let is_about_it =
        |said: &str| said.contains("No conversation found") || said.contains("No message found with message.uuid");
    result["is_error"] == true && said.any(is_about_it)
}

pub(crate) fn questions(input: &Value) -> Vec<Question> {
    let list = input["questions"].as_array().into_iter().flatten().enumerate();
    list.map(|(place, question)| Question {
        id: place.to_string(),
        question: question["question"].as_str().unwrap_or_default().to_owned(),
        header: question["header"].as_str().map(str::to_owned),
        many: question["multiSelect"] == true,
        options: question["options"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|option| Choice {
                label: option["label"].as_str().unwrap_or_default().to_owned(),
                description: option["description"].as_str().map(str::to_owned),
            })
            .collect(),
    })
    .collect()
}

pub fn window(key: &str, used: f64, resets_at: Option<String>) -> LimitWindow {
    let label = match key {
        "five_hour" => word!("5 часов", "5 hours"),
        "seven_day" => word!("Неделя", "Week"),
        "seven_day_opus" => word!("Неделя, Opus", "Week, Opus"),
        "seven_day_sonnet" => word!("Неделя, Sonnet", "Week, Sonnet"),
        other => other,
    };
    LimitWindow { key: key.to_owned(), label: label.to_owned(), used: used.clamp(0.0, 100.0), resets_at }
}

const WINDOWS: [&str; 4] = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet"];

/// With every answer Claude Code tells how much is spent, as a part of one and with a time in seconds.
fn limits_of_event(info: &Value) -> Vec<LimitWindow> {
    let one = |key: &&str| {
        let found = &info["unifiedWindows"][*key];
        let resets_at = found["resetsAt"].as_i64().and_then(|at| jiff::Timestamp::from_second(at).ok());
        Some(window(key, found["utilization"].as_f64()? * 100.0, resets_at.map(|at| at.to_string())))
    };
    WINDOWS.iter().filter_map(one).collect()
}

/// The answer to `get_usage` counts in percent and names the time in words.
pub fn limits_of_usage(usage: &Value) -> Vec<LimitWindow> {
    let one = |key: &&str| {
        let found = &usage["rate_limits"][*key];
        let used = found["utilization_precise"].as_f64().or(found["utilization"].as_f64())?;
        Some(window(key, used, found["resets_at"].as_str().map(str::to_owned)))
    };
    WINDOWS.iter().filter_map(one).collect()
}

/// What the program says itself is by `<synthetic>`.
pub(crate) fn is_a_model(name: &str) -> bool {
    !name.starts_with('<')
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bounds::Fence;
    use crate::provider::Provider;
    use crate::risk::Acts;
    use crate::trust::Trust;

    fn read(claude: &mut Claude, messages: &[Value]) -> Io {
        let mut io = Io::default();
        messages.iter().for_each(|message| claude.read(message, &mut io));
        io
    }

    fn claude() -> Claude {
        Claude::new(Path::new("/p"))
    }

    fn launch(session: Option<&str>, mode: Mode) -> Launch {
        Launch {
            provider: Provider::Claude,
            run: tokio::process::Command::new("claude"),
            folder: "/p".into(),
            mind: Mind { model: Some("opus".into()), effort: Some("max".into()) },
            mode,
            fence: Fence::default(),
            gate: None,
            session: session.map(str::to_owned),
            running: Default::default(),
            agents: Default::default(),
            suggests: false,
            copies: false,
            place: None,
            is_bare: false,
            more: Vec::new(),
            trust: Default::default(),
        }
    }

    #[test]
    fn an_answer_in_pieces_is_not_repeated_by_the_whole_message() {
        let start = json!({"type":"stream_event","event":{"type":"message_start","message":{"id":"m1"}},"parent_tool_use_id":null});
        let piece = |text: &str| json!({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":text}},"parent_tool_use_id":null});
        let whole = json!({"type":"assistant","message":{"id":"m1","content":[{"type":"text","text":"Привет, мир"}]},"parent_tool_use_id":null});
        let stop = json!({"type":"stream_event","event":{"type":"content_block_stop"},"parent_tool_use_id":null});
        let io = read(&mut claude(), &[start, piece("Привет, "), piece("мир"), whole, stop]);
        assert_eq!(io.out, [Out::Text("Привет, ".into()), Out::Text("мир".into()), Out::TextEnd]);
    }

    // The shapes of the next three were recorded with Claude Code 2.1.332 on 2026-12-24.
    fn begins(can: &[&str]) -> Value {
        json!({"type":"system","subtype":"init","session_id":"s","capabilities":can})
    }

    fn told(message: &Value, state: &str) -> Value {
        json!({"type":"command_lifecycle","command_uuid":message["uuid"],"state":state,"uuid":"x","session_id":"s"})
    }

    /// It has said the first message, and a second one has come in the middle.
    fn given() -> (Claude, Io) {
        let (mut claude, mut io) = (claude(), Io::default());
        claude.say("раз".to_owned().into(), &mut io);
        claude.add("two".into(), "два".to_owned().into(), &mut io);
        assert_eq!(io.write.len(), 1, "nobody knows yet what this version can do");
        claude.read(&begins(&["interrupt_receipt_v1", "msg_lifecycle_v1"]), &mut io);
        assert_eq!(io.write[1]["message"]["content"][0]["text"], "два");
        io.out.clear();
        (claude, io)
    }

    #[test]
    fn what_is_said_into_an_answer_is_told_in_the_moment_in_which_it_is_read() {
        let (mut claude, mut io) = given();
        let [first, second] = [0, 1].map(|place| io.write[place].clone());
        claude.read(&told(&first, "started"), &mut io);
        claude.read(&told(&second, "queued"), &mut io);
        assert_eq!(io.out, []);
        for state in ["started", "completed"] {
            claude.read(&told(&second, state), &mut io);
        }
        assert_eq!(io.out, [Out::Taken("two".into())]);
    }

    /// Tried with 2.1.332 on 2026-12-25: a copy that ends with this entry, the result of an action, has not heard of the
    /// second message, and one that ends with the whole answer has.
    #[test]
    fn the_place_before_a_message_that_is_read_in_the_middle_is_known() {
        let (mut claude, mut io) = given();
        let second = io.write[1].clone();
        let entry = |uuid: &str| json!({"type":"user","uuid":uuid,"message":{"content":[]},"parent_tool_use_id":null});
        claude.read(&entry("02db9d1f"), &mut io);
        claude.read(&told(&second, "started"), &mut io);
        assert_eq!(io.out, [Out::Place("02db9d1f".into()), Out::Taken("two".into())]);
        // And the end of the whole answer is another one.
        claude.read(&entry("b7634498"), &mut io);
        claude.read(&json!({"type":"result","subtype":"success","is_error":false,"result":"ok"}), &mut io);
        assert_eq!(io.out[2], Out::Place("b7634498".into()));
    }

    #[test]
    fn a_stop_takes_back_what_was_not_read() {
        let (mut claude, mut io) = given();
        let second = io.write[1].clone();
        claude.stop(&mut io);
        let asked: Vec<&str> = io.write[2..].iter().filter_map(|sent| sent["request"]["subtype"].as_str()).collect();
        assert_eq!(asked, ["cancel_async_message", "interrupt"]);
        assert_eq!(io.write[2]["request"]["message_uuid"], second["uuid"]);
        claude.read(&told(&second, "cancelled"), &mut io);
        assert_eq!(io.out, [Out::NotTaken { name: "two".into(), refused: false }]);
    }

    #[test]
    fn a_version_that_does_not_tell_when_it_reads_is_given_nothing_in_the_middle() {
        let mut claude = claude();
        let mut io = read(&mut claude, &[begins(&[])]);
        claude.add("two".into(), "два".to_owned().into(), &mut io);
        assert!(io.write.is_empty());
        assert_eq!(io.out[1], Out::NotTaken { name: "two".into(), refused: true });
    }

    #[test]
    fn what_the_program_says_by_itself_is_shown_too() {
        let refusal = json!({"type":"assistant","message":{"id":"x","model":"<synthetic>","content":[{"type":"text","text":"Лимит"}]},"parent_tool_use_id":null});
        assert_eq!(read(&mut claude(), &[refusal]).out, [Out::Text("Лимит".into()), Out::TextEnd]);
    }

    #[test]
    fn a_command_is_asked_about_and_the_answer_goes_back_word_for_word() {
        let mut claude = claude();
        let ask = json!({"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash",
            "input":{"command":"rm -rf dist","description":"Clean"},"tool_use_id":"t1"}});
        let io = read(&mut claude, &[ask]);
        assert!(
            matches!(&io.out[..], [Out::Ask { id, tool, detail, questions: None, .. }] if id == "r1" && tool == "Команда" && detail == "rm -rf dist")
        );
        let mut io = Io::default();
        claude.answer("r1", true, None, &Answers::new(), &mut io);
        assert_eq!(
            io.write[0]["response"]["response"],
            json!({"behavior":"allow","updatedInput":{"command":"rm -rf dist","description":"Clean"}})
        );
        // The same button twice must not answer the next ask.
        let mut io = Io::default();
        claude.answer("r1", true, None, &Answers::new(), &mut io);
        assert!(io.write.is_empty());
    }

    #[test]
    fn a_no_takes_the_reason_with_it() {
        let mut claude = claude();
        read(
            &mut claude,
            &[
                json!({"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"x"}}}),
            ],
        );
        let mut io = Io::default();
        claude.answer("r1", false, Some("сначала покажи план"), &Answers::new(), &mut io);
        let said = &io.write[0]["response"]["response"];
        assert_eq!(said["behavior"], "deny");
        assert!(said["message"].as_str().unwrap().contains("сначала покажи план"));
    }

    #[test]
    fn a_question_is_answered_with_a_label_or_with_own_words() {
        let mut claude = claude();
        let input = json!({"questions":[
            {"question":"Какой цвет?","header":"Цвет","multiSelect":false,"options":[{"label":"Синий","description":"Как небо"},{"label":"Зелёный"}]},
            {"question":"Что ещё?","multiSelect":true,"options":[{"label":"А"},{"label":"Б"}]}]});
        let io = read(
            &mut claude,
            &[
                json!({"type":"control_request","request_id":"q","request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","input":input}}),
            ],
        );
        let Out::Ask { questions: Some(questions), .. } = &io.out[0] else { panic!("{:?}", io.out) };
        assert_eq!((questions.len(), questions[0].many, questions[1].many), (2, false, true));
        let mut io = Io::default();
        let answers =
            Answers::from([("0".into(), vec!["тёплый серый".into()]), ("1".into(), vec!["А".into(), "Б".into()])]);
        claude.answer("q", true, None, &answers, &mut io);
        let sent = &io.write[0]["response"]["response"]["updatedInput"];
        assert_eq!(sent["answers"], json!({"Какой цвет?":"тёплый серый","Что ещё?":"А, Б"}));
        assert_eq!(sent["questions"], input["questions"]);
    }

    #[test]
    fn an_edit_that_is_done_tells_what_has_changed() {
        let input = json!({"file_path":"/p/a.rs","old_string":"let a = 1;","new_string":"let a = 2;"});
        let used = json!({"type":"assistant","message":{"id":"m","content":[{"type":"tool_use","id":"t","name":"Edit","input":input}]},"parent_tool_use_id":null});
        let result = json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":"The file /p/a.rs has been updated successfully."}]},"parent_tool_use_id":null});
        let io = read(&mut claude(), &[used, result]);
        let Some(Out::ToolEnd { detail: Some(detail), failed: false, .. }) = io.out.last() else {
            panic!("{:?}", io.out)
        };
        assert_eq!(detail, "/p/a.rs\n\n- let a = 1;\n+ let a = 2;");
    }

    #[test]
    fn a_tool_is_followed_from_its_start_to_its_result() {
        let used = json!({"type":"assistant","message":{"id":"m","content":[{"type":"tool_use","id":"t","name":"Edit","input":{"file_path":"/p/a.rs"}}]},"parent_tool_use_id":null});
        let result = json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t","is_error":true,"content":[{"type":"text","text":"нет такого файла"}]}]},"parent_tool_use_id":null});
        let io = read(&mut claude(), &[used, result]);
        assert_eq!(
            io.out,
            [
                Out::ToolStart {
                    id: "t".into(),
                    name: "Правка".into(),
                    title: "a.rs".into(),
                    about: None,
                    whole: None
                },
                Out::ToolEnd { id: "t".into(), detail: Some("нет такого файла".into()), failed: true },
            ]
        );
    }

    #[test]
    fn a_command_comes_with_the_words_of_its_agent_and_with_all_of_its_lines() {
        let input = json!({"command":"cd web &&\n  pnpm test","description":"Run the tests of the page"});
        let used = json!({"type":"assistant","message":{"id":"m","content":[{"type":"tool_use","id":"t","name":"Bash","input":input}]},"parent_tool_use_id":null});
        let start = Out::ToolStart {
            id: "t".into(),
            name: "Команда".into(),
            title: "cd web && pnpm test".into(),
            about: Some("Run the tests of the page".into()),
            whole: Some("cd web &&\n  pnpm test".into()),
        };
        assert_eq!(read(&mut claude(), &[used]).out, [start]);
        // Whoever has to say yes sees the command and not what is said about it.
        let asked = json!({"type":"control_request","request_id":"q","request":{"subtype":"can_use_tool","tool_name":"Bash","input":input}});
        let io = read(&mut claude(), &[asked]);
        let [Out::Ask { title, detail, .. }] = &io.out[..] else { panic!("{:?}", io.out) };
        assert_eq!((title.as_str(), detail.as_str()), ("cd web && pnpm test", "cd web &&\n  pnpm test"));
    }

    #[test]
    fn a_helper_inside_the_answer_does_not_talk_to_the_person() {
        let inner = json!({"type":"assistant","message":{"id":"m","content":[{"type":"text","text":"внутри"},{"type":"tool_use","id":"t","name":"Bash","input":{}}]},"parent_tool_use_id":"task"});
        assert!(read(&mut claude(), &[inner]).out.is_empty());
    }

    #[test]
    fn an_end_is_done_failed_or_stopped() {
        let ok = json!({"type":"result","subtype":"success","is_error":false,"result":"готово"});
        let bad =
            json!({"type":"result","subtype":"success","is_error":true,"result":"You've hit your limit · resets 3pm"});
        let cut = json!({"type":"result","subtype":"error_during_execution","is_error":true,"errors":["aborted"]});
        let mut claude = claude();
        assert_eq!(read(&mut claude, &[ok]).out, [Out::Turn(TurnStatus::Done, None)]);
        assert_eq!(
            read(&mut claude, &[bad]).out,
            [Out::Turn(TurnStatus::Failed, Some("You've hit your limit · resets 3pm".into()))]
        );
        let mut io = Io::default();
        claude.stop(&mut io);
        assert_eq!(io.write[0]["request"]["subtype"], "interrupt");
        assert_eq!(read(&mut claude, std::slice::from_ref(&cut)).out, [Out::Turn(TurnStatus::Stopped, None)]);
        // The next failure is a failure again.
        assert!(
            matches!(&read(&mut claude, &[cut]).out[..], [Out::Turn(TurnStatus::Failed, Some(said))] if said == "aborted")
        );
    }

    /// The second is what 2.1.332 says to a place that is not in the conversation, for example because it was compacted since.
    #[test]
    fn a_lost_conversation_is_told_apart_from_a_failed_answer() {
        for said in ["No conversation found with session ID: x", "No message found with message.uuid of: a42963d8"] {
            let lost = json!({"type":"result","subtype":"error_during_execution","is_error":true,"errors":[said]});
            assert_eq!(read(&mut claude(), &[lost]).out, [Out::SessionLost]);
        }
    }

    /// Recorded with Claude Code 2.1.332 on 2026-12-24: every entry that comes has the name it has in the kept conversation.
    #[test]
    fn the_end_of_an_answer_can_be_found_again() {
        let mut claude = claude();
        let used = json!({"type":"assistant","uuid":"738369be","message":{"id":"m","content":[{"type":"tool_use","id":"t","name":"Write","input":{"file_path":"/p/b.txt"}}]},"parent_tool_use_id":null});
        let result = json!({"type":"user","uuid":"02db9d1f","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":"ok"}]},"parent_tool_use_id":null});
        let helper = json!({"type":"assistant","uuid":"of a helper","message":{"id":"h","content":[]},"parent_tool_use_id":"task"});
        let done = json!({"type":"result","subtype":"success","is_error":false,"result":"ok"});
        let place = |claude: &mut Claude, messages: &[Value]| {
            let out = read(claude, messages).out;
            assert!(matches!(out.last(), Some(Out::Turn(..))), "{out:?}");
            out.into_iter().find_map(|out| if let Out::Place(place) = out { Some(place) } else { None })
        };
        assert_eq!(place(&mut claude, &[used, result, helper, done.clone()]).as_deref(), Some("02db9d1f"));
        let said = json!({"type":"assistant","uuid":"b7634498","message":{"id":"n","content":[{"type":"text","text":"ok"}]},"parent_tool_use_id":null});
        assert_eq!(place(&mut claude, &[said, done.clone()]).as_deref(), Some("b7634498"));
        // An answer without a word has none, and that of the one before it would be wrong.
        assert_eq!(place(&mut claude, &[done]), None);
    }

    #[test]
    fn a_copy_begins_where_the_person_has_gone_back_to() {
        let to = Launch { copies: true, place: Some("b7634498".into()), ..launch(Some("s"), Mode::Program) };
        let words = claude().arguments(&to);
        let at = words.iter().position(|word| word == "--resume").unwrap();
        assert_eq!(words[at..], ["--resume", "s", "--fork-session", "--resume-session-at", "b7634498"]);
    }

    #[test]
    fn limits_come_in_percent_from_both_places() {
        let event = json!({"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":0.17,"resetsAt":1798060800},"seven_day":{"utilization":0.45,"resetsAt":1798484400}}}});
        let io = read(&mut claude(), &[event]);
        let Out::Limits(windows) = &io.out[0] else { panic!() };
        assert_eq!(
            (windows[0].label.as_str(), windows[0].used.round(), windows[1].used.round()),
            ("5 часов", 17.0, 45.0)
        );
        assert_eq!(windows[0].resets_at.as_deref(), Some("2026-12-23T21:20:00Z"));
        let usage = json!({"rate_limits":{"five_hour":{"utilization":17,"utilization_precise":17.4,"resets_at":"2026-12-23T21:20:00Z"},"seven_day_opus":null}});
        assert_eq!(limits_of_usage(&usage), [window("five_hour", 17.4, Some("2026-12-23T21:20:00Z".into()))]);
    }

    #[test]
    fn a_late_word_about_a_mode_does_not_take_the_next_choice_back() {
        let status = |mode: &str| json!({"type":"system","subtype":"status","permissionMode":mode});
        let done = |n: u32| json!({"type":"control_response","response":{"subtype":"success","request_id":format!("mode-{n}")}});
        let mut claude = claude();
        let mut io = Io::default();
        claude.mode(Mode::Auto, &mut io);
        claude.mode(Mode::Plan, &mut io);
        assert!(read(&mut claude, &[status("auto"), done(1), status("plan")]).out.is_empty());
        assert_eq!(read(&mut claude, &[done(2), status("plan")]).out, [Out::Mode(Mode::Plan)]);
        // Nobody has asked for this one: the plan was approved.
        assert_eq!(read(&mut claude, &[status("default")]).out, [Out::Mode(Mode::Ask)]);
    }

    #[test]
    fn a_key_is_not_read_without_a_word() {
        for (tool, input, goes_on) in [
            ("Read", json!({"file_path": "/Users/me/site/a.ts"}), true),
            ("Read", json!({"file_path": "/Users/me/.ssh/id_ed25519"}), false),
            ("Grep", json!({"pattern": "KEY", "path": "/Users/me/.ssh"}), false),
            ("Grep", json!({"pattern": "id_rsa"}), true),
        ] {
            let allowed =
                crate::risk::allows(Mode::Auto, &need(tool, &input), Path::new("/Users/me/site"), &[], &Acts::new());
            assert_eq!(allowed, goes_on, "{tool} {input}");
        }
    }

    #[test]
    fn a_new_conversation_is_named_and_an_old_one_is_taken_up() {
        let new = claude().arguments(&launch(None, Mode::Program));
        assert!(new.contains(&"--session-id".into()) && !new.contains(&"--permission-mode".into()));
        let old = claude().arguments(&launch(Some("s1"), Mode::Edits)).join(" ");
        assert!(
            old.contains("--resume s1") && old.contains("--permission-mode default") && old.contains("--model opus")
        );
        assert!(!old.contains("--session-id"));
    }

    /// Recorded with Claude Code 2.1.332 on 2026-12-27: `system/init` names the model and says nothing about the effort.
    #[test]
    fn it_is_asked_what_it_works_with_and_told_another_effort_without_a_new_start() {
        let to = launch(None, Mode::Ask);
        assert!(claude().arguments(&to).join(" ").contains("--model opus --effort max"));
        let (mut claude, mut io) = (claude(), Io::default());
        claude.hello(&to, &mut io);
        let asked = io.write.remove(0);
        assert_eq!(asked["request"], json!({ "subtype": "get_settings" }));
        let says = |id: &Value, model: &str, effort: Value| {
            let applied = json!({"model":model,"effort":effort,"advisor":null,"ultracode":false});
            json!({"type":"control_response","response":{"subtype":"success","request_id":id,
                "response":{"effective":{"env":{"SECRET":"x"}},"sources":[],"applied":applied}}})
        };
        claude.read(&says(&asked["request_id"], "claude-opus-5-5", json!("max")), &mut io);
        let works = |model: &str, effort: Option<&str>| {
            Out::Works(Mind { model: Some(model.into()), effort: effort.map(str::to_owned) })
        };
        assert_eq!(io.out, [works("claude-opus-5-5", Some("max"))]);

        io.out.clear();
        claude.think(Mind { model: None, effort: Some("low".into()) }, &mut io);
        let [told, asked] = &std::mem::take(&mut io.write)[..] else { panic!("nothing was told") };
        assert_eq!(told["request"], json!({"subtype":"apply_flag_settings","settings":{"effortLevel":"low"}}));
        // A model without such a scale.
        let answer = says(&asked["request_id"], "claude-haiku-4-5-20251001", Value::Null);
        claude.read(&answer, &mut io);
        assert_eq!(io.out, [works("claude-haiku-4-5-20251001", None)]);

        // Another one answers in its place, and that is told once. What the program says by itself is said by none.
        io.out.clear();
        for model in ["claude-haiku-4-5-20251001", "<synthetic>", "claude-sonnet-5-5", "claude-sonnet-5-5"] {
            claude.read(
                &json!({"type":"assistant","message":{"id":"m","model":model,"content":[]},"parent_tool_use_id":null}),
                &mut io,
            );
        }
        assert_eq!(io.out, [works("claude-sonnet-5-5", None)]);
        // An older version knows no such question.
        let error = json!({"type":"control_response","response":{"subtype":"error","request_id":asked["request_id"],"error":"Unsupported"}});
        let known = io.out.len();
        claude.read(&error, &mut io);
        assert_eq!(io.out.len(), known);
    }

    /// Recorded with Claude Code 2.1.332 on 2026-12-25: with a rule that asks about every file it asks about these too.
    #[test]
    fn its_own_memory_is_its_own() {
        for (path, is_its_own) in [
            ("/Users/me/.claude/projects/-Users-me-site/memory/site.md", true),
            (
                "/Users/me/Library/Application Support/Gorynych/accounts/claude/work/projects/-Users-me-site/memory/a.md",
                true,
            ),
            ("/Users/me/.claude/projects/-Users-me-site/memory/../../../settings.json", false),
            ("/Users/me/.claude/projects/-Users-me-site/0b9c.jsonl", false),
            ("/Users/me/.claude/settings.json", false),
            ("/Users/me/projects/site/memory/a.md", false),
        ] {
            assert_eq!(need("Write", &json!({ "file_path": path })) == Need::Look, is_its_own, "{path}");
        }
    }

    /// Tried with Claude Code 2.1.332 on 2026-12-25, with a model that only pretends: nothing of the folder runs then, and CLAUDE.md is
    /// read as ever. Without the hook it takes up changed settings in the middle of an answer.
    #[test]
    fn what_a_folder_brings_stays_out_until_somebody_has_said_yes() {
        let of = |trust: Trust| claude().arguments(&Launch { trust, ..launch(None, Mode::Ask) }).join(" ");
        let open = of(Trust::default());
        let hook = r#"--settings {"hooks":{"ConfigChange":[{"matcher":"project_settings|local_settings","hooks":[{"type":"command","command":"exit 2"}]}]}}"#;
        assert!(open.contains(hook) && !open.contains("--setting-sources") && !open.contains("--add-dir"), "{open}");
        let closed = Trust { is_closed: true, ..Trust::default() };
        let said = of(closed.clone());
        assert!(said.contains("--setting-sources user --add-dir /p") && !said.contains("--settings {"), "{said}");
        assert!(!said.contains("strict"), "the servers of the person stay: {said}");
        let said = of(Trust { keeps_own: true, rules: Some("Be kind.".into()), ..closed.clone() });
        assert!(said.contains("--setting-sources user,local --add-dir /p --append-system-prompt Be kind."), "{said}");
        // Beside a line that it must not cross, all of it goes into one.
        let fence = Fence { is_there: true, ..Fence::default() };
        let both = |trust| claude().arguments(&Launch { trust, fence, ..launch(None, Mode::Full) });
        for (trust, has_hook) in [(Trust::default(), true), (closed, false)] {
            let all = both(trust);
            let settings: Vec<&String> = all.iter().filter(|word| word.starts_with('{')).collect();
            let [settings] = settings[..] else { panic!("{all:?}") };
            assert!(
                settings.contains(r#""ask":["Bash""#) && settings.contains("ConfigChange") == has_hook,
                "{settings}"
            );
        }
        let bare = claude().arguments(&Launch { is_bare: true, ..launch(None, Mode::Ask) }).join(" ");
        assert!(!bare.contains("--settings ") && bare.contains("--setting-sources  --tools"), "{bare}");
    }

    /// Recorded with 2.1.332: it asks only about a skill that runs something or brings rights, and names one that it has found in a
    /// folder further below only with the next message.
    #[test]
    fn a_skill_that_it_finds_on_its_way_is_no_matter_of_course() {
        let mut claude = claude().knowing(["below", "app:below"].map(String::from).into());
        let begins = |skills: Value| json!({"type":"system","subtype":"init","session_id":"s","skills":skills,"slash_commands":["deploy"],"capabilities":[]});
        let ask = |skill: &str| json!({"type":"control_request","request_id":skill,"request":{"subtype":"can_use_tool","tool_name":"Skill","input":{"skill":skill}}});
        let needs = |claude: &mut Claude, skill: &str| {
            let out = read(claude, &[ask(skill)]).out;
            out.into_iter().find_map(|out| if let Out::Ask { need, .. } = out { Some(need) } else { None }).unwrap()
        };
        assert_eq!(needs(&mut claude, "any"), Need::Look, "an older one that names none");
        read(&mut claude, &[begins(json!(["mine", "of:plugin"]))]);
        for known in ["mine", "of:plugin", "deploy", "/deploy", "below", "app:below"] {
            assert_eq!(needs(&mut claude, known), Need::Look, "{known}");
        }
        assert_eq!(needs(&mut claude, "strange"), Need::Other);
        read(&mut claude, &[begins(json!(["mine", "strange"]))]);
        assert_eq!(needs(&mut claude, "strange"), Need::Other, "to be found is not to be known");
    }

    /// Recorded with Claude Code 2.1.332 on 2026-12-25: without such a rule a push goes past us when the person has allowed it there.
    #[test]
    fn within_boundaries_it_asks_about_everything_and_hears_why_not() {
        let fence = Fence { is_there: true, ..Fence::default() };
        let of = |mode, fence| claude().arguments(&Launch { fence, ..launch(None, mode) }).join(" ");
        assert!(of(Mode::Full, fence).contains(r#""permissions":{"ask":["Bash","#));
        for (mode, fence) in [(Mode::Full, Fence::default()), (Mode::Ask, fence), (Mode::Program, fence)] {
            assert!(!of(mode, fence).contains("permissions\""), "{mode:?}");
        }
        let mut claude = claude();
        let ask = json!({"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash",
            "display_name":"Bash","input":{"command":"git push origin main","description":"x"},"tool_use_id":"toolu_0003",
            "decision_reason_type":"rule","decision_reason_rule_source":"flagSettings"}});
        read(&mut claude, &[ask]);
        let mut io = Io::default();
        claude.refuse("r1", "This is beyond the boundaries", &mut io);
        claude.refuse("r1", "Again", &mut io);
        assert_eq!(io.write.len(), 1);
        assert_eq!(
            io.write[0]["response"]["response"],
            json!({"behavior":"deny","message":"This is beyond the boundaries"}),
            "nobody says that this was the person"
        );
    }

    /// The question is as its hook got it from 2.1.332 on 2026-12-25, after a `cd` in the command before it.
    #[test]
    fn what_it_is_about_to_do_is_told_at_the_gate_and_one_yes_counts_for_both_questions() {
        let (mut claude, mut io) = (claude(), Io::default());
        let about = |tool: &str, input: Value, call: &str| {
            json!({"session_id":"s","prompt_id":"p","transcript_path":"/t","cwd":"/p/sub","permission_mode":"default",
                "hook_event_name":"PreToolUse","tool_name":tool,"tool_input":input,"tool_use_id":call})
        };
        let push = json!({ "command": "git push origin main", "description": "x" });
        let asks = |call: &str| json!({"type":"control_request","request_id":call,"request":{"subtype":"can_use_tool","tool_name":"Bash","input":push,"tool_use_id":call}});
        claude.before("before-1".into(), &about("Bash", push.clone(), "toolu_1"), &mut io);
        let need = Need::Command("git push origin main".into(), Some("/p/sub".into()));
        assert!(matches!(&io.out[..], [Out::Before { need: told, .. }] if *told == need), "{:?}", io.out);
        claude.answer("before-1", true, None, &Answers::new(), &mut io);
        claude.read(&asks("toolu_1"), &mut io);
        assert_eq!((io.gate.pop(), io.out.len()), (Some(("before-1".into(), None)), 1), "nobody is asked twice");
        assert_eq!(io.write.pop().unwrap()["response"]["response"], json!({"behavior":"allow","updatedInput":push}));
        // That nothing speaks against it is no yes.
        claude.before("before-2".into(), &about("Bash", push.clone(), "toolu_2"), &mut io);
        claude.pass("before-2", &mut io);
        claude.read(&asks("toolu_2"), &mut io);
        assert!(matches!(io.out.last(), Some(Out::Ask { .. })));

        for (name, heard) in [("before-3", "Beyond the line"), ("before-4", "The person said no: later")] {
            claude.before(name.into(), &about("Read", json!({ "file_path": "/p/.env" }), name), &mut io);
            assert!(matches!(io.out.last(), Some(Out::Before { need, .. }) if *need == Need::Read("/p/.env".into())));
            match name {
                "before-3" => claude.refuse(name, heard, &mut io),
                _ => claude.answer(name, false, Some(" later "), &Answers::new(), &mut io),
            }
            let said: Value = serde_json::from_str(&io.gate.pop().unwrap().1.unwrap()).unwrap();
            let said = &said["hookSpecificOutput"];
            assert_eq!(
                (&said["permissionDecision"], &said["permissionDecisionReason"]),
                (&json!("deny"), &json!(heard))
            );
        }
        // With the end of the answer nobody waits for anything any more, and no yes goes on.
        claude.before("before-5".into(), &about("Bash", push.clone(), "toolu_5"), &mut io);
        claude.read(&json!({"type":"result","subtype":"success","is_error":false,"result":"ok"}), &mut io);
        assert!(io.out.contains(&Out::AskGone("before-5".into())));
        claude.read(&asks("toolu_1"), &mut io);
        assert!(matches!(io.out.last(), Some(Out::Ask { .. })));
    }

    #[test]
    fn what_it_has_to_ask_about_reaches_it_while_it_works() {
        let (mut claude, mut io) = (claude(), Io::default());
        claude.fence(&mut io);
        let sent = &io.write[0]["request"];
        assert_eq!(
            (&sent["subtype"], &sent["settings"]["permissions"]["ask"][0]),
            (&json!("apply_flag_settings"), &json!("Bash"))
        );
        let id = &io.write[0]["request_id"];
        let answer =
            json!({"type":"control_response","response":{"subtype":"error","request_id":id,"error":"Unknown request"}});
        claude.read(&answer, &mut io);
        assert_eq!(io.out, [], "the chat has nothing to hear of it");
    }

    #[test]
    fn a_shorter_conversation_and_the_next_words_are_told() {
        // Recorded with Claude Code 2.1.332 on 2026-12-24.
        for (trigger, words) in [("manual", "Разговор сжат"), ("auto", "стал длинным")] {
            let said = json!({ "type": "system", "subtype": "compact_boundary", "compact_metadata": { "trigger": trigger, "pre_tokens": 30552 } });
            assert!(
                matches!(&read(&mut claude(), &[said]).out[..], [Out::Note(note)] if note.contains(words)),
                "{trigger}"
            );
        }
        let said = json!({ "type": "prompt_suggestion", "suggestion": "закоммить index.js", "session_id": "s" });
        assert!(
            matches!(&read(&mut claude(), &[said]).out[..], [Out::Suggest(words)] if words == "закоммить index.js")
        );
        let nothing = json!({ "type": "prompt_suggestion", "suggestion": " " });
        assert!(read(&mut claude(), &[nothing]).out.is_empty());
    }
}
