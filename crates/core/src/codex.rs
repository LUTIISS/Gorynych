//! ChatGPT through Codex, the official program. `codex app-server` speaks JSON-RPC, one message per line.

use std::collections::HashMap;
use std::path::PathBuf;

use serde_json::{Value, json};

use crate::agent::{Io, Launch, Out, Protocol};
use crate::model::{Answers, Choice, LimitWindow, Mode, Question, TurnStatus};
use crate::tools;

pub struct Codex {
    folder: PathBuf,
    open: Value,
    resuming: bool,
    next: u64,
    waiting: HashMap<u64, Request>,
    thread: Option<String>,
    turn: Option<String>,
    /// Said before the conversation was open.
    held: Vec<String>,
    /// How much of a message has come in pieces.
    written: HashMap<String, usize>,
    asks: HashMap<String, (Value, String, Value)>,
    problem: Option<String>,
    stopping: bool,
}

#[derive(Clone, Copy)]
enum Request {
    Hello,
    Open,
    Turn,
    Other,
}

pub fn hello() -> Value {
    json!({
        "clientInfo": { "name": "shtab", "title": "Штаб", "version": env!("CARGO_PKG_VERSION") },
        "capabilities": { "experimentalApi": true }
    })
}

impl Codex {
    pub fn new(launch: &Launch) -> Self {
        let mut open = json!({ "cwd": launch.folder });
        if let Some(model) = &launch.model {
            open["model"] = json!(model);
        }
        let rights = match launch.mode {
            Mode::Program => None,
            Mode::Ask | Mode::Plan => Some(("on-request", "read-only")),
            Mode::Edits | Mode::Auto => Some(("on-request", "workspace-write")),
        };
        if let Some((approval, sandbox)) = rights {
            open["approvalPolicy"] = json!(approval);
            open["sandbox"] = json!(sandbox);
            // "Decides by itself": a model of Codex's own answers what it would ask.
            open["approvalsReviewer"] = json!(if launch.mode == Mode::Auto { "auto_review" } else { "user" });
        }
        if let Some(session) = &launch.session {
            open["threadId"] = json!(session);
        }
        Self {
            folder: launch.folder.clone(),
            open,
            resuming: launch.session.is_some(),
            next: 0,
            waiting: HashMap::new(),
            thread: None,
            turn: None,
            held: Vec::new(),
            written: HashMap::new(),
            asks: HashMap::new(),
            problem: None,
            stopping: false,
        }
    }

    fn call(&mut self, method: &str, params: Value, what: Request, io: &mut Io) {
        self.next += 1;
        self.waiting.insert(self.next, what);
        io.write.push(json!({ "jsonrpc": "2.0", "id": self.next, "method": method, "params": params }));
    }

    fn answered(&mut self, message: &Value, io: &mut Io) {
        let Some(what) = message["id"].as_u64().and_then(|id| self.waiting.remove(&id)) else { return };
        let error = message["error"]["message"].as_str();
        match (what, error) {
            (Request::Hello, None) => {
                io.write.push(json!({ "jsonrpc": "2.0", "method": "initialized" }));
                let method = if self.resuming { "thread/resume" } else { "thread/start" };
                self.call(method, self.open.clone(), Request::Open, io);
            }
            (Request::Open, None) => {
                self.thread = message["result"]["thread"]["id"].as_str().map(str::to_owned);
                io.out.extend(self.thread.clone().map(Out::Session));
                for text in std::mem::take(&mut self.held) {
                    self.say(&text, io);
                }
            }
            (Request::Open, Some(said)) if self.resuming && said.contains("no rollout found") => {
                io.out.push(Out::SessionLost);
            }
            (Request::Turn, None) => {
                self.turn = message["result"]["turn"]["id"].as_str().map(str::to_owned);
            }
            (Request::Hello | Request::Open | Request::Turn, Some(said)) => {
                io.out.push(Out::Turn(TurnStatus::Failed, Some(said.to_owned())));
            }
            (Request::Other, _) => {}
        }
    }

