//! GitHub, as the program `gh` of this Mac sees it: which repository a folder is a copy of, many tasks with one question, and
//! the boards of a team. `gh` keeps the login. Two things are changed there, and only when the person does it: the column of a
//! card, and whether a task is theirs. What leaves this file could have come from another place as well: a task, a board, a column.

use std::path::Path;
use std::process::Output;
use std::time::Duration;

use serde_json::Value;
use tokio::process::Command;

use crate::boards::{Card, Column, ViewName};
use crate::cut;
use crate::days::GithubDay;
use crate::reading::{Changes, Comment, TaskText, Verdict};
use crate::store::now;
use crate::tasks::{Board, Checks, Kind, Lacks, Over, Stand, Task};
use crate::{program, say, trees, word};

/// GitHub itself gives up a question after ten seconds.
const PATIENCE: Duration = Duration::from_secs(30);
pub const HOST: &str = "github.com";
/// Nobody sits before it: no questions, no colours, and nothing about a newer version.
pub const QUIET: [(&str, &str); 3] = [("GH_PROMPT_DISABLED", "1"), ("GH_NO_UPDATE_NOTIFIER", "1"), ("NO_COLOR", "1")];

/// A repository, by the host it lies on and `owner/name`.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Repository {
    pub host: String,
    pub name: String,
}

/// The one that a folder is a copy of, chosen among its remotes as `gh` chooses.
pub async fn repository_of(folder: &Path) -> Option<Repository> {
    let remotes = trees::say(folder, &["remote", "-v"]).await.ok()?;
    let chosen = trees::say(folder, &["config", "--get-regexp", r"^remote\..*\.gh-resolved$"]).await;
    for Address { host, name, by_ssh } in addresses(&remotes, &chosen.unwrap_or_default()) {
        if let Some(host) = hub(&host, by_ssh).await {
            return Some(Repository { host, name });
        }
    }
    None
}

#[derive(PartialEq, Debug)]
struct Address {
    host: String,
    name: String,
    by_ssh: bool,
}

/// What the remotes lead to. The one that `gh repo set-default` has written down comes first, the others by their names.
fn addresses(remotes: &str, chosen: &str) -> Vec<Address> {
    let mut found: Vec<(usize, Address)> = Vec::new();
    for line in remotes.lines() {
        let Some((remote, (url, _))) =
            line.split_once('\t').and_then(|(remote, rest)| Some((remote, rest.split_once(" (fetch)")?)))
        else {
            continue;
        };
        let Some(mut address) = address(url) else { continue };
        let sign = format!("remote.{remote}.gh-resolved ");
        let chosen = chosen.lines().find_map(|line| line.strip_prefix(&sign));
        // It is either this one, "base", or another one on the same host.
        if let Some(other) = chosen.filter(|chosen| chosen.contains('/')) {
            address.name = other.trim().to_owned();
        }
        let by_name = ["upstream", "github", "origin"].iter().position(|name| *name == remote).unwrap_or(3);
        found.push((if chosen.is_some() { 0 } else { by_name + 1 }, address));
    }
    found.sort_by_key(|(place, _)| *place);
    found.into_iter().map(|(_, address)| address).collect()
}

/// Out of `https://github.com/owner/name.git`, `ssh://…` and `git@github.com:owner/name.git`. If somebody has written a login
/// into the address, it stays behind here and goes nowhere.
fn address(url: &str) -> Option<Address> {
    let (scheme, (host, path)) = match url.split_once("://") {
        Some((scheme, rest)) => (scheme, rest.split_once('/')?),
        None => ("ssh", url.split_once(':').filter(|(host, _)| !host.contains('/'))?),
    };
    let host = host.rsplit_once('@').map_or(host, |(_, host)| host);
    let host = host.split_once(':').map_or(host, |(host, _)| host).to_lowercase();
    let path = path.trim_matches('/');
    let (owner, name) = path.strip_suffix(".git").unwrap_or(path).split_once('/')?;
    if host.is_empty() || owner.is_empty() || name.is_empty() || name.contains('/') {
        return None;
    }
    Some(Address { host, name: format!("{owner}/{name}"), by_ssh: scheme.ends_with("ssh") })
}

/// Which GitHub that is, if it is one. Whoever has several accounts there gives them hosts of their own in the settings of ssh.
async fn hub(host: &str, by_ssh: bool) -> Option<String> {
    let known = known_hub(host);
    let is_plain = |letter: char| letter.is_ascii_alphanumeric() || "._-".contains(letter);
    // It becomes an argument of a program, so it has to be nothing but a name.
    if known.is_some() || !by_ssh || host.starts_with('-') || !host.chars().all(is_plain) {
        return known;
    }
    let mut run = program::command(&program::find("ssh")?);
    // Only says what the settings mean, and connects to nobody.
    run.args(["-G", host]);
    let said = program::ask(run, Duration::from_secs(5)).await.ok()?;
    let said = String::from_utf8_lossy(&said.stdout).into_owned();
    known_hub(said.lines().find_map(|line| line.strip_prefix("hostname "))?.trim())
}

fn known_hub(host: &str) -> Option<String> {
    if ["github.com", "www.github.com", "ssh.github.com"].contains(&host) || host.starts_with("github.com-") {
        return Some(HOST.to_owned());
    }
    let is_one = host.ends_with(".ghe.com") || host.contains('.') && host.split('.').any(|part| part == "github");
    is_one.then(|| host.to_owned())
}

/// Why there is no answer, in words for the person.
#[derive(Debug)]
pub struct Refused {
    pub words: String,
    /// The person can do something about it, and this is the command.
    pub lacks: Option<(Lacks, String)>,
    /// It was asked too often already.
    pub is_limit: bool,
}

impl Refused {
    fn plain(words: impl Into<String>) -> Self {
        Self { words: words.into(), lacks: None, is_limit: false }
    }

