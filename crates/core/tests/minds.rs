//! Which model works and how hard it thinks: what the person has chosen reaches each program, and what has really worked stands at the answer.

mod common;

use std::path::{Path, PathBuf};

use common::{Desk, PATIENCE, member};
use gorynych_core::Core;
use gorynych_core::by_itself::ByItself;
use gorynych_core::mind::{Had, Mind, MindChange, Works};
use gorynych_core::model::*;
use gorynych_core::provider::Provider;
use serde_json::{Value, json};
use tokio::test;

fn some(word: &str) -> Option<String> {
    (!word.is_empty()).then(|| word.to_owned())
}

fn mind(model: &str, effort: &str) -> Mind {
    Mind { model: some(model), effort: some(effort) }
}

/// What the page asks for with a press. An empty word is as usual.
fn choose(desk: &Desk, member: &str, model: Option<&str>, effort: Option<&str>) -> Member {
    let named = |id: Option<&str>| id.map(|id| Some(id.to_owned()));
    desk.core.change_mind(member, &MindChange { model: named(model), effort: named(effort) }).unwrap()
}

fn usually(desk: &Desk, minds: Value) {
    desk.core.set(&[("minds".to_owned(), minds)].into_iter().collect()).unwrap();
}

/// What it says itself when it is asked with what it thinks.
async fn thinks(desk: &mut Desk, chat: &Chat) -> String {
    let id = chat.members[0].id.clone();
    desk.say(chat, "чем думаешь");
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);
    desk.said(chat, &id).pop().unwrap()
}

fn number(desk: &Desk, chat: &Chat) -> String {
    let said = desk.said(chat, &chat.members[0].id).pop().unwrap();
    said.split("номер=").nth(1).unwrap().split(' ').next().unwrap().to_owned()
}

/// At each answer that is over, the oldest first.
fn stands(core: &Core, chat: &Chat) -> Vec<Option<Works>> {
    let events = core.events(&chat.id, None, 500).unwrap().0.into_iter();
    events.filter_map(|event| if let Body::Turn { works, .. } = event.body { Some(works) } else { None }).collect()
}

fn notes(desk: &Desk, chat: &Chat) -> Vec<String> {
    let events = desk.core.events(&chat.id, None, 500).unwrap().0.into_iter();
    events.filter_map(|event| if let Body::Note { text } = event.body { Some(text) } else { None }).collect()
}

/// Until its program has been asked what there is, and what it takes by itself.
async fn known(desk: &mut Desk, id: &str) -> Account {
    desk.core.refresh_account(id).unwrap();
    let id = id.to_owned();
    desk.until("the check", |push| match push {
        Push::Account { account } if account.id == id && !account.models.is_empty() => Some(account.clone()),
        _ => None,
    })
    .await
}

/// A subscription of its own, with settings that nobody else of these tests has.
async fn claude(desk: &mut Desk, settings: Value) -> String {
    let id = desk.core.create_account(Provider::Claude, "x").unwrap().id;
    let home = desk.data.join("accounts/claude/x");
    std::fs::write(home.join("settings.json"), settings.to_string()).unwrap();
    std::fs::write(home.join("signed-in"), "").unwrap();
    known(desk, &id).await;
    id
}

/// Where the program keeps what a conversation works with.
fn kept_by_the_stand_in(desk: &Desk, member: &str) -> PathBuf {
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let session: String =
        disk.query_row("SELECT session FROM member WHERE id = ?", [member], |row| row.get(0)).unwrap();
    let homes = gorynych_stand_in::install().join("stand-in-home");
    let kept = ["claude", "codex", "agy"].map(|name| homes.join(name).join(format!("mind-{session}")));
    kept.into_iter().find(|file| file.exists()).unwrap()
}

