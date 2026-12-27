//! Plays `gh`, as far as the core asks it: a question in the language of GitHub, answered out of a small world that lies in
//! `.gh/world.json` of the folder it is started in. What it says, also when it refuses, is what the real one (2.101.0) has said on
//! 24 December 2026. Every question is written into `.gh/asked`.
//!
//! The world is `{ login, left?, blind?, mayMove?, trouble?, repositories: { "owner/name": { now?, issues, pulls } }, boards?, days? }`. `days` are
//! `[["2026-12-27", 45]]`, what the person has done on each.
//!
//! - The tasks are written as GitHub writes them, open where nothing else is said, and a pull request may have `reviewers`. What is
//!   written in one (`body`, `comments`, `reviews`) comes only when it is asked about alone. A picture in it is a file with the last
//!   part of its address as the name, in `.gh/pictures`.
//! - `boards` are `{ id: { title, options: [[id, name, color]], filter?, views?, items: [{ id, option?, url?, note?, archived? }] } }`,
//!   with the address of a task or a note in every item. `views` are `[[id, name, filter]]`, and without them there is one with
//!   `filter`. It understands `is:open`, `assignee:@me` and `label:NAME`. Without boards a task may have `projectItems` of its own.
//! - `blind`: without the right to read boards, `mayMove: false`: without the one to change them, `mayTake: false`: a stranger in a
//!   repository, who cannot put themselves on a task. `trouble`: `forgotten`,
//!   `offline`, `slow`, `limit`, or `lost`: what was to be changed is changed, and the line breaks before anybody hears of it. Without a
//!   world nobody is signed in.

use std::collections::HashMap;
use std::io::Write as _;

use serde_json::{Value, json};

type Fields<'a> = HashMap<&'a str, &'a str>;

/// Shows a code and waits until somebody has typed it somewhere, which is a file in a test: `.gh/typed`, or `.gh/refused`. Then
/// `.gh/next.json` is the world, or the one that is there may read boards.
fn sign_in(words: &[&str]) -> i32 {
    let _ = std::fs::create_dir_all(".gh");
    std::fs::write(".gh/signing", words.join(" ")).unwrap();
    if std::path::Path::new(".gh/old").exists() && words.contains(&"--clipboard=false") {
        eprintln!("unknown flag: --clipboard");
        return 1;
    }
    eprintln!("\n! First copy your one-time code: ABCD-1234");
    eprintln!("Open this URL to continue in your web browser: https://github.com/login/device");
    for _ in 0..400 {
        if std::fs::remove_file(".gh/typed").is_ok() {
            if words[1] == "login" {
                std::fs::rename(".gh/next.json", ".gh/world.json").unwrap();
            } else {
                let mut world: Value =
                    serde_json::from_str(&std::fs::read_to_string(".gh/world.json").unwrap()).unwrap();
                world["blind"] = false.into();
                if words.contains(&"project") {
                    world["mayMove"] = true.into();
                }
                std::fs::write(".gh/world.json", world.to_string()).unwrap();
            }
            eprintln!("\u{2713} Authentication complete.");
            return 0;
        }
        if std::fs::remove_file(".gh/refused").is_ok() {
            eprintln!("failed to authenticate via web browser: access_denied");
            return 1;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    1
}

/// Gives the number that the program ends with.
pub fn gh(words: &[&str]) -> i32 {
    if words.first() == Some(&"auth") {
        return sign_in(words);
    }
    if let ["api", url] = words
        && let Some((_, name)) = url.rsplit_once('/')
    {
        return picture(url, name);
    }
    let Some(["api", "graphql", "--hostname", _]) = words.get(..4) else { panic!("nobody taught me gh {words:?}") };
    let fields: Fields = words[4..].chunks(2).filter_map(|pair| pair.get(1)?.split_once('=')).collect();
    write_down(&fields);
    let Ok(world) = std::fs::read_to_string(".gh/world.json") else {
        eprintln!(
            "To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token."
        );
        return 4;
    };
    let world: Value = serde_json::from_str(&world).unwrap();
    match world["trouble"].as_str() {
        Some("forgotten") => {
            println!(
                r#"{{"message": "Bad credentials", "documentation_url": "https://docs.github.com/rest", "status": "401"}}"#
            );
            eprintln!("gh: Bad credentials (HTTP 401)");
            return 1;
        }
        Some("offline") => {
            eprintln!("error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com");
            return 1;
        }
        Some("slow") => {
            eprintln!("unexpected end of JSON input");
            return 1;
        }
        Some("limit") => {
            return refuse(json!({ "type": "RATE_LIMITED", "message": "API rate limit exceeded for user ID 1." }));
        }
        _ => {}
    }
    let question = fields["query"];
    if question.starts_with("mutation") {
        return change(world, question);
    }
    let speaks_of_boards = question.contains("projectItems") || question.contains("ProjectV2");
    if world["blind"] == true && speaks_of_boards {
        return refuse(without_right("projectItems", "read:project"));
    }
    if question.contains("contributionCalendar") {
        let days = world["days"].as_array().cloned().unwrap_or_default();
        let total: u64 = days.iter().filter_map(|day| day[1].as_u64()).sum();
        let day = |day: &Value| json!({ "date": day[0], "contributionCount": day[1] });
        let weeks: Vec<Value> = days
            .chunks(7)
            .map(|week| json!({ "contributionDays": week.iter().map(day).collect::<Vec<_>>() }))
            .collect();
        let calendar = json!({ "totalContributions": total, "weeks": weeks });
        let me = json!({ "login": world["login"], "contributionsCollection": { "contributionCalendar": calendar } });
        println!("{}", json!({ "data": { "viewer": me } }));
        return 0;
    }
    if let Some(number) = between(question, "issueOrPullRequest(number: ", ")") {
        return read(&world, &fields, number, speaks_of_boards);
    }
    match between(question, "node(id: \"", "\"") {
        Some(board) => draw(&world, &fields, question, board),
        None => list(&world, &fields, question.contains("projectItems")),
    }
}

fn write_down(fields: &Fields) {
    let asked: Vec<&str> = fields.iter().filter(|(name, _)| **name != "query").map(|(_, value)| *value).collect();
    note(&asked.join(" "));
}

fn note(asked: &str) {
    let _ = std::fs::create_dir_all(".gh");
    if let Ok(mut file) = std::fs::File::options().create(true).append(true).open(".gh/asked") {
        writeln!(file, "{asked}").unwrap();
    }
}

fn picture(url: &str, name: &str) -> i32 {
    note(url);
    let Ok(bytes) = std::fs::read(std::path::Path::new(".gh/pictures").join(name)) else {
        println!("Not Found");
        eprintln!("gh: HTTP 404");
        return 1;
    };
    std::io::stdout().write_all(&bytes).unwrap();
    0
}

/// What stands behind some words, up to an end.
fn between<'a>(text: &'a str, begin: &str, end: &str) -> Option<&'a str> {
    text.split_once(begin)?.1.split_once(end).map(|(found, _)| found)
}

