//! Names of another Mac in this one. Whatever is its own gets a mark in front, `~m3k9~c1` is the chat `c1` of the Mac `m3k9`, so
//! that a page can hold the chats of all of them side by side. What comes from there is looked at on the way: a name that is
//! none, or a number that no page can count with, is dropped with everything that hangs on it.

use anyhow::{Context as _, Result};
use gorynych_core::model::{Attachment, Body, Chat, ChatEvent, Live, LiveTool, Member};
use gorynych_core::word;
use jiff::Timestamp;
use serde_json::Value;

use crate::mac::{Named, Told};

const MARK: char = '~';
const LONGEST_NAME: usize = 100;
const LONGEST_TITLE: usize = 300;
/// More than that of one kind nobody looks at, and a page has to hold all of it.
pub const MOST_CHATS: usize = 1000;
const MOST: usize = 300;
/// Nobody talks with so many at once.
const MOST_MEMBERS: usize = 30;
const LONGEST_COMMAND: usize = 20_000;
/// A page counts exactly up to here.
const LAST_NUMBER: i64 = 1 << 53;

/// `~m3k9~c1`: the Mac, and what it calls it itself. `None` for something of our own.
pub fn split(id: &str) -> Option<(&str, &str)> {
    let (mac, id) = id.strip_prefix(MARK)?.split_once(MARK)?;
    is_a_name(id).then_some((mac, id))
}

/// Whether it begins like a name of another Mac, whatever comes behind that.
pub fn has_one(id: &str) -> bool {
    id.strip_prefix(MARK).is_some_and(|rest| rest.contains(MARK))
}

/// What may stand in an address that we put together.
fn is_a_name(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= LONGEST_NAME
        // A question of an agent has the name of its member before a colon.
        && id.bytes().all(|one| one.is_ascii_alphanumeric() || b"-_:".contains(&one))
}

fn shortened(words: &mut String, most: usize) {
    if let Some((end, _)) = words.char_indices().nth(most) {
        words.truncate(end);
    }
}

/// A moment as the page can read it. One that is still to come would hold its chat above all others for ever, so it is now.
fn moment(at: &mut String) -> Option<()> {
    let then: Timestamp = at.parse().ok()?;
    *at = format!("{:.3}", then.clamp(Timestamp::UNIX_EPOCH, Timestamp::now()));
    Some(())
}

/// Of one Mac.
#[derive(Clone, Debug, PartialEq)]
pub struct Mark(String);

impl Mark {
    pub fn of(mac: &str) -> Self {
        Self(format!("{MARK}{mac}{MARK}"))
    }

    fn put_on(&self, id: &mut String) -> Option<()> {
        is_a_name(id).then(|| id.insert_str(0, &self.0))
    }

    fn put_on_all(&self, ids: &mut Vec<String>) {
        ids.truncate(MOST);
        ids.retain_mut(|id| self.put_on(id).is_some());
    }

    pub fn on(&self, id: &str) -> Option<String> {
        let mut id = id.to_owned();
        self.put_on(&mut id).map(|()| id)
    }

    /// The name that the other one gave it. Something of ours or of a third Mac does not go there.
    pub fn off(&self, id: &str) -> Result<String> {
        let own = id.strip_prefix(&self.0).filter(|id| is_a_name(id));
        Ok(own.context(word!("Это лежит на другом Mac", "This is on another Mac"))?.to_owned())
    }

    fn member(&self, member: &mut Member) -> Option<()> {
        self.put_on(&mut member.id)?;
        self.put_on(&mut member.chat_id)?;
        // It leads to a subscription, and those of the other Mac are not here.
        member.account_id = format!("{}{}", self.0, member.provider.key());
        shortened(&mut member.account_name, LONGEST_TITLE);
        let works = member.works.iter_mut().flat_map(|works| [&mut works.model, &mut works.effort]);
        let said = [&mut member.model, &mut member.effort, &mut member.suggestion].into_iter().chain(works);
        said.flatten().for_each(|words| shortened(words, LONGEST_TITLE));
        member.role = member.role.take().and_then(|mut role| self.put_on(&mut role).map(|()| role));
        Some(())
    }

