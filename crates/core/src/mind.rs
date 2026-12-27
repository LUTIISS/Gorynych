//! Which model works, and how hard it thinks. For the person that is one decision. It can be made for one member of a chat, or once for
//! everybody of a program: the setting `minds`. Whatever nobody has decided the program does as it is set up on this Mac, and `checks.rs` asks it
//! what that is. `web/src/mind/mind.ts` goes by the same rule, so the page says beforehand what will work.
//!
//! A conversation keeps its model until the person names another one. With another one Claude reads all of it again, and Codex 0.178.0 made a
//! summary of it before it went from gpt-5.5 to gpt-6 (tried on 2026-12-27). So the usual model is for new conversations, and only the usual effort,
//! with which nothing is lost, holds for those that have begun as well.
//!
//! What has really worked only the program knows. It says so (`Out::Works`), and that stands at the answer.
//!
//! Why the usual one is kept here and not in the settings of the programs: Claude Code takes no `max` from its settings at all, so in a terminal it is
//! chosen anew each time, and here everything ran at whatever was set up there, without anybody seeing it. *Not:* the model of the last chat for
//! the next one, a list of models of our own, and a new start of the program for a change, which would end whatever it has running.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Read as _, Seek as _, SeekFrom};
use std::path::Path;
use std::sync::Arc;

use anyhow::{Context as _, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::accounts::AccountRef;
use crate::core::{Core, Inner};
use crate::member::Settings;
use crate::model::{Account, Body, Member, MemberState, Model, Push};
use crate::provider::Provider;
use crate::store::{MemberRow, Store};
use crate::transcript::Said;
use crate::{claude, note, say, sessions, word};

/// The setting with what is usual for each program: `{"claude": {"model": "opus", "effort": "max"}}`.
pub(crate) const USUAL: &str = "minds";
/// The setting that lets the page say once that there is something to choose from now on.
const IS_NEW: &str = "mindsAreNew";
/// In the store: what the person took last has become the usual, once.
const TAKEN_OVER: &str = "minds taken over";

/// In the store for each subscription: what there was to choose from the last time.
const LISTED: &str = "models ";

/// From the least on, as all three programs call them. Where one has something else it stands at its own place in the list of that program.
const ORDER: [&str; 9] = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
/// Not how hard it thinks: with this Codex goes on by itself for as long as it can. Its own list for people leaves it out as well.
const GOES_ON_BY_ITSELF: &str = "persistent";

/// A stop on the scale of a model.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Level {
    pub id: String,
    pub name: String,
    /// What the program says about it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

/// A model and how hard it thinks, by the names of the program. Whatever is missing is as usual.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub struct Mind {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
}

/// The same as words for people. It stands at an answer long after the model has gone from every list.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Works {
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
}

/// What is kept of a member beside its model, which has had a place in the tables from the first version on.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Beside {
    /// What the person has chosen for this one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    /// What its conversation has worked with last, by the names of the program.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub works: Option<Mind>,
    /// What it was told to take when it began, or with its last message. The model stays that one.
    #[serde(skip_serializing_if = "Mind::is_empty")]
    pub told: Mind,
}

/// What is known of those at work, for as long as the core runs.
#[derive(Default)]
pub struct Minds {
    /// Whose running program has said what it works with. Of the others only the last time is known.
    say_so: HashSet<String>,
    /// Where the chat was told already that another one works: what was wanted, and what has come instead.
    noted: HashMap<String, (Mind, Mind)>,
}

/// As it is written for people. The programs say `xhigh` and mean the same.
pub fn name_of(level: &str) -> String {
    if level == "xhigh" {
        return "Extra high".into();
    }
    let words = level.replace(['-', '_'], " ");
    let mut letters = words.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

/// The scale of a model, from the least on.
pub fn scale(levels: impl IntoIterator<Item = Level>) -> Vec<Level> {
    let mut all: Vec<Level> = levels.into_iter().filter(|level| level.id != GOES_ON_BY_ITSELF).collect();
    // One that nobody here has heard of stays behind the one before it.
    let mut last = 0;
    let mut places = HashMap::new();
    for level in &all {
        last = place_of(&level.id).unwrap_or(last);
        places.insert(level.id.clone(), last);
    }
    all.sort_by_key(|level| places[&level.id]);
    // With a single one there is nothing to choose.
    if all.len() > 1 { all } else { Vec::new() }
}

fn place_of(level: &str) -> Option<usize> {
    ORDER.iter().position(|known| *known == level)
}

/// The level itself, or the next one below it. Claude Code does so by itself. Codex passes on whatever it is given, also what the model
/// does not have (tried with 0.178.0).
fn fitting(levels: &[Level], wanted: &str) -> Option<String> {
    let has = |id: &str| levels.iter().any(|level| level.id == id);
    if has(wanted) {
        return Some(wanted.to_owned());
    }
    let most = place_of(wanted)?;
    let below = levels.iter().rfind(|level| place_of(&level.id).is_some_and(|place| place < most));
    below.or(levels.first()).map(|level| level.id.clone())
}

/// A model by its name in the list, by the one that the program gives it in its answers, or with a level behind it: up to 0.16 every level
/// of Antigravity was a model of its own, and somebody may have chosen one.
fn found<'a>(models: &'a [Model], id: &str) -> Option<(&'a Model, Option<&'a str>)> {
    let named = models.iter().find(|model| model.id == id).or_else(|| {
        // Of several names for one model the program names the one first that people choose.
        models.iter().find(|model| model.full.as_deref() == Some(id))
    });
    named.map(|model| (model, None)).or_else(|| {
        models.iter().find_map(|model| {
            let level = id.strip_prefix(model.id.as_str())?.strip_prefix('-')?;
            Some((model, Some(model.levels.iter().find(|known| known.id == level)?.id.as_str())))
        })
    })
}

