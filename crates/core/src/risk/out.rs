//! What a program does by its name, and what it says of itself by its words: that something goes out, to everybody or to a server, that this
//! Mac is changed, or that something far away is emptied.
//!
//! One that is missing is added with a line in `SERIOUS`, when it is never harmless, whatever it is told, or in `WORDS`. The names of scripts are
//! in `says_it_leaves`.

use super::acts::Act;
use super::{Args, ONLY_NAMES, says_it_leaves};

/// Never harmless, or other machines and services that are paid for or seen by everybody: what they do, and the words behind the name with which
/// they change nothing or only this Mac.
pub(super) const SERIOUS: &[(&str, Act, &[&str])] = &[
    ("ansible", Act::Publish, &[]),
    ("ansible-playbook", Act::Publish, &[]),
    ("at", Act::Lose, &[]),
    ("aws", Act::Publish, &[]),
    ("az", Act::Publish, &[]),
    ("batch", Act::Lose, &[]),
    ("chown", Act::Lose, &[]),
    ("cloudflared", Act::Publish, &["version"]),
    ("chsh", Act::Lose, &[]),
    ("crontab", Act::Lose, &[]),
    ("csrutil", Act::Lose, &["status"]),
    ("dd", Act::Lose, &[]),
    ("diskutil", Act::Lose, &["info", "list"]),
    ("doas", Act::Lose, &[]),
    ("dropdb", Act::Lose, &[]),
    ("dropuser", Act::Lose, &[]),
    ("dscl", Act::Lose, &[]),
    ("eval", Act::Lose, &[]),
    ("fastlane", Act::Publish, &[]),
    ("fdisk", Act::Lose, &[]),
    ("fly", Act::Publish, &[]),
    ("flyctl", Act::Publish, &[]),
    ("ftp", Act::Publish, &[]),
    ("gcloud", Act::Publish, &[]),
    ("gh-pages", Act::Publish, &[]),
    ("gsutil", Act::Publish, &[]),
    ("halt", Act::Lose, &[]),
    ("helm", Act::Publish, &["lint", "list", "template"]),
    ("heroku", Act::Publish, &[]),
    ("kubectl", Act::Publish, &["describe", "get", "logs", "version"]),
    ("launchctl", Act::Lose, &["list", "managername", "print"]),
    ("lp", Act::Lose, &[]),
    ("lpr", Act::Lose, &[]),
    ("mail", Act::Publish, &[]),
    ("netlify", Act::Publish, &["dev", "status"]),
    ("newfs_apfs", Act::Lose, &[]),
    ("np", Act::Publish, &[]),
    ("ngrok", Act::Publish, &["config", "help", "version"]),
    ("nvram", Act::Lose, &[]),
    ("osascript", Act::Lose, &[]),
    ("passwd", Act::Lose, &[]),
    ("pmset", Act::Lose, &[]),
    ("pulumi", Act::Publish, &["preview"]),
    ("rclone", Act::Publish, &[]),
    ("reboot", Act::Lose, &[]),
    ("s3cmd", Act::Publish, &[]),
    ("scp", Act::Publish, &[]),
    ("security", Act::Lose, &["find-identity"]),
    ("semantic-release", Act::Publish, &[]),
    ("sendmail", Act::Publish, &[]),
    ("sftp", Act::Publish, &[]),
    ("shutdown", Act::Lose, &[]),
    ("spctl", Act::Lose, &[]),
    ("ssh", Act::Publish, &[]),
    ("su", Act::Lose, &[]),
    ("sudo", Act::Lose, &[]),
    ("surge", Act::Publish, &[]),
    ("tccutil", Act::Lose, &[]),
    ("terraform", Act::Publish, &["fmt", "plan", "show", "validate", "version"]),
    ("tmutil", Act::Lose, &[]),
    ("tofu", Act::Publish, &["fmt", "plan", "show", "validate", "version"]),
    ("vercel", Act::Publish, &["dev", "inspect", "logs", "ls", "whoami"]),
    ("visudo", Act::Lose, &[]),
    ("wrangler", Act::Publish, &["dev", "tail", "types", "whoami"]),
];

/// Those that do so with one of these words right behind their name, also when they are only tried.
pub(super) const WITH: &[(&str, Act, &[&str])] = &[
    ("npm", Act::Publish, &["publish", "unpublish", "login", "adduser", "token", "deprecate", "owner"]),
    ("pnpm", Act::Publish, &["publish", "login"]),
    ("yarn", Act::Publish, &["publish", "login"]),
    ("bun", Act::Publish, &["publish"]),
    ("cargo", Act::Publish, &["publish", "login", "yank", "owner"]),
    ("gem", Act::Publish, &["push", "yank"]),
    ("twine", Act::Publish, &["upload"]),
    ("brew", Act::Lose, &["uninstall", "remove", "services"]),
    ("defaults", Act::Lose, &["write", "delete", "import"]),
    // From then on what stands in a file of the folder runs whenever somebody goes there.
    ("direnv", Act::Lose, &["allow", "grant", "permit"]),
    ("mise", Act::Lose, &["trust"]),
    // A link with which one comes in here, and can answer for the person.
    ("gorynych", Act::Lose, &["link"]),
    ("mysqladmin", Act::Lose, &["drop"]),
    // The first ones open this Mac to everybody, the others close the way of a phone to it.
    ("tailscale", Act::Publish, &["funnel", "serve"]),
    ("tailscale", Act::Lose, &["down", "logout", "set", "up"]),
];

pub(super) fn reaches_others(name: &str) -> bool {
    SERIOUS.iter().any(|(program, act, _)| *program == name && *act == Act::Publish)
}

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
