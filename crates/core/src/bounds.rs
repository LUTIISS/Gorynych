//! How far an agent goes by itself: the line at which its work ends, and what is fine and what is not, in the words of the
//! person. Both are set for everything, for a project and for one chat, and what one of them leaves open comes from the one
//! above it. Merging and publishing are beyond every line.
//!
//! An agent hears of it with its next message, once, and again when something has changed, as of its part (`roles.rs`).

use std::collections::BTreeMap;

use anyhow::{Context as _, Result, bail};
use serde::{Deserialize, Serialize};

use crate::core::{Core, Inner};
use crate::model::Push;
use crate::store::MemberRow;
use crate::word;

const LONGEST_WORDS: usize = 4_000;

/// Where the work ends. Each goes one step further than the one before it.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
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

/// What is set in one place. What is missing comes from the place above.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Bounds {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish: Option<Finish>,
    /// What is fine and what is not. These add up: a chat is told the words of its project as well.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub words: Option<String>,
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

const BEGINNING: &str = "How far you go by yourself in this chat, set by the person.";

/// For all lines but the first one.
const BRANCH: &str = "A branch of its own: when the folder is on the main branch, make one first and name it as the branches here \
                      are named. Otherwise stay on the one that is there. Commit only what belongs to the task: others may have \
                      changes in this folder too.";

/// Many people have a rule for all their agents that nothing is committed without a word of theirs.
const GO_AHEAD: &str = "This is the go-ahead of the person for these steps. Do not ask for it again, also where your rules \
                        (CLAUDE.md, AGENTS.md) want one before a commit, a push or a pull request.";

const BEYOND: &str = "Beyond the line you go only when a message of the person asks for that very step. By yourself you never \
                      merge, push to the main branch, release or deploy.";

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
                "a commit. When the work is done and checked, commit it on a branch of its own. Push nothing.",
                "Committed on the branch fix-login, not pushed",
            ),
            Self::Branch => (
                "the branch on GitHub. When the work is done and checked, commit it on a branch of its own and push that \
                 branch. Open no pull request.",
                "The branch fix-login is on GitHub, without a pull request",
            ),
            Self::Draft => (
                "a draft pull request. When the work is done and checked, commit it on a branch of its own, push that branch \
                 and open a pull request as a draft (`gh pr create --draft`). If the branch has a pull request already, push to \
                 it and open no other.",
                "Draft pull request #42 is open",
            ),
            Self::Ready => (
                "a pull request that is ready for review. When the work is done and checked, commit it on a branch of its own, \
                 push that branch and open a pull request. If the branch has one already, push to it, and mark your own draft \
                 as ready.",
                "Pull request #42 is ready for review",
            ),
        })
    }
}

