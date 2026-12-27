//! Messages that the clock sends: every hour, every morning on working days. The Mac has to be awake. What was missed
//! while it slept is said once when it wakes, and not as many times as it was missed.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use jiff::civil::Time;
use jiff::tz::TimeZone;
use jiff::{Timestamp, ToSpan as _, ZonedDateTime};
use uuid::Uuid;

use crate::core::{Core, How, Said};
use crate::model::{NewMessage, Push, Repeat, Rule};
use crate::{note, word};

const LOOK_EVERY: Duration = Duration::from_secs(15);
const MOST_OFTEN: u32 = 5;

fn time_of(text: &str) -> Result<Time> {
    Time::strptime("%H:%M", text).context(word!("Время пишется так: 09:30", "A time is written like this: 09:30"))
}

fn check(rule: &Rule) -> Result<()> {
    match rule {
        Rule::Every { minutes } if (MOST_OFTEN..=60 * 24 * 31).contains(minutes) => Ok(()),
        Rule::Every { .. } => bail!(word!(
            "Повторять можно от раза в 5 минут до раза в месяц",
            "It can repeat no more than every 5 minutes and no less than once a month"
        )),
        Rule::At { time, days } => {
            time_of(time)?;
            if days.is_empty() || !days.iter().all(|day| (1..=7).contains(day)) {
                bail!(word!("Выбери дни недели", "Choose the days of the week"));
            }
            Ok(())
        }
    }
}

/// The first moment after `now` that the rule names, in the time of the day where the Mac is.
pub fn next(rule: &Rule, now: &ZonedDateTime) -> Option<Timestamp> {
    match rule {
        Rule::Every { minutes } => now.timestamp().checked_add(i64::from(*minutes).minutes()).ok(),
        Rule::At { time, days } => {
            let time = time_of(time).ok()?;
            (0..=7).find_map(|ahead| {
                let day = now.date().checked_add(ahead.days()).ok()?;
                // A time that the clocks skip in spring moves by itself.
                let moment = day.to_datetime(time).to_zoned_datetime(now.time_zone().clone()).ok()?;
                let is_right = days.contains(&day.weekday().to_monday_one_offset()) && moment > *now;
                is_right.then(|| moment.timestamp())
            })
        }
    }
}

impl Core {
    pub fn keep_repeat(
        &self,
        id: Option<&str>,
        chat: &str,
        text: &str,
        to: &[String],
        rule: Rule,
        on: bool,
    ) -> Result<Repeat> {
        check(&rule)?;
        let text = text.trim();
        if text.is_empty() || text.chars().count() > 20_000 {
            bail!(word!("Напиши, что повторять", "Write what to repeat"));
        }
        let inner = self.lock();
        let known = inner.chat(chat)?;
        if to.is_empty() || !to.iter().all(|id| known.members.iter().any(|member| member.id == *id)) {
            bail!(word!("Выбери, кому говорить", "Choose who should hear it"));
        }
        let now = Timestamp::now().to_zoned_datetime(TimeZone::system());
        let repeat = Repeat {
            id: id.map_or_else(|| Uuid::new_v4().to_string(), str::to_owned),
            chat_id: chat.to_owned(),
            text: text.to_owned(),
            to: to.to_vec(),
            next: on.then(|| next(&rule, &now)).flatten().map(|moment| moment.to_string()),
            rule,
            on,
        };
        inner.store.write(|to| {
            to.keep_repeat(&repeat)?;
            to.tell(Push::Repeats { repeats: to.repeats()? });
            Ok(())
        })?;
        Ok(repeat)
    }

    pub fn drop_repeat(&self, id: &str) -> Result<()> {
        self.lock().store.write(|to| {
            to.drop_repeat(id)?;
            to.tell(Push::Repeats { repeats: to.repeats()? });
            Ok(())
        })
    }

    /// Looks at the clock until the core is gone.
    pub fn follow_the_clock(self: &Arc<Self>) {
        let core = Arc::downgrade(self);
        tokio::spawn(async move {
            while let Some(core) = core.upgrade() {
                core.say_what_is_due(&Timestamp::now().to_zoned_datetime(TimeZone::system()));
                core.go_on_when_it_is_time();
                core.look_at_the_room();
                core.make_room_in_memory();
                if core.lock().awake.is_somebody_at_work() {
                    core.give_a_sign();
                }
                core.look_for_left_if_need_be().await;
                let tidies = core.clone();
                let _ = tokio::task::spawn_blocking(move || tidies.shorten_logs()).await;
                drop(core);
                tokio::time::sleep(LOOK_EVERY).await;
            }
        });
    }

