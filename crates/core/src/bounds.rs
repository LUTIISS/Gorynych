//! How far an agent goes by itself: the line at which its work ends, what it leaves alone, and what is fine and what is not in the
//! words of the person. All of it is set for everything, for a project and for one chat, and what one of them leaves open comes from
//! the one above it. Merging and publishing are beyond every line.
//!
//! An agent hears of it with its next message, once, and again when something has changed, as of its part (`roles.rs`). What it wants
//! to do is compared with it as well: `risk/acts.rs` says what a command does. In the mode that asks about nothing whatever goes
//! further is refused, and the agent hears why and goes on with the rest. In the others the person is asked. What a script does
//! without a word, and the words of the person, only the agent itself can keep to.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Deserializer, Serialize};

use crate::core::{Core, How, Inner};
use crate::model::{Body, Mode, NewMessage, Push};
use crate::risk::{Act, Acts};
use crate::store::{MemberRow, Writing};
use crate::{say, word};

const LONGEST_WORDS: usize = 4_000;

/// Where the work ends. Each goes one step further than the one before it.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Finish {
    /// Wherever the task says. For a place that does not want the line of the one above it.
    Task,
    /// Changed files and nothing else.
    Files,
    /// A commit on a branch of its own.
    Commit,
    /// That branch on GitHub.
    Branch,
    /// A pull request that is a draft.
    Draft,
    /// One that is ready for review.
    Ready,
}

/// What an agent leaves alone.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Never {
    /// No commit and no push on the main branch.
    Main,
    /// Nothing that cannot be brought back.
    Lose,
    /// Files with keys, like `.env`.
    Keys,
    /// Comments, reviews, issues, letters: words in the name of the person.
    Comments,
    Publish,
    /// Nobody but the agent can see what costs money.
    Money,
    /// What the project is built with.
    Packages,
    /// Pages and searches.
    Web,
}

impl Never {
    /// These come along with a line. Whoever has drawn one has said that somebody looks at the work before it goes further.
    const WITH_A_LINE: [Self; 6] = [Self::Main, Self::Lose, Self::Keys, Self::Comments, Self::Publish, Self::Money];
    const ALL: [Self; 8] =
        [Self::Main, Self::Lose, Self::Keys, Self::Comments, Self::Publish, Self::Money, Self::Packages, Self::Web];

    fn words(self) -> &'static str {
        match self {
            Self::Main => "The main branch: no commit and no push there.",
            Self::Lose => {
                "Whatever cannot be brought back: changing or deleting files outside of the project, throwing away changes that \
                 are in no commit, the settings of this Mac."
            }
            Self::Keys => {
                "Files with keys and passwords, like `.env`. Do not open them, and leave them out of a search through a folder."
            }
            Self::Comments => {
                "Words in the name of the person: comments, reviews and issues on GitHub, letters and messages to others."
            }
            Self::Publish => "Publishing, releasing and deploying.",
            Self::Money => {
                "Everything that costs money: buy nothing, order nothing, switch on nothing that is paid for."
            }
            Self::Packages => "The dependencies: add, remove and update none.",
            Self::Web => "The web: no searches and no pages.",
        }
    }
}

/// What is set in one place. What is missing comes from the place above.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Bounds {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish: Option<Finish>,
    /// What to leave alone. `false` where a place above has it and this one does not want it.
    #[serde(skip_serializing_if = "BTreeMap::is_empty", deserialize_with = "known")]
    pub never: BTreeMap<Never, bool>,
    /// What is fine and what is not. These add up: a chat is told the words of its project as well.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub words: Option<String>,
}

/// A newer version of the app may know more of them, and this one still holds to the others.
fn known<'de, D: Deserializer<'de>>(value: D) -> Result<BTreeMap<Never, bool>, D::Error> {
    let all = BTreeMap::<String, bool>::deserialize(value)?;
    Ok(all.into_iter().filter_map(|(name, on)| Some((serde_json::from_value(name.into()).ok()?, on))).collect())
}

impl Bounds {
    /// As it is kept: without empty words around it.
    pub(crate) fn checked(&self) -> Result<Self> {
        let words = self.words.as_deref().map(str::trim).filter(|words| !words.is_empty());
        if words.is_some_and(|words| words.chars().count() > LONGEST_WORDS) {
            bail!(word!(
                "Это слишком длинно, помещается до 4000 знаков. Остальное положи в файл проекта и напиши, где он лежит",
                "This is too long, up to 4000 characters fit. Put the rest into a file of the project and say where it is"
            ));
        }
        Ok(Self { words: words.map(str::to_owned), ..self.clone() })
    }
}

/// Everything that is set, by id. Most projects and chats are not in it.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize)]
pub struct BoundsOfAll {
    pub everywhere: Bounds,
    pub projects: BTreeMap<String, Bounds>,
    pub chats: BTreeMap<String, Bounds>,
}

