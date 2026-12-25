//! Messages that never got a turn. In a chat of ours each gets one, in the order in which they were said. In a terminal some get none: a
//! command like `/model`, a message that was stopped before the first word, the first of two that were said at one go. An older
//! Gorynych has brought chats without an end for them, and every answer behind one would belong to the message before its own.
//!
//! One that was passed over is such a message, because a member is given the next one when it is through with the last. There was a
//! time when messages stood in the chat while they waited: then there are as many turns as messages, and all of them were answered.
//!
//! The page does the same when it draws a chat (`web/src/thread/unanswered.ts`), and the tests of both have the same cases.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use jiff::{SignedDuration, Timestamp};

use crate::store::Light;

/// Nobody is silent for so long before the first word to a message that is theirs.
const SILENT: SignedDuration = SignedDuration::from_hours(1);

/// What a member has to answer, counted by messages and by turns.
#[derive(Default)]
struct Debt {
    /// Messages that have had no turn yet, the oldest first. True: it came while the member was at work, and is next.
    open: VecDeque<bool>,
    /// So many of them were there already when the last turn ended.
    left: usize,
    ended: Option<Timestamp>,
    /// Behind each of these came another message for this member alone, and the member had not said a word yet.
    passed: Vec<i64>,
    /// The last thing about this member is this message.
    fresh: Option<i64>,
    is_at_work: bool,
    /// The last turn was stopped and nothing waits. What the member still says is about the same message.
    goes_on: bool,
}

impl Debt {
    /// By the count something was left to answer, and the member has done nothing for an hour: there was nothing left.
    fn was_silent(&self, at: Option<Timestamp>) -> bool {
        let since = self.ended.zip(at).map(|(ended, at)| ended.duration_until(at));
        self.left > 0 && !self.is_at_work && since.is_some_and(|since| since > SILENT)
    }

    fn give_up(&mut self) -> Vec<i64> {
        self.open.drain(..self.left);
        self.left = 0;
        std::mem::take(&mut self.passed)
    }
}

