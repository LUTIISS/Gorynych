//! What an account is good for right now: signed in or not, how much is spent, which models it has. All of it comes
//! from the programs themselves and costs nothing: no model is asked, and no login is taken out of its program.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde_json::{Value, json};

use crate::accounts::AccountRef;
use crate::core::Core;
use crate::cut;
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
                    known.models = found.models;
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
        // The same mode as for answers, with everything of the user's left out: it is only asked two questions.
        let mut run = self.command(account)?;
        run.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]);
        run.args(["--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--tools", ""]);
        run.arg("--no-session-persistence").current_dir(self.quiet_folder());
        let mut program = Program::start(run)?;
        for (id, what) in [("models", "initialize"), ("usage", "get_usage")] {
            program.send(&json!({ "type": "control_request", "request_id": id, "request": { "subtype": what } }));
        }
        let answers = collect(&mut program, 2, |message| {
            let response = &message["response"];
            (message["type"] == "control_response")
                .then(|| (id_of(&response["request_id"]), response["response"].clone()))
        });
        let answers = answers.await;
        program.close(PATIENCE).await;
        if let Some(about) = answers.get("models") {
            let list = about["models"].as_array().into_iter().flatten();
            found.models = list.filter_map(|model| model_of(model, "value", "displayName", "description")).collect();
        }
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
        let answers = collect(&mut program, 4, |message| {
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
            let list = models["data"].as_array().into_iter().flatten().filter(|model| model["hidden"] != true);
            found.models = list.filter_map(|model| model_of(model, "id", "displayName", "description")).collect();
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
        let models = String::from_utf8_lossy(&models.stdout).into_owned();
        let models = models.lines().filter_map(|line| line.split_once('\t'));
        found.models =
            models.map(|(id, name)| Model { id: id.trim().into(), name: name.trim().into(), hint: None }).collect();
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
    Some(Model { name: text(name).unwrap_or_else(|| id.clone()), hint: text(hint), id })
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
        assert_eq!(model, Some(Model { id: "opus".into(), name: "opus".into(), hint: Some("Best".into()) }));
    }

    #[test]
    fn protocols_introduce_themselves() {
        assert_eq!(codex::hello()["clientInfo"]["name"], antigravity::hello()["clientInfo"]["name"]);
    }
}