#[test(flavor = "multi_thread")]
async fn what_is_chosen_works_from_the_next_message_on_and_no_program_is_started_anew_for_it() {
    let mut desk = Desk::new().await;
    for (account, first, second, words) in [
        ("claude/own", ("opus", "low"), ("claude-opus-4-6", "max"), ["claude-opus-5-5 low", "claude-opus-4-6 max"]),
        ("codex/own", ("gpt-x", "max"), ("gpt-5.5", "low"), ["gpt-x max", "gpt-5.5 low"]),
        ("antigravity/own", ("gemini-4", "low"), ("gemini-4", "xhigh"), ["gemini-4 low", "gemini-4 xhigh"]),
    ] {
        known(&mut desk, account).await;
        let new = NewMember { model: some(first.0), effort: some(first.1), ..member(account) };
        let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        let id = chat.members[0].id.clone();
        assert_eq!(chat.members[0].effort.as_deref(), Some(first.1), "{account}");
        assert_eq!(thinks(&mut desk, &chat).await, words[0], "{account}");
        desk.say(&chat, "среда");
        desk.turns(&[&id]).await;
        let before = number(&desk, &chat);

        choose(&desk, &id, Some(second.0), Some(second.1));
        assert_eq!(thinks(&mut desk, &chat).await, words[1], "{account}");
        desk.say(&chat, "среда");
        desk.turns(&[&id]).await;
        assert_eq!(number(&desk, &chat), before, "{account}: whatever it had going in the background is gone");
        assert_eq!(notes(&desk, &chat), Vec::<String>::new(), "{account}: it works as it was wanted");
    }
}

#[test(flavor = "multi_thread")]
async fn only_an_effort_leaves_the_model_to_the_program_and_to_the_conversation() {
    let mut desk = Desk::new().await;
    for (account, model, words) in [
        ("claude/own", "claude-opus-4-6", ["claude-opus-4-6 high", "claude-opus-5-5 high"]),
        ("codex/own", "gpt-5.5", ["gpt-5.5 high", "gpt-x high"]),
        ("antigravity/own", "gemini-4", ["gemini-4 high", "gemini-a"]),
    ] {
        known(&mut desk, account).await;
        let new = NewMember { effort: some("high"), ..member(account) };
        let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        assert_eq!(thinks(&mut desk, &chat).await, words[1], "{account}, a new conversation");
        // One that has had another model, and to which nobody has said anything here. With the settings of the program Codex would take its model
        // from them each time.
        let new = NewMember { mode: Mode::Ask, ..member(account) };
        let chat = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        let id = chat.members[0].id.clone();
        desk.say(&chat, "привет");
        desk.turns(&[&id]).await;
        desk.falls(&chat).await;
        let had = match account {
            "codex/own" => json!({ "model": model, "effort": "low" }).to_string(),
            "antigravity/own" => format!("{model}-low"),
            _ => model.to_owned(),
        };
        std::fs::write(kept_by_the_stand_in(&desk, &id), had).unwrap();
        thinks(&mut desk, &chat).await;
        let keeps = desk.core.chat(&chat.id).unwrap().members[0].keeps.clone().unwrap();
        assert!(full(model) == keeps.model.unwrap(), "{account}: the page says what it goes on with");
        choose(&desk, &id, None, Some("high"));
        assert_eq!(thinks(&mut desk, &chat).await, words[0], "{account}, an old conversation");
        let keeps = desk.core.chat(&chat.id).unwrap().members[0].keeps.clone();
        assert_eq!(
            keeps,
            Some(self::mind(full(model), "")),
            "{account}: the page goes on saying the model, and only that"
        );
        desk.falls(&chat).await;
        assert_eq!(thinks(&mut desk, &chat).await, words[0], "{account}, when it is taken up with that");
    }
}