/// How Claude Code calls its own choice in its list. It is the same as choosing nothing.
const PROGRAMS_OWN: &str = "default";

/// The name that a model has in the list, however it was called.
fn listed(models: &[Model], id: String) -> String {
    found(models, &id).map(|(model, _)| model.id.clone()).unwrap_or(id)
}

/// The usual one may be one that this subscription does not have.
fn is_there(models: &[Model], id: &str) -> bool {
    models.is_empty() || found(models, id).is_some()
}

/// A choice by the names of the list, with the level apart also where it was a part of the name.
fn in_parts(models: &[Model], Mind { model, effort }: Mind) -> Mind {
    let model = model.filter(|id| !id.is_empty() && id != PROGRAMS_OWN);
    let level = model.as_ref().and_then(|id| found(models, id)?.1.map(str::to_owned));
    Mind { model: model.map(|id| listed(models, id)), effort: effort.or(level) }
}

/// What the program is told. The choice for this one counts before the usual one, and what is missing here it does as it is set up.
///
/// `had`: what its conversation was told until now. The model stays that one, and an effort that nobody wants any more is taken back by saying by
/// name what the program does by itself. Where nobody has ever named a model none is named now either, and the conversation goes on with the one that
/// it has: `settings_of` leaves the usual one out.
pub fn decide(own: &Mind, usual: &Mind, had: &Beside, account: &Account) -> Mind {
    let models = account.models.as_slice();
    let known = |id: &String| found(models, id).map(|(model, _)| model);
    let [own, usual] = [own, usual].map(|mind| in_parts(models, mind.clone()));
    // What it has already stays, also when it has left the list.
    let usual_model = usual.model.filter(|id| is_there(models, id));
    let named = own.model.or_else(|| had.told.model.clone()).or(usual_model);
    let its_own = || had.works.as_ref().and_then(|works| works.model.as_ref());
    let model = named.as_ref().or_else(its_own).or(account.usual.as_ref()).and_then(known);
    let itself = || model.and_then(|model| model.usual.clone());
    let wanted = own.effort.or(usual.effort).or_else(|| had.told.effort.as_ref().and(itself()));
    let effort = match model {
        Some(model) => wanted.and_then(|wanted| fitting(&model.levels, &wanted)),
        // Right after a start nobody has said yet what there is. It was in the list when it was chosen.
        None => wanted,
    };
    // There every level is a model of its own, so one has to be named with it.
    let has_to_be_named = account.provider == Provider::Antigravity && named.is_some();
    let effort = effort.or_else(|| itself().filter(|_| has_to_be_named));
    Mind { model: named.map(|id| listed(models, id)), effort }
}

/// The setting, out of what was known before there was one: a model for each program.
pub(crate) fn of_models(models: impl Iterator<Item = (Provider, String)>) -> Option<Value> {
    let named = models.filter(|(_, model)| model != PROGRAMS_OWN);
    let all: serde_json::Map<_, _> =
        named.map(|(provider, model)| (provider.key().to_owned(), serde_json::json!({ "model": model }))).collect();
    (!all.is_empty()).then(|| all.into())
}

#[derive(Serialize, Deserialize)]
struct Listed {
    models: Vec<Model>,
    #[serde(default)]
    usual: Option<String>,
}

/// A subscription right after the start. Until its program has been asked again, which takes some seconds, there is what it had the last time: the
/// page has names for it, and no model is told to take a level that it does not have.
pub(crate) fn as_last_time(store: &Store, account: &AccountRef) -> Account {
    let kept = store.own(&format!("{LISTED}{}", account.id())).ok().flatten();
    let kept = kept.and_then(|kept| serde_json::from_slice::<Listed>(&kept).ok());
    let blank = crate::core::unknown(account);
    kept.map_or(blank.clone(), |Listed { models, usual }| Account { models, usual, ..blank })
}