/// For every member the numbers of these messages.
pub(crate) fn unanswered(events: &[Light]) -> HashMap<String, HashSet<i64>> {
    let mut messages: HashSet<i64> = HashSet::new();
    let mut debts: HashMap<&str, Debt> = HashMap::new();
    let mut found: HashMap<String, HashSet<i64>> = HashMap::new();
    for event in events {
        let at = event.at.parse().ok();
        let is_message = event.kind == "user" || event.kind == "relay";
        let about: BTreeSet<&str> = if is_message {
            messages.insert(event.seq);
            event.to.iter().map(String::as_str).collect()
        } else {
            event.member.iter().filter(|_| event.kind != "ask_done").map(String::as_str).collect()
        };
        for &member in &about {
            let debt = debts.entry(member).or_default();
            if debt.was_silent(at) {
                found.entry(member.to_owned()).or_default().extend(debt.give_up());
            }
            if is_message {
                debt.open.push_back(debt.is_at_work);
                if !debt.is_at_work {
                    debt.passed.extend(debt.fresh.filter(|_| about.len() == 1));
                    debt.fresh = Some(event.seq);
                    debt.goes_on = false;
                }
                continue;
            }
            debt.fresh = None;
            if let Some(during) = event.during {
                // Read into an answer, a message shares the turn of the one before it.
                debt.open.pop_front();
                debt.passed.retain(|passed| *passed != during);
            }
            // When the message that was read there was put aside, the answer has ended here.
            let is_aside = event.of.is_some_and(|of| !messages.contains(&of));
            debt.is_at_work = event.kind != "turn" && !is_aside;
            if debt.is_at_work {
                continue;
            }
            if event.kind == "turn" && !debt.goes_on {
                debt.open.pop_front();
            }
            debt.goes_on = event.is_stopped && !debt.open.contains(&true);
            debt.left = debt.open.len();
            debt.ended = at;
            if debt.left == 0 {
                debt.passed.clear();
            }
        }
    }
    for (member, debt) in debts {
        found.entry(member.to_owned()).or_default().extend(debt.passed);
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A chat as it happens: `ask a b`, `a says`, `a ends`, `a stops`, and `a reads 4 1`, which is the message 4 in the middle of
    /// its answer to the message 1. `5 hours` go by. Gives the messages that `a` or `b` has never answered.
    fn never(happens: &[&str]) -> Vec<(String, i64)> {
        let mut now: Timestamp = "2026-12-23T10:00:00Z".parse().unwrap();
        let mut events = Vec::new();
        for what in happens {
            let words: Vec<&str> = what.split(' ').collect();
            if let [hours, "hours"] = words[..] {
                now += SignedDuration::from_hours(hours.parse().unwrap());
                continue;
            }
            let (of, during) = match words[..] {
                [_, "reads", of, during] => (Some(of.parse().unwrap()), Some(during.parse().unwrap())),
                _ => (None, None),
            };
            events.push(Light {
                seq: events.len() as i64 + 1,
                at: now.to_string(),
                member: (words[0] != "ask").then(|| words[0].to_owned()),
                kind: match words[..] {
                    ["ask", ..] => "user",
                    [_, "says"] => "answer",
                    [_, "ends" | "stops"] => "turn",
                    [_, "reads", ..] => "read",
                    _ => panic!("{what}"),
                }
                .into(),
                is_stopped: words.get(1) == Some(&"stops"),
                to: if words[0] == "ask" { words[1..].iter().map(|id| (*id).to_owned()).collect() } else { Vec::new() },
                of,
                during,
            });
        }
        let found = unanswered(&events).into_iter();
        let mut found: Vec<_> =
            found.flat_map(|(id, seqs)| seqs.into_iter().map(move |seq| (id.clone(), seq))).collect();
        found.sort();
        found
    }

    fn of_a(seqs: &[i64]) -> Vec<(String, i64)> {
        seqs.iter().map(|seq| ("a".to_owned(), *seq)).collect()
    }

    #[test]
    fn a_command_of_a_terminal_and_what_was_stopped_at_once_have_no_answer() {
        let talk = ["ask a", "ask a", "ask a", "a says", "a ends", "ask a", "ask a", "a says", "a ends"];
        assert_eq!(never(&talk), of_a(&[1, 2, 6]));
        let again = [&talk[..], &["ask a", "a says"][..]].concat();
        assert_eq!(never(&again), of_a(&[1, 2, 6]), "somebody is at work again");
        // The last one of the terminal, behind which somebody has written here.
        assert_eq!(never(&["ask a", "a says", "a ends", "ask a", "ask a"]), of_a(&[4]));
        assert!(never(&["ask a", "a says", "a ends", "ask a"]).is_empty(), "it may still be answered");
    }

    #[test]
    fn a_stopped_answer_may_go_on_and_a_program_may_say_something_by_itself() {
        let stopped = ["ask a", "ask a", "a says", "a stops", "a says", "a ends", "ask a", "a says", "a ends"];
        assert_eq!(never(&stopped), of_a(&[1]));
        assert_eq!(never(&["ask a", "ask a", "a says", "a ends", "24 hours", "a says", "a ends"]), of_a(&[1]));
    }

    #[test]
    fn a_chat_of_ours_in_which_messages_have_waited_has_an_answer_to_each() {
        let ours = ["ask a", "ask a", "a says", "a ends", "a says", "a ends"];
        assert!(never(&ours).is_empty());
        let joined = ["ask a", "a says", "ask a", "a reads 3 1", "a says", "a ends"];
        assert!(never(&[&joined[..], &ours[..]].concat()).is_empty());
        let there = ["72 hours", "ask a", "ask a", "a says", "a ends", "ask a", "a says", "a ends", "72 hours"];
        let here = ["ask a", "ask a", "a says", "ask a", "a stops", "a says", "a ends", "a says", "a ends"];
        assert_eq!(never(&[&ours[..], &there[..], &here[..]].concat()), of_a(&[7]));
    }

    #[test]
    fn whoever_is_still_at_an_earlier_message_has_not_passed_over_the_next() {
        let both = ["ask a b", "b says", "a says", "a ends", "ask a b", "a says", "a ends", "b ends"];
        let later = ["5 hours", "ask a b", "b says", "b ends", "b says", "b ends"];
        assert!(never(&[&both[..], &later[..]].concat()).is_empty());
    }

    #[test]
    fn an_answer_has_ended_where_a_message_was_read_that_is_put_aside_now() {
        assert_eq!(never(&["ask a", "a says", "a reads 90 1", "ask a", "ask a", "a says", "a ends"]), of_a(&[4]));
    }
}