#[test(flavor = "multi_thread")]
async fn the_usual_one_holds_for_every_chat_that_has_nothing_of_its_own() {
    let mut desk = Desk::new().await;
    known(&mut desk, "claude/own").await;
    let old = desk.chat(&["claude/own"]);
    let own = desk.chat(&["claude/own"]);
    choose(&desk, &own.members[0].id, None, Some("low"));
    assert_eq!(thinks(&mut desk, &old).await, "claude-opus-5-5 medium", "nobody has chosen anything");

    usually(&desk, json!({ "claude": { "effort": "max" }, "codex": { "effort": "ultra" } }));
    assert_eq!(thinks(&mut desk, &old).await, "claude-opus-5-5 max");
    assert_eq!(thinks(&mut desk, &own).await, "claude-opus-5-5 low", "what is chosen in the chat goes before it");
    let new = desk.chat(&["claude/own"]);
    assert_eq!(thinks(&mut desk, &new).await, "claude-opus-5-5 max");
    // One that has no such scale, and one that has a shorter one.
    choose(&desk, &new.members[0].id, Some("haiku"), None);
    assert_eq!(thinks(&mut desk, &new).await, "claude-haiku-4-5");
    known(&mut desk, "codex/own").await;
    let codex = desk.chat(&["codex/own"]);
    choose(&desk, &codex.members[0].id, Some("gpt-5.5"), None);
    assert_eq!(thinks(&mut desk, &codex).await, "gpt-5.5 xhigh", "its service refuses what the model does not have");
}

#[test(flavor = "multi_thread")]
async fn a_program_says_what_it_asks_about_by_itself() {
    let mut desk = Desk::new().await;
    let id = claude(&mut desk, json!({ "permissions": { "defaultMode": "acceptEdits" } })).await;
    assert_eq!(known(&mut desk, &id).await.by_itself, Some(ByItself::AsksAboutCommands));
    assert_eq!(known(&mut desk, "claude/own").await.by_itself, Some(ByItself::AsksAboutAll), "nothing is set up there");
    assert_eq!(known(&mut desk, "codex/own").await.by_itself, Some(ByItself::WorksInside));
    assert_eq!(known(&mut desk, "antigravity/own").await.by_itself, None, "that one does not say");
}

/// This is how the person found out that everything ran at `xhigh`: it stood in the settings of Claude Code, which keep no `max` at all.
#[test(flavor = "multi_thread")]
async fn until_somebody_chooses_it_is_as_the_program_is_set_up_and_everybody_can_see_what_that_is() {
    let mut desk = Desk::new().await;
    let settings =
        json!({ "model": "claude-opus-4-6", "modelSettings": { "claude-opus-5-5": { "effortLevel": "xhigh" } } });
    let id = claude(&mut desk, settings).await;
    let account = known(&mut desk, &id).await;
    assert_eq!(account.usual.as_deref(), Some("claude-opus-4-6"));
    let usual: Vec<_> = account.models.iter().map(|model| (model.id.as_str(), model.usual.as_deref())).collect();
    assert_eq!(usual, [("opus", Some("xhigh")), ("claude-opus-4-6", Some("medium")), ("haiku", None)]);
    let names: Vec<_> = account.models[0].levels.iter().map(|level| level.name.as_str()).collect();
    assert_eq!(names, ["Low", "Medium", "High", "Extra high", "Max"]);

    let chat = desk.chat(&[&id]);
    assert_eq!(thinks(&mut desk, &chat).await, "claude-opus-4-6 medium");
    choose(&desk, &chat.members[0].id, Some("opus"), None);
    assert_eq!(thinks(&mut desk, &chat).await, "claude-opus-5-5 xhigh");
    usually(&desk, json!({ "claude": { "effort": "max" } }));
    assert_eq!(thinks(&mut desk, &chat).await, "claude-opus-5-5 max");
    // What stands at the answers has names for people, and outlives a restart.
    desk.restart();
    let works = |model: &str, effort: &str| Some(Works { model: model.into(), effort: some(effort) });
    assert_eq!(
        stands(&desk.core, &chat),
        [works("Opus 4.6", "Medium"), works("Opus", "Extra high"), works("Opus", "Max")]
    );
}

