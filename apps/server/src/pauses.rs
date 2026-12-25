//! When a phone could not have come in, for how long and why. The program that keeps the address notices it
//! (`helpers/tunnel/watch.go`), and here it is kept for a week, in the folder of the address and as long as that is.

use std::path::Path;

use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Pause {
    pub from: Timestamp,
    pub to: Timestamp,
    /// `closed`, `asleep`, `memory`, `busy`, `service`, `line` or `way`: docs/api.md.
    pub why: String,
    /// How many programs wanted to work at once.
    #[serde(default)]
    pub load: u32,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
pub struct Pauses {
    /// Nobody has looked before.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since: Option<Timestamp>,
    /// The app has ended then, and the way has not been open since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed: Option<Timestamp>,
    pub pauses: Vec<Pause>,
}

const FILE: &str = "pauses.json";
const KEPT: SignedDuration = SignedDuration::from_hours(7 * 24);
/// What lies so near together is one break for whoever holds the phone.
const NEAR: SignedDuration = SignedDuration::from_secs(5);
/// A Mac that sleeps wakes up for a moment now and then, for its mail and its backups. It is still one night.
const NAP: SignedDuration = SignedDuration::from_secs(3 * 60);
/// A Mac that is swapping all day long.
const MOST: usize = 500;

/// Of two reasons for the same break the one that explains the other.
fn weightier(one: String, other: String) -> String {
    const ORDER: [&str; 7] = ["closed", "asleep", "memory", "busy", "service", "line", "way"];
    let place = |why: &str| ORDER.iter().position(|known| *known == why).unwrap_or(ORDER.len());
    if place(&other) < place(&one) { other } else { one }
}

impl Pause {
    fn is_near(&self, next: &Self) -> bool {
        let is_night = self.why == "asleep" && next.why == "asleep";
        self.to.saturating_add(if is_night { NAP } else { NEAR }).is_ok_and(|end| end >= next.from)
    }
}

impl Pauses {
    pub fn read(folder: &Path) -> Self {
        let kept = std::fs::read(folder.join(FILE)).ok();
        kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default()
    }

    /// Nothing depends on it, so a disk that is full does not close the way.
    pub fn write(&self, folder: &Path) {
        let _ = serde_json::to_vec(self).map(|kept| std::fs::write(folder.join(FILE), kept));
    }

    /// The same break may come by two ways: this Mac has stood still, and the address did not answer.
    pub fn add(&mut self, mut new: Pause, now: Timestamp) {
        while let Some(last) = self.pauses.pop_if(|last| last.is_near(&new)) {
            new = Pause {
                from: new.from.min(last.from),
                to: new.to.max(last.to),
                why: weightier(last.why, new.why),
                load: new.load.max(last.load),
            };
        }
        self.pauses.push(new);
        self.pauses.retain(|one| now.duration_since(one.to) < KEPT);
        let many = self.pauses.len().saturating_sub(MOST);
        self.pauses.drain(..many);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(seconds: i64) -> Timestamp {
        Timestamp::from_second(1_798_000_000 + seconds).unwrap()
    }

    fn pause(from: i64, to: i64, why: &str) -> Pause {
        Pause { from: at(from), to: at(to), why: why.into(), load: 1 }
    }

    fn told(all: &[(i64, i64, &str)]) -> Vec<Pause> {
        let mut pauses = Pauses::default();
        for (from, to, why) in all {
            pauses.add(pause(*from, *to, why), at(1000));
        }
        pauses.pauses
    }

    #[test]
    fn what_was_noticed_by_two_ways_is_one_break_with_the_reason_behind_it() {
        assert_eq!(told(&[(0, 20, "way"), (100, 130, "line")]), [pause(0, 20, "way"), pause(100, 130, "line")]);
        // The Mac has stood still twice, and only then the question to the address was answered.
        assert_eq!(told(&[(10, 27, "memory"), (30, 41, "memory"), (5, 71, "way")]), [pause(5, 71, "memory")]);
        assert_eq!(told(&[(0, 3600, "asleep"), (3590, 3620, "line")]), [pause(0, 3620, "asleep")]);
        // Tailscale is not to blame when it was the service that did not answer, and neither is the service when the Mac was full.
        assert_eq!(told(&[(0, 60, "service"), (62, 70, "way")]), [pause(0, 70, "service")]);
        assert_eq!(told(&[(0, 60, "service"), (30, 45, "memory")]), [pause(0, 60, "memory")]);
        // The app was restarted, and its program needed two attempts.
        assert_eq!(told(&[(0, 30, "closed"), (12, 30, "way")]), [pause(0, 30, "closed")]);
        assert_eq!(told(&[(0, 20, "way"), (26, 40, "way")]).len(), 2);
    }

    #[test]
    fn a_night_is_one_although_the_mac_wakes_up_for_a_moment_now_and_then() {
        assert_eq!(told(&[(0, 300, "asleep"), (360, 600, "asleep")]), [pause(0, 600, "asleep")]);
        assert_eq!(told(&[(0, 300, "asleep"), (360, 380, "line")]).len(), 2);
        assert_eq!(told(&[(0, 300, "asleep"), (600, 900, "asleep")]).len(), 2);
    }

    #[test]
    fn only_the_last_week_is_kept_and_never_too_much_of_it() {
        let mut pauses = Pauses::default();
        for turn in 0..700 {
            pauses.add(pause(turn * 60, turn * 60 + 10, "memory"), at(turn * 60 + 10));
        }
        assert_eq!((pauses.pauses.len(), &pauses.pauses[0]), (500, &pause(200 * 60, 200 * 60 + 10, "memory")));
        let week = 7 * 24 * 3600;
        pauses.add(pause(week + 41_000, week + 41_020, "line"), at(week + 41_020));
        // Sixteen of the old ones have ended less than a week before the new one.
        assert_eq!((pauses.pauses.len(), &pauses.pauses[0]), (17, &pause(684 * 60, 684 * 60 + 10, "memory")));
    }

    #[test]
    fn it_survives_a_restart_and_a_file_that_nobody_can_read() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(Pauses::read(dir.path()), Pauses::default());
        let mut pauses = Pauses { since: Some(at(0)), ..Default::default() };
        pauses.add(pause(5, 30, "busy"), at(30));
        pauses.write(dir.path());
        assert_eq!(Pauses::read(dir.path()), pauses);
        std::fs::write(dir.path().join(FILE), "{").unwrap();
        assert_eq!(Pauses::read(dir.path()), Pauses::default());
    }
}
