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

/// What a guest may change, `*` for a name: he talks with agents, answers them and looks after the chats. Whatever is not named here is not for
/// him, also what nobody has thought of yet: a message that is repeated, a skill, a yes to what a folder starts by itself or another
/// subscription would still be there when his hour is over. Whoever adds a line thinks of the day after.
const FOR_A_GUEST: &[(Method, &str)] = &[
    (Method::POST, "/chats"),
    (Method::PATCH, "/chats/*"),
    (Method::PUT, "/chats/*/bounds"),
    (Method::POST, "/chats/*/messages"),
    (Method::POST, "/chats/*/look"),
    (Method::POST, "/chats/*/line"),
    (Method::POST, "/chats/*/ways/*"),
    (Method::POST, "/chats/*/branch"),
    (Method::POST, "/chats/*/before"),
    (Method::POST, "/chats/*/before/undo"),
    (Method::PATCH, "/chats/*/changes"),
    (Method::PATCH, "/chats/*/brief"),
    (Method::POST, "/chats/*/papers"),
    (Method::POST, "/chats/*/members"),
    (Method::PATCH, "/members/*"),
    (Method::DELETE, "/members/*"),
    (Method::POST, "/members/*/stop"),
    (Method::POST, "/members/*/again"),
    (Method::POST, "/members/*/answer"),
    (Method::POST, "/asks/*"),
    // Once. "In this chat" is not for him (api.rs).
    (Method::POST, "/refusals/*"),
    (Method::PATCH, "/line/*"),
    (Method::DELETE, "/line/*"),
    (Method::POST, "/line/*/first"),
    (Method::POST, "/line/*/now"),
    (Method::PUT, "/begun/*"),
    (Method::DELETE, "/begun/*"),
    (Method::DELETE, "/left/*"),
    (Method::POST, "/files"),
    (Method::POST, "/files/*/copy"),
    (Method::DELETE, "/files/*"),
    (Method::POST, "/voice"),
    (Method::POST, "/voice/ready"),
    (Method::POST, "/voice/*"),
    (Method::DELETE, "/voice/*"),
    (Method::POST, "/briefs"),
    (Method::POST, "/projects/*/digest"),
    (Method::PATCH, "/projects/*/digest"),
    (Method::POST, "/projects/*/files"),
    (Method::POST, "/projects/*/trees"),
    (Method::POST, "/folders/which"),
    (Method::POST, "/repeats/*/now"),
    (Method::POST, "/accounts/*/refresh"),
    // Only how the page looks (`may_set`).
    (Method::PATCH, "/settings"),
    // Himself, and after a code what was lost (`Visit::may_take_off`).
    (Method::DELETE, "/devices/*"),
    // What a page says by itself.
    (Method::POST, "/here"),
    (Method::POST, "/page"),
    (Method::POST, "/trouble"),
    (Method::POST, "/outside/misses"),
];

/// He may look at everything but this: how one gets in, the phones of the person, and all of it at once, to be taken along.
const NOT_TO_BE_SEEN: &[&str] = &["/entrance", "/push/phones", "/profile/file", "/chats.zip", "/library/backup"];

pub fn may(method: &Method, path: &str) -> bool {
    if [Method::GET, Method::HEAD].contains(method) {
        return !NOT_TO_BE_SEEN.iter().any(|wanted| is_path(wanted, path));
    }
    FOR_A_GUEST.iter().any(|(one, wanted)| one == method && is_path(wanted, path))
}

/// How the page looks, what is folded in it, what was seen, and a "not now". The other settings say how agents work, what the person answers
/// with one press, what rings, and whether the Mac stays awake for the phone.
const LOOKS: &[&str] = &[
    "boardTasks",
    "boardView",
    "boardsReminder",
    "bringOffered",
    "chronicle",
    "chronicleSeen",
    "chronicleTold",
    "clockApart",
    "companion",
    "copiesOffered",
    "folded",
    "folderView",
    "icon",
    "language",
    "limitsFolded",
    "metReplies",
    "overview",
    "palette",
    "papers",
    "pinned",
    "pinnedChats",
    "present",
    "settled",
    "sidebar",
    "skillsOrder",
    "teamBoard",
    "teamViews",
    "text",
    "theme",
    "unsorted",
];

