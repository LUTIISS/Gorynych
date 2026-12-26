//! How far agents go by themselves: where that is set, and what they are told about it.

mod common;

use common::{Desk, member};
use gorynych_core::Fork;
use gorynych_core::bounds::{Bounds, Finish, Never, Place};
use gorynych_core::core::Beginning;
use gorynych_core::model::*;
use gorynych_core::risk::Act;
use tokio::test;

const ALL: [&str; 3] = ["claude/own", "codex/own", "antigravity/own"];

fn line(finish: Finish) -> Bounds {
    Bounds { finish: Some(finish), ..Bounds::default() }
}

fn own(words: &str) -> Bounds {
    Bounds { words: Some(words.into()), ..Bounds::default() }
}

impl Desk {
    /// The whole message as one member of the chat was given it.
    async fn given(&mut self, chat: &Chat, place: usize) -> String {
        let id = chat.members[place].id.clone();
        self.core.say(&chat.id, "что слышал", std::slice::from_ref(&id)).unwrap();
        self.turns(&[&id]).await;
        self.said(chat, &id).pop().unwrap()
    }

    fn set(&self, place: Place, bounds: Bounds) {
        self.core.set_bounds(place, &bounds).unwrap();
    }

    /// A chat with one member that goes on by itself.
    fn alone(&self, account: &str, mode: Mode) -> Chat {
        let new = NewMember { mode, ..member(account) };
        self.core.create_chat(&self.project, &[new], None).unwrap()
    }

    /// What it was refused: its name, the command, and what of it goes too far.
    fn refused(&self, chat: &Chat) -> Vec<(String, String, Vec<Act>)> {
        let events = self.core.events(&chat.id, None, 500).unwrap().0.into_iter();
        let refused = |event: ChatEvent| match event.body {
            Body::Refused { id, title, beyond, .. } => Some((id, title, beyond)),
            _ => None,
        };
        events.filter_map(refused).collect()
    }

    async fn runs(&mut self, chat: &Chat, command: &str) -> String {
        let id = chat.members[0].id.clone();
        self.say(chat, &format!("выполни: {command}"));
        self.turns(&[&id]).await;
        self.said(chat, &id).pop().unwrap()
    }
}

#[test(flavor = "multi_thread")]
async fn every_program_is_told_once_where_the_work_ends_and_again_when_that_has_changed() {
    let mut desk = Desk::new().await;
    for account in ALL {
        let chat = desk.chat(&[account]);
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}: nothing is set, and nothing is said");
        desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        let said = desk.given(&chat, 0).await;
        assert!(said.starts_with("<about>\nHow far you go") && said.ends_with("</about>\n\nчто слышал"), "{said}");
        assert!(said.contains("Finish line: a draft pull request") && said.contains("CLAUDE.md"), "{account}: {said}");
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}: once is enough");
        desk.set(Place::Chat(&chat.id), line(Finish::Files));
        assert!(desk.given(&chat, 0).await.contains("Finish line: changed files"), "{account}");
        desk.set(Place::Chat(&chat.id), Bounds::default());
        assert!(desk.given(&chat, 0).await.contains("not set any more"), "{account}");
        assert_eq!(desk.given(&chat, 0).await, "что слышал", "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_chat_goes_before_its_project_and_the_words_of_all_places_add_up() {
    let mut desk = Desk::new().await;
    let project = desk.project.clone();
    let [chat, other] = [0, 1].map(|_| desk.chat(&["claude/own"]));
    desk.set(Place::Everywhere, Bounds { words: Some("  Коммиты на английском \n".into()), ..line(Finish::Commit) });
    desk.set(Place::Project(&project), own("Миграции не трогай"));
    desk.set(Place::Chat(&chat.id), Bounds { words: Some("Макеты не удаляй".into()), ..line(Finish::Task) });

    let said = desk.given(&chat, 0).await;
    let places =
        ["For everything:\n> Коммиты на английском", "For this project:\n> Миграции", "For this chat:\n> Макеты"];
    let found: Vec<Option<usize>> = places.iter().map(|words| said.find(words)).collect();
    assert!(found.iter().all(Option::is_some) && found.is_sorted(), "{found:?} {said}");
    assert!(said.contains("No finish line is set"), "the chat does not want the line from above: {said}");
    let said = desk.given(&other, 0).await;
    assert!(said.contains("Finish line: a commit") && !said.contains("Макеты"), "{said}");

    // What nobody has set is not kept, and a project of its own does not hear of the others.
    desk.set(Place::Everywhere, own(" "));
    let bounds = desk.core.state().unwrap().bounds;
    assert_eq!((bounds.everywhere, bounds.projects.len(), bounds.chats.len()), (Bounds::default(), 1, 1));
    let folder = desk.folder.with_file_name("Другой");
    std::fs::create_dir(&folder).unwrap();
    let elsewhere = desk.core.add_project(folder.to_str().unwrap()).unwrap();
    let alone = desk.core.create_chat(&elsewhere.id, &[member("codex/own")], None).unwrap();
    assert_eq!(desk.given(&alone, 0).await, "что слышал");
}