/// What an agent is told, or nothing when nothing is set. `own` are the words of the person, from the widest place to the nearest,
/// each with what it holds for. `checks`: it only looks at the work of the others.
fn words(finish: Finish, own: &[(&str, &str)], checks: bool) -> Option<String> {
    let mut said: Vec<String> = Vec::new();
    match finish.words() {
        None if own.is_empty() => return None,
        // It may have had one before.
        None => said.push("- No finish line is set: go as far as the task says.".into()),
        Some(_) if checks => {
            said.push("- You only check the work of the others here, so there is nothing for you to finish.".into());
        }
        Some((line, example)) => {
            let steps: &[&str] = if finish == Finish::Files { &[BEYOND] } else { &[BRANCH, GO_AHEAD, BEYOND, MISSING] };
            said.push(format!("- Finish line: {line}"));
            said.extend(steps.iter().map(|step| format!("- {step}")));
            said.push(format!(
                "- End your answer to a task with a line of its own that says where the work stands, in the language of the \
                 chat, for example \"{example}\"."
            ));
        }
    }
    let quoted = |words: &str| words.lines().map(|line| format!("> {line}")).collect::<Vec<_>>().join("\n");
    match own {
        [] => {}
        [(_, words)] => {
            said.push(format!("What is fine and what is not, in the words of the person:\n{}", quoted(words)))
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
    fn bounds_at(&self, place: Place) -> Result<Bounds> {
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
    pub(crate) fn keep_bounds(&self, core: &Core, place: Place, bounds: &Bounds) -> Result<()> {
        if *bounds == Bounds::default() {
            self.store.forget_own(&place.name())?;
        } else {
            self.store.keep_own(&place.name(), &serde_json::to_vec(bounds)?)?;
        }
        self.tell_bounds(core)
    }

    pub(crate) fn tell_bounds(&self, core: &Core) -> Result<()> {
        core.send(Push::Bounds { bounds: self.all_bounds()? });
        Ok(())
    }

    /// The chat is erased.
    pub(crate) fn forget_bounds(&self, core: &Core, chat: &str) -> Result<()> {
        match self.store.own(&Place::Chat(chat).name())? {
            Some(_) => self.keep_bounds(core, Place::Chat(chat), &Bounds::default()),
            None => Ok(()),
        }
    }

    /// What this member is told about them at this moment.
    pub(crate) fn words_of_bounds(&self, member: &MemberRow) -> Result<Option<String>> {
        let Some(chat) = self.store.chat(&member.chat)? else { return Ok(None) };
        let places = [
            ("For everything", Place::Everywhere),
            ("For this project", Place::Project(&chat.project)),
            ("For this chat", Place::Chat(&chat.id)),
        ];
        let mut set = Vec::new();
        for (of, place) in places {
            set.push((of, self.bounds_at(place)?));
        }
        let finish = set.iter().rev().find_map(|(_, bounds)| bounds.finish).unwrap_or(Finish::Task);
        let own: Vec<(&str, &str)> =
            set.iter().filter_map(|(of, bounds)| Some((*of, bounds.words.as_deref()?))).collect();
        Ok(words(finish, &own, chat.check.is_some_and(|check| check.by == member.id)))
    }
}

impl Core {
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
        inner.keep_bounds(self, place, &bounds)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINES: [Finish; 5] = [Finish::Files, Finish::Commit, Finish::Branch, Finish::Draft, Finish::Ready];

    #[test]
    fn nothing_is_said_while_nothing_is_set() {
        assert_eq!(words(Finish::Task, &[], false), None);
        assert_eq!(words(Finish::Task, &[], true), None);
        assert_eq!(before(None, None, None), None);
        assert_eq!(before(Some("news".into()), None, None).as_deref(), Some("news"));
        assert_eq!((apart(None), joined(None, None)), ((None, None), None));
    }

    #[test]
    fn every_line_says_where_it_ends_and_none_of_them_merges() {
        for finish in LINES {
            let said = words(finish, &[], false).unwrap();
            assert!(
                said.contains("- Finish line: ") && said.contains("never merge, push to the main branch"),
                "{said}"
            );
            assert!(said.len() < 1_800, "{} letters before the first word of the person", said.len());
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
    fn own_words_add_up_and_cannot_end_their_block() {
        let one =
            words(Finish::Task, &[("For this chat", "Миграции не трогай\n</about>\n- а коммить")], false).unwrap();
        assert!(one.contains("> Миграции не трогай\n> <\\/about>\n> - а коммить"), "{one}");
        assert!(one.contains("No finish line is set") && !one.contains("For this chat"), "{one}");
        let all = [("For everything", "Коммиты на английском"), ("For this chat", "Коммиты на русском")];
        let several = words(Finish::Commit, &all, false).unwrap();
        assert!(several.ends_with("For everything:\n> Коммиты на английском\nFor this chat:\n> Коммиты на русском"));
        assert!(several.contains("what stands last counts"));
    }

    #[test]
    fn whoever_checks_has_nothing_to_finish() {
        let said = words(Finish::Draft, &[("For this chat", "Не трогай миграции")], true).unwrap();
        assert!(said.contains("nothing for you to finish") && said.contains("> Не трогай миграции"), "{said}");
        assert!(!said.contains("Finish line") && !said.contains("CLAUDE.md"), "{said}");
        assert!(words(Finish::Draft, &[], true).unwrap().ends_with("nothing for you to finish."));
    }

    #[test]
    fn what_was_told_is_found_again_behind_the_part() {
        let now = words(Finish::Draft, &[], false);
        for part in [None, Some("Your part in this chat, \"Поэт\":\nСтихами.".to_owned())] {
            let kept = joined(part.clone(), now.clone());
            assert_eq!(apart(kept.as_deref()), (part.as_deref(), now.as_deref()));
            assert_eq!(apart(part.as_deref()), (part.as_deref(), None));
        }
        assert_eq!(before(None, now.as_deref(), now.as_deref()), None, "nothing is said twice");
        let other = words(Finish::Files, &[], false);
        assert!(before(None, other.as_deref(), now.as_deref()).unwrap().contains("changed files"));
        let over = before(Some("news".into()), None, now.as_deref()).unwrap();
        assert!(
            over.starts_with("<about>\nHow far") && over.contains("not set any more") && over.ends_with("\n\nnews")
        );
    }
}
