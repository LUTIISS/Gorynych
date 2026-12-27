//! A desk for tests: a core of its own in a temporary folder, with programs that only pretend.

// Every test file is a program of its own and uses only a part of the desk.
#![allow(dead_code)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use gorynych_core::core::Said;
use gorynych_core::model::*;
use gorynych_core::{Core, Paths};
use tokio::sync::broadcast::Receiver;

pub struct Desk {
    pub core: Arc<Core>,
    pub project: String,
    pub folder: PathBuf,
    pub data: PathBuf,
    heard: Receiver<Arc<Push>>,
    _dir: tempfile::TempDir,
}

pub const PATIENCE: Duration = Duration::from_secs(15);

impl Desk {
    pub async fn new() -> Self {
        Self::with_patience(Duration::from_secs(600)).await
    }

    pub async fn with_patience(patience: Duration) -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        // Folders of people have names like this one.
        let folder = dir.path().canonicalize().unwrap().join("Мой проект");
        std::fs::create_dir(&folder).unwrap();
        let data = dir.path().join("data");
        let core = Core::open_with(&Paths::new(data.clone()), patience).unwrap();
        let data = data.canonicalize().unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        let heard = core.subscribe(None).unwrap().1;
        Self { core, project, folder, data, heard, _dir: dir }
    }

    /// The core dies without a word, and a new one starts on what is on the disk. Nobody can end one core alone in a program that
    /// has two of them, so the old one goes on with a folder that nobody looks into any more.
    pub fn restart(&mut self) {
        let [aside, copied] =
            ["before", "after"].map(|name| self.data.with_file_name(format!("{name}-{}", uuid::Uuid::new_v4())));
        std::fs::rename(&self.data, &aside).unwrap();
        // Beside its place, and there only when it is whole: the old one may open a table by its path in the middle of this.
        let copy = std::process::Command::new("/bin/cp").arg("-Rp").arg(&aside).arg(&copied).status().unwrap();
        assert!(copy.success());
        // Somebody is still writing into the tables, so they are copied by SQLite itself.
        let files = std::fs::read_dir(&copied).unwrap().flatten().map(|file| file.path());
        let tables: Vec<PathBuf> = files.filter(|path| path.to_string_lossy().contains(".db")).collect();
        tables.iter().for_each(|path| std::fs::remove_file(path).unwrap());
        for path in tables.iter().filter(|path| path.extension().is_some_and(|end| end == "db")) {
            let disk = rusqlite::Connection::open(aside.join(path.file_name().unwrap())).unwrap();
            disk.execute("VACUUM INTO ?", [path.to_str().unwrap()]).unwrap();
        }
        std::fs::rename(&copied, &self.data).unwrap();
        self.core = Core::open(&Paths::new(self.data.clone())).unwrap();
        self.heard = self.core.subscribe(None).unwrap().1;
    }

    /// A core on the disk as it is at this very moment: all that a Mac has left when its power goes.
    pub fn after_a_sudden_end(&self) -> Arc<Core> {
        let data = self.data.with_file_name("after");
        std::fs::create_dir(&data).unwrap();
        let disk = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        disk.execute("VACUUM INTO ?", [data.join("gorynych.db").to_str().unwrap()]).unwrap();
        Core::open(&Paths::new(data)).unwrap()
    }

    pub fn chat(&self, accounts: &[&str]) -> Chat {
        let members: Vec<NewMember> = accounts.iter().map(|id| member(id)).collect();
        self.core.create_chat(&self.project, &members, None).unwrap()
    }

    pub fn say(&self, chat: &Chat, text: &str) -> Said {
        let everyone: Vec<String> = chat.members.iter().map(|member| member.id.clone()).collect();
        self.core.say(&chat.id, text, &everyone).unwrap()
    }

    /// Something from before, as the app keeps it. Returns its number.
    pub fn happened(&self, chat: &Chat, at: &str, who: Option<&str>, body: Body) -> i64 {
        let db = rusqlite::Connection::open(self.data.join("gorynych.db")).unwrap();
        let body = serde_json::to_value(body).unwrap();
        db.execute(
            "INSERT INTO event(chat, member, at, kind, body) VALUES(?, ?, ?, ?, ?)",
            rusqlite::params![chat.id, who, at, body["kind"].as_str(), body.to_string()],
        )
        .unwrap();
        db.last_insert_rowid()
    }

    /// Where nobody is at work. Gives the number that it has in the chat.
    pub fn say_at_once(&self, chat: &Chat, text: &str) -> i64 {
        match self.say(chat, text) {
            Said::Seq(seq) => seq,
            Said::Waits(_) => panic!("somebody is still at work"),
        }
    }

    pub async fn until<T>(&mut self, what: &str, mut found: impl FnMut(&Push) -> Option<T>) -> T {
        let wait = async {
            loop {
                let push = self.heard.recv().await.expect("the core is gone");
                if let Some(found) = found(&push) {
                    return found;
                }
            }
        };
        tokio::time::timeout(PATIENCE, wait).await.unwrap_or_else(|_| panic!("waited too long for {what}"))
    }

    /// Its program is gone, and with the next message another one takes the conversation up. Only for a chat with one member.
    pub async fn falls(&mut self, chat: &Chat) {
        self.say(chat, "упади");
        assert_eq!(self.turns(&[&chat.members[0].id]).await[0].0, TurnStatus::Failed);
    }

    /// Waits until everybody named has finished, and says how each did.
    pub async fn turns(&mut self, members: &[&str]) -> Vec<(TurnStatus, Option<String>)> {
        let mut ends: Vec<Option<(TurnStatus, Option<String>)>> = vec![None; members.len()];
        self.until("the end of an answer", |push| {
            if let Push::Event {
                event: ChatEvent { member_id: Some(id), body: Body::Turn { status, problem, .. }, .. },
            } = push
                && let Some(place) = members.iter().position(|member| member == id)
            {
                ends[place] = Some((*status, problem.clone()));
            }
            ends.iter().all(Option::is_some).then_some(())
        })
        .await;
        ends.into_iter().map(Option::unwrap).collect()
    }

    pub async fn ask(&mut self) -> (String, Body) {
        self.until("an ask", |push| match push {
            Push::Event { event } => match &event.body {
                Body::Ask { id, .. } => Some((id.clone(), event.body.clone())),
                _ => None,
            },
            _ => None,
        })
        .await
    }

    /// Everything a member has said in a chat.
    pub fn said(&self, chat: &Chat, member: &str) -> Vec<String> {
        let events = self.core.events(&chat.id, None, 500).unwrap().0.into_iter();
        let of_member = events.filter(|event| event.member_id.as_deref() == Some(member));
        of_member.filter_map(|event| if let Body::Answer { text } = event.body { Some(text) } else { None }).collect()
    }

    pub fn state_of(&self, chat: &Chat, member: &str) -> MemberState {
        let chats = self.core.state().unwrap().chats;
        let chat = chats.into_iter().find(|found| found.id == chat.id).unwrap();
        chat.members.into_iter().find(|found| found.id == member).unwrap().state
    }
}

pub fn member(account: &str) -> NewMember {
    NewMember { account_id: account.into(), model: None, effort: None, mode: Mode::Program, role: None }
}
