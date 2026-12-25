//! What has become of the pushes: when one went out to a phone, and what the service of its browser has answered. Without it nobody could
//! tell a push that never left this Mac from one that an iPhone has kept to itself. No word of a chat is in it, and it goes nowhere.

use std::path::Path;

use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Sent {
    pub at: Timestamp,
    #[serde(default, skip_serializing)]
    pub device: String,
    /// `ask`, `done` or `try`.
    pub what: String,
    /// The answer in the numbers of HTTP. Missing when nobody has answered.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
    /// Why not, in the words of whoever has said it: `BadDeviceToken`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
}

impl Sent {
    /// The service has it and brings it to the phone.
    pub fn is_taken(&self) -> bool {
        matches!(self.status, Some(200..300))
    }
}

/// As it lies on the disk, where the device belongs to it.
#[derive(Serialize)]
struct Line<'a> {
    device: &'a str,
    #[serde(flatten)]
    sent: &'a Sent,
}

const FILE: &str = "pushes.json";
const KEPT: SignedDuration = SignedDuration::from_hours(7 * 24);
const MOST: usize = 100;

pub fn read(folder: &Path) -> Vec<Sent> {
    let kept = std::fs::read(folder.join(FILE)).ok();
    kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default()
}

/// Nothing depends on it, so a disk that is full stops no push.
pub fn write(folder: &Path, sent: &[Sent]) {
    let lines: Vec<_> = sent.iter().map(|sent| Line { device: &sent.device, sent }).collect();
    let _ = serde_json::to_vec(&lines).map(|kept| std::fs::write(folder.join(FILE), kept));
}

pub fn add(known: &mut Vec<Sent>, new: Sent) {
    known.retain(|one| new.at.duration_since(one.at) < KEPT);
    known.push(new);
    let many = known.len().saturating_sub(MOST);
    known.drain(..many);
}

/// The last one that went to this device, or did not.
pub fn last(known: &[Sent], device: &str) -> Option<Sent> {
    known.iter().rev().find(|one| one.device == device).cloned()
}

/// Of the reason only a little is kept: it is mostly one word, but it can be a whole page as well.
pub fn short(reason: &str) -> Option<String> {
    let short: String = reason.trim().chars().take(120).collect();
    (!short.is_empty()).then_some(short)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sent(seconds: i64, device: &str, status: Option<u16>) -> Sent {
        let at = Timestamp::from_second(1_798_000_000 + seconds).unwrap();
        Sent { at, device: device.into(), what: "done".into(), status, why: None }
    }

    #[test]
    fn each_phone_knows_its_own_last_one_also_after_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()), []);
        let mut known = vec![];
        for one in [sent(0, "a", Some(201)), sent(10, "b", None), sent(20, "a", Some(410))] {
            add(&mut known, one);
        }
        write(dir.path(), &known);
        let known = read(dir.path());
        assert_eq!(last(&known, "a"), Some(sent(20, "a", Some(410))));
        assert_eq!(last(&known, "b"), Some(sent(10, "b", None)));
        assert_eq!(last(&known, "c"), None);
        // A page hears what it needs, and not under which name the Mac keeps the device.
        assert!(!serde_json::to_string(&known[0]).unwrap().contains("device"));
        std::fs::write(dir.path().join(FILE), "[{").unwrap();
        assert_eq!(read(dir.path()), []);
    }

    #[test]
    fn it_does_not_grow_for_ever() {
        let mut known = vec![];
        for turn in 0..150 {
            add(&mut known, sent(turn, "a", Some(201)));
        }
        assert_eq!((known.len(), &known[0]), (100, &sent(50, "a", Some(201))));
        add(&mut known, sent(8 * 24 * 3600, "a", Some(201)));
        assert_eq!(known.len(), 1);
    }

    #[test]
    fn a_reason_that_is_a_whole_page_is_cut() {
        assert_eq!(short(" BadDeviceToken ").as_deref(), Some("BadDeviceToken"));
        assert_eq!((short("  "), short(&"x".repeat(500)).unwrap().len()), (None, 120));
    }
}