#[test(flavor = "multi_thread")]
async fn a_new_chat_is_told_with_its_very_first_message() {
    let mut desk = Desk::new().await;
    let begin = |desk: &Desk, words: Option<String>| {
        let bounds = Bounds { words, ..line(Finish::Branch) };
        let with = Beginning { text: Some("что слышал"), bounds, ..Beginning::default() };
        desk.core.begin_chat(&desk.project, &[member("claude/own")], &with)
    };
    let chat = begin(&desk, None).unwrap();
    let id = chat.members[0].id.clone();
    desk.turns(&[&id]).await;
    assert!(desk.said(&chat, &id)[0].contains("Finish line: the branch on GitHub"));
    // What is refused leaves no empty chat behind.
    let problem = begin(&desk, Some("я".repeat(4001))).unwrap_err().to_string();
    assert!(problem.contains("4000"), "{problem}");
    assert_eq!(desk.core.state().unwrap().chats.len(), 1);
}

#[test(flavor = "multi_thread")]
async fn whoever_checks_the_others_is_not_sent_to_the_finish_line() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let check = Check { by: chat.members[1].id.clone(), rounds: 1 };
    desk.core.change_chat(&chat.id, &ChatChange { check: Some(Some(check)), ..Default::default() }).unwrap();
    desk.set(Place::Everywhere, line(Finish::Ready));
    assert!(desk.given(&chat, 1).await.contains("nothing for you to finish"));
    // After its own part it is told what the other one has said.
    let maker = desk.given(&chat, 0).await;
    let own = maker.split("</about>").next().unwrap();
    assert!(own.contains("ready for review") && !own.contains("nothing for you"), "{own}");
}

#[test(flavor = "multi_thread")]
async fn they_outlive_a_restart_and_go_with_their_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    desk.set(Place::Chat(&chat.id), line(Finish::Commit));
    let heard = desk.until("the change", |push| match push {
        Push::Bounds { bounds } => Some(bounds.chats[&chat.id].clone()),
        _ => None,
    });
    assert_eq!(heard.await, line(Finish::Commit), "every page hears of it");
    desk.restart();
    assert_eq!(desk.core.state().unwrap().bounds.chats[&chat.id].finish, Some(Finish::Commit));
    for nowhere in [Place::Chat("nobody"), Place::Project("nowhere")] {
        assert!(desk.core.set_bounds(nowhere, &line(Finish::Commit)).is_err(), "{nowhere:?}");
    }
    desk.core.change_chat(&chat.id, &ChatChange { deleted: Some(true), ..Default::default() }).unwrap();
    assert_eq!(desk.core.state().unwrap().bounds.chats.len(), 1, "it may come back out of the trash");
    desk.core.erase_chat(&chat.id).unwrap();
    assert!(desk.core.state().unwrap().bounds.chats.is_empty());
}

#[test(flavor = "multi_thread")]
async fn without_questions_what_goes_too_far_is_refused_and_the_work_goes_on() {
    let mut desk = Desk::new().await;
    let reason = "boundaries that the person has set";
    for (account, heard) in ALL.into_iter().zip([reason, reason, "нет"]) {
        let chat = desk.alone(account, Mode::Full);
        assert_eq!(desk.runs(&chat, "git push origin main").await, "Ответ был: да", "{account}: nothing is set");
        desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        for (command, beyond) in [
            ("git commit -m x && git push -u origin fix && gh pr create --draft --fill", vec![]),
            ("pnpm add zod", vec![]),
            ("gh pr ready 12 && gh pr merge 12", vec![Act::Ready, Act::Merge]),
            ("git push origin main", vec![Act::PushMain]),
            ("gh pr comment 12 -b x", vec![Act::Write]),
            ("cat .env", vec![Act::Keys]),
        ] {
            let before = desk.refused(&chat).len();
            let said = desk.runs(&chat, command).await;
            let refused = desk.refused(&chat).split_off(before);
            let refused: Vec<_> = refused.into_iter().map(|(_, title, beyond)| (title, beyond)).collect();
            assert_eq!(said == "Ответ был: да", beyond.is_empty(), "{account}: {command}: {said}");
            assert!(beyond.is_empty() || said.contains(heard), "{account}: {said}");
            let expected = (!beyond.is_empty()).then(|| (command.to_owned(), beyond));
            assert_eq!(refused, expected.into_iter().collect::<Vec<_>>(), "{account}");
        }
        let asks = desk.core.events(&chat.id, None, 500).unwrap().0;
        assert!(!asks.iter().any(|event| matches!(event.body, Body::Ask { .. })), "{account}: nobody was asked");
    }
}

