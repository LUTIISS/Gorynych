//! What an account is good for right now: signed in or not, how much is spent, which models it has. All of it comes
//! from the programs themselves and costs nothing: no model is asked, and no login is taken out of its program.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde_json::{Value, json};

use crate::accounts::AccountRef;
use crate::by_itself::{self, ByItself};
use crate::core::Core;
use crate::cut;
use crate::mind::{Level, name_of, scale};
use crate::model::{AccountStatus, LimitWindow, Model};
use crate::program::{self, Program};
use crate::provider::Provider;
use crate::store::now;
use crate::{claude, codex};
use crate::{say, word};

const PATIENCE: Duration = Duration::from_secs(40);
const EVERY: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
struct Found {
    signed_in: bool,
    email: Option<String>,
    plan: Option<String>,
    sign_in_ends: Option<String>,
    limits: Vec<LimitWindow>,
    models: Vec<Model>,
    /// The model that it takes by itself.
    usual: Option<String>,
    by_itself: Option<ByItself>,
}

impl Core {
    /// Looks at every account now, and then again and again while some page is open.
    pub fn watch_accounts(self: &Arc<Self>) {
        let watched = Arc::downgrade(self);
        tokio::spawn(async move {
            // Asking the shell for its PATH can take seconds, and must not hold up the first page.
            let _ = tokio::task::spawn_blocking(|| program::find("claude")).await;
            while let Some(core) = watched.upgrade() {
                let accounts: Vec<AccountRef> = core.lock().known.keys().cloned().collect();
                for account in accounts {
                    // One after another: each of these programs takes hundreds of megabytes.
                    core.check(&account).await;
                }
                let renamed = core.renamed();
                // Whoever only waits here does not keep a core that nobody else has any more.
                drop(core);
                // At once when the language is another one: the limits have names.
                let _ = tokio::time::timeout(EVERY, renamed.notified()).await;
                while watched.upgrade().is_some_and(|core| !core.somebody_looks()) {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            }
        });
    }

    pub fn refresh_account(self: &Arc<Self>, id: &str) -> Result<()> {
        let account = AccountRef::parse(id)?;
        let core = self.clone();
        tokio::spawn(async move { core.check(&account).await });
        Ok(())
    }

    pub(crate) async fn check(&self, account: &AccountRef) {
        // What was known before the net was cut off stays, and the next look comes by itself.
        if self.is_closing() || cut::is_cut() || !self.lock().checking.insert(account.clone()) {
            return;
        }
        let _at_work = self.at_work();
        let found = self.look(account).await;
        self.lock().checking.remove(account);
        self.update_account(account, |known| match found {
            Ok(None) => known.status = AccountStatus::NotInstalled,
            Ok(Some(found)) => {
                known.status = if found.signed_in { AccountStatus::Ready } else { AccountStatus::SignedOut };
                known.problem = None;
                known.email = found.email;
                known.plan = found.plan;
                known.sign_in_ends = found.sign_in_ends;
                if !found.limits.is_empty() {
                    known.limits = found.limits;
                    known.limits_checked_at = Some(now());
                }
                if !found.models.is_empty() {
                    (known.models, known.usual) = (found.models, found.usual);
                    known.by_itself = found.by_itself;
                }
            }
            // What was known a moment ago is better than nothing.
            Err(_) if known.status == AccountStatus::Ready => {}
            Err(error) => {
                known.status = AccountStatus::Problem;
                known.problem = Some(format!("{error:#}"));
            }
        });
    }

    async fn look(&self, account: &AccountRef) -> Result<Option<Found>> {
        if program::find(account.provider.program()).is_none() {
            return Ok(None);
        }
        let found = match account.provider {
            Provider::Claude => self.look_at_claude(account).await,
            Provider::Codex => self.look_at_codex(account).await,
            Provider::Antigravity => self.look_at_antigravity(account).await,
        };
        found.map(Some)
    }

    async fn look_at_claude(&self, account: &AccountRef) -> Result<Found> {
        let mut run = self.command(account)?;
        run.args(["auth", "status", "--json"]).current_dir(self.quiet_folder());
        let said = program::ask(run, PATIENCE).await?;
        let status: Value = serde_json::from_slice(&said.stdout)
            .context(word!("Claude Code не сказал, кто вошёл", "Claude Code did not say who is signed in"))?;
        if status["loggedIn"] != true {
            return Ok(Found::default());
        }
        let text = |key: &str| status[key].as_str().map(str::to_owned);
        let mut found = Found {
            signed_in: true,
            email: text("email"),
            plan: text("planTier").or(text("subscriptionType")).map(|plan| plan_name(&plan)),
            sign_in_ends: text("loginExpiresAt"),
            ..Found::default()
        };
        if !self.suggests() {
            // An older version ends at once when it is given an option that it does not know.
            let mut run = self.command(account)?;
            run.arg("--help").current_dir(self.quiet_folder());
            let help = program::ask(run, PATIENCE).await?;
            self.can_suggest(String::from_utf8_lossy(&help.stdout).contains("--prompt-suggestions"));
        }
        // The same mode as for answers. Of what the user has set up only the settings, which say how hard it thinks: it is only asked a few questions,
        // and nothing else of theirs is started for that.
        let mut run = self.command(account)?;
        run.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]);
        run.args(["--setting-sources", "user", "--settings", r#"{"disableAllHooks":true}"#]);
        run.args(["--strict-mcp-config", "--disable-slash-commands", "--tools", ""]);
        run.arg("--no-session-persistence").current_dir(self.quiet_folder());
        let mut program = Program::start(run)?;
        for (id, what) in [("models", "initialize"), ("usage", "get_usage"), (NOW, "get_settings")] {
            program.send(&json!({ "type": "control_request", "request_id": id, "request": { "subtype": what } }));
        }
        let answers = collect(&mut program, 3, response_of).await;
        if let Some(about) = answers.get("models") {
            found.models = models_of_claude(about);
        }
        let now = applied(&answers);
        found.usual = now["model"].as_str().and_then(|full| listed(&found.models, full));
        found.by_itself = answers.get(NOW).and_then(|answer| by_itself::of_claude(&answer["effective"]));
        if found.usual.is_none() {
            // An older version that does not say what it works with. Whether it takes a level at its start nobody knows either.
            found.models.iter_mut().for_each(|model| model.levels.clear());
        }
        // For another model it may think otherwise, and it knows that without the net and without asking anybody.
        for model in found.models.iter_mut().filter(|model| !model.levels.is_empty()) {
            let settings = json!({ "model": model.id });
            for request in [
                json!({ "subtype": "apply_flag_settings", "settings": settings }),
                json!({ "subtype": "get_settings" }),
            ] {
                let id = if request["subtype"] == "get_settings" { NOW } else { "take" };
                program.send(&json!({ "type": "control_request", "request_id": id, "request": request }));
            }
            let answers = collect(&mut program, 2, response_of).await;
            model.usual = applied(&answers)["effort"].as_str().map(str::to_owned);
        }
        program.close(PATIENCE).await;
        if let Some(usage) = answers.get("usage") {
            found.limits = claude::limits_of_usage(usage);
        }
        Ok(found)
    }

    async fn look_at_codex(&self, account: &AccountRef) -> Result<Found> {
        let mut run = self.command(account)?;
        run.arg("app-server").current_dir(self.quiet_folder());
        let mut program = Program::start(run)?;
        let call = |id: u32, method: &str, params: Value| json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        program.send(&call(1, "initialize", codex::hello()));
        program.send(&json!({ "jsonrpc": "2.0", "method": "initialized" }));
        program.send(&call(2, "account/read", json!({ "refreshToken": false })));
        program.send(&call(3, "account/rateLimits/read", Value::Null));
        program.send(&call(4, "model/list", json!({})));
        program.send(&call(5, "config/read", json!({ "includeLayers": false })));
        let answers = collect(&mut program, 5, |message| {
            (message["method"].is_null() && !message["id"].is_null())
                .then(|| (id_of(&message["id"]), message["result"].clone()))
        });
        let answers = answers.await;
        let Some(who) = answers.get("2") else {
            bail!(say!(
                "Codex не сказал, кто вошёл. {}",
                "Codex did not say who is signed in. {}",
                program.last_words().await
            ))
        };
        program.close(PATIENCE).await;
        if who["account"].is_null() {
            return Ok(Found::default());
        }
        let mut found = Found {
            signed_in: true,
            email: who["account"]["email"].as_str().map(str::to_owned),
            plan: who["account"]["planType"].as_str().map(plan_name),
            ..Found::default()
        };
        if let Some(limits) = answers.get("3") {
            found.limits = codex::limits(&limits["rateLimits"]);
        }
        if let Some(models) = answers.get("4") {
            (found.models, found.usual) =
                models_of_codex(models, answers.get("5").map_or(&Value::Null, |all| &all["config"]));
            found.by_itself = answers.get("5").and_then(|all| by_itself::of_codex(all.get("config")?));
        }
        Ok(found)
    }

    async fn look_at_antigravity(&self, account: &AccountRef) -> Result<Found> {
        let ask = async |arguments: &[&str]| {
            let mut run = self.command(account)?;
            run.args(arguments).current_dir(self.quiet_folder());
            program::ask(run, PATIENCE).await
        };
        let who = ask(&["login", "--status"]).await?;
        if !who.status.success() {
            return Ok(Found::default());
        }
        let who = String::from_utf8_lossy(&who.stdout).into_owned();
        let mut found = Found {
            signed_in: true,
            email: who.split_whitespace().find(|word| word.contains('@')).map(str::to_owned),
            ..Found::default()
        };
        let usage = ask(&["usage", "--json"]).await?;
        found.limits = antigravity_limits(&serde_json::from_slice(&usage.stdout).unwrap_or_default());
        let models = ask(&["models"]).await?;
        found.models = models_of_antigravity(&String::from_utf8_lossy(&models.stdout));
        // The first of the list is the one that a new conversation has: seen with 1.6.4.
        found.usual = found.models.first().map(|model| model.id.clone());
        Ok(found)
    }
}

fn id_of(id: &Value) -> String {
    id.as_str().map_or_else(|| id.to_string(), str::to_owned)
}

/// Reads until so many answers have come, or time is up. What has come by then is still good.
async fn collect(
    program: &mut Program,
    many: usize,
    of: impl Fn(&Value) -> Option<(String, Value)>,
) -> HashMap<String, Value> {
    let mut answers = HashMap::new();
    let _ = cut::within(PATIENCE, async {
        while answers.len() < many {
            let Some(line) = program.line().await else { break };
            answers.extend(serde_json::from_str(&line).ok().and_then(|message: Value| of(&message)));
        }
    })
    .await;
    answers
}

fn model_of(model: &Value, id: &str, name: &str, hint: &str) -> Option<Model> {
    let text = |key: &str| model[key].as_str().filter(|text| !text.is_empty()).map(str::to_owned);
    let id = text(id)?;
    let name = text(name).unwrap_or_else(|| id.clone());
    Some(Model { name, hint: text(hint), id, levels: Vec::new(), usual: None, full: None })
}

/// The name of the question what Claude Code would work with now.
const NOW: &str = "now";

fn response_of(message: &Value) -> Option<(String, Value)> {
    let response = &message["response"];
    (message["type"] == "control_response").then(|| (id_of(&response["request_id"]), response["response"].clone()))
}

/// What counts at this moment. All settings of the person are in this answer, and beside this only one of them is looked at (`by_itself.rs`).
fn applied(answers: &HashMap<String, Value>) -> &Value {
    answers.get(NOW).map_or(&Value::Null, |answer| &answer["applied"])
}

/// Its name in the list, where a program calls it otherwise in its answers.
fn listed(models: &[Model], full: &str) -> Option<String> {
    let is_it = |model: &&Model| model.id == full || model.full.as_deref() == Some(full);
    models.iter().find(is_it).map(|model| model.id.clone())
}

fn levels_of<'a>(ids: impl Iterator<Item = (&'a str, Option<&'a str>)>) -> Vec<Level> {
    scale(ids.map(|(id, hint)| Level { id: id.to_owned(), name: name_of(id), hint: hint.map(str::to_owned) }))
}

