//! All chats as files that can be read without us: Markdown, one for each chat, in folders by project, with the files that were
//! sent beside them. For whoever wants to leave, or only wants to be sure.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Result, ensure};
use jiff::Timestamp;
use jiff::tz::TimeZone;

use crate::core::Core;
use crate::model::{Attachment, Body, ChatEvent, TurnStatus};
use crate::store::ChatRow;
use crate::{say, word};

/// So many are read at a time.
const PART: usize = 500;
/// A name of a file, in letters. The system allows 255 bytes, and one of ours may need four.
const LONGEST_NAME: usize = 60;

/// A zip that goes with this.
pub struct Exported {
    pub file: PathBuf,
    _dir: tempfile::TempDir,
}

/// "2026-12-24 21:30" in the time of this Mac. It reads the same in every language.
fn moment(at: &str) -> String {
    let at = at.parse::<Timestamp>().map(|at| at.to_zoned_datetime(TimeZone::system()));
    at.map(|at| at.strftime("%Y-%m-%d %H:%M").to_string()).unwrap_or_default()
}

/// Without what a file system or the Finder takes for something else.
fn file_name(words: &str) -> String {
    let plain = |letter: char| if letter.is_control() || "/\\:".contains(letter) { ' ' } else { letter };
    let words = words.chars().map(plain).collect::<String>();
    let short: String = words.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(LONGEST_NAME).collect();
    let name = short.trim().trim_start_matches('.').to_owned();
    if name.is_empty() { word!("Без названия", "Untitled").into() } else { name }
}

/// The same name twice gets a number. A Mac does not tell capitals apart.
fn unlike_others(name: String, taken: &mut HashSet<String>) -> String {
    let mut own = name.clone();
    for number in 2.. {
        if taken.insert(own.to_lowercase()) {
            break;
        }
        own = format!("{name} {number}");
    }
    own
}

/// One event in words. `None`: it says nothing by itself, like the end of an answer.
fn told(event: &ChatEvent, names: &HashMap<String, String>, link: impl Fn(&Attachment) -> String) -> Option<String> {
    let name = |id: &String| names.get(id).cloned().unwrap_or_default();
    let who = event.member_id.as_ref().map(name).unwrap_or_default();
    let head = |who: &str| format!("### {who}, {}\n\n", moment(&event.at));
    Some(match &event.body {
        Body::User { text, to, files, repeated, .. } => {
            let to = to.iter().map(name).filter(|name| !name.is_empty()).collect::<Vec<_>>().join(", ");
            let me = if *repeated { word!("Я, по часам", "Me, by the clock") } else { word!("Я", "Me") };
            let files: String = files.iter().map(|file| format!("\n\n{}", link(file))).collect();
            let to = if to.is_empty() { String::new() } else { say!("_Кому: {to}_\n\n", "_To: {to}_\n\n") };
            format!("{}{to}{}{files}", head(me), text.trim())
        }
        Body::Relay { of, to, .. } => {
            let of = of.iter().map(name).collect::<Vec<_>>().join(", ");
            let to = to.iter().map(name).collect::<Vec<_>>().join(", ");
            say!(
                "_Горыныч передал работу дальше: {of}, теперь {to}_",
                "_Gorynych has passed the work on: {of}, now {to}_"
            )
        }
        Body::Answer { text } => format!("{}{}", head(&who), text.trim()),
        Body::Tool { name, title, failed, .. } => {
            let end = if *failed { word!(" (не вышло)", " (failed)") } else { "" };
            format!("- {name}: `{}`{end}", title.replace('`', "'"))
        }
        Body::Ask { tool, title, .. } => {
            let title = title.replace('`', "'");
            say!("- {who} спрашивает разрешение, {tool}: `{title}`", "- {who} asks for permission, {tool}: `{title}`")
        }
        Body::Refused { tool, title, .. } => {
            let title = title.replace('`', "'");
            say!(
                "- Границы остановили: {who}, {tool}: `{title}`",
                "- Stopped by the boundaries: {who}, {tool}: `{title}`"
            )
        }
        Body::Note { text } => format!("_{}_", text.trim()),
        Body::Moved { from, to } => {
            let (from, to) = (&from.name, &to.folder);
            say!("_Чат переехал из {from}, теперь он в {to}_", "_The chat has moved from {from}, now it is in {to}_")
        }
        Body::Turn { status: TurnStatus::Failed, problem } => {
            let problem = problem.as_deref().unwrap_or_default();
            say!("_{who}: ответ оборвался. {problem}_", "_{who}: the answer broke off. {problem}_")
        }
        Body::AskDone { .. } | Body::Turn { .. } | Body::Read { .. } => return None,
    })
}