    fn lacks(what: Lacks, words: &str, command: String) -> Self {
        Self { lacks: Some((what, command)), ..Self::plain(words) }
    }
}

/// The answer to one question.
#[derive(Default, Debug)]
pub struct Reply {
    /// Who the person is there.
    pub me: String,
    pub tasks: Vec<Task>,
    pub boards: Vec<Board>,
    /// `gh` may not read boards, so nobody knows where the tasks stand.
    pub is_blind: bool,
    /// What the repositories that were asked about are called now. Missing where the person cannot see one.
    pub names: Vec<Option<String>>,
    /// How many points the person has left in this hour. Whatever else asks GitHub for them lives on the same ones.
    pub left: Option<u64>,
}

/// Everything that is on the person, wherever it lies: assigned to them, opened by them, waiting for their review. Beside it
/// the names that `known` repositories have now: one that has moved still answers to its old name.
pub async fn mine(host: &str, folder: &Path, known: &[&str]) -> Result<Reply, Refused> {
    let mut variables: Vec<(String, String)> = Vec::new();
    let mut names = String::new();
    for (place, name) in known.iter().enumerate() {
        let (owner, name) = name.split_once('/').unwrap_or_default();
        names += &format!("p{place}: repository(owner: $o{place}, name: $n{place}) {{ nameWithOwner }}\n");
        variables.extend([(format!("o{place}"), owner.to_owned()), (format!("n{place}"), name.to_owned())]);
    }
    let searches =
        [("open", 60, "assignee:@me"), ("own", 30, "is:pr author:@me"), ("asked", 30, "is:pr review-requested:@me")];
    let mut lists = String::new();
    for (name, most, whose) in searches {
        lists +=
            &format!("{name}: search(query: ${name}, type: ISSUE, first: {most}) {{ nodes {{ ...issue ...pull }} }}\n");
        variables.push((name.to_owned(), format!("is:open archived:false {whose} sort:updated-desc")));
    }
    let (answer, is_blind) = ask_about_boards(host, folder, &format!("{lists}{names}"), &variables).await?;
    let data = &answer["data"];
    if !searches.iter().all(|(name, ..)| data[name]["nodes"].is_array()) {
        return Err(refused(host, &answer, ""));
    }
    let mut reply = read(&answer, is_blind);
    for (name, ..) in searches {
        for task in nodes(&data[name]).filter_map(|node| task(node, &reply.me)) {
            // The same one can be on the person in several ways.
            let place = reply.tasks.iter().position(|known| known.url == task.url).unwrap_or_else(|| {
                reply.tasks.push(task);
                reply.tasks.len() - 1
            });
            reply.tasks[place].asked |= name == "asked";
        }
        reply.boards.extend(boards(nodes(&data[name])));
    }
    reply.names =
        (0..known.len()).map(|place| data[format!("p{place}")]["nameWithOwner"].as_str().map(str::to_owned)).collect();
    tidy(&mut reply.boards);
    Ok(reply)
}

/// What the person has done there in the last year: who that is, how much in all, and on which day.
pub async fn days(host: &str, folder: &Path) -> Result<(String, u32, Vec<GithubDay>), Refused> {
    let question = "query { viewer { login contributionsCollection { contributionCalendar { totalContributions \
        weeks { contributionDays { date contributionCount } } } } } }";
    let answer = run(host, folder, question, &[]).await?;
    let me = &answer["data"]["viewer"];
    let calendar = &me["contributionsCollection"]["contributionCalendar"];
    let weeks = calendar["weeks"].as_array().ok_or_else(|| refused(host, &answer, ""))?;
    let number = |value: &Value| value.as_u64().and_then(|many| u32::try_from(many).ok()).unwrap_or_default();
    let days = weeks.iter().flat_map(|week| week["contributionDays"].as_array().into_iter().flatten());
    let days = days.map(|day| GithubDay { day: text(&day["date"]), many: number(&day["contributionCount"]) }).collect();
    Ok((text(&me["login"]), number(&calendar["totalContributions"]), days))
}

/// All that is open in a repository.
pub async fn open_in(repository: &Repository, folder: &Path) -> Result<Reply, Refused> {
    const NEWEST: &str = "states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }";
    let (owner, name) = repository.name.split_once('/').unwrap_or_default();
    let lists = format!(
        "asked: search(query: $asked, type: ISSUE, first: 50) {{ nodes {{ ... on PullRequest {{ url }} }} }}
        repository(owner: $owner, name: $name) {{
            issues(first: 80, {NEWEST}) {{ nodes {{ ...issue }} }}
            pullRequests(first: 50, {NEWEST}) {{ nodes {{ ...pull }} }}
        }}"
    );
    let asked = format!("repo:{} is:open is:pr review-requested:@me", repository.name);
    let variables = [("owner", owner), ("name", name), ("asked", asked.as_str())];
    let variables = variables.map(|(name, value)| (name.to_owned(), value.to_owned()));
    let (answer, is_blind) = ask_about_boards(&repository.host, folder, &lists, &variables).await?;
    let data = &answer["data"];
    if data["repository"].is_null() {
        let me = text(&data["viewer"]["login"]);
        return Err(Refused::plain(say!(
            "Аккаунт {} не видит репозиторий {}",
            "The account {} cannot see the repository {}",
            me,
            repository.name
        )));
    }
    let mut reply = read(&answer, is_blind);
    let asked: Vec<String> = nodes(&data["asked"]).map(|node| text(&node["url"])).collect();
    for list in ["issues", "pullRequests"].map(|name| &data["repository"][name]) {
        reply.tasks.extend(nodes(list).filter_map(|node| task(node, &reply.me)));
        reply.boards.extend(boards(nodes(list)));
    }
    for task in &mut reply.tasks {
        task.asked = asked.contains(&task.url);
    }
    tidy(&mut reply.boards);
    Ok(reply)
}