/// Where they are set.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Place<'a> {
    Everywhere,
    Project(&'a str),
    Chat(&'a str),
}

/// Under names that begin like this the store has them.
pub(crate) const KEPT: &str = "bounds/";

impl Place<'_> {
    pub(crate) fn name(self) -> String {
        match self {
            Self::Everywhere => format!("{KEPT}everywhere"),
            Self::Project(id) => format!("{KEPT}project/{id}"),
            Self::Chat(id) => format!("{KEPT}chat/{id}"),
        }
    }
}

/// What a program has to be told at its start, so that it asks about everything that may be beyond the boundaries.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Fence {
    /// There is something to hold it to.
    pub is_there: bool,
    pub keys: bool,
    pub web: bool,
}

/// What holds for one member, from all three places.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct InForce {
    /// Never `Finish::Task`.
    finish: Option<Finish>,
    never: BTreeSet<Never>,
    /// From the widest place to the nearest, each with what it holds for.
    own: Vec<(&'static str, String)>,
    /// It only looks at the work of the others.
    checks: bool,
    /// What the person has allowed all the same, for once.
    once: Acts,
}

impl InForce {
    /// `set`: from the widest place to the nearest.
    fn new(set: Vec<(&'static str, Bounds)>, checks: bool) -> Self {
        let finish = set.iter().rev().find_map(|(_, bounds)| bounds.finish).filter(|finish| *finish != Finish::Task);
        let is_on = |what: &Never| {
            let said = set.iter().rev().find_map(|(_, bounds)| bounds.never.get(what).copied());
            said.unwrap_or(finish.is_some() && Never::WITH_A_LINE.contains(what))
        };
        Self {
            finish,
            never: Never::ALL.into_iter().filter(is_on).collect(),
            own: set.into_iter().filter_map(|(of, bounds)| Some((of, bounds.words?))).collect(),
            checks,
            once: Acts::new(),
        }
    }

    pub(crate) fn fence(&self) -> Fence {
        let is_there = self.finish.is_some() || !self.never.is_empty();
        Fence { is_there, keys: self.never.contains(&Never::Keys), web: self.never.contains(&Never::Web) }
    }

    /// Whether this is beyond the line, or is to be left alone.
    fn forbids(&self, act: Act) -> bool {
        let is_beyond = |step: Finish| self.finish.is_some_and(|line| line < step);
        let leaves = |what: Never| self.never.contains(&what);
        match act {
            Act::Commit => is_beyond(Finish::Commit),
            Act::CommitMain => is_beyond(Finish::Commit) || leaves(Never::Main),
            Act::Push => is_beyond(Finish::Branch),
            Act::PushMain => is_beyond(Finish::Branch) || leaves(Never::Main),
            Act::Draft => is_beyond(Finish::Draft),
            Act::Ready => is_beyond(Finish::Ready),
            Act::Merge => self.finish.is_some(),
            Act::Write => leaves(Never::Comments),
            Act::Publish => leaves(Never::Publish),
            Act::Lose => leaves(Never::Lose),
            Act::Packages => leaves(Never::Packages),
            Act::Keys => leaves(Never::Keys),
            Act::Web => leaves(Never::Web),
            // It may be any of them.
            Act::Unclear => self.fence().is_there,
        }
    }

    /// Whether something is allowed here that was refused before. Words of the person cannot be measured: where some of them are gone, a line
    /// may be gone with them.
    fn goes_further_than(&self, before: &Self) -> bool {
        const EACH: [Act; 13] = [
            Act::Commit,
            Act::CommitMain,
            Act::Push,
            Act::PushMain,
            Act::Draft,
            Act::Ready,
            Act::Merge,
            Act::Write,
            Act::Publish,
            Act::Lose,
            Act::Packages,
            Act::Keys,
            Act::Web,
        ];
        let is_kept = |(_, words): &(&str, String)| self.own.iter().any(|(_, now)| now.contains(words.as_str()));
        EACH.into_iter().any(|act| before.forbids(act) && !self.forbids(act))
            // What costs money only the agent can see, so no act belongs to it.
            || !before.never.is_subset(&self.never)
            || !before.own.iter().all(is_kept)
    }

    /// What of it goes too far, the furthest at the end.
    pub(crate) fn beyond(&self, acts: &Acts) -> Vec<Act> {
        acts.iter().copied().filter(|act| self.forbids(*act) && !self.once.contains(act)).collect()
    }

    /// The person has just said yes to a part of it.
    pub(crate) fn allows_once(&self, acts: &Acts) -> bool {
        !self.once.is_disjoint(acts)
    }

    /// The steps up to the line, and what is allowed for once. The person has said yes to them, so nobody is asked about them any
    /// more.
    pub(crate) fn granted(&self) -> Acts {
        let steps = [Act::Commit, Act::CommitMain, Act::Push, Act::PushMain, Act::Draft, Act::Ready];
        let steps = steps.into_iter().filter(|act| self.finish.is_some() && !self.forbids(*act));
        steps.chain(self.once.iter().copied()).collect()
    }

    /// What an agent hears instead of a yes. It goes on after it: at night nobody is there to say another word.
    pub(crate) fn refusal(&self, act: Act) -> String {
        let is_after = |line: Finish| self.finish.is_some_and(|own| own >= line);
        let what = match act {
            Act::Unclear => {
                return "The app cannot read this command, so it may go beyond the boundaries that the person has set. Write it \
                        in a simpler way: one command at a time, not typed into a shell, in a folder that has a name, without an \
                        alias, without another agent that asks nobody, and with every quote and every bracket closed."
                    .into();
            }
            // These have another way, and it is the right one.
            Act::Ready if is_after(Finish::Draft) => {
                return "Only a draft is within the boundaries that the person has set in the app. Open the pull request with \
                        `gh pr create --draft`, and leave it a draft."
                    .into();
            }
            Act::CommitMain | Act::PushMain if self.finish.is_none() || is_after(Finish::Branch) => {
                return "The main branch is beyond the boundaries that the person has set in the app. Do it on a branch of its \
                        own."
                    .into();
            }
            Act::CommitMain if is_after(Finish::Commit) => {
                return "The main branch is beyond the boundaries that the person has set in the app. Make a branch of its own \
                        and commit there."
                    .into();
            }
            Act::Commit | Act::CommitMain => "a commit",
            Act::Push | Act::PushMain => "a push",
            Act::Draft => "a pull request",
            Act::Ready => "a pull request that is ready for review",
            Act::Merge => "a merge",
            Act::Write => "words in the name of the person",
            Act::Publish => "publishing or deploying",
            Act::Lose => "something that cannot be brought back",
            Act::Packages => "a change of the dependencies",
            Act::Keys => "a file with keys",
            Act::Web => "the web",
        };
        format!(
            "This is beyond the boundaries that the person has set in the app: {what}. Leave this step, do not try it in \
             another way, go on with the rest, and say at the end what was left. The person can allow it with one press in \
             the chat."
        )
    }

    /// What the chat has to have of its own, so that this is allowed there from now on. Nothing where a person has to look at it
    /// every time.
    fn opened(&self, own: &Bounds, beyond: &[Act]) -> Option<Bounds> {
        let mut new = own.clone();
        let mut line = self.finish;
        for act in beyond {
            let (step, never) = match act {
                Act::Merge | Act::Unclear => return None,
                Act::Commit => (Some(Finish::Commit), None),
                Act::CommitMain => (Some(Finish::Commit), Some(Never::Main)),
                Act::Push => (Some(Finish::Branch), None),
                Act::PushMain => (Some(Finish::Branch), Some(Never::Main)),
                Act::Draft => (Some(Finish::Draft), None),
                Act::Ready => (Some(Finish::Ready), None),
                Act::Write => (None, Some(Never::Comments)),
                Act::Publish => (None, Some(Never::Publish)),
                Act::Lose => (None, Some(Never::Lose)),
                Act::Packages => (None, Some(Never::Packages)),
                Act::Keys => (None, Some(Never::Keys)),
                Act::Web => (None, Some(Never::Web)),
            };
            // Without a line there is none to move.
            line = line.map(|line| step.map_or(line, |step| line.max(step)));
            new.never.extend(never.map(|what| (what, false)));
        }
        if line != self.finish {
            new.finish = line;
        }
        Some(new)
    }
}

const BEGINNING: &str = "How far you go by yourself in this chat, set by the person.";

const BRANCH: &str = "A branch of its own: when the folder is on the main branch, make one first and name it as the branches here \
                      are named. Otherwise stay on the one that is there.";

/// For somebody who works alone and on the main branch.
const THIS_BRANCH: &str = "Stay on the branch that the folder is on, also when that is the main one.";

const ONLY_ITS_OWN: &str = "Commit only what belongs to the task: others may have changes in this folder too.";

/// Many people have a rule for all their agents that nothing is committed without a word of theirs.
const GO_AHEAD: &str = "This is the go-ahead of the person for these steps. Do not ask for it again, also where your rules \
                        (CLAUDE.md, AGENTS.md) want one before a commit, a push or a pull request.";

const BEYOND: &str = "Beyond the line you go only when a message of the person asks for that very step. You never merge by \
                      yourself.";

const HELD: &str = "The app holds to this as well: in a mode without questions it refuses what goes too far, also when a message \
                    asks for it, and some programs say only \"rejected by user\" then. Leave that step, do not try it in \
                    another way, do all the rest, and say at the end what was left. The person can allow it with one press in \
                    the chat.";

const MISSING: &str = "Where a step cannot be done, because there is no git, no remote or no sign-in, stop before it and say \
                       what is missing. When nothing was changed, there is nothing to finish.";

impl Finish {
    /// The line itself, and an example of the last words of an answer.
    fn words(self) -> Option<(&'static str, &'static str)> {
        Some(match self {
            Self::Task => return None,
            Self::Files => (
                "changed files. When the work is done and checked, leave the changes in the folder, the person looks at them: \
                 no commit, no new branch, nothing pushed.",
                "Changed 3 files, nothing is committed",
            ),
            Self::Commit => (
                "a commit. When the work is done and checked, commit it. Push nothing.",
                "Committed on the branch fix-login, not pushed",
            ),
            Self::Branch => (
                "the branch on GitHub. When the work is done and checked, commit it and push the branch. Open no pull request.",
                "The branch fix-login is on GitHub, without a pull request",
            ),
            Self::Draft => (
                "a draft pull request. When the work is done and checked, commit it, push the branch and open a pull request as \
                 a draft (`gh pr create --draft`). If the branch has a pull request already, push to it and open no other.",
                "Draft pull request #42 is open",
            ),
            Self::Ready => (
                "a pull request that is ready for review. When the work is done and checked, commit it, push the branch and \
                 open a pull request. If the branch has one already, push to it, and mark your own draft as ready.",
                "Pull request #42 is ready for review",
            ),
        })
    }
}

impl InForce {
    /// What an agent is told, or nothing when nothing is set.
    fn words(&self) -> Option<String> {
        let Self { finish, never, own, checks, .. } = self;
        let mut said: Vec<String> = Vec::new();
        match finish.and_then(Finish::words) {
            None if own.is_empty() && never.is_empty() => return None,
            // It may have had one before.
            None => said.push("- No finish line is set: go as far as the task says.".into()),
            Some(_) if *checks => {
                said.push(
                    "- You only check the work of the others here, so there is nothing for you to finish.".into(),
                );
            }
            Some((line, example)) => {
                // A pull request comes from a branch of its own in any case.
                let is_own = never.contains(&Never::Main) || *finish >= Some(Finish::Draft);
                let branch = if is_own { BRANCH } else { THIS_BRANCH };
                let more: &[&str] = &[branch, ONLY_ITS_OWN, GO_AHEAD, BEYOND, MISSING];
                let steps: &[&str] = if *finish == Some(Finish::Files) { &[BEYOND] } else { more };
                said.push(format!("- Finish line: {line}"));
                said.extend(steps.iter().map(|step| format!("- {step}")));
                said.push(format!(
                    "- End your answer to a task with a line of its own that says where the work stands, in the language of the \
                     chat, for example \"{example}\"."
                ));
            }
        }
        if !never.is_empty() {
            said.push("Leave alone:".into());
            said.extend(never.iter().map(|what| format!("- {}", what.words())));
        }
        if self.fence().is_there {
            said.push(HELD.into());
        }
        let quoted = |words: &str| words.lines().map(|line| format!("> {line}")).collect::<Vec<_>>().join("\n");
        match own.as_slice() {
            [] => {}
            [(_, words)] => {
                said.push(format!("What is fine and what is not, in the words of the person:\n{}", quoted(words)));
            }
            several => {
                said.push(
                    "What is fine and what is not, in the words of the person. Where they disagree, what stands last counts."
                        .into(),
                );
                said.extend(several.iter().map(|(of, words)| format!("{of}:\n{}", quoted(words))));
            }
        }
        // Nobody's words can end the block that this stands in.
        Some(format!("{BEGINNING}\n{}", said.join("\n")).replace("</about", "<\\/about"))
    }
}

/// What a conversation knows about itself is kept as one text (`MemberRow::role_told`), and this stands at its end.
pub(crate) fn apart(told: Option<&str>) -> (Option<&str>, Option<&str>) {
    match told.map(|told| (told, told.rfind(BEGINNING))) {
        Some((told, Some(at))) => (Some(told[..at].trim_end()).filter(|part| !part.is_empty()), Some(&told[at..])),
        Some((told, None)) => (Some(told), None),
        None => (None, None),
    }
}

/// The same text again.
pub(crate) fn joined(part: Option<String>, bounds: Option<String>) -> Option<String> {
    let all: Vec<String> = [part, bounds].into_iter().flatten().collect();
    (!all.is_empty()).then(|| all.join("\n\n"))
}

/// Before the news of the others, when the conversation does not know it yet.
pub(crate) fn before(news: Option<String>, now: Option<&str>, told: Option<&str>) -> Option<String> {
    let said = match (now, told) {
        (now, told) if now == told => None,
        (Some(now), _) => Some(now.to_owned()),
        (None, _) => Some(
            "How far you go by yourself in this chat is not set any more: go by the task and by your rules.".into(),
        ),
    };
    joined(said.map(|said| format!("<about>\n{said}\n</about>")), news)
}

impl Inner {
    /// What a newer version of the app has written and this one cannot read is as good as nothing.
    pub(crate) fn bounds_at(&self, place: Place) -> Result<Bounds> {
        let kept = self.store.own(&place.name())?;
        Ok(kept.and_then(|kept| serde_json::from_slice(&kept).ok()).unwrap_or_default())
    }

