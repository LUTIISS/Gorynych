//! What somebody has begun to write and not sent. A page may go away at any moment: it is loaded anew, a phone throws it out
//! of its memory. So the words lie here a second after they were typed, and wait wherever the chat is opened next. They are
//! for the person alone: no agent hears of them, the search does not find them, and nothing of them stands in a log.

use anyhow::{Context as _, Result, ensure};
use serde::Deserialize;
use serde_json::Value;

use crate::core::{Core, Inner, fits};
use crate::model::{Begun, Push, Version};
use crate::store::now;
use crate::{note, word};

/// How the names of these begin in `own`.
pub(crate) const KEPT: &str = "begun ";
/// What was chosen beside the words is a handful of names.
const LARGEST_CHOICE: usize = 50_000;

/// As a page sends it.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewBegun {
    pub chat_id: Option<String>,
    pub words: String,
    pub files: Vec<String>,
    pub choice: Value,
    pub version: Version,
    /// What this page knows of it, and is about to replace.
    pub seen: Option<Version>,
}

/// Why something is not kept under this name. The page gives it another one when its words are not in the other.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Late {
    /// It was sent, emptied or thrown away.
    Over,
    /// Somebody has gone on with it, and this page has not seen that.
    Elsewhere,
}

impl Late {
    pub fn code(self) -> &'static str {
        match self {
            Self::Over => "over",
            Self::Elsewhere => "elsewhere",
        }
    }
}

impl std::fmt::Display for Late {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(match self {
            Self::Over => word!("Этого черновика уже нет", "This draft is gone"),
            Self::Elsewhere => {
                word!("Этот черновик уже правят на другом устройстве", "This draft has been changed on another device")
            }
        })
    }
}

impl std::error::Error for Late {}

/// A chat on another Mac has its mark in front (`apps/server/src/marks.rs`), and only the service knows whether it is there.
/// What was begun for it waits here all the same: here somebody has written it.
fn is_elsewhere(chat: &str) -> bool {
    chat.starts_with('~')
}

fn name(id: &str) -> String {
    format!("{KEPT}{id}")
}

impl Inner {
    /// All that waits, what was changed last at the end.
    pub(crate) fn begun(&self) -> Result<Vec<Begun>> {
        let all = self.store.owns(KEPT)?;
        let read = all.iter().filter_map(|(_, kept)| serde_json::from_slice::<Begun>(kept).ok());
        // The service may have ended between saying a message and forgetting that it was begun.
        read.filter_map(|one| self.is_over(&one.id).map(|over| (!over).then_some(one)).transpose()).collect()
    }

    /// All that belongs to this chat, or to none yet, has come back from a copy.
    pub(crate) fn tell_begun(&self, core: &Core, chat: Option<&str>) -> Result<()> {
        for begun in self.begun()?.into_iter().filter(|one| one.chat_id.as_deref() == chat) {
            core.send(Push::Begun { begun });
        }
        Ok(())
    }

    /// A message is remembered under the name it was sent with, anything else that is over under this one.
    fn is_over(&self, id: &str) -> Result<bool> {
        Ok(self.store.recall(id)?.is_some() || self.store.recall(&name(id))?.is_some())
    }

    /// It was sent or is not wanted any more. What a slow line still brings of it is not believed.
    fn end_begun(&self, core: &Core, id: &str) -> Result<()> {
        self.store.remember(&name(id), "")?;
        self.forget_begun(core, id)
    }

    fn forget_begun(&self, core: &Core, id: &str) -> Result<()> {
        if self.store.own(&name(id))?.is_some() {
            self.store.forget_own(&name(id))?;
            core.send(Push::BegunGone { id: id.to_owned() });
        }
        Ok(())
    }

    /// The chat is erased.
    pub(crate) fn end_begun_of(&self, core: &Core, chat: &str) -> Result<()> {
        let mine = self.begun()?.into_iter().filter(|one| one.chat_id.as_deref() == Some(chat));
        mine.into_iter().try_for_each(|one| self.end_begun(core, &one.id))
    }
}

impl Core {
    /// `device`: who writes. When two have written at the same moment, the first one stays, and the other is told.
    pub fn keep_begun(&self, id: &str, new: &NewBegun, device: &str) -> Result<Begun> {
        ensure!(!id.is_empty() && id.len() <= 200, "no name");
        fits(&new.words)?;
        ensure!(new.choice.to_string().len() <= LARGEST_CHOICE, "too much was chosen");
        // One that was swept away in the meantime is no reason to lose the words.
        let files = new.files.iter().filter_map(|file| self.known_file(file)).collect();
        let inner = self.lock();
        if inner.is_over(id)? {
            return Err(Late::Over.into());
        }
        let held = inner.store.own(&name(id))?.and_then(|kept| serde_json::from_slice::<Begun>(&kept).ok());
        if let Some(held) = held {
            if held.version.page == new.version.page {
                if held.version.change >= new.version.change {
                    return Ok(held);
                }
            } else if new.seen.as_ref() != Some(&held.version) {
                return Err(Late::Elsewhere.into());
            }
        }
        if let Some(chat) = new.chat_id.as_deref().filter(|chat| !is_elsewhere(chat)) {
            inner.store.chat(chat)?.context(word!("Такого чата нет", "There is no such chat"))?;
        }
        let begun = Begun {
            id: id.to_owned(),
            chat_id: new.chat_id.clone(),
            words: new.words.clone(),
            files,
            choice: new.choice.clone(),
            version: new.version.clone(),
            at: now(),
            device: inner.store.devices()?.into_iter().find(|known| known.id == device).map(|known| known.name),
        };
        inner.store.keep_own(&name(id), &serde_json::to_vec(&begun)?)?;
        self.send(Push::Begun { begun: begun.clone() });
        Ok(begun)
    }

    pub fn end_begun(&self, id: &str) -> Result<()> {
        self.lock().end_begun(self, id)
    }

    /// Another Mac is not connected any more, and what was begun for its chats goes with it. As long as it is, nothing goes: a chat
    /// that is not told of may only lie in the archive over there.
    pub fn end_begun_elsewhere(&self, is_gone: impl Fn(&str) -> bool) -> Result<()> {
        let inner = self.lock();
        let mut all = inner.begun()?;
        all.retain(|one| one.chat_id.as_deref().is_some_and(|chat| is_elsewhere(chat) && is_gone(chat)));
        all.iter().try_for_each(|one| inner.end_begun(self, &one.id))
    }

    /// A message or a chat has come of it. `key`: under this name it has waited here when it did not arrive the first time.
    pub fn has_come_of_begun(&self, begun: Option<&str>, key: &str) {
        let inner = self.lock();
        let ended = begun.map_or(Ok(()), |id| inner.end_begun(self, id)).and_then(|()| inner.forget_begun(self, key));
        // What was asked for is done all the same.
        if let Err(problem) = ended {
            note!("something begun was not forgotten: {problem:#}");
        }
    }
}
