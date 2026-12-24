//! Plays `gh`, as far as the core asks it: a question in the language of GitHub, answered out of a small world that lies in
//! `.gh/world.json` of the folder it is started in. What it says, also when it refuses, is what the real one (2.101.0) has said on
//! 24 December 2026. Every question is written into `.gh/asked`.
//!
//! The world is `{ login, blind?, trouble?, repositories: { "owner/name": { now?, issues, pulls } } }`. The tasks in it are written
//! as GitHub writes them, and a pull request may have `reviewers` beside that. `blind`: without the right to read boards.
//! `trouble`: `forgotten`, `offline`, `slow` or `limit`. Without a world nobody is signed in.

use std::collections::HashMap;
use std::io::Write as _;

use serde_json::{Map, Value, json};

/// Gives the number that the program ends with.
pub fn gh(words: &[&str]) -> i32 {
    let Some(["api", "graphql", "--hostname", _]) = words.get(..4) else { panic!("nobody taught me gh {words:?}") };
    let fields: HashMap<&str, &str> = words[4..].chunks(2).filter_map(|pair| pair.get(1)?.split_once('=')).collect();
    let asked: Vec<&str> = fields.iter().filter(|(name, _)| **name != "query").map(|(_, value)| *value).collect();
    let mut file = std::fs::File::options().create(true).append(true).open(asked_in());
    if let Ok(file) = &mut file {
        writeln!(file, "{}", asked.join(" ")).unwrap();
    }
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
    if world["blind"] == true && question.contains("projectItems") {
        return refuse(json!({
            "type": "INSUFFICIENT_SCOPES", "locations": [{ "line": 1, "column": 24 }],
            "message": "Your token has not been granted the required scopes to execute this query. The 'projectItems' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'read:org', 'repo'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.",
        }));
    }
    answer(&world, &fields, question.contains("projectItems"))
}

fn asked_in() -> &'static str {
    let _ = std::fs::create_dir_all(".gh");
    ".gh/asked"
}

fn refuse(error: Value) -> i32 {
    eprintln!("gh: {}", error["message"].as_str().unwrap());
    println!("{}", json!({ "errors": [error] }));
    1
}

fn answer(world: &Value, fields: &HashMap<&str, &str>, with_boards: bool) -> i32 {
    let login = &world["login"];
    let none = Map::new();
    let repositories = world["repositories"].as_object().unwrap_or(&none);
    let is_me =
        |people: &Value| people.as_array().is_some_and(|people| people.iter().any(|one| one["login"] == *login));
    // As they come: with their kind and the name that the repository has now.
    let tasks = |name: &str, kind: &str| -> Vec<Value> {
        let Some(repository) = repositories.get(name) else { return Vec::new() };
        let (list, typename) = if kind == "issue" { ("issues", "Issue") } else { ("pulls", "PullRequest") };
        let mut tasks = repository[list].as_array().cloned().unwrap_or_default();
        for task in &mut tasks {
            task["__typename"] = typename.into();
            task["repository"] = json!({ "nameWithOwner": repository["now"].as_str().unwrap_or(name) });
            if !with_boards {
                task.as_object_mut().unwrap().remove("projectItems");
            }
        }
        tasks
    };
    let everywhere = |kind: &str| -> Vec<Value> { repositories.keys().flat_map(|name| tasks(name, kind)).collect() };
    let mut data =
        json!({ "viewer": { "login": login }, "rateLimit": { "remaining": world["left"].as_u64().unwrap_or(4_900) } });
    let mut errors: Vec<Value> = Vec::new();
    for (name, search) in fields.iter().filter(|(name, _)| ["open", "own", "asked"].contains(name)) {
        let found: Vec<Value> = match *name {
            "open" => {
                let all = everywhere("issue").into_iter().chain(everywhere("pull"));
                all.filter(|task| is_me(&task["assignees"]["nodes"])).collect()
            }
            "own" => everywhere("pull").into_iter().filter(|task| task["author"]["login"] == *login).collect(),
            _ => {
                let within = search.split_whitespace().find_map(|word| word.strip_prefix("repo:"));
                let pulls = within.map_or_else(|| everywhere("pull"), |name| tasks(name, "pull"));
                let wanted = |task: &Value| task["reviewers"].as_array().is_some_and(|all| all.contains(login));
                pulls.into_iter().filter(wanted).collect()
            }
        };
        data[*name] = json!({ "nodes": found });
    }
    let mut look = |at: String, owner: &str, name: &str| -> Option<String> {
        let whole = format!("{owner}/{name}");
        // Letters may be large or small.
        let known = repositories.keys().find(|key| key.eq_ignore_ascii_case(&whole)).cloned();
        if known.is_none() {
            let message = format!("Could not resolve to a Repository with the name '{whole}'.");
            errors.push(json!({ "type": "NOT_FOUND", "path": [at], "locations": [{ "line": 3, "column": 3 }], "message": message }));
        }
        known
    };
    for place in 0.. {
        let (Some(owner), Some(name)) = (fields.get(&*format!("o{place}")), fields.get(&*format!("n{place}"))) else {
            break;
        };
        let known = look(format!("p{place}"), owner, name);
        data[format!("p{place}")] = known.map_or(
            Value::Null,
            |name| json!({ "nameWithOwner": repositories[&name]["now"].as_str().unwrap_or(&name) }),
        );
    }
    if let (Some(owner), Some(name)) = (fields.get("owner"), fields.get("name")) {
        data["repository"] = look("repository".into(), owner, name).map_or(Value::Null, |name| {
            json!({ "issues": { "nodes": tasks(&name, "issue") }, "pullRequests": { "nodes": tasks(&name, "pull") } })
        });
    }
    if errors.is_empty() {
        println!("{}", json!({ "data": data }));
        return 0;
    }
    for error in &errors {
        eprintln!("gh: {}", error["message"].as_str().unwrap());
    }
    println!("{}", json!({ "data": data, "errors": errors }));
    1
}