    pub fn say_what_is_due(self: &Arc<Self>, now: &ZonedDateTime) {
        let Ok(repeats) = self.lock().store.repeats() else { return };
        for mut repeat in repeats.into_iter().filter(|repeat| repeat.on) {
            let Some(at) = repeat.next.as_ref().and_then(|next| next.parse::<Timestamp>().ok()) else { continue };
            let after = next(&repeat.rule, now);
            // It never lies further away than its rule names from now on, unless the clock of the Mac was set back: then it would be silent
            // for as long as that.
            let is_too_far = after.is_some_and(|after| after < at);
            if at > now.timestamp() && !is_too_far {
                continue;
            }
            repeat.next = after.map(|moment| moment.to_string());
            if !is_too_far && let Err(problem) = self.say_what_repeats(&repeat, "") {
                // The chat is in the trash, or nobody is left in it. The person switches it on again if it is wanted.
                note!("a repeat was switched off: {problem:#}");
                (repeat.on, repeat.next) = (false, None);
            }
            let inner = self.lock();
            let _ = inner.store.write(|to| to.keep_repeat(&repeat));
            if let Ok(repeats) = inner.store.repeats() {
                self.send(Push::Repeats { repeats });
            }
        }
    }

    /// The person does not wait for the clock. When it speaks next stays as it was, and one that is switched off stays off. In which chat
    /// it was said, and where it has gone there.
    pub fn repeat_now(self: &Arc<Self>, id: &str, key: &str) -> Result<(String, Said)> {
        let said = self.once(key, || {
            let repeat = self.lock().store.repeats()?.into_iter().find(|repeat| repeat.id == id);
            let repeat = repeat.context(word!("В расписании этого уже нет", "This is not in the schedule any more"))?;
            let said = self.say_what_repeats(&repeat, key)?.context(word!(
                "Прошлый раз ещё не закончен. Дождись ответа или останови его",
                "The last time is still being answered. Wait for it or stop it"
            ))?;
            Ok((repeat.chat_id, said))
        })?;
        Ok(serde_json::from_str(&said)?)
    }

    /// `None`: everybody is still busy with the last time.
    fn say_what_repeats(self: &Arc<Self>, repeat: &Repeat, key: &str) -> Result<Option<Said>> {
        let chat = self.lock().chat(&repeat.chat_id)?;
        if chat.deleted_at.is_some() {
            bail!(word!("Чат в корзине. Верни его, чтобы продолжить", "The chat is in the trash. Restore it to go on"));
        }
        if chat.archived {
            bail!(word!(
                "Чат в архиве. Верни его, чтобы продолжить",
                "The chat is in the archive. Bring it back to go on"
            ));
        }
        let here: Vec<String> =
            repeat.to.iter().filter(|id| chat.members.iter().any(|member| member.id == **id)).cloned().collect();
        // Whoever is still busy with the last time does not get a heap of the same.
        let is_free = |id: &String| {
            chat.members
                .iter()
                .any(|member| member.id == *id && member.queued == 0 && member.state == Default::default())
        };
        let free: Vec<String> = here.iter().filter(|id| is_free(id)).cloned().collect();
        if here.is_empty() {
            bail!(word!(
                "Тех, кому это говорить, в чате больше нет. Выбери других",
                "Nobody who should hear it is left in the chat. Choose others"
            ));
        }
        if free.is_empty() && self.lock().is_answering(&here, &repeat.text) {
            return Ok(None);
        }
        // When all of them are at work with something else it stands in the line, once at most.
        let to = if free.is_empty() { here } else { free };
        let message = NewMessage { key: key.to_owned(), text: repeat.text.clone(), to, ..NewMessage::default() };
        self.say_as(&repeat.chat_id, &message, How::ByTheClock(&repeat.id)).map(Some)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> ZonedDateTime {
        text.parse::<ZonedDateTime>().unwrap()
    }

    #[test]
    fn the_next_time_is_found_by_the_clock_on_the_wall() {
        let morning = |days: &[i8]| Rule::At { time: "09:30".into(), days: days.to_vec() };
        // A Thursday.
        let now = at("2026-12-24T08:00:00+03:00[Europe/Moscow]");
        let shown = |rule: &Rule, now: &ZonedDateTime| {
            next(rule, now).unwrap().to_zoned_datetime(now.time_zone().clone()).strftime("%a %H:%M").to_string()
        };
        assert_eq!(shown(&morning(&[1, 2, 3, 4, 5]), &now), "Thu 09:30");
        let later = at("2026-12-25T09:30:00+03:00[Europe/Moscow]");
        assert_eq!(shown(&morning(&[1, 2, 3, 4, 5]), &later), "Mon 09:30", "not twice in the same minute");
        assert_eq!(shown(&morning(&[4]), &at("2026-12-24T10:00:00+03:00[Europe/Moscow]")), "Thu 09:30");
        assert_eq!(shown(&Rule::Every { minutes: 90 }, &now), "Thu 09:30");
        // In the night when the clocks go forward there is no 02:30.
        let spring = at("2026-03-28T23:00:00+01:00[Europe/Berlin]");
        assert_eq!(shown(&Rule::At { time: "02:30".into(), days: vec![7] }, &spring), "Sun 03:30");
    }

    #[test]
    fn a_rule_that_makes_no_sense_is_refused() {
        for rule in [
            Rule::Every { minutes: 1 },
            Rule::Every { minutes: 60 * 24 * 40 },
            Rule::At { time: "25:00".into(), days: vec![1] },
            Rule::At { time: "9".into(), days: vec![1] },
            Rule::At { time: "09:00".into(), days: vec![] },
            Rule::At { time: "09:00".into(), days: vec![0] },
        ] {
            assert!(check(&rule).is_err(), "{rule:?}");
        }
    }
}
