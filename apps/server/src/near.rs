//! The way in through the network at home, for a phone whose owner cannot or does not want to use Tailscale. A program of ours (`helpers/tunnel/home.go`)
//! listens there, and hands over what comes to it through a socket in the data folder, as the one with the address on the internet does (`outside.rs`).
//! Nothing of it leaves the flat, and away from home there is no way in.
//!
//! It is only open in networks that the person has called a home: a Mac goes to cafés as well. Which one it is that program tells by the router.
//! Nobody public signs for a name that ends with `.local`, so this Mac signs for itself, and a device has to learn once to believe it (`believe.rs`).
//! Everything after that is the same as from outside: a link once, then the face.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard, RwLock};
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use gorynych_core::log::{self, Speaker};
use gorynych_core::{say, word};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;

use crate::face::Place;
use crate::outside::{Guests, HELPER, at_the_door, last_words};
use crate::{Door, News, Server, believe, router};

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(tag = "near", rename_all = "snake_case")]
pub enum Near {
    /// This build has nothing to open the way with.
    #[default]
    Missing,
    Off,
    Starting,
    Open {
        address: String,
    },
    /// The Mac is in a network that the person has not called a home, and nothing listens there.
    Elsewhere,
    /// It is in no network at all.
    Offline,
    Broken {
        problem: String,
    },
}

/// What the page is told: how the way is, and what a device needs in order to believe this Mac.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct NearNow {
    #[serde(flatten)]
    pub now: Near,
    /// Where a device begins that does not believe this Mac yet.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps: Option<String>,
    /// The beginning of the fingerprint of the certificate, for eyes that want to compare.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark: Option<String>,
    /// When a device has last come that believes this Mac: only then does it speak to us at all.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub came: Option<Timestamp>,
}

#[derive(Default)]
pub struct Way {
    now: Mutex<Near>,
    place: RwLock<Option<Arc<Place>>>,
    came: Mutex<Option<Timestamp>>,
    /// Ends the program that keeps the door.
    stop: Mutex<Option<oneshot::Sender<()>>>,
    last: Mutex<Option<JoinHandle<()>>>,
    /// "This network is a home as well."
    here: Mutex<Option<mpsc::Sender<()>>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Its presence says that the way is to be open.
const ON: &str = "on";
/// The address of a phone has the port in it, so it stays the same.
const PORT: &str = "port";
/// The devices whose page is at the address at home.
const PAGES: &str = "pages.json";
/// Another account of this Mac may have a door of its own.
const PORTS: std::ops::Range<u16> = 8850..8860;
/// So often it is noticed at most that somebody has come.
const A_WHILE: Duration = Duration::from_secs(5);

impl Server {
    pub fn near(&self) -> Near {
        locked(&self.near.now).clone()
    }

    pub(crate) fn near_place(&self) -> Option<Arc<Place>> {
        self.near.place.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }

    fn near_folder(&self) -> PathBuf {
        self.core.data().join("near")
    }

    pub(crate) fn near_now(&self) -> NearNow {
        let now = self.near();
        let is_open = matches!(now, Near::Open { .. });
        let steps = self.near_place().filter(|_| is_open).map(|place| format!("http://{}", place.host));
        let mark = believe::Root::in_folder(&self.near_folder()).ok().filter(|_| is_open).map(|root| root.mark());
        NearNow { now, steps, mark, came: *locked(&self.near.came) }
    }

    /// Where a device opens the page that believes this Mac.
    pub(crate) fn near_address(&self) -> Result<String> {
        let place = self.near_place().filter(|_| matches!(self.near(), Near::Open { .. }));
        Ok(place.context(is_closed())?.origin.clone())
    }

    /// A touch on a notice leads to the page that has asked for it, and that of a device at home is at the address at home.
    pub(crate) fn has_its_page_near(&self, device: &str, is_near: bool) -> Result<()> {
        let file = self.near_folder().join(PAGES);
        let mut near: Vec<String> = read_list(&file);
        if near.iter().any(|one| one == device) != is_near {
            if is_near {
                near.push(device.to_owned())
            } else {
                near.retain(|one| one != device)
            }
            std::fs::write(file, serde_json::to_vec(&near)?)?;
        }
        Ok(())
    }