#[test(flavor = "multi_thread")]
async fn whoever_is_in_the_middle_of_an_answer_hears_it_with_the_next_message() {
    let mut desk = Desk::new().await;
    known(&mut desk, "claude/own").await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 30");
    let works = desk
        .until("what works", |push| match push {
            Push::Chat { chat: now } if now.id == chat.id => now.members[0].works.clone(),
            _ => None,
        })
        .await;
    assert_eq!(works, mind("claude-opus-5-5", "medium"), "the page sees it while it writes");
    assert!(choose(&desk, &id, None, Some("max")).later);
    assert!(!choose(&desk, &id, None, Some("")).later, "it was taken back in time");
    usually(&desk, json!({ "claude": { "effort": "high" } }));
    let is_later = |push: &Push| matches!(push, Push::Chat { chat: now } if now.id == chat.id && now.members[0].later);
    desk.until("the word that it is for later", |push| is_later(push).then_some(())).await;
    desk.turns(&[&id]).await;
    assert_eq!(stands(&desk.core, &chat)[0].as_ref().unwrap().effort.as_deref(), Some("Medium"));
    assert!(!desk.core.chat(&chat.id).unwrap().members[0].later);
    assert_eq!(thinks(&mut desk, &chat).await, "claude-opus-5-5 high");
}

/// With another model Claude reads the whole conversation again, and Codex may compact it first. Nobody has asked for that by changing a setting.
#[test(flavor = "multi_thread")]
async fn a_conversation_keeps_its_model_whatever_becomes_usual_and_takes_the_effort_along() {
    let mut desk = Desk::new().await;
    for (account, program, had, then, words) in [
        ("claude/own", "claude", "claude-opus-4-6", "opus", ["claude-opus-4-6 low", "claude-opus-4-6 max"]),
        ("codex/own", "codex", "gpt-5.5", "gpt-x", ["gpt-5.5 low", "gpt-5.5 xhigh"]),
        ("antigravity/own", "antigravity", "gemini-4", "gemini-b", ["gemini-4 low", "gemini-4 xhigh"]),
    ] {
        known(&mut desk, account).await;
        usually(&desk, json!({ program: { "model": had, "effort": "low" } }));
        let chat = desk.chat(&[account]);
        assert_eq!(thinks(&mut desk, &chat).await, words[0], "{account}");
        usually(&desk, json!({ program: { "model": then, "effort": "max" } }));
        let now = desk.core.chat(&chat.id).unwrap().members.remove(0);
        assert_eq!((now.model, now.keeps), (None, Some(mind(had, ""))), "{account}: and the page knows it");
        assert_eq!(thinks(&mut desk, &chat).await, words[1], "{account}");
        desk.falls(&chat).await;
        assert_eq!(thinks(&mut desk, &chat).await, words[1], "{account}, when it is taken up again");
        let new = desk.chat(&[account]);
        assert!(thinks(&mut desk, &new).await.starts_with(full(then)), "{account}: a new one takes the usual one");
        // Nor does it change when nothing is usual any more.
        usually(&desk, json!({}));
        assert!(thinks(&mut desk, &chat).await.starts_with(had), "{account}");
        assert_eq!(notes(&desk, &chat), Vec::<String>::new(), "{account}");
    }
}

/// That its conversation has begun is known a moment before its program says what it works with.
#[test(flavor = "multi_thread")]
async fn nobody_hears_in_the_middle_of_a_first_answer_that_the_next_one_will_be_another() {
    let mut desk = Desk::new().await;
    for (account, program, model) in [
        ("claude/own", "claude", "claude-opus-4-6"),
        ("codex/own", "codex", "gpt-5.5"),
        ("antigravity/own", "antigravity", "gemini-4"),
    ] {
        known(&mut desk, account).await;
        usually(&desk, json!({ program: { "model": model, "effort": "low" } }));
        let chat = desk.chat(&[account]);
        desk.say(&chat, "привет");
        let mut was_later = false;
        desk.until("the end of the answer", |push| match push {
            Push::Chat { chat: now } if now.id == chat.id => {
                was_later |= now.members[0].later;
                None
            }
            Push::Event { event: ChatEvent { body: Body::Turn { .. }, .. } } => Some(()),
            _ => None,
        })
        .await;
        assert!(!was_later, "{account}");
    }
}

