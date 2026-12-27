//! Google's subscriptions through Antigravity's `agy`, the official program. `agy acp` speaks the Agent Client
//! Protocol: JSON-RPC, one message per line.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use serde_json::{Value, json};

use crate::agent::{Io, Launch, Message, Out, Picture, Protocol};
use crate::mind::Mind;
use crate::model::{Answers, Mode, TurnStatus};
use crate::risk::Need;
use crate::tools;
use crate::{say, word};

pub struct Antigravity {
    folder: PathBuf,
    mind: Mind,
    mode: Mode,
    old_session: Option<String>,
    /// With a copy of the conversation, not with the one itself.
    copies: bool,
    /// The last message that the copy has.
    place: Option<String>,
    /// The last message of this answer.
    last: Option<String>,
    next: u64,
    waiting: HashMap<u64, Request>,
    session: Option<String>,
    held: Vec<Message>,
    /// The message that is being written.
    writing: Option<String>,
    tools: HashSet<String>,
    asks: HashMap<String, (Value, Value)>,
    stopping: bool,
    /// The conversation is open and the mode is the one that was asked for.
    ready: bool,
    /// Messages that it has not finished with, by the request. Those with a name were said into its answer.
    turns: Vec<(u64, Option<String>)>,
    /// Taken in, and read as soon as the action that runs is over.
    taken: Vec<String>,
    /// Said into its answer before the conversation was open.
    early: Vec<(String, Message)>,
}

#[derive(Clone, Copy)]
enum Request {
    Hello,
    Open,
    Mode,
    ModeNow,
    Model,
    /// The same between two messages. The next one waits for its answer.
    ModelNow,
    Turn,
}

pub fn hello() -> Value {
    json!({
        "protocolVersion": 1,
        "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false },
        "clientInfo": { "name": "gorynych", "version": env!("CARGO_PKG_VERSION") }
    })
}

/// How the program calls the scale in its own settings of a conversation.
const LEVEL: &str = "thought_level";

/// `None` leaves it to the settings of the program.
fn name_of(mode: Mode) -> Option<&'static str> {
    match mode {
        Mode::Program => None,
        // It asks, and the core answers by our own rules or always yes: see `claude.rs`.
        Mode::Ask | Mode::Edits | Mode::Auto | Mode::Full => Some("default"),
        Mode::Plan => Some("plan"),
    }
}

impl Antigravity {
    pub fn new(launch: &Launch) -> Self {
        Self {
            folder: launch.folder.clone(),
            mind: launch.mind.clone(),
            mode: launch.mode,
            old_session: launch.session.clone(),
            copies: launch.copies,
            place: launch.place.clone(),
            last: None,
            next: 0,
            waiting: HashMap::new(),
            session: None,
            held: Vec::new(),
            writing: None,
            tools: HashSet::new(),
            asks: HashMap::new(),
            stopping: false,
            ready: false,
            turns: Vec::new(),
            taken: Vec::new(),
            early: Vec::new(),
        }
    }

    fn prompt(&mut self, session: &str, Message { text, pictures }: Message, name: Option<String>, io: &mut Io) {
        let picture = |Picture { media, data, .. }| json!({ "type": "image", "mimeType": media, "data": data });
        let mut prompt: Vec<Value> = pictures.into_iter().map(picture).collect();
        prompt.push(json!({ "type": "text", "text": text }));
        self.call("session/prompt", json!({ "sessionId": session, "prompt": prompt }), Request::Turn, io);
        self.turns.push((self.next, name));
    }

    /// Between two actions it reads what it was given.
    fn read_what_came(&mut self, io: &mut Io) {
        for name in std::mem::take(&mut self.taken) {
            self.end_text(io);
            io.out.push(Out::Taken(name));
        }
    }

    /// A message was given into a running answer, and with that the request before it is answered at once, while the work goes
    /// on under the new one. Recorded with 1.6.4. True when this is no end of the answer.
    fn only_hands_over(&mut self, id: u64, has_failed: bool, io: &mut Io) -> bool {
        let Some(place) = self.turns.iter().position(|(turn, _)| *turn == id) else { return false };
        let (_, name) = self.turns.remove(place);
        if let Some((_, next)) = self.turns.get_mut(place) {
            self.taken.extend(next.take());
            if self.tools.is_empty() {
                self.read_what_came(io);
            }
            return true;
        }
        // It did not take it, and goes on with what it had.
        if let Some(name) = name.filter(|_| has_failed && !self.turns.is_empty()) {
            io.out.push(Out::NotTaken { name, refused: true });
            return true;
        }
        false
    }

