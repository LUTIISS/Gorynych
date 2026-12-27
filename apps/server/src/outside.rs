//! The way in from outside, for a phone. A program of ours (`helpers/tunnel`) keeps a public address and hands over what
//! comes to it through a socket in the data folder. The Mac opens no port, and the relay on the way cannot read
//! anything: what it carries is sealed on the phone and opened here. Who may come in is decided by `guard.rs`.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, anyhow, bail};
use axum::Router;
use gorynych_core::log::{self, Speaker};
use gorynych_core::{Caffeine, say, word};
use hyper::server::conn::http1;
use hyper_util::rt::TokioIo;
use hyper_util::service::TowerToHyperService;
use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt as _, AsyncRead, AsyncWriteExt as _, BufReader};
use tokio::net::UnixListener;
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};
use tokio::task::{AbortHandle, JoinHandle};

use crate::face::Place;
use crate::misses::{self, Diary, Miss};
use crate::pauses::{Pause, Pauses};
use crate::{Door, News, Server, router, sites};

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum Outside {
    /// This build has nothing to open the way with.
    #[default]
    Missing,
    Off,
    Starting,
    /// The person has to sign in at this address, once in half a year.
    SignIn {
        url: String,
    },
    /// In the network of a company somebody has to let the Mac in.
    Approve {
        url: String,
    },
    /// Signed in, and has to allow a public address, once.
    Allow {
        url: String,
    },
    /// The address is known and does not work yet, as far as this Mac can see. The first time it takes minutes. A phone may
    /// get through before that, because names are remembered in different places.
    Opening {
        address: String,
        /// `certificate`, `relay`, `name`, `silence` or `refused`: what is still missing.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
        /// The same in the words of the program.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        problem: Option<String>,
    },
    Open {
        address: String,
        /// When the sign-in to Tailscale ends. Missing when it does not.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        until: Option<Timestamp>,
    },
    Broken {
        problem: String,
    },
}

impl Outside {
    fn address(&self) -> Option<&str> {
        match self {
            Self::Opening { address, .. } | Self::Open { address, .. } => Some(address),
            _ => None,
        }
    }
}

/// What to do with the place in the network when the way is closed.
#[derive(Clone, Copy, PartialEq)]
enum End {
    /// The address stays, and the way opens there again.
    Keep,
    Forget,
}

#[derive(Default)]
pub struct Way {
    now: Mutex<Outside>,
    /// Ends the program that keeps the address.
    stop: Mutex<Option<oneshot::Sender<End>>>,
    /// The work of the last one. It may still be saying goodbye, and takes its folder along.
    last: Mutex<Option<JoinHandle<()>>>,
    awake: Mutex<Option<Caffeine>>,
    /// Since when it is broken.
    broken: Mutex<Option<Timestamp>>,
    /// What was noticed lies in files, and whoever changes one does so alone.
    writing: Mutex<()>,
    /// The last certificates of the address, the newest first. While one is renewed there are lines under both.
    certificates: Mutex<Vec<String>>,
    /// Leads to the program that keeps the address, as long as there is one.
    program: Mutex<Option<mpsc::Sender<Order>>>,
}

/// What is asked of that program.
enum Order {
    Try(Curious),
    /// To open the second port, or to close it, and whoever waits for that.
    Sites(bool, oneshot::Sender<Result<(), String>>),
}

/// The way tried from this end, because somebody who sits at the Mac wants to know whether a phone gets in.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Trial {
    /// Others on the net answer this Mac.
    net: bool,
    /// The relay of Tailscale that it is connected to, by its city.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    relay: Option<String>,
    /// A phone comes to the first by way of the internet, and to the second when it has the app of Tailscale.
    outer: Behind,
    inner: Behind,
}

/// In how many milliseconds the service has answered behind a door, or why it has not.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Behind {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    took: Option<u64>,
    /// `name`, `certificate`, `refused`, `busy` or `silence`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    why: Option<String>,
}