/// What it has now, for the next start. One that has nothing at the moment, since nobody is signed in, had it a moment ago.
pub(crate) fn note_models(store: &Store, before: &Account, now: &Account) {
    if now.models.is_empty() || (now.models == before.models && now.usual == before.usual) {
        return;
    }
    let listed = Listed { models: now.models.clone(), usual: now.usual.clone() };
    let kept = serde_json::to_vec(&listed).map_err(Into::into);
    if let Err(problem) = kept.and_then(|kept| store.write(|to| to.keep_own(&format!("{LISTED}{}", now.id), &kept))) {
        note!("the models of a subscription were not kept: {problem:#}");
    }
}

pub(crate) fn forget_models(store: &Store, account: &str) {
    if let Err(problem) = store.write(|to| to.forget_own(&format!("{LISTED}{account}"))) {
        note!("the models of a subscription that is gone were not forgotten: {problem:#}");
    }
}

/// So much of the end of a conversation is looked at. When more than that has come since its last answer, nothing is known before the next one.
const END: u64 = 1 << 20;

fn end_of(file: &Path) -> Option<Vec<u8>> {
    let mut file = std::fs::File::open(file).ok()?;
    let from = file.metadata().ok()?.len().saturating_sub(END);
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut end = Vec::new();
    file.take(END).read_to_end(&mut end).ok()?;
    Some(end)
}

/// The last answer that stands in the file which a program keeps of a conversation. As Claude Code 2.1.332 and Codex 0.178.0 wrote it on 2026-12-27.
fn last_in(provider: Provider, lines: &[u8]) -> Option<Mind> {
    let some = |value: &Value| value.as_str().map(str::to_owned);
    let of = |line: &Value| match provider {
        // A helper has a model of its own, and what the program says itself has none.
        Provider::Claude => {
            let is_its_own = line["type"] == "assistant" && line["isSidechain"] != true;
            let model = some(&line["message"]["model"]).filter(|model| is_its_own && claude::is_a_model(model))?;
            Some(Mind { model: Some(model), effort: some(&line["effort"]) })
        }
        Provider::Codex => {
            let turn = (line["type"] == "turn_context").then_some(&line["payload"])?;
            Some(Mind { model: Some(some(&turn["model"])?), effort: some(&turn["effort"]) })
        }
        Provider::Antigravity => None,
    };
    lines.rsplit(|byte| *byte == b'\n').filter_map(|line| serde_json::from_slice(line).ok()).find_map(|line| of(&line))
}

/// The lightest model of a program, by a part of its name (`web/src/overview/writer.ts` has the same). Antigravity has no name for a light one, only
/// models that can think little.
pub(crate) fn smallest(account: &Account) -> Option<&str> {
    let names: &[&str] = match account.provider {
        Provider::Claude => &["haiku"],
        Provider::Codex => &["mini", "luna"],
        Provider::Antigravity => &["low"],
    };
    let is_so =
        |model: &&Model, name: &str| model.id.contains(name) || model.levels.iter().any(|level| level.id == name);
    let model = names.iter().find_map(|name| account.models.iter().find(|model| is_so(model, name)));
    model.map(|model| model.id.as_str())
}

/// For what the app asks by itself: this model, and as little thinking as it can.
pub(crate) fn lightly(account: &Account, model: Option<&str>) -> Mind {
    let Some((found, level)) = model.and_then(|id| found(&account.models, id)) else {
        return Mind { model: model.map(str::to_owned), effort: None };
    };
    let level = level.or_else(|| found.levels.first().map(|level| level.id.as_str()));
    Mind { model: Some(found.id.clone()), effort: level.map(str::to_owned) }
}

impl Mind {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// Whether a program that works like this can go on like that. It can be told what to take, and not to forget what it was told.
    pub fn can_become(&self, wanted: &Self) -> bool {
        (self.model == wanted.model || wanted.model.is_some())
            && (self.effort == wanted.effort || wanted.effort.is_some())
    }
}

impl Inner {
    fn account_of(&self, member: &MemberRow) -> Account {
        self.known.get(&member.account).cloned().unwrap_or_else(|| crate::core::unknown(&member.account))
    }

    fn usual_mind(&self, provider: Provider) -> Mind {
        let kept = self.store.settings().ok().and_then(|mut all| all.remove(USUAL)).unwrap_or_default();
        serde_json::from_value(kept[provider.key()].clone()).unwrap_or_default()
    }

    /// What the program of a member is started with at this moment.
    pub(crate) fn settings_of(&self, member: &MemberRow) -> Settings {
        let account = self.account_of(member);
        let mut usual = in_parts(&account.models, self.usual_mind(member.account.provider));
        // The usual model is for conversations that begin.
        usual.model = usual.model.filter(|_| member.session.is_none());
        Settings { mind: decide(&own_of(member), &usual, &member.beside, &account), mode: member.mode }
    }

    /// For the pages: what works in the answer that is being written.
    pub(crate) fn works_of(&self, member: &MemberRow, state: MemberState) -> Option<Mind> {
        let is_said = state != MemberState::Idle && self.minds.say_so.contains(&member.id);
        member.beside.works.clone().filter(|_| is_said)
    }