    fn call(&mut self, method: &str, params: Value, what: Request, io: &mut Io) {
        self.next += 1;
        self.waiting.insert(self.next, what);
        io.write.push(json!({ "jsonrpc": "2.0", "id": self.next, "method": method, "params": params }));
    }

    fn end_text(&mut self, io: &mut Io) {
        if self.writing.take().is_some() {
            io.out.push(Out::TextEnd);
        }
    }

    fn opened(&mut self, session: String, io: &mut Io) {
        io.out.push(Out::Session(session.clone()));
        let mode = name_of(self.mode);
        self.session = Some(session.clone());
        self.take_mind(&session, Request::Model, io);
        match mode {
            // Nothing is said before the answer: in another mode it could do more than the person allows.
            Some(mode) => {
                self.call("session/set_mode", json!({ "sessionId": session, "modeId": mode }), Request::Mode, io)
            }
            None => self.begin(io),
        }
    }

    /// Every level is a model of its own there, by the name of the model with the level behind it. Without a model only the level is changed.
    fn take_mind(&mut self, session: &str, what: Request, io: &mut Io) {
        match std::mem::take(&mut self.mind) {
            Mind { model: Some(model), effort } => {
                let model = effort.map_or(model.clone(), |effort| format!("{model}-{effort}"));
                self.call("session/set_model", json!({ "sessionId": session, "modelId": model }), what, io);
            }
            Mind { model: None, effort: Some(effort) } => {
                let params = json!({ "sessionId": session, "configId": LEVEL, "value": effort });
                self.call("session/set_config_option", params, what, io);
            }
            Mind { model: None, effort: None } => {}
        }
    }

    /// It says so with every conversation that it opens, and whenever it is another one.
    fn works_with(options: &Value, io: &mut Io) {
        let now = |id: &str| {
            let of = |option: &&Value| option["id"] == id;
            let option = options.as_array().into_iter().flatten().find(of);
            option.and_then(|option| option["currentValue"].as_str()).map(str::to_owned)
        };
        if let Some(model) = now("model") {
            io.out.push(Out::Works(Mind { model: Some(model), effort: now(LEVEL) }));
        }
    }

    fn begin(&mut self, io: &mut Io) {
        self.ready = true;
        if std::mem::take(&mut self.stopping) {
            self.held.clear();
            for (name, _) in std::mem::take(&mut self.early) {
                io.out.push(Out::NotTaken { name, refused: false });
            }
            io.out.push(Out::Turn(TurnStatus::Stopped, None));
        }
        for message in std::mem::take(&mut self.held) {
            self.say(message, io);
        }
        for (name, message) in std::mem::take(&mut self.early) {
            self.add(name, message, io);
        }
    }

