//! All chats as files that can be read without us: Markdown, one for each chat, in folders by project, with the files that were
//! sent beside them. For whoever wants to leave, or only wants to be sure.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context as _, Result, ensure};
use jiff::Timestamp;
use jiff::tz::TimeZone;

use crate::core::Core;
use crate::model::{Answers, Attachment, Body, ChatEvent, MemberState, Question, TurnStatus};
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

/// A chat without any form, for the page that opens when the real one does not.
pub struct Plain {
    pub title: String,
    pub said: Vec<Said>,
    /// There is more before this one.
    pub before: Option<i64>,
    /// Whom the person has spoken to last, or everybody.
    pub to: Vec<String>,
    /// Who is at work, with the name.
    pub at_work: Vec<(String, String)>,
}

pub struct Said {
    pub at: String,
    /// `None` is the person.
    pub who: Option<String>,
    pub words: String,
    /// What was done, and how it went. Otherwise it is a message or an answer.
    pub is_small: bool,
    /// It is a question that somebody waits with, and it can be answered with a yes or a no.
    pub ask: Option<String>,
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

/// What an agent has done, with its own words about it before the fact.
fn done(title: &str, about: Option<&String>) -> String {
    about.map(|about| format!("{about}, ")).unwrap_or_default() + title
}

/// What has become of files that were to go back. `mark` stands around each name.
fn went_back(files: &[String], more: usize, stayed: &[String], is_undone: bool, mark: &str) -> String {
    let named = |files: &[String]| {
        files.iter().map(|file| format!("{mark}{}{mark}", file.replace('`', "'"))).collect::<Vec<_>>().join(", ")
    };
    let mut words = Vec::new();
    if !files.is_empty() {
        let more = if more > 0 { say!(" и ещё {more}", " and {more} more") } else { String::new() };
        let files = named(files) + &more;
        words.push(if is_undone {
            say!("Возврат отменён, снова как перед ним: {files}", "Undone, as before that again: {files}")
        } else {
            say!("Файлы вернулись к прежнему виду: {files}", "Files were put back to how they were: {files}")
        });
    }
    if !stayed.is_empty() {
        let files = named(stayed);
        words.push(say!("Не получилось вернуть: {files}", "Could not be put back: {files}"));
    }
    words.join(". ")
}

/// What was asked with buttons, in one line, and what was chosen.
fn asked(questions: &[Question]) -> String {
    questions.iter().map(|one| one.question.as_str()).collect::<Vec<_>>().join(" / ")
}

fn chosen(answers: &Answers) -> String {
    answers.values().map(|labels| labels.join(", ")).collect::<Vec<_>>().join(" / ")
}

fn in_words(event: &ChatEvent, name: impl Fn(&String) -> String, open: &HashSet<String>) -> Option<Said> {
    let mut ask = None;
    let (words, is_small) = match &event.body {
        Body::User { text, files, .. } => {
            let files = files.iter().map(|file| format!("[{}]", file.name));
            (
                std::iter::once(text.clone())
                    .chain(files)
                    .filter(|part| !part.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n"),
                false,
            )
        }
        Body::Answer { text } => (text.clone(), false),
        Body::Tool { name, title, about, failed, .. } => {
            let how = if *failed { word!(", не вышло", ", failed") } else { "" };
            (format!("{name}: {}{how}", done(title, about.as_ref())), true)
        }
        Body::Ask { id, tool, questions: Some(questions), .. } => {
            (format!("{tool}: {}", asked(questions)), !open.contains(id))
        }
        Body::AskDone { answers: Some(answers), .. } if !answers.is_empty() => {
            let chosen = chosen(answers);
            (say!("Ответ: {chosen}", "Answer: {chosen}"), true)
        }
        Body::Ask { id, tool, title, detail, questions, .. } => {
            ask = Some(id.clone()).filter(|id| questions.is_none() && open.contains(id));
            let more = if detail.trim() == title.trim() { String::new() } else { format!("\n{detail}") };
            (format!("{tool}: {title}{more}"), !open.contains(id))
        }
        Body::Refused { tool, title, .. } => {
            (say!("{tool}: {title}, остановлено границами", "{tool}: {title}, stopped by the boundaries"), true)
        }
        Body::Turn { problem: Some(problem), .. } => (problem.clone(), true),
        Body::Note { text } => (text.clone(), true),
        Body::Returned { files, more, stayed, undoes, .. } => {
            (went_back(files, *more, stayed, undoes.is_some(), ""), true)
        }
        Body::Moved { from, to } => {
            let (from, to) = (&from.name, &to.folder);
            (
                say!("Чат переехал из {from}, теперь он в {to}", "The chat has moved from {from}, now it is in {to}"),
                true,
            )
        }
        Body::Turn { .. } | Body::Relay { .. } | Body::AskDone { .. } | Body::Read { .. } => return None,
    };
    Some(Said { at: event.at.clone(), who: event.member_id.as_ref().map(name), words, is_small, ask })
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
        Body::Tool { name, title, about, failed, .. } => {
            let end = if *failed { word!(" (не вышло)", " (failed)") } else { "" };
            let fact = format!("`{}`", title.replace('`', "'"));
            format!("- {name}: {}{end}", done(&fact, about.as_ref()))
        }
        Body::Ask { questions: Some(questions), .. } => {
            let asked = asked(questions);
            say!("- {who} спрашивает: {asked}", "- {who} asks: {asked}")
        }
        Body::AskDone { answers: Some(answers), .. } if !answers.is_empty() => {
            let chosen = chosen(answers);
            say!("- Ответ: {chosen}", "- Answer: {chosen}")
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
        Body::Returned { files, more, stayed, undoes, .. } => {
            format!("_{}_", went_back(files, *more, stayed, undoes.is_some(), "`"))
        }
        Body::Turn { status: TurnStatus::Failed, problem, .. } => {
            let problem = problem.as_deref().unwrap_or_default();
            say!("_{who}: ответ оборвался. {problem}_", "_{who}: the answer broke off. {problem}_")
        }
        Body::AskDone { .. } | Body::Turn { .. } | Body::Read { .. } => return None,
    })
}

impl Core {
    /// The last of what was said, or what stands before an event.
    pub fn plain(&self, chat: &str, before: Option<i64>) -> Result<Plain> {
        let inner = self.lock();
        let known = inner.chat(chat)?;
        let names: HashMap<String, String> = inner.names(chat)?.into_iter().collect();
        let mut open = HashSet::new();
        for member in &known.members {
            open.extend(inner.store.open_asks(&member.id)?.into_iter().map(|ask| ask.id));
        }
        let events = inner.store.page(chat, before.unwrap_or(i64::MAX), PART)?;
        let to = inner.store.last_said(chat)?;
        drop(inner);
        let ids: Vec<String> = known.members.iter().map(|member| member.id.clone()).collect();
        let to: Vec<String> = ids.iter().filter(|id| to.is_empty() || to.contains(id)).cloned().collect();
        let at_work = known.members.iter().filter(|member| member.state != MemberState::Idle);
        let name = |id: &String| names.get(id).cloned().unwrap_or_default();
        Ok(Plain {
            title: known.title,
            before: events.first().map(|event| event.seq).filter(|_| events.len() == PART),
            said: events.iter().filter_map(|event| in_words(event, name, &open)).collect(),
            to: if to.is_empty() { ids } else { to },
            at_work: at_work.map(|member| (member.id.clone(), name(&member.id))).collect(),
        })
    }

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

