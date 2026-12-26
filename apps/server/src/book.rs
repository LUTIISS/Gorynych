//! What this Mac knows about getting in without a phone, between two starts: the password and the codes as `password.rs` keeps them, how
//! often somebody has guessed, and until when the door rests because of it. It lies among the things that the service keeps for itself, so
//! no copy and no profile takes it along. This only counts and decides; who asks, and what is said, is in `entrance.rs`.

use anyhow::Result;
use jiff::Timestamp;
use serde::{Deserialize, Serialize};

use crate::Server;
use crate::password::{Cost, mark, new_code};

/// Its name there.
const KEPT: &str = "the entrance";
pub const CODES: usize = 8;
/// So many wrong ones in a row, and nobody gets an answer for a while.
const TOO_OFTEN: u32 = 5;
/// After a day without one it is over, and somebody begins anew.
const OF_ONE_DAY: i64 = 24 * 60 * 60;

/// How long everything takes. Tests have less time.
#[derive(Clone, Copy, Debug)]
pub struct Pace {
    pub cost: Cost,
    /// A no takes at least so long, whatever was wrong. In milliseconds.
    pub no: u64,
    /// How long the question on the phone waits for its number.
    pub asks: i64,
    /// How long eight letters lead to a link.
    pub letters: i64,
    /// How long a guest stays.
    pub stays: i64,
    /// How long the door rests: the first time, the second time, and every time after that.
    pub rests: [i64; 3],
}

impl Default for Pace {
    fn default() -> Self {
        let minute = 60;
        Self {
            cost: Cost::default(),
            no: 1000,
            asks: 3 * minute,
            letters: 3 * minute,
            stays: 60 * minute,
            rests: [15 * minute, 30 * minute, 60 * minute],
        }
    }
}

/// Wrong passwords in a row, from all addresses together: somebody who guesses has as many as he likes.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Run {
    /// Since the last rest.
    wrong: u32,
    rests: u32,
    until: i64,
    last: i64,
}

impl Run {
    /// For how long nobody gets an answer yet.
    pub fn rests(&self, now: i64) -> Option<i64> {
        (self.until > now).then(|| self.until - now)
    }

    /// One more. `true`: with this one the first rest begins, which is worth a word to the person. The others that follow are not: whoever
    /// guesses all night should not ring all night.
    pub fn was_wrong(&mut self, now: i64, pace: &Pace) -> bool {
        if now - self.last > OF_ONE_DAY {
            *self = Self::default();
        }
        self.last = now;
        self.wrong += 1;
        if self.wrong < TOO_OFTEN {
            return false;
        }
        let which = usize::try_from(self.rests).unwrap_or(usize::MAX).min(pace.rests.len() - 1);
        self.until = now + pace.rests[which];
        (self.wrong, self.rests) = (0, self.rests + 1);
        self.rests == 1
    }
}

/// One of the codes to come back with. The code itself is on the paper of the person and nowhere else.
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Code {
    mark: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    used: Option<Timestamp>,
    /// Wrong passwords beside it.
    wrong: u32,
}

impl Code {
    /// Whoever has found the paper could guess the password for ever otherwise: the door does not rest for a right code.
    fn is_worn(&self) -> bool {
        self.wrong >= TOO_OFTEN
    }

    fn is_good(&self) -> bool {
        self.used.is_none() && !self.is_worn()
    }
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    /// As an Argon2id string. Without one nobody gets in like this, and nobody is told so.
    pub password: Option<String>,
    pub set: Option<Timestamp>,
    codes: Vec<Code>,
    pub made: Option<Timestamp>,
    pub strangers: Run,
    /// Wrong ones from connected devices, where somebody wants to change the password. A stranger must not keep the person from that.
    pub devices: Run,
    /// The person has said "This is not me", so somebody else has the password.
    pub shut: bool,
}

impl Book {
    /// Makes the ones from before worthless. Gives them as they are to be written down.
    pub fn new_codes(&mut self) -> Vec<String> {
        let codes: Vec<String> = std::iter::repeat_with(new_code).take(CODES).collect();
        self.codes = codes.iter().map(|code| Code { mark: mark(code), ..Code::default() }).collect();
        self.made = Some(Timestamp::now());
        codes
    }

    pub fn has_good(&self, code: &str) -> bool {
        self.codes.iter().any(|one| one.mark == mark(code) && one.is_good())
    }