#[test(flavor = "multi_thread")]
async fn an_effort_that_is_taken_back_does_not_stay_in_the_conversation() {
    let mut desk = Desk::new().await;
    for (account, chosen, usual) in [
        ("claude/own", ("claude-opus-4-6", "max"), "claude-opus-4-6 medium"),
        ("codex/own", ("gpt-5.5", "xhigh"), "gpt-5.5 medium"),
        ("antigravity/own", ("gemini-4", "low"), "gemini-4 high"),
    ] {
        known(&mut desk, account).await;
        let chat = desk.chat(&[account]);
        let id = chat.members[0].id.clone();
        choose(&desk, &id, Some(chosen.0), Some(chosen.1));
        assert_eq!(thinks(&mut desk, &chat).await, format!("{} {}", full(chosen.0), chosen.1), "{account}");
        // With a program that is still there, and with one that has to take the conversation up.
        for is_new_start in [false, true] {
            choose(&desk, &id, Some(chosen.0), Some(chosen.1));
            thinks(&mut desk, &chat).await;
            if is_new_start {
                desk.falls(&chat).await;
            }
            let back = choose(&desk, &id, Some(""), Some(""));
            let keeps = Some(mind(chosen.0, ""));
            assert_eq!((back.model, back.effort, back.keeps), (None, None, keeps), "{account}: and the page says so");
            assert_eq!(thinks(&mut desk, &chat).await, usual, "{account}, a new start: {is_new_start}");
        }
    }
}

fn full(model: &str) -> &str {
    if model == "opus" { "claude-opus-5-5" } else { model }
}

#[test(flavor = "multi_thread")]
async fn when_another_model_answers_the_chat_says_so_once() {
    let mut desk = Desk::new().await;
    let id = claude(&mut desk, json!({})).await;
    let chat = desk.chat(&[&id]);
    choose(&desk, &chat.members[0].id, Some("opus"), Some("max"));
    thinks(&mut desk, &chat).await;
    let other = desk.data.join("accounts/claude/x/answers-as");
    std::fs::write(&other, "claude-opus-4-6").unwrap();
    for _ in 0..2 {
        thinks(&mut desk, &chat).await;
    }
    assert_eq!(notes(&desk, &chat), ["Claude взял Opus 4.6 вместо Opus · Max"]);
    let works = stands(&desk.core, &chat);
    let names: Vec<_> = works.iter().map(|works| works.as_ref().unwrap().model.as_str()).collect();
    assert_eq!(names, ["Opus", "Opus 4.6", "Opus 4.6"]);
    // Nor does a new start say it again. Whoever chooses something else wants to know what came of it.
    desk.falls(&chat).await;
    thinks(&mut desk, &chat).await;
    assert_eq!(notes(&desk, &chat).len(), 1);
    choose(&desk, &chat.members[0].id, None, Some("high"));
    thinks(&mut desk, &chat).await;
    assert_eq!(notes(&desk, &chat)[1..], ["Claude взял Opus 4.6 вместо Opus · High"]);
}

