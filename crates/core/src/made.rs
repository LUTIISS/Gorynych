//! The files of a chat: what agents have made or changed there, what they were given, and what they have looked into. Programs say of an
//! edit which file it was, but a deck comes out of a script, and nobody says so. What can be known of it is when the file has
//! changed: an agent speaks of it, and it has changed since the person asked.

use std::collections::HashMap;
use std::fs::Metadata;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::Result;
use jiff::Timestamp;
use serde::Serialize;

use crate::core::Core;
use crate::kinds::{self, Kind};
use crate::model::{Body, ChatEvent};
use crate::papers::{Paper, Reach, WRITES, moment, places};

/// A file that agents have made or changed in a chat, that they were given there, or have looked into.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    pub path: String,
    pub name: String,
    pub kind: Kind,
    pub size: u64,
    pub changed: String,
    pub how: How,
    /// The last time.
    pub at: String,
    /// Who it was. Without it the person has given it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub member_id: Option<String>,
    /// Everybody who has looked into it, the first one first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub used_by: Vec<String>,
    /// The person has given it, whatever has become of it since.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub given: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum How {
    Made,
    Changed,
    Given,
    /// It was there, and an agent has only looked into it.
    Used,
}

#[derive(Clone)]
struct Last {
    seq: i64,
    at: String,
    how: How,
    member: Option<String>,
    used: Vec<String>,
    given: bool,
}

/// What is known of one chat so far. Only what has come since is read again.
#[derive(Clone, Default)]
pub(crate) struct Shelf {
    files: HashMap<PathBuf, Last>,
    read: i64,
    /// When somebody has last asked for something.
    asked: Option<Timestamp>,
}

/// Who has made a file, as far as it is known.
#[derive(Clone)]
pub(crate) struct Maker {
    /// When the file was written, and how much of the chat was read by then.
    written: i64,
    read: i64,
    member: Option<String>,
    /// Somebody has spoken of it since, and nobody can come before them any more.
    is_sure: bool,
}

/// Nobody goes through more than this.
const MOST: usize = 500;
/// Of what was only looked into. An agent may go through a whole repository, and that must not hide what was given and made.
const MOST_USED: usize = 300;
/// So many events are looked through in one go.
const TOGETHER: usize = 200;
/// In milliseconds. A file is written and then spoken of, and the two clocks may differ by a little.
const SLACK: i64 = 2000;

fn millisecond(at: &str) -> Option<i64> {
    at.parse::<Timestamp>().ok().map(|at| at.as_millisecond())
}

fn written_at(about: &Metadata) -> Option<i64> {
    let at = about.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    i64::try_from(at.as_millis()).ok()
}

fn born_at(about: &Metadata) -> Option<i64> {
    let at = about.created().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    i64::try_from(at.as_millis()).ok()
}

/// What an agent has done to a file, going by what is said of it and by when it has changed. `None`: it was only spoken of.
fn done(event: &ChatEvent, paper: &Paper, asked: Option<Timestamp>, is_given: bool) -> Option<How> {
    if let Body::Tool { name, title, failed, .. } = &event.body
        && WRITES.contains(&name.as_str())
        && title.contains(&paper.said)
    {
        let is_new = [WRITES[1], WRITES[3]].contains(&name.as_str());
        return (!failed).then_some(if is_new { How::Made } else { How::Changed });
    }
    let about = std::fs::metadata(&paper.path).ok()?;
    let asked = asked?.as_millisecond();
    // What the person gives they have often saved or dropped only a moment before. It was there when they asked.
    let since = if is_given { asked + 1 } else { asked - SLACK };
    if about.is_dir() || written_at(&about)? < since {
        return None;
    }
    Some(if born_at(&about).is_some_and(|born| born >= since) { How::Made } else { How::Changed })
}

impl Shelf {
    fn take(&mut self, event: &ChatEvent, papers: &[Paper], data: &Path) {
        if let Body::User { files, .. } = &event.body {
            for file in files {
                let path = data.join("files").join(&file.id).join(&file.name);
                self.give(path, event);
            }
        }
        for paper in papers.iter().filter(|paper| paper.but.is_none()) {
            let path = PathBuf::from(&paper.path);
            let Some(member) = &event.member_id else {
                if !path.is_dir() {
                    self.give(path, event);
                }
                continue;
            };
            let last = self.files.get(&path);
            let is_given = last.is_some_and(|last| last.how == How::Given);
            let mut used = last.map(|last| last.used.clone()).unwrap_or_default();
            let Some(how) = done(event, paper, self.asked, is_given) else {
                if matches!(event.body, Body::Tool { failed: false, .. }) && !path.is_dir() {
                    self.look(path, event, member, used);
                }
                continue;
            };
            // Whoever has made it goes on with it: that is still their own.
            let is_own = last.is_some_and(|last| last.how == How::Made && last.member.as_ref() == Some(member));
            let how = if is_own { How::Made } else { how };
            used.retain(|one| one != member);
            let given = last.is_some_and(|last| last.given);
            self.files.insert(
                path,
                Last { seq: event.seq, at: event.at.clone(), how, member: Some(member.clone()), used, given },
            );
        }
        if matches!(event.body, Body::User { .. } | Body::Relay { .. }) {
            self.asked = event.at.parse().ok();
        }
        self.read = event.seq;
    }

