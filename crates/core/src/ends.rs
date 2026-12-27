//! How the last run has ended, and what the next one makes of it. An answer that breaks off with the app is nobody's wish, so it
//! goes on by itself: after our own update always, after a restart of the Mac or a sudden end when nobody can have gone on in
//! another way since. Whoever has closed the app has been told what breaks off, and finds a button at it.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use anyhow::Result;

use crate::core::Core;
use crate::fallen;
use crate::log;
use crate::member::Order;
use crate::model::MemberState;
use crate::processes;
use crate::word;

/// Its time is the last one at which somebody was at work or the app has ended, and in it stands how it has ended. Nothing: all of
/// a sudden.
const SIGN: &str = "last-sign";
/// The last times that it was all of a sudden, for whoever wants to know (health.rs).
const ENDS: &str = "sudden-ends";
const MOST_ENDS: usize = 20;
/// Later the person has gone on in another way, or does not remember what it was about.
const NOT_LONG: Duration = Duration::from_secs(60 * 60);
/// A Mac that restarts at night waits for its password until the morning, and nobody can do anything on it before. After more
/// than a day the work is another one.
const A_DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// The setting of whoever does not want it.
const SETTING: &str = "goOn";

/// Why the app ends, as far as it knows itself.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Leaving {
    /// The Mac is shutting down, or somebody has ended it from outside, in the Dock for example.
    #[default]
    Unknown,
    /// The person has said so.
    Closed,
    /// Only to come back as the newer version.
    Renewed,
}

impl Leaving {
    fn word(self) -> &'static str {
        match self {
            Self::Unknown => "ended",
            Self::Closed => "closed",
            Self::Renewed => "renewed",
        }
    }
}

/// What lies between the last run and this one.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Between {
    Closed,
    Renewed,
    Restarted,
    Sudden,
}

impl Between {
    /// `kept` and `at`: what the last run has left, and when. `booted`: since when this Mac is on.
    fn read(kept: &str, at: SystemTime, booted: Option<SystemTime>) -> Self {
        let is_on_since_then = booted.is_none_or(|booted| booted <= at);
        match kept.trim() {
            "renewed" => Self::Renewed,
            "closed" => Self::Closed,
            "ended" if is_on_since_then => Self::Closed,
            _ if is_on_since_then => Self::Sudden,
            _ => Self::Restarted,
        }
    }

    /// `ago`: how long the last run is over. `here`: how long the person has been signed in to this Mac, as far as it is known.
    fn goes_on(self, ago: Duration, here: Option<Duration>) -> bool {
        match self {
            Self::Closed => false,
            Self::Renewed => true,
            Self::Sudden => ago <= NOT_LONG,
            Self::Restarted => ago <= A_DAY && here.unwrap_or(ago) <= NOT_LONG,
        }
    }

    /// Stands at the end of the answer. `goes_on`: and right after it the answer goes on.
    pub(crate) fn in_words(self, goes_on: bool) -> &'static str {
        match (self, goes_on) {
            (Self::Closed, _) => {
                word!("Горыныч был закрыт, и ответ оборвался", "Gorynych was closed, and the answer broke off")
            }
            (Self::Renewed, true) => word!(
                "Горыныч обновился. Продолжаю с того же места",
                "Gorynych was updated. Going on from the same place"
            ),
            (Self::Renewed, false) => {
                word!("Горыныч обновился, и ответ оборвался", "Gorynych was updated, and the answer broke off")
            }
            (Self::Restarted, true) => word!(
                "Mac перезагрузился. Продолжаю с того же места",
                "The Mac was restarted. Going on from the same place"
            ),
            (Self::Restarted, false) => {
                word!("Mac перезагрузился, и ответ оборвался", "The Mac was restarted, and the answer broke off")
            }
            (Self::Sudden, true) => word!(
                "Горыныч неожиданно закрылся. Продолжаю с того же места",
                "Gorynych ended unexpectedly. Going on from the same place"
            ),
            (Self::Sudden, false) => word!(
                "Горыныч неожиданно закрылся, и ответ оборвался",
                "Gorynych ended unexpectedly, and the answer broke off"
            ),
        }
    }
}