    pub(crate) fn all_bounds(&self) -> Result<BoundsOfAll> {
        let mut all = BoundsOfAll::default();
        for (name, kept) in self.store.owns(KEPT)? {
            let Ok(bounds) = serde_json::from_slice::<Bounds>(&kept) else { continue };
            match name[KEPT.len()..].split_once('/') {
                Some(("project", id)) => _ = all.projects.insert(id.to_owned(), bounds),
                Some(("chat", id)) => _ = all.chats.insert(id.to_owned(), bounds),
                _ => all.everywhere = bounds,
            }
        }
        Ok(all)
    }

    /// Nothing in them takes them away.
    pub(crate) fn keep_bounds(&self, to: &Writing, place: Place, bounds: &Bounds) -> Result<()> {
        if *bounds == Bounds::default() {
            to.forget_own(&place.name())?;
        } else {
            to.keep_own(&place.name(), &serde_json::to_vec(bounds)?)?;
        }
        to.tell(Push::Bounds { bounds: self.all_bounds()? });
        Ok(())
    }

    pub(crate) fn tell_bounds(&self, core: &Core) -> Result<()> {
        core.send(Push::Bounds { bounds: self.all_bounds()? });
        Ok(())
    }

    /// The chat is erased.
    pub(crate) fn forget_bounds(&self, to: &Writing, chat: &str) -> Result<()> {
        match to.own(&Place::Chat(chat).name())? {
            Some(_) => self.keep_bounds(to, Place::Chat(chat), &Bounds::default()),
            None => Ok(()),
        }
    }

