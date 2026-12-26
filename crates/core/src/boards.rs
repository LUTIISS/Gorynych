//! A board of the team, as it is where the team keeps it: its columns in their order, with their names and colours, and the
//! cards in the order that the team has given them. What stands on no board is shown by what is known about it.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Error, Result, anyhow};
use jiff::{SignedDuration, Timestamp};
use serde::Serialize;
use tokio::task::JoinSet;

use crate::core::Core;
use crate::github::{self, Frame, Refused, View, Whose};
use crate::once::{Once, once};
use crate::store::now;
use crate::tasks::{Kind, Lacks, Over, Task};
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
pub struct ViewName {
    pub id: String,
    pub name: String,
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
    /// The ways of the team to look at it, and which of them this is. Only those that show columns.
    pub views: Vec<ViewName>,
    pub view: String,
    pub columns: Vec<Column>,
    pub cards: Vec<Card>,
    /// So many more there are than have come.
    pub more: usize,
}

/// What was heard about boards the last time.
#[derive(Default)]
pub struct Heard {
    drawn: HashMap<String, Arc<Once<TeamBoard>>>,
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

/// A card stays where it was because `gh` may only read boards. The person can give it the right, and the page offers that.
#[derive(Debug)]
pub struct MayNotMove(String);

impl std::fmt::Display for MayNotMove {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for MayNotMove {}

fn words(refused: Refused) -> Error {
    match refused.lacks {
        Some((Lacks::Moves, _)) => MayNotMove(refused.words).into(),
        _ => anyhow!(refused.words),
    }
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
    /// A board with the cards of the person, or with everybody's. `view` is one of its views, and the first one when it is empty.
    pub async fn team_board(
        self: &Arc<Self>,
        board: &str,
        view: &str,
        everybody: bool,
        anew: bool,
    ) -> Result<TeamBoard> {
        let place = self.place_of_board(board, view, everybody);
        let ask = async {
            if board == NONE {
                self.without_board(everybody).await
            } else {
                self.draw(board, view, everybody, anew).await
            }
        };
        let mut drawn = once(&place, anew, FRESH, ask).await?;
        let mut tasks: Vec<&mut Task> = drawn.cards.iter_mut().filter_map(|card| card.task.as_mut()).collect();
        self.give_projects(tasks.iter_mut().map(|task| &mut **task));
        self.look_at_belongings(tasks).await?;
        Ok(drawn)
    }

    fn place_of_board(&self, board: &str, view: &str, everybody: bool) -> Arc<Once<TeamBoard>> {
        self.heard_tasks().boards.drawn.entry(format!("{board} {view} {everybody}")).or_default().clone()
    }

    async fn draw(self: &Arc<Self>, board: &str, asked: &str, everybody: bool, anew: bool) -> Result<TeamBoard> {
        let mine = self.my_tasks(false).await?;
        let (host, frame) = self.frame(board, &mine.boards).await?;
        let view = frame.view(asked);
        if everybody {
            return self.read_cards(&host, board, &frame, view, true).await;
        }
        if !view.filter.is_empty() {
            // Only GitHub knows what a filter lets through. So all that it lets through is asked for, and the person's are among them.
            let place = self.place_of_board(board, asked, true);
            let mut all = once(&place, anew, FRESH, self.read_cards(&host, board, &frame, view, true)).await?;
            let is_mine = |task: &Task| task.mine || mine.tasks.iter().any(|one| one.url == task.url);
            all.cards.retain(|card| card.task.as_ref().is_some_and(is_mine));
            return Ok(all);
        }
        let mut drawn = self.read_cards(&host, board, &frame, view, false).await?;
        // A pull request is the person's also without being assigned to them, and so is one that waits for their review.
        for task in mine.tasks {
            let Some(stand) = task.stands.iter().find(|stand| stand.board == board).cloned() else { continue };
            if drawn.cards.iter().any(|card| card.id == stand.card) {
                continue;
            }
            let column = drawn.columns.iter().find(|column| Some(&column.name) == stand.column.as_ref());
            let column = column.map(|column| column.id.clone());
            drawn.cards.push(Card { id: stand.card, column, task: Some(task), note: None });
        }
        Ok(drawn)
    }

    /// What a view lets through, in the order of the team.
    async fn read_cards(
        &self,
        host: &str,
        board: &str,
        frame: &Frame,
        view: &View,
        everybody: bool,
    ) -> Result<TeamBoard> {
        let folder = self.quiet_folder();
        let (mut cards, mut all, mut after): (Vec<Card>, usize, Option<String>) = (Vec::new(), 0, None);
        loop {
            let sheet = github::cards(host, &folder, board, view, everybody, after.as_deref()).await.map_err(words)?;
            cards.extend(sheet.cards);
            all = all.max(sheet.all);
            after = sheet.next.filter(|_| cards.len() < MOST);
            if after.is_none() {
                break;
            }
        }
        Ok(TeamBoard {
            at: self::now(),
            id: board.to_owned(),
            title: frame.title.clone(),
            url: Some(frame.url.clone()),
            views: frame.names(),
            view: view.id.clone(),
            columns: view.columns.clone(),
            more: if cards.len() < MOST { 0 } else { all.saturating_sub(cards.len()) },
            cards,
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
            views: Vec::new(),
            view: String::new(),
            columns: stages(),
            cards: tasks.into_iter().map(card).collect(),
            more: 0,
        })
    }

    /// Puts a card into another column of its board, or into none, where the whole team sees it.
    pub async fn move_card(self: &Arc<Self>, board: &str, view: &str, card: &str, column: Option<&str>) -> Result<()> {
        let mine = self.my_tasks(false).await?;
        let (host, frame) = self.frame(board, &mine.boards).await?;
        let change = github::change_of(board, frame.view(view), card, column).map_err(words)?;
        let done = github::move_card(&host, &self.quiet_folder(), &change).await;
        // What was known about it is over, also about the statuses of the tasks. And also when nobody says that it is done: GitHub may have
        // heard it, and only the answer was lost.
        self.heard_tasks().forget(board);
        done.map_err(words)
    }
}
