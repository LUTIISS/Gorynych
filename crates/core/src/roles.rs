//! Parts that members play. A part is a few sentences that a member is told once in its conversation, and again when they
//! change. Any program takes them that way, also in the middle of a chat.

use anyhow::{Context as _, Result, bail};
use uuid::Uuid;

use crate::core::Core;
use crate::model::{Mode, Push, Role};

/// What everybody begins with. The person changes them, throws them away and writes new ones.
pub const FIRST: [(&str, &str, Option<Mode>, &str); 4] = [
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

/// What stands before the message, and what the conversation has been told after it.
pub struct Part {
    pub words: Option<String>,
    pub told: Option<String>,
}

const PART: &str = "Your part in this chat";

/// `told`: what the conversation knows already. Nothing is said twice. `more` are folders beside the project.
pub fn part(role: Option<&Role>, more: &[String], told: Option<&str>) -> Part {
    let mut lines = Vec::new();
    if let Some(role) = role {
        lines.push(format!("{PART}, \"{}\", until you are told otherwise:\n{}", role.name, role.words));
    }
    if !more.is_empty() {
        let list: String = more.iter().map(|folder| format!("\n- {folder}")).collect();
        lines
            .push(format!("Folders beside this one belong to the project too, with notes and records of calls:{list}"));
    }
    let now = (!lines.is_empty()).then(|| lines.join("\n\n"));
    if now.as_deref() == told {
        return Part { words: None, told: now };
    }
    if role.is_none() && told.is_some_and(|told| told.starts_with(PART)) {
        lines.insert(0, "You have no special part in this chat any more.".into());
    }
    // Folders that are gone need no word.
    let words = (!lines.is_empty()).then(|| lines.join("\n\n").replace("</about", "<\\/about"));
    Part { words: words.map(|words| format!("<about>\n{words}\n</about>")), told: now }
}

impl Core {
    /// `id` of a known one changes it, otherwise a new one is made.
    pub fn keep_role(&self, id: Option<&str>, name: &str, words: &str, mode: Option<Mode>) -> Result<Role> {
        let (name, words) = (name.trim(), words.trim());
        if name.is_empty() || name.chars().count() > 40 {
            bail!("Назови роль, до 40 знаков");
        }
        if words.is_empty() || words.chars().count() > 8_000 {
            bail!("Опиши роль словами, до 8000 знаков");
        }
        let id = id.map_or_else(|| Uuid::new_v4().to_string(), str::to_owned);
        let role = Role { id, name: name.into(), words: words.into(), mode };
        let inner = self.lock();
        inner.store.keep_role(&role)?;
        self.send(Push::Roles { roles: inner.store.roles()? });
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
        inner.store.drop_role(id)?;
        self.send(Push::Roles { roles: inner.store.roles()? });
        for player in players {
            inner.push_chat_of(self, &player);
        }
        Ok(())
    }

    pub fn play_role(&self, member: &str, role: Option<&str>) -> Result<()> {
        let inner = self.lock();
        if let Some(role) = role {
            inner.store.role(role)?.context("Такой роли больше нет")?;
        }
        inner.store.set_role(member, role)?;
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
        let first = part(Some(&role), &[], None);
        let words = first.words.unwrap();
        assert!(words.starts_with("<about>\nYour part in this chat, \"Проверяющий\"") && words.ends_with("\n</about>"));
        assert_eq!(words.matches("</about>").count(), 1, "its words cannot end the block");
        let again = part(Some(&role), &[], first.told.as_deref());
        assert_eq!((again.words, &again.told), (None, &first.told));
        let other = Role { words: "Иначе".into(), ..role };
        assert!(part(Some(&other), &[], first.told.as_deref()).words.unwrap().contains("Иначе"));
        let over = part(None, &[], first.told.as_deref());
        assert!(over.words.unwrap().contains("no special part") && over.told.is_none());
        assert!(part(None, &[], None).words.is_none());
    }

    #[test]
    fn folders_beside_the_project_are_told_once() {
        let more = ["/Users/me/Obsidian/Сайт".to_owned()];
        let first = part(None, &more, None);
        assert!(first.words.unwrap().contains("- /Users/me/Obsidian/Сайт"));
        assert!(part(None, &more, first.told.as_deref()).words.is_none());
        assert!(part(None, &[], first.told.as_deref()).words.is_none(), "nothing is said about a folder that is gone");
    }
}