    fn item(&mut self, item: &Value, done: bool, io: &mut Io) {
        let id = item["id"].as_str().unwrap_or_default().to_owned();
        let failed = item["status"] == "failed" || item["status"] == "declined";
        let (name, title, detail) = match item["type"].as_str() {
            Some("agentMessage") => {
                if done {
                    let text = item["text"].as_str().unwrap_or_default();
                    let already = self.written.remove(&id).unwrap_or(0);
                    let rest: String = text.chars().skip(already).collect();
                    if !rest.is_empty() {
                        io.out.push(Out::Text(rest));
                    }
                    if !text.is_empty() {
                        io.out.push(Out::TextEnd);
                    }
                }
                return;
            }
            Some("commandExecution") => {
                let command = item["commandActions"][0]["command"].as_str().or(item["command"].as_str());
                (
                    "Команда",
                    command.unwrap_or_default().to_owned(),
                    item["aggregatedOutput"].as_str().map(str::to_owned),
                )
            }
            Some("fileChange") => {
                let changes = item["changes"].as_array().into_iter().flatten();
                let paths = changes.clone().filter_map(|change| change["path"].as_str());
                let paths = paths.map(|path| tools::short_path(path, &self.folder)).collect::<Vec<_>>().join(", ");
                let diffs = changes.filter_map(|change| change["diff"].as_str()).collect::<Vec<_>>().join("\n");
                ("Правка", paths, Some(diffs))
            }
            Some("mcpToolCall") => {
                let of = |key: &str| item[key].as_str().unwrap_or_default();
                let result = tools::result_text(&item["result"]["content"]);
                ("Инструмент", format!("{}: {}", of("server"), of("tool")), Some(result))
            }
            Some("webSearch") => ("Поиск в сети", item["query"].as_str().unwrap_or_default().to_owned(), None),
            _ => return,
        };
        if done {
            let failed = failed || item["exitCode"].as_i64().is_some_and(|code| code != 0);
            io.out.push(Out::ToolEnd { id, detail: detail.as_deref().and_then(tools::detail), failed });
        } else {
            io.out.push(Out::ToolStart { id, name: name.into(), title: tools::title(&title) });
        }
    }

    fn asked(&mut self, message: &Value, io: &mut Io) {
        let (method, params) = (message["method"].as_str().unwrap_or_default(), &message["params"]);
        let id = message["id"].to_string();
        let text = |key: &str| params[key].as_str().unwrap_or_default().to_owned();
        let because = |what: String| match params["reason"].as_str() {
            Some(reason) if !reason.is_empty() => format!("{what}\n\n{reason}"),
            _ => what,
        };
        let (tool, title, detail, questions) = match method {
            "item/commandExecution/requestApproval" => {
                let command =
                    params["commandActions"][0]["command"].as_str().map_or_else(|| text("command"), str::to_owned);
                ("Команда", tools::title(&command), because(command), None)
            }
            "item/fileChange/requestApproval" => ("Правка", "Изменить файлы".into(), because(text("grantRoot")), None),
            "item/permissions/requestApproval" => {
                let wanted = serde_json::to_string_pretty(&params["permissions"]).unwrap_or_default();
                ("Доступ", "Дать больше прав до конца ответа".into(), because(wanted), None)
            }
            "item/tool/requestUserInput" => ("Вопрос", "Вопрос".into(), String::new(), Some(questions(params))),
            _ => {
                io.write.push(json!({ "jsonrpc": "2.0", "id": message["id"], "error": { "code": -32601, "message": "not supported" } }));
                return;
            }
        };
        self.asks.insert(id.clone(), (message["id"].clone(), method.to_owned(), params.clone()));
        io.out.push(Out::Ask { id, tool: tool.into(), title, detail, questions });
    }