    /// Where the page of a device is, without which a notice cannot lead anywhere.
    pub(crate) fn page_of(&self, device: &str) -> Option<String> {
        let is_near = read_list(&self.near_folder().join(PAGES)).iter().any(|one| one == device);
        let place = if is_near { self.near_place() } else { self.place() };
        place.map(|place| place.origin.clone())
    }

    /// For AirDrop. It lies in the folder of the way, and goes with it.
    pub(crate) fn profile_for_a_device(&self) -> Result<PathBuf> {
        let folder = self.near_folder();
        let file = folder.join(believe::PROFILE);
        std::fs::write(&file, believe::Root::in_folder(&folder)?.profile())?;
        Ok(file)
    }

    fn tell_near(&self, now: Near) {
        if let Near::Open { address } = &now {
            // It stays when the door is closed: keys and cookies belong to this name, and the Mac comes home again.
            *self.near.place.write().unwrap_or_else(|poisoned| poisoned.into_inner()) =
                Place::of(address).map(Arc::new);
        }
        *locked(&self.near.now) = now;
        self.tell(News::Near { near: self.near_now() });
    }

    /// Somebody has spoken to us through the sealed door, so their device believes this Mac.
    pub(crate) fn somebody_came_near(&self) {
        let now = Timestamp::now();
        let mut came = locked(&self.near.came);
        if came.is_some_and(|before| now.duration_since(before).unsigned_abs() < A_WHILE) {
            return;
        }
        *came = Some(now);
        drop(came);
        self.tell(News::Near { near: self.near_now() });
    }

    /// As the person has left it.
    pub fn open_near_again(self: &Arc<Self>) {
        *locked(&self.near.now) = if gorynych_core::helper(HELPER).is_some() { Near::Off } else { Near::Missing };
        if self.near_folder().join(ON).exists()
            && let Err(problem) = self.open_near()
        {
            self.tell_near(Near::Broken { problem: format!("{problem:#}") });
        }
    }

    pub fn open_near(self: &Arc<Self>) -> Result<()> {
        let helper = gorynych_core::helper(HELPER).context(not_in_this_build())?;
        let mut stop = locked(&self.near.stop);
        if stop.as_ref().is_some_and(|stop| !stop.is_closed()) {
            return Ok(());
        }
        let folder = self.near_folder();
        prepare(&folder)?;
        let (tell, told) = oneshot::channel();
        *stop = Some(tell);
        drop(stop);
        self.tell_near(Near::Starting);
        let mut last = locked(&self.near.last);
        let (server, older) = (self.clone(), last.take());
        *last = Some(tokio::spawn(async move {
            if let Some(older) = older {
                let _ = older.await;
            }
            keep_open(server, helper, folder, told).await;
        }));
        Ok(())
    }

    /// `forget`: also throws away what devices believe. The next one is another, and each of them has to learn it anew.
    pub async fn close_near(&self, forget: bool) -> Result<()> {
        if self.near() == Near::Missing {
            bail!(not_in_this_build());
        }
        let folder = self.near_folder();
        let _ = std::fs::remove_file(folder.join(ON));
        self.leave_near().await;
        if forget {
            *self.near.place.write().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
            if folder.exists() {
                std::fs::remove_dir_all(&folder)?;
            }
        }
        self.tell_near(Near::Off);
        Ok(())
    }

    /// The network in which the Mac is right now is a home as well.
    pub(crate) async fn is_at_home_here(&self) -> Result<()> {
        let program = locked(&self.near.here).clone();
        program.context(is_closed())?.send(()).await.ok().context(is_closed())
    }

    /// The app ends, and the way opens again at the next start.
    pub(crate) async fn leave_near(&self) {
        const LONGEST: Duration = Duration::from_secs(2);
        let (stop, last) = (locked(&self.near.stop).take(), locked(&self.near.last).take());
        if let (Some(stop), Some(last)) = (stop, last)
            && stop.send(()).is_ok()
        {
            let _ = tokio::time::timeout(LONGEST, last).await;
        }
    }
}

fn read_list(file: &Path) -> Vec<String> {
    std::fs::read(file).ok().and_then(|said| serde_json::from_slice(&said).ok()).unwrap_or_default()
}

fn is_closed() -> &'static str {
    word!("Дверь в домашнюю сеть сейчас закрыта", "The door to the home network is closed right now")
}

