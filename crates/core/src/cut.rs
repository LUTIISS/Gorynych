//! The switch that cuts the net off from everybody who works here. A VPN that falls leaves an agent talking from another address in the middle of
//! a sentence, and whoever needs that VPN cannot have this. A firewall would want the password of the Mac for every press. But whatever goes out
//! from here is done by programs that we have started, so all of them are held where they are, with everything they have started: a program that is
//! held says nothing and opens no line. When the net is there again they go on with the same answer, and what has broken off they take up
//! themselves. Nobody is ended for it: an end in the wrong moment may cost a program its login.
//!
//! The person presses it, or it closes by itself when the VPN is gone that it was shown (`tunnel.rs`). What was not started from here goes on, like
//! a server in a terminal or the containers of Docker, and so does the way to a phone: that may be the only one back.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use anyhow::Result;
use tokio::sync::watch;
use tokio::time::Instant;

use crate::core::Core;
use crate::left::{families, is_shared};
use crate::member::Order;
use crate::model::{By, Cut, Push};
use crate::processes::{self, Agents, Process};
use crate::provider::Provider;
use crate::{log, note, word};

/// One app has one net, so this belongs to the whole process, and whoever is about to start a program can ask without a core.
static IS_CUT: LazyLock<watch::Sender<bool>> = LazyLock::new(|| watch::Sender::new(false));
/// Since when it is open again. Whoever was held until then has said nothing, and that is not their fault.
static OPEN_SINCE: Mutex<Option<Instant>> = Mutex::new(None);
/// Under this the store keeps it: an app that is opened again must not begin to talk by that.
const KEPT: &str = "cut";
/// Whoever was just about to start something may have done it a moment after everybody else was held.
const ONCE_MORE: [Duration; 3] = [Duration::from_millis(150), Duration::from_millis(600), Duration::from_secs(3)];

pub fn is_cut() -> bool {
    *IS_CUT.borrow()
}

pub(crate) fn open_since() -> Option<Instant> {
    *OPEN_SINCE.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// For whoever is about to go to the net.
pub fn ask_for_the_net() -> Result<()> {
    if is_cut() { Err(NetIsCut.into()) } else { Ok(()) }
}

/// Nobody has tried it, so nothing is wrong with whatever was asked for.
#[derive(Debug)]
pub struct NetIsCut;

impl std::fmt::Display for NetIsCut {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(word!(
            "Все агенты на паузе. Сними её и попробуй ещё раз",
            "All agents are paused. Let them go on and try again"
        ))
    }
}

impl std::error::Error for NetIsCut {}

/// Time as a program sees it: while it is held none passes. Whoever waits for one with any other clock takes it for dead and ends it.
pub async fn passes(mut left: Duration) {
    let mut is_cut = IS_CUT.subscribe();
    loop {
        while *is_cut.borrow_and_update() {
            let _ = is_cut.changed().await;
        }
        let since = Instant::now();
        tokio::select! {
            () = tokio::time::sleep(left) => return,
            _ = is_cut.changed() => left = left.saturating_sub(since.elapsed()),
        }
    }
}

/// What `tokio::time::timeout` does, by that clock.
pub(crate) async fn within<T>(time: Duration, what: impl Future<Output = T>) -> Option<T> {
    tokio::select! {
        biased;
        done = what => Some(done),
        () = passes(time) => None,
    }
}

/// Everybody who works for the person: the programs of the agents, those that answer only once, and all that they have started. What carries the
/// containers of every project stays: databases of other people hang on it.
fn workers<'a>(everybody: &'a [Process], agents: &Agents) -> Vec<&'a Process> {
    let me = std::process::id() as i32;
    let goes_out = |one: &&Process| {
        let name = one.words.first().and_then(|word| word.rsplit('/').next()).unwrap_or_default();
        one.parent == me && (["gh", "curl"].contains(&name) || Provider::ALL.iter().any(|of| of.program() == name))
    };
    let own = everybody.iter().filter(|one| agents.has(one.group) || goes_out(one));
    let started = families(everybody, agents).into_iter().flat_map(|family| family.all);
    let mut seen = HashSet::new();
    own.chain(started).filter(|one| !is_shared(one) && seen.insert(one.pid)).collect()
}