    fn news(&mut self, method: &str, params: &Value, io: &mut Io) {
        match method {
            "turn/started" => self.turn = params["turn"]["id"].as_str().map(str::to_owned),
            "item/agentMessage/delta" => {
                let piece = params["delta"].as_str().unwrap_or_default();
                let id = params["itemId"].as_str().unwrap_or_default().to_owned();
                *self.written.entry(id).or_default() += piece.chars().count();
                io.out.push(Out::Text(piece.to_owned()));
            }
            "item/started" => self.item(&params["item"], false, io),
            "item/completed" => self.item(&params["item"], true, io),
            "serverRequest/resolved" => {
                let id = params["requestId"].to_string();
                if self.asks.remove(&id).is_some() {
                    io.out.push(Out::AskGone(id));
                }
            }
            "account/rateLimits/updated" => {
                let windows = limits(&params["rateLimits"]);
                if !windows.is_empty() {
                    io.out.push(Out::Limits(windows));
                }
            }
            "error" if params["willRetry"] != true => {
                self.problem = params["error"]["message"].as_str().map(str::to_owned);
            }
            "thread/compacted" => io.out.push(Out::Note("Разговор стал длинным, и Codex сжал его начало".into())),
            "turn/completed" => {
                self.turn = None;
                for id in self.asks.drain().map(|(id, _)| id) {
                    io.out.push(Out::AskGone(id));
                }
                let said = params["turn"]["error"]["message"].as_str().map(str::to_owned).or(self.problem.take());
                let stopped = std::mem::take(&mut self.stopping);
                io.out.push(match params["turn"]["status"].as_str() {
                    Some("completed") => Out::Turn(TurnStatus::Done, None),
                    Some("interrupted") => Out::Turn(TurnStatus::Stopped, None),
                    _ if stopped => Out::Turn(TurnStatus::Stopped, None),
                    _ => Out::Turn(
                        TurnStatus::Failed,
                        Some(said.unwrap_or_else(|| "Codex остановился с ошибкой".into())),
                    ),
                });
            }
            _ => {}
        }
    }
}

impl Protocol for Codex {
    fn arguments(&self, _launch: &Launch) -> Vec<String> {
        ["app-server", "-c", "check_for_update_on_startup=false"].map(String::from).into()
    }

    fn hello(&mut self, _launch: &Launch, io: &mut Io) {
        self.call("initialize", hello(), Request::Hello, io);
    }

    fn read(&mut self, message: &Value, io: &mut Io) {
        match message["method"].as_str() {
            Some(_) if !message["id"].is_null() => self.asked(message, io),
            Some(method) => self.news(method, &message["params"], io),
            None => self.answered(message, io),
        }
    }

    fn say(&mut self, text: &str, io: &mut Io) {
        let Some(thread) = &self.thread else {
            self.held.push(text.to_owned());
            return;
        };
        let params = json!({ "threadId": thread, "input": [{ "type": "text", "text": text }] });
        self.call("turn/start", params, Request::Turn, io);
    }

    fn stop(&mut self, io: &mut Io) {
        self.stopping = true;
        if let (Some(thread), Some(turn)) = (&self.thread, &self.turn) {
            let params = json!({ "threadId": thread, "turnId": turn });
            self.call("turn/interrupt", params, Request::Other, io);
        }
    }