/// Tasks that are over since a day (`2026-12-24`). `whose` are words of a search: the person, or some repositories.
pub async fn over_since(host: &str, folder: &Path, day: &str, whose: &Whose) -> Result<Reply, Refused> {
    let (issues, pulls) = match whose {
        Whose::Mine => ("assignee:@me".to_owned(), "author:@me".to_owned()),
        Whose::In(names) => {
            let within: String = names.iter().map(|name| format!(" repo:{name}")).collect();
            (within.clone(), within)
        }
    };
    let list = |name: &str| {
        format!("{name}: search(query: ${name}, type: ISSUE, first: 50) {{ nodes {{ ...issue ...pull }} }}\n")
    };
    let lists = ["issues", "pulls"].map(list).concat();
    let variables = [
        ("issues".to_owned(), format!("is:issue is:closed archived:false closed:>={day} sort:updated-desc {issues}")),
        ("pulls".to_owned(), format!("is:pr is:closed archived:false closed:>={day} sort:updated-desc {pulls}")),
    ];
    let (answer, is_blind) = ask_about_boards(host, folder, &lists, &variables).await?;
    let mut reply = read(&answer, is_blind);
    for list in ["issues", "pulls"].map(|name| &answer["data"][name]) {
        reply.tasks.extend(nodes(list).filter_map(|node| task(node, &reply.me)));
    }
    Ok(reply)
}

pub enum Whose {
    Mine,
    /// `owner/name` of repositories.
    In(Vec<String>),
}

/// How a board looks there.
#[derive(Clone, Debug)]
pub struct Frame {
    pub title: String,
    pub url: String,
    /// Those that show columns, in the order of the team. There is one at least.
    views: Vec<View>,
}

/// One way of the team to look at its board: the field that makes the columns, and what it lets through.
#[derive(Clone, Debug)]
pub struct View {
    pub id: String,
    pub name: String,
    field: String,
    field_name: String,
    pub columns: Vec<Column>,
    pub filter: String,
}

impl Frame {
    /// The one that is asked for. A team can take one away, and then it is the first one again.
    pub fn view(&self, id: &str) -> &View {
        self.views.iter().find(|view| view.id == id).unwrap_or(&self.views[0])
    }

    /// What the team calls them.
    pub fn names(&self) -> Vec<ViewName> {
        self.views.iter().map(|View { id, name, .. }| ViewName { id: id.clone(), name: name.clone() }).collect()
    }
}

/// Ids and places in a list, as GitHub gives them, become a part of the question.
fn is_id(text: &str) -> bool {
    !text.is_empty() && text.chars().all(|letter| letter.is_ascii_alphanumeric() || "_-=+/".contains(letter))
}

fn unknown_board() -> Refused {
    Refused::plain(word!("Этой доски больше нет, или она тебе не видна", "This board is gone, or you cannot see it"))
}

pub async fn frame(host: &str, folder: &Path, board: &str) -> Result<Frame, Refused> {
    if !is_id(board) {
        return Err(unknown_board());
    }
    let lists = format!(
        "node(id: \"{board}\") {{ ... on ProjectV2 {{ title url field(name: \"Status\") {{ ...column }}
            views(first: 20) {{ nodes {{ id name layout filter
                verticalGroupByFields(first: 1) {{ nodes {{ ...column }} }} }} }} }} }}"
    );
    const COLUMN: &str = "fragment column on ProjectV2FieldConfiguration { \
        ... on ProjectV2SingleSelectField { id name options { id name color } } }";
    let answer = ask(host, folder, &lists, COLUMN, &[]).await?;
    let board = &answer["data"]["node"];
    if board.is_null() {
        return Err(unknown_board());
    }
    let is_board = |view: &&Value| view["layout"] == "BOARD_LAYOUT" && !by(view)["options"].is_null();
    let mut views: Vec<View> = nodes(&board["views"]).filter(is_board).map(|view| seen_by(view, by(view))).collect();
    if views.is_empty() {
        // A team that only has tables. The usual field makes columns all the same.
        views.push(seen_by(&Value::Null, &board["field"]));
    }
    Ok(Frame { title: text(&board["title"]), url: text(&board["url"]), views })
}

fn seen_by(view: &Value, field: &Value) -> View {
    let columns = field["options"].as_array().into_iter().flatten().map(|option| Column {
        id: text(&option["id"]),
        name: text(&option["name"]),
        color: option["color"].as_str().map(str::to_lowercase),
    });
    View {
        id: text(&view["id"]),
        name: text(&view["name"]),
        field: text(&field["id"]),
        field_name: text(&field["name"]),
        columns: columns.collect(),
        filter: text(&view["filter"]),
    }
}

/// The field by which a view makes its columns.
fn by(view: &Value) -> &Value {
    &view["verticalGroupByFields"]["nodes"][0]
}

/// Some cards of a board, in the order that the team has given them.
pub struct Sheet {
    pub cards: Vec<Card>,
    /// How many there are in all.
    pub all: usize,
    /// Where the next ones begin.
    pub next: Option<String>,
}