fn without_right(field: &str, right: &str) -> Value {
    let message = format!(
        "Your token has not been granted the required scopes to execute this query. The '{field}' field requires one of the following scopes: ['{right}'], but your token has only been granted the: ['gist', 'read:org', 'repo'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens."
    );
    json!({ "type": "INSUFFICIENT_SCOPES", "locations": [{ "line": 1, "column": 24 }], "message": message })
}

fn refuse(error: Value) -> i32 {
    eprintln!("gh: {}", error["message"].as_str().unwrap());
    println!("{}", json!({ "errors": [error] }));
    1
}

/// What has come, together with what has not.
fn say(data: &Value, errors: &[Value]) -> i32 {
    if errors.is_empty() {
        println!("{}", json!({ "data": data }));
        return 0;
    }
    for error in errors {
        eprintln!("gh: {}", error["message"].as_str().unwrap());
    }
    println!("{}", json!({ "data": data, "errors": errors }));
    1
}

fn not_there(place: &str, message: String) -> Value {
    json!({ "type": "NOT_FOUND", "path": [place], "locations": [{ "line": 1, "column": 12 }], "message": message })
}

fn list_of(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn entries(value: &Value) -> impl Iterator<Item = (&String, &Value)> {
    value.as_object().into_iter().flatten()
}

fn is_among(people: &Value, login: &Value) -> bool {
    list_of(&people["nodes"]).any(|one| one["login"] == *login)
}

/// Every task of the world as it comes: with its kind, with the name that its repository has now, and with where it stands.
fn tasks(world: &Value) -> Vec<Value> {
    let mut all: Vec<Value> = Vec::new();
    for (name, repository) in entries(&world["repositories"]) {
        let now = repository["now"].as_str().unwrap_or(name);
        for (list, typename) in [("issues", "Issue"), ("pulls", "PullRequest")] {
            for task in list_of(&repository[list]) {
                let mut task = task.clone();
                task["__typename"] = typename.into();
                task["repository"] = json!({ "nameWithOwner": now });
                if task["state"].is_null() {
                    task["state"] = "OPEN".into();
                }
                if world["boards"].is_object() {
                    task["projectItems"] = json!({ "nodes": stands(world, &task["url"]) });
                }
                all.push(task);
            }
        }
    }
    all
}

fn address_of(board: &str) -> String {
    format!("https://github.com/orgs/studio/projects/{board}")
}

/// Where a task stands on the boards of the world, as GitHub tells it beside the task.
fn stands(world: &Value, url: &Value) -> Vec<Value> {
    let of = |(id, board): (&String, &Value)| {
        let item = list_of(&board["items"]).find(|item| item["url"] == *url)?;
        let option = list_of(&board["options"]).find(|option| option[0] == item["option"]);
        let value = option.map_or(Value::Null, |option| json!({ "name": option[1], "color": option[2] }));
        let project = json!({ "id": id, "title": board["title"], "url": address_of(id), "closed": false });
        Some(
            json!({ "id": item["id"], "isArchived": item["archived"] == true, "project": project, "fieldValueByName": value }),
        )
    };
    entries(&world["boards"]).filter_map(of).collect()
}

/// A question about tasks: those of the person, those of a repository, those that are over.
fn list(world: &Value, fields: &Fields, with_boards: bool) -> i32 {
    let login = &world["login"];
    let mut all = tasks(world);
    if !with_boards {
        for task in &mut all {
            task.as_object_mut().unwrap().remove("projectItems");
        }
    }
    let is_pull = |task: &Value| task["__typename"] == "PullRequest";
    let is_open = |task: &Value| task["state"] == "OPEN";
    let is_mine = |task: &Value| is_among(&task["assignees"], login);
    let has_opened = |task: &Value| is_pull(task) && task["author"]["login"] == *login;
    let left = world["left"].as_u64().unwrap_or(4_900);
    let mut data = json!({ "viewer": { "login": login }, "rateLimit": { "remaining": left } });
    for (name, search) in fields.iter().filter(|(name, _)| ["open", "own", "asked", "issues", "pulls"].contains(name)) {
        let within: Vec<&str> = search.split_whitespace().filter_map(|word| word.strip_prefix("repo:")).collect();
        let is_within = |task: &Value| {
            within.is_empty()
                || within.iter().any(|name| task["repository"]["nameWithOwner"] == now(world, name).as_str())
        };
        let is_wanted = |task: &Value| match *name {
            "open" => is_open(task) && is_mine(task),
            "own" => is_open(task) && has_opened(task),
            "asked" => is_open(task) && list_of(&task["reviewers"]).any(|one| one == login),
            // Those that are over: of the repositories that are named, or of the person.
            "issues" => !is_open(task) && !is_pull(task) && (!within.is_empty() || is_mine(task)),
            _ => !is_open(task) && is_pull(task) && (!within.is_empty() || has_opened(task)),
        };
        let found: Vec<&Value> = all.iter().filter(|task| is_within(task) && is_wanted(task)).collect();
        data[*name] = json!({ "nodes": found });
    }
    let mut errors: Vec<Value> = Vec::new();
    let mut look = |place: &str, owner: &str, name: &str| -> Option<String> {
        let known = name_of(world, &format!("{owner}/{name}"));
        known.map_err(|message| errors.push(not_there(place, message))).ok()
    };
    for number in 0.. {
        let of = |letter: char| fields.get(&*format!("{letter}{number}"));
        let (Some(owner), Some(name)) = (of('o'), of('n')) else { break };
        let place = format!("p{number}");
        data[&place] = look(&place, owner, name).map_or(Value::Null, |name| json!({ "nameWithOwner": name }));
    }
    if let (Some(owner), Some(name)) = (fields.get("owner"), fields.get("name")) {
        data["repository"] = look("repository", owner, name).map_or(Value::Null, |name| {
            let of = |pulls: bool| -> Vec<&Value> {
                let is_here = |task: &&Value| task["repository"]["nameWithOwner"] == name.as_str() && is_open(task);
                all.iter().filter(is_here).filter(|task| is_pull(task) == pulls).collect()
            };
            json!({ "issues": { "nodes": of(false) }, "pullRequests": { "nodes": of(true) } })
        });
    }
    say(&data, &errors)
}

/// The name of a repository that somebody asks for, in large or small letters, or why there is none.
fn name_of(world: &Value, whole: &str) -> Result<String, String> {
    let known = entries(&world["repositories"]).map(|(name, _)| name).find(|name| name.eq_ignore_ascii_case(whole));
    known
        .map(|name| now(world, name))
        .ok_or_else(|| format!("Could not resolve to a Repository with the name '{whole}'."))
}

/// A question about one task, with everything that is written in it.
fn read(world: &Value, fields: &Fields, number: &str, with_boards: bool) -> i32 {
    let viewer = json!({ "login": world["login"], "id": id_of_person(world) });
    let mut data = json!({ "viewer": viewer, "rateLimit": { "remaining": 4_900 }, "repository": null });
    let name = match name_of(world, &format!("{}/{}", fields["owner"], fields["name"])) {
        Ok(name) => name,
        Err(message) => return say(&data, &[not_there("repository", message)]),
    };
    let is_it = |task: &Value| {
        task["repository"]["nameWithOwner"] == name.as_str() && task["number"].as_u64() == number.parse().ok()
    };
    let Some(mut task) = tasks(world).into_iter().find(is_it) else {
        data["repository"] = json!({ "issueOrPullRequest": null });
        let message = format!("Could not resolve to an issue or pull request with the number of {number}.");
        return say(&data, &[not_there("repository", message)]);
    };
    if !with_boards {
        task.as_object_mut().unwrap().remove("projectItems");
    }
    let nothing = || json!({ "totalCount": 0, "nodes": [] });
    let usual = [("createdAt", "2026-12-20T09:00:00Z".into()), ("body", "".into()), ("comments", nothing())];
    let of_pulls = [("reviews", nothing()), ("reviewThreads", nothing())];
    let is_pull = task["__typename"] == "PullRequest";
    task["id"] = id_of(&task).into();
    for (field, value) in usual.into_iter().chain(of_pulls.into_iter().filter(|_| is_pull)) {
        if task[field].is_null() {
            task[field] = value;
        }
    }
    data["repository"] = json!({ "issueOrPullRequest": task });
    say(&data, &[])
}

/// The name that a repository has now. It may be asked for by an old one.
fn now(world: &Value, name: &str) -> String {
    world["repositories"][name]["now"].as_str().unwrap_or(name).to_owned()
}

/// A question about a board: how it looks, or which cards are on it.
fn draw(world: &Value, fields: &Fields, question: &str, id: &str) -> i32 {
    let mut data = json!({ "viewer": { "login": world["login"] }, "rateLimit": { "remaining": 4_900 }, "node": null });
    let board = &world["boards"][id];
    if board.is_null() {
        let message = format!("Could not resolve to a node with the global id of '{id}'");
        return say(&data, &[not_there("node", message)]);
    }
    if question.contains("views(") {
        let option = |one: &Value| json!({ "id": one[0], "name": one[1], "color": one[2] });
        let options: Vec<Value> = list_of(&board["options"]).map(option).collect();
        let status = json!({ "id": "PVTSSF_1", "name": "Status", "options": options });
        // The first view is a table, as on many boards, and its filter is no concern of the columns.
        let table = json!({
            "id": "PVTV_table", "name": "All tasks", "layout": "TABLE_LAYOUT", "filter": "no:assignee",
            "verticalGroupByFields": { "nodes": [] },
        });
        let usual = json!([["PVTV_1", "View 1", board["filter"]]]);
        let named = if board["views"].is_array() { &board["views"] } else { &usual };
        let view = |one: &Value| {
            json!({
                "id": one[0], "name": one[1], "layout": "BOARD_LAYOUT", "filter": one[2],
                "verticalGroupByFields": { "nodes": [status] },
            })
        };
        let all: Vec<Value> = std::iter::once(table).chain(list_of(named).map(view)).collect();
        let views = json!({ "nodes": all });
        data["node"] = json!({ "title": board["title"], "url": address_of(id), "field": status, "views": views });
        return say(&data, &[]);
    }
    let all = tasks(world);
    let filter = fields.get("filter").copied().unwrap_or_default();
    let mut shown: Vec<Value> = Vec::new();
    for item in list_of(&board["items"]) {
        let task = all.iter().find(|task| task["url"] == item["url"]);
        let is_mine = task.is_some_and(|task| is_among(&task["assignees"], &world["login"]));
        let is_open = task.is_none_or(|task| task["state"] == "OPEN");
        if filter.contains("assignee:@me") && !is_mine || filter.contains("is:open") && !is_open {
            continue;
        }
        let label = filter.split_whitespace().find_map(|word| word.strip_prefix("label:"));
        let has_it =
            |label: &str| task.is_some_and(|task| list_of(&task["labels"]["nodes"]).any(|one| one["name"] == label));
        if label.is_some_and(|label| !has_it(label)) {
            continue;
        }
        let note = || json!({ "__typename": "DraftIssue", "title": item["note"] });
        let option = item["option"].as_str().map_or(Value::Null, |option| json!({ "optionId": option }));
        shown.push(json!({
            "id": item["id"], "isArchived": item["archived"] == true, "fieldValueByName": option,
            "content": task.cloned().unwrap_or_else(note),
        }));
    }
    let from: usize = between(question, "after: \"", "\"").and_then(|after| after.parse().ok()).unwrap_or(0);
    let page: Vec<&Value> = shown.iter().skip(from).take(100).collect();
    let to = from + page.len();
    let pages = json!({ "hasNextPage": to < shown.len(), "endCursor": to.to_string() });
    data["node"] = json!({ "items": { "totalCount": shown.len(), "pageInfo": pages, "nodes": page } });
    say(&data, &[])
}

/// Like the ones of GitHub, which nobody can read either.
fn id_of(task: &Value) -> String {
    let url = task["url"].as_str().unwrap_or_default();
    format!("T_{}", url.replace(|letter: char| !letter.is_ascii_alphanumeric(), "_"))
}

fn id_of_person(world: &Value) -> String {
    format!("U_{}", world["login"].as_str().unwrap_or_default())
}

/// Puts the person on a task, or takes them off it, in the world itself.
fn assign(mut world: Value, question: &str, to_them: bool) -> i32 {
    let doing = if to_them { "addAssigneesToAssignable" } else { "removeAssigneesFromAssignable" };
    let login = world["login"].clone();
    if world["mayTake"] == false {
        let message = format!("me does not have the correct permissions to execute `{doing}`");
        return refuse(json!({ "type": "FORBIDDEN", "path": [doing], "message": message }));
    }
    let id = between(question, "assignableId: \"", "\"").unwrap_or_default();
    assert!(question.contains(&id_of_person(&world)), "nobody else is put on a task from here");
    let repositories = world["repositories"].as_object_mut().into_iter().flat_map(|all| all.values_mut());
    let lists = repositories.flat_map(|one| one.as_object_mut().into_iter().flat_map(|lists| lists.values_mut()));
    let Some(task) = lists.filter_map(Value::as_array_mut).flatten().find(|task| id_of(task) == id) else {
        let message = format!("Could not resolve to a node with the global id of '{id}'.");
        return say(&json!({ doing: null }), &[not_there(doing, message)]);
    };
    let people = task["assignees"]["nodes"].as_array_mut().unwrap();
    people.retain(|one| one["login"] != login);
    if to_them {
        people.push(json!({ "login": login }));
    }
    has_changed(&world, &json!({ doing: { "assignable": { "__typename": "Issue" } } }))
}

fn has_changed(world: &Value, data: &Value) -> i32 {
    std::fs::write(".gh/world.json", world.to_string()).unwrap();
    if world["trouble"] == "lost" {
        eprintln!("unexpected end of JSON input");
        return 1;
    }
    say(data, &[])
}

/// Puts a card into another column, in the world itself.
fn change(mut world: Value, question: &str) -> i32 {
    for (doing, to_them) in [("addAssigneesToAssignable", true), ("removeAssigneesFromAssignable", false)] {
        if question.contains(doing) {
            return assign(world, question, to_them);
        }
    }
    const DOING: &str = "updateProjectV2ItemFieldValue";
    if world["mayMove"] == false {
        return refuse(without_right(DOING, "project"));
    }
    let of = |name: &str| between(question, &format!("{name}: \""), "\"").unwrap_or_default().to_owned();
    let (board, item) = (of("projectId"), of("itemId"));
    let option = question.contains(DOING).then(|| of("singleSelectOptionId"));
    let items = world["boards"][&board]["items"].as_array_mut().into_iter().flatten();
    let Some(found) = items.into_iter().find(|one| one["id"] == item.as_str()) else {
        let message = format!("Could not resolve to a node with the global id of '{item}'");
        return say(&json!({ DOING: null }), &[not_there(DOING, message)]);
    };
    found["option"] = option.map_or(Value::Null, Value::from);
    has_changed(&world, &json!({ DOING: { "projectV2Item": { "id": item } } }))
}