#[test(flavor = "multi_thread")]
async fn all_chats_take_the_usual_one_at_once_and_get_back_what_they_had() {
    let mut desk = Desk::new().await;
    // The same as usual, said once more in a chat, is no other choice. It goes along from now on, and nobody has to hear of it.
    usually(&desk, json!({ "claude": { "effort": "max" } }));
    let same = desk.chat(&["claude/own"]);
    choose(&desk, &same.members[0].id, None, Some("max"));
    let [one, other, codex] = [&["claude/own"], &["claude/own"], &["codex/own"]].map(|account| desk.chat(account));
    let ids = [&one, &other, &codex].map(|chat| chat.members[0].id.clone());
    choose(&desk, &ids[0], Some("opus"), Some("low"));
    choose(&desk, &ids[1], Some("haiku"), None);
    choose(&desk, &ids[2], Some("gpt-x"), Some("low"));
    let now = |desk: &Desk| {
        [&one, &other, &codex].map(|chat| {
            let member = desk.core.chat(&chat.id).unwrap().members.remove(0);
            Mind { model: member.model, effort: member.effort }
        })
    };
    let had = desk.core.all_as_usual(Provider::Claude).unwrap();
    let was = |id: &str, mind: Mind| Had { id: id.into(), mind, anew: false };
    assert_eq!(had, [was(&ids[0], mind("opus", "low")), was(&ids[1], mind("haiku", ""))]);
    assert_eq!(now(&desk), [mind("", ""), mind("", ""), mind("gpt-x", "low")], "Codex is somebody else");
    assert_eq!(desk.core.chat(&same.id).unwrap().members[0].effort, None);
    desk.until("the news of the second chat", |push| match push {
        Push::Chat { chat } if chat.id == other.id && chat.members[0].model.is_none() => Some(()),
        _ => None,
    })
    .await;
    // Something was chosen since then, and that is newer.
    choose(&desk, &ids[1], None, Some("high"));
    desk.core.as_they_were(&had).unwrap();
    assert_eq!(now(&desk), [mind("opus", "low"), mind("", "high"), mind("gpt-x", "low")]);
}

/// Conversations that have begun. One has been told its model, one was never told any, and one was not opened since the update.
#[test(flavor = "multi_thread")]
async fn old_chats_take_the_usual_model_only_when_the_person_says_so_and_it_is_known_beforehand_which_ones_that_are() {
    let mut desk = Desk::new().await;
    let id = claude(&mut desk, json!({ "model": "claude-opus-4-6" })).await;
    let [named, silent, unopened, same] = [0; 4].map(|_| desk.chat(&[&id]));
    choose(&desk, &named.members[0].id, Some("haiku"), None);
    choose(&desk, &same.members[0].id, Some("opus"), None);
    for chat in [&named, &silent, &unopened, &same] {
        thinks(&mut desk, chat).await;
    }
    // As it was before the update: nobody has noted anything, and the program has written it into its file.
    desk.falls(&unopened).await;
    let member = unopened.members[0].id.clone();
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let session: String =
        disk.query_row("SELECT session FROM member WHERE id = ?", [&member], |row| row.get(0)).unwrap();
    disk.execute("DELETE FROM own WHERE name = 'mind ' || ?", [&member]).unwrap();
    let drawer = desk.data.join("accounts/claude/x/projects/somewhere");
    std::fs::create_dir_all(&drawer).unwrap();
    let line = json!({ "type": "assistant", "message": { "model": "claude-opus-4-6" } });
    std::fs::write(drawer.join(format!("{session}.jsonl")), format!("{line}\n")).unwrap();

    let others = |desk: &Desk| {
        let mut others = desk.core.others(Provider::Claude).unwrap();
        others.sort_by_key(|one| one.mind.model.clone());
        others
    };
    let had = |chat: &Chat, model: &str| Had { id: chat.members[0].id.clone(), mind: mind(model, ""), anew: true };
    usually(&desk, json!({ "claude": { "effort": "high" } }));
    let chosen = others(&desk);
    assert_eq!(
        chosen,
        [had(&named, "haiku"), had(&same, "opus")],
        "until a model is usual only a choice is another one"
    );

    usually(&desk, json!({ "claude": { "model": "opus" } }));
    let both = [&silent, &unopened].map(|chat| had(chat, "claude-opus-4-6"));
    let mut now = others(&desk);
    now.sort_by_key(|one| (one.mind.model.clone(), one.id != silent.members[0].id));
    assert_eq!(now, [both[0].clone(), both[1].clone(), had(&named, "haiku")]);
    // Another subscription may have other models, and would only hear that there is no such one.
    usually(&desk, json!({ "claude": { "model": "of-another-subscription" } }));
    assert_eq!(others(&desk), [had(&named, "haiku"), had(&same, "opus")], "they go back to what the program takes");
    usually(&desk, json!({ "claude": { "model": "opus" } }));

    let mut were = desk.core.all_as_usual(Provider::Claude).unwrap();
    were.sort_by_key(|one| (one.mind.model.clone(), one.id != silent.members[0].id));
    assert_eq!((were, others(&desk)), (now.clone(), vec![]));
    assert_eq!(thinks(&mut desk, &silent).await, "claude-opus-5-5 medium");
    assert_eq!(thinks(&mut desk, &named).await, "claude-opus-5-5 medium");

    desk.core.as_they_were(&now).unwrap();
    assert_eq!(thinks(&mut desk, &unopened).await, "claude-opus-4-6 medium");
    assert_eq!(
        thinks(&mut desk, &silent).await,
        "claude-opus-5-5 medium",
        "it was answered since then, and that is newer"
    );
    assert_eq!(thinks(&mut desk, &same).await, "claude-opus-5-5 medium");
}

