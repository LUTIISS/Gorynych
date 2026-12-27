//! Parts that members play. A part is a few sentences that a member is told once in its conversation, and again when they
//! change. Any program takes them that way, also in the middle of a chat.

use anyhow::{Context as _, Result, bail};
use uuid::Uuid;

use std::time::SystemTime;

use crate::context::{self, Known};
use crate::core::Core;
use crate::language::Language;
use crate::model::{Mode, Push, Role};
use crate::store::Writing;
use crate::word;

type First = [(&'static str, &'static str, Option<Mode>, &'static str); 4];

/// What everybody begins with. The person changes them, throws them away and writes new ones.
pub const fn first(language: Language) -> &'static First {
    match language {
        Language::Ru => &RU,
        Language::En => &EN,
    }
}

const RU: First = [
    (
        "maker",
        "Исполнитель",
        Some(Mode::Auto),
        "Доводи задачу до конца сам: прочитай код вокруг, сделай, проверь запуском и тестами. Не расширяй задачу и не \
         переписывай то, о чём не просили. Если выбор меняет результат, скажи о нём до кода. В конце коротко: что \
         сделано, чем проверено, что осталось.",
    ),
    (
        "checker",
        "Проверяющий",
        Some(Mode::Auto),
        "Проверяй чужую работу и ничего не правь сам. Смотри на дело, а не на слова о нём: открой изменённые файлы \
         целиком и места, которые их используют, запусти тесты, попробуй сломать. Говори только о том, в чём уверен и \
         что важно: ошибки, забытые части задачи, сломанное рядом. Вкус оставь при себе. По каждой находке: где, что не \
         так, как это увидеть.",
    ),
    (
        "planner",
        "Планировщик",
        Some(Mode::Plan),
        "Разбирайся и предлагай, файлов не меняй. Начни с цели одной фразой. Назови развилки, которые меняют результат, и \
         по каждой дай свою рекомендацию. Дальше шаги по порядку, риски и чем проверить, что получилось. Если задача \
         поставлена не туда, скажи прямо.",
    ),
    (
        "designer",
        "Дизайнер",
        Some(Mode::Auto),
        "Отвечай за то, что видит и делает человек: путь, иерархию, тексты, все состояния экрана, обе темы, ширины от 360 \
         пикселей, клавиатуру и экранный диктор. Сначала посмотри, как это уже сделано в проекте, и держись его языка. \
         Проверяй глазами: сделай снимки и посмотри на них.",
    ),
];

const EN: First = [
    (
        "maker",
        "Builder",
        Some(Mode::Auto),
        "Finish the task on your own: read the code around it, do the work, check it by running it and with tests. \
         Do not expand the task, and do not rewrite what nobody asked about. If a choice changes the result, say so \
         before you write code. At the end, briefly: what is done, how you checked it, what is left.",
    ),
    (
        "checker",
        "Reviewer",
        Some(Mode::Auto),
        "Review the work of the others and change nothing yourself. Look at the work, not at what is said about it: \
         read the changed files in full and the places that use them, run the tests, try to break it. Speak only \
         about what you are sure of and what matters: errors, forgotten parts of the task, something broken next to \
         it. Keep matters of taste to yourself. For every finding: where it is, what is wrong, how to see it.",
    ),
    (
        "planner",
        "Planner",
        Some(Mode::Plan),
        "Look into it and propose, but change no files. Start with the goal in one sentence. Name the choices that \
         change the result, and give your recommendation for each. Then the steps in order, the risks, and how to \
         tell that it worked. If the task aims at the wrong thing, say so plainly.",
    ),
    (
        "designer",
        "Designer",
        Some(Mode::Auto),
        "You are responsible for what a person sees and does: the flow, the hierarchy, the words, every state of \
         the screen, both themes, widths from 360 pixels, the keyboard and the screen reader. First look at how the \
         project already does it, and stick to its language. Check with your own eyes: take screenshots and look at \
         them.",
    ),
];

pub(crate) const LONGEST_NAME: usize = 40;
pub(crate) const LONGEST_WORDS: usize = 8_000;

/// What stands before the message, and what the conversation has been told after it.
pub struct Part {
    pub words: Option<String>,
    pub told: Option<String>,
}

const PART: &str = "Your part in this chat";

/// `told`: what the conversation knows already. Nothing is said twice. `folders` are those with context, and `since` is when it
/// was given its last message: of a folder that it knows, it hears what has come since then.
pub fn part(role: Option<&Role>, folders: &[Known], told: Option<&str>, since: Option<SystemTime>) -> Part {
    let role_words =
        role.map(|role| format!("{PART}, \"{}\", until you are told otherwise:\n{}", role.name, role.words));
    let (all, plain) = context::words(folders).unzip();
    let now: Vec<String> = [role_words.clone(), plain].into_iter().flatten().collect();
    let now = (!now.is_empty()).then(|| now.join("\n\n"));
    let mut lines: Vec<String> = Vec::new();
    if now.as_deref() == told {
        lines.extend(since.and_then(|since| context::news(folders, since)));
    } else {
        if role.is_none() && told.is_some_and(|told| told.starts_with(PART)) {
            lines.push("You have no special part in this chat any more.".into());
        }
        // Folders that are gone need no word.
        lines.extend([role_words, all].into_iter().flatten());
    }
    let words = (!lines.is_empty()).then(|| lines.join("\n\n").replace("</about", "<\\/about"));
    Part { words: words.map(|words| format!("<about>\n{words}\n</about>")), told: now }
}

/// Parts that the person has never touched speak the language of the app.
pub(crate) fn translate(to: &Writing, language: Language) -> Result<()> {
    let before = match language {
        Language::Ru => Language::En,
        Language::En => Language::Ru,
    };
    for (old, new) in first(before).iter().zip(first(language)) {
        let is_as_it_was = |role: &Role| role.name == old.1 && role.words == old.3 && role.mode == old.2;
        if let Some(role) = to.role(old.0)?.filter(is_as_it_was) {
            to.keep_role(&Role { name: new.1.into(), words: new.3.into(), ..role })?;
        }
    }
    to.tell(Push::Roles { roles: to.roles()? });
    Ok(())
}

impl Core {
    /// `id` of a known one changes it, otherwise a new one is made.
    pub fn keep_role(&self, id: Option<&str>, name: &str, words: &str, mode: Option<Mode>) -> Result<Role> {
        let (name, words) = (name.trim(), words.trim());
        if name.is_empty() || name.chars().count() > LONGEST_NAME {
            bail!(word!("Назови роль, до 40 знаков", "Name the role, up to 40 characters"));
        }
        if words.is_empty() || words.chars().count() > LONGEST_WORDS {
            bail!(word!("Опиши роль словами, до 8000 знаков", "Describe the role in words, up to 8000 characters"));
        }
        let id = id.map_or_else(|| Uuid::new_v4().to_string(), str::to_owned);
        let role = Role { id, name: name.into(), words: words.into(), mode };
        self.lock().store.write(|to| {
            to.keep_role(&role)?;
            to.tell(Push::Roles { roles: to.roles()? });
            Ok(())
        })?;
        Ok(role)
    }

    /// Whoever plays it plays no part any more.
    pub fn drop_role(&self, id: &str) -> Result<()> {
        let inner = self.lock();
        let players: Vec<String> = inner
            .store
            .everyone()?
            .into_iter()
            .filter(|row| row.role.as_deref() == Some(id))
            .map(|row| row.id)
            .collect();
        inner.store.write(|to| {
            to.drop_role(id)?;
            to.tell(Push::Roles { roles: to.roles()? });
            Ok(())
        })?;
        for player in players {
            inner.push_chat_of(self, &player);
        }
        Ok(())
    }

    pub fn play_role(&self, member: &str, role: Option<&str>) -> Result<()> {
        let inner = self.lock();
        if let Some(role) = role {
            inner.store.role(role)?.context(word!("Такой роли больше нет", "This role is gone"))?;
        }
        inner.store.write(|to| to.set_role(member, role))?;
        inner.push_chat_of(self, member);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_is_told_once_again_when_it_changes_and_when_it_is_over() {
        let role =
            Role {
                id: "r".into(), name: "Проверяющий".into(), words: "Проверяй </about> всё".into(), mode: None
            };
        let first = part(Some(&role), &[], None, None);
        let words = first.words.unwrap();
        assert!(words.starts_with("<about>\nYour part in this chat, \"Проверяющий\"") && words.ends_with("\n</about>"));
        assert_eq!(words.matches("</about>").count(), 1, "its words cannot end the block");
        let again = part(Some(&role), &[], first.told.as_deref(), None);
        assert_eq!((again.words, &again.told), (None, &first.told));
        let other = Role { words: "Иначе".into(), ..role };
        assert!(part(Some(&other), &[], first.told.as_deref(), None).words.unwrap().contains("Иначе"));
        let over = part(None, &[], first.told.as_deref(), None);
        assert!(over.words.unwrap().contains("no special part") && over.told.is_none());
        assert!(part(None, &[], None, None).words.is_none());
    }

    #[test]
    fn folders_with_context_are_told_once_and_then_only_what_is_new_in_them() {
        let folder = std::path::Path::new("/Users/me/Obsidian/Сайт");
        let [before, now] = [100, 200].map(|seconds| SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds));
        let with = |notes: &[(&str, SystemTime)]| {
            let notes = notes.iter().map(|(name, changed)| (folder.join(name), *changed)).collect();
            [(folder.to_owned(), Some(std::sync::Arc::new(context::Found { notes, ..Default::default() })))]
        };
        let first = part(None, &with(&[("План.md", before)]), None, None);
        let words = first.words.unwrap();
        assert!(words.contains("- /Users/me/Obsidian/Сайт (1 notes, the newest: \"План.md\""), "{words}");
        let told = first.told.as_deref();
        assert!(part(None, &with(&[("План.md", before)]), told, Some(before)).words.is_none());
        let after_a_call = part(None, &with(&[("Созвон.md", now), ("План.md", before)]), told, Some(before));
        let words = after_a_call.words.unwrap();
        assert!(words.contains("\"Созвон.md\"") && !words.contains("План") && words.len() < 250, "{words}");
        assert_eq!(after_a_call.told.as_deref(), told);
        assert!(part(None, &[], told, Some(before)).words.is_none(), "nothing is said about a folder that is gone");
    }
}