    /// For the pages: what a conversation goes on with by itself. Its model stays, and its effort only as long as nobody has ever said which to take.
    pub(crate) fn keeps_of(member: &MemberRow) -> Option<Mind> {
        let Beside { works, told, .. } = &member.beside;
        let works = works.clone().filter(|_| member.session.is_some()).unwrap_or_default();
        let effort = works.effort.filter(|_| told.effort.is_none());
        let keeps = Mind { model: told.model.clone().or(works.model), effort };
        (!keeps.is_empty()).then_some(keeps)
    }

    /// For whoever reads it, with the names that the program has for them.
    fn in_words(&self, member: &MemberRow, mind: &Mind) -> Option<Works> {
        let account = self.account_of(member);
        let id = mind.model.as_deref()?;
        let model = found(&account.models, id).map(|(model, _)| model);
        let level = |id: &String| {
            let known = model.and_then(|model| model.levels.iter().find(|level| level.id == *id));
            known.map_or_else(|| name_of(id), |level| level.name.clone())
        };
        let name = model.map_or_else(|| id.to_owned(), |model| model.name.clone());
        Some(Works { model: name, effort: mind.effort.as_ref().map(level) })
    }

    /// What stands at an answer that has just ended. Nothing when its program has not come so far as to say it.
    pub(crate) fn has_worked(&self, member: &MemberRow) -> Option<Works> {
        self.in_words(member, member.beside.works.as_ref().filter(|_| self.minds.say_so.contains(&member.id))?)
    }

    /// What was said in a terminal knows a model only by the name of the program.
    pub(crate) fn name_works(&self, account: &AccountRef, said: &mut [Said]) {
        let models = self.known.get(account).map_or(&[][..], |known| &known.models);
        for (_, body) in said {
            if let Body::Turn { works: Some(works), .. } = body
                && let Some((model, _)) = found(models, &works.model)
            {
                works.model.clone_from(&model.name);
            }
        }
    }

    /// A program is started for this one, with this.
    pub(crate) fn begins_with(&mut self, member: &MemberRow) -> Mind {
        self.minds.say_so.remove(&member.id);
        self.settings_of(member).mind
    }

    /// The usual has changed, and whoever is at work goes on with the one before until its answer is over.
    pub(crate) fn tell_who_works(&self, core: &Core) {
        let Ok(everybody) = self.store.everyone() else { return };
        everybody
            .iter()
            .filter(|member| self.is_at_work(&member.id))
            .for_each(|member| self.push_chat_of(core, &member.id));
    }
}

/// What the person changes about it. `Some(None)` takes a choice back.
#[derive(Clone, Debug, Default)]
pub struct MindChange {
    pub model: Option<Option<String>>,
    pub effort: Option<Option<String>>,
}

/// What a member does that is not as usual, and has again when it is given back.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Had {
    pub id: String,
    #[serde(flatten)]
    pub mind: Mind,
    /// As usual would be another model for a conversation that has begun, and that has its price.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub anew: bool,
}

/// What was chosen for this one.
fn own_of(member: &MemberRow) -> Mind {
    Mind { model: member.model.clone(), effort: member.beside.effort.clone() }
}

impl Core {
    /// Whoever opens a chat sees what it goes on with, also when that was begun in a terminal or before anybody noted it here: the program has written
    /// it into the file of the conversation. Whoever was ever told which model to take is told it with every message, and needs no such look.
    pub fn learn_minds(&self, chat: &str) -> Result<()> {
        let members = self.lock().store.members(chat)?;
        members.iter().filter(|member| member.beside.told.model.is_none()).try_for_each(|member| self.look_up(member))
    }

    fn look_up(&self, member: &MemberRow) -> Result<()> {
        if member.busy {
            return Ok(());
        }
        let Some(works) = self.last_of(member) else { return Ok(()) };
        let inner = self.lock();
        // Meanwhile its program may have said something, and that is newer.
        let is_as_it_was = inner.store.member(&member.id)?.is_some_and(|now| now.beside == member.beside);
        if is_as_it_was && member.beside.works.as_ref() != Some(&works) {
            inner.store.write(|to| {
                to.keep_beside(&member.id, &Beside { works: Some(works), ..member.beside.clone() })?;
                to.tell(Push::Chat { chat: inner.chat(&member.chat)? });
                Ok(())
            })?;
        }
        Ok(())
    }

    fn last_of(&self, member: &MemberRow) -> Option<Mind> {
        let session = member.session.as_deref()?;
        let session = sessions::copied(session).map_or(session, |(first, _)| first);
        let file = match member.account.provider {
            Provider::Claude => sessions::file_of_claude(&self.root_of_claude(&member.account), session).ok()?,
            Provider::Codex => sessions::Mark::of(&self.lock().store, &member.id).ok()?.file?,
            Provider::Antigravity => return None,
        };
        last_in(member.account.provider, &end_of(&file)?)
    }