/// What the program that keeps the address says in a line of its own.
#[derive(Deserialize)]
#[serde(untagged)]
enum Said {
    Step(Outside),
    Pause {
        pause: Pause,
    },
    Trial {
        trial: Trial,
    },
    /// Under which certificate the lines to our address are opened from now on.
    Certificate {
        certificate: String,
    },
    /// Whether the second port is open.
    Sites {
        sites: bool,
        #[serde(default)]
        problem: Option<String>,
    },
}

/// Whoever wants to know whether the way is good waits for the answer here.
type Curious = oneshot::Sender<Trial>;

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// As long as in helpers/tunnel/watch.go.
const WORTH_A_WORD: SignedDuration = SignedDuration::from_secs(10);
/// So often it is written down that the way is open: this is how well the moment of a sudden end is known.
const STILL_OPEN: Duration = Duration::from_secs(60);

pub(crate) const HELPER: &str = "gorynych-tunnel";
/// The program ends because its address has not answered for minutes, and wants to be started again (helpers/tunnel/watch.go).
const SILENCE: &str = "silence";
/// Its presence says that the way is to be open.
const ON: &str = "on";
/// How the Mac is called in that network, with which its address begins. The names of all certificates are public, and as `mac` nobody finds it
/// among thousands of others. As `gorynych` one search would list every Mac that has this app.
const NAME: &str = "mac";
/// The name that an address was opened with, for some it is `gorynych`. Without this file it is one from before the app had its name. It stays:
/// phones know the Mac by it, and their keys belong to it.
const NAMED: &str = "name";
const NAME_BEFORE: &str = "fugue";

impl Server {
    pub fn outside(&self) -> Outside {
        locked(&self.way.now).clone()
    }

    /// What stands on the lines that come through this door, as another Mac sees it. At home nothing is sealed.
    pub(crate) fn certificates(&self, door: Door) -> Vec<String> {
        if door == Door::Outside { locked(&self.way.certificates).clone() } else { Vec::new() }
    }

    pub(crate) fn has_a_certificate(&self, new: String) {
        const KEPT: usize = 2;
        let mut known = locked(&self.way.certificates);
        known.retain(|one| *one != new);
        known.insert(0, new);
        known.truncate(KEPT);
    }

    /// Whether the address leads here. Without a way of our own somebody else takes care of it.
    pub(crate) fn is_reached(&self) -> bool {
        use Outside::{Broken, Missing, Open, Opening};
        matches!(self.outside(), Missing | Opening { .. } | Open { .. } | Broken { .. })
    }

    fn tell_outside(&self, now: Outside) {
        if let Some(address) = now.address() {
            // Kept when the way breaks: keys and cookies belong to this name, and it comes back.
            *self.place.write().unwrap_or_else(|poisoned| poisoned.into_inner()) = Place::of(address).map(Arc::new);
        }
        *locked(&self.way.now) = now.clone();
        self.keep_awake();
        self.note(&now);
        self.tell(News::Outside { outside: now });
    }

    /// Remembers since when anybody looks, and how long the way was broken.
    fn note(&self, now: &Outside) {
        let mut broken = locked(&self.way.broken);
        match now {
            Outside::Broken { .. } => _ = broken.get_or_insert_with(Timestamp::now),
            Outside::Open { .. } => {
                let now = Timestamp::now();
                let broken = broken.take();
                self.change_pauses(|pauses| {
                    pauses.since.get_or_insert(now);
                    pauses.open = Some(now);
                    for (begun, why) in [(pauses.closed.take(), "closed"), (broken, "way")] {
                        if let Some(from) = begun.filter(|from| now.duration_since(*from) >= WORTH_A_WORD) {
                            pauses.add(Pause { from, to: now, why: why.into(), load: 0 }, now);
                        }
                    }
                });
            }
            Outside::Off | Outside::Missing => *broken = None,
            _ => {}
        }
    }

    fn change_pauses(&self, change: impl FnOnce(&mut Pauses)) {
        let _alone = locked(&self.way.writing);
        let folder = self.outside_folder();
        let mut pauses = Pauses::read(&folder);
        change(&mut pauses);
        pauses.write(&folder);
    }

