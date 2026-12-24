//! Conversations of a terminal: the files of Claude Code in a home of our own.

// Not every test file that has them needs all of them.
#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use gorynych_core::model::*;
use gorynych_core::sessions::{OpenSession, Session};
use jiff::{SignedDuration, Timestamp};
use serde_json::{Value, json};

use crate::common::Desk;

/// Where the pretended programs keep what belongs to the account of this Mac.
pub fn stand_in_home(program: &str) -> PathBuf {
    let home = PathBuf::from(std::env::var_os("STAND_IN_HOME").unwrap()).join(program);
    std::fs::create_dir_all(&home).unwrap();
    home
}

/// How the stand-in names the copy of a conversation.
pub fn copy_of(id: &str) -> String {
    format!("c0b1e000{}", &id[8..])
}

/// In seconds since 1970.
pub fn change_at(file: &Path, moment: i64) {
    let moment = SystemTime::UNIX_EPOCH + Duration::from_secs(moment.unsigned_abs());
    std::fs::File::options().write(true).open(file).unwrap().set_modified(moment).unwrap();
}

impl Desk {
    pub fn claude(&self) -> PathBuf {
        self.data.join("home/.claude")
    }

    /// A conversation in a terminal, as Claude Code writes it down. The stand-in knows it too.
    pub fn talk(&self, id: &str, folder: &Path, words: &[(&str, &str)], more: &[Value]) {
        self.lay_down("2026-12-20T10:00:00Z".parse().unwrap(), id, folder, words, more);
    }

    /// The same so many days ago. The file was changed with the last word.
    pub fn talk_ago(&self, days: i64, id: &str, folder: &Path, words: &[(&str, &str)]) {
        let end = Timestamp::now().as_second() - days * 24 * 3600;
        let since = Timestamp::from_second(end - words.len() as i64).unwrap();
        change_at(&self.lay_down(since, id, folder, words, &[]), end);
    }

    /// A word every second since this moment.
    fn lay_down(&self, since: Timestamp, id: &str, folder: &Path, words: &[(&str, &str)], more: &[Value]) -> PathBuf {
        let mut lines = Vec::new();
        let mut parent = Value::Null;
        for (n, (who, text)) in words.iter().enumerate() {
            let at = (since + SignedDuration::from_secs(n as i64)).to_string();
            let own = format!("{id}-{n}");
            let content = if *who == "assistant" { json!([{"type":"text","text":text}]) } else { json!(text) };
            lines.push(json!({"type":who,"uuid":own,"parentUuid":parent,"isSidechain":false,"timestamp":at,"cwd":folder,"entrypoint":"cli",
                "sessionId":id,"message":{"role":who,"content":content}}));
            parent = json!(own);
        }
        lines.extend(more.iter().cloned());
        let drawer = self.claude().join("projects/-some-folder");
        std::fs::create_dir_all(&drawer).unwrap();
        let text = lines.iter().map(|line| line.to_string() + "\n").collect::<String>();
        let file = drawer.join(format!("{id}.jsonl"));
        std::fs::write(&file, text).unwrap();
        std::fs::write(stand_in_home("claude").join(format!("talk-{id}")), "x\nx\n").unwrap();
        file
    }

    /// The conversation goes on in the terminal.
    pub fn talk_on(&self, id: &str, hour: usize, words: &[(&str, &str)]) {
        self.add(id, "cli", &format!("2026-12-20T{hour}:00:00Z"), words);
    }

    /// The same at this moment.
    pub fn talk_now(&self, id: &str, words: &[(&str, &str)]) {
        self.add(id, "cli", &Timestamp::now().to_string(), words);
    }

    /// What Claude Code writes down when somebody speaks from here.
    pub fn talk_here(&self, id: &str, words: &[(&str, &str)]) {
        self.add(id, "sdk-cli", &Timestamp::now().to_string(), words);
    }

    /// All at one moment: only their order counts.
    fn add(&self, id: &str, entrypoint: &str, at: &str, words: &[(&str, &str)]) {
        let file = self.claude().join(format!("projects/-some-folder/{id}.jsonl"));
        let mut lines = std::fs::read_to_string(&file).unwrap();
        for (who, text) in words {
            let last: Value = serde_json::from_str(lines.lines().last().unwrap()).unwrap();
            let content = if *who == "assistant" { json!([{"type":"text","text":text}]) } else { json!(text) };
            let line = json!({"type":who,"uuid":format!("{id}-{}", lines.lines().count()),"parentUuid":last["uuid"],"isSidechain":false,
                "timestamp":at,"entrypoint":entrypoint,"sessionId":id,"message":{"role":who,"content":content}});
            lines.push_str(&(line.to_string() + "\n"));
        }
        std::fs::write(file, lines).unwrap();
    }

    /// The note of a running program. `None`: it has ended.
    pub fn open_there(&self, id: &str, status: Option<&str>) {
        let notes = self.claude().join("sessions");
        std::fs::create_dir_all(&notes).unwrap();
        let note = notes.join(format!("{id}.json"));
        let Some(status) = status else { return std::fs::remove_file(note).unwrap() };
        let said =
            json!({"pid":std::process::id(),"sessionId":id,"kind":"interactive","entrypoint":"cli","status":status});
        std::fs::write(note, said.to_string()).unwrap();
    }

    /// The answer of a program here. An end that has come with words from a terminal is not its end.
    pub async fn hears(&mut self, member: &str, part: &str) -> String {
        let said = self.until("an answer from here", |push| match push {
            Push::Event { event: ChatEvent { member_id: Some(id), body: Body::Answer { text }, .. } }
                if id == member && text.contains(part) =>
            {
                Some(text.clone())
            }
            _ => None,
        });
        let said = said.await;
        self.turns(&[member]).await;
        said
    }

    /// Without what other tests have laid down for the programs that they all share.
    pub async fn listed(&self) -> Vec<Session> {
        let around = self.folder.parent().unwrap();
        let all = self.core.sessions(None).await.unwrap().sessions;
        all.into_iter().filter(|session| Path::new(&session.folder).starts_with(around)).collect()
    }

    pub fn shown(&self, chat: &Chat) -> Vec<String> {
        let (events, _) = self.core.events(&chat.id, None, 100).unwrap();
        let shown = |event: ChatEvent| match event.body {
            Body::User { text, .. } => format!("я: {text}"),
            Body::Answer { text } => format!("он: {text}"),
            Body::Tool { name, title, .. } => format!("{name}: {title}"),
            Body::Turn { status, .. } => format!("{status:?}"),
            other => format!("{other:?}"),
        };
        events.into_iter().map(shown).collect()
    }
}

pub fn open(session: &Session, members: Vec<NewMember>) -> OpenSession {
    let Session { provider, account_id, id, .. } = session.clone();
    OpenSession { provider, account_id, id, members, mode: None, key: None }
}