/// Without its own choice, which is no model: what that is at the moment stands beside the list.
fn models_of_claude(about: &Value) -> Vec<Model> {
    let list = about["models"].as_array().into_iter().flatten().filter(|model| model["value"] != "default");
    let model = |one: &Value| {
        let levels = one["supportedEffortLevels"].as_array().into_iter().flatten();
        let levels = levels_of(levels.filter_map(|level| Some((level.as_str()?, None))));
        let full = one["resolvedModel"].as_str().filter(|full| one["value"] != *full).map(str::to_owned);
        Some(Model { levels, full, ..model_of(one, "value", "displayName", "description")? })
    };
    list.filter_map(model).collect()
}

/// `config`: what the person has set up. An effort there counts for every model.
fn models_of_codex(models: &Value, config: &Value) -> (Vec<Model>, Option<String>) {
    let all = || models["data"].as_array().into_iter().flatten().filter(|model| model["hidden"] != true);
    let model = |one: &Value| {
        let levels = one["supportedReasoningEfforts"].as_array().into_iter().flatten();
        let levels =
            levels.filter_map(|level| Some((level["reasoningEffort"].as_str()?, level["description"].as_str())));
        let usual = config["model_reasoning_effort"].as_str().or(one["defaultReasoningEffort"].as_str());
        let usual = usual.map(str::to_owned);
        Some(Model { levels: levels_of(levels), usual, ..model_of(one, "id", "displayName", "description")? })
    };
    let found: Vec<Model> = all().filter_map(model).collect();
    let its_own = || all().find(|model| model["isDefault"] == true)?["id"].as_str().map(str::to_owned);
    let usual = config["model"].as_str().and_then(|full| listed(&found, full)).or_else(its_own);
    (found, usual)
}