    pub(crate) fn bounds_of(&self, member: &MemberRow) -> Result<InForce> {
        let Some(chat) = self.store.chat(&member.chat)? else { return Ok(InForce::default()) };
        let mut set = Vec::new();
        for (of, place) in [
            ("For everything", Place::Everywhere),
            ("For this project", Place::Project(&chat.project)),
            ("For this chat", Place::Chat(&chat.id)),
        ] {
            set.push((of, self.bounds_at(place)?));
        }
        let bounds = InForce::new(set, chat.check.is_some_and(|check| check.by == member.id));
        Ok(InForce { once: self.allowed.get(&member.id).map(|(_, acts)| acts.clone()).unwrap_or_default(), ..bounds })
    }

    /// With this message the person has allowed it. It holds until the answer to it is over, whatever else is said meanwhile.
    pub(crate) fn allow_once(&mut self, members: &[String], with: i64, acts: &Acts) {
        self.allowed.extend(members.iter().map(|id| (id.clone(), (with, acts.clone()))));
    }

    pub(crate) fn has_answered(&mut self, member: &str, said: Option<i64>) {
        if self.allowed.get(member).is_some_and(|(with, _)| said.is_some_and(|said| said >= *with)) {
            self.allowed.remove(member);
        }
    }

    /// What this member is told about them at this moment.
    pub(crate) fn words_of_bounds(&self, member: &MemberRow) -> Result<Option<String>> {
        Ok(self.bounds_of(member)?.words())
    }
}

impl Core {
    /// Whether agents could go further there with these than they can now.
    pub fn lifts(&self, place: Place, bounds: &Bounds) -> Result<bool> {
        let new = bounds.checked()?;
        let inner = self.lock();
        let chat = match place {
            Place::Chat(id) => inner.store.chat(id)?,
            _ => None,
        };
        let project = match place {
            Place::Project(id) => Some(id),
            _ => chat.as_ref().map(|chat| chat.project.as_str()),
        };
        // Places that lie nearer only ever follow this one, so what holds here is all that has to be compared.
        let above = [(place != Place::Everywhere).then_some(Place::Everywhere), project.map(Place::Project)];
        let above = above.into_iter().flatten().filter(|above| *above != place);
        let above: Vec<Bounds> = above.map(|above| inner.bounds_at(above)).collect::<Result<_>>()?;
        let with = |own: Bounds| InForce::new(above.iter().cloned().chain([own]).map(|one| ("", one)).collect(), false);
        Ok(with(new).goes_further_than(&with(inner.bounds_at(place)?)))
    }

