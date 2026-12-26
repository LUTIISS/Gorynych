//! A computer of somebody else, where the person is only for a while: at a friend's, in an office, in a hotel. It is let in for an hour and
//! forgotten then. It never gets a key, so it can never show a face, and nothing that needs one is done from there. It is on no list in the
//! store, only here in the memory: after a start of the app it is a stranger again.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use axum::http::{Method, StatusCode};
use axum::response::Response;
use gorynych_core::model::Device;
use gorynych_core::word;
use jiff::Timestamp;

use crate::api::refuse;
use crate::guard::{hash, seconds, secret};
use crate::mac::is_path;
use crate::{News, Server};

/// Its cookie begins like this, so that a guest is never taken for a device, nor a device for a guest.
pub const OF_A_GUEST: &str = "guest-";
/// So long after a code to come back has let it in it can take devices off: the phone is gone, and that has to be possible right away.
const TAKES_OFF: i64 = 10 * 60;
/// So many at once. Each of them had a password and a phone, or a code.
const MOST: usize = 8;

/// What only a device of the person may do, `*` for a name. What needs a face is not named here: a guest has none.
const NOT_FOR_A_GUEST: &[(Method, &str)] = &[
    // Notices would come to that computer after the person has gone.
    (Method::POST, "/push"),
    (Method::DELETE, "/push"),
    (Method::POST, "/push/try"),
    (Method::GET, "/push/phones"),
    (Method::POST, "/entrance/refuse"),
    (Method::GET, "/entrance"),
    // Everything at once, to be taken along.
    (Method::GET, "/profile/file"),
    (Method::GET, "/chats.zip"),
    (Method::GET, "/library/backup"),
];

pub fn may(method: &Method, path: &str) -> bool {
    !NOT_FOR_A_GUEST.iter().any(|(one, wanted)| one == method && is_path(wanted, path))
}

#[derive(Clone, PartialEq, Debug)]
pub struct Visit {
    pub id: String,
    pub name: String,
    since: i64,
    pub ends: i64,
    /// It came with a code instead of the phone.
    by_code: bool,
}

impl Visit {
    pub fn may_take_off(&self, device: &str) -> bool {
        self.id == device || (self.by_code && seconds() < self.since + TAKES_OFF)
    }

    /// Until when the page asks which device was lost.
    pub fn takes_off_until(&self) -> Option<String> {
        self.by_code.then(|| day(self.since + TAKES_OFF))
    }

    pub fn as_device(&self, current: &str) -> Device {
        Device {
            id: self.id.clone(),
            name: self.name.clone(),
            created_at: day(self.since),
            seen_at: day(seconds()),
            current: self.id == current,
            mac: false,
            ends_at: Some(day(self.ends)),
        }
    }
}

pub fn day(seconds: i64) -> String {
    Timestamp::from_second(seconds).unwrap_or_default().to_string()
}

#[derive(Default)]
pub struct Visits {
    /// By the hash of the cookie.
    inside: Mutex<HashMap<String, Visit>>,
}

impl Visits {
    fn inside(&self) -> MutexGuard<'_, HashMap<String, Visit>> {
        let mut inside = self.inside.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        inside.retain(|_, visit| visit.ends > seconds());
        inside
    }

    /// Whom this cookie belongs to.
    pub fn who(&self, token: &str) -> Option<Visit> {
        self.inside().get(&hash(token)).cloned()
    }

    /// Those that are in at this moment, the last one first.
    pub fn all(&self) -> Vec<Visit> {
        let mut all: Vec<Visit> = self.inside().values().cloned().collect();
        all.sort_by(|one, other| (other.since, &other.id).cmp(&(one.since, &one.id)));
        all
    }

    /// Gives its cookie. Whoever has the same `id` is the same guest, whose answer was lost on the way.
    fn let_in(&self, id: &str, name: &str, by_code: bool, stays: i64) -> String {
        let (token, now) = (format!("{OF_A_GUEST}{}", secret()), seconds());
        let mut inside = self.inside();
        inside.retain(|_, visit| visit.id != id);
        while inside.len() >= MOST {
            let oldest = inside.iter().min_by_key(|(_, visit)| visit.since).map(|(key, _)| key.clone());
            oldest.map(|key| inside.remove(&key));
        }
        let visit = Visit { id: id.to_owned(), name: name.to_owned(), since: now, ends: now + stays, by_code };
        inside.insert(hash(&token), visit);
        token
    }

    pub fn put_out(&self, id: &str) -> bool {
        let mut inside = self.inside();
        let before = inside.len();
        inside.retain(|_, visit| visit.id != id);
        inside.len() < before
    }
}

