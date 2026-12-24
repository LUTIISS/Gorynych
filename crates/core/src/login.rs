//! Signing in to a subscription from any device. The program itself does it and keeps the login; what passes through
//! here is a link and a short code.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use serde_json::{Value, json};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::accounts::AccountRef;
use crate::codex;
use crate::core::Core;
use crate::model::{AccountStatus, Login, LoginStep, Push};
use crate::program::{self, Program};
use crate::provider::Provider;
use crate::{say, word};

/// Codes of these services live for about a quarter of an hour.
const PATIENCE: Duration = Duration::from_secs(15 * 60);
/// A sign-in may be called off at the very moment it succeeds.
const CALLED_OFF: Duration = Duration::from_secs(5);

pub struct LoginTask {
    pub login: Login,
    /// The code from the person. Closing it calls the sign-in off.
    code: Option<mpsc::UnboundedSender<String>>,
}

impl Core {
    pub fn start_login(self: &Arc<Self>, account: &str) -> Result<Login> {
        let account = AccountRef::parse(account)?;
        if program::find(account.provider.program()).is_none() {
            bail!(say!(
                "На этом Mac нет программы {}",
                "The program {} is not on this Mac",
                account.provider.program()
            ));
        }
        if !self.accounts().exists(&account) {
            bail!(word!("Такой подписки больше нет", "This subscription is gone"));
        }
        let mut login = Login {
            id: Uuid::new_v4().to_string(),
            account_id: account.id(),
            step: LoginStep::Starting,
            url: None,
            user_code: None,
            wants_code: false,
            problem: None,
            rev: 0,
        };
        let (code, codes) = mpsc::unbounded_channel();
        {
            let mut inner = self.lock();
            login.rev = inner.next_rev();
            // A new try replaces the old one.
            inner.logins.retain(|_, task| task.login.account_id != login.account_id);
            inner.logins.insert(login.id.clone(), LoginTask { login: login.clone(), code: Some(code) });
        }
        self.send(Push::Login { login: login.clone() });
        let (core, id) = (self.clone(), login.id.clone());
        tokio::spawn(async move {
            let at_work = core.at_work();
            let done = tokio::time::timeout(PATIENCE, core.sign_in(&id, &account, codes)).await;
            drop(at_work);
            let problem = match done {
                Ok(Ok(())) => None,
                Ok(Err(error)) => Some(format!("{error:#}")),
                Err(_) => Some(
                    word!("Время на вход вышло. Начни ещё раз", "The time for signing in is over. Start again").into(),
                ),
            };
            while core.lock().checking.contains(&account) {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            core.check(&account).await;
            let signed_in = core.lock().known.get(&account).is_some_and(|known| known.status == AccountStatus::Ready);
            core.change_login(&id, |login| {
                login.step = if signed_in { LoginStep::Done } else { LoginStep::Failed };
                login.problem = (!signed_in).then(|| {
                    problem.unwrap_or_else(|| {
                        word!("Программа вход не приняла", "The program did not accept the sign-in").into()
                    })
                });
            });
        });
        Ok(login)
    }

    pub fn give_code(&self, id: &str, code: &str) -> Result<Login> {
        let inner = self.lock();
        let task = inner
            .logins
            .get(id)
            .context(word!("Этот вход уже закончился. Начни ещё раз", "This sign-in is over. Start again"))?;
        // It goes into the program as one line, so it has to be one.
        let code: String = code.chars().filter(|c| !c.is_whitespace() && !c.is_control()).collect();
        if code.is_empty() {
            bail!(word!("Код пустой", "The code is empty"));
        }
        let sent = task.code.as_ref().is_some_and(|codes| codes.send(code).is_ok());
        if !sent {
            bail!(word!("Этот вход уже закончился. Начни ещё раз", "This sign-in is over. Start again"));
        }
        Ok(task.login.clone())
    }

    /// Its idle programs have just been told to end, and get a moment for that.
    pub(crate) async fn sign_out(&self, account: &AccountRef) {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let Ok(mut run) = self.command(account) else { return };
        run.args(match account.provider {
            Provider::Claude => &["auth", "logout"][..],
            Provider::Codex => &["logout"],
            Provider::Antigravity => return,
        });
        run.current_dir(self.quiet_folder());
        if let Err(problem) = program::ask(run, Duration::from_secs(20)).await {
            eprintln!("{} did not sign out: {problem:#}", account.id());
        }
    }

    pub fn cancel_login(&self, id: &str) {
        if self.lock().logins.remove(id).is_some() {
            self.send(Push::LoginGone { id: id.to_owned() });
        }
    }

    fn change_login(&self, id: &str, change: impl FnOnce(&mut Login)) {
        let mut inner = self.lock();
        let rev = inner.next_rev();
        let Some(task) = inner.logins.get_mut(id) else { return };
        change(&mut task.login);
        task.login.rev = rev;
        if matches!(task.login.step, LoginStep::Done | LoginStep::Failed) {
            task.code = None;
        }
        self.send(Push::Login { login: task.login.clone() });
        if task.login.step == LoginStep::Done {
            inner.logins.remove(id);
        }
    }

    async fn sign_in(&self, id: &str, account: &AccountRef, codes: mpsc::UnboundedReceiver<String>) -> Result<()> {
        match account.provider {
            Provider::Claude => self.sign_in_by_link(id, account, &["auth", "login"], codes).await,
            Provider::Antigravity => self.sign_in_by_link(id, account, &["login", "--no-browser"], codes).await,
            Provider::Codex => self.sign_in_by_code(id, account, codes).await,
        }
    }

    /// The program prints a link and waits for the code that the page behind it gives.
    async fn sign_in_by_link(
        &self,
        id: &str,
        account: &AccountRef,
        arguments: &[&str],
        mut codes: mpsc::UnboundedReceiver<String>,
    ) -> Result<()> {
        let mut run = without_browser(self.command(account)?);
        run.args(arguments).current_dir(self.quiet_folder());
        let mut program = Program::start(run)?;
        let mut last = String::new();
        loop {
            tokio::select! {
                line = program.line() => match line {
                    Some(line) => {
                        if let Some(url) = line.split_whitespace().find(|word| word.starts_with("https://")) {
                            self.change_login(id, |login| {
                                login.step = LoginStep::OpenLink;
                                login.url = Some(url.to_owned());
                                login.wants_code = true;
                            });
                        } else {
                            last = line;
                        }
                    }
                    None => {
                        let words = program.last_words().await;
                        let words = if words.is_empty() { last } else { words };
                        bail!("{}", if words.is_empty() { word!("Программа закрылась, не закончив вход", "The program closed before the sign-in was done").into() } else { words });
                    }
                },
                code = codes.recv() => match code {
                    Some(code) => program.send_line(&code),
                    None => {
                        program.close(CALLED_OFF).await;
                        bail!(word!("Вход отменён", "The sign-in was cancelled"));
                    }
                },
            }
        }
    }

    /// The program gives a code, and the person types it on the page behind the link.
    async fn sign_in_by_code(
        &self,
        id: &str,
        account: &AccountRef,
        mut codes: mpsc::UnboundedReceiver<String>,
    ) -> Result<()> {
        let mut run = self.command(account)?;
        run.arg("app-server").current_dir(self.quiet_folder());
        let mut program = Program::start(run)?;
        let call = |id: u32, method: &str, params: Value| json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        program.send(&call(1, "initialize", codex::hello()));
        program.send(&json!({ "jsonrpc": "2.0", "method": "initialized" }));
        program.send(&call(2, "account/login/start", json!({ "type": "chatgptDeviceCode" })));
        loop {
            let line = tokio::select! {
                line = program.line() => line,
                gone = codes.recv() => match gone {
                    Some(_) => continue,
                    None => {
                        program.close(CALLED_OFF).await;
                        bail!(word!("Вход отменён", "The sign-in was cancelled"));
                    }
                },
            };
            let Some(line) = line else {
                bail!(say!(
                    "Codex закрылся, не закончив вход. {}",
                    "Codex closed before the sign-in was done. {}",
                    program.last_words().await
                ))
            };
            let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
            if message["id"] == 2 {
                if let Some(said) = message["error"]["message"].as_str() {
                    bail!("{said}");
                }
                let text = |key: &str| message["result"][key].as_str().map(str::to_owned);
                self.change_login(id, |login| {
                    login.step = LoginStep::ShowCode;
                    login.url = text("verificationUrl");
                    login.user_code = text("userCode");
                });
            }
            if message["method"] == "account/login/completed" {
                let params = &message["params"];
                if params["success"] == true {
                    program.close(Duration::from_secs(10)).await;
                    return Ok(());
                }
                bail!(
                    "{}",
                    params["error"]
                        .as_str()
                        .unwrap_or(word!("Codex вход не принял", "Codex did not accept the sign-in"))
                );
            }
        }
    }
}

/// The person may be far from this Mac, so nothing should pop up on it. Claude Code opens a browser by itself and has
/// no switch against it.
fn without_browser(run: tokio::process::Command) -> tokio::process::Command {
    const RULE: &str = r#"(version 1)(allow default)(deny process-exec (literal "/usr/bin/open"))"#;
    if std::env::var_os(program::STAND_INS).is_some() {
        return run;
    }
    let run = run.as_std();
    let mut held = tokio::process::Command::new("/usr/bin/sandbox-exec");
    held.args(["-p", RULE]).arg(run.get_program());
    for (name, value) in run.get_envs() {
        match value {
            Some(value) => held.env(name, value),
            None => held.env_remove(name),
        };
    }
    held.process_group(0);
    held
}
