//! Tasks of the person and of a project, and what belongs to each: branches with working copies, chats, notes and calls.
//! They come from GitHub (`github.rs`). Nothing is changed there, and what is found together is only a proposal.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Serialize;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::boards;
use crate::core::Core;
use crate::github::{self, Refused, Reply, Repository};
use crate::notes::{self, Note};
use crate::reading;
use crate::store::now;
use crate::trees::{Tree, trees_of};
use crate::word;

/// So long nobody asks again, unless somebody presses for it.
const MINE_FRESH: Duration = Duration::from_secs(60);
const PROJECT_FRESH: Duration = Duration::from_secs(3 * 60);
const AFTER_TROUBLE: Duration = Duration::from_secs(30);
/// The agents of the person live on the same limit. When so little of it is left, it is theirs.
const LITTLE: u64 = 500;
const SPARING: Duration = Duration::from_secs(15 * 60);
/// A remote changes about never.
const PLACE_FRESH: Duration = Duration::from_secs(10 * 60);

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Issue,
    Pull,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Checks {
    Good,
    Bad,
    Going,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Found {
    pub path: String,
    pub name: String,
}

/// Where a task stands on a board of the team, in the words and the colour of that board.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Stand {
    /// Its id, and the one of the card that stands there for the task.
    pub board: String,
    pub card: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// How a task has ended.
#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Over {
    Merged,
    Closed,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Board {
    pub id: String,
    pub title: String,
    pub url: String,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub kind: Kind,
    pub number: u64,
    pub title: String,
    pub url: String,
    /// `owner/name`
    pub repository: String,
    /// The project here whose folder is a copy of that repository.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    /// It is on the person: assigned to them, or a pull request that they have opened.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mine: bool,
    /// Their review is asked for.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub asked: bool,
    pub updated_at: String,
    /// Missing while it is open.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub over: Option<Over>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub draft: bool,
    /// In the words of GitHub: `APPROVED`, `CHANGES_REQUESTED`, `REVIEW_REQUIRED`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checks: Option<Checks>,
    /// The branch of a pull request.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    /// Numbers of the pull requests that close this issue, or of the issues that this one closes.
    pub with: Vec<u64>,
    pub stands: Vec<Stand>,
    /// Working copies, by path.
    pub trees: Vec<String>,
    pub chats: Vec<String>,
    pub notes: Vec<Found>,
}

/// What the person has to do before all of it can come.
#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Lacks {
    /// `gh` is not on this Mac.
    Program,
    Login,
    /// The right to read boards. The tasks come without it, but nobody knows where they stand.
    Boards,
    /// The right to change them.
    Moves,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tasks {
    /// When they have come.
    pub at: String,
    /// Why there are none, or none that are newer, in words for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lacks: Option<Lacks>,
    /// The command that helps, for a terminal.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repair: Option<String>,
    /// No project here is from there, so nobody has to hear about the problem who has not asked for the tasks themselves.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub quiet: bool,
    /// Who the person is there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub me: Option<String>,
    /// Those that the tasks stand on.
    pub boards: Vec<Board>,
    pub tasks: Vec<Task>,
}

impl Tasks {
    fn add(&mut self, host: &str, reply: Reply) {
        if reply.is_blind {
            self.refuse(github::blind(host));
        }
        self.me = self.me.take().or(Some(reply.me));
        self.boards.extend(reply.boards);
        self.tasks.extend(reply.tasks);
    }

    fn refuse(&mut self, refused: Refused) {
        self.problem = Some(refused.words);
        (self.lacks, self.repair) = refused.lacks.unzip();
    }
}

/// `12-fix-login` and `feature/issue_12`, and not `v2.12`.
fn names_number(branch: &str, number: u64) -> bool {
    let is_part = |letter: char| !letter.is_ascii_digit() && letter != '.';
    branch.split(is_part).any(|part| part.parse() == Ok(number))
}

fn belong(task: &mut Task, trees: &[Tree], notes: &[Arc<Note>]) {
    let is_ours = |tree: &&Tree| {
        tree.branch.as_ref().is_some_and(|branch| {
            task.branch.as_ref() == Some(branch) || task.kind == Kind::Issue && names_number(branch, task.number)
        })
    };
    task.trees = trees.iter().filter(is_ours).map(|tree| tree.path.clone()).collect();
    let mut found: Vec<&Arc<Note>> =
        notes.iter().filter(|note| note.names_task(task.number, &task.url)).take(6).collect();
    for note in notes::about(&task.title, notes) {
        if !found.iter().any(|known| known.path == note.path) {
            found.push(note);
        }
    }
    task.notes = found
        .into_iter()
        .map(|note| Found { path: note.path.to_string_lossy().into_owned(), name: note.name() })
        .collect();
}

/// Which chats name which tasks: by the number within the project of the chat, and by the address anywhere.
struct Named<'a> {
    said: &'a [(String, String, String)],
    numbers: HashMap<(&'a str, u64), BTreeSet<usize>>,
    addresses: HashMap<&'a str, BTreeSet<usize>>,
}

impl<'a> Named<'a> {
    /// Chats, their projects and the words, the lately used first.
    fn new(said: &'a [(String, String, String)]) -> Self {
        let mut named = Self { said, numbers: HashMap::new(), addresses: HashMap::new() };
        for (place, (_, project, words)) in said.iter().enumerate() {
            for number in numbers_in(words) {
                named.numbers.entry((project.as_str(), number)).or_default().insert(place);
            }
            for address in addresses_in(words) {
                named.addresses.entry(address).or_default().insert(place);
            }
        }
        named
    }

    fn about(&self, task: &Task) -> Vec<String> {
        let by_number = task.project_id.as_deref().and_then(|project| self.numbers.get(&(project, task.number)));
        let by_address = self.addresses.get(task.url.as_str());
        let places: BTreeSet<usize> = by_number.into_iter().chain(by_address).flatten().copied().collect();
        let mut chats: Vec<String> = Vec::new();
        for place in places {
            let chat = &self.said[place].0;
            if !chats.contains(chat) {
                chats.push(chat.clone());
            }
        }
        chats
    }
}

fn digits(text: &str) -> &str {
    &text[..text.find(|letter: char| !letter.is_ascii_digit()).unwrap_or(text.len())]
}

/// `#12`
fn numbers_in(text: &str) -> impl Iterator<Item = u64> {
    text.match_indices('#').filter_map(|(at, _)| digits(&text[at + 1..]).parse().ok())
}

/// `https://github.com/owner/name/issues/12`
fn addresses_in(text: &str) -> impl Iterator<Item = &str> {
    let places = ["/issues/", "/pull/"].into_iter().flat_map(|sign| text.match_indices(sign));
    places.filter_map(|(at, sign)| {
        let number = digits(&text[at + sign.len()..]);
        let address = &text[text[..at].rfind("https://")?..at + sign.len() + number.len()];
        (!number.is_empty() && !address.contains(char::is_whitespace)).then_some(address)
    })
}

/// A repository, with how good this copy of it is for beginning something (`rank`).
type Ranked = Option<(Repository, u8)>;

/// What was heard the last time.
#[derive(Default)]
pub struct Heard {
    /// By project, and under an empty name what is on the person.
    kept: HashMap<String, Arc<tokio::sync::Mutex<Option<Kept>>>>,
    /// By folder.
    places: HashMap<String, (Instant, Ranked)>,
    /// Which project a repository belongs to, by the name that it has now.
    pub(crate) projects: HashMap<String, String>,
    pub(crate) boards: boards::Heard,
    pub(crate) texts: reading::Heard,
}

impl Heard {
    /// After a card was moved: the board, and every answer that says where the tasks stand.
    pub(crate) fn forget(&mut self, board: &str) {
        self.boards.forget(board);
        self.kept.clear();
        self.texts.clear();
    }

    /// After a task was given to the person or taken from them: whatever says whose the tasks are. Where they lie stays known.
    pub(crate) fn forget_whose(&mut self) {
        self.kept.clear();
        self.texts.clear();
        self.boards.forget("");
    }

    /// After a sign-in: somebody else may be there now.
    pub(crate) fn forget_all(&mut self) {
        *self = Self::default();
    }
}

struct Kept {
    came: Instant,
    fresh: Duration,
    tasks: Tasks,
}

impl Core {
    /// Everything that is on the person, wherever it lies, with one question.
    pub async fn my_tasks(self: &Arc<Self>, anew: bool) -> Result<Tasks> {
        let projects = self.lock().store.projects_by_use()?;
        let ask = async {
            let places = self.places(projects, anew).await;
            let mut hosts: Vec<&str> = Vec::new();
            for (_, Repository { host, .. }) in &places {
                if !hosts.contains(&host.as_str()) {
                    hosts.push(host);
                }
            }
            let quiet = hosts.is_empty();
            if quiet {
                hosts.push(github::HOST);
            }
            let (mut all, mut left, mut is_limit) = (Tasks { quiet, ..Tasks::default() }, None, false);
            for host in hosts {
                let here: Vec<_> = places.iter().filter(|(_, repository)| repository.host == host).collect();
                let names: Vec<&str> = here.iter().map(|(_, repository)| repository.name.as_str()).collect();
                match github::mine(host, &self.quiet_folder(), &names).await {
                    Ok(mut reply) => {
                        let known = reply.names.iter().zip(&here).rev();
                        let known = known.filter_map(|(name, (project, _))| Some((name.clone()?, project.clone())));
                        // Several projects can be copies of one repository. The lately used one is written over the others.
                        self.heard_tasks().projects.extend(known);
                        self.give_projects(&mut reply.tasks);
                        left = left.min(reply.left).or(reply.left);
                        all.add(host, reply);
                    }
                    Err(refused) => {
                        is_limit |= refused.is_limit;
                        all.refuse(refused);
                    }
                }
            }
            (all, left, is_limit)
        };
        let tasks = self.heard_or("", anew, MINE_FRESH, ask).await;
        self.with_belongings(tasks).await
    }

    /// What the last answer about the person has lacked, without asking again.
    pub(crate) fn my_tasks_lack(&self) -> Option<Lacks> {
        self.look_at_mine(|mine| mine.lacks).flatten()
    }

    /// Whether the last answer about the person says that this one waits for their review.
    pub(crate) fn is_asked_for(&self, url: &str) -> bool {
        self.look_at_mine(|mine| mine.tasks.iter().any(|task| task.asked && task.url == url)).unwrap_or_default()
    }

    fn look_at_mine<T>(&self, look: impl Fn(&Tasks) -> T) -> Option<T> {
        let kept = self.heard_tasks().kept.get("").cloned()?;
        let kept = kept.try_lock().ok()?;
        kept.as_ref().map(|known| look(&known.tasks))
    }

    /// All that is open in the repository of a project.
    pub async fn tasks(self: &Arc<Self>, project: &str, anew: bool) -> Result<Tasks> {
        let folder = self.project_folder(project)?.to_string_lossy().into_owned();
        let ask = async {
            let mut all = Tasks::default();
            let Some((_, repository)) = self.places(vec![(project.to_owned(), folder)], anew).await.pop() else {
                let words =
                    word!("У этого проекта нет репозитория на GitHub", "This project has no repository on GitHub");
                all.problem = Some(words.into());
                return (all, None, false);
            };
            match github::open_in(&repository, &self.quiet_folder()).await {
                Ok(mut reply) => {
                    for task in &mut reply.tasks {
                        task.project_id = Some(project.to_owned());
                    }
                    let left = reply.left;
                    all.add(&repository.host, reply);
                    (all, left, false)
                }
                Err(refused) => {
                    let is_limit = refused.is_limit;
                    all.refuse(refused);
                    (all, None, is_limit)
                }
            }
        };
        let tasks = self.heard_or(project, anew, PROJECT_FRESH, ask).await;
        self.with_belongings(tasks).await
    }

    /// What is known, or the answer to a new question: `ask` gives it with the points that are left and with whether it was asked
    /// too often. When GitHub does not answer, what was there before stays, with a word about it.
    async fn heard_or(
        &self,
        of: &str,
        anew: bool,
        usual: Duration,
        ask: impl Future<Output = (Tasks, Option<u64>, bool)> + Send,
    ) -> Tasks {
        let place = self.heard_tasks().kept.entry(of.to_owned()).or_default().clone();
        let now = Instant::now();
        // Whoever comes while a question is on its way waits for that answer, and does not ask once more.
        let mut kept = place.lock().await;
        if let Some(known) = kept.as_ref()
            && (known.came > now || !anew && known.came.elapsed() < known.fresh)
        {
            return known.tasks.clone();
        }
        let (mut tasks, left, is_limit) = ask.await;
        let has_failed = tasks.me.is_none();
        let fresh = match has_failed {
            _ if is_limit || left.is_some_and(|left| left < LITTLE) => SPARING,
            true => AFTER_TROUBLE,
            false => usual,
        };
        match kept.take() {
            // Whoever has signed out does not want to see them any more.
            Some(known) if has_failed && tasks.lacks.is_none() && known.tasks.me.is_some() => {
                tasks = Tasks { problem: tasks.problem, lacks: None, repair: None, ..known.tasks };
            }
            _ => tasks.at = self::now(),
        }
        *kept = Some(Kept { came: Instant::now(), fresh, tasks: tasks.clone() });
        tasks
    }

    pub(crate) fn give_projects<'a>(&self, tasks: impl IntoIterator<Item = &'a mut Task>) {
        let heard = self.heard_tasks();
        for task in tasks {
            task.project_id = heard.projects.get(&task.repository).cloned();
        }
    }

    /// Those of these projects, ids with folders, that are copies of a repository, in the same order. Only of several that are copies of one the best
    /// comes first: a task that nobody has begun belongs there, and not where somebody has done another one last.
    pub(crate) async fn places(&self, projects: Vec<(String, String)>, anew: bool) -> Vec<(String, Repository)> {
        let few = Arc::new(Semaphore::new(6));
        let mut looking = JoinSet::new();
        let mut found: Vec<(usize, String, Ranked)> = Vec::new();
        for (place, (project, folder)) in projects.into_iter().enumerate() {
            let known = self.heard_tasks().places.get(&folder).cloned();
            if let Some((_, repository)) = known.filter(|(when, _)| !anew && when.elapsed() < PLACE_FRESH) {
                found.push((place, project, repository));
                continue;
            }
            let few = few.clone();
            looking.spawn(async move {
                let _one = few.acquire_owned().await;
                let repository = github::repository_of(Path::new(&folder)).await;
                let ranked = repository.map(|repository| {
                    let rank = rank(Path::new(&folder), &repository);
                    (repository, rank)
                });
                (place, project, folder, ranked)
            });
        }
        while let Some(looked) = looking.join_next().await {
            let Ok((place, project, folder, repository)) = looked else { continue };
            self.heard_tasks().places.insert(folder, (Instant::now(), repository.clone()));
            found.push((place, project, repository));
        }
        found.sort_by_key(|(place, ..)| *place);
        let found =
            found.into_iter().filter_map(|(_, project, repository)| repository.map(|(is, rank)| (project, is, rank)));
        best_first(found.collect())
    }

    /// What lies on the Mac about them changes all the time, so it is looked at every time.
    async fn with_belongings(self: &Arc<Self>, mut tasks: Tasks) -> Result<Tasks> {
        self.look_at_belongings(tasks.tasks.iter_mut().collect()).await?;
        Ok(tasks)
    }

    pub(crate) async fn look_at_belongings(self: &Arc<Self>, mut tasks: Vec<&mut Task>) -> Result<()> {
        let projects: BTreeSet<String> = tasks.iter().filter_map(|task| task.project_id.clone()).collect();
        let mut looking = JoinSet::new();
        for project in projects {
            // It may have been taken off the list a moment ago.
            let Ok(folder) = self.project_folder(&project) else { continue };
            let core = self.clone();
            looking.spawn(async move {
                let trees = trees_of(&folder).await.unwrap_or_default();
                let notes = core.all_notes(&project).await.unwrap_or_default();
                (project, trees, notes)
            });
        }
        while let Some(looked) = looking.join_next().await {
            let Ok((project, trees, notes)) = looked else { continue };
            for task in tasks.iter_mut().filter(|task| task.project_id.as_ref() == Some(&project)) {
                belong(task, &trees, &notes);
            }
        }
        let (said, copies) = {
            let inner = self.lock();
            (inner.store.words_about_tasks()?, inner.store.chats_in_copies()?)
        };
        let named = Named::new(&said);
        for task in tasks {
            task.chats = named.about(task);
            // Whoever works on its branch, also when nobody has named the task: an agent opens pull requests by itself.
            for (chat, folder) in &copies {
                if task.trees.contains(folder) && !task.chats.contains(chat) {
                    task.chats.push(chat.clone());
                }
            }
        }
        Ok(())
    }
}