/// Every level is a model of its own there: `gemini-4-neon-high`, "Gemini Neon (High)". Laid together they are one with a scale. The one that is named
/// first is the one that the program would take.
fn models_of_antigravity(said: &str) -> Vec<Model> {
    let apart = |id: &str, name: &str| {
        let (base, level) = id.rsplit_once('-')?;
        let (words, inside) = name.strip_suffix(')')?.rsplit_once(" (")?;
        inside.eq_ignore_ascii_case(level).then(|| (base.to_owned(), words.to_owned(), level.to_owned()))
    };
    let mut models: Vec<Model> = Vec::new();
    for (id, name) in said.lines().filter_map(|line| line.split_once('\t')) {
        let (id, name) = (id.trim(), name.trim());
        let alone = || (id.to_owned(), name.to_owned(), String::new());
        let (base, words, level) = apart(id, name).unwrap_or_else(alone);
        let level = (!level.is_empty()).then(|| Level { name: name_of(&level), id: level, hint: None });
        match models.iter_mut().find(|model| model.id == base) {
            Some(model) => model.levels.extend(level),
            None => models.push(Model {
                usual: level.as_ref().map(|level| level.id.clone()),
                levels: level.into_iter().collect(),
                full: Some(id.to_owned()),
                id: base,
                name: words,
                hint: None,
            }),
        }
    }
    for model in &mut models {
        if let [only] = &model.levels[..] {
            // Nothing to choose: it stays as it is called.
            (model.id, model.name) = (format!("{}-{}", model.id, only.id), format!("{} ({})", model.name, only.name));
            (model.levels, model.usual) = (Vec::new(), None);
        }
        (model.levels, model.full) = (scale(std::mem::take(&mut model.levels)), None);
    }
    models
}