pub async fn cards(
    host: &str,
    folder: &Path,
    board: &str,
    view: &View,
    everybody: bool,
    after: Option<&str>,
) -> Result<Sheet, Refused> {
    if !is_id(board) || after.is_some_and(|after| !is_id(after)) {
        return Err(unknown_board());
    }
    let after = after.map(|after| format!("after: \"{after}\", ")).unwrap_or_default();
    let lists = format!(
        "node(id: \"{board}\") {{ ... on ProjectV2 {{
            items(first: 100, {after}query: $filter, orderBy: {{ field: POSITION, direction: ASC }}) {{
                totalCount pageInfo {{ hasNextPage endCursor }}
                nodes {{ id isArchived
                    fieldValueByName(name: $field) {{ ... on ProjectV2ItemFieldSingleSelectValue {{ optionId }} }}
                    content {{ ...issue ...pull ... on DraftIssue {{ __typename title }} }} }} }} }} }}"
    );
    let mine = if everybody { "" } else { " assignee:@me" };
    let variables = [
        ("filter".to_owned(), format!("{}{mine}", view.filter)),
        ("field".to_owned(), if view.field_name.is_empty() { "Status".to_owned() } else { view.field_name.clone() }),
    ];
    let answer = ask(host, folder, &lists, &pieces(false), &variables).await?;
    let items = &answer["data"]["node"]["items"];
    if items.is_null() {
        return Err(unknown_board());
    }
    let me = text(&answer["data"]["viewer"]["login"]);
    let read = nodes(items).filter(|item| item["isArchived"] != true).filter_map(|item| {
        let content = &item["content"];
        let note = (content["__typename"] == "DraftIssue").then(|| text(&content["title"]));
        let task = task(content, &me);
        // What the person may not see stands there without anything in it.
        (note.is_some() || task.is_some()).then(|| Card {
            id: text(&item["id"]),
            column: item["fieldValueByName"]["optionId"].as_str().map(str::to_owned),
            task,
            note,
        })
    });
    let pages = &items["pageInfo"];
    Ok(Sheet {
        cards: read.collect(),
        all: items["totalCount"].as_u64().and_then(|all| usize::try_from(all).ok()).unwrap_or_default(),
        next: pages["endCursor"].as_str().filter(|_| pages["hasNextPage"] == true).map(str::to_owned),
    })
}

/// What GitHub has to be told to put a card into another column, or into none. Whatever does not fit is not even asked.
pub fn change_of(board: &str, view: &View, card: &str, column: Option<&str>) -> Result<String, Refused> {
    let is_known = column.is_none_or(|column| view.columns.iter().any(|one| one.id == column));
    if ![board, card, &view.field].into_iter().all(is_id) || !is_known {
        return Err(unknown_board());
    }
    let place = format!("projectId: \"{board}\", itemId: \"{card}\", fieldId: \"{}\"", view.field);
    Ok(match column {
        Some(column) => {
            format!(
                "updateProjectV2ItemFieldValue(input: {{ {place}, value: {{ singleSelectOptionId: \"{column}\" }} }})"
            )
        }
        None => format!("clearProjectV2ItemFieldValue(input: {{ {place} }})"),
    })
}

/// Does what `change_of` says. The whole team sees it.
pub async fn move_card(host: &str, folder: &Path, change: &str) -> Result<(), Refused> {
    match run(host, folder, &format!("mutation {{ {change} {{ projectV2Item {{ id }} }} }}"), &[]).await {
        Ok(_) => Ok(()),
        Err(Refused { lacks: Some((Lacks::Boards, _)), .. }) => {
            let words = word!("У программы gh нет права менять доски", "The program gh may not change boards");
            Err(Refused::lacks(Lacks::Moves, words, format!("gh auth refresh{} --scopes project", on(host))))
        }
        Err(refused) => Err(refused),
    }
}

/// How much of what was said comes with a task. Whoever wants the beginning of a very long talk reads it on GitHub.
const SAID: usize = 50;

/// Which task that is: `https://github.com/studio/site/issues/12`, also with a comment behind it.
pub fn place_of(url: &str) -> Option<(Repository, u64)> {
    let parts: Vec<&str> = url.strip_prefix("https://")?.split(['/', '?', '#']).collect();
    let [host, owner, name, "issues" | "pull", number, ..] = parts[..] else { return None };
    if ![host, owner, name].into_iter().all(is_name) {
        return None;
    }
    Some((Repository { host: host.to_lowercase(), name: format!("{owner}/{name}") }, number.parse().ok()?))
}

/// It becomes an argument of a program and a part of an address.
fn is_name(text: &str) -> bool {
    !text.is_empty()
        && !text.starts_with(['-', '.'])
        && text.chars().all(|letter| letter.is_ascii_alphanumeric() || "-_.".contains(letter))
}

/// A task with what is written in it.
pub async fn read_task(repository: &Repository, folder: &Path, number: u64) -> Result<TaskText, Refused> {
    const BY: &str = "author { __typename login }";
    let (owner, name) = repository.name.split_once('/').unwrap_or_default();
    let written = format!(
        "createdAt body {BY} comments(last: {SAID}) {{ totalCount nodes {{ id createdAt isMinimized body {BY} }} }}"
    );
    let lists = format!(
        "repository(owner: $owner, name: $name) {{ issueOrPullRequest(number: {number}) {{ ...issue ...pull
            ... on Issue {{ {written} }}
            ... on PullRequest {{ {written} additions deletions changedFiles reviewThreads(first: 1) {{ totalCount }}
                reviews(last: {SAID}) {{ nodes {{ id submittedAt state body {BY} }} }} }} }} }}"
    );
    let variables = [("owner".to_owned(), owner.to_owned()), ("name".to_owned(), name.to_owned())];
    let (answer, _) = ask_about_boards(&repository.host, folder, &lists, &variables).await?;
    let me = text(&answer["data"]["viewer"]["login"]);
    let of = &answer["data"]["repository"]["issueOrPullRequest"];
    let task = task(of, &me).ok_or_else(gone)?;
    let comments = nodes(&of["comments"]).filter(|one| one["isMinimized"] != true).map(|one| comment(one, "createdAt"));
    // Whoever only writes beside lines of the code leaves a review without a word, and one that was not sent yet has no time.
    let reviews = nodes(&of["reviews"]).filter(|one| one["submittedAt"].is_string()).filter_map(|one| {
        let verdict = match one["state"].as_str() {
            Some("APPROVED") => Some(Verdict::Approved),
            Some("CHANGES_REQUESTED") => Some(Verdict::Changes),
            _ => None,
        };
        let review = Comment { verdict, ..comment(one, "submittedAt") };
        (verdict.is_some() || !review.body.trim().is_empty()).then_some(review)
    });
    let mut said: Vec<Comment> = comments.chain(reviews).collect();
    said.sort_by(|a, b| a.at.cmp(&b.at));
    let count = |value: &Value| value.as_u64().unwrap_or_default();
    Ok(TaskText {
        at: now(),
        author: of["author"]["login"].as_str().map(str::to_owned),
        created_at: text(&of["createdAt"]),
        body: text(&of["body"]),
        comments: said,
        earlier: count(&of["comments"]["totalCount"]).saturating_sub(nodes(&of["comments"]).count() as u64),
        changes: (task.kind == Kind::Pull).then(|| Changes {
            files: count(&of["changedFiles"]),
            added: count(&of["additions"]),
            removed: count(&of["deletions"]),
            remarks: count(&of["reviewThreads"]["totalCount"]),
        }),
        task,
        me,
    })
}

