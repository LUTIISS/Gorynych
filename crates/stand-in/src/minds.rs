//! Which models the three programs have, how hard each of them can think, and what a conversation works with at this moment. All of it as it was
//! recorded with Claude Code 2.1.332, Codex 0.178.0 and agy 1.6.4 on 2026-12-27.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

const UP_TO_MAX: &[&str] = &["low", "medium", "high", "xhigh", "max"];

fn read(file: &Path) -> Value {
    std::fs::read(file).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
}

fn text(value: &Value) -> Option<String> {
    value.as_str().map(str::to_owned)
}

fn kept(home: &Path, conversation: &str) -> PathBuf {
    home.join(format!("mind-{conversation}"))
}

/// The name in its list, the full one, the one for people, and the levels.
const OF_CLAUDE: &[(&str, &str, &str, &[&str])] = &[
    ("opus", "claude-opus-5-5", "Opus", UP_TO_MAX),
    ("claude-opus-4-6", "claude-opus-4-6", "Opus 4.6", &["low", "medium", "high", "max"]),
    ("haiku", "claude-haiku-4-5", "Haiku", &[]),
];

/// Claude Code: a conversation keeps its model, and how hard it thinks comes from the settings each time. `max` is not taken from there.
pub struct ClaudeMind {
    home: PathBuf,
    conversation: String,
    model: Option<String>,
    effort: Option<String>,
    /// The person's own, when it was started with them.
    settings: Value,
}

impl ClaudeMind {
    /// `from`: the conversation that is taken up.
    pub fn begin(home: &Path, from: Option<&str>, conversation: &str, words: &[&str]) -> Self {
        let after = |name: &str| words.iter().position(|word| *word == name).map(|place| words[place + 1].to_owned());
        let has_settings = after("--setting-sources").is_none_or(|sources| sources.split(',').any(|one| one == "user"));
        let its_own = from.and_then(|from| std::fs::read_to_string(kept(home, from)).ok());
        Self {
            home: home.to_owned(),
            conversation: conversation.to_owned(),
            model: after("--model").or(its_own),
            effort: after("--effort"),
            settings: if has_settings { read(&home.join("settings.json")) } else { Value::Null },
        }
    }

    pub fn take(&mut self, settings: &Value) {
        self.model = text(&settings["model"]).or(self.model.take());
        self.effort = text(&settings["effortLevel"]).or(self.effort.take());
    }

    /// All that the person has set up. The real one tells everything here, also what is nobody's business.
    pub fn settings(&self) -> Value {
        if self.settings.is_object() { self.settings.clone() } else { json!({}) }
    }

    /// The full name of the model, and the effort when the model has any.
    pub fn applied(&self) -> (String, Option<String>) {
        let model = self.model.clone().or(text(&self.settings["model"])).unwrap_or("opus".into());
        let known = OF_CLAUDE.iter().find(|(id, full, ..)| *id == model || *full == model);
        let (full, levels) =
            known.map_or((model.clone(), &[][..]), |(_, full, _, levels)| ((*full).to_owned(), *levels));
        let of_the_person =
            || text(&self.settings["modelSettings"][&full]["effortLevel"]).filter(|level| level != "max");
        let wanted = std::env::var("CLAUDE_CODE_EFFORT_LEVEL").ok().or(self.effort.clone()).or_else(of_the_person);
        let place = UP_TO_MAX.iter().position(|level| Some(*level) == wanted.as_deref()).unwrap_or(1);
        let effort = UP_TO_MAX[..=place].iter().rfind(|level| levels.contains(level)).map(|level| (*level).to_owned());
        (full, effort)
    }

    /// With a message: from then on the conversation has this model.
    pub fn keep(&self) {
        let _ = std::fs::write(kept(&self.home, &self.conversation), self.applied().0);
    }

    pub fn list() -> Value {
        let one = |(id, full, name, levels): &(&str, &str, &str, &[&str])| {
            let mut one =
                json!({"value":id,"resolvedModel":full,"displayName":name,"description":format!("About {name}")});
            if !levels.is_empty() {
                (one["supportsEffort"], one["supportedEffortLevels"]) = (json!(true), json!(levels));
            }
            one
        };
        let its_own =
            json!({"value":"default","resolvedModel":"claude-opus-5-5","displayName":"Default (recommended)"});
        std::iter::once(its_own).chain(OF_CLAUDE.iter().map(one)).collect()
    }
}