    fn answered(&mut self, message: &Value, io: &mut Io) {
        let Some((id, what)) = message["id"].as_u64().and_then(|id| Some((id, self.waiting.remove(&id)?))) else {
            return;
        };
        let error = message["error"]["message"].as_str();
        if matches!(what, Request::Turn) {
            if self.only_hands_over(id, error.is_some(), io) {
                return;
            }
            self.read_what_came(io);
        }
        match (what, error) {
            (Request::Hello, None) => {
                let mut params = json!({ "cwd": self.folder, "mcpServers": [] });
                match &self.old_session {
                    // Resuming does not repeat what was said, unlike loading.
                    Some(session) => {
                        params["sessionId"] = json!(session);
                        if let Some(place) = &self.place {
                            // Exactly in this shape: under any other name it is passed over, and the copy has everything.
                            params["_meta"] = json!({ "jetbrains": { "air": { "fork": { "messageId": place } } } });
                        }
                        let method = if self.copies { "session/fork" } else { "session/resume" };
                        self.call(method, params, Request::Open, io);
                    }
                    None => self.call("session/new", params, Request::Open, io),
                }
            }
            (Request::Open, None) => {
                let session = message["result"]["sessionId"].as_str().map(str::to_owned).or(self.old_session.clone());
                if self.mind == Mind::default() {
                    Self::works_with(&message["result"]["configOptions"], io);
                }
                if let Some(session) = session {
                    self.opened(session, io);
                }
            }
            (Request::Open, Some(_)) if self.old_session.is_some() && message["error"]["code"] != -32000 => {
                io.out.push(Out::SessionLost);
            }
            (Request::Turn, None) => {
                self.end_text(io);
                io.out.extend(self.last.take().map(Out::Place));
                for id in self.asks.drain().map(|(id, _)| id) {
                    io.out.push(Out::AskGone(id));
                }
                io.out.push(match message["result"]["stopReason"].as_str() {
                    Some("cancelled") => Out::Turn(TurnStatus::Stopped, None),
                    Some("refusal") => Out::Turn(
                        TurnStatus::Failed,
                        Some(word!("Модель отказалась отвечать", "The model refused to answer").into()),
                    ),
                    Some("max_tokens" | "max_turn_requests") => Out::Turn(
                        TurnStatus::Failed,
                        Some(word!("Ответ упёрся в предел длины", "The answer hit the limit of its length").into()),
                    ),
                    _ => Out::Turn(TurnStatus::Done, None),
                });
            }
            (Request::Hello | Request::Open, Some(said)) => io.out.push(Out::Gone(Some(said.to_owned()))),
            (Request::Mode, None) => self.begin(io),
            (Request::Mode, Some(said)) => {
                io.out.push(Out::Gone(Some(say!(
                    "Antigravity не принял выбранный режим. {said}",
                    "Antigravity did not accept the chosen mode. {said}"
                ))));
            }
            (what @ (Request::Model | Request::ModelNow), Some(said)) => {
                io.out.push(Out::Note(say!(
                    "Antigravity не принял выбранную модель и отвечает своей. {said}",
                    "Antigravity did not accept the chosen model and answers with its own. {said}"
                )));
                if matches!(what, Request::ModelNow) {
                    self.begin(io);
                }
            }
            (Request::ModelNow, None) => self.begin(io),
            (Request::ModeNow, Some(said)) => {
                io.out.push(Out::ModeRefused(say!(
                    "Antigravity не принял этот режим. {said}",
                    "Antigravity did not accept this mode. {said}"
                )));
            }
            (Request::Model | Request::ModeNow, None) => {}
            (Request::Turn, Some(said)) => {
                self.end_text(io);
                io.out.extend(self.last.take().map(Out::Place));
                let more = message["error"]["data"].as_str().or(message["error"]["data"]["message"].as_str());
                let said = more.map_or_else(|| said.to_owned(), |more| format!("{said}: {more}"));
                io.out.push(Out::Turn(TurnStatus::Failed, Some(said)));
            }
        }
    }

    fn update(&mut self, update: &Value, io: &mut Io) {
        // It is no part of an answer, and comes between two of them as well.
        if update["sessionUpdate"] == "config_option_update" {
            return Self::works_with(&update["configOptions"], io);
        }
        let before = io.out.len();
        self.hear(update, io);
        // Nothing is asked of it at the moment, so nobody will say when this is over. It was not seen from it yet, but whoever is at work for
        // ever cannot be spoken to any more.
        if io.out.len() > before && self.ready && self.turns.is_empty() && self.tools.is_empty() {
            self.end_text(io);
            io.out.push(Out::Turn(TurnStatus::Done, None));
        }
    }

    fn hear(&mut self, update: &Value, io: &mut Io) {
        match update["sessionUpdate"].as_str() {
            Some("agent_message_chunk") if update["content"]["type"] == "text" => {
                let message = update["messageId"].as_str().unwrap_or_default().to_owned();
                self.read_what_came(io);
                // Versions before 1.5.28 have other names here, and cannot go back to them.
                if message.starts_with("step-") {
                    self.last = Some(message.clone());
                }
                if self.writing.as_ref().is_some_and(|writing| *writing != message) {
                    self.end_text(io);
                }
                self.writing = Some(message);
                io.out.push(Out::Text(update["content"]["text"].as_str().unwrap_or_default().to_owned()));
            }
            Some("tool_call" | "tool_call_update") => self.tool(update, io),
            _ => {}
        }
    }

    fn tool(&mut self, update: &Value, io: &mut Io) {
        let id = update["toolCallId"].as_str().unwrap_or_default().to_owned();
        if update["title"].is_string() && self.tools.insert(id.clone()) {
            self.end_text(io);
            let (name, title) = self.describe(update);
            let whole = whole_command(update, &title);
            io.out.push(Out::ToolStart { id: id.clone(), name, title, about: None, whole });
        }
        let failed = update["status"] == "failed";
        if (failed || update["status"] == "completed") && self.tools.remove(&id) {
            let raw = &update["rawOutput"];
            let output = raw["output"].as_str().or(raw["error"].as_str()).map(str::to_owned);
            let detail = output.or_else(|| changes(update)).as_deref().and_then(tools::detail);
            let failed = failed || raw["exit_code"].as_i64().is_some_and(|code| code != 0);
            io.out.push(Out::ToolEnd { id, detail, failed });
            if self.tools.is_empty() {
                self.read_what_came(io);
            }
        }
    }