/// Puts the person on a task, or takes them off it. The team sees it, and GitHub tells those who follow the task.
pub async fn assign(repository: &Repository, folder: &Path, number: u64, is_theirs: bool) -> Result<(), Refused> {
    let host = &repository.host;
    let (owner, name) = repository.name.split_once('/').unwrap_or_default();
    let who = format!(
        "viewer {{ id }} repository(owner: $owner, name: $name) {{ issueOrPullRequest(number: {number}) {{
            ... on Issue {{ id }} ... on PullRequest {{ id }} }} }}"
    );
    let variables = [("owner".to_owned(), owner.to_owned()), ("name".to_owned(), name.to_owned())];
    let answer = ask(host, folder, &who, "", &variables).await?;
    let person = text(&answer["data"]["viewer"]["id"]);
    let task = text(&answer["data"]["repository"]["issueOrPullRequest"]["id"]);
    if ![&person, &task].into_iter().all(|id| is_id(id)) {
        return Err(gone());
    }
    let change = if is_theirs { "addAssigneesToAssignable" } else { "removeAssigneesFromAssignable" };
    let input = format!("input: {{ assignableId: \"{task}\", assigneeIds: [\"{person}\"] }}");
    run(host, folder, &format!("mutation {{ {change}({input}) {{ assignable {{ __typename }} }} }}"), &[]).await?;
    Ok(())
}

fn gone() -> Refused {
    Refused::plain(word!("Этой задачи больше нет, или она тебе не видна", "This task is gone, or you cannot see it"))
}

fn comment(of: &Value, when: &str) -> Comment {
    Comment {
        id: text(&of["id"]),
        author: of["author"]["login"].as_str().map(str::to_owned),
        bot: of["author"]["__typename"] == "Bot",
        at: text(&of[when]),
        body: text(&of["body"]),
        verdict: None,
    }
}

/// Where a picture lies that somebody has put into a text there. The login goes along only to the host itself: `gh` leaves it out
/// for any other, also when it is led on to one.
pub fn host_of_picture(url: &str) -> Option<&str> {
    let (host, path) = url.strip_prefix("https://")?.split_once('/')?;
    let parts: Vec<&str> = path.split('/').collect();
    let is_there = match parts[..] {
        ["user-attachments", "assets", id] => is_name(id),
        [owner, name, "assets", number, id] => [owner, name, number, id].into_iter().all(is_name),
        _ => false,
    };
    (is_there && is_name(host)).then_some(host)
}

pub async fn picture(folder: &Path, url: &str) -> Result<Vec<u8>, Refused> {
    let mut run = program(folder)?;
    run.args(["api", url]);
    let said = program::ask(run, PATIENCE).await.map_err(|_| Refused::plain(too_slow()))?;
    if said.status.success() {
        return Ok(said.stdout);
    }
    Err(refused(HOST, &Value::Null, &String::from_utf8_lossy(&said.stderr)))
}

fn read(answer: &Value, is_blind: bool) -> Reply {
    let data = &answer["data"];
    let left = data["rateLimit"]["remaining"].as_u64();
    Reply { me: text(&data["viewer"]["login"]), is_blind, left, ..Reply::default() }
}

/// Reading a board needs a right of its own, and without it GitHub refuses the whole question. Then the tasks come without
/// saying where they stand.
async fn ask_about_boards(
    host: &str,
    folder: &Path,
    lists: &str,
    variables: &[(String, String)],
) -> Result<(Value, bool), Refused> {
    match ask(host, folder, lists, &pieces(true), variables).await {
        Err(Refused { lacks: Some((Lacks::Boards, _)), .. }) => {
            Ok((ask(host, folder, lists, &pieces(false), variables).await?, true))
        }
        said => Ok((said?, false)),
    }
}

/// `pieces` are the fragments that `lists` speak of.
async fn ask(
    host: &str,
    folder: &Path,
    lists: &str,
    pieces: &str,
    variables: &[(String, String)],
) -> Result<Value, Refused> {
    let types: String = variables.iter().map(|(name, _)| format!("${name}: String! ")).collect();
    let types = if types.is_empty() { types } else { format!("({types})") };
    let question = format!("query{types} {{ viewer {{ login }} rateLimit {{ remaining }}\n{lists} }}\n{pieces}");
    run(host, folder, &question, variables).await
}

/// `gh`, in a folder that belongs to no repository, so that it asks only about what it is told.
fn program(folder: &Path) -> Result<Command, Refused> {
    cut::ask_for_the_net().map_err(|why| Refused::plain(why.to_string()))?;
    let program = program::find("gh").ok_or_else(|| {
        let words = word!(
            "На этом Mac нет программы gh, а задачи приходят через неё",
            "The program gh is not on this Mac, and tasks come through it"
        );
        Refused::lacks(Lacks::Program, words, "brew install gh".into())
    })?;
    let mut run = program::command(&program);
    run.current_dir(folder).envs(QUIET);
    Ok(run)
}