fn not_in_this_build() -> &'static str {
    word!("В этой сборке нет доступа из домашней сети", "Access from the home network is not part of this build")
}

fn prepare(folder: &Path) -> Result<()> {
    std::fs::create_dir_all(folder)?;
    std::fs::set_permissions(folder, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    if !folder.join(PORT).exists() {
        let is_free = |port: &u16| std::net::TcpListener::bind((std::net::Ipv4Addr::UNSPECIFIED, *port)).is_ok();
        let port = { PORTS }.find(is_free).context(word!(
            "Все порты для домашней сети заняты другими программами",
            "All ports for the home network are taken by other programs"
        ))?;
        std::fs::write(folder.join(PORT), port.to_string())?;
    }
    Ok(std::fs::write(folder.join(ON), "")?)
}

/// How this Mac is called in its network. macOS says it there by itself (Bonjour), and changes it when another device has the same.
async fn name_in_the_network() -> Result<String> {
    // Elsewhere the first part of its own name is what others see (Avahi).
    let ask: &[&str] =
        if cfg!(target_os = "macos") { &["/usr/sbin/scutil", "--get", "LocalHostName"] } else { &["hostname", "-s"] };
    let said = Command::new(ask[0]).args(&ask[1..]).output().await?;
    let name = String::from_utf8_lossy(&said.stdout).trim().to_lowercase();
    let is_a_name = !name.is_empty() && name.chars().all(|one| one.is_ascii_alphanumeric() || one == '-');
    anyhow::ensure!(is_a_name, word!("У этого Mac нет имени в сети", "This Mac has no name in the network"));
    Ok(format!("{name}.local"))
}

async fn keep_open(server: Arc<Server>, helper: PathBuf, folder: PathBuf, mut stop: oneshot::Receiver<()>) {
    const LONGEST: Duration = Duration::from_secs(60);
    let mut wait = Duration::from_secs(2);
    loop {
        let began = tokio::time::Instant::now();
        let problem = match run(&server, &helper, &folder, &mut stop).await {
            Ok(None) => return,
            Ok(Some(problem)) => problem,
            Err(problem) => format!("{problem:#}"),
        };
        *locked(&server.near.here) = None;
        server.tell_near(Near::Broken { problem });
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

/// `None` when it was told to stop, otherwise what went wrong.
async fn run(
    server: &Arc<Server>,
    helper: &Path,
    folder: &Path,
    stop: &mut oneshot::Receiver<()>,
) -> Result<Option<String>> {
    // The name may have changed since the last time, and what devices believe is good for one name only.
    const AGAIN: Duration = Duration::from_secs(60);
    let name = name_in_the_network().await?;
    let port = std::fs::read_to_string(folder.join(PORT)).context("no port")?;
    let [door, steps] = ["door", "steps"].map(|name| folder.join(name));
    let app = tokio::spawn(at_the_door(open(&door)?, router(server.clone(), Door::Near)));
    let _app = Guests::of(&app);
    let at_the_steps = tokio::spawn(at_the_door(open(&steps)?, believe::routes(folder, &name, port.trim())));
    let _at_the_steps = Guests::of(&at_the_steps);
    let mut child = Command::new(helper)
        .arg("near")
        .args([folder, &door, &steps])
        .args([&name, port.trim()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context(word!(
            "Не запустилась программа, которая держит дверь в домашнюю сеть",
            "The program that keeps the door to the home network did not start"
        ))?;
    let errors = tokio::spawn(last_words(child.stderr.take().context("no errors")?));
    let mut lines = BufReader::new(child.stdout.take().context("no output")?).lines();
    let (tell, mut here) = mpsc::channel(1);
    *locked(&server.near.here) = Some(tell);
    // Whoever switches it on is at home.
    if !folder.join("homes.json").exists()
        && let Some(input) = &mut child.stdin
    {
        let _ = input.write_all(b"here\n").await;
    }
    let mut look = tokio::time::interval(AGAIN);
    loop {
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(line)) => if let Ok(now) = serde_json::from_str::<Near>(&line) {
                    if let Near::Broken { problem } = &now {
                        log::heard(Speaker::Helper, "tunnel", "the door at home does not open", problem);
                    }
                    server.tell_near(now);
                },
                _ => {
                    let words = tokio::time::timeout(Duration::from_secs(3), errors).await;
                    let words = words.ok().and_then(Result::ok).unwrap_or_default();
                    log::heard(Speaker::Helper, "tunnel", "the one at home has ended by itself", &words);
                    let first = words.lines().next().unwrap_or("no word");
                    return Ok(Some(say!(
                        "Программа, которая держит дверь, закрылась: {first}",
                        "The program that keeps the door has closed: {first}"
                    )));
                }
            },
            Some(()) = here.recv() => if let Some(input) = &mut child.stdin {
                let _ = input.write_all(b"here\n").await;
            },
            _ = look.tick() => if name_in_the_network().await.is_ok_and(|now| now != name) {
                return Ok(Some(word!(
                    "Mac теперь зовётся в сети иначе, открываю дверь под новым именем",
                    "This Mac has another name in the network now, opening the door under that one"
                ).into()));
            },
            _ = &mut *stop => {
                *locked(&server.near.here) = None;
                // It ends when nobody speaks to it.
                drop(child.stdin.take());
                let _ = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
                return Ok(None);
            }
        }
    }
}

fn open(door: &Path) -> Result<tokio::net::UnixListener> {
    let _ = std::fs::remove_file(door);
    tokio::net::UnixListener::bind(door).context("no door for the network at home")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_program_says_of_its_door_is_understood() {
        let read = |line: &str| serde_json::from_str::<Near>(line).unwrap();
        let address = "https://the-mac.local:8850".to_owned();
        assert_eq!(
            read(r#"{"near":"open","address":"https://the-mac.local:8850"}"#),
            Near::Open { address: address.clone() }
        );
        assert_eq!(read(r#"{"near":"elsewhere"}"#), Near::Elsewhere);
        assert_eq!(read(r#"{"near":"offline"}"#), Near::Offline);
        assert_eq!(
            read(r#"{"near":"broken","problem":"address already in use"}"#),
            Near::Broken { problem: "address already in use".into() }
        );
        let program = include_str!("../../../helpers/tunnel/near/door.go");
        for word in ["\"open\"", "\"elsewhere\"", "\"offline\"", "\"broken\""] {
            assert!(program.contains(&format!("State{{Near: {word}")), "{word}");
        }
        assert!(include_str!("../../../helpers/tunnel/home.go").contains(r#"orders.Text() == "here""#));
        // The key of a device belongs to this name, and the browser says it with its port.
        let place = Place::of(&address).unwrap();
        assert_eq!((place.name.as_str(), place.host.as_str()), ("the-mac.local", "the-mac.local:8850"));
    }

    #[tokio::test]
    async fn a_touch_on_a_notice_leads_to_the_page_that_has_asked_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let core = gorynych_core::core::Core::open(&gorynych_core::Paths::new(dir.path().join("data"))).unwrap();
        let server = Server::new(core, 8800, Some("https://hq.example.com"));
        std::fs::create_dir_all(server.near_folder()).unwrap();
        server.tell_near(Near::Open { address: "https://the-mac.local:8850".into() });
        server.has_its_page_near("phone", true).unwrap();
        server.has_its_page_near("other", false).unwrap();
        let page = |device: &str| server.page_of(device).unwrap();
        assert_eq!(
            (page("phone").as_str(), page("other").as_str()),
            ("https://the-mac.local:8850", "https://hq.example.com")
        );
        // It has asked anew from the address on the internet.
        server.has_its_page_near("phone", false).unwrap();
        assert_eq!(page("phone"), "https://hq.example.com");
    }

    #[test]
    fn the_port_stays_the_one_that_phones_know() {
        let dir = tempfile::tempdir().unwrap();
        prepare(dir.path()).unwrap();
        let port = std::fs::read_to_string(dir.path().join(PORT)).unwrap();
        assert!(PORTS.contains(&port.parse().unwrap()));
        let _taken = std::net::TcpListener::bind(("0.0.0.0", port.parse::<u16>().unwrap())).unwrap();
        prepare(dir.path()).unwrap();
        assert_eq!(std::fs::read_to_string(dir.path().join(PORT)).unwrap(), port);
        let other = tempfile::tempdir().unwrap();
        prepare(other.path()).unwrap();
        assert_ne!(std::fs::read_to_string(other.path().join(PORT)).unwrap(), port, "another account of this Mac");
    }
}