    fn answer(&mut self, id: &str, allow: bool, _note: Option<&str>, answers: &Answers, io: &mut Io) {
        let Some((id, method, params)) = self.asks.remove(id) else { return };
        let result = match method.as_str() {
            "item/tool/requestUserInput" => {
                let answers = answers.iter().map(|(id, chosen)| (id.clone(), json!({ "answers": chosen })));
                json!({ "answers": answers.collect::<serde_json::Map<_, _>>() })
            }
            "item/permissions/requestApproval" if allow => {
                json!({ "permissions": params["permissions"], "scope": "turn" })
            }
            "item/permissions/requestApproval" => json!({ "permissions": {} }),
            _ => json!({ "decision": if allow { "accept" } else { "decline" } }),
        };
        io.write.push(json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    }
}

fn questions(params: &Value) -> Vec<Question> {
    let list = params["questions"].as_array().into_iter().flatten();
    list.map(|question| Question {
        id: question["id"].as_str().unwrap_or_default().to_owned(),
        question: question["question"].as_str().unwrap_or_default().to_owned(),
        header: question["header"].as_str().map(str::to_owned),
        many: false,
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

pub fn limits(found: &Value) -> Vec<LimitWindow> {
    let one = |key: &&str| {
        let window = &found[*key];
        let minutes = window["windowDurationMins"].as_i64();
        let label = match minutes {
            Some(300) => "5 часов".to_owned(),
            Some(10_080) => "Неделя".to_owned(),
            Some(minutes) if minutes % 1440 == 0 => format!("{} дн", minutes / 1440),
            Some(minutes) => format!("{} ч", (minutes / 60).max(1)),
            None => "Лимит".to_owned(),
        };
        let resets_at = window["resetsAt"].as_i64().and_then(|at| jiff::Timestamp::from_second(at).ok());
        let used = window["usedPercent"].as_f64()?.clamp(0.0, 100.0);
        Some(LimitWindow { key: (*key).to_owned(), label, used, resets_at: resets_at.map(|at| at.to_string()) })
    };
    ["primary", "secondary"].iter().filter_map(one).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::Provider;

    fn launch(session: Option<&str>, mode: Mode) -> Launch {
        Launch {
            provider: Provider::Codex,
            run: tokio::process::Command::new("codex"),
            folder: "C:\\work".into(),
            model: None,
            mode,
            session: session.map(str::to_owned),
            running: Default::default(),
        }
    }

    /// Plays a conversation recorded with the real program: gives the protocol what the program said, and collects
    /// what the protocol makes of it. The recordings are Luna's (see THIRD-PARTY.md).
    fn play(name: &str, mode: Mode, mut on_ask: impl FnMut(&mut Codex, &str, &mut Io)) -> (Vec<Out>, Vec<Value>) {
        let path = format!("{}/fixtures/codex/{name}.jsonl", env!("CARGO_MANIFEST_DIR"));
        let mut codex = Codex::new(&launch(None, mode));
        let mut io = Io::default();
        codex.hello(&launch(None, mode), &mut io);
        codex.read(&json!({"id": 1, "result": {}}), &mut io);
        codex.say("задание", &mut io);
        let (mut out, mut wrote) = (Vec::new(), Vec::new());
        for line in std::fs::read_to_string(path).unwrap().lines() {
            let record: Value = serde_json::from_str(line).unwrap();
            if record["dir"] != "<" {
                continue;
            }
            let mut message = record["msg"].clone();
            // The recorded numbers of requests are another client's: 2 opens the conversation, 3 starts the turn.
            if message["result"]["thread"].is_object() {
                message["id"] = json!(2);
            } else if message["result"]["turn"].is_object() {
                message["id"] = json!(3);
            }
            codex.read(&message, &mut io);
            for said in std::mem::take(&mut io.out) {
                if let Out::Ask { id, .. } = &said {
                    on_ask(&mut codex, id, &mut io);
                }
                out.push(said);
            }
            wrote.append(&mut io.write);
        }
        (out, wrote)
    }

    fn texts(out: &[Out]) -> String {
        out.iter().filter_map(|out| if let Out::Text(text) = out { Some(text.as_str()) } else { None }).collect()
    }

    #[test]
    fn a_recorded_conversation_is_understood_from_start_to_end() {
        let (out, _) = play("turn", Mode::Program, |_, _, _| {});
        assert!(matches!(&out[0], Out::Session(id) if id.len() == 36), "{:?}", out[0]);
        assert!(!texts(&out).is_empty());
        assert_eq!(out.last(), Some(&Out::Turn(TurnStatus::Done, None)));
    }

    #[test]
    fn a_recorded_command_waits_for_a_yes_and_goes_on() {
        let (out, wrote) =
            play("approval-accept", Mode::Ask, |codex, id, io| codex.answer(id, true, None, &Answers::new(), io));
        let ask = out.iter().find(|out| matches!(out, Out::Ask { .. })).unwrap();
        assert!(
            matches!(ask, Out::Ask { tool, title, .. } if tool == "Команда" && title.contains("approved.txt")),
            "{ask:?}"
        );
        assert!(wrote.iter().any(|sent| sent["result"]["decision"] == "accept"));
        assert!(out.iter().any(|out| matches!(out, Out::ToolEnd { failed: false, .. })));
        assert_eq!(texts(&out), "Created `approved.txt` with `yes`.");
        assert_eq!(out.last(), Some(&Out::Turn(TurnStatus::Done, None)));
    }

    #[test]
    fn a_recorded_no_is_a_no() {
        let (_, wrote) =
            play("approval-decline", Mode::Ask, |codex, id, io| codex.answer(id, false, None, &Answers::new(), io));
        assert!(wrote.iter().any(|sent| sent["result"]["decision"] == "decline"));
    }

    #[test]
    fn a_recorded_question_gets_its_answer() {
        let answers = Answers::from([("preferred_color".to_owned(), vec!["Blue".to_owned()])]);
        let (out, wrote) = play("question", Mode::Program, |codex, id, io| codex.answer(id, true, None, &answers, io));
        let asked = out
            .iter()
            .find_map(|out| if let Out::Ask { questions, .. } = out { questions.clone() } else { None })
            .unwrap();
        assert_eq!(asked[0].options.iter().map(|option| option.label.as_str()).collect::<Vec<_>>(), ["Red", "Blue"]);
        assert!(wrote.iter().any(|sent| sent["result"] == json!({"answers":{"preferred_color":{"answers":["Blue"]}}})));
        assert_eq!(texts(&out), "You chose Blue.");
    }

    #[test]
    fn a_recorded_failure_says_why() {
        let (out, _) = play("failed", Mode::Program, |_, _, _| {});
        let Some(Out::Turn(TurnStatus::Failed, Some(said))) = out.last() else { panic!("{:?}", out.last()) };
        assert!(said.contains("no-such-model-xyz"), "{said}");
    }

    #[test]
    fn a_recorded_stop_is_not_a_failure() {
        let (out, _) = play("interrupt", Mode::Program, |_, _, _| {});
        assert_eq!(out.last(), Some(&Out::Turn(TurnStatus::Stopped, None)));
    }

    #[test]
    fn pieces_and_the_whole_message_make_one_text() {
        let mut codex = Codex::new(&launch(None, Mode::Program));
        let mut io = Io::default();
        let piece = |text: &str| json!({"method":"item/agentMessage/delta","params":{"itemId":"m","delta":text}});
        let whole =
            json!({"method":"item/completed","params":{"item":{"type":"agentMessage","id":"m","text":"Привет, мир"}}});
        for message in [piece("При"), piece("вет"), whole] {
            codex.read(&message, &mut io);
        }
        assert_eq!(texts(&io.out), "Привет, мир");
        assert_eq!(io.out.last(), Some(&Out::TextEnd));
    }

    #[test]
    fn what_was_said_before_the_conversation_opened_is_not_lost() {
        let mut codex = Codex::new(&launch(None, Mode::Edits));
        let mut io = Io::default();
        codex.hello(&launch(None, Mode::Edits), &mut io);
        codex.say("рано", &mut io);
        codex.read(&json!({"id":1,"result":{}}), &mut io);
        codex.read(&json!({"id":2,"result":{"thread":{"id":"t"}}}), &mut io);
        let methods: Vec<&str> = io.write.iter().filter_map(|sent| sent["method"].as_str()).collect();
        assert_eq!(methods, ["initialize", "initialized", "thread/start", "turn/start"]);
        assert_eq!(io.write[2]["params"]["sandbox"], "workspace-write");
        assert_eq!(io.write[3]["params"]["input"][0]["text"], "рано");
    }

    #[test]
    fn a_lost_conversation_is_said_to_be_lost() {
        let mut codex = Codex::new(&launch(Some("old"), Mode::Program));
        let mut io = Io::default();
        codex.hello(&launch(Some("old"), Mode::Program), &mut io);
        codex.read(&json!({"id":1,"result":{}}), &mut io);
        assert_eq!(io.write.last().unwrap()["params"]["threadId"], "old");
        codex.read(&json!({"id":2,"error":{"code":-32600,"message":"no rollout found for thread id old"}}), &mut io);
        assert_eq!(io.out, [Out::SessionLost]);
    }

    #[test]
    fn limits_are_named_by_their_length() {
        let found = json!({"primary":{"usedPercent":12.5,"windowDurationMins":300,"resetsAt":1798060800},"secondary":{"usedPercent":140,"windowDurationMins":10080}});
        let windows = limits(&found);
        assert_eq!(
            windows.iter().map(|w| (w.label.as_str(), w.used)).collect::<Vec<_>>(),
            [("5 часов", 12.5), ("Неделя", 100.0)]
        );
    }
}