    pub(crate) fn pauses(&self) -> Pauses {
        Pauses { closed: None, open: None, ..Pauses::read(&self.outside_folder()) }
    }

    /// What a phone has written down while it did not get through. Whoever looks at the way right now asks for all of it again.
    pub(crate) fn take_diary(&self, diary: Diary, device: &str) {
        let folder = self.outside_folder();
        let alone = locked(&self.way.writing);
        let mut known = misses::read(&folder);
        misses::add(&mut known, diary, device, Timestamp::now());
        misses::write(&folder, &known);
        drop(alone);
        self.tell(News::Outside { outside: self.outside() });
    }

    pub(crate) fn misses(&self) -> Vec<Miss> {
        misses::read(&self.outside_folder())
    }

    /// Goes through both doors as a phone would. It takes as long as the slowest of them, 12 seconds at most (helpers/tunnel/try.go).
    pub(crate) async fn try_the_way(&self) -> Result<Trial> {
        const LONGEST: Duration = Duration::from_secs(20);
        let (tell, told) = oneshot::channel();
        self.order(Order::Try(tell)).await?;
        // It was closed meanwhile, or the program is stuck itself.
        tokio::time::timeout(LONGEST, told).await.ok().and_then(Result::ok).with_context(not_open)
    }

    async fn order(&self, order: Order) -> Result<()> {
        let program = locked(&self.way.program).clone().with_context(not_open)?;
        program.send(order).await.ok().with_context(not_open)
    }

    /// Opens the second port, or closes it (`sites.rs`). The network of Tailscale needs a second or two for that.
    pub(crate) async fn turn_sites(&self, on: bool) -> Result<()> {
        const LONGEST: Duration = Duration::from_secs(20);
        if self.outside() == Outside::Missing {
            // Somebody else takes care of the address, and of its ports.
            return Ok(());
        }
        let (tell, told) = oneshot::channel();
        self.order(Order::Sites(on, tell)).await?;
        let turned = tokio::time::timeout(LONGEST, told).await.ok().and_then(Result::ok).with_context(not_open)?;
        turned.map_err(|problem| {
            anyhow!(say!(
                "Tailscale не открыл второй порт адреса: {problem}",
                "Tailscale did not open the second port of the address: {problem}"
            ))
        })
    }

    /// A phone cannot wake the Mac up. So on the charger it does not fall asleep while the way is open, unless the person
    /// has switched that off. To be called when either of them has changed.
    pub(crate) fn keep_awake(&self) {
        let is_wanted = wants_awake(&self.outside(), self.core.setting("awake").as_ref());
        let mut awake = locked(&self.way.awake);
        if !is_wanted {
            *awake = None;
        } else if awake.is_none() {
            *awake = Caffeine::on_the_charger();
        }
    }

    fn outside_folder(&self) -> PathBuf {
        self.core.data().join("outside")
    }

    /// As the person has left it.
    pub fn open_outside_again(self: &Arc<Self>) {
        let is_wanted = self.outside_folder().join(ON).exists();
        *locked(&self.way.now) = if gorynych_core::helper(HELPER).is_some() { Outside::Off } else { Outside::Missing };
        if is_wanted {
            self.change_pauses(Pauses::begin);
        }
        if is_wanted && let Err(problem) = self.open_outside() {
            self.tell_outside(Outside::Broken { problem: format!("{problem:#}") });
        }
    }

    pub fn open_outside(self: &Arc<Self>) -> Result<()> {
        let helper = gorynych_core::helper(HELPER)
            .context(word!("В этой сборке нет доступа снаружи", "Access from anywhere is not part of this build"))?;
        let mut stop = locked(&self.way.stop);
        if stop.as_ref().is_some_and(|stop| !stop.is_closed()) {
            return Ok(());
        }
        let folder = self.outside_folder();
        prepare(&folder)?;
        let (tell, told) = oneshot::channel();
        *stop = Some(tell);
        drop(stop);
        self.tell_outside(Outside::Starting);
        let mut last = locked(&self.way.last);
        let (server, older) = (self.clone(), last.take());
        *last = Some(tokio::spawn(async move {
            if let Some(older) = older {
                let _ = older.await;
            }
            keep_open(server, helper, folder, told).await;
        }));
        Ok(())
    }