/// The model of the last chat went on to the next one until then, and nobody said so.
#[test(flavor = "multi_thread")]
async fn after_the_update_the_model_that_was_taken_last_is_the_usual_one_and_that_happens_once() {
    let mut desk = Desk::new().await;
    assert!(desk.core.setting("minds").is_none() && desk.core.setting("mindsAreNew").is_none(), "nothing to take over");
    let [older, last] = [0, 1].map(|_| desk.chat(&["claude/own", "codex/own"]));
    choose(&desk, &older.members[0].id, Some("haiku"), None);
    choose(&desk, &last.members[0].id, Some("claude-opus-4-6"), None);
    desk.say(&older, "привет");
    desk.turns(&[&older.members[0].id, &older.members[1].id]).await;
    tokio::time::timeout(PATIENCE, async {
        desk.say(&last, "привет");
        desk.turns(&[&last.members[0].id, &last.members[1].id]).await;
    })
    .await
    .unwrap();
    // As it was before the update.
    let forget = |data: &Path| {
        let disk = rusqlite::Connection::open(data.join("gorynych.db")).unwrap();
        disk.execute("DELETE FROM own WHERE name = 'minds taken over'", []).unwrap();
    };
    forget(&desk.data);
    desk.restart();
    assert_eq!(desk.core.setting("minds"), Some(json!({ "claude": { "model": "claude-opus-4-6" } })));
    let model = |chat: &Chat| desk.core.chat(&chat.id).unwrap().members.remove(0).model;
    assert_eq!((model(&older), model(&last)), (some("haiku"), some("claude-opus-4-6")), "no chat has changed");
    assert_eq!(desk.core.setting("mindsAreNew"), Some(json!(true)));
    desk.core
        .set(&[("minds".to_owned(), Value::Null), ("mindsAreNew".to_owned(), Value::Null)].into_iter().collect())
        .unwrap();
    desk.restart();
    assert!(
        desk.core.setting("minds").is_none() && desk.core.setting("mindsAreNew").is_none(),
        "the person has said no"
    );
}