    /// One chat with the files that were sent in it, in a folder beside it.
    fn write_out(&self, chat: &ChatRow, project: &str, folder: &Path, name: &str) -> Result<()> {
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
        std::fs::write(folder.join(format!("{name}.md")), self.markdown(chat, project, link)?)?;
        Ok(())
    }

    /// One chat alone, with a name for its file. Of files that were sent in it only the names are there.
    pub fn export_chat(&self, id: &str) -> Result<(String, String)> {
        let (chat, path) = {
            let inner = self.lock();
            let chat = inner.store.chat(id)?.context(word!("Такого чата нет", "There is no such chat"))?;
            let path = inner.store.project_path(&chat.project)?.unwrap_or_default();
            (chat, path)
        };
        let text = self.markdown(&chat, &path, |file| format!("[{}]", file.name))?;
        Ok((format!("{}.md", file_name(&chat.title)), text))
    }

    /// A part after another: a long one need not lie in the memory twice.
    fn markdown(&self, chat: &ChatRow, project: &str, link: impl Fn(&Attachment) -> String) -> Result<String> {
        let names: Vec<(String, String)> = self.lock().names(&chat.id)?;
        let members = names.iter().map(|(_, name)| name.as_str()).collect::<Vec<_>>().join(", ");
        let names: HashMap<String, String> = names.into_iter().collect();
        let mut text = format!("# {}\n\n", chat.title.trim());
        let place = chat.folder.as_deref().unwrap_or(project);
        writeln!(text, "- {}: {place}", word!("Папка", "Folder"))?;
        writeln!(text, "- {}: {}", word!("Начат", "Begun"), moment(&chat.created))?;
        writeln!(text, "- {}: {}", word!("Последнее слово", "Last word"), moment(&chat.updated))?;
        writeln!(text, "- {}: {members}", word!("Кто отвечал", "Who answered"))?;
        let mut before = i64::MAX;
        let mut parts: Vec<String> = Vec::new();
        loop {
            let events = self.lock().store.page(&chat.id, before, PART)?;
            let Some(first) = events.first() else { break };
            before = first.seq;
            let said = events.iter().filter_map(|event| told(event, &names, &link)).collect::<Vec<_>>().join("\n\n");
            parts.push(said);
        }
        for part in parts.into_iter().rev().filter(|part| !part.is_empty()) {
            write!(text, "\n{part}\n")?;
        }
        Ok(text)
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

    #[test]
    fn what_an_agent_says_of_its_command_and_what_was_chosen_is_not_lost() {
        let all = |body: Body| {
            let member_id = Some("c".to_owned());
            let event = ChatEvent { seq: 1, chat_id: "c".into(), member_id, at: "2026-12-25T10:00:00Z".into(), body };
            let plain = in_words(&event, |_| "Claude".into(), &HashSet::new()).map(|said| said.words);
            (told(&event, &HashMap::from([("c".into(), "Claude".into())]), |_| String::new()), plain)
        };
        let run = |about: Option<&str>| Body::Tool {
            id: "t".into(),
            name: "Команда".into(),
            title: "pnpm test".into(),
            about: about.map(str::to_owned),
            whole: None,
            detail: None,
            failed: true,
        };
        let both = |markdown: &str, plain: &str| (Some(markdown.to_owned()), Some(plain.to_owned()));
        assert_eq!(
            all(run(Some("Run the tests"))),
            both("- Команда: Run the tests, `pnpm test` (не вышло)", "Команда: Run the tests, pnpm test, не вышло")
        );
        assert_eq!(all(run(None)), both("- Команда: `pnpm test` (не вышло)", "Команда: pnpm test, не вышло"));

        let one = |id: &str, question: &str| {
            let (id, question) = (id.to_owned(), question.to_owned());
            Question { id, question, header: None, many: false, options: Vec::new() }
        };
        let ask = Body::Ask {
            id: "q".into(),
            tool: "Вопрос".into(),
            title: "Вопрос".into(),
            detail: String::new(),
            questions: Some(vec![one("0", "Какой цвет?"), one("1", "Что ещё?")]),
            always: None,
            beyond: Vec::new(),
            light: false,
        };
        assert_eq!(all(ask), both("- Claude спрашивает: Какой цвет? / Что ещё?", "Вопрос: Какой цвет? / Что ещё?"));
        let end = |answers: Option<Answers>| {
            all(Body::AskDone { id: "q".into(), allowed: true, answers, withdrawn: false, auto: false })
        };
        let answers = Answers::from([("0".into(), vec!["Синий".into()]), ("1".into(), vec!["А".into(), "Б".into()])]);
        assert_eq!(end(Some(answers)), both("- Ответ: Синий / А, Б", "Ответ: Синий / А, Б"));
        // Of a permission nothing is told but the action itself.
        assert_eq!((end(None), end(Some(Answers::new()))), ((None, None), (None, None)));
    }

    #[test]
    fn in_plain_words_stands_as_well_what_was_refused_and_where_the_chat_has_moved() {
        let said = |body: Body| {
            let event = ChatEvent {
                seq: 1,
                chat_id: "a".into(),
                member_id: Some("b".into()),
                at: "2026-12-25T15:17:00Z".into(),
                body,
            };
            in_words(&event, |_| "Claude".into(), &HashSet::new()).map(|said| (said.words, said.is_small))
        };
        let refused = Body::Refused {
            id: "c".into(),
            tool: "Команда".into(),
            title: "git push".into(),
            detail: None,
            beyond: Vec::new(),
        };
        assert_eq!(said(refused), Some(("Команда: git push, остановлено границами".into(), true)));
        let spot = |name: &str| crate::model::Spot {
            project_id: "d".into(),
            name: name.into(),
            folder: format!("/work/{name}"),
        };
        let moved = Body::Moved { from: spot("shop"), to: spot("site") };
        assert_eq!(said(moved), Some(("Чат переехал из shop, теперь он в /work/site".into(), true)));
        assert_eq!(said(Body::Read { of: 1, during: None }), None);
    }

    #[test]
    fn files_that_went_back_are_named_and_so_are_those_that_have_stayed() {
        let words = |files: &[&str], more, stayed: &[&str], is_undone| {
            let [files, stayed] =
                [files, stayed].map(|files| files.iter().map(|&file| file.to_owned()).collect::<Vec<_>>());
            went_back(&files, more, &stayed, is_undone, "`")
        };
        assert_eq!(words(&["a.ts", "b.ts"], 3, &[], false), "Файлы вернулись к прежнему виду: `a.ts`, `b.ts` и ещё 3");
        assert_eq!(words(&["a.ts"], 0, &[], true), "Возврат отменён, снова как перед ним: `a.ts`");
        assert_eq!(words(&[], 0, &["a.ts"], false), "Не получилось вернуть: `a.ts`");
        let both = "Файлы вернулись к прежнему виду: `a.ts`. Не получилось вернуть: `b.ts`";
        assert_eq!(words(&["a.ts"], 0, &["b.ts"], false), both);
    }
}