    /// It counts from the next message on.
    pub fn change_mind(self: &Arc<Self>, id: &str, change: &MindChange) -> Result<Member> {
        let mut inner = self.lock();
        let row = inner.store.member(id)?.context(word!("Такого участника нет", "There is no such member"))?;
        let named = |id: &Option<String>| id.clone().filter(|id| !id.is_empty() && id.len() < 200);
        let model = change.model.as_ref().map_or_else(|| row.model.clone(), named);
        let effort = change.effort.as_ref().map_or_else(|| row.beside.effort.clone(), named);
        inner.store.write(|to| {
            to.set_mind(&row, &Mind { model, effort })?;
            to.tell(Push::Chat { chat: inner.chat(&row.chat)? });
            Ok(())
        })?;
        inner.minds.noted.remove(id);
        let chat = inner.chat(&row.chat)?;
        chat.members.into_iter().find(|member| member.id == id).context("no member")
    }

    /// Everybody of a program who does something else than usual.
    pub fn others(&self, provider: Provider) -> Result<Vec<Had>> {
        self.learn_of(provider)?;
        let inner = self.lock();
        let usual = inner.usual_mind(provider);
        let everyone = inner.store.everyone()?;
        let theirs = everyone.iter().filter(|member| member.account.provider == provider);
        Ok(theirs.filter_map(|member| inner.beside_the_usual(member, &usual).0).collect())
    }

    /// All chats of a program do as usual from now on. What they had is given back, so that this can be undone.
    pub fn all_as_usual(self: &Arc<Self>, provider: Provider) -> Result<Vec<Had>> {
        self.learn_of(provider)?;
        let inner = self.lock();
        let usual = inner.usual_mind(provider);
        let mut everyone = inner.store.everyone()?;
        everyone.retain(|member| member.account.provider == provider);
        let (had, needs): (Vec<_>, Vec<_>) =
            everyone.iter().map(|member| inner.beside_the_usual(member, &usual)).unzip();
        inner.give_minds(everyone.iter().zip(needs).filter(|(member, needs)| own_of(member) != *needs))?;
        Ok(had.into_iter().flatten().collect())
    }

    /// Everybody gets back what they had. Whoever has left since, or was given something else, is passed over.
    pub fn as_they_were(self: &Arc<Self>, had: &[Had]) -> Result<()> {
        let inner = self.lock();
        let mut theirs = Vec::new();
        for Had { id, mind, .. } in had {
            let is_untouched = |member: &MemberRow| {
                own_of(member) == inner.beside_the_usual(member, &inner.usual_mind(member.account.provider)).1
            };
            theirs.extend(inner.store.member(id)?.filter(is_untouched).map(|member| (member, mind.clone())));
        }
        inner.give_minds(theirs.iter().map(|(member, mind)| (member, mind.clone())))
    }

    /// Conversations that nobody has opened since the update: which model they have stands in their files. It only matters once there is a usual one.
    fn learn_of(&self, provider: Provider) -> Result<()> {
        let everyone = {
            let inner = self.lock();
            if inner.usual_mind(provider).model.is_none() {
                return Ok(());
            }
            inner.store.everyone()?
        };
        let is_unknown = |member: &&MemberRow| {
            let Beside { works, told, .. } = &member.beside;
            member.account.provider == provider && works.is_none() && told.model.is_none()
        };
        everyone.iter().filter(is_unknown).try_for_each(|member| self.look_up(member))
    }

    /// What the program has said that it works with, in its own names.
    pub(crate) fn works(&self, id: &str, wanted: &Mind, now: Mind) {
        let mut inner = self.lock();
        let Ok(Some(row)) = inner.store.member(id) else { return };
        let models = inner.account_of(&row).models;
        let known = now.model.as_deref().and_then(|model| found(&models, model)).map(|(model, _)| model);
        // To Codex nothing at all is the usual one of the model. To Claude Code it is that the model has none.
        let usual = || known.filter(|_| row.account.provider == Provider::Codex)?.usual.clone();
        let now = Mind { effort: now.effort.clone().or_else(usual), ..now };
        let is_new = inner.minds.say_so.insert(id.to_owned());
        let beside = Beside { works: Some(now.clone()), told: wanted.clone(), ..row.beside.clone() };
        if beside != row.beside
            && let Err(problem) = inner.store.write(|to| to.keep_beside(id, &beside))
        {
            note!("it was not noted what works: {problem:#}");
        }
        if is_new || beside != row.beside {
            inner.push_chat_of(self, id);
        }
        let is_another = |(wanted, now): (&String, &String)| {
            let full = |id: &str| found(&models, id).map_or(id.to_owned(), |(model, _)| model.id.clone());
            full(wanted) != full(now)
        };
        let another_model = wanted.model.as_ref().zip(now.model.as_ref()).is_some_and(is_another);
        let another_effort = wanted.effort.as_ref().zip(now.effort.as_ref()).is_some_and(|(wanted, now)| wanted != now);
        if !another_model && !another_effort {
            return;
        }
        // Once for every choice. After a new start a program says at first what it means to take, and that another one answers only then.
        let both = (wanted.clone(), now.clone());
        if inner.minds.noted.get(id) == Some(&both) {
            return;
        }
        inner.minds.noted.insert(id.to_owned(), both);
        let words = |mind: &Mind| {
            inner.in_words(&row, &Mind { model: mind.model.clone().or(now.model.clone()), ..mind.clone() })
        };
        let Some((wanted, now)) = words(wanted).zip(words(&now)) else { return };
        let text = instead(row.account.provider.title(), another_model, &wanted, &now);
        inner.emit(self, id, &Body::Note { text });
    }

