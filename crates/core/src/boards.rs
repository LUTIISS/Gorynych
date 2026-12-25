//! A board of the team, as it is where the team keeps it: its columns in their order, with their names and colours, and the
//! cards in the order that the team has given them. What stands on no board is shown by what is known about it.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow};
use jiff::{SignedDuration, Timestamp};
use serde::Serialize;
use tokio::task::JoinSet;

use crate::core::Core;
use crate::github::{self, Frame, Refused, Whose};
use crate::store::now;
use crate::tasks::{Kind, Over, Task};
use crate::word;

const FRESH: Duration = Duration::from_secs(60);
/// The columns of a board change about never.
const FRAME_FRESH: Duration = Duration::from_secs(10 * 60);
/// GitHub gives a hundred cards with one question. Whoever has more on a board does not read all of them here.
const MOST: usize = 300;
/// So long something that has ended is still shown where no board says how long.
const LATELY: i64 = 14;
/// For everybody's tasks GitHub is asked about each project, so only about the lately used ones.
const PROJECTS: usize = 8;
/// The id under which everything is found that stands on no board.
pub const NONE: &str = "none";

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Column {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Card {
    /// Of the card, which is not the one of the task.
    pub id: String,
    /// The id of its column. Missing for one that was put into none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task: Option<Task>,
    /// Words that somebody has put there without making a task of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct TeamBoard {
    pub at: String,
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    pub columns: Vec<Column>,
    pub cards: Vec<Card>,
    /// So many more there are than have come.
    pub more: usize,
}

/// A board with the moment when it has come. Held while somebody asks for it, so that others wait for that answer.
type Drawn = tokio::sync::Mutex<Option<(Instant, TeamBoard)>>;

/// What was heard about boards the last time.
#[derive(Default)]
pub struct Heard {
    drawn: HashMap<String, Arc<Drawn>>,
    frames: HashMap<String, (Instant, Frame)>,
}

impl Heard {
    pub(crate) fn forget(&mut self, board: &str) {
        self.drawn.retain(|name, _| !name.starts_with(board));
    }
}

/// `https://github.com/orgs/studio/projects/1`
fn host_of(url: &str) -> Option<&str> {
    url.strip_prefix("https://")?.split('/').next()
}

fn words(refused: Refused) -> anyhow::Error {
    anyhow!(refused.words)
}

/// Where a task is without a board that says so.
fn stage(task: &Task) -> &'static str {
    match (task.over, task.kind) {
        (Some(Over::Merged), _) => "merged",
        (Some(Over::Closed), _) => "closed",
        (None, Kind::Pull) if !task.draft => "review",
        // Somebody wants to have it merged.
        (None, Kind::Issue) if !task.with.is_empty() => "review",
        _ => "open",
    }
}

fn stages() -> Vec<Column> {
    let named = [
        ("open", word!("Открыты", "Open"), "green"),
        ("review", word!("На проверке", "In review"), "yellow"),
        ("merged", word!("Влиты", "Merged"), "purple"),
        ("closed", word!("Закрыты", "Closed"), "gray"),
    ];
    named.map(|(id, name, color)| Column { id: id.into(), name: name.into(), color: Some(color.into()) }).into()
}

impl Core {
    /// A board with the cards of the person, or with everybody's.
    pub async fn team_board(self: &Arc<Self>, board: &str, everybody: bool, anew: bool) -> Result<TeamBoard> {
        let place = self.heard_tasks().boards.drawn.entry(format!("{board} {everybody}")).or_default().clone();
        let now = Instant::now();
        // Whoever comes while a question is on its way waits for that answer.
        let mut kept = place.lock().await;
        let known = kept.as_ref().filter(|(came, _)| *came > now || !anew && came.elapsed() < FRESH);
        let mut drawn = match known {
            Some((_, drawn)) => drawn.clone(),
            None => {
                let drawn = if board == NONE {
                    self.without_board(everybody).await?
                } else {
                    self.draw(board, everybody).await?
                };
                kept.insert((Instant::now(), drawn)).1.clone()
            }
        };
        drop(kept);
        let mut tasks: Vec<&mut Task> = drawn.cards.iter_mut().filter_map(|card| card.task.as_mut()).collect();
        self.give_projects(tasks.iter_mut().map(|task| &mut **task));
        self.look_at_belongings(tasks).await?;
        Ok(drawn)
    }

