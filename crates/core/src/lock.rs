//! The lock that macOS itself keeps (`lock.sh` says how): past the VPN nobody on this Mac gets to Anthropic and OpenAI, or to anything at all. The
//! pause (`cut.rs`) holds whoever works here. The lock stands in the way of all others, also of a browser, and it was there before the VPN fell.
//!
//! It wants the password of this Mac, once when it is put up and once when it is taken away. macOS asks for it in a window of its own, and we never
//! see it. The whole script goes along in the order that is confirmed there: a file could be changed by any program of this account meanwhile.
//! Afterwards nobody can ask the lock for anything, also we cannot. What there is to know of it lies in a folder that everybody may read.
//!
//! Not a proxy that the agents have to go through: git over ssh would go past it, and a box of macOS around them that forbids everything else takes
//! Codex the box of its own, as one does not fit into another. Not a program of ours with all rights, beside agents who run commands. Apple says that
//! programs for many people should not use this firewall (TN3165) but a filter of the network extensions, which knows programs and the names of
//! sites. That would be the better way, and it wants a certificate of Apple's that we do not have.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context as _, Result, anyhow, bail};
use tokio::process::Command;

use crate::core::Core;
use crate::model::{Closes, Lock, Stops};
use crate::{log, note, word};

const SCRIPT: &str = include_str!("lock.sh");
const HERE: &str = "/Library/Application Support/Gorynych";
const END: &str = "END OF THE LOCK";
/// It is tried every minute, and after three without a word something is wrong with it.
const FRESH: Duration = Duration::from_secs(200);

/// For tests: where it lies, and who does what is ordered.
type Hands = fn(&str) -> Command;
static INSTEAD: Mutex<Option<(PathBuf, Hands)>> = Mutex::new(None);

#[doc(hidden)]
pub fn pretend(instead: Option<(PathBuf, Hands)>) {
    *INSTEAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = instead;
}

fn instead() -> Option<(PathBuf, Hands)> {
    INSTEAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
}

/// When it was tried for the last time, by its own clock, and since when we have known that. The second one stands still while the Mac sleeps, as the lock does.
#[derive(Clone, Copy)]
pub(crate) struct Tried {
    at: Option<SystemTime>,
    known: Instant,
}

impl Default for Tried {
    fn default() -> Self {
        Self { at: None, known: Instant::now() }
    }
}

impl Tried {
    /// Whether it holds, as far as anybody knows.
    fn holds(&mut self, at: Option<SystemTime>, now: Instant) -> bool {
        if self.at != at {
            *self = Self { at, known: now };
        }
        at.is_some() && now.saturating_duration_since(self.known) < FRESH
    }
}

/// What it says of itself. `None`: there is none on this Mac.
fn look(tried: &mut Tried) -> Option<Lock> {
    let here = instead().map_or(PathBuf::from(HERE), |(here, _)| here);
    let closes = match std::fs::read_to_string(here.join("scope")).ok()?.trim() {
        "agents" => Closes::Agents,
        "all" => Closes::All,
        _ => return None,
    };
    let at = std::fs::metadata(here.join("holds")).and_then(|about| about.modified()).ok();
    Some(Lock { closes, holds: tried.holds(at, Instant::now()) })
}

/// The app that it belongs to: it goes with it. A build for work on it has no bundle around it.
fn whose() -> Result<PathBuf> {
    let program = std::env::current_exe()?.canonicalize()?;
    let app = program.ancestors().find(|folder| folder.extension().is_some_and(|end| end == "app"));
    let app = app.unwrap_or(&program).to_owned();
    // macOS runs an app from a place of its own until the person has moved it somewhere, and that place is gone with the app.
    anyhow::ensure!(
        !app.to_string_lossy().contains("/AppTranslocation/"),
        word!(
            "Сначала перенеси Горыныча в папку «Программы» и открой его оттуда",
            "First move Gorynych to the Applications folder and open it from there"
        )
    );
    Ok(app)
}