#[cfg(target_os = "macos")]
fn booted() -> Option<SystemTime> {
    // SAFETY: the kernel fills in one struct of plain numbers, and is told how large it is.
    unsafe {
        let mut at: libc::timeval = std::mem::zeroed();
        let mut size = size_of::<libc::timeval>();
        let name = c"kern.boottime".as_ptr();
        let done = libc::sysctlbyname(name, (&raw mut at).cast(), &mut size, std::ptr::null_mut(), 0);
        (done == 0).then(|| SystemTime::UNIX_EPOCH + Duration::from_secs(at.tv_sec.unsigned_abs()))
    }
}

#[cfg(not(target_os = "macos"))]
fn booted() -> Option<SystemTime> {
    None
}

/// Whether an answer with this at its end went on by itself: somebody else tells what has happened.
pub(crate) fn went_on(problem: &str) -> bool {
    [Between::Renewed, Between::Restarted, Between::Sudden].iter().any(|between| between.in_words(true) == problem)
}

/// When the app has ended all of a sudden, the last ones.
pub(crate) fn sudden_ends(core: &Core) -> Result<Vec<String>> {
    let kept = core.lock().store.own(ENDS)?;
    Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
}

/// How the last run has ended, and whether what broke off with it goes on by itself.
pub(crate) fn last_end(data: &Path) -> (Between, bool) {
    let sign = data.join(SIGN);
    // Only a version from before this leaves none, so there has been an update since.
    let Ok(at) = std::fs::metadata(&sign).and_then(|about| about.modified()) else { return (Between::Renewed, true) };
    let between = Between::read(&std::fs::read_to_string(&sign).unwrap_or_default(), at, booted());
    let here = || signed_in().map(|since| since.elapsed().unwrap_or_default());
    (between, between.goes_on(at.elapsed().unwrap_or_default(), (between == Between::Restarted).then(here).flatten()))
}

/// Since when the person has been here: macOS begins their first program when they have typed the password.
fn signed_in() -> Option<SystemTime> {
    let first = processes::all().iter().map(|one| one.born).filter(|born| *born > 0).min()?;
    Some(SystemTime::UNIX_EPOCH + Duration::from_micros(first.unsigned_abs()))
}

impl Core {
    pub(crate) fn note_a_sudden_end(&self) -> Result<()> {
        let at = std::fs::metadata(self.data().join(SIGN)).and_then(|about| about.modified())?;
        fallen::tell(at);
        let mut ends = sudden_ends(self)?;
        ends.push(jiff::Timestamp::try_from(at)?.to_string());
        let ends = &ends[ends.len().saturating_sub(MOST_ENDS)..];
        self.lock().store.write(|to| to.keep_own(ENDS, &serde_json::to_vec(ends)?))
    }

    /// Somebody is at work right now. After a sudden end this says when that was.
    pub(crate) fn give_a_sign(&self) {
        // While the app is closing, why it does so is about to be written there.
        if !self.is_closing() {
            let _ = std::fs::write(self.data().join(SIGN), "");
        }
    }

    pub(crate) fn note_the_end(&self, why: Leaving) {
        log::event("app", why.word());
        let _ = std::fs::write(self.data().join(SIGN), why.word());
    }

    /// Whether an answer that breaks off with the app goes on by itself after it.
    pub fn may_go_on(&self) -> bool {
        self.setting(SETTING) != Some(false.into())
    }

