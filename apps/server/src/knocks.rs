//! Somebody outside has said the right password, and the devices of the person are asked whether to let them in. The screen outside shows a
//! number, the devices show three: whoever only wants to be rid of the question lets nobody in with a careless yes. One question at a
//! time, for a few minutes and for one answer.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::watch;

use crate::guard::{hash, random, seconds, secret};
use crate::visits::day;
use crate::{News, Server};

/// What has become of it. The one who waits outside is told in words of its own.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Waits,
    Yes,
    /// "This is not me."
    NotMe,
    /// Another number than the one outside.
    WrongNumber,
    /// Nobody has answered.
    Late,
    /// Somebody else has come with the right password, and now they are asked about that one.
    Replaced,
}

/// Answered ones are kept a little: the one outside may have to ask again, because the answer got lost on the way.
const KEPT: i64 = 2 * 60;

struct Knock {
    id: String,
    /// The hash of what the one outside waits with.
    ticket: String,
    number: u8,
    choices: [u8; 3],
    name: String,
    guest: bool,
    ends: i64,
    /// It has taken the place of another one.
    again: bool,
    state: watch::Sender<State>,
    /// Which device has said yes.
    by: Option<String>,
    /// The code of the link that comes of it. One yes is one device, however often somebody asks for what he has got already.
    link: Option<String>,
}

/// What the devices are shown. The right number is not in it: they must not know it either.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asked {
    pub id: String,
    /// What it says it is: `Chrome на Windows`.
    pub name: String,
    /// It wants to be forgotten after an hour.
    pub guest: bool,
    pub choices: [u8; 3],
    pub ends_at: String,
    pub again: bool,
}

/// For the one outside.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ticket {
    pub ticket: String,
    pub number: u8,
    pub ends_at: String,
}

/// Who may come in now.
#[derive(Clone, PartialEq, Debug)]
pub struct Expected {
    pub id: String,
    pub name: String,
    pub guest: bool,
    pub by: Option<String>,
    /// The code of the link that it gets, unless it is a guest.
    pub link: String,
    /// It has not been told before.
    pub is_first: bool,
}

#[derive(Default)]
pub struct Knocks {
    /// The last one is the one that is asked about.
    all: Mutex<Vec<Knock>>,
}

/// Two digits, and two others beside them. In their order, so that the place says nothing.
fn numbers() -> (u8, [u8; 3]) {
    let mut drawn = std::iter::repeat_with(random::<8>).flatten().filter(|byte| *byte < 180).map(|byte| 10 + byte % 90);
    let number = drawn.next().unwrap_or(10);
    let mut choices = [number; 3];
    choices[1] = drawn.find(|one| *one != number).unwrap_or(11);
    choices[2] = drawn.find(|one| *one != number && *one != choices[1]).unwrap_or(12);
    choices.sort_unstable();
    (number, choices)
}