/// Up to 0.16 a chat had a model written into it only when somebody had ever chosen one. The older ones simply went on.
#[test(flavor = "multi_thread")]
async fn after_the_update_the_first_message_in_an_old_chat_goes_to_the_model_that_it_had() {
    let mut desk = Desk::new().await;
    for (account, had, words) in [
        ("claude/own", "claude-opus-4-6".to_owned(), "claude-opus-4-6 medium"),
        ("codex/own", json!({ "model": "gpt-5.5", "effort": "low" }).to_string(), "gpt-5.5 low"),
        ("antigravity/own", "gemini-4-low".to_owned(), "gemini-4 low"),
    ] {
        known(&mut desk, account).await;
        // With the settings of the program Codex takes its model from them each time, before the update as well.
        let new = NewMember { mode: Mode::Ask, ..member(account) };
        let old = desk.core.create_chat(&desk.project, &[new], None).unwrap();
        let id = old.members[0].id.clone();
        thinks(&mut desk, &old).await;
        desk.falls(&old).await;
        std::fs::write(kept_by_the_stand_in(&desk, &id), had).unwrap();
        let last = desk.chat(&[account]);
        choose(&desk, &last.members[0].id, Some("haiku"), None);
        desk.say(&last, "привет");
        desk.turns(&[&last.members[0].id]).await;
        let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
        disk.execute("DELETE FROM own WHERE name = 'minds taken over' OR name = 'mind ' || ?", [&id]).unwrap();
        drop(disk);
        desk.core.set(&[("minds".to_owned(), Value::Null)].into_iter().collect()).unwrap();
        desk.restart();
        let program = account.split('/').next().unwrap();
        assert_eq!(desk.core.setting("minds").unwrap()[program]["model"], "haiku", "{account}");
        assert_eq!(thinks(&mut desk, &old).await, words, "{account}");
    }
}

/// After a start every program is asked anew, and that takes some seconds.
#[test(flavor = "multi_thread")]
async fn right_after_a_start_it_is_known_what_there_was_the_last_time() {
    let mut desk = Desk::new().await;
    let before = known(&mut desk, "codex/own").await;
    usually(&desk, json!({ "codex": { "model": "gpt-5.5", "effort": "max" } }));
    desk.restart();
    let after = desk.core.state().unwrap().accounts.into_iter().find(|account| account.id == "codex/own").unwrap();
    assert_eq!((after.status, &after.models, &after.usual), (AccountStatus::Checking, &before.models, &before.usual));
    let chat = desk.chat(&["codex/own"]);
    assert_eq!(thinks(&mut desk, &chat).await, "gpt-5.5 xhigh", "it has no `max`, and its service would refuse it");
}

/// Every chat from before there was anything to choose, and every conversation from a terminal.
#[test(flavor = "multi_thread")]
async fn whoever_opens_an_old_chat_sees_what_it_goes_on_with_before_the_first_answer() {
    let mut desk = Desk::new().await;
    let id = claude(&mut desk, json!({})).await;
    let chat = desk.chat(&[&id]);
    let member = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&member]).await;
    let disk = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let session: String =
        disk.query_row("SELECT session FROM member WHERE id = ?", [&member], |row| row.get(0)).unwrap();
    disk.execute("DELETE FROM own WHERE name = 'mind ' || ?", [&member]).unwrap();
    drop(disk);
    desk.restart();
    let keeps = |desk: &Desk| desk.core.chat(&chat.id).unwrap().members.remove(0).keeps;
    assert_eq!(keeps(&desk), None, "nobody has noted it");
    let drawer = desk.data.join("accounts/claude/x/projects/somewhere");
    std::fs::create_dir_all(&drawer).unwrap();
    let line = json!({ "type": "assistant", "isSidechain": false, "effort": "max", "message": { "model": "claude-opus-4-6" } });
    std::fs::write(drawer.join(format!("{session}.jsonl")), format!("{line}\n")).unwrap();
    desk.core.learn_minds(&chat.id).unwrap();
    assert_eq!(keeps(&desk), Some(mind("claude-opus-4-6", "max")));
    // Whoever has chosen something is told that anyway.
    choose(&desk, &member, Some("opus"), Some("low"));
    thinks(&mut desk, &chat).await;
    desk.core.learn_minds(&chat.id).unwrap();
    assert_eq!(keeps(&desk), Some(mind("opus", "")));
}