/// "max_20x" is "Max 20x", "plus" is "Plus".
fn plan_name(plan: &str) -> String {
    let words = plan.split('_').map(|word| {
        let mut letters = word.chars();
        letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
    });
    words.collect::<Vec<_>>().join(" ")
}

/// Antigravity counts what remains, in two groups of models. The second is shown once it has been used.
fn antigravity_limits(usage: &Value) -> Vec<LimitWindow> {
    let mut windows = Vec::new();
    let groups = usage["command"]["data"]["groups"].as_array();
    for (place, group) in groups.into_iter().flatten().enumerate() {
        let whose = if place == 0 { "" } else { word!(", Claude и GPT", ", Claude and GPT") };
        let buckets = group["buckets"].as_array().into_iter().flatten();
        let mut buckets: Vec<LimitWindow> = buckets
            .filter_map(|bucket| {
                let used = 100.0 - bucket["remaining_fraction"].as_f64()? * 100.0;
                let label = if bucket["window"] == "weekly" {
                    word!("Неделя", "Week")
                } else {
                    word!("5 часов", "5 hours")
                };
                Some(LimitWindow {
                    key: bucket["id"].as_str()?.to_owned(),
                    label: format!("{label}{whose}"),
                    used: used.clamp(0.0, 100.0),
                    resets_at: bucket["reset_time"].as_str().map(str::to_owned),
                })
            })
            .collect();
        // The short one first, as everywhere.
        buckets.reverse();
        if place == 0 || buckets.iter().any(|window| window.used > 0.0) {
            windows.extend(buckets);
        }
    }
    windows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::antigravity;

    #[test]
    fn plans_are_written_for_people() {
        assert_eq!(plan_name("max_20x"), "Max 20x");
        assert_eq!(plan_name("plus"), "Plus");
    }

    #[test]
    fn antigravity_says_what_remains_and_the_page_shows_what_is_spent() {
        // Recorded with agy 1.6.3 on 2026-12-23.
        let usage = json!({"command":{"data":{"groups":[
            {"name":"Gemini Models","buckets":[
                {"id":"gemini-weekly","window":"weekly","remaining_fraction":0.5,"reset_time":"2026-12-28T12:45:51Z"},
                {"id":"gemini-5h","window":"5h","remaining_fraction":0.95,"reset_time":"2026-12-23T22:37:44Z"}]},
            {"name":"Claude and GPT models","buckets":[{"id":"3p-weekly","window":"weekly","remaining_fraction":1},{"id":"3p-5h","window":"5h","remaining_fraction":1}]}]}}});
        let windows = antigravity_limits(&usage);
        let shown: Vec<(&str, f64)> =
            windows.iter().map(|window| (window.label.as_str(), window.used.round())).collect();
        assert_eq!(shown, [("5 часов", 5.0), ("Неделя", 50.0)]);
        assert!(antigravity_limits(&Value::Null).is_empty());
    }

    #[test]
    fn a_model_without_a_name_is_shown_by_its_id() {
        let model = model_of(
            &json!({"value":"opus","displayName":"","description":"Best"}),
            "value",
            "displayName",
            "description",
        );
        let model = model.unwrap();
        assert_eq!((model.id.as_str(), model.name.as_str(), model.hint.as_deref()), ("opus", "opus", Some("Best")));
    }

    fn in_short(models: &[Model]) -> Vec<String> {
        let levels = |model: &Model| model.levels.iter().map(|level| level.name.clone()).collect::<Vec<_>>().join(", ");
        models
            .iter()
            .map(|model| {
                format!("{} | {} | {} | {}", model.id, model.name, levels(model), model.usual.as_deref().unwrap_or("-"))
            })
            .collect()
    }

    /// Recorded with Claude Code 2.1.332 on 2026-12-27, and shortened.
    #[test]
    fn claude_names_the_levels_of_each_model_and_its_own_choice_is_no_model() {
        let levels = ["low", "medium", "high", "xhigh", "max"];
        let models = models_of_claude(&json!({"models":[
            {"value":"default","resolvedModel":"claude-opus-5-5","displayName":"Default (recommended)","supportsEffort":true,"supportedEffortLevels":levels},
            {"value":"opus","resolvedModel":"claude-opus-5-5","displayName":"Opus 5.5","description":"For complex work and everyday tasks","supportsEffort":true,"supportedEffortLevels":levels},
            {"value":"claude-haiku-4-5-20251001","resolvedModel":"claude-haiku-4-5-20251001","displayName":"Haiku 4.5","supportsThinkingOff":true},
            {"value":"claude-opus-4-6","resolvedModel":"claude-opus-4-6","displayName":"Opus 4.6","supportsEffort":true,"supportedEffortLevels":["low","medium","high","max"]}]}));
        assert_eq!(
            in_short(&models),
            [
                "opus | Opus 5.5 | Low, Medium, High, Extra high, Max | -",
                "claude-haiku-4-5-20251001 | Haiku 4.5 |  | -",
                "claude-opus-4-6 | Opus 4.6 | Low, Medium, High, Max | -",
            ]
        );
        assert_eq!(listed(&models, "claude-opus-5-5").as_deref(), Some("opus"));
        assert_eq!(
            (listed(&models, "claude-opus-4-6").as_deref(), listed(&models, "x")),
            (Some("claude-opus-4-6"), None)
        );
    }

    /// Recorded with Codex 0.178.0 on 2026-12-27, and shortened.
    #[test]
    fn codex_says_what_each_model_takes_by_itself_unless_the_person_has_set_it_up() {
        let level = |id: &str| json!({ "reasoningEffort": id, "description": format!("About {id}") });
        let all = |ids: &[&str]| ids.iter().map(|id| level(id)).collect::<Vec<_>>();
        let models = json!({"data":[
            {"id":"gpt-6-luna","displayName":"GPT-6-Luna","description":"Fast","hidden":false,"isDefault":false,"defaultReasoningEffort":"medium","supportedReasoningEfforts":all(&["low","medium"])},
            {"id":"gpt-6.3-astra","displayName":"GPT-6.3-Astra","description":"Our most capable","hidden":false,"isDefault":true,"defaultReasoningEffort":"low",
                "supportedReasoningEfforts":all(&["low","xhigh","max","ultra","persistent"])},
            {"id":"old","displayName":"Old","hidden":true}]});
        let (found, usual) = models_of_codex(&models, &json!({ "model": null, "model_reasoning_effort": null }));
        assert_eq!(
            in_short(&found),
            [
                "gpt-6-luna | GPT-6-Luna | Low, Medium | medium",
                "gpt-6.3-astra | GPT-6.3-Astra | Low, Extra high, Max, Ultra | low",
            ]
        );
        assert_eq!(usual.as_deref(), Some("gpt-6.3-astra"));
        assert_eq!(found[0].levels[0].hint.as_deref(), Some("About low"), "its own words");
        let (found, usual) =
            models_of_codex(&models, &json!({ "model": "gpt-6-luna", "model_reasoning_effort": "max" }));
        assert_eq!((usual.as_deref(), found[1].usual.as_deref()), (Some("gpt-6-luna"), Some("max")));
    }

    /// Recorded with agy 1.6.4 on 2026-12-27, and shortened.
    #[test]
    fn a_model_of_antigravity_with_several_levels_is_one_with_a_scale() {
        let said = "Fetching available models...\ngemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-xhigh\tGemini Neon (XHigh)\n\
            gemini-4-neon-low\tGemini Neon (Low)\ngemini-pro-orchestrator-neon\tOrchestrator (Neon)\nclaude-opus-5-5-low\tClaude Opus 5.5 (Low)\n\
            gemini-4-carbon-medium\tGemini Carbon (Medium)\ngemini-4-carbon-low\tGemini Carbon (Low)\n";
        assert_eq!(
            in_short(&models_of_antigravity(said)),
            [
                "gemini-4-neon | Gemini Neon | Low, High, Extra high | high",
                "gemini-pro-orchestrator-neon | Orchestrator (Neon) |  | -",
                "claude-opus-5-5-low | Claude Opus 5.5 (Low) |  | -",
                "gemini-4-carbon | Gemini Carbon | Low, Medium | medium",
            ]
        );
    }

    #[test]
    fn protocols_introduce_themselves() {
        assert_eq!(codex::hello()["clientInfo"]["name"], antigravity::hello()["clientInfo"]["name"]);
    }
}
