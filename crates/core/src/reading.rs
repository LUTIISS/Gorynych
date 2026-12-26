//! A task with everything that is written in it: its text, what was said about it, and the pictures in both. It is read here, and
//! written where the team keeps it. The person can only take it, or give it back.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use serde::Serialize;

use crate::core::Core;
use crate::files::media;
use crate::github::{self, Refused};
use crate::once::{Once, once};
use crate::tasks::Task;
use crate::word;

const FRESH: Duration = Duration::from_secs(60);
/// More than anybody goes through in one sitting. They are long, so they are not held for good.
const MOST: usize = 40;

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskText {
    pub at: String,
    /// Who the person is there.
    pub me: String,
    pub task: Task,
    /// Missing when the account is gone.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub created_at: String,
    /// Markdown, as it was written.
    pub body: String,
    /// The oldest first.
    pub comments: Vec<Comment>,
    /// So many are older than these, and have not come.
    pub earlier: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changes: Option<Changes>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Comment {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    /// A program has written it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub bot: bool,
    pub at: String,
    pub body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<Verdict>,
}

/// What somebody has decided who has looked at a pull request.
#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Approved,
    Changes,
}

/// What a pull request changes.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Changes {
    pub files: u64,
    pub added: u64,
    pub removed: u64,
    /// Beside lines of the code, where one has to see the code to understand them.
    pub remarks: u64,
}

pub(crate) type Heard = HashMap<String, Arc<Once<TaskText>>>;

fn words(refused: Refused) -> anyhow::Error {
    anyhow!(refused.words)
}

impl Core {
    /// By the address of the task on the web.
    pub async fn read_task(self: &Arc<Self>, url: &str, anew: bool) -> Result<TaskText> {
        let (repository, number) =
            github::place_of(url).context(word!("Это не адрес задачи", "This is not the address of a task"))?;
        let copies = self.copies_from(&repository.host).await?;
        let place = {
            let texts = &mut self.heard_tasks().texts;
            let key = format!("{} {} {number}", repository.host, repository.name.to_lowercase());
            if texts.len() >= MOST && !texts.contains_key(&key) {
                texts.clear();
            }
            texts.entry(key).or_default().clone()
        };
        let folder = self.quiet_folder();
        let ask = async { github::read_task(&repository, &folder, number).await.map_err(words) };
        let mut read = once(&place, anew, FRESH, ask).await?;
        read.task.asked = self.is_asked_for(&read.task.url);
        self.give_projects([&mut read.task]);
        // Nobody may have asked for the tasks of the person yet, and the folders know it as well.
        if read.task.project_id.is_none() {
            let is_it = |(_, name): &&(String, String)| name.eq_ignore_ascii_case(&read.task.repository);
            read.task.project_id = copies.iter().find(is_it).map(|(project, _)| project.clone());
        }
        self.look_at_belongings(vec![&mut read.task]).await?;
        Ok(read)
    }

    /// Puts the person on a task, or takes them off it, where the whole team sees it.
    pub async fn take_task(self: &Arc<Self>, url: &str, is_theirs: bool) -> Result<()> {
        let (repository, number) =
            github::place_of(url).context(word!("Это не адрес задачи", "This is not the address of a task"))?;
        self.copies_from(&repository.host).await?;
        let done = github::assign(&repository, &self.quiet_folder(), number, is_theirs).await;
        // Also when nobody says that it is done: GitHub may have heard it, and only the answer was lost.
        self.heard_tasks().forget_whose();
        done.map_err(words)
    }

    /// A picture in the text of a task. Those of a private repository are given out only to whoever is signed in, and that is `gh`.
    pub async fn task_picture(self: &Arc<Self>, url: &str) -> Result<(Vec<u8>, &'static str)> {
        let host = github::host_of_picture(url)
            .context(word!("Эта картинка лежит не на GitHub", "This picture does not lie on GitHub"))?;
        self.copies_from(host).await?;
        let bytes = github::picture(&self.quiet_folder(), url).await.map_err(words)?;
        let media = media(&bytes).context(word!("Это не картинка", "This is not a picture"))?;
        Ok((bytes, media))
    }

    /// The projects here that are copies of a repository of this GitHub, each with its name there. An address may have been written by
    /// anybody, so another one than the usual is asked only when a project comes from it.
    async fn copies_from(self: &Arc<Self>, host: &str) -> Result<Vec<(String, String)>> {
        let projects = self.lock().store.projects_by_use()?;
        let places = self.places(projects, false).await.into_iter();
        let copies: Vec<_> =
            places.filter(|(_, one)| one.host == host).map(|(project, one)| (project, one.name)).collect();
        if copies.is_empty() && host != github::HOST {
            bail!(word!("Ни один проект здесь не связан с этим GitHub", "No project here belongs to that GitHub"));
        }
        Ok(copies)
    }
}