impl Server {
    /// A guest comes in, and somebody looks at the clock for it: its open pages end with the hour, not only its next question.
    pub fn let_a_guest_in(self: &Arc<Self>, id: &str, name: &str, by_code: bool, stays: i64) -> String {
        let token = self.visits.let_in(id, name, by_code, stays);
        let (server, own) = (Arc::downgrade(self), token.clone());
        tokio::spawn(async move {
            loop {
                let Some(server) = server.upgrade() else { return };
                let Some(visit) = server.visits.who(&own) else {
                    server.tell(News::Devices);
                    // Whoever is not in any more is told to go. Who that was does not matter here: everybody looks for himself.
                    let _ = server.cut.send(String::new());
                    return;
                };
                drop(server);
                // A Mac that sleeps does not count the seconds, so the clock is looked at again and again.
                let left = u64::try_from(visit.ends - seconds()).unwrap_or_default();
                tokio::time::sleep(Duration::from_secs(left.clamp(1, 20))).await;
            }
        });
        self.tell(News::Devices);
        token
    }

    /// All of them, because the password that has let them in is not good any more.
    pub fn put_out_the_guests(&self) {
        for Visit { id, .. } in self.visits.all() {
            self.visits.put_out(&id);
            self.entrance.knocks.forget(&id);
            let _ = self.cut.send(id);
        }
    }
}

/// Instead of the question for a face, which nobody could answer there.
pub fn not_for_a_guest() -> Response {
    let words = word!(
        "Гостю это нельзя. Сделай это на телефоне или на Mac",
        "A guest cannot do that. Do it on your phone or on the Mac"
    );
    refuse(StatusCode::FORBIDDEN, "not_for_a_guest", words)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guest_stays_for_its_time_and_not_longer() {
        let visits = Visits::default();
        let [short, long] = [(0, "a"), (60, "b")].map(|(stays, id)| visits.let_in(id, "Chrome", false, stays));
        assert!(long.starts_with(OF_A_GUEST) && visits.who(&short).is_none());
        assert_eq!(visits.who(&long).map(|visit| visit.id).as_deref(), Some("b"));
        assert!(visits.who("guest-made-up").is_none() && visits.who("").is_none());
        assert!(visits.put_out("b") && !visits.put_out("b") && visits.who(&long).is_none());
    }

    #[test]
    fn whoever_asks_again_is_one_guest_and_not_two() {
        let visits = Visits::default();
        let [first, second] = [(); 2].map(|()| visits.let_in("a", "Chrome", false, 60));
        assert!(visits.who(&first).is_none() && visits.who(&second).is_some());
        for number in 0..2 * MOST {
            visits.let_in(&number.to_string(), "Chrome", false, 60);
        }
        assert_eq!(visits.all().len(), MOST);
    }

    #[test]
    fn only_after_a_code_a_guest_can_take_off_what_was_lost_and_not_for_long() {
        let visit = |by_code, since| Visit { id: "g".into(), name: String::new(), since, ends: i64::MAX, by_code };
        let now = seconds();
        let may = |visit: Visit| (visit.may_take_off("g"), visit.may_take_off("phone"));
        assert_eq!(may(visit(false, now)), (true, false), "it can always go itself");
        assert_eq!((may(visit(true, now)), may(visit(true, now - TAKES_OFF))), ((true, true), (true, false)));
    }

    #[test]
    fn what_would_outlive_the_visit_is_not_for_a_guest() {
        let asks = |method: &Method, path: &str| may(method, &format!("/api{path}"));
        assert!(
            asks(&Method::GET, "/state") && asks(&Method::POST, "/chats/c/messages") && asks(&Method::POST, "/asks/a")
        );
        for (method, path) in [(Method::POST, "/push"), (Method::GET, "/entrance"), (Method::GET, "/profile/file")] {
            assert!(!asks(&method, path), "{method} {path}");
        }
    }
}