impl Core {
    /// All of them, also those in the archive. What lies in the trash was thrown away.
    pub fn export_chats(&self) -> Result<Exported> {
        let dir = tempfile::tempdir()?;
        let title = word!("Чаты Горыныча", "Gorynych chats");
        let root = dir.path().join(title);
        std::fs::create_dir_all(&root)?;
        let chats = self.lock().store.chats()?.into_iter().filter(|chat| chat.deleted.is_none());
        let mut by_project: BTreeMap<String, Vec<ChatRow>> = BTreeMap::new();
        for chat in chats {
            by_project.entry(chat.project.clone()).or_default().push(chat);
        }
        let mut projects = HashSet::new();
        for (project, chats) in by_project {
            let path = self.lock().store.project_path(&project)?.unwrap_or_default();
            let name = Path::new(&path)
                .file_name()
                .map_or(word!("Без проекта", "Without a project").into(), |name| name.to_string_lossy());
            let folder = root.join(unlike_others(file_name(&name), &mut projects));
            std::fs::create_dir_all(&folder)?;
            let mut taken = HashSet::new();
            for chat in chats {
                let day = moment(&chat.updated).split(' ').next().unwrap_or_default().to_owned();
                let name = unlike_others(file_name(&format!("{day} {}", chat.title)), &mut taken);
                self.write_out(&chat, &path, &folder, &name)?;
            }
        }
        let file = dir.path().join("chats.zip");
        let mut pack = if cfg!(target_os = "macos") {
            // Names in Russian are read rightly everywhere only like this.
            let mut pack = Command::new("/usr/bin/ditto");
            pack.args(["-c", "-k", "--norsrc", "--keepParent"]).arg(&root).arg(&file);
            pack
        } else {
            let mut pack = Command::new("zip");
            pack.args(["-q", "-r"]).arg(&file).arg(title);
            pack
        };
        let said = pack.current_dir(dir.path()).output()?;
        ensure!(said.status.success(), "{}", String::from_utf8_lossy(&said.stderr).trim());
        Ok(Exported { file, _dir: dir })
    }

    /// One chat, a part after another: a long one need not lie in the memory as a whole.
    fn write_out(&self, chat: &ChatRow, project: &str, folder: &Path, name: &str) -> Result<()> {
        let names: Vec<(String, String)> = self.lock().names(&chat.id)?;
        let members = names.iter().map(|(_, name)| name.as_str()).collect::<Vec<_>>().join(", ");
        let names: HashMap<String, String> = names.into_iter().collect();
        let mut text = format!("# {}\n\n", chat.title.trim());
        let place = chat.folder.as_deref().unwrap_or(project);
        writeln!(text, "- {}: {place}", word!("Папка", "Folder"))?;
        writeln!(text, "- {}: {}", word!("Начат", "Begun"), moment(&chat.created))?;
        writeln!(text, "- {}: {}", word!("Последнее слово", "Last word"), moment(&chat.updated))?;
        writeln!(text, "- {}: {members}", word!("Кто отвечал", "Who answered"))?;
        let beside = format!("{} {name}", word!("Файлы", "Files"));
        let link = |file: &Attachment| {
            let from = self.paths_of(std::slice::from_ref(file)).into_iter().next();
            let own = file_name(&file.name);
            let there = folder.join(&beside);
            let is_there = from.is_some_and(|from| {
                std::fs::create_dir_all(&there).is_ok()
                    && std::fs::copy(from, there.join(format!("{} {own}", &file.id[..8]))).is_ok()
            });
            let sign = if file.picture.is_some() { "!" } else { "" };
            let way = format!("<{beside}/{} {own}>", file.id.get(..8).unwrap_or_default());
            if is_there { format!("{sign}[{own}]({way})") } else { format!("[{own}]") }
        };
        let mut before = i64::MAX;
        let mut parts: Vec<String> = Vec::new();
        loop {
            let events = self.lock().store.page(&chat.id, before, PART)?;
            let Some(first) = events.first() else { break };
            before = first.seq;
            let said = events.iter().filter_map(|event| told(event, &names, link)).collect::<Vec<_>>().join("\n\n");
            parts.push(said);
        }
        for part in parts.into_iter().rev().filter(|part| !part.is_empty()) {
            write!(text, "\n{part}\n")?;
        }
        std::fs::write(folder.join(format!("{name}.md")), text)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_becomes_a_name_that_every_system_takes() {
        assert_eq!(file_name("  Почини\nвход: a/b\\c  "), "Почини вход a b c");
        assert_eq!(file_name("..скрытый"), "скрытый");
        assert_eq!(file_name("\u{7}"), "Без названия");
        assert_eq!(file_name(&"ж".repeat(400)).chars().count(), LONGEST_NAME);
        let mut taken = HashSet::new();
        let names = ["Чат", "чат", "Чат"].map(|name| unlike_others(name.into(), &mut taken));
        assert_eq!(names, ["Чат", "чат 2", "Чат 3"]);
    }
}