async fn run(host: &str, folder: &Path, question: &str, variables: &[(String, String)]) -> Result<Value, Refused> {
    let mut run = program(folder)?;
    run.args(["api", "graphql", "--hostname", host, "-f", &format!("query={question}")]);
    for (name, value) in variables {
        run.args(["-f", &format!("{name}={value}")]);
    }
    let said = program::ask(run, PATIENCE).await.map_err(|_| Refused::plain(too_slow()))?;
    heard(host, &said)
}

/// What is asked about a task.
fn pieces(with_boards: bool) -> String {
    const BOTH: &str = "__typename number title url state updatedAt repository { nameWithOwner } \
        labels(first: 8) { nodes { name } } assignees(first: 6) { nodes { login } }";
    let stands = if with_boards {
        "projectItems(first: 5) { nodes { id isArchived project { id title url closed } \
        fieldValueByName(name: \"Status\") { ... on ProjectV2ItemFieldSingleSelectValue { name color } } } }"
    } else {
        ""
    };
    format!(
        "fragment issue on Issue {{ {BOTH} closedByPullRequestsReferences(first: 5) {{ nodes {{ number }} }} {stands} }}
        fragment pull on PullRequest {{ {BOTH} isDraft reviewDecision headRefName author {{ login }} \
        statusCheckRollup {{ state }} closingIssuesReferences(first: 5) {{ nodes {{ number }} }} {stands} }}"
    )
}

fn heard(host: &str, said: &Output) -> Result<Value, Refused> {
    let answer: Value = serde_json::from_slice(&said.stdout).unwrap_or_default();
    // A repository can be missing, and everything else has come all the same.
    if answer["data"].as_object().is_some_and(|data| data.values().any(|part| !part.is_null())) {
        return Ok(answer);
    }
    Err(refused(host, &answer, &String::from_utf8_lossy(&said.stderr)))
}

/// Reading a board needs a right of its own. Whoever has signed in without it has to ask for it.
pub fn blind(host: &str) -> Refused {
    let words = word!(
        "Статусы не видны: у программы gh нет права читать доски",
        "The statuses are hidden: the program gh may not read boards"
    );
    Refused::lacks(Lacks::Boards, words, format!("gh auth refresh{} --scopes read:project", on(host)))
}

/// Only a host that is not the usual one has to be named.
fn on(host: &str) -> String {
    if host == HOST { String::new() } else { format!(" --hostname {host}") }
}

fn too_slow() -> &'static str {
    word!("GitHub не успел ответить", "GitHub took too long to answer")
}

/// `complaint` is what `gh` has said beside the answer.
fn refused(host: &str, answer: &Value, complaint: &str) -> Refused {
    let error = &answer["errors"][0];
    let message = error["message"].as_str().or(answer["message"].as_str()).unwrap_or_default();
    let says = |signs: &[&str]| signs.iter().any(|sign| message.contains(sign) || complaint.contains(sign));
    if error["type"] == "INSUFFICIENT_SCOPES" {
        return blind(host);
    }
    if says(&["gh auth login", "Bad credentials"]) {
        let words = if says(&["Bad credentials"]) {
            word!("GitHub больше не принимает вход программы gh", "GitHub no longer accepts the sign-in of gh")
        } else {
            word!("Программа gh не вошла в GitHub", "The program gh is not signed in to GitHub")
        };
        // The right to read boards comes along, so that nobody has to do it twice.
        return Refused::lacks(Lacks::Login, words, format!("gh auth login{} --scopes read:project", on(host)));
    }
    if error["type"] == "RATE_LIMITED" || says(&["rate limit"]) {
        let words = word!(
            "GitHub просит подождать: за этот час его спросили слишком много раз",
            "GitHub asks to wait: it was asked too often in this hour"
        );
        return Refused { is_limit: true, ..Refused::plain(words) };
    }
    if says(&["error connecting to", "dial tcp", "no such host", "connection refused", "network is unreachable"]) {
        return Refused::plain(word!("Нет связи с GitHub", "GitHub cannot be reached"));
    }
    // It drops a question after ten seconds and says nothing at all.
    if says(&["unexpected end of JSON input", "HTTP 502", "HTTP 504", "timeout"]) {
        return Refused::plain(too_slow());
    }
    let first = complaint.lines().find(|line| !line.trim().is_empty()).unwrap_or_default().trim_start_matches("gh: ");
    let reason = if message.is_empty() { first } else { message };
    let reason = if reason.is_empty() { word!("без причины", "no reason given") } else { reason };
    Refused::plain(say!("GitHub не ответил: {}", "GitHub did not answer: {}", reason))
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

fn nodes(list: &Value) -> impl Iterator<Item = &Value> {
    list["nodes"].as_array().into_iter().flatten()
}

fn names(list: &Value, key: &str) -> Vec<String> {
    nodes(list).map(|one| text(&one[key])).filter(|name| !name.is_empty()).collect()
}

fn task(of: &Value, me: &str) -> Option<Task> {
    let (kind, others) = match of["__typename"].as_str()? {
        "Issue" => (Kind::Issue, "closedByPullRequestsReferences"),
        "PullRequest" => (Kind::Pull, "closingIssuesReferences"),
        _ => return None,
    };
    let assignees = names(&of["assignees"], "login");
    let has_opened = kind == Kind::Pull && of["author"]["login"] == me;
    Some(Task {
        kind,
        number: of["number"].as_u64()?,
        title: text(&of["title"]),
        url: text(&of["url"]),
        repository: text(&of["repository"]["nameWithOwner"]),
        project_id: None,
        labels: names(&of["labels"], "name"),
        mine: !me.is_empty() && (has_opened || assignees.iter().any(|login| login == me)),
        asked: false,
        assignees,
        updated_at: text(&of["updatedAt"]),
        over: match of["state"].as_str() {
            Some("MERGED") => Some(Over::Merged),
            Some("CLOSED") => Some(Over::Closed),
            _ => None,
        },
        draft: of["isDraft"] == true,
        review: of["reviewDecision"].as_str().map(str::to_owned),
        checks: match of["statusCheckRollup"]["state"].as_str() {
            Some("SUCCESS") => Some(Checks::Good),
            Some("FAILURE" | "ERROR") => Some(Checks::Bad),
            Some(_) => Some(Checks::Going),
            None => None,
        },
        branch: of["headRefName"].as_str().map(str::to_owned),
        with: nodes(&of[others]).filter_map(|one| one["number"].as_u64()).collect(),
        stands: on_boards(of)
            .map(|item| Stand {
                board: text(&item["project"]["id"]),
                card: text(&item["id"]),
                column: item["fieldValueByName"]["name"].as_str().map(str::to_owned),
                color: item["fieldValueByName"]["color"].as_str().map(str::to_lowercase),
            })
            .collect(),
        trees: Vec::new(),
        chats: Vec::new(),
        notes: Vec::new(),
    })
}

/// Where it stands. What was put away there, and what stands on a closed board, is over.
fn on_boards(task: &Value) -> impl Iterator<Item = &Value> {
    let is_seen = |item: &&Value| {
        item["project"]["id"].is_string() && item["isArchived"] != true && item["project"]["closed"] != true
    };
    nodes(&task["projectItems"]).filter(is_seen)
}

fn boards<'a>(tasks: impl Iterator<Item = &'a Value>) -> impl Iterator<Item = Board> {
    let boards = tasks.flat_map(on_boards).map(|item| &item["project"]);
    boards.map(|board| Board { id: text(&board["id"]), title: text(&board["title"]), url: text(&board["url"]) })
}