    /// Until now a new chat took the model of the last one, and nobody said so. That is the usual one from now on, so nothing changes for anybody
    /// by an update: the old chats keep what they have. Only once, and only where there are chats: whoever begins with this version has nothing to
    /// take over.
    pub(crate) fn take_over_minds(&self) -> Result<()> {
        let inner = self.lock();
        if inner.store.own(TAKEN_OVER)?.is_some() {
            return Ok(());
        }
        let mut chats = inner.store.chats()?;
        chats.retain(|chat| chat.deleted.is_none());
        chats.sort_by(|one, other| other.updated.cmp(&one.updated));
        let mut usual: BTreeMap<Provider, Option<String>> = BTreeMap::new();
        for chat in &chats {
            for member in inner.store.members(&chat.id)? {
                usual.entry(member.account.provider).or_insert(member.model);
            }
            if usual.len() == Provider::ALL.len() {
                break;
            }
        }
        let has_chats = !chats.is_empty();
        let usual = of_models(usual.into_iter().filter_map(|(provider, model)| Some((provider, model?))));
        let kept = inner.store.settings()?;
        inner.store.write(|to| {
            if let Some(usual) = usual.filter(|_| !kept.contains_key(USUAL)) {
                to.set(USUAL, Some(&usual))?;
            }
            if has_chats {
                to.set(IS_NEW, Some(&true.into()))?;
            }
            to.keep_own(TAKEN_OVER, b"1")
        })
    }
}

impl Inner {
    /// What a member does that is not as usual, if there is anything, and what it has to have of its own so as to do as usual. The effort goes along
    /// by itself, and so does the model of whoever has not begun. A conversation keeps its model, so there the usual one has to be named.
    fn beside_the_usual(&self, member: &MemberRow, usual: &Mind) -> (Option<Had>, Mind) {
        let Account { models, usual: of_the_program, .. } = self.account_of(member);
        let [own, usual] = [own_of(member), usual.clone()].map(|mind| in_parts(&models, mind));
        let kept = Self::keeps_of(member).and_then(|keeps| keeps.model).map(|model| listed(&models, model));
        let has_begun = kept.is_some() || member.session.is_some();
        let usual_model = usual.model.filter(|id| is_there(&models, id));
        // As long as nobody has said which model is usual, nobody misses it in an old conversation either.
        let is_asked = own.model.is_some() || usual_model.is_some();
        let usual_model = usual_model.or(of_the_program.map(|id| listed(&models, id)));
        let needs = usual_model.clone().filter(|model| has_begun && is_asked && kept.as_ref() != Some(model));

        let by_itself = if has_begun { kept.clone() } else { usual_model };
        let [now, then] = [own.model.clone(), needs.clone()].map(|model| model.or_else(|| by_itself.clone()));
        let is_another = now != then;
        let thinks_else = own.effort.is_some() && own.effort != usual.effort;
        let anew = is_another && has_begun && then != kept;
        // By its name also where nobody has ever named it. Then it is that one again, whatever has answered in between.
        let mind = Mind { model: if is_another { now } else { own.model }, effort: own.effort };
        let had = (is_another || thinks_else).then(|| Had { id: member.id.clone(), mind, anew });
        (had, Mind { model: needs, effort: None })
    }

    fn give_minds<'a>(&self, all: impl Iterator<Item = (&'a MemberRow, Mind)>) -> Result<()> {
        self.store.write(|to| {
            let mut chats = Vec::new();
            for (member, mind) in all {
                to.set_mind(member, &mind)?;
                if !chats.contains(&member.chat) {
                    chats.push(member.chat.clone());
                }
            }
            for chat in chats {
                to.tell(Push::Chat { chat: self.chat(&chat)? });
            }
            Ok(())
        })
    }

    /// The settings of a member count only from the next message, because it is at work with others.
    pub(crate) fn is_for_later(&self, member: &MemberRow, state: MemberState, with: Option<&Settings>) -> bool {
        let is_so = |with: &Settings| {
            let now = self.settings_of(member);
            with.mind == now.mind && member.account.provider.counts_now(with.mode, now.mode)
        };
        state != MemberState::Idle && with.is_some_and(|with| !is_so(with))
    }
}