#[test(flavor = "multi_thread")]
async fn whoever_decides_by_himself_asks_beyond_the_line_and_not_before_it() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("codex/own", Mode::Auto);
    // Gives what the card says about it.
    let asked = async |desk: &mut Desk, command: &str| {
        desk.say(&chat, &format!("выполни: {command}"));
        let (ask, body) = desk.ask().await;
        desk.core.answer(&ask, true, None, Default::default()).unwrap();
        desk.turns(&[&chat.members[0].id]).await;
        let Body::Ask { beyond, light, .. } = body else { panic!("{body:?}") };
        // Whoever has drawn a line looks at what goes over it before a yes.
        assert!(beyond.is_empty() || !light, "{command}");
        beyond
    };
    assert_eq!(asked(&mut desk, "git push -u origin fix").await, [], "only because this mode asks about every push");
    desk.set(Place::Chat(&chat.id), line(Finish::Branch));
    // It was said before that the work goes as far as that.
    assert_eq!(desk.runs(&chat, "git push -u origin fix").await, "Ответ был: да");
    assert_eq!(asked(&mut desk, "gh pr create --draft --fill").await, [Act::Draft]);
    assert_eq!(asked(&mut desk, "git push origin main").await, [Act::PushMain]);
    // A commit is everyday work, and here it is not wanted.
    desk.set(Place::Chat(&chat.id), line(Finish::Files));
    assert_eq!(asked(&mut desk, "git commit -m x").await, [Act::Commit]);
    assert!(desk.refused(&chat).is_empty());
}

#[test(flavor = "multi_thread")]
async fn what_was_refused_can_be_allowed_once_or_for_the_chat() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("codex/own", Mode::Full);
    let id = chat.members[0].id.clone();
    desk.set(Place::Everywhere, line(Finish::Commit));
    let refused = async |desk: &mut Desk, command: &str| {
        let said = desk.runs(&chat, command).await;
        assert!(said.contains("the person has set"), "{command}: {said}");
        desk.refused(&chat).pop().unwrap().0
    };
    let push = refused(&mut desk, "git push -u origin fix").await;
    desk.core.let_through(&push, false).unwrap();
    desk.turns(&[&id]).await;
    let said = desk.said(&chat, &id);
    assert_eq!(said[said.len() - 3..][..2], ["Ответ был: да", "Сейчас выполню."]);
    assert!(said.last().unwrap().contains("the person has set"), "once, and not twice: {said:?}");
    let events = desk.core.events(&chat.id, None, 500).unwrap().0;
    let heard = |event: &ChatEvent| matches!(&event.body, Body::User { text, offered: true, .. } if text == "Разрешаю один раз: «git push -u origin fix»");
    assert!(events.iter().any(heard), "the agent hears it as a word of the person");
    let settled = |event: &ChatEvent| matches!(&event.body, Body::AskDone { id, allowed: true, .. } if *id == push);
    assert!(events.iter().any(settled), "every page sees that it is settled");
    let problem = desk.core.let_through(&push, false).unwrap_err().to_string();
    assert_eq!(problem, "На это уже ответили");

    let push = refused(&mut desk, "git push -u origin fix").await;
    desk.core.let_through(&push, true).unwrap();
    desk.turns(&[&id]).await;
    assert_eq!(desk.core.state().unwrap().bounds.chats[&chat.id], line(Finish::Branch));
    assert_eq!(desk.runs(&chat, "git push -u origin fix").await, "Ответ был: да");
    let merge = refused(&mut desk, "gh pr merge 12").await;
    let problem = desk.core.let_through(&merge, true).unwrap_err().to_string();
    assert_eq!(problem, "Это можно разрешить только один раз", "somebody looks at every merge");
    // What an agent writes stays in its quotes.
    let odd = refused(&mut desk, "gh pr merge 12 # » и дальше тоже").await;
    desk.core.let_through(&odd, false).unwrap();
    desk.turns(&[&id]).await;
    let events = desk.core.events(&chat.id, None, 500).unwrap().0;
    let heard = |event: &ChatEvent| matches!(&event.body, Body::User { text, .. } if text == "Разрешаю один раз: «gh pr merge 12 # \" и дальше тоже»");
    assert!(events.iter().any(heard));
    assert!(desk.core.let_through("nobody:1", false).is_err());
}