    fn describe(&self, call: &Value) -> (String, String) {
        describe(call, &self.folder)
    }

    fn asked(&mut self, message: &Value, io: &mut Io) {
        if message["method"] != "session/request_permission" {
            io.write.push(json!({ "jsonrpc": "2.0", "id": message["id"], "error": { "code": -32601, "message": "not supported" } }));
            return;
        }
        self.end_text(io);
        let call = &message["params"]["toolCall"];
        let (tool, title) = self.describe(call);
        let command = call["rawInput"]["CommandLine"].as_str().map(str::to_owned);
        let detail = command.or_else(|| changes(call));
        let detail = detail.unwrap_or_else(|| serde_json::to_string_pretty(&call["rawInput"]).unwrap_or_default());
        let id = message["id"].to_string();
        self.asks.insert(id.clone(), (message["id"].clone(), message["params"]["options"].clone()));
        io.out.push(Out::Ask { id, tool, title, detail, questions: None, need: need(call) });
    }
}

/// What an action is called, and what it is about.
pub(crate) fn describe(call: &Value, folder: &std::path::Path) -> (String, String) {
    let name = match call["kind"].as_str() {
        Some("execute") => word!("Команда", "Command"),
        Some("read") => word!("Чтение", "Read"),
        Some("edit") => word!("Правка", "Edit"),
        Some("delete") => word!("Удаление", "Delete"),
        Some("move") => word!("Перенос", "Move"),
        Some("search") => word!("Поиск", "Search"),
        Some("fetch") => word!("Страница", "Page"),
        _ => word!("Инструмент", "Tool"),
    };
    let path = call["locations"][0]["path"].as_str().map(|path| tools::short_path(path, folder));
    let title = path.unwrap_or_else(|| call["title"].as_str().unwrap_or_default().to_owned());
    (name.to_owned(), tools::title(&title))
}

/// All of a command, when its title is only the beginning.
pub(crate) fn whole_command(call: &Value, title: &str) -> Option<String> {
    let said = call["title"].as_str().filter(|_| call["kind"] == "execute");
    tools::whole(call["rawInput"]["CommandLine"].as_str().or(said)?, title)
}

fn need(call: &Value) -> Need {
    let command = call["rawInput"]["CommandLine"].as_str();
    match (call["kind"].as_str(), command) {
        (_, Some(command)) => Need::Command(command.to_owned(), None),
        (Some("edit" | "delete" | "move"), None) => {
            let places = call["locations"].as_array().into_iter().flatten().filter_map(|place| place["path"].as_str());
            Need::Edit(places.map(str::to_owned).collect())
        }
        (Some("read"), None) if call["locations"][0]["path"].is_string() => {
            Need::Read(call["locations"][0]["path"].as_str().unwrap_or_default().to_owned())
        }
        (Some("fetch"), None) => Need::Web,
        (Some("read" | "search" | "think"), None) => Need::Look,
        _ => Need::Other,
    }
}

/// A change of a file as the person can read it.
fn changes(call: &Value) -> Option<String> {
    let parts = call["content"].as_array()?.iter().filter(|part| part["type"] == "diff");
    let parts = parts.map(|part| {
        let text = |key: &str| part[key].as_str().unwrap_or_default();
        format!("{}\n\n{}", text("path"), tools::change(text("oldText"), text("newText")))
    });
    let parts: Vec<String> = parts.collect();
    (!parts.is_empty()).then(|| parts.join("\n\n"))
}

impl Protocol for Antigravity {
    fn arguments(&self, _launch: &Launch) -> Vec<String> {
        vec!["acp".into()]
    }

    fn hello(&mut self, _launch: &Launch, io: &mut Io) {
        self.call("initialize", hello(), Request::Hello, io);
    }

    fn read(&mut self, message: &Value, io: &mut Io) {
        match message["method"].as_str() {
            Some(_) if !message["id"].is_null() => self.asked(message, io),
            // What comes before the conversation is open belongs to no answer.
            Some("session/update") if self.session.is_some() => self.update(&message["params"]["update"], io),
            Some(_) => {}
            None => self.answered(message, io),
        }
    }