    /// `forget`: also gives the address back. The next one will be another, and no phone will know it.
    pub fn close_outside(&self, forget: bool) -> Result<()> {
        if self.outside() == Outside::Missing {
            bail!(word!("В этой сборке нет доступа снаружи", "Access from anywhere is not part of this build"));
        }
        let folder = self.outside_folder();
        let _ = std::fs::remove_file(folder.join(ON));
        // From now on nobody is meant to come in.
        self.change_pauses(|pauses| (pauses.closed, pauses.open) = (None, None));
        let stop = locked(&self.way.stop).take();
        let end = if forget { End::Forget } else { End::Keep };
        let is_told = stop.is_some_and(|stop| stop.send(end).is_ok());
        if forget && !is_told && folder.exists() {
            std::fs::remove_dir_all(&folder)?;
        }
        self.tell_outside(Outside::Off);
        Ok(())
    }

    /// The app ends, and nobody has closed the way: it opens again at the next start. After a proper goodbye an open page on a
    /// phone asks again at once, instead of waiting for a word from a program that is gone.
    pub(crate) async fn leave_outside(&self) {
        const LONGEST: Duration = Duration::from_secs(2);
        let (now, broken) = (Timestamp::now(), locked(&self.way.broken).take());
        if broken.is_some() || matches!(self.outside(), Outside::Open { .. }) {
            self.change_pauses(|pauses| {
                if let Some(from) = broken.filter(|from| now.duration_since(*from) >= WORTH_A_WORD) {
                    pauses.add(Pause { from, to: now, why: "way".into(), load: 0 }, now);
                }
                (pauses.closed, pauses.open) = (Some(now), None);
            });
        }
        let (stop, last) = (locked(&self.way.stop).take(), locked(&self.way.last).take());
        if let (Some(stop), Some(last)) = (stop, last)
            && stop.send(End::Keep).is_ok()
        {
            let _ = tokio::time::timeout(LONGEST, last).await;
        }
    }
}

fn not_open() -> &'static str {
    word!("Доступ снаружи сейчас не открыт", "Access from anywhere is not open right now")
}

fn wants_awake(way: &Outside, setting: Option<&Value>) -> bool {
    // Also while it is broken: it comes back by itself, and nobody is there to help.
    let is_open = matches!(way, Outside::Opening { .. } | Outside::Open { .. } | Outside::Broken { .. });
    is_open && setting != Some(&Value::Bool(false))
}

/// Here lie the keys of the Mac in that network.
fn prepare(folder: &Path) -> Result<()> {
    std::fs::create_dir_all(folder)?;
    std::fs::set_permissions(folder, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    if !folder.join("node").exists() {
        std::fs::write(folder.join(NAMED), NAME)?;
    }
    Ok(std::fs::write(folder.join(ON), "")?)
}

fn name_in(folder: &Path) -> String {
    std::fs::read_to_string(folder.join(NAMED)).unwrap_or(NAME_BEFORE.into())
}

async fn keep_open(server: Arc<Server>, helper: PathBuf, folder: PathBuf, mut stop: oneshot::Receiver<End>) {
    const LONGEST: Duration = Duration::from_secs(60);
    let mut wait = Duration::from_secs(2);
    match stop.try_recv() {
        Err(oneshot::error::TryRecvError::Empty) => {}
        // Closed again while the last one was still saying goodbye.
        Ok(End::Forget) => return drop(std::fs::remove_dir_all(&folder)),
        _ => return,
    }
    // Whoever has given the last address back has taken the folder along.
    if let Err(problem) = prepare(&folder) {
        return server.tell_outside(Outside::Broken { problem: format!("{problem:#}") });
    }
    loop {
        let began = Instant::now();
        let problem = match run(&server, &helper, &folder, &mut stop).await {
            Ok(None) => return,
            Ok(Some(problem)) => problem,
            Err(problem) => format!("{problem:#}"),
        };
        server.tell_outside(Outside::Broken { problem });
        if began.elapsed() > 10 * LONGEST {
            wait = Duration::from_secs(2);
        }
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            _ = &mut stop => return,
        }
        wait = (2 * wait).min(LONGEST);
    }
}