impl Knocks {
    fn all(&self) -> MutexGuard<'_, Vec<Knock>> {
        let mut all = self.all.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let now = seconds();
        all.retain(|knock| now < knock.ends + KEPT);
        all
    }

    /// `true` beside it: somebody has waited already, and does so for nothing from now on.
    fn begin(&self, name: &str, guest: bool, asks: i64) -> (String, Ticket, bool) {
        let (ticket, id, (number, choices)) = (secret(), secret(), numbers());
        let ends = seconds() + asks;
        let mut all = self.all();
        let before = all.iter().find(|knock| *knock.state.borrow() == State::Waits);
        let again = before.is_some();
        before.into_iter().for_each(|knock| _ = knock.state.send_replace(State::Replaced));
        let knock = Knock {
            id: id.clone(),
            ticket: hash(&ticket),
            number,
            choices,
            name: name.to_owned(),
            guest,
            ends,
            again,
            state: watch::channel(State::Waits).0,
            by: None,
            link: None,
        };
        all.push(knock);
        (id, Ticket { ticket, number, ends_at: day(ends) }, again)
    }

    /// The one that waits for an answer at this moment.
    pub fn asked(&self) -> Option<Asked> {
        let (all, now) = (self.all(), seconds());
        let knock = all.last().filter(|knock| *knock.state.borrow() == State::Waits && knock.ends > now)?;
        let Knock { id, name, guest, choices, ends, again, .. } = knock;
        let (id, name) = (id.clone(), name.clone());
        Some(Asked { id, name, guest: *guest, choices: *choices, ends_at: day(*ends), again: *again })
    }

    /// The first answer counts. `None`: somebody else was quicker, or it is too late.
    pub fn answer(&self, id: &str, number: Option<u8>, by: &str) -> Option<State> {
        let (mut all, now) = (self.all(), seconds());
        let knock = all.iter_mut().find(|knock| knock.id == id && knock.ends > now)?;
        if *knock.state.borrow() != State::Waits {
            return None;
        }
        let state = match number {
            Some(number) if number == knock.number => State::Yes,
            Some(_) => State::WrongNumber,
            None => State::NotMe,
        };
        knock.by = Some(by.to_owned());
        knock.state.send_replace(state);
        Some(state)
    }

    /// Nobody has answered in time. `false` when somebody has.
    fn is_late(&self, id: &str) -> bool {
        let all = self.all();
        let Some(knock) = all.iter().find(|knock| knock.id == id) else { return false };
        let was_late = *knock.state.borrow() == State::Waits;
        if was_late {
            knock.state.send_replace(State::Late);
        }
        was_late
    }

    /// For the one that waits outside. `None`: nobody knows that ticket, or not any more.
    pub fn heard(&self, ticket: &str) -> Option<watch::Receiver<State>> {
        let ticket = hash(ticket);
        self.all().iter().find(|knock| knock.ticket == ticket).map(|knock| knock.state.subscribe())
    }

    /// After a yes, for whoever has the ticket.
    pub fn expected(&self, ticket: &str) -> Option<Expected> {
        let ticket = hash(ticket);
        let mut all = self.all();
        let knock = all.iter_mut().find(|knock| knock.ticket == ticket && *knock.state.borrow() == State::Yes)?;
        let is_first = knock.link.is_none();
        let link = knock.link.get_or_insert_with(secret).clone();
        let Knock { id, name, guest, by, .. } = knock;
        Some(Expected { id: id.clone(), name: name.clone(), guest: *guest, by: by.clone(), link, is_first })
    }

    /// There is another password now. Nobody is let in any more who has come with the one before, also when the yes was said already.
    pub fn forget_all(&self) {
        // Whoever waits hears it before the line to him is gone.
        self.all().drain(..).for_each(|knock| _ = knock.state.send_replace(State::Late));
    }

    /// This device was disconnected. Its yes is worth nothing from now on, and neither is a ticket that has made a guest of it.
    pub fn forget(&self, device: &str) {
        self.all().retain(|knock| knock.id != device && knock.by.as_deref() != Some(device));
    }
}