    /// Everybody who has something to do after a start, one after another: each of their programs takes hundreds of megabytes,
    /// and a Mac that has just been switched on has enough to do.
    pub(crate) fn begin_again(self: &Arc<Self>, members: Vec<String>) {
        const EACH: Duration = Duration::from_millis(400);
        const LONGEST: u32 = 50;
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            for id in members {
                let Some(core) = core.upgrade() else { return };
                core.order(&id, Order::Wake);
                for _ in 0..LONGEST {
                    tokio::time::sleep(EACH).await;
                    if core.state_of(&id) != MemberState::Starting {
                        break;
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::Said;
    use crate::core::steps::chat_of;
    use crate::model::{Body, ChatEvent, Push, TurnStatus};

    #[test]
    fn what_was_between_two_runs_is_read_from_the_last_sign_and_the_clock_of_the_mac() {
        let at = |minutes: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(60 * minutes);
        let read = |kept: &str, booted: u64| Between::read(kept, at(100), Some(at(booted)));
        assert_eq!((read("renewed", 10), read("closed", 10)), (Between::Renewed, Between::Closed));
        assert_eq!((read("", 10), read("", 101)), (Between::Sudden, Between::Restarted));
        // From outside: the Dock, or a Mac that was shutting down.
        assert_eq!((read("ended", 10), read("ended", 101)), (Between::Closed, Between::Restarted));
        // Whoever has closed it and has gone to bed does not find it at work in the morning.
        assert_eq!(read("closed", 101), Between::Closed);
        assert!(booted().is_none_or(|booted| booted < SystemTime::now()));
    }

    #[test]
    fn after_an_update_it_always_goes_on_and_otherwise_only_when_it_was_not_long_ago() {
        let [minute, night, days] = [60, 7 * 3600, 48 * 3600].map(Duration::from_secs);
        for ago in [minute, night, days] {
            assert!(Between::Renewed.goes_on(ago, None) && !Between::Closed.goes_on(ago, None));
        }
        assert!(Between::Sudden.goes_on(minute, None) && !Between::Sudden.goes_on(night, None));
        // The Mac has restarted at midnight and has waited for its password until the morning.
        assert!(Between::Restarted.goes_on(night, Some(minute)));
        assert!(!Between::Restarted.goes_on(night, Some(night)), "somebody has been here all the time without the app");
        assert!(!Between::Restarted.goes_on(days, Some(minute)), "after a weekend the work is another one");
        assert!(Between::Restarted.goes_on(minute, None) && !Between::Restarted.goes_on(night, None));
        assert!(
            signed_in().is_none_or(|since| booted().is_none_or(|booted| booted <= since) && since < SystemTime::now())
        );
        for between in [Between::Renewed, Between::Restarted, Between::Sudden] {
            assert!(between.in_words(true).contains("Продолжаю") && between.in_words(false).contains("оборвался"));
        }
    }

    /// Its turn comes in this very moment: to look around in a folder before that takes seconds on a drive that sleeps.
    #[tokio::test(flavor = "multi_thread")]
    async fn an_answer_that_was_stopped_before_its_turn_had_come_does_not_go_on_and_what_was_said_after_it_is_answered()
    {
        let dir = tempfile::tempdir().unwrap();
        let (core, chat) = chat_of(&dir, &["claude/own"]);
        let id = &chat.members[0].id;
        let mut heard = core.subscribe(None).unwrap().1;
        let mut ended = async || loop {
            let push = tokio::time::timeout(Duration::from_secs(15), heard.recv()).await.unwrap().unwrap();
            if let Push::Event { event: ChatEvent { body: Body::Turn { status, .. }, .. } } = &*push {
                break *status;
            }
        };
        let Said::Seq(first) = core.say(&chat.id, "раз", std::slice::from_ref(id)).unwrap() else { panic!() };
        assert_eq!(ended().await, TurnStatus::Done);
        // Whoever has just ended looks for the next message by themselves, and would find the one that is laid down here.
        while core.state_of(id) != MemberState::Idle {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        core.going_on().insert(id.clone(), Between::Sudden);
        let to = vec![id.clone()];
        let after = Body::User { text: "два".into(), to, files: Vec::new(), repeated: false, offered: false };
        core.lock().store.write(|to| to.add_event(&chat.id, None, &after)).unwrap();
        core.stop(id).unwrap();
        assert!(!core.begin_or_go_on(id, first, None, MemberState::Starting, true), "nothing can stop it any more");
        assert_eq!([ended().await, ended().await], [TurnStatus::Stopped, TurnStatus::Done]);
    }
}