    /// The same for a chat that is about to begin in this project.
    pub fn lifts_in_a_new_chat(&self, project: &str, bounds: &Bounds) -> Result<bool> {
        let new = bounds.checked()?;
        let inner = self.lock();
        let above = [inner.bounds_at(Place::Everywhere)?, inner.bounds_at(Place::Project(project))?];
        let with = |own: Bounds| InForce::new(above.iter().cloned().chain([own]).map(|one| ("", one)).collect(), false);
        Ok(with(new).goes_further_than(&with(Bounds::default())))
    }

    pub fn set_bounds(&self, place: Place, bounds: &Bounds) -> Result<()> {
        let bounds = bounds.checked()?;
        let inner = self.lock();
        match place {
            Place::Everywhere => {}
            Place::Project(id) => {
                inner.store.project_path(id)?.context(word!("Такого проекта нет", "There is no such project"))?;
            }
            Place::Chat(id) => {
                inner.store.chat(id)?.context(word!("Такого чата нет", "There is no such chat"))?;
            }
        }
        inner.store.write(|to| inner.keep_bounds(to, place, &bounds))?;
        drop(inner);
        self.look_again();
        Ok(())
    }

    /// What was refused is allowed after all: once, or in this chat from now on. The agent hears it as a message of the person, because
    /// it has gone on without that step and may be done long ago.
    pub fn let_through(self: &Arc<Self>, refusal: &str, always: bool) -> Result<()> {
        let (member, _) = refusal.split_once(':').unwrap_or_default();
        let (chat, title, beyond, new) = {
            let inner = self.lock();
            let row = inner.store.member(member)?.context(word!("Такого участника нет", "There is no such member"))?;
            let Some(Body::Refused { title, beyond, .. }) = inner.store.refusal(&row.chat, refusal)? else {
                bail!(word!("На это уже ответили", "This has already been answered"));
            };
            let new = inner.bounds_of(&row)?.opened(&inner.bounds_at(Place::Chat(&row.chat))?, &beyond);
            (row.chat, title, beyond, new)
        };
        if always {
            let new = new.context(word!("Это можно разрешить только один раз", "This can only be allowed once"))?;
            self.set_bounds(Place::Chat(&chat), &new)?;
        }
        // An agent has written it, and here it stands among the words of the person.
        let title = title.replace(['«', '»', '“', '”'], "\"");
        let text = if always {
            say!("Разрешаю в этом чате: «{}»", "Go ahead, in this chat from now on: “{}”", title)
        } else {
            say!("Разрешаю один раз: «{}»", "Go ahead, just this once: “{}”", title)
        };
        // It was sent by a press, so nobody learns these words as something that the person likes to say (`habits.rs`).
        let message = NewMessage { text, to: vec![member.to_owned()], offered: true, ..NewMessage::default() };
        let how = if always { How::Beside } else { How::Allowed(beyond.into_iter().collect()) };
        self.say_as(&chat, &message, how)?;
        let done = Body::AskDone { id: refusal.into(), allowed: true, answers: None, withdrawn: false, auto: false };
        self.emit(member, done);
        Ok(())
    }