    fn files(&self, files: &mut Vec<Attachment>) {
        files.truncate(MOST);
        files.retain_mut(|file| {
            shortened(&mut file.name, LONGEST_TITLE);
            file.picture = file.picture.filter(gorynych_core::model::Extent::is_real);
            self.put_on(&mut file.id).is_some()
        });
    }

    pub fn chat(&self, mut chat: Chat) -> Option<Chat> {
        self.put_on(&mut chat.id)?;
        self.put_on(&mut chat.project_id)?;
        [&mut chat.created_at, &mut chat.updated_at].into_iter().try_for_each(moment)?;
        shortened(&mut chat.title, LONGEST_TITLE);
        if let Some(stands) = &mut chat.stands {
            shortened(stands, LONGEST_TITLE);
        }
        chat.members.truncate(MOST_MEMBERS);
        chat.members.retain_mut(|member| self.member(member).is_some());
        chat.former.truncate(MOST);
        chat.former.retain_mut(|former| {
            shortened(&mut former.account_name, LONGEST_TITLE);
            self.put_on(&mut former.id).is_some()
        });
        chat.check = chat.check.take().and_then(|mut check| self.put_on(&mut check.by).map(|()| check));
        chat.line.truncate(MOST);
        chat.line.retain_mut(|waiting| {
            self.put_on_all(&mut waiting.to);
            self.files(&mut waiting.files);
            moment(&mut waiting.at).and_then(|()| self.put_on(&mut waiting.id)).is_some()
        });
        if let Some(held) = &mut chat.held {
            self.put_on_all(&mut held.members);
            // This one is still to come.
            held.until = held.until.take().filter(|until| until.parse::<Timestamp>().is_ok());
        }
        // One goes back where it lives, and the names of its versions lead nowhere here.
        chat.versions.clear();
        chat.branch = None;
        Some(chat)
    }

    pub fn event(&self, mut event: ChatEvent) -> Option<ChatEvent> {
        if !(0..LAST_NUMBER).contains(&event.seq) {
            return None;
        }
        moment(&mut event.at)?;
        self.put_on(&mut event.chat_id)?;
        if let Some(member) = &mut event.member_id {
            self.put_on(member)?;
        }
        match &mut event.body {
            Body::User { to, files, .. } => {
                self.put_on_all(to);
                self.files(files);
            }
            Body::Relay { to, of, .. } => {
                self.put_on_all(to);
                self.put_on_all(of);
            }
            // The page asks for the answer under this name.
            Body::Ask { id, .. } | Body::AskDone { id, .. } | Body::Refused { id, .. } => self.put_on(id)?,
            Body::Moved { from, to } => {
                self.put_on(&mut from.project_id)?;
                self.put_on(&mut to.project_id)?;
            }
            // With it the files over there could be put back once more, and that is done where they lie.
            Body::Returned { moment, .. } => *moment = None,
            Body::Turn { works: Some(works), .. } => {
                [Some(&mut works.model), works.effort.as_mut()]
                    .into_iter()
                    .flatten()
                    .for_each(|words| shortened(words, LONGEST_TITLE));
            }
            Body::Answer { .. } | Body::Tool { .. } | Body::Read { .. } | Body::Turn { .. } | Body::Note { .. } => {}
        }
        Some(event)
    }

    /// In what is told of a file: who has made it.
    pub fn makers(&self, told: &mut Value) {
        match told {
            Value::Array(all) => all.iter_mut().for_each(|one| self.makers(one)),
            Value::Object(fields) => {
                for name in ["by", "memberId"] {
                    if let Some(Value::String(maker)) = fields.get_mut(name)
                        && self.put_on(maker).is_none()
                    {
                        fields.remove(name);
                    }
                }
                fields.values_mut().filter(|value| value.is_array()).for_each(|all| self.makers(all));
            }
            _ => {}
        }
    }

    fn live(&self, mut live: Live) -> Option<Live> {
        self.put_on(&mut live.chat_id)?;
        self.put_on(&mut live.member_id)?;
        Some(live)
    }