/// The name, the one for people, what it takes by itself, and the levels.
const OF_CODEX: &[(&str, &str, &str, &[&str])] = &[
    ("gpt-x", "GPT-X", "low", &["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]),
    ("gpt-5.5", "GPT-5.5", "medium", &["low", "medium", "high", "xhigh"]),
    // Several tests say this to whoever is there.
    ("haiku", "Haiku", "medium", &[]),
];

/// Codex: a conversation keeps both. An effort that comes with the settings takes it to the usual model, and a model takes it to the usual effort.
#[derive(Default)]
pub struct CodexMind {
    home: PathBuf,
    conversation: String,
    model: String,
    effort: Option<String>,
}

impl CodexMind {
    /// `model = "..."` and `model_reasoning_effort = "..."` of the person.
    pub fn config(home: &Path) -> Value {
        let file = std::fs::read_to_string(home.join("config.toml")).unwrap_or_default();
        let of = |name: &str| {
            let line = file.lines().take_while(|line| !line.starts_with('[')).find_map(|line| line.strip_prefix(name));
            line.and_then(|line| line.trim().strip_prefix('=')).map(|value| value.trim().trim_matches('"').to_owned())
        };
        json!({
            "model": of("model "), "model_reasoning_effort": of("model_reasoning_effort "),
            "approval_policy": of("approval_policy "), "sandbox_mode": of("sandbox_mode "),
        })
    }

    pub fn begin(home: &Path, from: Option<&str>, conversation: &str, params: &Value) -> Self {
        let config = Self::config(home);
        let had = from.map(|from| read(&kept(home, from))).unwrap_or_default();
        let (model, effort) = (text(&params["model"]), text(&params["config"]["model_reasoning_effort"]));
        let is_untouched = model.is_none() && effort.is_none();
        let usual = || text(&config["model"]).unwrap_or("gpt-x".into());
        let now = Self {
            home: home.to_owned(),
            conversation: conversation.to_owned(),
            model: model.or(text(&had["model"]).filter(|_| is_untouched)).unwrap_or_else(usual),
            effort: effort
                .or(text(&had["effort"]).filter(|_| is_untouched))
                .or(text(&config["model_reasoning_effort"])),
        };
        now.keep();
        now
    }

    /// It passes on whatever it is given, and its service refuses a level that the model does not have.
    pub fn take(&mut self, params: &Value) -> bool {
        let before = (self.model.clone(), self.effort.clone());
        self.model = text(&params["model"]).unwrap_or(before.0.clone());
        self.effort = text(&params["effort"]).or(before.1.clone());
        let levels = OF_CODEX.iter().find(|(id, ..)| *id == self.model).map_or(&[][..], |(.., levels)| levels);
        let is_there = self.effort.as_deref().is_none_or(|effort| levels.is_empty() || levels.contains(&effort));
        assert!(is_there, "{} knows no {:?}", self.model, self.effort);
        self.keep();
        before != (self.model.clone(), self.effort.clone())
    }

    fn keep(&self) {
        let _ = std::fs::write(kept(&self.home, &self.conversation), self.now().to_string());
    }

    pub fn now(&self) -> Value {
        json!({ "model": self.model, "effort": self.effort })
    }

    pub fn words(&self) -> String {
        let usual = OF_CODEX.iter().find(|(id, ..)| *id == self.model).map(|(_, _, usual, _)| (*usual).to_owned());
        format!("{} {}", self.model, self.effort.clone().or(usual).unwrap_or_default())
    }

    pub fn list() -> Value {
        let one = |(id, name, usual, levels): &(&str, &str, &str, &[&str])| {
            let levels =
                levels.iter().map(|level| json!({"reasoningEffort":level,"description":format!("About {level}")}));
            json!({"id":id,"model":id,"displayName":name,"hidden":*id == "haiku","isDefault":*id == "gpt-x",
                "defaultReasoningEffort":usual,"supportedReasoningEfforts":levels.collect::<Vec<_>>()})
        };
        OF_CODEX.iter().map(one).collect()
    }
}

/// `agy models`: every level is a model of its own. What is named first a new conversation has.
pub const OF_ANTIGRAVITY: &[(&str, &str)] = &[
    ("gemini-a", "Gemini A"),
    ("gemini-b", "Gemini B"),
    ("gemini-4-high", "Gemini 4 (High)"),
    ("gemini-4-xhigh", "Gemini 4 (XHigh)"),
    ("gemini-4-low", "Gemini 4 (Low)"),
];

/// Antigravity: a model and a level are two settings of a conversation there, and it tells of both whenever one has changed.
pub struct AcpMind {
    home: PathBuf,
    conversation: String,
    whole: String,
}

impl AcpMind {
    pub fn begin(home: &Path, from: Option<&str>, conversation: &str) -> Self {
        let had = from.and_then(|from| std::fs::read_to_string(kept(home, from)).ok());
        let now = Self {
            home: home.to_owned(),
            conversation: conversation.to_owned(),
            whole: had.unwrap_or(OF_ANTIGRAVITY[0].0.into()),
        };
        now.keep();
        now
    }

    fn keep(&self) {
        let _ = std::fs::write(kept(&self.home, &self.conversation), &self.whole);
    }

    fn apart(whole: &str) -> (&str, Option<&str>) {
        let is_level = |(_, level): &(&str, &str)| UP_TO_MAX.contains(level);
        whole.rsplit_once('-').filter(is_level).map_or((whole, None), |(model, level)| (model, Some(level)))
    }

    /// `false`: there is no such model, or it has no such level.
    pub fn take(&mut self, whole: &str) -> bool {
        let is_known = OF_ANTIGRAVITY.iter().any(|(id, _)| *id == whole);
        if is_known {
            whole.clone_into(&mut self.whole);
            self.keep();
        }
        is_known
    }

    pub fn take_level(&mut self, level: &str) -> bool {
        self.take(&format!("{}-{level}", Self::apart(&self.whole).0))
    }

    pub fn options(&self) -> Value {
        let (model, level) = Self::apart(&self.whole);
        let mut options = vec![json!({"id":"model","name":"Model","type":"select","currentValue":model})];
        options.extend(
            level.map(
                |level| json!({"id":"thought_level","name":"Thinking Level","type":"select","currentValue":level}),
            ),
        );
        json!(options)
    }

    pub fn words(&self) -> String {
        let (model, level) = Self::apart(&self.whole);
        format!("{model} {}", level.unwrap_or_default())
    }
}
