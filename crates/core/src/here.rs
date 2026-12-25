//! Whether the person has just come back. Whoever was away for hours finds what has ended meanwhile in one place. The pages say
//! when somebody does something there, and the Mac remembers it for all of them: one looks at the phone first, and sits down at
//! the Mac then.

use anyhow::Result;
use jiff::{SignedDuration, Timestamp};
use serde::Serialize;

use crate::core::Core;

/// Less is a meal or a meeting.
const LONG: SignedDuration = SignedDuration::from_hours(4);
/// For so long after that it is still the news of the time before.
const NEWS: SignedDuration = SignedDuration::from_hours(4);

/// When nobody was here.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Away {
    pub since: String,
    pub until: String,
}

#[derive(Default)]
pub(crate) struct Here {
    /// The last sign of the person since the app has been started.
    last: Option<Timestamp>,
    /// The last time that nobody was here for long.
    away: Option<(Timestamp, Timestamp)>,
}

impl Here {
    /// Somebody is here. `kept`: when the person has last said something in any chat. It counts for the first time after a start.
    fn seen(&mut self, now: Timestamp, kept: Option<Timestamp>) -> Option<(Timestamp, Timestamp)> {
        if let Some(last) = self.last.or(kept)
            && now.duration_since(last) >= LONG
        {
            self.away = Some((last, now));
        }
        self.last = Some(now);
        self.away.filter(|(_, until)| now.duration_since(*until) < NEWS)
    }
}

impl Core {
    /// Somebody does something on a page. Says when nobody was here, if the person has come back from it a short while ago.
    pub fn here(&self) -> Result<Option<Away>> {
        let mut inner = self.lock();
        let kept = inner.store.last_words()?.and_then(|at| at.parse().ok());
        let away = inner.here.seen(Timestamp::now(), kept);
        Ok(away.map(|(since, until)| Away { since: since.to_string(), until: until.to_string() }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(time: &str) -> Timestamp {
        format!("2026-12-{time}:00Z").parse().unwrap()
    }

    #[test]
    fn whoever_comes_back_after_hours_hears_it_on_every_device_and_not_all_day_long() {
        let mut here = Here::default();
        assert_eq!(here.seen(at("23T20:00"), None), None, "the very first time");
        assert_eq!(here.seen(at("23T23:40"), None), None);
        // In the morning the phone first, and then the Mac. What ends after that has not ended at night.
        let night = Some((at("23T23:40"), at("24T07:50")));
        for time in ["24T07:50", "24T08:10", "24T11:40"] {
            assert_eq!(here.seen(at(time), None), night);
        }
        assert_eq!(here.seen(at("24T12:10"), None), None, "by now it is no news any more");
        assert_eq!(here.seen(at("24T16:09"), None), None, "a long lunch");
    }

    #[test]
    fn after_a_start_of_the_app_the_last_words_of_the_person_say_how_long_nobody_was_here() {
        let morning = at("24T08:00");
        assert_eq!(Here::default().seen(morning, Some(at("24T01:00"))), Some((at("24T01:00"), morning)));
        let mut here = Here::default();
        assert_eq!(here.seen(morning, Some(at("24T06:00"))), None);
        assert_eq!(here.seen(at("24T08:05"), Some(at("24T01:00"))), None, "since then the app has seen them itself");
    }
}