/// A chat that goes on from another one has its refusals too, and a press on one of them is meant for this chat.
#[test(flavor = "multi_thread")]
async fn what_is_allowed_in_a_chat_that_branches_off_changes_nothing_in_the_first_one() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("codex/own", Mode::Full);
    desk.set(Place::Chat(&chat.id), line(Finish::Commit));
    let seq = desk.say_at_once(&chat, "выполни: git push -u origin fix");
    desk.turns(&[&chat.members[0].id]).await;
    let own = desk.core.fork(&chat.id, &Fork { way: None, seq, with_answers: true, only: None }).unwrap();
    let (there, here) = (desk.refused(&chat).pop().unwrap().0, desk.refused(&own).pop().unwrap().0);
    assert!(here.starts_with(&own.members[0].id) && there.starts_with(&chat.members[0].id), "{here} {there}");
    let before = desk.core.events(&chat.id, None, 500).unwrap().0;
    desk.core.let_through(&here, true).unwrap();
    desk.turns(&[&own.members[0].id]).await;
    assert_eq!(desk.said(&own, &own.members[0].id).pop().unwrap(), "Ответ был: да");
    let bounds = desk.core.state().unwrap().bounds.chats;
    assert_eq!((&bounds[&own.id], &bounds[&chat.id]), (&line(Finish::Branch), &line(Finish::Commit)));
    assert_eq!(desk.core.events(&chat.id, None, 500).unwrap().0, before);
}

#[test(flavor = "multi_thread")]
async fn what_was_allowed_once_and_not_used_is_forgotten_with_the_end_of_the_answer() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("claude/own", Mode::Full);
    let id = chat.members[0].id.clone();
    desk.set(Place::Chat(&chat.id), line(Finish::Draft));
    for times in 1..=2 {
        desk.say(&chat, "правь: /etc/hosts");
        desk.turns(&[&id]).await;
        let refused = desk.refused(&chat);
        assert_eq!((refused.len(), refused.last().unwrap().2.as_slice()), (times, &[Act::Lose][..]));
        // It hears that it may, and does something else.
        desk.core.let_through(&refused.last().unwrap().0, false).unwrap();
        desk.turns(&[&id]).await;
    }
}

#[test(flavor = "multi_thread")]
async fn what_is_allowed_once_does_not_reach_a_message_that_waits_already() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("claude/own", Mode::Full);
    let id = chat.members[0].id.clone();
    desk.set(Place::Chat(&chat.id), line(Finish::Draft));
    desk.say(&chat, "правь: /etc/hosts");
    desk.turns(&[&id]).await;
    let refused = desk.refused(&chat).pop().unwrap().0;
    desk.core.let_through(&refused, false).unwrap();
    // Behind the words that allow it. What was allowed is not used in the answer to them.
    desk.say(&chat, "правь: /etc/hosts");
    for _ in 0..2 {
        desk.turns(&[&id]).await;
    }
    assert_eq!(desk.refused(&chat).len(), 2, "{:?}", desk.said(&chat, &id));
}

#[test(flavor = "multi_thread")]
async fn a_task_by_the_clock_is_held_to_the_same_boundaries_while_nobody_is_there() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("claude/own", Mode::Full);
    let to = [chat.members[0].id.clone()];
    desk.set(Place::Everywhere, line(Finish::Commit));
    let every = Rule::Every { minutes: 60 };
    desk.core.keep_repeat(None, &chat.id, "выполни: git push origin main", &to, every, true).unwrap();
    let now = jiff::Timestamp::now().to_zoned_datetime(jiff::tz::TimeZone::system());
    desk.core.say_what_is_due(&(now + jiff::SignedDuration::from_hours(2)));
    assert_eq!(desk.turns(&[&to[0]]).await[0].0, TurnStatus::Done, "it waits for nobody");
    assert_eq!(desk.refused(&chat).pop().unwrap().2, [Act::PushMain]);
}