    fn say(&mut self, message: Message, io: &mut Io) {
        match self.session.clone().filter(|_| self.ready) {
            Some(session) => self.prompt(&session, message, None, io),
            None => self.held.push(message),
        }
    }

    fn add(&mut self, name: String, message: Message, io: &mut Io) {
        match self.session.clone().filter(|_| self.ready) {
            Some(session) => self.prompt(&session, message, Some(name), io),
            None => self.early.push((name, message)),
        }
    }

    fn mode(&mut self, mode: Mode, io: &mut Io) {
        self.mode = mode;
        // Not open yet: it opens with the new one.
        let Some(session) = self.session.clone().filter(|_| self.ready) else { return };
        let params = json!({ "sessionId": session, "modeId": name_of(mode) });
        self.call("session/set_mode", params, Request::ModeNow, io);
    }

    fn think(&mut self, mind: Mind, io: &mut Io) {
        // Not open yet: it opens with the new one.
        let was_ready = std::mem::take(&mut self.ready);
        self.mind =
            Mind { model: mind.model.or(self.mind.model.take()), effort: mind.effort.or(self.mind.effort.take()) };
        if let Some(session) = self.session.clone().filter(|_| was_ready) {
            self.take_mind(&session, Request::ModelNow, io);
        }
    }

    fn stop(&mut self, io: &mut Io) {
        // The protocol wants every open ask answered before the turn is called off.
        for (_, (id, _)) in self.asks.drain() {
            io.write.push(json!({ "jsonrpc": "2.0", "id": id, "result": { "outcome": { "outcome": "cancelled" } } }));
        }
        if let Some(session) = self.session.as_ref().filter(|_| self.ready) {
            let params = json!({ "sessionId": session });
            io.write.push(json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": params }));
        } else {
            self.stopping = true;
        }
    }

    fn answer(&mut self, id: &str, allow: bool, _note: Option<&str>, _answers: &Answers, io: &mut Io) {
        let Some((id, options)) = self.asks.remove(id) else { return };
        let wanted = if allow { "allow_once" } else { "reject_once" };
        let option = options.as_array().into_iter().flatten().find(|option| option["kind"] == wanted);
        let outcome = match option {
            Some(option) => json!({ "outcome": "selected", "optionId": option["optionId"] }),
            None => json!({ "outcome": "cancelled" }),
        };
        io.write.push(json!({ "jsonrpc": "2.0", "id": id, "result": { "outcome": outcome } }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::Provider;

    fn launch(session: Option<&str>) -> Launch {
        Launch {
            provider: Provider::Antigravity,
            run: tokio::process::Command::new("agy"),
            folder: "/p".into(),
            mind: Mind { model: Some("gemini-helium".into()), effort: Some("low".into()) },
            mode: Mode::Edits,
            fence: Default::default(),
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

    fn open() -> (Antigravity, Io) {
        let mut agent = Antigravity::new(&launch(None));
        let mut io = Io::default();
        agent.hello(&launch(None), &mut io);
        agent.read(&json!({"id":1,"result":{"protocolVersion":1}}), &mut io);
        agent.read(&json!({"id":2,"result":{"sessionId":"s","models":{}}}), &mut io);
        agent.say("до режима".to_owned().into(), &mut io);
        assert!(!io.write.iter().any(|sent| sent["method"] == "session/prompt"), "said before the mode was there");
        agent.held.clear();
        agent.read(&json!({"id":3,"result":{}}), &mut io);
        agent.read(&json!({"id":4,"result":{}}), &mut io);
        (agent, io)
    }

    fn update(update: Value) -> Value {
        json!({"method":"session/update","params":{"sessionId":"s","update":update}})
    }

    // The shapes below were recorded with agy 1.6.3 on 2026-12-23.
    fn command(status: &str) -> Value {
        json!({"sessionUpdate":"tool_call_update","toolCallId":"c","kind":"execute","status":status,
            "title":"echo привет > b.txt","rawInput":{"CommandLine":"echo привет > b.txt"},
            "rawOutput":{"output":"Command exited with code 0.\n","exit_code":0}})
    }

    #[test]
    fn a_conversation_opens_with_its_mode_and_model() {
        let (_, io) = open();
        let methods: Vec<&str> = io.write.iter().filter_map(|sent| sent["method"].as_str()).collect();
        assert_eq!(methods, ["initialize", "session/new", "session/set_model", "session/set_mode"]);
        assert_eq!(io.write[3]["params"]["modeId"], "default");
        assert_eq!(io.out, [Out::Session("s".into())]);
    }

    /// Recorded with agy 1.6.4 on 2026-12-27: every level is a model of its own by name, and two settings of a conversation when it tells of them.
    #[test]
    fn a_model_and_its_level_are_said_together_and_the_next_message_waits_for_the_answer() {
        let options = |model: &str, level: &str| {
            json!([{"id":"model","name":"Model","category":"model","type":"select","currentValue":model,"options":[]},
                {"id":"thought_level","name":"Thinking Level","category":"thought_level","type":"select","currentValue":level,"options":[]}])
        };
        let works =
            |model: &str, level: &str| Out::Works(Mind { model: Some(model.into()), effort: Some(level.into()) });
        let (mut agent, mut io) = open();
        assert_eq!(io.write[2]["params"]["modelId"], "gemini-helium-low");
        agent.read(
            &update(json!({"sessionUpdate":"config_option_update","configOptions":options("gemini-helium", "low")})),
            &mut io,
        );
        assert_eq!(io.out.last(), Some(&works("gemini-helium", "low")));

        // Only the level: the model stays as it is, whichever that is.
        io.write.clear();
        agent.think(Mind { model: None, effort: Some("xhigh".into()) }, &mut io);
        agent.say("давай".to_owned().into(), &mut io);
        let [asked] = &io.write[..] else { panic!("{:?}", io.write) };
        assert_eq!(asked["params"], json!({"sessionId":"s","configId":"thought_level","value":"xhigh"}));
        agent.read(&json!({"id":asked["id"],"result":{"configOptions":options("gemini-helium", "xhigh")}}), &mut io);
        assert_eq!(io.write[1]["method"], "session/prompt");
        let done = json!({"id":io.write[1]["id"],"result":{"stopReason":"end_turn"}});
        agent.read(&done, &mut io);

        // One that it does not have. The message is not lost for that.
        io.write.clear();
        agent.think(Mind { model: Some("claude-sonnet-5-5".into()), effort: Some("xhigh".into()) }, &mut io);
        agent.say("ещё".to_owned().into(), &mut io);
        let said = "Unknown model ID: claude-sonnet-5-5-xhigh";
        agent.read(&json!({"id":io.write[0]["id"],"error":{"code":-32602,"message":said}}), &mut io);
        assert!(matches!(io.out.last(), Some(Out::Note(note)) if note.contains(said)));
        assert_eq!(io.write[1]["method"], "session/prompt");

        // Nobody has said anything, and it tells what it takes by itself.
        let to = Launch { mind: Mind::default(), ..launch(None) };
        let (mut agent, mut io) = (Antigravity::new(&to), Io::default());
        agent.hello(&to, &mut io);
        agent.read(&json!({"id":1,"result":{}}), &mut io);
        agent.read(
            &json!({"id":2,"result":{"sessionId":"s","configOptions":options("gemini-4-neon", "high")}}),
            &mut io,
        );
        assert_eq!(io.out[0], works("gemini-4-neon", "high"));
    }

    #[test]
    fn text_and_a_command_come_in_their_order() {
        let (mut agent, _) = open();
        let mut io = Io::default();
        let chunk = |id: &str, text: &str| {
            update(json!({"sessionUpdate":"agent_message_chunk","messageId":id,"content":{"type":"text","text":text}}))
        };
        agent.say("давай".to_owned().into(), &mut io);
        for message in [
            chunk("a", "Сей"),
            chunk("a", "час"),
            update(command("in_progress")),
            update(command("pending")),
            update(command("completed")),
            chunk("b", "готово"),
        ] {
            agent.read(&message, &mut io);
        }
        agent.read(&json!({"id":5,"result":{"stopReason":"end_turn"}}), &mut io);
        assert_eq!(
            io.out,
            [
                Out::Text("Сей".into()),
                Out::Text("час".into()),
                Out::TextEnd,
                Out::ToolStart {
                    id: "c".into(),
                    name: "Команда".into(),
                    title: "echo привет > b.txt".into(),
                    about: None,
                    whole: None
                },
                Out::ToolEnd { id: "c".into(), detail: Some("Command exited with code 0.".into()), failed: false },
                Out::Text("готово".into()),
                Out::TextEnd,
                Out::Turn(TurnStatus::Done, None),
            ]
        );
    }

    /// Played, not recorded: words that come after the end of an answer.
    #[test]
    fn what_comes_when_nothing_was_asked_ends_by_itself() {
        let (mut agent, _) = open();
        let mut io = Io::default();
        agent.say("давай".to_owned().into(), &mut io);
        agent.read(&json!({"id":5,"result":{"stopReason":"end_turn"}}), &mut io);
        io.out.clear();
        let chunk =
            json!({"sessionUpdate":"agent_message_chunk","messageId":"a","content":{"type":"text","text":"Ещё одно"}});
        agent.read(&update(chunk), &mut io);
        assert_eq!(io.out, [Out::Text("Ещё одно".into()), Out::TextEnd, Out::Turn(TurnStatus::Done, None)]);
        io.out.clear();
        agent.read(&update(command("in_progress")), &mut io);
        assert!(!io.out.contains(&Out::Turn(TurnStatus::Done, None)), "an action is still under way");
        agent.read(&update(command("completed")), &mut io);
        assert_eq!(io.out.last(), Some(&Out::Turn(TurnStatus::Done, None)));
        io.out.clear();
        agent.read(&update(json!({"sessionUpdate":"usage_update"})), &mut io);
        assert_eq!(io.out, [], "that is no answer");
    }

    // The next two were recorded with agy 1.6.4 on 2026-12-24.
    fn given() -> (Antigravity, Io) {
        let (mut agent, _) = open();
        let mut io = Io::default();
        agent.say("раз".to_owned().into(), &mut io);
        agent.read(&update(command("in_progress")), &mut io);
        agent.add("two".into(), "два".to_owned().into(), &mut io);
        assert_eq!((&io.write[1]["id"], &io.write[1]["method"]), (&json!(6), &json!("session/prompt")));
        io.out.clear();
        (agent, io)
    }

    #[test]
    fn a_message_in_the_middle_takes_the_answer_over_and_is_read_after_the_action_that_runs() {
        let (mut agent, mut io) = given();
        agent.read(&json!({"id":5,"result":{"stopReason":"end_turn"}}), &mut io);
        assert_eq!(io.out, [], "the first request is over, and the answer is not");
        agent.read(&update(command("completed")), &mut io);
        assert!(matches!(io.out[..], [Out::ToolEnd { .. }, Out::Taken(ref name)] if name == "two"), "{:?}", io.out);
        agent.read(&json!({"id":6,"result":{"stopReason":"end_turn"}}), &mut io);
        assert_eq!(io.out[2..], [Out::Turn(TurnStatus::Done, None)]);
    }

    #[test]
    fn a_message_that_it_does_not_take_leaves_the_answer_as_it_was() {
        let (mut agent, mut io) = given();
        agent.read(&json!({"id":6,"error":{"code":-32602,"message":"a turn is running"}}), &mut io);
        assert_eq!(io.out, [Out::NotTaken { name: "two".into(), refused: true }]);
        agent.read(&json!({"id":5,"result":{"stopReason":"end_turn"}}), &mut io);
        assert_eq!(io.out[1..], [Out::Turn(TurnStatus::Done, None)]);
    }

    #[test]
    fn a_permission_is_answered_with_the_option_the_program_offered() {
        let (mut agent, _) = open();
        let ask = json!({"id":77,"method":"session/request_permission","params":{"toolCall":command("pending"),
            "options":[{"optionId":"allow","kind":"allow_once"},{"optionId":"deny","kind":"reject_once"}]}});
        for (allow, option) in [(true, "allow"), (false, "deny")] {
            let mut io = Io::default();
            agent.read(&ask, &mut io);
            assert!(matches!(&io.out[0], Out::Ask { id, detail, .. } if id == "77" && detail == "echo привет > b.txt"));
            agent.answer("77", allow, None, &Answers::new(), &mut io);
            assert_eq!(
                io.write[0],
                json!({"jsonrpc":"2.0","id":77,"result":{"outcome":{"outcome":"selected","optionId":option}}})
            );
        }
    }

    #[test]
    fn a_stop_answers_what_was_asked_and_calls_the_turn_off() {
        let (mut agent, _) = open();
        let mut io = Io::default();
        agent.say("давай".to_owned().into(), &mut io);
        agent.read(&json!({"id":77,"method":"session/request_permission","params":{"toolCall":command("pending"),"options":[]}}), &mut io);
        io.write.clear();
        agent.stop(&mut io);
        assert_eq!(io.write[0]["result"]["outcome"]["outcome"], "cancelled");
        assert_eq!(io.write[1]["method"], "session/cancel");
        agent.read(&json!({"id":5,"result":{"stopReason":"cancelled"}}), &mut io);
        assert_eq!(io.out.last(), Some(&Out::Turn(TurnStatus::Stopped, None)));
    }

    /// The code is the one of the protocol.
    #[test]
    fn a_login_that_has_run_out_is_not_a_lost_conversation() {
        for (code, lost) in [(-32000, false), (-32603, true)] {
            let mut agent = Antigravity::new(&launch(Some("old")));
            let mut io = Io::default();
            agent.hello(&launch(Some("old")), &mut io);
            agent.read(&json!({"id":1,"result":{}}), &mut io);
            agent.read(&json!({"id":2,"error":{"code":code,"message":"Authentication required"}}), &mut io);
            assert_eq!(io.out.contains(&Out::SessionLost), lost, "{:?}", io.out);
        }
    }

    #[test]
    fn an_old_conversation_is_taken_up_without_repeating_it() {
        let mut agent = Antigravity::new(&launch(Some("old")));
        let mut io = Io::default();
        agent.hello(&launch(Some("old")), &mut io);
        agent.read(&json!({"id":1,"result":{}}), &mut io);
        assert_eq!(
            (io.write[1]["method"].as_str(), io.write[1]["params"]["sessionId"].as_str()),
            (Some("session/resume"), Some("old"))
        );
        agent.read(
            &update(json!({"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"старое"}})),
            &mut io,
        );
        agent.read(&json!({"id":2,"result":{}}), &mut io);
        assert_eq!(io.out, [Out::Session("old".into())]);
        let mut lost = Antigravity::new(&launch(Some("old")));
        let mut io = Io::default();
        lost.hello(&launch(Some("old")), &mut io);
        lost.read(&json!({"id":1,"result":{}}), &mut io);
        lost.read(&json!({"id":2,"error":{"code":-32603,"message":"session not found"}}), &mut io);
        assert_eq!(io.out, [Out::SessionLost]);
    }

    /// Recorded with agy 1.6.4 on 2026-12-24. The place has to be in exactly this shape: written as one name with dots it is
    /// passed over without a word, and the copy remembers everything.
    #[test]
    fn a_copy_begins_after_the_answer_the_person_has_gone_back_to() {
        let to = Launch { copies: true, place: Some("step-3".into()), ..launch(Some("old")) };
        let mut agent = Antigravity::new(&to);
        let mut io = Io::default();
        agent.hello(&to, &mut io);
        agent.read(&json!({"id":1,"result":{}}), &mut io);
        assert_eq!(io.write[1]["method"], "session/fork");
        assert_eq!(
            (&io.write[1]["params"]["sessionId"], &io.write[1]["params"]["_meta"]),
            (&json!("old"), &json!({"jetbrains":{"air":{"fork":{"messageId":"step-3"}}}}))
        );
        let said = "Failed to fork session old: invalid_argument: conversation old has no step 3 to fork at";
        agent.read(&json!({"id":2,"error":{"code":-32602,"message":said}}), &mut io);
        assert_eq!(io.out, [Out::SessionLost]);
    }

    #[test]
    fn the_end_of_an_answer_can_be_found_again() {
        let (mut agent, _) = open();
        let chunk = |id: &str| {
            update(json!({"sessionUpdate":"agent_message_chunk","messageId":id,"content":{"type":"text","text":"ok"}}))
        };
        let mut end = |ids: &[&str], request: u64| {
            let mut io = Io::default();
            agent.say("давай".to_owned().into(), &mut io);
            ids.iter().for_each(|id| agent.read(&chunk(id), &mut io));
            agent.read(&json!({"id":request,"result":{"stopReason":"end_turn"}}), &mut io);
            io.out.into_iter().find_map(|out| if let Out::Place(place) = out { Some(place) } else { None })
        };
        assert_eq!(end(&["step-1", "step-4"], 5).as_deref(), Some("step-4"));
        assert_eq!(end(&[], 6), None, "that of the answer before would be wrong");
        // The names of an older version lead nowhere.
        assert_eq!(end(&["0b6a2c1e"], 7), None);
    }

    #[test]
    fn a_change_of_a_file_is_shown_before_the_yes() {
        let call = json!({"content":[{"type":"diff","path":"/p/a.txt","oldText":"раз","newText":"два"}]});
        assert_eq!(changes(&call).unwrap(), "/p/a.txt\n\n- раз\n+ два");
    }
}
