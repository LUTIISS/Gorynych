//! A Mac that falls asleep stops the agents and the link. While somebody works, it is kept awake with the system's
//! own `caffeinate`. A closed lid still wins: that is up to the person.

use std::collections::HashSet;
use std::process::{Child, Command, Stdio};

/// Keeps the Mac awake as long as it is there. The screen may go dark.
pub struct Caffeine(Child);

impl Caffeine {
    /// For somebody at work.
    fn everywhere() -> Option<Self> {
        Self::start("-i")
    }

    /// For somebody who may come from outside at any time. Only on the charger: a Mac in a bag would be empty by the evening.
    pub fn on_the_charger() -> Option<Self> {
        Self::start("-s")
    }

    fn start(how: &str) -> Option<Self> {
        if std::env::var_os(crate::program::STAND_INS).is_some() {
            return None;
        }
        // It watches this process, so a core that dies does not keep the Mac awake for ever.
        let mut run = Command::new("/usr/bin/caffeinate");
        run.args([how, "-w", &std::process::id().to_string()]);
        run.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok().map(Self)
    }
}

impl Drop for Caffeine {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[derive(Default)]
pub struct Awake {
    working: HashSet<String>,
    holding: Option<Caffeine>,
}

impl Awake {
    pub fn is_somebody_at_work(&self) -> bool {
        !self.working.is_empty()
    }

    pub fn set(&mut self, who: &str, works: bool) {
        if works {
            self.working.insert(who.to_owned());
        } else {
            self.working.remove(who);
        }
        if self.working.is_empty() {
            self.holding = None;
        } else if self.holding.is_none() {
            self.holding = Caffeine::everywhere();
        }
    }
}