    async fn draw(self: &Arc<Self>, board: &str, everybody: bool) -> Result<TeamBoard> {
        let mine = self.my_tasks(false).await?;
        let (host, frame) = self.frame(board, &mine.boards).await?;
        let folder = self.quiet_folder();
        let (mut cards, mut all, mut after): (Vec<Card>, usize, Option<String>) = (Vec::new(), 0, None);
        loop {
            let sheet =
                github::cards(&host, &folder, board, &frame, everybody, after.as_deref()).await.map_err(words)?;
            cards.extend(sheet.cards);
            all = all.max(sheet.all);
            after = sheet.next.filter(|_| cards.len() < MOST);
            if after.is_none() {
                break;
            }
        }
        let more = if cards.len() < MOST { 0 } else { all.saturating_sub(cards.len()) };
        if !everybody {
            // A pull request is the person's also without being assigned to them, and so is one that waits for their review.
            for task in mine.tasks {
                let Some(stand) = task.stands.iter().find(|stand| stand.board == board).cloned() else { continue };
                if cards.iter().any(|card| card.id == stand.card) {
                    continue;
                }
                let column = frame.columns.iter().find(|column| Some(&column.name) == stand.column.as_ref());
                cards.push(Card {
                    id: stand.card,
                    column: column.map(|column| column.id.clone()),
                    task: Some(task),
                    note: None,
                });
            }
        }
        Ok(TeamBoard {
            at: self::now(),
            id: board.to_owned(),
            title: frame.title,
            url: Some(frame.url),
            columns: frame.columns,
            cards,
            more,
        })
    }

    /// How a board looks, with the host it lies on.
    async fn frame(&self, board: &str, known: &[crate::tasks::Board]) -> Result<(String, Frame)> {
        let host = known.iter().find(|one| one.id == board).and_then(|one| host_of(&one.url)).unwrap_or(github::HOST);
        let kept = self.heard_tasks().boards.frames.get(board).cloned();
        if let Some((_, frame)) = kept.filter(|(when, _)| when.elapsed() < FRAME_FRESH) {
            return Ok((host.to_owned(), frame));
        }
        let frame = github::frame(host, &self.quiet_folder(), board).await.map_err(words)?;
        self.heard_tasks().boards.frames.insert(board.to_owned(), (Instant::now(), frame.clone()));
        Ok((host.to_owned(), frame))
    }

    /// Tasks that stand on no board, by what is known about them: open, looked at by others, or over since a while.
    async fn without_board(self: &Arc<Self>, everybody: bool) -> Result<TeamBoard> {
        let folder = self.quiet_folder();
        let day = (Timestamp::now() - SignedDuration::from_hours(24 * LATELY)).strftime("%Y-%m-%d").to_string();
        let mut tasks: Vec<Task> = Vec::new();
        let mut hosts: Vec<(String, Whose)> = Vec::new();
        if everybody {
            let projects = self.lock().store.projects_by_use()?;
            let places: Vec<_> = self.places(projects, false).await.into_iter().take(PROJECTS).collect();
            let mut asking = JoinSet::new();
            for (project, _) in places.clone() {
                let core = self.clone();
                asking.spawn(async move { core.tasks(&project, false).await });
            }
            while let Some(said) = asking.join_next().await {
                tasks.extend(said??.tasks);
            }
            for (_, repository) in places {
                match hosts.iter_mut().find(|(host, _)| *host == repository.host) {
                    Some((_, Whose::In(names))) => names.push(repository.name),
                    _ => hosts.push((repository.host, Whose::In(vec![repository.name]))),
                }
            }
        } else {
            let mine = self.my_tasks(false).await?;
            let known = mine.boards.iter().filter_map(|board| host_of(&board.url)).map(str::to_owned);
            let mut names: Vec<String> = known.collect();
            names.extend(mine.tasks.iter().filter_map(|task| host_of(&task.url)).map(str::to_owned));
            names.sort();
            names.dedup();
            hosts.extend(names.into_iter().map(|host| (host, Whose::Mine)));
            tasks = mine.tasks;
        }
        for (host, whose) in hosts {
            // Without them the open ones are still worth a look.
            if let Ok(reply) = github::over_since(&host, &folder, &day, &whose).await {
                tasks.extend(reply.tasks);
            }
        }
        tasks.retain(|task| task.stands.is_empty());
        tasks.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        let card =
            |task: Task| Card { id: task.url.clone(), column: Some(stage(&task).into()), task: Some(task), note: None };
        Ok(TeamBoard {
            at: self::now(),
            id: NONE.into(),
            title: word!("Без доски", "On no board").into(),
            url: None,
            columns: stages(),
            cards: tasks.into_iter().map(card).collect(),
            more: 0,
        })
    }

    /// Puts a card into another column of its board, or into none, where the whole team sees it.
    pub async fn move_card(self: &Arc<Self>, board: &str, card: &str, column: Option<&str>) -> Result<()> {
        let mine = self.my_tasks(false).await?;
        let (host, frame) = self.frame(board, &mine.boards).await?;
        github::move_card(&host, &self.quiet_folder(), board, &frame, card, column).await.map_err(words)?;
        // What was known about it is over, also about the statuses of the tasks.
        self.heard_tasks().forget(board);
        Ok(())
    }
}