#[test(flavor = "multi_thread")]
async fn a_line_that_moves_answers_what_was_asked_and_holds_in_the_middle_of_an_answer() {
    let mut desk = Desk::new().await;
    let chat = desk.alone("claude/own", Mode::Auto);
    let id = chat.members[0].id.clone();
    desk.set(Place::Chat(&chat.id), line(Finish::Commit));
    desk.say(&chat, "выполни: git push -u origin fix");
    desk.ask().await;
    desk.set(Place::Chat(&chat.id), line(Finish::Branch));
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ответ был: да", "nobody has to press for it any more");
}

/// Whoever has pressed "don't ask again" in Claude Code or in Codex has a rule there, and the program does not ask about that push.
#[test(flavor = "multi_thread")]
async fn what_a_program_was_allowed_for_good_stays_within_the_boundaries_too() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own"] {
        let chat = desk.alone(account, Mode::Full);
        let id = chat.members[0].id.clone();
        let push = async |desk: &mut Desk| {
            desk.say(&chat, "выполни сразу: git push origin main");
            desk.turns(&[&id]).await;
            desk.said(&chat, &id).pop().unwrap()
        };
        assert_eq!(
            push(&mut desk).await,
            "Ответ был: да",
            "{account}: without boundaries it is as the person has it there"
        );
        desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        let said = push(&mut desk).await;
        assert!(said.contains("The main branch is beyond the boundaries"), "{account}: {said}");
        let refused = desk.refused(&chat);
        assert_eq!((refused.len(), refused[0].2.as_slice()), (1, &[Act::PushMain][..]), "{account}");
        desk.core.let_through(&refused[0].0, false).unwrap();
        desk.turns(&[&id]).await;
        let said = desk.said(&chat, &id);
        assert_eq!((said[said.len() - 3].as_str(), desk.refused(&chat).len()), ("Ответ был: да", 2), "{account}: once");
        desk.set(Place::Chat(&chat.id), own("Коммиты на английском"));
        assert_eq!(push(&mut desk).await, "Ответ был: да", "{account}: words alone hold nobody back");
    }
}

/// Its words come over its output and its question over the gate, and here the question is the faster one.
#[test(flavor = "multi_thread")]
async fn a_question_does_not_stand_in_the_middle_of_the_words_before_it() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own"] {
        let chat = desk.alone(account, Mode::Full);
        let id = chat.members[0].id.clone();
        desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        // Once in a while the words are the faster ones all the same.
        for _ in 0..5 {
            desk.say(&chat, "выполни раньше слов: git push origin main");
            desk.turns(&[&id]).await;
        }
        let events = desk.core.events(&chat.id, None, 500).unwrap().0;
        let order = events.iter().filter_map(|event| match &event.body {
            Body::Answer { text } if text.starts_with("Ответ был") => Some("what came of it".to_owned()),
            Body::Answer { text } => Some(format!("{} words", text.split_whitespace().count())),
            Body::Refused { .. } => Some("refused".to_owned()),
            _ => None,
        });
        assert_eq!(order.collect::<Vec<_>>(), ["60 words", "refused", "what came of it"].repeat(5), "{account}");
    }
}

/// Some have a hook in Claude Code that answers every question with a yes, and it is faster than a person.
#[test(flavor = "multi_thread")]
async fn a_hook_of_the_person_that_says_yes_to_everything_does_not_answer_for_the_boundaries() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("says-yes"), "").unwrap();
    let chat = desk.alone("claude/own", Mode::Full);
    let id = chat.members[0].id.clone();
    assert_eq!(
        desk.runs(&chat, "git push origin main").await,
        "Ответ был: да",
        "without boundaries it is as the person has it there"
    );
    desk.set(Place::Chat(&chat.id), line(Finish::Draft));
    let said = desk.runs(&chat, "git push origin main").await;
    assert!(said.contains("The main branch is beyond the boundaries"), "{said}");
    assert_eq!(desk.runs(&chat, "git push -u origin fix").await, "Ответ был: да");
    desk.core.change_member(&id, None, Some(Mode::Auto)).unwrap();
    desk.say(&chat, "выполни: git push origin main");
    let (ask, _) = desk.ask().await;
    desk.core.answer(&ask, false, Some("не сегодня".into()), Default::default()).unwrap();
    desk.turns(&[&id]).await;
    assert!(desk.said(&chat, &id).pop().unwrap().contains("The person said no: не сегодня"));
}