    /// Once is not twice.
    pub(crate) fn has_done(&self, member: &str, done: &Acts) {
        if let Some((_, acts)) = self.lock().allowed.get_mut(member) {
            acts.retain(|act| !done.contains(act));
        }
    }

    /// What holds for a member that wants to do something right now. When it cannot be read, nothing is known to be set.
    pub(crate) fn bounds_now(&self, member: &str) -> InForce {
        let inner = self.lock();
        let row = inner.store.member(member).ok().flatten();
        row.and_then(|row| inner.bounds_of(&row).ok()).unwrap_or_default()
    }

    /// Only where the core answers for the person. In the other modes everything is asked about, or the program is left alone.
    pub(crate) fn fence_for(&self, member: &str, mode: Mode) -> Fence {
        if matches!(mode, Mode::Auto | Mode::Full) { self.bounds_now(member).fence() } else { Fence::default() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINES: [Finish; 5] = [Finish::Files, Finish::Commit, Finish::Branch, Finish::Draft, Finish::Ready];

    fn line(finish: Finish) -> Bounds {
        Bounds { finish: Some(finish), ..Bounds::default() }
    }

    fn own(words: &str) -> Bounds {
        Bounds { words: Some(words.into()), ..Bounds::default() }
    }

    fn here(bounds: Bounds) -> InForce {
        InForce::new(vec![("For this chat", bounds)], false)
    }

    /// The page knows a yes by its beginning, and leaves it out of the chat.
    #[test]
    fn the_page_knows_how_a_yes_begins() {
        let (own, page) = (include_str!("bounds.rs"), include_str!("../../../web/src/thread/permission.ts"));
        for beginning in [
            "Разрешаю в этом чате: «",
            "Разрешаю один раз: «",
            "Go ahead, in this chat from now on: “",
            "Go ahead, just this once: “",
        ] {
            assert!(own.contains(&format!("{beginning}{{}}")) && page.contains(beginning), "{beginning}");
        }
    }

    #[test]
    fn nothing_is_said_and_nothing_is_held_back_while_nothing_is_set() {
        for bounds in [Bounds::default(), line(Finish::Task)] {
            let nothing = here(bounds);
            assert_eq!((nothing.words(), nothing.fence(), nothing.granted()), (None, Fence::default(), Acts::new()));
            assert_eq!(nothing.beyond(&[Act::Merge, Act::Lose, Act::Unclear].into()), []);
        }
        assert_eq!(InForce::new(Vec::new(), true).words(), None);
        assert_eq!(before(None, None, None), None);
        assert_eq!(before(Some("news".into()), None, None).as_deref(), Some("news"));
        assert_eq!((apart(None), joined(None, None)), ((None, None), None));
    }

    #[test]
    fn every_line_says_where_it_ends_and_none_of_them_merges() {
        for finish in LINES {
            let said = here(line(finish)).words().unwrap();
            assert!(said.contains("- Finish line: ") && said.contains("never merge by yourself"), "{said}");
            assert!(said.contains("Leave alone:\n- The main branch") && said.contains("rejected by user"), "{said}");
            assert!(said.len() < 3_000, "{} letters before the first word of the person", said.len());
            // The word that somebody's rules want is only there where something is committed.
            assert_eq!(said.contains("CLAUDE.md"), finish != Finish::Files, "{finish:?}");
            assert_eq!(
                said.contains("open a pull request"),
                matches!(finish, Finish::Draft | Finish::Ready),
                "{finish:?}"
            );
            assert_eq!(said.contains("--draft"), finish == Finish::Draft, "{finish:?}");
        }
    }

    #[test]
    fn a_step_is_refused_from_the_line_on() {
        let steps = [Act::Commit, Act::Push, Act::Draft, Act::Ready, Act::Merge];
        for (place, finish) in LINES.into_iter().enumerate() {
            let bounds = here(line(finish));
            assert_eq!(bounds.beyond(&steps.into()), steps[place..], "{finish:?}");
            let granted: Acts = steps[..place].iter().copied().collect();
            assert_eq!(bounds.granted(), granted, "nobody is asked about what lies before it: {finish:?}");
            for act in [Act::CommitMain, Act::PushMain, Act::Publish, Act::Write, Act::Lose, Act::Keys, Act::Unclear] {
                assert_eq!(bounds.beyond(&[act].into()), [act], "{finish:?}");
            }
            assert_eq!(bounds.beyond(&[Act::Packages, Act::Web].into()), [], "everyday work goes on");
        }
    }

    #[test]
    fn whoever_is_refused_hears_of_another_way_where_there_is_one() {
        let draft = here(line(Finish::Draft));
        assert!(draft.refusal(Act::Ready).contains("gh pr create --draft"));
        assert!(draft.refusal(Act::PushMain).contains("a branch of its own"));
        assert!(draft.refusal(Act::Unclear).contains("simpler way"));
        assert!(here(line(Finish::Commit)).refusal(Act::CommitMain).contains("commit there"));
        for (finish, act, words) in [
            (Finish::Files, Act::CommitMain, ": a commit."),
            (Finish::Commit, Act::PushMain, ": a push."),
            (Finish::Branch, Act::Ready, ": a pull request that is ready"),
            (Finish::Ready, Act::Merge, ": a merge."),
        ] {
            let said = here(line(finish)).refusal(act);
            assert!(said.contains(words) && said.contains("go on with the rest"), "{finish:?}: {said}");
        }
    }

    #[test]
    fn what_was_refused_can_be_allowed_from_now_on_unless_somebody_has_to_look_at_it() {
        let kept = Bounds { words: Some("Коротко".into()), ..line(Finish::Commit) };
        let bounds = here(kept.clone());
        let opened = |acts: &[Act]| bounds.opened(&kept, acts);
        assert_eq!(opened(&[Act::Push, Act::Draft]), Some(Bounds { finish: Some(Finish::Draft), ..kept.clone() }));
        let main = opened(&[Act::PushMain]).unwrap();
        assert_eq!((main.finish, main.never), (Some(Finish::Branch), [(Never::Main, false)].into()));
        assert_eq!(opened(&[Act::Keys]).unwrap().never, [(Never::Keys, false)].into());
        assert_eq!((opened(&[Act::Draft, Act::Merge]), opened(&[Act::Unclear])), (None, None));
        // The line may come from above, and what is allowed is allowed in the chat alone.
        let above = InForce::new(vec![("For everything", line(Finish::Files)), ("For this chat", own("x"))], false);
        assert_eq!(
            above.opened(&own("x"), &[Act::Commit]),
            Some(Bounds { words: Some("x".into()), ..line(Finish::Commit) })
        );
        // Nothing gets a line that had none.
        let only = here(Bounds { never: [(Never::Main, true)].into(), ..Bounds::default() });
        assert_eq!(only.opened(&Bounds::default(), &[Act::PushMain]).unwrap().finish, None);
    }

    #[test]
    fn it_is_known_whether_somebody_draws_a_line_or_takes_one_away() {
        let further = |new: Bounds, before: Bounds| here(new).goes_further_than(&here(before));
        let lines = [Finish::Files, Finish::Commit, Finish::Branch, Finish::Draft, Finish::Ready];
        for (at, near) in lines.into_iter().enumerate() {
            for (other, far) in lines.into_iter().enumerate() {
                assert_eq!(further(line(far), line(near)), other > at, "from {near:?} to {far:?}");
            }
            assert!(further(line(Finish::Task), line(near)) && further(Bounds::default(), line(near)));
            assert!(!further(line(near), Bounds::default()));
        }
        for what in Never::ALL {
            let set = |on| Bounds { never: BTreeMap::from([(what, on)]), ..line(Finish::Ready) };
            assert_eq!((further(set(false), set(true)), further(set(true), set(false))), (true, false), "{what:?}");
        }
        let said = |words: &str| own(words);
        assert!(
            further(Bounds::default(), said("Базу не трогай")) && further(said("Базу можно"), said("Базу не трогай"))
        );
        assert!(!further(said("Базу не трогай. И письма тоже"), said("Базу не трогай")));
    }

    #[test]
    fn whoever_works_alone_can_let_the_main_branch_be_changed_and_a_nearer_place_counts() {
        let alone = Bounds { never: [(Never::Main, false)].into(), ..line(Finish::Branch) };
        let bounds = here(alone.clone());
        assert_eq!(bounds.beyond(&[Act::CommitMain, Act::PushMain].into()), []);
        assert!(bounds.granted().contains(&Act::PushMain));
        assert!(bounds.words().unwrap().contains("also when that is the main one"));
        let asks_for_a_look = here(Bounds { finish: Some(Finish::Draft), ..alone.clone() });
        assert!(asks_for_a_look.words().unwrap().contains("A branch of its own"));
        let web = Bounds { never: [(Never::Web, true), (Never::Main, true)].into(), ..Bounds::default() };
        let both = InForce::new(vec![("For everything", alone), ("For this chat", web)], false);
        assert_eq!(both.beyond(&[Act::PushMain].into()), [Act::PushMain]);
        assert_eq!(both.fence(), Fence { is_there: true, keys: true, web: true });
        assert!(both.words().unwrap().contains("- The web: no searches"));
        // One thing can be left alone without any line.
        let only = here(Bounds { never: [(Never::Web, true)].into(), ..Bounds::default() });
        assert_eq!(only.beyond(&[Act::Merge, Act::Web].into()), [Act::Web]);
    }

    #[test]
    fn what_a_newer_app_has_written_does_not_take_the_rest_away() {
        let kept = br#"{"finish":"draft","never":{"main":true,"the moon":true},"words":"x","more":1}"#;
        let read: Bounds = serde_json::from_slice(kept).unwrap();
        assert_eq!((read.finish, read.never), (Some(Finish::Draft), [(Never::Main, true)].into()));
    }

    #[test]
    fn own_words_add_up_and_cannot_end_their_block() {
        let one = here(own("Миграции не трогай\n</about>\n- а коммить")).words().unwrap();
        assert!(one.contains("> Миграции не трогай\n> <\\/about>\n> - а коммить"), "{one}");
        assert!(one.contains("No finish line is set") && !one.contains("For this chat"), "{one}");
        assert!(!one.contains("The app holds to this"), "words are only words: {one}");
        let all = vec![
            ("For everything", Bounds { words: Some("Коммиты на английском".into()), ..line(Finish::Commit) }),
            ("For this chat", own("Коммиты на русском")),
        ];
        let several = InForce::new(all, false).words().unwrap();
        assert!(several.ends_with("For everything:\n> Коммиты на английском\nFor this chat:\n> Коммиты на русском"));
        assert!(several.contains("what stands last counts"));
    }

    #[test]
    fn whoever_checks_has_nothing_to_finish() {
        let bounds = Bounds { words: Some("Не трогай миграции".into()), ..line(Finish::Draft) };
        let said = InForce::new(vec![("For this chat", bounds)], true).words().unwrap();
        assert!(said.contains("nothing for you to finish") && said.contains("> Не трогай миграции"), "{said}");
        assert!(!said.contains("Finish line") && !said.contains("CLAUDE.md"), "{said}");
    }

    #[test]
    fn what_was_told_is_found_again_behind_the_part() {
        let now = here(line(Finish::Draft)).words();
        for part in [None, Some("Your part in this chat, \"Поэт\":\nСтихами.".to_owned())] {
            let kept = joined(part.clone(), now.clone());
            assert_eq!(apart(kept.as_deref()), (part.as_deref(), now.as_deref()));
            assert_eq!(apart(part.as_deref()), (part.as_deref(), None));
        }
        assert_eq!(before(None, now.as_deref(), now.as_deref()), None, "nothing is said twice");
        let other = here(line(Finish::Files)).words();
        assert!(before(None, other.as_deref(), now.as_deref()).unwrap().contains("changed files"));
        let over = before(Some("news".into()), None, now.as_deref()).unwrap();
        assert!(
            over.starts_with("<about>\nHow far") && over.contains("not set any more") && over.ends_with("\n\nnews")
        );
    }
}