/// How good a copy of a repository is for beginning something new: the folder that has its name, then any other clone, and last a working copy that
/// comes from one of those and was made for something else.
fn rank(folder: &Path, repository: &Repository) -> u8 {
    let own = repository.name.rsplit('/').next().unwrap_or_default();
    let has_its_name = folder.file_name().is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case(own));
    match folder.join(".git").is_file() {
        true => 2,
        false if has_its_name => 0,
        false => 1,
    }
}

fn best_first(mut places: Vec<(String, Repository, u8)>) -> Vec<(String, Repository)> {
    for at in 0..places.len() {
        let same = (at..places.len()).filter(|other| places[*other].1 == places[at].1);
        let best = same.min_by_key(|other| places[*other].2).unwrap_or(at);
        places[at..=best].rotate_right(1);
    }
    places.into_iter().map(|(project, repository, _)| (project, repository)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn of_several_copies_of_a_repository_the_one_that_all_others_come_from_is_the_first() {
        let of = |name: &str| Repository { host: "github.com".into(), name: name.into() };
        let place = |project: &str, name: &str, rank| (project.to_owned(), of(name), rank);
        // In the order of their use: a working copy for some task was used last.
        let places = vec![
            place("redesign", "a/site", 2),
            place("app", "a/app", 0),
            place("clone", "a/site", 1),
            place("site", "a/site", 0),
        ];
        let order = |places| best_first(places).into_iter().map(|(project, _)| project).collect::<Vec<_>>();
        assert_eq!(order(places), ["site", "clone", "redesign", "app"]);
        let places = vec![place("two", "a/site", 2), place("one", "a/site", 2)];
        assert_eq!(order(places), ["two", "one"], "where none is better, the one that was used last");
    }

    #[test]
    fn a_branch_belongs_to_the_task_whose_number_it_has() {
        for branch in ["12-link", "feature/12-link", "issue_12", "fix/#12", "12"] {
            assert!(names_number(branch, 12), "{branch}");
        }
        for branch in ["112-link", "v2.12", "release-1.12.0", "main", "feature/121"] {
            assert!(!names_number(branch, 12), "{branch}");
        }
    }

    fn issue(number: u64, project: Option<&str>) -> Task {
        Task {
            kind: Kind::Issue,
            number,
            title: String::new(),
            url: format!("https://github.com/studio/site/issues/{number}"),
            repository: "studio/site".into(),
            project_id: project.map(str::to_owned),
            labels: Vec::new(),
            assignees: Vec::new(),
            mine: false,
            asked: false,
            updated_at: String::new(),
            over: None,
            draft: false,
            review: None,
            checks: None,
            branch: None,
            with: Vec::new(),
            stands: Vec::new(),
            trees: Vec::new(),
            chats: Vec::new(),
            notes: Vec::new(),
        }
    }

    #[test]
    fn a_chat_is_about_a_task_that_it_names_by_its_number_here_or_by_its_address_anywhere() {
        let said = [
            ("late", "site", "Возьми #12 и #7."),
            (
                "by-address",
                "app",
                "{\"text\":\"Возьми задачу #1: Вход\\nhttps://github.com/studio/site/issues/12\\nСрочно\"}",
            ),
            ("other", "app", "Тоже #12, но в другом проекте"),
            ("late", "site", "Ещё раз про #12"),
            ("longer", "site", "#123 и https://github.com/studio/site/issues/123, и просто # 12"),
        ];
        let said = said.map(|(chat, project, words)| (chat.to_owned(), project.to_owned(), words.to_owned()));
        let named = Named::new(&said);
        assert_eq!(named.about(&issue(12, Some("site"))), ["late", "by-address"]);
        assert_eq!(named.about(&issue(12, None)), ["by-address"], "without a project a number says nothing");
        assert_eq!(named.about(&issue(123, Some("site"))), ["longer"]);
        assert_eq!(named.about(&issue(1, Some("app"))), ["by-address"]);
        assert!(named.about(&issue(3, Some("site"))).is_empty());
    }
}