fn tidy(boards: &mut Vec<Board>) {
    boards.sort_by(|a, b| (&a.title, &a.id).cmp(&(&b.title, &b.id)));
    boards.dedup_by(|a, b| a.id == b.id);
}

#[cfg(test)]
mod tests {
    use std::os::unix::process::ExitStatusExt as _;

    use serde_json::json;

    use super::*;

    fn said(code: i32, out: &str, complaint: &str) -> Output {
        Output { status: std::process::ExitStatus::from_raw(code << 8), stdout: out.into(), stderr: complaint.into() }
    }

    #[test]
    fn a_repository_is_found_in_every_way_to_write_its_address() {
        for url in [
            "https://github.com/studio/site.git",
            "https://github.com/studio/site",
            "https://www.github.com/studio/site/",
            "https://somebody:a-login@github.com/studio/site.git",
            "git@github.com:studio/site.git",
            "ssh://git@github.com/studio/site.git",
            "ssh://git@ssh.github.com:443/studio/site.git",
            "git@github.com-work:studio/site.git",
        ] {
            let address = address(url).unwrap_or_else(|| panic!("{url}"));
            assert_eq!(
                (known_hub(&address.host).as_deref(), address.name.as_str()),
                (Some(HOST), "studio/site"),
                "{url}"
            );
        }
        for url in
            ["/Volumes/Disk/site.git", "../site", "file:///Users/me/site.git", "https://github.com/studio", "host:site"]
        {
            assert_eq!(address(url), None, "{url}");
        }
        assert_eq!(known_hub("github.studio.example").as_deref(), Some("github.studio.example"));
        assert_eq!(known_hub("studio.ghe.com").as_deref(), Some("studio.ghe.com"));
        for other in ["gitlab.com", "bitbucket.org", "notgithub.com", "work"] {
            assert_eq!(known_hub(other), None, "{other}");
        }
    }

    #[test]
    fn of_several_remotes_the_one_counts_that_gh_would_take() {
        let remotes = "backup\thttps://github.com/me/backup.git (fetch)\nbackup\thttps://github.com/me/backup.git (push)\n\
            origin\tgit@github.com:me/site.git (fetch) [blob:none]\norigin\tgit@github.com:me/site.git (push)\n\
            upstream\thttps://github.com/studio/site.git (fetch)\nupstream\thttps://github.com/studio/site.git (push)\n";
        let first = |chosen: &str| addresses(remotes, chosen).into_iter().next().unwrap().name;
        assert_eq!(first(""), "studio/site");
        assert_eq!(first("remote.origin.gh-resolved base\n"), "me/site");
        assert_eq!(first("remote.origin.gh-resolved other/site\n"), "other/site");
        assert_eq!(addresses(remotes, "").len(), 3);
    }

