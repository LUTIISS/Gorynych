//! When a phone did not get through, as the phone has seen it. It writes that down while it cannot reach this Mac and hands
//! it over with the next connection. Beside the pauses, which this Mac has noticed itself (`pauses.rs`), it says on which
//! side the fault was. It is kept for a week, in the folder of the address and as long as that is, and goes nowhere.

use std::path::Path;

use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};

/// A time in which a phone had its page open and nobody answered.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Miss {
    pub from: Timestamp,
    pub to: Timestamp,
    /// The step at which the way ended, and how the last question to the Mac has: words of the page (web/src/way/signs.ts).
    pub why: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub how: Option<String>,
    /// Which device it was. Not from the phone: this Mac knows who speaks to it.
    #[serde(default)]
    pub device: String,
}

/// What a phone hands over.
#[derive(Deserialize)]
pub struct Diary {
    /// Its own clock at this moment.
    now: Timestamp,
    misses: Vec<Miss>,
}

const FILE: &str = "misses.json";
const KEPT: SignedDuration = SignedDuration::from_hours(7 * 24);
const MOST: usize = 200;
/// Whoever opens the page again so soon still tries to get through.
const NEAR: SignedDuration = SignedDuration::from_secs(3 * 60);

pub fn read(folder: &Path) -> Vec<Miss> {
    let kept = std::fs::read(folder.join(FILE)).ok();
    kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default()
}

/// Nothing depends on it, so a disk that is full stops nobody.
pub fn write(folder: &Path, misses: &[Miss]) {
    let _ = serde_json::to_vec(misses).map(|kept| std::fs::write(folder.join(FILE), kept));
}

/// Adds what the phone tells. Its clock may be wrong, and what it says is foreign: only words of ours and times of this week count.
pub fn add(known: &mut Vec<Miss>, told: Diary, device: &str, now: Timestamp) {
    let shift = now.duration_since(told.now);
    let is_word = |word: &str| {
        (1..=20).contains(&word.len()) && word.bytes().all(|letter| letter.is_ascii_lowercase() || letter == b'_')
    };
    for miss in told.misses.into_iter().take(MOST) {
        let (Ok(from), Ok(to)) = (miss.from.checked_add(shift), miss.to.checked_add(shift)) else { continue };
        if from > to || to > now || !is_word(&miss.why) || !miss.how.as_deref().is_none_or(is_word) {
            continue;
        }
        let mut new = Miss { from, to, device: device.into(), ..miss };
        let before = known.iter().rposition(|one| one.device == device);
        if let Some(place) = before.filter(|place| {
            let last = &known[*place];
            last.why == new.why
                && last.from <= new.from
                && last.to.saturating_add(NEAR).is_ok_and(|end| end >= new.from)
        }) {
            let last = known.remove(place);
            new = Miss { from: last.from, to: new.to.max(last.to), ..new };
        }
        known.push(new);
    }
    known.retain(|one| now.duration_since(one.to) < KEPT);
    known.sort_by_key(|one| one.from);
    let many = known.len().saturating_sub(MOST);
    known.drain(..many);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(seconds: i64) -> Timestamp {
        Timestamp::from_second(1_798_000_000 + seconds).unwrap()
    }

    fn miss(from: i64, to: i64, why: &str) -> Miss {
        Miss { from: at(from), to: at(to), why: why.into(), how: None, device: "phone".into() }
    }

    fn told(now: i64, misses: Vec<Miss>) -> Diary {
        Diary { now: at(now), misses }
    }

    #[test]
    fn what_the_phone_has_written_down_is_in_the_time_of_this_mac() {
        let mut known = vec![];
        // The clock of the phone is five minutes behind.
        add(&mut known, told(1000, vec![miss(100, 200, "refused")]), "phone", at(1300));
        assert_eq!(known, [miss(400, 500, "refused")]);
    }

    #[test]
    fn trying_again_and_again_is_one_attempt_and_another_reason_or_another_phone_is_not() {
        let mut known = vec![];
        let day =
            vec![miss(0, 20, "refused"), miss(60, 90, "refused"), miss(240, 300, "refused"), miss(310, 330, "offline")];
        add(&mut known, told(1000, day), "phone", at(1000));
        add(&mut known, told(1000, vec![miss(95, 100, "refused")]), "tablet", at(1000));
        let of_the_tablet = Miss { device: "tablet".into(), ..miss(95, 100, "refused") };
        assert_eq!(known, [miss(0, 300, "refused"), of_the_tablet, miss(310, 330, "offline")]);
        // The same again, because the answer was lost on the way.
        add(&mut known, told(1000, vec![miss(310, 330, "offline")]), "phone", at(1000));
        assert_eq!(known.len(), 3);
    }

    #[test]
    fn only_words_of_ours_and_times_that_can_be_are_taken() {
        let mut known = vec![];
        let long = "a".repeat(21);
        let strange = [
            miss(20, 10, "refused"),
            miss(900, 2000, "refused"),
            miss(0, 10, "<b>"),
            miss(0, 10, ""),
            miss(0, 10, &long),
            Miss { how: Some("Ой".into()), ..miss(0, 10, "refused") },
            miss(-8 * 24 * 3600, 10 - 8 * 24 * 3600, "refused"),
        ];
        add(&mut known, told(1000, strange.to_vec()), "phone", at(1000));
        assert_eq!(known, []);
        for turn in 0..300 {
            add(&mut known, told(1000, vec![miss(-1000 * turn, 10 - 1000 * turn, "refused")]), "phone", at(1000));
        }
        assert_eq!((known.len(), &known[199]), (200, &miss(0, 10, "refused")));
    }

    #[test]
    fn it_survives_a_restart_and_a_file_that_nobody_can_read() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()), []);
        write(dir.path(), &[miss(5, 30, "silent")]);
        assert_eq!(read(dir.path()), [miss(5, 30, "silent")]);
        std::fs::write(dir.path().join(FILE), "{").unwrap();
        assert_eq!(read(dir.path()), []);
    }
}
