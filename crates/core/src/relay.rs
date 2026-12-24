//! One member checks the others without being asked every time. When everybody who was given a task has done it, the one
//! who checks gets the word. If something was found, it goes back to those who did it, as often as the person has
//! allowed. A new word of the person ends all of this: from then on the person leads.

use crate::core::Inner;
use crate::model::{Body, ChatEvent, Check, Relayed, TurnStatus};
use crate::store::MemberRow;
use crate::word;

const CHECK: &str = "<check>\nThe others are done with their task: you see the task and what they say about it above. Check \
the work, and change nothing yourself.\n- Look at the work itself and not at the words about it: the changed files as a \
whole (`git status`, `git diff`) and the places that use them.\n- Run what can be run: the tests, the types, the thing \
itself.\n- Say only what you are sure about and what matters: errors, forgotten parts of the task, something broken \
beside it. No matters of taste.\nThe last answer begins with a line of its own: \"GOOD\" or \"AGAIN\". After \
\"AGAIN\" a short list: where, what is wrong, how to see it. Write in the language of the task.\n</check>";

const FIX: &str = "<fix>\nYour work has been checked, and something was found: it is in the last answer above. Go through \
it point by point. Correct what is right, and where you do not agree, say why. Then say in a few words what has \
changed.\n</fix>";

/// The verdict is asked for in the language of the app, because the person reads it. Both are understood.
fn check() -> String {
    let (good, again) = word!(("Принято", "Доработать"), ("Approved", "Changes requested"));
    CHECK.replace("GOOD", good).replace("AGAIN", again)
}

#[derive(PartialEq, Debug)]
enum Verdict {
    Good,
    Again,
}

/// The last line that is a verdict. Before it the member may have said what it is looking at.
fn verdict(answers: &[&str]) -> Option<Verdict> {
    let lines = answers.iter().flat_map(|answer| answer.lines()).collect::<Vec<_>>();
    lines.iter().rev().find_map(|line| {
        let words = line.trim_matches(|letter: char| !letter.is_alphabetic()).to_lowercase();
        // A line of its own, or the beginning of a short one: "Доработать: две находки".
        let begins = |word: &str| words.starts_with(word) && words.chars().count() < 60;
        if begins("принято") || begins("approved") {
            Some(Verdict::Good)
        } else if begins("доработать") || begins("changes requested") {
            Some(Verdict::Again)
        } else {
            None
        }
    })
}

impl Inner {
    /// What follows from the end of an answer to the message `said`: a word that is given on, or nothing.
    pub(crate) fn what_follows(&self, member: &MemberRow, said: i64) -> Option<Body> {
        let chat = self.store.chat(&member.chat).ok()??;
        let Check { by, rounds } = chat.check?;
        self.store.member(&by).ok()??;
        let message = self.store.between(&member.chat, said - 1, said + 1).ok()?.into_iter().next()?;
        let since: Vec<ChatEvent> = self.store.between(&member.chat, said, i64::MAX).ok()?;
        let person_leads = since.iter().any(|event| matches!(event.body, Body::User { .. }));
        if person_leads || chat.deleted.is_some() {
            return None;
        }
        if member.id == by {
            let Body::Relay { what: Relayed::Check, of, round, .. } = message.body else { return None };
            let answers: Vec<&str> =
                since.iter().filter(|event| event.member_id.as_ref() == Some(&by)).filter_map(answer).collect();
            let again = verdict(&answers) == Some(Verdict::Again) && round < rounds;
            let fix = || Body::Relay { what: Relayed::Fix, text: FIX.into(), to: of, of: vec![by], round, rounds };
            return again.then(fix);
        }
        let (to, round) = match message.body {
            Body::User { to, .. } => (to, 1),
            Body::Relay { what: Relayed::Fix, to, round, .. } => (to, round + 1),
            _ => return None,
        };
        let authors: Vec<String> = to.into_iter().filter(|id| *id != by).collect();
        // How each has ended. Somebody who has not makes everybody wait.
        let ends: Option<Vec<TurnStatus>> = authors.iter().map(|id| end_of(&since, id)).collect();
        let ends = ends?;
        let is_done = ends.contains(&TurnStatus::Done) && !ends.contains(&TurnStatus::Stopped);
        (is_done && round <= rounds).then(|| Body::Relay {
            what: Relayed::Check,
            text: check(),
            to: vec![by],
            of: authors,
            round,
            rounds,
        })
    }
}

fn answer(event: &ChatEvent) -> Option<&str> {
    if let Body::Answer { text } = &event.body { Some(text) } else { None }
}

fn end_of(since: &[ChatEvent], member: &str) -> Option<TurnStatus> {
    since.iter().rev().filter(|event| event.member_id.as_deref() == Some(member)).find_map(|event| match event.body {
        Body::Turn { status, .. } => Some(status),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_verdict_is_a_line_of_its_own() {
        for (answers, said) in [
            (&["Смотрю изменения.", "Принято\n\nТесты зелёные."][..], Some(Verdict::Good)),
            (&["**Доработать**\n\n1. Нет теста"], Some(Verdict::Again)),
            (&["Доработать: две находки"], Some(Verdict::Again)),
            (&["Доработать\n1. Опечатка", "Проверил ещё раз.\n\n«Принято»"], Some(Verdict::Good)),
            (
                &["Решение принято хорошее, доработать нечего, но на всякий случай посмотрю ещё на соседний модуль"],
                None,
            ),
            (&["Принято во внимание всё, что сказано выше, и теперь я ещё раз посмотрю на соседние файлы"], None),
            (&["Всё хорошо"], None),
            (&[], None),
        ] {
            assert_eq!(verdict(answers), said, "{answers:?}");
        }
    }
}
