//! What a program says of itself by its words: that something goes out, to everybody or to a server, or that something far away is emptied.
//!
//! One that is missing is added with a line in `WORDS`. What is never harmless, whatever it is told, stands in `ALWAYS` (`risk.rs`), and the
//! names of scripts are in `says_it_leaves`.

use super::acts::Act;
use super::{Args, ONLY_NAMES, says_it_leaves};

/// By the first word behind the name, or by the first two.
const WORDS: &[(&str, &[&str])] = &[
    ("amplify", &["push"]),
    ("buildah", &["push"]),
    ("cargo", &["smart-release", "workspaces publish", "ws publish"]),
    ("cf", &["push"]),
    ("clasp", &["push"]),
    ("crane", &["copy", "push"]),
    ("databricks", &["bundle deploy"]),
    ("doppler", &["secrets set", "secrets upload"]),
    ("dotnet", &["nuget push"]),
    ("dvc", &["push"]),
    ("eas", &["env:push", "secret:push", "submit", "update"]),
    ("gem", &["release"]),
    ("goreleaser", &["release"]),
    ("helmfile", &["apply", "sync"]),
    ("huggingface", &["upload"]),
    ("kaggle", &["datasets version", "kernels push"]),
    ("kamal", &["redeploy", "rollback", "setup"]),
    ("lerna", &["version"]),
    ("notarytool", &["submit"]),
    ("nuget", &["push"]),
    ("oras", &["push"]),
    ("pod", &["repo push", "trunk push"]),
    ("railway", &["redeploy", "up"]),
    ("sf", &["project deploy"]),
    ("shopify", &["app deploy", "app release", "theme publish", "theme push"]),
    ("supabase", &["secrets set"]),
    ("terragrunt", &["apply", "run-all apply"]),
];

/// Whatever they are told, it goes out.
const OUT: &[&str] = &["altool", "bumpp", "chromatic", "lftp", "localtunnel", "mosh", "ncftpput"];

/// These empty something with a word that says nothing by itself.
const EMPTIES: &[(&str, &[&str])] =
    &[("flyway", &["clean"]), ("kamal", &["remove"]), ("manage.py", &["flush", "reset_db"]), ("railway", &["down"])];

/// They take several goals, one behind the other: `mvn clean deploy`, `gradle :app:publishReleaseBundle`.
const BUILDS: &[&str] = &[
    "ant", "cap", "fab", "gradle", "gradlew", "inv", "invoke", "lein", "mill", "mvn", "mvnd", "mvnw", "sbt", "setup.py",
];

/// To these a word is the name of a test: `pytest -k deploy`.
const TESTS: &[&str] =
    &["ava", "cypress", "jest", "mocha", "phpunit", "playwright", "pytest", "rspec", "tap", "vitest"];

/// Only shown, or made for this Mac alone.
const TRIES: &[&str] =
    &["check", "dry-run", "dryRun", "dryrun", "help", "no-push", "skip-publish", "snapshot", "version"];

/// `None`: its words say nothing of the kind, or nothing that is known here.
pub(super) fn says(name: &str, args: &Args) -> Option<Act> {
    // `eas` is `eas-cli` for whoever has not installed it.
    let name = name.strip_suffix("-cli").unwrap_or(name);
    if ONLY_NAMES.contains(&name) || TESTS.contains(&name) || args.has(TRIES) {
        return None;
    }
    let first = args.plain.first().copied().unwrap_or_default();
    let second = args.plain.get(1).copied().unwrap_or_default();
    let is_in = |list: &[(&str, &[&str])]| {
        let is_said = |words: &&str| words.split_once(' ').map_or(first == *words, |both| (first, second) == both);
        list.iter().any(|(program, words)| *program == name && words.iter().any(is_said))
    };
    // `hosting:channel:deploy`, `hex.publish`, `gh-deploy`: the last part says what is done, and a file ends in another way.
    let (before, end) = first.rsplit_once([':', '.', '-']).unwrap_or(("", first));
    let has_parts = !before.is_empty() && !first.contains('/');
    let goes_out = OUT.contains(&name)
        // `mise run deploy`, and then a script of this name.
        || says_it_leaves(name)
        || is_in(WORDS)
        || matches!(first, "deploy" | "publish")
        || (first, second) == ("pub", "publish")
        || has_parts && ["deploy", "publish"].contains(&end)
        // Without this it only tells what it would do.
        || name == "cargo" && first == "release" && args.has(&["execute", "x"])
        || name == "eas" && args.has(&["auto-submit"])
        || BUILDS.contains(&name) && args.plain.iter().any(|goal| is_a_goal_that_leaves(goal));
    if goes_out {
        return Some(Act::Publish);
    }
    let empties = [first, second].contains(&"destroy")
        || is_in(EMPTIES)
        || has_parts
            && first.contains([':', '.'])
            && ["delete", "destroy", "drop", "flush", "fresh", "reset", "wipe"].contains(&end);
    empties.then_some(Act::Lose)
}

/// `:app:publishReleaseBundle`, `release:perform`. What goes into the folder of this Mac says `local`.
fn is_a_goal_that_leaves(goal: &str) -> bool {
    let goal = goal.to_lowercase();
    let own = goal.rsplit(':').next().unwrap_or_default();
    let leaves = own == "deploy" || own.starts_with("publish") || own.starts_with("upload");
    (leaves || ["release:perform", "release:prepare"].contains(&goal.as_str())) && !own.contains("local")
}