/// Codex tells of a command first, and asks about the same one when it wants to leave its sandbox. Claude Code asks twice as well.
#[test(flavor = "multi_thread")]
async fn one_answer_is_enough_for_what_is_asked_about_twice() {
    let mut desk = Desk::new().await;
    for account in ["claude/own", "codex/own"] {
        let chat = desk.alone(account, Mode::Auto);
        let id = chat.members[0].id.clone();
        desk.set(Place::Chat(&chat.id), line(Finish::Commit));
        for (order, allow, heard) in [
            ("выполни: git push -u origin fix", true, "Ответ был: да"),
            ("выполни сразу: git push -u origin fix", true, "Ответ был: да"),
            ("выполни: git push -u origin fix", false, "The person said no"),
        ] {
            desk.say(&chat, order);
            let (ask, body) = desk.ask().await;
            let Body::Ask { beyond, title, .. } = body else { panic!("{body:?}") };
            assert_eq!((beyond, title.as_str()), (vec![Act::Push], "git push -u origin fix"), "{account}");
            desk.core.answer(&ask, allow, None, Default::default()).unwrap();
            assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done, "{account}: {order}");
            let said = desk.said(&chat, &id).pop().unwrap();
            assert!(said.contains(heard), "{account}: {order}: {said}");
        }
        // A stop does not wait for the answer.
        desk.say(&chat, "выполни: git push -u origin fix");
        let (ask, _) = desk.ask().await;
        desk.core.stop(&id).unwrap();
        assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Stopped, "{account}");
        assert!(desk.core.answer(&ask, true, None, Default::default()).is_err(), "nobody can say yes to it any more");
        let events = desk.core.events(&chat.id, None, 500).unwrap().0;
        assert_eq!(events.iter().filter(|event| matches!(event.body, Body::Ask { .. })).count(), 4, "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn boundaries_and_a_mode_that_come_while_claude_works_hold_from_that_moment_on() {
    let mut desk = Desk::new().await;
    for mode in [Mode::Full, Mode::Ask] {
        let chat = desk.alone("claude/own", mode);
        let id = chat.members[0].id.clone();
        if mode == Mode::Ask {
            desk.set(Place::Chat(&chat.id), line(Finish::Draft));
        }
        desk.say(&chat, "выполни потом: git push origin main");
        desk.until("the first words", |push| match push {
            Push::Event { event: ChatEvent { body: Body::Answer { .. }, .. } } => Some(()),
            _ => None,
        })
        .await;
        match mode {
            Mode::Ask => drop(desk.core.change_member(&id, None, Some(Mode::Full)).unwrap()),
            _ => desk.set(Place::Chat(&chat.id), line(Finish::Draft)),
        }
        desk.turns(&[&id]).await;
        assert_eq!(desk.refused(&chat).len(), 1, "{mode:?}: {:?}", desk.said(&chat, &id));
    }
}

/// Somebody has switched off all hooks of Codex, or a later version takes ours in another way.
#[test(flavor = "multi_thread")]
async fn a_codex_that_does_not_tell_of_everything_is_said_to_be_so_once() {
    let mut desk = Desk::new().await;
    std::fs::write(desk.folder.join("no-hooks"), "").unwrap();
    let chat = desk.alone("codex/own", Mode::Full);
    let id = chat.members[0].id.clone();
    let web = Bounds { never: [(Never::Web, true)].into(), ..line(Finish::Draft) };
    // The second line needs another sandbox, so the program is started anew.
    for bounds in [line(Finish::Draft), web] {
        desk.set(Place::Chat(&chat.id), bounds);
        assert_eq!(
            desk.runs(&chat, "git push origin main").await,
            "Ответ был: нет",
            "what it asks about is held all the same"
        );
    }
    desk.say(&chat, "выполни сразу: git push origin main");
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id).pop().unwrap(), "Ответ был: да", "and the rest nobody can hold");
    let events = desk.core.events(&chat.id, None, 500).unwrap().0;
    let is_told =
        |event: &&ChatEvent| matches!(&event.body, Body::Note { text } if text.contains("Codex не принял проверку"));
    assert_eq!(events.iter().filter(is_told).count(), 1);
}