impl Server {
    /// Asks the devices. `true` beside it: another question was still open, and nobody will answer that one any more.
    pub fn knock(self: &Arc<Self>, name: &str, guest: bool, asks: i64) -> (Ticket, bool) {
        let (id, ticket, again) = self.entrance.knocks.begin(name, guest, asks);
        self.tell_of_the_knock();
        let server = Arc::downgrade(self);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(u64::try_from(asks).unwrap_or_default())).await;
            if let Some(server) = server.upgrade().filter(|server| server.entrance.knocks.is_late(&id)) {
                server.nobody_has_answered();
            }
        });
        (ticket, again)
    }

    pub fn tell_of_the_knock(&self) {
        self.tell(News::Knock { knock: self.entrance.knocks.asked() });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_right_number_is_one_of_three_and_its_place_says_nothing() {
        let mut places = [0u32; 3];
        for _ in 0..3000 {
            let (number, choices) = numbers();
            assert!(
                choices.iter().all(|one| (10..=99).contains(one)) && choices[0] < choices[1] && choices[1] < choices[2]
            );
            places[choices.iter().position(|one| *one == number).unwrap()] += 1;
        }
        assert!(places.iter().all(|many| (800..1200).contains(many)), "{places:?}");
    }

    #[test]
    fn a_question_is_there_for_one_answer() {
        let knocks = Knocks::default();
        let (id, ticket, again) = knocks.begin("Chrome на Windows", true, 60);
        assert!(!again && knocks.expected(&ticket.ticket).is_none() && knocks.heard("made up").is_none());
        let asked = knocks.asked().unwrap();
        assert!(asked.id == id && asked.choices.contains(&ticket.number) && !asked.again);
        assert!(!serde_json::to_string(&asked).unwrap().contains(&ticket.ticket));
        assert_eq!(knocks.answer("another", Some(ticket.number), "mac"), None);
        assert_eq!(knocks.answer(&id, Some(ticket.number), "phone"), Some(State::Yes));
        assert_eq!((knocks.answer(&id, None, "mac"), knocks.asked()), (None, None), "somebody was quicker");
        assert!(!knocks.is_late(&id));
        let expected = knocks.expected(&ticket.ticket).unwrap();
        assert_eq!((expected.guest, expected.by.as_deref(), expected.is_first), (true, Some("phone"), true));
        let again = Expected { is_first: false, ..expected };
        assert_eq!(knocks.expected(&ticket.ticket), Some(again), "the answer may get lost, and it gets the same one");
        knocks.forget("phone");
        assert_eq!(knocks.expected(&ticket.ticket), None, "that phone was stolen, and its yes with it");
    }

    #[test]
    fn a_wrong_number_and_a_no_let_nobody_in() {
        for (number, wanted) in [(Some(0), State::WrongNumber), (None, State::NotMe)] {
            let knocks = Knocks::default();
            let (id, ticket, _) = knocks.begin("Chrome", false, 60);
            assert_eq!(knocks.answer(&id, number, "phone"), Some(wanted));
            assert_eq!(knocks.answer(&id, Some(ticket.number), "phone"), None, "there is no second try");
            assert_eq!(*knocks.heard(&ticket.ticket).unwrap().borrow(), wanted);
            assert!(knocks.expected(&ticket.ticket).is_none());
        }
    }

    #[test]
    fn the_second_one_takes_the_place_of_the_first() {
        let knocks = Knocks::default();
        let (first, one, _) = knocks.begin("Safari", false, 60);
        let (second, two, again) = knocks.begin("Chrome", false, 60);
        assert!(again && *knocks.heard(&one.ticket).unwrap().borrow() == State::Replaced);
        assert_eq!(knocks.answer(&first, Some(one.number), "phone"), None);
        assert!(knocks.asked().is_some_and(|asked| asked.id == second && asked.again));
        assert_eq!(knocks.answer(&second, Some(two.number), "phone"), Some(State::Yes));
        assert!(knocks.expected(&one.ticket).is_none() && knocks.expected(&two.ticket).is_some());
    }

    #[test]
    fn it_does_not_wait_for_ever() {
        let knocks = Knocks::default();
        let (id, ticket, _) = knocks.begin("Chrome", false, 0);
        assert_eq!((knocks.answer(&id, Some(ticket.number), "phone"), knocks.asked()), (None, None));
        assert!(knocks.is_late(&id) && !knocks.is_late(&id));
        assert_eq!(*knocks.heard(&ticket.ticket).unwrap().borrow(), State::Late);
        let (id, ticket, _) = knocks.begin("Chrome", false, -KEPT);
        assert!(knocks.heard(&ticket.ticket).is_none() && !knocks.is_late(&id), "and is forgotten");
    }
}