fn instead(program: &str, another_model: bool, wanted: &Works, now: &Works) -> String {
    let whole = |works: &Works| match &works.effort {
        Some(effort) => format!("{} · {effort}", works.model),
        None => works.model.clone(),
    };
    let (wanted, now) = if another_model {
        (whole(wanted), whole(now))
    } else {
        let level = |works: &Works| works.effort.clone().unwrap_or_default();
        (level(wanted), level(now))
    };
    say!("{program} взял {now} вместо {wanted}", "{program} took {now} instead of {wanted}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::AccountRef;

    fn level(id: &str) -> Level {
        Level { id: id.into(), name: name_of(id), hint: None }
    }

    fn model(id: &str, levels: &[&str], usual: Option<&str>) -> Model {
        Model {
            id: id.into(),
            name: id.to_uppercase(),
            hint: None,
            levels: scale(levels.iter().map(|id| level(id))),
            usual: usual.map(str::to_owned),
            full: Some(format!("full-{id}")),
        }
    }

    const ALL: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
    const NOTHING: Mind = Mind { model: None, effort: None };

    /// A conversation that has not begun.
    fn new() -> Beside {
        Beside::default()
    }

    fn account(provider: Provider, models: Vec<Model>, usual: Option<&str>) -> Account {
        Account { models, usual: usual.map(str::to_owned), ..crate::core::unknown(&AccountRef::own(provider)) }
    }

    fn claude() -> Account {
        let models = vec![
            model("opus", &ALL, Some("xhigh")),
            model("older", &["low", "medium", "high", "max"], Some("high")),
            model("small", &[], None),
        ];
        account(Provider::Claude, models, Some("opus"))
    }

    fn mind(model: &str, effort: &str) -> Mind {
        let some = |word: &str| (!word.is_empty()).then(|| word.to_owned());
        Mind { model: some(model), effort: some(effort) }
    }

    #[test]
    fn what_is_chosen_in_the_chat_counts_before_the_usual_and_the_rest_is_left_to_the_program() {
        let usual = mind("older", "max");
        for (own, usual, wanted) in [
            (mind("", ""), mind("", ""), mind("", "")),
            (mind("", ""), usual.clone(), mind("older", "max")),
            (mind("opus", ""), usual.clone(), mind("opus", "max")),
            (mind("", "low"), usual.clone(), mind("older", "low")),
            (mind("opus", "high"), usual, mind("opus", "high")),
            (mind("default", ""), mind("default", ""), mind("", "")),
        ] {
            assert_eq!(decide(&own, &usual, &new(), &claude()), wanted, "{own:?}");
        }
    }

    #[test]
    fn a_level_that_the_model_does_not_have_is_the_next_one_below() {
        for (own, wanted) in [
            (mind("older", "xhigh"), mind("older", "high")),
            (mind("older", "ultra"), mind("older", "max")),
            (mind("older", "minimal"), mind("older", "low")),
            (mind("small", "max"), mind("small", "")),
            (mind("opus", "of tomorrow"), mind("opus", "")),
            // The model of the program itself: its levels count.
            (mind("", "ultra"), mind("", "max")),
        ] {
            assert_eq!(decide(&own, &NOTHING, &new(), &claude()), wanted, "{own:?}");
        }
        // Nobody has asked the program yet, and it was in its list when it was chosen.
        let nobody = account(Provider::Claude, Vec::new(), None);
        assert_eq!(decide(&mind("opus", "max"), &NOTHING, &new(), &nobody), mind("opus", "max"));
    }

    #[test]
    fn a_usual_model_that_this_subscription_does_not_have_is_left_out_and_one_that_was_chosen_here_stays() {
        assert_eq!(decide(&NOTHING, &mind("gone", "max"), &new(), &claude()), mind("", "max"));
        assert_eq!(decide(&mind("gone", ""), &mind("", "max"), &new(), &claude()), mind("gone", "max"));
        assert_eq!(decide(&NOTHING, &mind("full-older", "max"), &new(), &claude()), mind("older", "max"));
    }

    /// Tried with Claude Code 2.1.332 and Codex 0.178.0 on 2026-12-27, with a model that only pretends: a conversation that is taken up goes on with
    /// the model that it had last, whatever the settings say by now. Codex keeps the effort as well.
    #[test]
    fn a_conversation_keeps_its_model_and_an_effort_that_is_not_wanted_any_more_is_taken_back() {
        let had = |told: Mind| Beside { works: Some(mind("full-older", "max")), told, ..new() };
        let both = had(mind("older", "max"));
        assert_eq!(decide(&NOTHING, &NOTHING, &both, &claude()), mind("older", "high"));
        assert_eq!(
            decide(&NOTHING, &mind("opus", "low"), &both, &claude()),
            mind("older", "low"),
            "it is for new ones"
        );
        assert_eq!(decide(&mind("opus", ""), &NOTHING, &both, &claude()), mind("opus", "xhigh"), "the person says so");
        assert_eq!(decide(&NOTHING, &NOTHING, &had(mind("gone", "")), &claude()), mind("gone", ""));
        // Nobody has ever named a model here, so nobody does now, and the levels of the one that it has count.
        assert_eq!(
            decide(&NOTHING, &NOTHING, &had(mind("", "max")), &claude()),
            mind("", "high"),
            "only what it was told"
        );
        assert_eq!(decide(&mind("", "xhigh"), &NOTHING, &had(NOTHING), &claude()), mind("", "high"));
        assert_eq!(decide(&NOTHING, &NOTHING, &had(NOTHING), &claude()), NOTHING);
    }

    #[test]
    fn with_antigravity_a_level_is_named_with_every_model_and_an_old_choice_is_understood() {
        let google =
            account(Provider::Antigravity, vec![model("gemini-4", &["low", "high"], Some("high"))], Some("gemini-4"));
        assert_eq!(decide(&mind("gemini-4", ""), &NOTHING, &new(), &google), mind("gemini-4", "high"));
        assert_eq!(decide(&mind("gemini-4-low", ""), &mind("", "high"), &new(), &google), mind("gemini-4", "low"));
        // With the update such a name has become the usual one, and since then the person has said how hard it is to think.
        assert_eq!(decide(&NOTHING, &mind("gemini-4-low", "high"), &new(), &google), mind("gemini-4", "high"));
        assert_eq!(decide(&NOTHING, &NOTHING, &new(), &google), NOTHING, "nobody has chosen anything");
    }

    #[test]
    fn the_scale_goes_up_whatever_the_order_of_the_program_and_has_names_for_people() {
        let names = |levels: &[&str]| {
            scale(levels.iter().map(|id| level(id))).into_iter().map(|level| level.name).collect::<Vec<_>>()
        };
        assert_eq!(names(&["high", "xhigh", "medium", "low"]), ["Low", "Medium", "High", "Extra high"]);
        assert_eq!(names(&["low", "ultra", "of-tomorrow", "persistent"]), ["Low", "Ultra", "Of tomorrow"]);
        assert!(names(&["low"]).is_empty(), "with one there is nothing to choose");
    }

    #[test]
    fn what_the_app_asks_by_itself_goes_to_the_lightest_model_and_that_thinks_as_little_as_it_can() {
        let of = |provider, models| {
            let account = account(provider, models, None);
            lightly(&account, smallest(&account))
        };
        let claude = vec![model("opus", &ALL, None), model("haiku", &ALL, None)];
        assert_eq!(of(Provider::Claude, claude), mind("haiku", "low"));
        let codex = vec![model("gpt-6.3-astra", &ALL, None), model("gpt-6-luna", &["minimal", "low"], None)];
        assert_eq!(of(Provider::Codex, codex), mind("gpt-6-luna", "minimal"));
        let google = vec![model("gemini-4-pro", &["high", "xhigh"], None), model("gemini-4", &["high", "low"], None)];
        assert_eq!(of(Provider::Antigravity, google.clone()), mind("gemini-4", "low"));
        // What the person has chosen for it up to 0.16.
        assert_eq!(
            lightly(&account(Provider::Antigravity, google, None), Some("gemini-4-high")),
            mind("gemini-4", "high")
        );
        assert_eq!(of(Provider::Codex, Vec::new()), NOTHING, "nobody knows yet what there is");
    }

    #[test]
    fn a_program_can_be_told_what_to_take_and_not_to_forget_it() {
        assert!(mind("opus", "low").can_become(&mind("opus", "max")));
        assert!(mind("", "").can_become(&mind("opus", "max")));
        assert!(!mind("opus", "max").can_become(&mind("opus", "")));
        assert!(!mind("opus", "max").can_become(&mind("", "max")));
    }

    /// Lines that Claude Code 2.1.332 and Codex 0.178.0 wrote on 2026-12-27, without what does not matter here.
    #[test]
    fn what_a_conversation_goes_on_with_stands_in_its_file() {
        let claude = r#"{"isSidechain":false,"message":{"id":"m","model":"claude-opus-5-5"},"type":"assistant","effort":"low","version":"2.1.332"}
{"parentUuid":"a","isSidechain":false,"message":{"id":"m","model":"claude-sonnet-5-5"},"type":"assistant","effort":"medium","version":"2.1.332"}
{"parentUuid":"b","isSidechain":true,"message":{"id":"m","model":"claude-haiku-5-5"},"type":"assistant","version":"2.1.332"}
{"parentUuid":"c","isSidechain":false,"message":{"id":"m","model":"<synthetic>"},"type":"assistant","version":"2.1.332"}
{"type":"last-prompt","lastPrompt":"assistant","sessionId":"s"}
"#;
        assert_eq!(last_in(Provider::Claude, claude.as_bytes()), Some(mind("claude-sonnet-5-5", "medium")));
        let codex = r#"model":"gpt-5.5","effort":"low"}}
{"timestamp":"2026-12-27T17:03:59Z","type":"turn_context","payload":{"turn_id":"a","model":"gpt-6-sol","effort":"max","summary":"none"}}
{"timestamp":"2026-12-27T17:03:59Z","type":"event_msg","payload":{"type":"task_complete"}}"#;
        assert_eq!(last_in(Provider::Codex, codex.as_bytes()), Some(mind("gpt-6-sol", "max")));
        assert_eq!(last_in(Provider::Claude, b"half a line\n"), None);
    }
}