/// The first lines and not the last: Go names the mistake and the place first, and everybody else who was there after it.
pub(crate) async fn last_words(from: impl AsyncRead + Unpin) -> String {
    const MOST: usize = 40;
    let mut lines = BufReader::new(from).lines();
    let mut kept = Vec::new();
    while let Ok(Some(line)) = lines.next_line().await {
        if kept.len() < MOST {
            kept.push(line);
        }
    }
    kept.join("\n")
}

/// Whoever comes to our page from outside. In HTTP/1.1 alone, as the tunnel offers it: over one line of HTTP/2 a stranger would ask for two hundred
/// things at once. A browser may bring all the cookies that sites of this Mac have put beside ours (`guard.rs`), and Chrome keeps 180 of 4 KB.
pub(crate) async fn at_the_door(listener: UnixListener, door: Router) {
    const LARGEST: usize = 1 << 20;
    loop {
        let Ok((line, _)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        };
        let door = TowerToHyperService::new(door.clone());
        tokio::spawn(async move {
            let _ = http1::Builder::new().max_buf_size(LARGEST).serve_connection(TokioIo::new(line), door).await;
        });
    }
}

/// Nobody comes through the door any more when this is gone.
pub(crate) struct Guests(AbortHandle);

impl Guests {
    pub fn of(door: &JoinHandle<()>) -> Self {
        Self(door.abort_handle())
    }
}

