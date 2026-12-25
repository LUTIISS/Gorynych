//! A chat that has begun in the wrong folder moves to another project. Everything that was said stays, and the agents work in the other
//! folder from then on. Claude Code keeps a conversation beside the folder in which it has begun, so a copy of it goes along. Codex and
//! Antigravity hear of the folder when they take up theirs. Whoever does not find its memory there is told the whole story anew, as after
//! every conversation that a program has lost, so nobody goes on without knowing what was said.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context as _, Result, bail};

use crate::core::Core;
use crate::member::Order;
use crate::model::{Body, Chat, MemberState, Push, Spot};
use crate::provider::Provider;
use crate::sessions::{bring_along, copied};
use crate::store::MemberRow;
use crate::{say, word};

impl Core {
    /// `folder`: a working copy of that project. Without it the chat moves into the folder of the project itself.
    pub async fn move_chat(self: &Arc<Self>, id: &str, project: &str, folder: Option<&str>) -> Result<Chat> {
        let to = self.top_of(project, folder).await?;
        // Without the lock: a drive that sleeps takes seconds to answer.
        if !to.is_dir() {
            bail!(say!("Папки {} нет на месте", "The folder {} is not there", to.display()));
        }
        let to = to.to_string_lossy().into_owned();
        let members = {
            let inner = self.lock();
            let chat = inner.chat(id)?;
            quiet(&chat)?;
            if chat.project_id == project && inner.store.folder_of(id)?.as_deref() == Some(&to) {
                return Ok(chat);
            }
            let members = inner.store.members(id)?.into_iter();
            members.map(|member| Ok((inner.store.conversations(&member.id)?, member))).collect::<Result<Vec<_>>>()?
        };
        // Before anything has changed: if a copy fails, the chat is still where it was.
        for (conversations, member) in &members {
            self.take_memory(member, conversations, &to)?;
        }
        let chat = {
            let inner = self.lock();
            quiet(&inner.chat(id)?)?;
            let spot = |project: &str, folder: String| -> Result<Spot> {
                // A project that is not in the list any more has no name, and its folder has one.
                let last = || Path::new(&folder).file_name().map(|name| name.to_string_lossy().into_owned());
                let name = inner.store.project_name(project)?.or_else(last).unwrap_or_default();
                Ok(Spot { project_id: project.to_owned(), name, folder })
            };
            let before = inner.store.chat(id)?.context(word!("Такого чата нет", "There is no such chat"))?;
            let from = spot(&before.project, inner.store.folder_of(id)?.unwrap_or_default())?;
            let own_folder =
                (Some(to.as_str()) != inner.store.project_path(project)?.as_deref()).then_some(to.as_str());
            let event = inner.store.all_or_nothing(|| {
                let event = inner.store.add_event(id, None, &Body::Moved { from, to: spot(project, to.clone())? })?;
                // Nobody has said anything there: of twenty that move at once each keeps its place among the others.
                inner.store.move_chat(id, project, own_folder, &before.updated)?;
                Ok(event)
            })?;
            self.send(Push::Event { event });
            let chat = inner.chat(id)?;
            self.send(Push::Chat { chat: chat.clone() });
            chat
        };
        // What the names of files have meant so far was said about the other folder.
        self.desk().forget(id);
        // A program that still runs works in the old one.
        members.iter().for_each(|(_, member)| self.order_if_there(&member.id, Order::Outgrown));
        Ok(chat)
    }

    /// Also of the conversations that the person can still go back to (`ways.rs`).
    fn take_memory(&self, member: &MemberRow, conversations: &[String], to: &str) -> Result<()> {
        if member.account.provider != Provider::Claude {
            return Ok(());
        }
        let root = self.root_of_claude(&member.account);
        let first = |session: &str| copied(session).map_or(session, |(first, _)| first).to_owned();
        conversations.iter().try_for_each(|session| bring_along(&root, &first(session), to))
    }

    async fn top_of(&self, project: &str, folder: Option<&str>) -> Result<PathBuf> {
        let own = self.project_folder(project)?;
        match folder.map(Path::new).filter(|folder| *folder != own) {
            None => Ok(own),
            Some(folder) => self.copy_of(project, folder).await,
        }
    }
}

/// Nobody answers there, and nothing waits to be answered.
pub(crate) fn is_quiet(chat: &Chat) -> bool {
    chat.members.iter().all(|member| member.state == MemberState::Idle && member.queued == 0)
}

/// Whoever works would go on in the old folder, with files of the new one in its words.
fn quiet(chat: &Chat) -> Result<()> {
    if !is_quiet(chat) {
        bail!(word!(
            "Сейчас в чате отвечают. Дождись конца или останови, и чат переедет",
            "Somebody is answering in this chat. Wait until they are done or stop them, and the chat moves"
        ));
    }
    Ok(())
}