/// Everything that macOS is asked to do with the rights of an administrator. The folder belongs to the administrator from the beginning, and a script that
/// runs at this moment goes on with its old words.
fn order(what: &str) -> String {
    format!(
        "umask 022\nhere='{HERE}'\n[ ! -L \"$here\" ] && /usr/bin/install -d -o root -g wheel -m 755 \"$here\" || exit 2\n\
         /bin/cat > \"$here/lock.new\" << '{END}'\n{SCRIPT}{END}\n/bin/mv \"$here/lock.new\" \"$here/lock.sh\"\n\
         /bin/sh \"$here/lock.sh\" {what}\n"
    )
}

fn in_quotes(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', r"'\''"))
}

/// macOS shows a window and asks for the password. `None`: the person has thought better of it. Otherwise what the script ends with.
async fn as_administrator(order: &str, why: &str) -> Result<Option<i32>> {
    let mut hands = match instead() {
        Some((_, hands)) => hands(order),
        None => {
            let mut hands = Command::new("/usr/bin/osascript");
            hands.args(["-e", "on run what", "-e"]);
            hands.arg("do shell script (item 1 of what) with prompt (item 2 of what) with administrator privileges");
            hands.args(["-e", "end run", order, why]);
            hands
        }
    };
    let done = hands.stdin(Stdio::null()).output().await.context("no osascript")?;
    if done.status.success() {
        return Ok(Some(0));
    }
    let said = String::from_utf8_lossy(&done.stderr);
    // "…: execution error: no vpn (3)"
    let code = said.trim_end().rsplit_once('(').and_then(|(_, end)| end.trim_end_matches(')').parse::<i32>().ok());
    match code.or(done.status.code().filter(|_| instead().is_some())) {
        Some(-128) => Ok(None),
        Some(code) => Ok(Some(code)),
        None => Err(anyhow!("{}", said.trim().lines().next_back().unwrap_or("?").to_owned())),
    }
}

/// The same script without any rights, only to ask whether it could be done.
async fn could(closes: Closes) -> Result<i32> {
    let mut ask = match instead() {
        Some((_, hands)) => hands(&format!("can {}", name_of(closes))),
        None => {
            let mut ask = Command::new("/bin/sh");
            ask.args(["-c", SCRIPT, "lock.sh", "can", name_of(closes)]);
            ask
        }
    };
    let asked = ask.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().await?;
    Ok(asked.code().unwrap_or(1))
}

const fn name_of(closes: Closes) -> &'static str {
    match closes {
        Closes::Agents => "agents",
        Closes::All => "all",
    }
}

/// What the script means by the number that it ends with.
fn words_for(code: i32) -> String {
    match code {
        3 => word!(
            "Anthropic сейчас доступен мимо VPN: он выключен, или через него идёт только часть трафика. Включи VPN и попробуй ещё раз",
            "Right now Anthropic is reached past the VPN: it is off, or only a part of the traffic goes through it. Switch it on and try again"
        )
        .to_owned(),
        4 => word!(
            "Замок не сработал: мимо VPN всё равно можно выйти. Всё возвращено, как было",
            "The lock does not work: one still gets past the VPN. Everything is as it was before"
        )
        .to_owned(),
        5 => word!(
            "С замком этот VPN перестал пропускать. Всё возвращено, как было",
            "With the lock this VPN lets nothing through any more. Everything is as it was before"
        )
        .to_owned(),
        6 => word!(
            "Не видно, где сервер этого VPN. Закрыть весь интернет с ним нельзя: он не смог бы подключиться снова. Сайты Anthropic и OpenAI закрыть можно",
            "The server of this VPN cannot be seen. The whole internet cannot be closed with it: it could not connect again. The sites of Anthropic and OpenAI can be closed"
        )
        .to_owned(),
        code => format!("{} ({code})", word!("macOS не дал поставить замок", "macOS did not let the lock be put up")),
    }
}

impl Core {
    pub fn has_a_lock(&self) -> bool {
        self.lock().lock.is_some()
    }