impl Drop for Guests {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// What the program itself has decided is said in the language of the person. The rest are words of macOS and of Tailscale.
fn say_it_ourselves(problem: &mut String) {
    if problem == SILENCE {
        *problem = word!(
            "Адрес слишком долго молчал, подключаюсь к Tailscale заново",
            "The address was silent for too long, connecting to Tailscale anew"
        )
        .into();
    }
}

/// `None` when it was told to stop, otherwise what went wrong.
async fn run(
    server: &Arc<Server>,
    helper: &Path,
    folder: &Path,
    stop: &mut oneshot::Receiver<End>,
) -> Result<Option<String>> {
    let [door, sites] = ["door", "sites"].map(|name| folder.join(name));
    let open = |door: &Path| {
        let _ = std::fs::remove_file(door);
        UnixListener::bind(door).context("no door for the outside")
    };
    let guests = tokio::spawn(at_the_door(open(&door)?, router(server.clone(), Door::Outside)));
    let _guests = Guests::of(&guests);
    let at_the_sites = tokio::spawn(sites::welcome(open(&sites)?, server.clone()));
    let _at_the_sites = Guests::of(&at_the_sites);
    let mut child = Command::new(helper)
        .arg(folder.join("node"))
        .arg(&door)
        .arg(&sites)
        .arg(name_in(folder))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        // It is silent for as long as it lives. When Go ends it, this is where the reason stands.
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context(word!(
            "Не запустилась программа, которая держит адрес",
            "The program that keeps the address did not start"
        ))?;
    let errors = tokio::spawn(last_words(child.stderr.take().context("no errors")?));
    let mut lines = BufReader::new(child.stdout.take().context("no output")?).lines();
    let mut last = String::new();
    let (ask, mut orders) = mpsc::channel(4);
    *locked(&server.way.program) = Some(ask);
    let mut waiting: Vec<Curious> = Vec::new();
    let mut for_sites: Vec<(bool, oneshot::Sender<Result<(), String>>)> = Vec::new();
    let mut still_open = tokio::time::interval(STILL_OPEN);
    loop {
        tokio::select! {
            _ = still_open.tick() => if matches!(server.outside(), Outside::Open { .. }) {
                server.change_pauses(|pauses| pauses.open = Some(Timestamp::now()));
            },
            line = lines.next_line() => match line {
                Ok(Some(line)) => match serde_json::from_str(&line) {
                    Ok(Said::Step(mut now)) => {
                        if let Outside::Broken { problem } = &mut now {
                            log::heard(Speaker::Helper, "tunnel", "the address does not work", problem);
                            say_it_ourselves(problem);
                            last.clone_from(problem);
                        }
                        let is_open = matches!(now, Outside::Open { .. });
                        server.tell_outside(now);
                        // A new program knows nothing of what somebody was looking at.
                        if is_open && server.sites.are_shown() && let Some(input) = &mut child.stdin {
                            let _ = input.write_all(b"sites\n").await;
                        }
                    }
                    Ok(Said::Pause { pause }) => {
                        server.change_pauses(|pauses| pauses.add(pause, Timestamp::now()));
                        // Whoever looks at the way right now asks for the pauses again.
                        server.tell(News::Outside { outside: server.outside() });
                    }
                    Ok(Said::Certificate { certificate }) => server.has_a_certificate(certificate),
                    Ok(Said::Trial { trial }) => waiting.drain(..).for_each(|one| drop(one.send(trial.clone()))),
                    Ok(Said::Sites { sites, problem }) => {
                        let is_meant = |(on, _): &(bool, _)| *on == (sites || problem.is_some());
                        for (_, one) in for_sites.extract_if(.., |one| is_meant(one)) {
                            let _ = one.send(problem.clone().map_or(Ok(()), Err));
                        }
                    }
                    Err(_) => {}
                },
                _ => {
                    let status = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
                    let status = status.ok().and_then(Result::ok).map_or("no status".into(), |status| status.to_string());
                    let words = tokio::time::timeout(Duration::from_secs(3), errors).await;
                    let words = words.ok().and_then(Result::ok).unwrap_or_default();
                    log::heard(Speaker::Helper, "tunnel", &format!("has ended by itself, {status}"), &words);
                    let ended = if last.is_empty() { word!("Программа, которая держит адрес, закрылась", "The program that keeps the address has closed").into() } else { last };
                    return Ok(Some(ended));
                }
            },
            Some(order) = orders.recv() => {
                let word: &[u8] = match order {
                    Order::Try(one) => {
                        waiting.push(one);
                        // One answer is for all who wait.
                        if waiting.len() == 1 { b"try\n" } else { b"" }
                    }
                    Order::Sites(on, one) => {
                        for_sites.push((on, one));
                        if on { b"sites\n" } else { b"no sites\n" }
                    }
                };
                if let Some(input) = &mut child.stdin {
                    let _ = input.write_all(word).await;
                }
            }
            end = &mut *stop => {
                let mut input = child.stdin.take();
                if end == Ok(End::Forget) && let Some(input) = &mut input {
                    let _ = input.write_all(b"forget\n").await;
                }
                // It ends when nobody speaks to it.
                drop(input);
                let _ = tokio::time::timeout(Duration::from_secs(12), child.wait()).await;
                if end == Ok(End::Forget) {
                    let _ = child.kill().await;
                    std::fs::remove_dir_all(folder)?;
                }
                return Ok(None);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_keeps_the_name_that_it_was_opened_with() {
        let dir = tempfile::tempdir().unwrap();
        let [old, new] = ["old", "new"].map(|name| dir.path().join(name));
        std::fs::create_dir_all(old.join("node")).unwrap();
        for folder in [&old, &new] {
            prepare(folder).unwrap();
        }
        std::fs::create_dir(new.join("node")).unwrap();
        prepare(&new).unwrap();
        assert_eq!((name_in(&old).as_str(), name_in(&new).as_str()), ("fugue", "mac"));
        std::fs::write(new.join(NAMED), "gorynych").unwrap();
        prepare(&new).unwrap();
        assert_eq!(name_in(&new), "gorynych", "as it was called up to 0.14");
    }

    #[test]
    fn what_the_program_says_of_its_certificate_is_understood() {
        let said = serde_json::from_str::<Said>(r#"{"certificate":"p5N7"}"#).unwrap();
        assert!(matches!(said, Said::Certificate { certificate } if certificate == "p5N7"));
        let program = include_str!("../../../helpers/tunnel/seal.go");
        assert!(program.contains(r#"map[string]string{"certificate": certificate}"#));
    }

    #[test]
    fn what_the_program_says_of_its_second_port_is_understood() {
        let read = |line: &str| match serde_json::from_str::<Said>(line).unwrap() {
            Said::Sites { sites, problem } => (sites, problem),
            _ => panic!("{line}"),
        };
        assert_eq!(read(r#"{"sites":true}"#), (true, None));
        assert_eq!(
            read(r#"{"sites":false,"problem":"port 8443 is not allowed"}"#).1.unwrap(),
            "port 8443 is not allowed"
        );
        let program = include_str!("../../../helpers/tunnel/sites.go");
        assert!(program.contains(r#"`json:"sites"`"#) && program.contains(r#"`json:"problem,omitempty"`"#));
        let orders = include_str!("../../../helpers/tunnel/main.go");
        assert!(orders.contains(r#"case "sites":"#) && orders.contains(r#"case "no sites":"#));
    }

    /// A site of this Mac can put its cookies beside ours, and Chrome sends as many as it keeps.
    #[tokio::test]
    async fn the_door_opens_with_all_the_cookies_of_a_browser_and_hears_one_question_at_a_time() {
        use tokio::io::AsyncReadExt as _;
        let dir = tempfile::tempdir().unwrap();
        let door = dir.path().join("door");
        let page = Router::new().fallback(async || "the page");
        tokio::spawn(at_the_door(UnixListener::bind(&door).unwrap(), page));
        let ask = async |words: &str| {
            let mut line = tokio::net::UnixStream::connect(&door).await.unwrap();
            let _ = line.write_all(words.as_bytes()).await;
            let mut heard = Vec::new();
            let _ = tokio::time::timeout(Duration::from_secs(5), line.read_to_end(&mut heard)).await;
            String::from_utf8_lossy(&heard).into_owned()
        };
        let cookies: String = (0..180).map(|number| format!("c{number}={}; ", "x".repeat(4090))).collect();
        let heard = ask(&format!("GET / HTTP/1.1\r\nHost: x\r\nCookie: {cookies}\r\nConnection: close\r\n\r\n")).await;
        assert!(heard.starts_with("HTTP/1.1 200") && heard.ends_with("the page"), "{heard}");
        // HTTP/2 begins like this, and an answer to it would begin with a frame.
        let heard = ask("PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n\0\0\0\u{4}\0\0\0\0\0").await;
        assert!(heard.is_empty() || heard.starts_with("HTTP/1.1 4"), "{heard:?}");
    }

    #[test]
    fn a_new_beginning_after_a_silence_is_told_in_the_language_of_the_person() {
        let program = include_str!("../../../helpers/tunnel/main.go");
        assert!(program.contains(&format!("say(said{{Step: \"broken\", Problem: \"{SILENCE}\"}})")));
        let [mut ours, mut theirs] = [SILENCE.to_owned(), "the relay is gone".to_owned()];
        say_it_ourselves(&mut ours);
        say_it_ourselves(&mut theirs);
        assert!(ours.contains("Tailscale") && ours != SILENCE, "{ours}");
        assert_eq!(theirs, "the relay is gone");
    }

    #[test]
    fn the_mac_stays_awake_only_while_a_phone_can_come() {
        let open = Outside::Open { address: "https://a.example".into(), until: None };
        let broken = Outside::Broken { problem: "no net".into() };
        for way in [&open, &broken] {
            assert!(wants_awake(way, None) && wants_awake(way, Some(&Value::Bool(true))));
            assert!(!wants_awake(way, Some(&Value::Bool(false))), "the person has switched it off");
        }
        for way in [Outside::Missing, Outside::Off, Outside::Starting, Outside::SignIn { url: "x".into() }] {
            assert!(!wants_awake(&way, None), "{way:?}");
        }
    }
}