    /// Word by word what `gh` 2.101.0 has said on 24 December 2026.
    #[test]
    fn whoever_is_refused_is_told_what_is_missing_and_what_to_do() {
        let of = |said: Output| heard(HOST, &said).unwrap_err();
        let away = "To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.\n";
        let refused = of(said(4, "", away));
        assert_eq!(
            refused.lacks,
            Some((Lacks::Login, "gh auth login --scopes read:project".into())),
            "{}",
            refused.words
        );
        let forgotten =
            r#"{"message": "Bad credentials", "documentation_url": "https://docs.github.com/rest", "status": "401"}"#;
        let refused = of(said(1, forgotten, "gh: Bad credentials (HTTP 401)\n"));
        assert_eq!(
            refused.lacks,
            Some((Lacks::Login, "gh auth login --scopes read:project".into())),
            "{}",
            refused.words
        );
        let scopes = "Your token has not been granted the required scopes to execute this query. The 'projectItems' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'repo'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.";
        let blind =
            json!({"errors":[{"type":"INSUFFICIENT_SCOPES","locations":[{"line":1,"column":24}],"message":scopes}]});
        let refused = of(said(1, &blind.to_string(), &format!("gh: {scopes}\n")));
        let command = "gh auth refresh --scopes read:project";
        assert_eq!(refused.lacks, Some((Lacks::Boards, command.into())));
        for (complaint, words) in [
            (
                "Post \"https://api.github.com/graphql\": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused\n",
                "Нет связи с GitHub",
            ),
            (
                "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\n",
                "Нет связи с GitHub",
            ),
            ("unexpected end of JSON input\n", "GitHub не успел ответить"),
            ("gh: Something new\n", "GitHub не ответил: Something new"),
            ("", "GitHub не ответил: без причины"),
        ] {
            let refused = of(said(1, "", complaint));
            assert_eq!((refused.words.as_str(), refused.lacks), (words, None), "{complaint}");
        }
        let elsewhere = heard("github.studio.example", &said(4, "", away)).unwrap_err();
        assert_eq!(elsewhere.lacks.unwrap().1, "gh auth login --hostname github.studio.example --scopes read:project");
    }

    #[test]
    fn one_repository_that_is_not_there_takes_nothing_from_the_others() {
        let answer = r#"{"data":{"viewer":{"login":"me"},"p0":null,"p1":{"nameWithOwner":"studio/site"}},"errors":[{"type":"NOT_FOUND","path":["p0"],"locations":[{"line":3,"column":3}],"message":"Could not resolve to a Repository with the name 'me/gone'."}]}"#;
        let answer =
            heard(HOST, &said(1, answer, "gh: Could not resolve to a Repository with the name 'me/gone'.\n")).unwrap();
        assert_eq!(answer["data"]["p1"]["nameWithOwner"], "studio/site");
    }

    fn pull() -> Value {
        json!({
            "__typename": "PullRequest", "number": 41, "title": "Вход по ссылке", "url": "https://github.com/studio/site/pull/41",
            "updatedAt": "2026-12-23T10:00:00Z", "repository": { "nameWithOwner": "studio/site" }, "isDraft": true,
            "reviewDecision": null, "headRefName": "12-link", "author": { "login": "me" }, "statusCheckRollup": { "state": "PENDING" },
            "labels": { "nodes": [{ "name": "ui" }] }, "assignees": { "nodes": [] },
            "closingIssuesReferences": { "nodes": [{ "number": 12 }] },
            "projectItems": { "nodes": [
                { "id": "PVTI_1", "isArchived": false, "project": { "id": "PVT_1", "title": "Site", "url": "https://github.com/orgs/studio/projects/1", "closed": false },
                  "fieldValueByName": { "name": "In review", "color": "PURPLE" } },
                { "id": "PVTI_2", "isArchived": false, "project": { "id": "PVT_2", "title": "Alpha", "url": "https://github.com/orgs/studio/projects/2", "closed": false },
                  "fieldValueByName": null },
                { "isArchived": true, "project": { "id": "PVT_3", "title": "Old", "url": "", "closed": false }, "fieldValueByName": null },
                { "isArchived": false, "project": { "id": "PVT_4", "title": "Closed", "url": "", "closed": true }, "fieldValueByName": null },
                { "isArchived": false, "project": null, "fieldValueByName": null },
            ] },
        })
    }

    #[test]
    fn a_task_is_read_as_github_writes_it() {
        let task = task(&pull(), "me").unwrap();
        assert_eq!(
            (task.number, task.draft, task.review.as_deref(), task.checks),
            (41, true, None, Some(Checks::Going))
        );
        assert_eq!(
            (task.with, task.branch.as_deref(), task.labels),
            (vec![12], Some("12-link"), vec!["ui".to_owned()])
        );
        assert_eq!(task.repository, "studio/site");
        for (state, checks) in
            [("SUCCESS", Some(Checks::Good)), ("FAILURE", Some(Checks::Bad)), ("ERROR", Some(Checks::Bad))]
        {
            let mut pull = pull();
            pull["statusCheckRollup"]["state"] = state.into();
            assert_eq!(super::task(&pull, "me").unwrap().checks, checks, "{state}");
        }
        assert!(super::task(&json!(null), "me").is_none(), "what the person may not see comes as nothing");
    }

    #[test]
    fn a_task_is_on_whoever_it_was_given_to_and_a_pull_request_on_who_has_opened_it() {
        assert!(task(&pull(), "me").unwrap().mine);
        assert!(!task(&pull(), "somebody").unwrap().mine);
        assert!(!task(&pull(), "").unwrap().mine, "nobody knows who the person is");
        let mut issue = pull();
        issue["__typename"] = "Issue".into();
        assert!(!task(&issue, "me").unwrap().mine, "whoever writes an issue down does not take it by that");
        issue["assignees"]["nodes"] = json!([{ "login": "somebody" }, { "login": "me" }]);
        assert!(task(&issue, "me").unwrap().mine);
    }

    #[test]
    fn a_task_stands_on_the_boards_that_are_still_in_use() {
        let stands = task(&pull(), "me").unwrap().stands;
        let stand = |board: &str, card: &str, column: Option<(&str, &str)>| {
            let (column, color) = column.map(|(column, color)| (column.to_owned(), color.to_owned())).unzip();
            Stand { board: board.into(), card: card.into(), column, color }
        };
        assert_eq!(stands, [stand("PVT_1", "PVTI_1", Some(("In review", "purple"))), stand("PVT_2", "PVTI_2", None)]);
        let (one, two) = (pull(), pull());
        let mut found: Vec<Board> = boards([&one, &two].into_iter()).collect();
        tidy(&mut found);
        assert_eq!(found.iter().map(|board| board.title.as_str()).collect::<Vec<_>>(), ["Alpha", "Site"]);
    }
}