pub fn may_set(setting: &str) -> bool {
    LOOKS.contains(&setting) || setting.starts_with("overviewOut:")
}

#[derive(Clone, PartialEq, Debug)]
pub struct Visit {
    pub id: String,
    pub name: String,
    since: i64,
    pub ends: i64,
    /// It came with a code instead of the phone.
    by_code: bool,
    /// The device that has said yes, or has shown the letters. The guest goes together with it: it may be a stolen one.
    by: Option<String>,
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
            by: self.by.clone(),
            brought: Vec::new(),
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
    fn let_in(&self, id: &str, name: &str, by_code: bool, by: Option<&str>, stays: i64) -> String {
        let (token, now) = (format!("{OF_A_GUEST}{}", secret()), seconds());
        let mut inside = self.inside();
        inside.retain(|_, visit| visit.id != id);
        while inside.len() >= MOST {
            let oldest = inside.iter().min_by_key(|(_, visit)| visit.since).map(|(key, _)| key.clone());
            oldest.map(|key| inside.remove(&key));
        }
        let by = by.map(str::to_owned);
        let visit = Visit { id: id.to_owned(), name: name.to_owned(), since: now, ends: now + stays, by_code, by };
        inside.insert(hash(&token), visit);
        token
    }

    /// This one, or everybody whom this device has let in. Gives those that are gone.
    pub fn put_out(&self, id: &str) -> Vec<String> {
        let mut inside = self.inside();
        let goes = |visit: &Visit| visit.id == id || visit.by.as_deref() == Some(id);
        let gone = inside.values().filter(|visit| goes(visit)).map(|visit| visit.id.clone()).collect();
        inside.retain(|_, visit| !goes(visit));
        gone
    }
}

impl Server {
    /// A guest comes in, and somebody looks at the clock for it: its open pages end with the hour, not only its next question.
    pub fn let_a_guest_in(
        self: &Arc<Self>,
        id: &str,
        name: &str,
        by_code: bool,
        by: Option<&str>,
        stays: i64,
    ) -> String {
        let token = self.visits.let_in(id, name, by_code, by, stays);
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
        let [short, long] = [(0, "a"), (60, "b")].map(|(stays, id)| visits.let_in(id, "Chrome", false, None, stays));
        assert!(long.starts_with(OF_A_GUEST) && visits.who(&short).is_none());
        assert_eq!(visits.who(&long).map(|visit| visit.id).as_deref(), Some("b"));
        assert!(visits.who("guest-made-up").is_none() && visits.who("").is_none());
        assert_eq!((visits.put_out("b"), visits.put_out("b")), (vec!["b".to_owned()], vec![]));
        assert!(visits.who(&long).is_none());
    }

    #[test]
    fn whoever_asks_again_is_one_guest_and_not_two() {
        let visits = Visits::default();
        let [first, second] = [(); 2].map(|()| visits.let_in("a", "Chrome", false, None, 60));
        assert!(visits.who(&first).is_none() && visits.who(&second).is_some());
        for number in 0..2 * MOST {
            visits.let_in(&number.to_string(), "Chrome", false, None, 60);
        }
        assert_eq!(visits.all().len(), MOST);
    }

    #[test]
    fn only_after_a_code_a_guest_can_take_off_what_was_lost_and_not_for_long() {
        let visit =
            |by_code, since| Visit { id: "g".into(), name: String::new(), since, ends: i64::MAX, by_code, by: None };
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
        for (method, path) in [
            (Method::POST, "/push"),
            (Method::GET, "/entrance"),
            (Method::GET, "/profile/file"),
            (Method::HEAD, "/chats.zip"),
            (Method::POST, "/repeats"),
            (Method::PUT, "/library/x"),
            (Method::POST, "/chats/c/trust"),
            // One that nobody has thought of yet.
            (Method::POST, "/chats/c/tomorrow"),
        ] {
            assert!(!asks(&method, path), "{method} {path}");
        }
        assert!(may_set("theme") && may_set("overviewOut:p") && !may_set("awake") && !may_set("tomorrow"));
    }
}