/// To each of them alone: a group may have somebody in it who is not ours.
fn signal(all: &[&Process], what: i32) {
    for one in all {
        // SAFETY: plain numbers. The process was there a moment ago, and it belongs to this person.
        unsafe { libc::kill(one.pid, what) };
    }
}

impl Core {
    /// The programs of the agents that run, by the numbers under which macOS knows them.
    pub fn programs(&self) -> Vec<i32> {
        self.agents.pids()
    }

    /// To whoever talks, with all that is still in the group that was made for them.
    fn signal_the_agents(&self, what: i32) {
        for pid in self.agents.pids() {
            // SAFETY: plain numbers. The program is a child of ours that runs, and the first of its group.
            unsafe { libc::kill(-pid, what) };
        }
    }

    fn hold_everybody(&self) -> usize {
        // To look through everybody takes some hundredths of a second, and those who talk are known already.
        self.signal_the_agents(libc::SIGSTOP);
        let everybody = processes::all();
        let all = workers(&everybody, &self.agents);
        signal(&all, libc::SIGSTOP);
        all.len()
    }

    /// As it was when the app was closed. Before anybody is woken.
    pub(crate) fn cut_as_before(&self) -> Result<()> {
        let mut inner = self.lock();
        inner.cut = inner.store.own(KEPT)?.and_then(|kept| serde_json::from_slice(&kept).ok());
        if inner.cut.is_some() {
            IS_CUT.send_replace(true);
        }
        Ok(())
    }

    /// Nobody here says a word to the net from now on. They are held first, and only then is it written down and told.
    pub fn cut_net(self: &Arc<Self>, by: By) {
        let was_cut = IS_CUT.send_replace(true);
        let held = self.hold_everybody();
        if was_cut {
            // Whoever presses it wants it to stay so, also when the VPN comes back.
            if by == By::Person && self.lock().cut.as_ref().is_some_and(|cut| cut.by != by) {
                self.keep_cut(Some(Cut { since: jiff::Timestamp::now().to_string(), by }));
            }
            return;
        }
        log::event("net", &format!("cut off, {held} programs are held"));
        self.keep_cut(Some(Cut { since: jiff::Timestamp::now().to_string(), by }));
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            for wait in ONCE_MORE {
                tokio::time::sleep(wait).await;
                let Some(core) = core.upgrade().filter(|_| is_cut()) else { return };
                core.hold_everybody();
            }
        });
    }

    /// Everybody goes on where they were, and whatever has waited begins.
    pub fn join_net(self: &Arc<Self>) -> Result<()> {
        if !IS_CUT.send_replace(false) {
            return Ok(());
        }
        *OPEN_SINCE.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
        self.signal_the_agents(libc::SIGCONT);
        let everybody = processes::all();
        let all = workers(&everybody, &self.agents);
        signal(&all, libc::SIGCONT);
        log::event("net", &format!("is open again, {} programs go on", all.len()));
        self.keep_cut(None);
        // Also those who only rest: their time was not counted.
        self.lock().tell_everybody(|| Order::Wake);
        self.wake_who_waits()
    }

    /// With the app those end who are held in the middle of an answer. macOS would let them go on by itself when nobody is above them any more, and
    /// they would talk past every VPN. A login that one of them was renewing has been lost with its line long since. What they have started stays held.
    pub(crate) fn end_whoever_is_held(&self) {
        let everybody = processes::all();
        let own: Vec<_> = everybody.iter().filter(|one| self.agents.has(one.group)).collect();
        signal(&own, libc::SIGKILL);
    }

    fn keep_cut(&self, cut: Option<Cut>) {
        let mut inner = self.lock();
        inner.cut.clone_from(&cut);
        let kept = inner.store.write(|to| match &cut {
            Some(cut) => to.keep_own(KEPT, &serde_json::to_vec(cut)?),
            None => to.forget_own(KEPT),
        });
        // On a full disk it is cut all the same, and only an app that is opened again would not know it.
        if let Err(problem) = kept {
            note!("the cut is not written down: {problem:#}");
        }
        let net = inner.net();
        self.send(Push::Net { net });
    }
}
