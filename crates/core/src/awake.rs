//! A Mac that falls asleep stops the agents and the link. While somebody works, it is kept awake with the system's
//! own `caffeinate`. A closed lid still wins: that is up to the person.

use std::collections::HashSet;
use std::process::{Child, Command, Stdio};

#[derive(Default)]
pub struct Awake {
    working: HashSet<String>,
    holding: Option<Child>,
}

impl Awake {
    pub fn set(&mut self, who: &str, works: bool) {
        if works {
            self.working.insert(who.to_owned());
        } else {
            self.working.remove(who);
        }
        if self.working.is_empty() {
            if let Some(mut holding) = self.holding.take() {
                let _ = holding.kill();
                let _ = holding.wait();
            }
        } else if self.holding.is_none() && std::env::var_os(crate::program::STAND_INS).is_none() {
            // It watches this process, so a core that dies does not keep the Mac awake for ever.
            let mut run = Command::new("/usr/bin/caffeinate");
            run.args(["-i", "-w", &std::process::id().to_string()]);
            self.holding = run.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok();
        }
    }
}

impl Drop for Awake {
    fn drop(&mut self) {
        self.working.clear();
        self.set("", false);
    }
}