    /// Every two seconds, and it costs nothing: two small files.
    pub(crate) fn look_at_the_lock(&self) {
        let mut inner = self.lock();
        let lock = look(&mut inner.lock_tried);
        if inner.lock == lock {
            return;
        }
        if let (Some(before), Some(now)) = (inner.lock, lock)
            && before.holds
            && !now.holds
        {
            note!("the lock does not hold any more");
        }
        inner.lock = lock;
        let net = inner.net();
        self.send(crate::model::Push::Net { net });
    }

    /// What stands still from now on while the VPN is gone. Each of them includes the one before. `false`: the person has not given the password.
    pub async fn stop_without_the_vpn(self: &Arc<Self>, what: Stops) -> Result<bool> {
        let there = self.lock().lock.map(|lock| lock.closes);
        let wanted = match what {
            Stops::Nobody | Stops::Agents => None,
            Stops::Sites => Some(Closes::Agents),
            Stops::Everything => Some(Closes::All),
        };
        if there != wanted {
            let is_done = match wanted {
                Some(closes) => self.close_the_lock(closes).await?,
                None => self.open_the_lock().await?,
            };
            self.look_at_the_lock();
            if !is_done {
                return Ok(false);
            }
        }
        // Whoever takes the lock away because the VPN does not come up keeps the pause that they had.
        if what == Stops::Nobody || self.lock().sign.is_none() {
            self.hold_to_the_vpn(what != Stops::Nobody)?;
        }
        Ok(true)
    }

    async fn close_the_lock(&self, closes: Closes) -> Result<bool> {
        let app = whose()?;
        match could(closes).await? {
            0 => {}
            code => bail!(words_for(code)),
        }
        let why = match closes {
            Closes::Agents => word!(
                "Горыныч закроет Anthropic и OpenAI для всех программ, пока VPN выключен.",
                "Gorynych will close Anthropic and OpenAI to all programs while the VPN is off."
            ),
            Closes::All => word!(
                "Горыныч закроет весь интернет на этом Mac, пока VPN выключен.",
                "Gorynych will close the whole internet on this Mac while the VPN is off."
            ),
        };
        let what = format!("close {} {}", name_of(closes), in_quotes(&app));
        match as_administrator(&order(&what), why).await? {
            None => Ok(false),
            Some(0) => {
                log::event("net", &format!("the lock is closed: {}", name_of(closes)));
                Ok(true)
            }
            Some(code) => bail!(words_for(code)),
        }
    }

    async fn open_the_lock(&self) -> Result<bool> {
        let why = word!("Горыныч снимет свой замок с интернета.", "Gorynych will take its lock off the internet.");
        match as_administrator(&order("open"), why).await? {
            None => Ok(false),
            Some(0) => {
                log::event("net", "the lock is open");
                Ok(true)
            }
            Some(code) => {
                bail!("{} ({code})", word!("macOS не дал снять замок", "macOS did not let the lock be taken off"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_order_carries_the_whole_script_and_a_shell_understands_it() {
        let order = order(&format!("close all {}", in_quotes(Path::new("/Applications/It's mine.app"))));
        let (_, from) = order.split_once(&format!("<< '{END}'\n")).unwrap();
        assert_eq!(from.split_once(&format!("{END}\n")).unwrap().0, SCRIPT);
        assert!(order.ends_with("lock.sh\" close all '/Applications/It'\\''s mine.app'\n"), "{order}");
        let reads = std::process::Command::new("/bin/sh").args(["-n", "-c", &order]).output().unwrap();
        assert!(reads.status.success(), "{}", String::from_utf8_lossy(&reads.stderr));
    }

    #[test]
    fn a_lock_that_was_not_tried_for_minutes_does_not_count_as_one_that_holds() {
        let (start, mut tried) = (Instant::now(), Tried::default());
        let at = |seconds| Some(SystemTime::UNIX_EPOCH + Duration::from_secs(seconds));
        let later = |seconds| start + Duration::from_secs(seconds);
        assert!(!tried.holds(None, start), "it has never held");
        assert!(tried.holds(at(60), later(1)));
        assert!(tried.holds(at(60), later(120)));
        assert!(!tried.holds(at(60), later(300)), "nobody has tried it since");
        assert!(tried.holds(at(360), later(301)));
        assert!(!tried.holds(None, later(302)), "it was tried, and somebody got past");
    }
}