    /// Once and never again, however many ask in this moment: the book is changed by one at a time.
    pub fn use_up(&mut self, code: &str) -> bool {
        let good = self.codes.iter_mut().find(|one| one.mark == mark(code) && one.is_good());
        good.map(|one| one.used = Some(Timestamp::now())).is_some()
    }

    /// A wrong password beside this code. `true`: it was one too many, and the code is worth nothing from now on.
    pub fn wear(&mut self, code: &str) -> bool {
        let Some(one) = self.codes.iter_mut().find(|one| one.mark == mark(code) && one.is_good()) else { return false };
        one.wrong += 1;
        one.is_worn()
    }

    pub fn left(&self) -> usize {
        self.codes.iter().filter(|code| code.is_good()).count()
    }

    pub fn last_used(&self) -> Option<Timestamp> {
        self.codes.iter().filter_map(|code| code.used).max()
    }
}

impl Server {
    /// What cannot be read is as good as nothing, and with nothing nobody gets in.
    pub fn book(&self) -> Result<Book> {
        let kept = self.core.own(KEPT)?;
        Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    /// One at a time, and written down before anybody hears of it: a code that was used stays used, also when the power goes.
    pub fn in_the_book<T>(&self, change: impl FnOnce(&mut Book) -> T) -> Result<T> {
        let _alone = self.entrance.book.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut book = self.book()?;
        let before = book.clone();
        let said = change(&mut book);
        if book == Book::default() {
            self.core.forget_own(KEPT)?;
        } else if book != before {
            self.core.keep_own(KEPT, &serde_json::to_vec(&book)?)?;
        }
        Ok(said)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 1_798_000_000;

    #[test]
    fn whoever_guesses_waits_longer_and_longer_and_is_told_of_once() {
        let pace = Pace::default();
        let (mut run, mut now, mut told) = (Run::default(), DAY, 0);
        for minutes in [15, 30, 60, 60] {
            for wrong in 1..=5 {
                assert_eq!(run.rests(now), None, "the {wrong}th before {minutes} minutes");
                told += u32::from(run.was_wrong(now, &pace));
                now += 1;
            }
            assert_eq!(run.rests(now - 1), Some(minutes * 60));
            assert_eq!((run.rests(now + minutes * 60 - 2), run.rests(now + minutes * 60 - 1)), (Some(1), None));
            now += minutes * 60;
        }
        assert_eq!(told, 1);
    }

    #[test]
    fn after_a_day_of_quiet_it_begins_anew() {
        let pace = Pace::default();
        let mut run = Run::default();
        for second in 0..9 {
            run.was_wrong(DAY + second, &pace);
        }
        assert_eq!(run.wrong, 4);
        assert!(!run.was_wrong(DAY + 2 * OF_ONE_DAY, &pace), "one is not five");
        assert_eq!((run.wrong, run.rests), (1, 0));
    }

    #[test]
    fn a_code_is_good_once() {
        let mut book = Book::default();
        let codes = book.new_codes();
        assert_eq!((codes.len(), book.left(), book.last_used()), (8, 8, None));
        assert!(book.has_good(&codes[3]) && !book.has_good("7KQ49FMTH3VX6RDP") && !book.has_good(""));
        assert_eq!([book.use_up(&codes[3]), book.use_up(&codes[3]), book.use_up("")], [true, false, false]);
        assert!(!book.has_good(&codes[3]) && book.left() == 7 && book.last_used().is_some());
        let written = serde_json::to_string(&book).unwrap();
        assert!(codes.iter().all(|code| !written.contains(code)), "{written}");
        book.new_codes();
        assert!(!book.has_good(&codes[0]) && book.left() == 8);
    }

    #[test]
    fn whoever_has_found_the_paper_cannot_guess_for_ever() {
        let mut book = Book::default();
        let codes = book.new_codes();
        let worn: Vec<bool> = (0..6).map(|_| book.wear(&codes[0])).collect();
        assert_eq!(worn, [false, false, false, false, true, false]);
        assert!(!book.has_good(&codes[0]) && !book.use_up(&codes[0]) && book.has_good(&codes[1]));
    }

    #[test]
    fn what_cannot_be_read_opens_nothing() {
        let read = |kept: &str| serde_json::from_str::<Book>(kept).unwrap_or_default();
        assert_eq!(read("{").password, None);
        let old = read(r#"{"password":"$argon2id$x","something":"new"}"#);
        assert_eq!((old.password.as_deref(), old.left(), old.shut), (Some("$argon2id$x"), 0, false));
    }
}