    fn named(&self, mut all: Vec<Named>) -> Vec<Named> {
        all.truncate(MOST);
        all.retain_mut(|one| {
            shortened(&mut one.name, LONGEST_TITLE);
            self.put_on(&mut one.id).is_some()
        });
        all
    }

    /// `None` for what makes no sense, or what a newer version says.
    pub fn told(&self, told: Told) -> Option<Told> {
        let both = |mut chat_id: String, mut member_id: String| {
            self.put_on(&mut chat_id)?;
            self.put_on(&mut member_id)?;
            Some((chat_id, member_id))
        };
        Some(match told {
            Told::Whole { projects, roles, chats, live, last_seq, anew } => {
                if !(0..LAST_NUMBER).contains(&last_seq) {
                    return None;
                }
                let chats = chats.into_iter().take(MOST_CHATS).filter_map(|chat| self.chat(chat)).collect();
                let live = live.into_iter().take(MOST).filter_map(|live| self.live(live)).collect();
                Told::Whole { projects: self.named(projects), roles: self.named(roles), chats, live, last_seq, anew }
            }
            Told::Projects { projects } => Told::Projects { projects: self.named(projects) },
            Told::Roles { roles } => Told::Roles { roles: self.named(roles) },
            Told::Chat { chat } => Told::Chat { chat: Box::new(self.chat(*chat)?) },
            Told::ChatGone { mut id } => {
                self.put_on(&mut id)?;
                Told::ChatGone { id }
            }
            Told::Event { event } => Told::Event { event: self.event(event)? },
            Told::Live { chat_id, member_id, block, at, text } => {
                let (chat_id, member_id) = both(chat_id, member_id)?;
                Told::Live { chat_id, member_id, block, at, text }
            }
            Told::LiveTool { chat_id, member_id, tool } => {
                let (chat_id, member_id) = both(chat_id, member_id)?;
                let tool = tool.map(|mut tool: LiveTool| {
                    let LiveTool { id, name, title, about, whole } = &mut tool;
                    [id, name, title].into_iter().chain(about).for_each(|words| shortened(words, LONGEST_TITLE));
                    whole.iter_mut().for_each(|words| shortened(words, LONGEST_COMMAND));
                    tool
                });
                Told::LiveTool { chat_id, member_id, tool }
            }
            Told::Unknown => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const DAY: &str = "2026-12-24T10:00:00.000Z";

    fn chat(change: impl FnOnce(&mut Value)) -> Option<Chat> {
        let mut chat = json!({ "id": "c", "projectId": "p", "title": "Вход", "createdAt": DAY, "updatedAt": DAY, "archived": false,
            "unread": true, "rev": 1, "check": { "by": "m", "rounds": 2 }, "held": { "by": "stopped", "members": ["m", "../m"] },
            "members": [{ "id": "m", "chatId": "c", "accountId": "codex/Работа", "provider": "codex", "accountName": "Работа",
                "mode": "auto", "state": "idle", "queued": 0, "role": "r" }],
            "line": [{ "id": "w", "text": "дальше", "to": ["m"], "at": DAY, "files": [{ "id": "f", "name": "a.png", "size": 1 }] }] });
        change(&mut chat);
        Mark::of("m3k9").chat(serde_json::from_value(chat).unwrap())
    }

    #[test]
    fn everything_of_another_mac_has_its_mark_and_loses_it_on_the_way_back() {
        let chat = chat(|_| {}).unwrap();
        assert_eq!((chat.id.as_str(), chat.project_id.as_str()), ("~m3k9~c", "~m3k9~p"));
        let member = &chat.members[0];
        assert_eq!(
            (member.id.as_str(), member.chat_id.as_str(), member.role.as_deref()),
            ("~m3k9~m", "~m3k9~c", Some("~m3k9~r"))
        );
        assert_eq!(member.account_id, "~m3k9~codex", "its subscriptions are not here");
        assert_eq!(
            (chat.check.unwrap().by, chat.held.unwrap().members),
            ("~m3k9~m".to_owned(), vec!["~m3k9~m".to_owned()])
        );
        let waiting = &chat.line[0];
        assert_eq!(
            (waiting.id.as_str(), waiting.to[0].as_str(), waiting.files[0].id.as_str()),
            ("~m3k9~w", "~m3k9~m", "~m3k9~f")
        );
        assert_eq!(split("~m3k9~c"), Some(("m3k9", "c")));
        assert_eq!(Mark::of("m3k9").off("~m3k9~c").unwrap(), "c");
        for other in ["c", "~zz~c", "~m3k9~../settings", "~m3k9~"] {
            assert!(Mark::of("m3k9").off(other).is_err(), "{other}");
        }
        assert_eq!((split("c"), split("~m3k9~a/b"), split("~m3k9")), (None, None, None));
        assert_eq!(split("~m3k9~m:q"), Some(("m3k9", "m:q")));
    }

    #[test]
    fn what_makes_no_sense_is_dropped_and_what_has_no_end_gets_one() {
        assert!(chat(|chat| chat["id"] = json!("../../settings")).is_none());
        assert!(chat(|chat| chat["projectId"] = json!("")).is_none());
        assert!(chat(|chat| chat["members"][0]["id"] = json!("a b")).unwrap().members.is_empty());
        assert_eq!(chat(|chat| chat["title"] = json!("я".repeat(9000))).unwrap().title.chars().count(), LONGEST_TITLE);
        // A page that is told of a day that there is not would break at it, and one in the year 2099 would always be the newest.
        for at in ["", "вчера", "2026-13-41T10:00:00Z", "9999999-01-01T00:00:00Z"] {
            assert!(chat(|chat| chat["updatedAt"] = json!(at)).is_none(), "{at}");
        }
        let later = chat(|chat| chat["updatedAt"] = json!("2099-01-01T00:00:00Z")).unwrap();
        assert!(later.updated_at.as_str() > DAY && later.updated_at.parse::<Timestamp>().unwrap() <= Timestamp::now());
        assert_eq!(chat(|chat| chat["held"]["until"] = json!("soon")).unwrap().held.unwrap().until, None);
        let mark = Mark::of("m");
        let event = |seq: i64, body: Value| {
            let event = json!({ "seq": seq, "chatId": "c", "memberId": "a", "at": DAY, "body": body });
            mark.event(serde_json::from_value(event).unwrap())
        };
        let ask = json!({ "kind": "ask", "id": "q", "tool": "Bash", "title": "ls", "detail": "" });
        assert!(matches!(event(1, ask).unwrap().body, Body::Ask { id, .. } if id == "~m~q"));
        let refused = json!({ "kind": "refused", "id": "q", "tool": "Bash", "title": "git push", "beyond": ["push"] });
        assert!(matches!(event(1, refused).unwrap().body, Body::Refused { id, .. } if id == "~m~q"));
        let spot = |project: &str| json!({ "projectId": project, "name": "Блог", "folder": "/x" });
        let moved = |to: &str| event(1, json!({ "kind": "moved", "from": spot("p"), "to": spot(to) }));
        assert!(matches!(moved("r").unwrap().body, Body::Moved { to, .. } if to.project_id == "~m~r"));
        assert!(moved("../r").is_none());
        let returned = json!({ "kind": "returned", "files": ["a.txt"], "moment": "m1" });
        assert!(
            matches!(event(1, returned).unwrap().body, Body::Returned { moment: None, files, .. } if files == ["a.txt"])
        );
        let answer = json!({ "kind": "answer", "text": "да" });
        assert!(event(LAST_NUMBER, answer.clone()).is_none() && event(-1, answer).is_none());
        let many = (0..5000).map(|n| Named { id: n.to_string(), name: "x".into() }).collect();
        let Some(Told::Projects { projects }) = mark.told(Told::Projects { projects: many }) else { panic!() };
        assert_eq!(projects.len(), MOST);
        assert_eq!(mark.told(Told::Unknown), None);
        let mut papers =
            json!({ "papers": [{ "path": "/a", "memberId": "a" }, { "path": "/b", "memberId": "../b" }], "by": "a" });
        mark.makers(&mut papers);
        assert_eq!(papers, json!({ "papers": [{ "path": "/a", "memberId": "~m~a" }, { "path": "/b" }], "by": "~m~a" }));
    }
}