    fn give(&mut self, path: PathBuf, event: &ChatEvent) {
        let used = self.files.get(&path).map(|last| last.used.clone()).unwrap_or_default();
        let last = Last { seq: event.seq, at: event.at.clone(), how: How::Given, member: None, used, given: true };
        // What somebody has only looked into before is what the person gives them now.
        if self.files.get(&path).is_none_or(|last| last.how == How::Used) {
            self.files.insert(path, last);
        }
    }

    /// An agent has read it, or has named it in a command that has changed nothing in it.
    fn look(&mut self, path: PathBuf, event: &ChatEvent, member: &str, mut used: Vec<String>) {
        if !used.iter().any(|one| one == member) {
            used.push(member.to_owned());
        }
        match self.files.get_mut(&path) {
            // Whoever has made it looks into it all the time.
            Some(last) if last.how != How::Used => {
                if last.member.as_deref() != Some(member) {
                    last.used = used;
                }
            }
            _ => {
                let last = Last {
                    seq: event.seq,
                    at: event.at.clone(),
                    how: How::Used,
                    member: Some(member.to_owned()),
                    used,
                    given: false,
                };
                self.files.insert(path, last);
            }
        }
    }

    /// Those that are still there, the newest first.
    fn all(&self) -> Vec<Made> {
        let mut files: Vec<_> = self.files.iter().collect();
        files.sort_by_key(|(_, last)| std::cmp::Reverse(last.seq));
        let mut looked_into = 0;
        let made = files.into_iter().filter_map(move |(path, last)| {
            let about = std::fs::metadata(path).ok().filter(Metadata::is_file)?;
            let name = path.file_name()?.to_string_lossy().into_owned();
            looked_into += usize::from(last.how == How::Used);
            if last.how == How::Used && looked_into > MOST_USED {
                return None;
            }
            Some(Made {
                path: path.to_string_lossy().into_owned(),
                kind: kinds::by_name(&name),
                name,
                size: about.len(),
                changed: moment(&about),
                how: last.how,
                at: last.at.clone(),
                member_id: last.member.clone(),
                used_by: last.used.clone(),
                given: last.given,
            })
        });
        made.take(MOST + MOST_USED).collect()
    }
}

impl Core {
    /// What was made, changed, given or looked into in a chat, the newest first.
    pub async fn papers_of_chat(self: &Arc<Self>, chat: &str) -> Result<Vec<Made>> {
        let mut shelf = self.desk().shelf(chat);
        loop {
            let events = self.lock().store.after(chat, shelf.read, TOGETHER)?;
            let is_last = events.len() < TOGETHER;
            let mut papers = self.named_in(chat, &events).await?;
            for event in &events {
                shelf.take(event, &papers.remove(&event.seq).unwrap_or_default(), self.data());
            }
            if is_last {
                break;
            }
        }
        self.desk().keep_shelf(chat, shelf.clone());
        Ok(tokio::task::spawn_blocking(move || shelf.all()).await?)
    }

    /// The member who has made a file, or changed it last: the first one who has spoken of it since it was written, and if nobody
    /// has, the last one who ever did.
    pub(crate) fn maker(&self, path: &Path, about: &Metadata, reach: &Reach) -> Result<Option<String>> {
        let chat = &reach.chat;
        let written = written_at(about).unwrap_or_default() - SLACK;
        let last = self.lock().store.last_of(chat)?;
        let known = self.desk().maker(chat, path).filter(|known| known.written == written);
        if let Some(known) = &known
            && (known.is_sure || known.read == last)
        {
            return Ok(known.member.clone());
        }
        let means = |event: &ChatEvent| {
            let all = places(&event.body);
            let mut readings = all.iter().flat_map(|place| &place.readings);
            readings.any(|reading| reach.whole(&reading.path).iter().any(|one| one == path))
        };
        let is_before = |event: &ChatEvent| millisecond(&event.at).is_none_or(|at| at < written);
        // The newest first.
        let events = self.events_with_name(path, chat, known.as_ref().map_or(0, |known| known.read))?;
        let mut found: Option<&ChatEvent> = None;
        for event in events.iter().filter(|event| event.member_id.is_some() && means(event)) {
            if found.is_some() && is_before(event) {
                break;
            }
            found = Some(event);
        }
        let is_sure = found.is_some_and(|event| !is_before(event));
        let member = found.map_or_else(|| known.and_then(|known| known.member), |event| event.member_id.clone());
        self.desk().keep_maker(chat, path, Maker { written, read: last, member: member.clone(), is_sure });
        Ok(member)
    }
}
