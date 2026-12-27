//! What a command would do of the things that somebody may want to keep for himself (`bounds.rs`): a commit, a push, a merge, a
//! comment in his name. The mode that decides by itself (`risk.rs`) asks about whatever is named here, but for everyday work, and whatever
//! else it regrets is named here as well.
//!
//! This is no wall either. A script of the project is looked into, and so is one in another language for the words `git push`; but a
//! program can do all of it and say nothing. What nobody can read here, like an alias, is said to be unclear.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{
    ASKERS, Args, FOUND, LANGUAGES, Line, Need, Place, READS, Request, SHELLS, WITH, after_words_of_the_shell, base,
    does_nothing, gh_asks, is_here, is_history, is_secret, name_of, named, out, runs_another, said_by, says_it_leaves,
    script_in, without_version, words_in,
};
use crate::shell::{self, Command, Step};

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Act {
    Commit,
    /// The main branch gets something new here, by a commit or by a merge.
    CommitMain,
    Push,
    PushMain,
    /// A pull request that is a draft, or its title and its words.
    Draft,
    /// One that asks for a review.
    Ready,
    Merge,
    /// A comment, a review, an issue: words under the name of the person.
    Write,
    /// To a registry, to a server, to everybody.
    Publish,
    /// Something is gone that nobody can bring back, or this Mac itself is changed.
    Lose,
    Packages,
    Keys,
    /// Pages and searches.
    Web,
    /// It cannot be read, so it may be anything.
    Unclear,
}

pub type Acts = BTreeSet<Act>;

pub(super) static NONE: Acts = Acts::new();

/// Everything of that kind in what an agent asks for. `notes` are folders with context, as in `allows`.
pub fn acts(need: &Need, project: &Path, notes: &[PathBuf]) -> Acts {
    let home = std::env::home_dir().unwrap_or_default();
    acts_at(need, &Place { notes, ..Place::new(&home, project) })
}

pub(super) fn acts_at(need: &Need, place: &Place) -> Acts {
    let mut found = Acts::new();
    match need {
        Need::Command(command, from) => {
            let here = from.clone().or_else(|| place.here.clone());
            let mut line = Found::default();
            Place { here, ..place.clone() }.look_through(command, &mut line);
            found.extend(line.acts);
            // As in `is_risky`: anywhere in it, also within a line of another language.
            found.extend(super::opens_a_secret(need).then_some(Act::Keys));
        }
        Need::Edit(paths) => {
            // A hook that is put into `.git` or into the settings of a program runs by itself later.
            let is_safe = |whole: PathBuf| place.owns(&whole) && !is_history(&whole) && !place.gives_orders(&whole);
            let is_own = |path: &String| place.at(path).is_some_and(is_safe);
            found.extend(paths.iter().any(|path| has_keys(path)).then_some(Act::Keys));
            found.extend((!paths.iter().all(is_own)).then_some(Act::Lose));
        }
        Need::Read(path) => found.extend(has_keys(path).then_some(Act::Keys)),
        Need::Web => _ = found.insert(Act::Web),
        Need::Tool(name) => found.extend(place.of_a_tool(name)),
        Need::Look | Need::Other | Need::Question | Need::Plan => {}
    }
    found
}

/// Keys, logins, and the `.env` of a project. One that is only an example has nothing in it.
pub(super) fn has_keys(path: &str) -> bool {
    let name = base(path.trim_end_matches('/')).to_lowercase();
    let is_example = ["example", "sample", "template", "dist"].iter().any(|end| name.ends_with(end));
    // `.env`, `.env.local`, `.env*`
    let is_env =
        name.strip_prefix(".env").is_some_and(|rest| rest.is_empty() || rest.starts_with(['.', '*', '?', '[']));
    // `docker.env` is a file, and `process.env` is a word of a program.
    let is_named = name.strip_suffix(".env").is_some_and(|before| {
        let is_plain = before.chars().all(|letter| letter.is_alphanumeric() || "-_".contains(letter));
        !before.is_empty() && is_plain && !["process", "deno", "bun", "meta"].contains(&before)
    });
    let is_key = [".pem", ".p12", ".pfx", ".key"].iter().any(|end| name.ends_with(end));
    is_secret(path) || name == ".envrc" || (is_env || is_named) && !is_example || is_key
}

/// What these are told about a file shows nobody what is in it. The last ones hand it on to a program of the project.
const ONLY_NAME: &[&str] = &[
    "[", "basename", "dirname", "du", "echo", "fd", "file", "find", "ls", "mkdir", "printf", "stat", "test", "touch",
    "tree", "dotenv", "dotenvx", "env-cmd",
];

/// The first word of these is what they look for.
const LOOK_FOR: &[&str] = &["ag", "awk", "egrep", "fgrep", "grep", "jq", "rg", "sed"];

/// All there are of git itself, but for a few that reach other machines or run whatever they are told, like `send-pack` and `hook`. Any other
/// word is an alias or a program beside it, and nobody knows what it does.
const OF_GIT: &[&str] = &[
    "add",
    "am",
    "annotate",
    "apply",
    "archive",
    "backfill",
    "bisect",
    "blame",
    "branch",
    "bugreport",
    "bundle",
    "cat-file",
    "check-attr",
    "check-ignore",
    "check-mailmap",
    "check-ref-format",
    "checkout",
    "checkout-index",
    "cherry",
    "cherry-pick",
    "citool",
    "clean",
    "clone",
    "column",
    "commit",
    "commit-graph",
    "commit-tree",
    "config",
    "count-objects",
    "credential",
    "describe",
    "diagnose",
    "diff",
    "diff-files",
    "diff-index",
    "diff-pairs",
    "diff-tree",
    "difftool",
    "fast-export",
    "fast-import",
    "fetch",
    "fetch-pack",
    "filter-branch",
    "filter-repo",
    "fmt-merge-msg",
    "for-each-ref",
    "format-patch",
    "fsck",
    "gc",
    "get-tar-commit-id",
    "grep",
    "gui",
    "hash-object",
    "help",
    "index-pack",
    "init",
    "init-db",
    "interpret-trailers",
    "last-modified",
    "lfs",
    "log",
    "ls-files",
    "ls-remote",
    "ls-tree",
    "mailinfo",
    "mailsplit",
    "maintenance",
    "merge",
    "merge-base",
    "merge-file",
    "merge-index",
    "merge-tree",
    "mergetool",
    "mktag",
    "mktree",
    "multi-pack-index",
    "mv",
    "name-rev",
    "notes",
    "pack-objects",
    "pack-refs",
    "patch-id",
    "prune",
    "prune-packed",
    "pull",
    "push",
    "range-diff",
    "read-tree",
    "rebase",
    "reflog",
    "refs",
    "remote",
    "repack",
    "replace",
    "replay",
    "repo",
    "request-pull",
    "rerere",
    "reset",
    "restore",
    "rev-list",
    "rev-parse",
    "revert",
    "rm",
    "send-email",
    "shortlog",
    "show",
    "show-branch",
    "show-index",
    "show-ref",
    "sparse-checkout",
    "stage",
    "stash",
    "status",
    "stripspace",
    "submodule",
    "subtree",
    "switch",
    "symbolic-ref",
    "tag",
    "unpack-file",
    "unpack-objects",
    "update-index",
    "update-ref",
    "update-server-info",
    "var",
    "verify-commit",
    "verify-pack",
    "verify-tag",
    "version",
    "whatchanged",
    "worktree",
    "write-tree",
];

/// What the most common set of aliases for a shell (oh-my-zsh) calls a push, a commit and a merge. Claude Code takes the aliases of
/// the person along: tried with 2.1.332 on 2026-12-25. What stands behind a name of their own nobody sees.
const ALIASES: &[&str] = &[
    "gc", "gca", "gcam", "gcas", "gcasm", "gcmsg", "gcn", "gcs", "gcsm", "gcss", "gcssm", "ggf", "ggfl", "ggp",
    "ggpnp", "ggpush", "gmom", "gmum", "gp", "gpf", "gpf!", "gpoat", "gpod", "gpsup", "gpsupf", "gpu", "gpv", "grev",
    "gwip",
];

/// What is taken from a script: whatever others see. What it changes and reads on this Mac is its own business, as it is in the
/// mode that decides by itself.
const OF_A_SCRIPT: [Act; 9] = [
    Act::Commit,
    Act::CommitMain,
    Act::Push,
    Act::PushMain,
    Act::Draft,
    Act::Ready,
    Act::Merge,
    Act::Write,
    Act::Publish,
];
/// They are given whole command lines to run, each in one word.
const GIVEN_LINES: &[&str] =
    &["chokidar", "concurrently", "entr", "expect", "hyperfine", "nodemon", "onchange", "screen", "tmux", "watchexec"];

/// Settings of git, and names around it, that are a program. In small letters.
const PROGRAMS_OF_GIT: &[&str] = &[
    "core.askpass",
    "core.editor",
    "core.fsmonitor",
    "core.gitproxy",
    "core.pager",
    "core.sshcommand",
    "diff.external",
    "git_askpass",
    "git_editor",
    "git_external_diff",
    "git_pager",
    "git_proxy_command",
    "git_sequence_editor",
    "git_ssh",
    "git_ssh_command",
    "interactive.difffilter",
    "sequence.editor",
    "uploadpack.packobjectshook",
];

/// These are no reason to ask.
const EVERYDAY: [Act; 4] = [Act::Commit, Act::CommitMain, Act::Packages, Act::Web];

/// Scripts call scripts, and some of them themselves.
const DEEPEST: usize = 4;
/// So deep nobody writes one line into another, and each of them costs a piece of the stack.
const MOST_LINES: usize = 12;
/// So many lines are read for one command, with all of its scripts. An agent waits for the answer.
const MOST_WORK: usize = 4_000;
const LARGEST_SCRIPT: u64 = 64 * 1024;
/// Of a `Makefile` and of a `package.json`, where scripts have their names, and of a longer script of the shell: there only the words are looked
/// at. A long one in another language is most likely packed together out of many, and has all sorts of words in it.
const LARGEST_LIST: u64 = 4_000_000;

/// The folder of another package of the same project, by its name or its way: `web`, `@site/web`, `./apps/web`. It lies there, or one folder deeper.
fn package_beside(here: Option<&Path>, name: &str) -> Option<PathBuf> {
    let way = name.trim_start_matches('{').trim_end_matches(['}', '.']).trim_start_matches("./");
    let is_one = |folder: &PathBuf| folder.join("package.json").is_file();
    here?.ancestors().find_map(|top| {
        let own = [way, base(way)].map(|way| top.join(way)).into_iter().find(is_one);
        let deeper =
            || std::fs::read_dir(top).ok()?.take(200).flatten().map(|one| one.path().join(base(way))).find(is_one);
        if is_one(&top.to_owned()) { own.or_else(deeper) } else { None }
    })
}

/// `open x.command`, `open -a Terminal x.sh`. An app that was just built is another matter.
fn opens_a_script(rest: &[String]) -> bool {
    let is_script =
        |word: &String| [".command", ".tool", ".terminal", ".workflow"].iter().any(|end| word.ends_with(end));
    let is_terminal = |two: &[String]| {
        two[0] == "-a" && ["terminal", "iterm", "warp", "ghostty"].iter().any(|app| two[1].to_lowercase().contains(app))
    };
    rest.iter().any(is_script) || rest.windows(2).any(is_terminal)
}

/// Of an agent: with this it asks nobody.
fn is_unasked(word: &str) -> bool {
    let is_option =
        word.starts_with("--") && ["danger", "bypass", "yolo", "full-auto"].iter().any(|part| word.contains(part));
    let is_value = ["bypassPermissions", "never", "approval_policy=never"].contains(&word);
    is_option || is_value || word.contains("danger-full-access")
}

/// Whether a program changes what a project is built with.
fn changes_packages(name: &str, args: &Args) -> bool {
    let first = args.plain.first().copied().unwrap_or_default();
    let second = args.plain.get(1).copied().unwrap_or_default();
    match name {
        "npm" | "pnpm" | "yarn" | "bun" => match first {
            // Without a name it only installs what is written down already.
            "install" | "i" => !second.is_empty(),
            _ => ["add", "remove", "rm", "uninstall", "un", "update", "up", "upgrade", "dedupe"].contains(&first),
        },
        "pip" | "pip3" => {
            let is_from_list = args.has(&["r", "requirement", "e", "editable"]) || second.is_empty() || second == ".";
            first == "uninstall" || first == "install" && !is_from_list
        }
        "uv" => ["add", "remove"].contains(&first) || first == "pip" && second == "install" && args.plain.len() > 2,
        "poetry" | "pdm" => ["add", "remove", "update"].contains(&first),
        "pipenv" => first == "install" && !second.is_empty() || ["uninstall", "update"].contains(&first),
        "cargo" => ["add", "remove", "rm", "update", "install", "uninstall"].contains(&first),
        "go" => first == "get",
        "gem" => ["install", "uninstall", "update"].contains(&first),
        "bundle" => ["add", "remove", "update"].contains(&first),
        "composer" => ["require", "remove", "update"].contains(&first),
        "brew" | "port" | "apt" | "apt-get" => {
            ["install", "reinstall", "uninstall", "remove", "upgrade", "tap"].contains(&first)
        }
        "pod" => first == "update",
        "flutter" | "dart" => first == "pub" && ["add", "remove", "upgrade"].contains(&second),
        "dotnet" => first == "add",
        _ => false,
    }
}

/// What is found in a line.
#[derive(Default)]
pub(super) struct Found {
    pub acts: Acts,
    /// The mode that decides by itself asks about one of its commands. Each is judged alone: beside a commit something unclear would pass for one.
    pub asks: bool,
}

impl Found {
    fn insert(&mut self, act: Act) -> bool {
        self.acts.insert(act)
    }
}

impl Extend<Act> for Found {
    fn extend<T: IntoIterator<Item = Act>>(&mut self, acts: T) {
        self.acts.extend(acts);
    }
}

impl Place<'_> {
    pub(super) fn look_through(&self, text: &str, found: &mut Found) {
        self.work.set(self.work.get() + 1);
        // One line may stand in another, and whoever wants to can write one that stands in itself: `X='eval "$X"'`. The shell would never come to an
        // end with it, and the app would end with the stack.
        let is_too_deep = self.lines >= MOST_LINES || self.work.get() > MOST_WORK;
        let Some(steps) = (!is_too_deep).then(|| shell::read(text)).flatten() else {
            // It may be anything.
            found.insert(Act::Unclear);
            found.asks = true;
            return;
        };
        let mut places = vec![Place { line: Line::default(), lines: self.lines + 1, ..self.clone() }];
        for step in &steps {
            match step {
                Step::Enter => {
                    let outer = places[places.len() - 1].clone();
                    places.push(Place { line: Line::default(), ..outer });
                }
                Step::Leave => {
                    let has_fetched = places.pop().is_some_and(|inner| inner.has_fetched);
                    places.last_mut().expect("a shell ends after it has begun").has_fetched |= has_fetched;
                }
                Step::Run(command) => places.last_mut().expect("the first shell never ends").does(command, found),
            }
        }
    }

    /// Goes through one command.
    fn does(&mut self, command: &Command, found: &mut Found) {
        let words: Vec<String> = command.words.iter().flat_map(|word| self.told(word)).collect();
        if !command.piped {
            self.line = Line::default();
        }
        self.line.texts.extend_from_slice(&command.given);
        let writes: Vec<String> = command.writes.iter().flat_map(|to| self.told(to)).collect();
        let reads: Vec<String> = command.reads.iter().flat_map(|from| self.told(from)).collect();
        let mut own = Found::default();
        own.extend((!writes.iter().all(|to| self.may_put(to))).then_some(Act::Lose));
        own.extend(writes.iter().chain(&reads).any(|path| has_keys(path)).then_some(Act::Keys));
        for (name, value) in words.iter().skip_while(|word| *word == "export").map_while(|word| named(word)) {
            self.setting_of_git(&name.to_lowercase(), value, &mut own);
        }
        self.take(own, found);
        // `bash < ship.sh`
        let given: Vec<String> = reads.iter().filter_map(|from| self.text_of(from, LARGEST_SCRIPT)).collect();
        self.line.texts.extend(given);
        let words = after_words_of_the_shell(&words);
        self.one(words, found);
        self.keep_written(words, &command.given, &writes);
        self.remember(words, command.piped);
    }

    /// `cat > ship.sh <<EOF`, and then `sh ship.sh`: the script is not there yet when somebody looks at the command.
    fn keep_written(&mut self, words: &[String], given: &[String], writes: &[String]) {
        let Some((program, rest)) = words.split_first() else { return };
        let (name, plain) = (name_of(program), Args::read(name_of(program), rest).plain);
        let text = match name {
            "echo" | "printf" => said_by(name, rest),
            _ => given.join("\n"),
        };
        if text.is_empty() {
            return;
        }
        let beside = if name == "tee" { plain } else { Vec::new() };
        for to in writes.iter().map(String::as_str).chain(beside) {
            if let Some(whole) = self.whole(to) {
                let file = self.written.entry(whole).or_default();
                file.push_str(&text);
                file.push('\n');
            }
        }
    }

    /// One command with its words, after those of the shell.
    fn one(&self, words: &[String], found: &mut Found) {
        // `watch 'git push'`, or `$run` for a whole line. A path may have a space in it, and so may what only the shell knows: `${X/a b/c}`.
        if words.first().is_some_and(|word| word.contains(' ') && !word.starts_with(['/', '.', '~', '$'])) {
            return self.look_through(&words.join(" "), found);
        }
        let mut own = Found::default();
        self.look_up(words, &mut own);
        if self.is_regretted(words) {
            // The person may have said yes to all that it does. What is none of the others cannot be undone.
            own.asks |= own.acts.is_empty() || !own.acts.is_subset(self.granted);
            let has_a_name = own.acts.iter().any(|act| !EVERYDAY.contains(act));
            own.extend((!has_a_name).then_some(Act::Lose));
        }
        self.take(own, found);
    }

    /// Whatever has a name is a reason to ask, but for everyday work. Everyday is also a key that cannot get away (`is_risky`), and a commit on a
    /// branch that nobody can see from here.
    fn take(&self, own: Found, found: &mut Found) {
        let is_commit = own.acts.contains(&Act::Commit) || own.acts.contains(&Act::CommitMain);
        let is_a_reason = |act: &Act| match act {
            Act::Keys => false,
            Act::Unclear => !is_commit,
            act => !EVERYDAY.contains(act),
        };
        found.asks |= own.asks || own.acts.difference(self.granted).any(is_a_reason);
        found.extend(own.acts);
    }

    /// What it does, as far as that has a name.
    fn look_up(&self, words: &[String], found: &mut Found) {
        let Some((program, rest)) = words.split_first() else { return };
        let name = name_of(program);
        if does_nothing(program, rest) {
            return;
        }
        if let Some(own) = runs_another(name) {
            let inner = Args::inner(name, rest, own);
            // `env -S 'git push'`, `npx -c 'git push'`: a whole line in one word.
            let before = Args::read(name, &rest[..rest.len() - inner.len()]);
            before.values(&["S", "split-string", "c", "call"]).for_each(|text| self.look_through(text, found));
            let mut inner = without_version(inner);
            if matches!(name, "xargs" | "parallel") && !inner.is_empty() {
                inner = inner.iter().map(|word| word.replace("{}", FOUND)).collect();
                inner.push(FOUND.into());
            }
            return self.one(after_words_of_the_shell(&inner), found);
        }
        let args = Args::read(name, rest);
        let first = args.plain.first().copied().unwrap_or_default();
        let second = args.plain.get(1).copied().unwrap_or_default();
        self.keys_of(name, rest, &args, found);
        if changes_packages(name, &args) {
            found.insert(Act::Packages);
        }
        let publishes =
            WITH.iter().any(|(program, act, words)| *program == name && *act == Act::Publish && words.contains(&first));
        let is_script = match name {
            "make" | "just" | "task" | "rake" => args.plain.iter().any(|word| says_it_leaves(word)),
            "npm" | "pnpm" | "yarn" | "bun" | "turbo" | "nx" | "lerna" | "composer" | "hatch" | "mise" | "pdm"
            | "poe" => says_it_leaves(script_in(&args)),
            _ if SHELLS.contains(&name) || LANGUAGES.contains(&name) => says_it_leaves(script_in(&args)),
            _ => program.contains('/') && says_it_leaves(name),
        };
        if publishes || is_script {
            found.insert(Act::Publish);
        }
        found.extend(out::says(name, &args));
        match name {
            "git" => self.git_does(&args, found),
            "gh" => gh_does(rest, &args, found),
            // The same words for GitLab, which has merge requests.
            "glab" => {
                let plain = args.plain.iter().map(|word| if *word == "mr" { "pr" } else { *word }).collect();
                gh_does(rest, &Args { plain, ..args }, found);
            }
            _ if SHELLS.contains(&name) || matches!(name, "eval" | "source" | ".") => {
                let said: Vec<&str> = args.values(&["c"]).collect();
                said.iter().for_each(|text| self.look_through(text, found));
                if name == "eval" {
                    self.look_through(&rest.join(" "), found);
                } else if said.is_empty() && (first.is_empty() || args.has(&["s"])) {
                    // What another program tells it, or what is typed into it later, stands nowhere.
                    let is_told = !self.line.texts.is_empty() && !self.line.is_changed;
                    let is_known = is_told || args.has(&["help", "version"]);
                    found.extend((!is_known).then_some(Act::Unclear));
                    self.line.texts.iter().for_each(|text| self.look_through(text, found));
                } else if said.is_empty()
                    && let Some(text) = self.text_of(first, LARGEST_LIST)
                {
                    self.script_at(first, &text, found);
                }
            }
            // Graphite: branches that lie on each other, each with a pull request.
            "gt" => match first {
                "submit" | "s" | "ss" => {
                    found.insert(Act::Push);
                    found.insert(if args.has(&["d", "draft"]) { Act::Draft } else { Act::Ready });
                }
                "merge" => _ = found.insert(Act::Merge),
                "create" | "c" | "modify" | "m" | "fold" | "squash" => _ = found.insert(self.commits()),
                _ => {}
            },
            "trap" => self.look_through(first, found),
            _ if GIVEN_LINES.contains(&name) => {
                self.named_in(&rest.join(" "), found);
                rest.iter().filter(|word| word.contains(' ')).for_each(|line| self.look_through(line, found));
            }
            "jj" => self.named_in(&rest.join(" "), found),
            "fd" | "fdfind" => {
                let is_run = |word: &String| matches!(word.as_str(), "-x" | "--exec" | "-X" | "--exec-batch");
                if let Some(at) = rest.iter().position(is_run) {
                    let mut words: Vec<String> = rest[at + 1..].iter().map(|word| word.replace("{}", FOUND)).collect();
                    words.push(FOUND.into());
                    self.with_found(name, &rest[..at]).one(after_words_of_the_shell(&words), found);
                }
            }
            "find" => {
                let place = self.with_found("find", rest);
                let is_run = |word: &String| matches!(word.as_str(), "-exec" | "-execdir" | "-ok" | "-okdir");
                for words in rest.split(is_run).skip(1) {
                    let words = words.iter().take_while(|word| !matches!(word.as_str(), ";" | "+"));
                    let words: Vec<String> = words.map(|word| word.replace("{}", FOUND)).collect();
                    place.one(after_words_of_the_shell(&words), found);
                }
            }
            "uv" | "poetry" | "pipenv" | "hatch" | "bundle" | "mise" => {
                if let Some(at) = rest.iter().position(|word| matches!(word.as_str(), "run" | "exec")) {
                    self.one(Args::inner(name, &rest[at + 1..], 0), found);
                }
            }
            "npm" | "pnpm" | "yarn" | "bun" if matches!(first, "exec" | "dlx" | "x") => {
                args.values(&["c", "call"]).for_each(|text| self.look_through(text, found));
                self.one(&without_version(Args::inner("npx", &Args::inner(name, rest, 0)[1..], 0)), found);
            }
            "bun" if args.has(&["e", "p", "eval", "print"]) => self.another_language(&args, found),
            // It makes a commit, and many let their own script push it.
            "npm" | "pnpm" | "yarn" if first == "version" && !second.is_empty() => {
                found.insert(self.commits());
                self.script_of_a_package(self.here.clone(), first, found);
            }
            "npm" | "pnpm" | "yarn" | "bun" if !first.is_empty() => {
                let there = args.values(&["C", "dir", "prefix", "cwd"]).last();
                let folder = there.map_or(self.here.clone(), |there| self.whole(there));
                // `yarn workspace web ship`
                let of_another = usize::from(first == "workspace") * 2;
                let mut own = args.plain.iter().skip(of_another).filter(|word| !matches!(**word, "run" | "run-script"));
                let script = own.next().copied().unwrap_or_default();
                let mut others: Vec<&str> = args.values(&["filter", "F", "workspace", "w"]).collect();
                others.extend((of_another > 0).then_some(second));
                for other in others {
                    self.script_of_a_package(package_beside(folder.as_deref(), other), script, found);
                }
                self.script_of_a_package(folder, script, found);
                if name == "bun" {
                    self.another_language(&args, found);
                }
                // `pnpm wrangler`: a program among its packages. With npm it would be the name of a script.
                if name != "npm" && !matches!(first, "run" | "run-script" | "install") {
                    self.one(Args::inner(name, rest, 0), found);
                }
            }
            // Nothing is run with these.
            "make" if args.has(&["n", "dry-run", "just-print", "help", "version"]) => {}
            "just" if args.has(&["l", "list", "summary", "show", "n", "dry-run", "dump", "help", "version"]) => {}
            "make" | "just" => {
                let there = args.values(&["C", "directory", "d", "working-directory"]).last();
                let folder = there.map_or(self.here.clone(), |there| self.whole(there));
                let named: Vec<&str> = args.values(&["f", "file", "makefile", "justfile"]).collect();
                let usual = if name == "make" {
                    ["GNUmakefile", "makefile", "Makefile"]
                } else {
                    ["justfile", "Justfile", ".justfile"]
                };
                self.rules_of_make(folder, if named.is_empty() { &usual } else { &named }, &args.plain, found);
                if named.contains(&"-") {
                    self.line.texts.iter().for_each(|text| self.named_in(text, found));
                }
            }
            // The frameworks have a program of their own behind it.
            "php" | "python" | "python3" if matches!(base(first), "artisan" | "manage.py" | "setup.py") => {
                let at = rest.iter().position(|word| word == first).unwrap_or_default();
                self.one(&rest[at..], found);
            }
            // `python -m pip install x`
            "python" | "python3" if rest.iter().any(|word| word == "-m") => {
                let at = rest.iter().position(|word| word == "-m").unwrap_or_default();
                self.one(&rest[at + 1..], found);
            }
            "node" if args.has(&["run"]) => {
                for script in args.values(&["run"]) {
                    found.extend(says_it_leaves(script).then_some(Act::Publish));
                    self.script_of_a_package(self.here.clone(), script, found);
                }
            }
            _ if LANGUAGES.contains(&name) => self.another_language(&args, found),
            // It is given words, and can still run a program.
            "awk" if rest.iter().any(|word| word.contains("system(")) => self.named_in(&rest.join(" "), found),
            // They run it where nobody sees what it does.
            "automator" => _ = found.insert(Act::Unclear),
            "shortcuts" if first == "run" => _ = found.insert(Act::Unclear),
            "open" if opens_a_script(rest) => _ = found.insert(Act::Unclear),
            // Other histories than that of git.
            "hg" | "sl" if first == "push" => _ = found.insert(Act::Push),
            "svn" if matches!(first, "commit" | "ci") => _ = found.insert(Act::Push),
            // `nc -z localhost 3000` only looks whether somebody is there.
            "nc" | "ncat" | "netcat" | "telnet" if !args.has(&["z", "l"]) && !first.is_empty() && !is_here(first) => {
                _ = found.insert(Act::Publish)
            }
            _ if ALIASES.contains(&name) => _ = found.insert(Act::Unclear),
            // An agent that this one starts, and that has nobody to ask: what it will do stands nowhere.
            "agy" | "claude" | "codex" | "gemini" | "opencode"
                if rest.iter().any(|word| is_unasked(word) || name == "gemini" && word == "-y") =>
            {
                _ = found.insert(Act::Unclear)
            }
            "docker" | "docker-compose" | "podman" if first == "push" || second == "push" || args.has(&["push"]) => {
                _ = found.insert(Act::Publish)
            }
            "supabase" if args.plain.iter().any(|word| ["push", "deploy"].contains(word)) => {
                _ = found.insert(Act::Publish)
            }
            "rsync" if args.plain.iter().any(|path| path.contains(':')) => _ = found.insert(Act::Publish),
            _ if ASKERS.contains(&name) => {
                let Request { sends, is_foreign, .. } = Request::read(name, rest);
                let text = rest.join(" ");
                match (is_foreign, sends) {
                    (true, true) if text.contains("api.github.com") => _ = found.insert(of_a_request(&text)),
                    (true, true) => _ = found.insert(Act::Publish),
                    (true, false) => _ = found.insert(Act::Web),
                    _ => {}
                }
            }
            // What runs on this Mac is a part of the work.
            "open" if args.plain.iter().any(|word| word.contains("://") && !is_here(word)) => {
                _ = found.insert(Act::Web)
            }
            _ if out::reaches_others(name) && self.is_regretted(words) => _ = found.insert(Act::Publish),
            _ if program.contains('/') => {
                // Without a first line that names a program the shell runs it.
                let is_of_the_shell = self.is_new(program) || name.ends_with(".sh");
                let is_one = |text: &String| text.starts_with("#!") || is_of_the_shell;
                let Some(text) = self.text_of(program, LARGEST_LIST).filter(is_one) else { return };
                let runs = text.lines().next().unwrap_or_default();
                if !runs.starts_with("#!") || runs.ends_with("sh") || runs.contains("sh ") {
                    self.script_at(program, &text, found);
                } else if text.len() as u64 <= LARGEST_SCRIPT {
                    self.named_in(&text, found);
                }
            }
            // To these all of it is names and texts, also behind `--`.
            _ if super::ONLY_NAMES.contains(&name) || LOOK_FOR.contains(&name) => {}
            // `op run -- git push`: many programs run what stands behind this.
            _ if rest.iter().any(|word| word == "--") => {
                let at = rest.iter().position(|word| word == "--").unwrap_or_default();
                self.one(after_words_of_the_shell(&rest[at + 1..]), found);
            }
            // `rtk git push`: whatever that program is, it runs another one.
            _ => {
                let is_call = |two: &[String]| match name_of(&two[0]) {
                    "git" => OF_GIT.contains(&two[1].as_str()),
                    "gh" | "glab" => ["api", "issue", "mr", "pr", "release", "workflow"].contains(&two[1].as_str()),
                    "npm" | "pnpm" | "yarn" | "cargo" => two[1] == "publish",
                    _ => false,
                };
                if let Some(at) = rest.windows(2).position(is_call) {
                    self.one(&rest[at..], found);
                }
            }
        }
    }

    /// A script as it lies there, or as it was written a moment ago.
    fn text_of(&self, path: &str, most: u64) -> Option<String> {
        let whole = self.whole(path).filter(|_| !has_keys(path))?;
        if let Some(text) = self.written.get(&whole) {
            return Some(text.clone());
        }
        words_in(&whole, most)
    }

    /// Whether the commands before this one have written it.
    fn is_new(&self, path: &str) -> bool {
        self.whole(path).is_some_and(|whole| self.written.contains_key(&whole))
    }

    /// One that was written a moment ago is no script of the project: all that it does was told here.
    fn script_at(&self, path: &str, text: &str, found: &mut Found) {
        if self.is_new(path) && self.depth < DEEPEST {
            Place { depth: self.depth + 1, line: Line::default(), ..self.clone() }.look_through(text, found);
        } else {
            self.script(text, self.here.clone(), found);
        }
    }

    /// Commands that stand somewhere else and run in this folder.
    fn script(&self, text: &str, here: Option<PathBuf>, found: &mut Found) {
        if self.depth >= DEEPEST {
            return;
        }
        let mut own = Found::default();
        let is_long = text.len() as u64 > LARGEST_SCRIPT;
        if !is_long {
            let place = Place { here, depth: self.depth + 1, line: Line::default(), ..self.clone() };
            place.look_through(text, &mut own);
        }
        // There are things in it that are not read here.
        if is_long || own.acts.contains(&Act::Unclear) {
            self.named_in(text, &mut own);
        }
        found.extend(own.acts.into_iter().filter(|act| OF_A_SCRIPT.contains(act)));
    }

    /// `pnpm ship`: what `package.json` has under that name, with what runs before it and after it.
    fn script_of_a_package(&self, folder: Option<PathBuf>, name: &str, found: &mut Found) {
        let above =
            |folder: PathBuf| folder.ancestors().map(Path::to_owned).find(|one| one.join("package.json").is_file());
        let Some(folder) = folder.and_then(above) else { return };
        // Whoever makes it too large to be read would hide what stands there.
        let Some(text) = words_in(&folder.join("package.json"), LARGEST_LIST) else {
            found.insert(Act::Unclear);
            return;
        };
        let package: Value = serde_json::from_str(&text).unwrap_or_default();
        for one in [format!("pre{name}"), name.to_owned(), format!("post{name}")] {
            if let Some(text) = package["scripts"][&one].as_str() {
                self.script(text, Some(folder.clone()), found);
            }
        }
    }

    /// The lines under `ship:` in a `Makefile` or a `justfile`, and those of the rules that it needs. Each once: in a large project thousands of them need
    /// the same ones, and somebody waits for this.
    fn rules_of_make(&self, folder: Option<PathBuf>, files: &[&str], names: &[&str], found: &mut Found) {
        let Some(folder) = folder else { return };
        let Some(file) = files.iter().map(|file| folder.join(file)).find(|file| file.is_file()) else { return };
        let Some(text) = words_in(&file, LARGEST_LIST) else {
            found.insert(Act::Unclear);
            return;
        };
        let lines: Vec<&str> = text.lines().collect();
        let mut rules: HashMap<&str, (usize, &str)> = HashMap::new();
        for (at, line) in lines.iter().enumerate().filter(|(_, line)| !line.starts_with(['\t', ' ', '#', '.'])) {
            // `CC := gcc` is no rule.
            let Some((head, needs)) = line.split_once(':').filter(|(_, needs)| !needs.starts_with('=')) else {
                continue;
            };
            let heads = head.split_whitespace().map(|name| name.trim_start_matches('@'));
            heads.for_each(|name| _ = rules.entry(name).or_insert((at, needs)));
        }
        let mut next: Vec<&str> = names.iter().copied().filter(|name| !name.contains('=')).collect();
        if next.is_empty() {
            // Nobody has named one, and then it is the first.
            next.extend(rules.iter().min_by_key(|(_, (at, _))| *at).map(|(name, _)| *name));
        }
        for depth in self.depth..DEEPEST {
            let mut needed = Vec::new();
            for (at, needs) in next.iter().filter_map(|name| rules.remove(name)) {
                let own = lines[at + 1..].iter().take_while(|line| line.starts_with(['\t', ' ']) || line.is_empty());
                let own: Vec<&str> = own.map(|line| line.trim_start_matches(['\t', ' ', '@', '-', '+'])).collect();
                let place = Place { depth, ..self.clone() };
                place.script(&own.join("\n").replace("$$", "$"), Some(folder.clone()), found);
                needed.extend(needs.split_whitespace());
            }
            next = needed;
        }
    }

    /// Code that stands in the command itself, or in a file: only the words in it are known.
    fn another_language(&self, args: &Args, found: &mut Found) {
        let (is_told, plain) = match args.plain.split_first() {
            // `deno eval 'code'`
            Some((first, rest)) if ["run", "eval"].contains(first) => (*first == "eval", rest),
            _ => (false, args.plain.as_slice()),
        };
        let first = plain.first().copied().unwrap_or_default();
        let mut said: Vec<&str> = args.values(&["c", "e", "p", "r", "eval", "print"]).collect();
        said.extend(is_told.then_some(first));
        if first.is_empty() || first == "-" {
            said.extend(self.line.texts.iter().map(String::as_str));
            // As with a shell: it waits for words that nobody sees here.
            let only_waits = args.options.iter().all(|(option, _)| ["i", "q"].contains(option));
            found.extend(((said.is_empty() || self.line.is_changed) && only_waits).then_some(Act::Unclear));
        }
        for text in &said {
            self.named_in(text, found);
            // A key in the same text gets away with it (`is_risky`).
            let mut addresses = text.split("://").skip(1);
            let is_far = text.contains("http") && addresses.any(|rest| !is_here(rest));
            found.extend(is_far.then_some(Act::Web));
            let mut names = text.split(|letter: char| letter.is_whitespace() || "\"'`()[]{},;=".contains(letter));
            found.extend(names.any(has_keys).then_some(Act::Keys));
        }
        if said.is_empty()
            && let Some(text) = self.text_of(first, LARGEST_SCRIPT)
        {
            self.named_in(&text, found);
        }
    }

    /// The same in a text that nobody reads here as commands: `subprocess.run(["git", "push", "origin", "main"])`. Only what leaves
    /// this Mac: a test that commits something in a folder of its own is everyday work.
    fn named_in(&self, text: &str, found: &mut Found) {
        let words = text.split(|letter: char| !(letter.is_alphanumeric() || "-_".contains(letter)));
        let words: Vec<&str> = words.filter(|word| !word.is_empty()).collect();
        for (at, word) in words.iter().enumerate() {
            let next = &words[at + 1..words.len().min(at + 6)];
            let has = |names: &[&str]| next.iter().any(|word| names.contains(word));
            match *word {
                "git" if has(&["push"]) && !has(&["stash"]) => {
                    let is_main = has(&["main", "master", "--all", "--mirror"]) || self.is_on_main();
                    found.insert(if is_main { Act::PushMain } else { Act::Push });
                }
                "gh" | "glab" if matches!(next.first(), Some(&("pr" | "mr"))) => {
                    let act = match next.get(1).copied().unwrap_or_default() {
                        "merge" => Act::Merge,
                        "create" | "new" if text.contains("--draft") => Act::Draft,
                        "create" | "new" | "ready" => Act::Ready,
                        "comment" | "review" | "close" => Act::Write,
                        _ => continue,
                    };
                    found.insert(act);
                }
                "gh" | "glab" if matches!(next, ["release" | "workflow", verb, ..] if !READS.contains(verb)) => {
                    found.insert(Act::Publish);
                }
                "npm" | "pnpm" | "yarn" | "cargo" if next.first() == Some(&"publish") => _ = found.insert(Act::Publish),
                _ => {}
            }
        }
    }

    /// What a tool of a connected server says about itself by its name. Nobody here knows the ones that say nothing.
    fn of_a_tool(&self, name: &str) -> Option<Act> {
        let (server, tool) = name.split_once('/')?;
        let (server, tool) = (server.to_lowercase(), tool.to_lowercase());
        let has = |words: &[&str]| words.iter().any(|word| tool.contains(word));
        let keeps_code = ["github", "gitlab"].iter().any(|host| server.contains(host));
        let is_git = server.contains("git") && !keeps_code;
        let act = match keeps_code {
            true if has(&["merge"]) => Act::Merge,
            // They write into the repository there, on whatever branch is named.
            true if has(&["push_files", "create_or_update_file", "delete_file"]) => Act::PushMain,
            true if has(&["create_branch"]) => Act::Push,
            true if has(&["create_pull"]) => Act::Ready,
            true if has(&["release", "workflow", "fork", "create_repo"]) => Act::Publish,
            true => Act::Write,
            false if is_git && has(&["push"]) => self.pushes(),
            false if is_git && has(&["commit", "merge"]) => self.commits(),
            false if has(&["deploy", "publish"]) => Act::Publish,
            false if has(&["delete", "remove", "destroy"]) => Act::Lose,
            false if has(&["send", "reply", "comment", "invite", "post_", "issue", "ticket"]) => Act::Write,
            false => return None,
        };
        Some(act)
    }

    fn is_on_main(&self) -> bool {
        self.current_branch().is_some_and(|branch| self.is_main(&branch))
    }

    fn commits(&self) -> Act {
        if self.is_on_main() { Act::CommitMain } else { Act::Commit }
    }

    /// Without a word about which branch.
    fn pushes(&self) -> Act {
        if self.is_on_main() { Act::PushMain } else { Act::Push }
    }

    fn keys_of(&self, name: &str, rest: &[String], args: &Args, found: &mut Found) {
        let is_opened = match name {
            _ if ONLY_NAME.contains(&name) => false,
            // Whatever it is copied to is only written.
            "cp" | "mv" | "ln" => {
                args.plain.split_last().is_some_and(|(_, from)| from.iter().any(|path| has_keys(path)))
            }
            "git" => {
                let opens = ["add", "cat-file", "diff", "grep", "show"];
                // `HEAD:.env` is one of an older day.
                let names = |word: &String| has_keys(word.rsplit(':').next().unwrap_or(word));
                args.plain.first().is_some_and(|act| opens.contains(act)) && rest.iter().any(names)
            }
            "security" => args.plain.first().is_some_and(|act| act.starts_with("find-") && *act != "find-identity"),
            _ if LOOK_FOR.contains(&name) => args.plain.iter().skip(1).any(|word| has_keys(word)),
            // A program is started with it, and nobody sees it.
            _ => rest.iter().enumerate().any(|(at, word)| has_keys(word) && !(at > 0 && rest[at - 1] == "--env-file")),
        };
        found.extend(is_opened.then_some(Act::Keys));
    }

    /// `git switch -c fix && git commit`: the second one is not on the main branch any more.
    pub(super) fn follow(&mut self, words: &[String]) {
        let Some((program, rest)) = words.split_first() else { return };
        let args = Args::read(name_of(program), rest);
        // Before the act this letter gives git a setting, and behind it a new branch.
        let created = args.values(&["c"]).last().filter(|name| !name.contains('='));
        let is_new = args.has(&["b", "B", "create", "orphan"]);
        match (name_of(program), args.plain.as_slice()) {
            ("git", ["switch", ..]) if created.is_some() => self.branch = created.map(str::to_owned),
            ("git", ["switch" | "checkout", name, others @ ..]) if is_new || others.is_empty() => {
                let is_file = !is_new && self.whole(name).is_some_and(|whole| whole.exists());
                if !is_file {
                    self.branch = Some((*name).to_owned());
                }
            }
            ("gh", ["pr", "checkout" | "co", ..]) => self.branch = Some(String::new()),
            _ => {}
        }
    }

    fn is_main(&self, branch: &str) -> bool {
        let of_the_remote = || {
            let head = self.repository_here()?.join("refs/remotes/origin/HEAD");
            Some(words_in(&head, LARGEST_SCRIPT)?.trim().strip_prefix("ref: refs/remotes/origin/")?.to_owned())
        };
        matches!(branch, "main" | "master" | "trunk") || of_the_remote().is_some_and(|main| main == branch)
    }

    /// Of the repository around the folder where the command runs, not of the project.
    fn repository_here(&self) -> Option<PathBuf> {
        super::repository_of(self.here.as_deref()?)
    }

    /// Nothing when no branch is checked out, or when nobody knows where it runs.
    fn current_branch(&self) -> Option<String> {
        if self.branch.is_some() {
            return self.branch.clone();
        }
        let mark = self.here.as_deref()?.ancestors().map(|folder| folder.join(".git")).find(|mark| mark.exists())?;
        // A working copy has only a file there, which leads to its own place.
        let own = if mark.is_dir() {
            mark
        } else {
            PathBuf::from(words_in(&mark, LARGEST_SCRIPT)?.strip_prefix("gitdir:")?.trim())
        };
        let head = words_in(&own.join("HEAD"), LARGEST_SCRIPT)?;
        Some(head.trim().strip_prefix("ref: refs/heads/")?.to_owned())
    }

    /// `git -C site commit` has to do with what lies there, and with the branch that is checked out there: the place, and the words without it.
    pub(super) fn where_git_runs<'a>(&self, args: &Args<'a>) -> Option<(Self, Args<'a>)> {
        let leads = |option: &str, to: &str| {
            let whole = self.whole(to).filter(|whole| whole.is_dir())?;
            if option == "C" { Some(whole) } else { whole.parent().map(Path::to_owned) }
        };
        let mut there = args.options.iter().rev().filter(|(option, _)| leads_elsewhere(option));
        let there = there.find_map(|(option, to)| leads(option, (*to)?))?;
        let options = args.options.iter().filter(|(option, _)| !leads_elsewhere(option)).copied().collect();
        let args = Args { options, plain: args.plain.clone(), is_split: args.is_split };
        Some((Place { here: Some(there), branch: None, ..self.clone() }, args))
    }

    /// `-c core.sshCommand=...`, `git config alias.p '!git push'`, `GIT_EDITOR=... git rebase -i`: a program that git runs, now or with the
    /// next command of the person.
    fn setting_of_git(&self, name: &str, value: &str, found: &mut Found) {
        // They only show something or wait for the person, or are what git takes by itself.
        const KNOWN: &[&str] = &[
            "",
            ":",
            "cache",
            "cat",
            "code",
            "delta",
            "false",
            "less",
            "nano",
            "osxkeychain",
            "ssh",
            "store",
            "true",
            "vi",
            "vim",
        ];
        let ends = [".clean", ".cmd", ".command", ".driver", ".helper", ".process", ".program", ".smudge", ".textconv"];
        let runs = PROGRAMS_OF_GIT.contains(&name)
            || name.starts_with("alias.") && value.starts_with('!')
            || name.starts_with("pager.")
            || ends.iter().any(|end| name.contains('.') && name.ends_with(end));
        if name == "core.hookspath" {
            found.extend((value != "/dev/null" && !self.holds(value)).then_some(Act::Lose));
        }
        let line = value.trim_start_matches('!');
        let leads_somewhere = line.split(' ').any(|word| word.len() > 1 && word.starts_with(['/', '.', '~']));
        let is_one = !leads_somewhere && !line.contains([';', '&', '|', '$', '`', '\n']);
        let is_known = is_one && KNOWN.contains(&line.split(' ').next().unwrap_or_default());
        if !runs || is_known || line == "gh auth git-credential" {
            return;
        }
        self.look_through(line, found);
        // A program of nobody knows whom, or a file that it reads. Beside a commit something unclear would pass for one.
        found.extend(leads_somewhere.then_some(Act::Lose));
    }

    fn git_does(&self, args: &Args, found: &mut Found) {
        let Some((act, others)) = args.plain.split_first() else { return };
        let has = |names: &[&str]| args.has(names);
        if let Some((there, args)) = self.where_git_runs(args) {
            return there.git_does(&args, found);
        }
        if !OF_GIT.contains(act) {
            found.insert(Act::Unclear);
        }
        for (name, value) in args.values(&["c"]).filter_map(|setting| setting.split_once('=')) {
            self.setting_of_git(&name.to_lowercase(), value, found);
        }
        if let ("config", [name, value, ..]) = (*act, others) {
            self.setting_of_git(&name.to_lowercase(), value, found);
        }
        // In a folder that only the shell knows it may be the main branch.
        let is_unknown =
            |(option, to): &(&str, Option<&str>)| leads_elsewhere(option) && to.is_some_and(|to| to.contains('$'));
        let is_lost = self.here.is_none() && self.branch.is_none() || args.options.iter().any(is_unknown);
        match *act {
            "commit" | "merge" | "cherry-pick" | "revert" | "am" => {
                if !has(&["abort", "quit", "skip", "dry-run"]) {
                    found.insert(self.commits());
                    found.extend(is_lost.then_some(Act::Unclear));
                }
            }
            // They run what they are given.
            "rebase" | "bisect" | "submodule" => {
                // `git bisect run sh -c '...'`, `git rebase --exec='...'`
                let said = others.iter().copied().chain(args.values(&["c", "exec"]));
                self.named_in(&said.collect::<Vec<_>>().join(" "), found);
            }
            "push" if has(&["n", "dry-run"]) => {}
            "push" => {
                let refs = others.get(1..).unwrap_or_default();
                if has(&["tags", "follow-tags"]) {
                    found.insert(Act::Publish);
                }
                if has(&["all", "mirror", "branches"]) {
                    found.insert(Act::PushMain);
                }
                // An address and no name: who is there nobody can see from here, and it may be anybody.
                found.extend(others.first().is_some_and(|to| is_an_address(to)).then_some(Act::Publish));
                // Without a look at what is there now somebody else's work can be lost.
                if has(&["f", "force"]) || refs.iter().any(|one| one.starts_with('+')) {
                    found.insert(Act::Lose);
                }
                if refs.is_empty() && !has(&["tags", "all", "mirror", "branches"]) {
                    found.insert(self.pushes());
                    found.extend(is_lost.then_some(Act::Unclear));
                }
                for one in refs {
                    let (from, to) = one.trim_start_matches('+').rsplit_once(':').unwrap_or(("", one));
                    let to = to.strip_prefix("refs/heads/").unwrap_or(to);
                    // `$(git branch --show-current)`
                    let is_here = matches!(to, "HEAD" | "@") || to.contains(shell::UNKNOWN);
                    let goes = one.starts_with(':') && from.is_empty() || has(&["d", "delete"]);
                    found.insert(match to {
                        _ if self.is_main(to) || is_here && self.is_on_main() => Act::PushMain,
                        // It may be any branch.
                        _ if to.contains('$') && !is_here => Act::Unclear,
                        // Of all branches that are there.
                        _ if to.contains('*') || *one == ":" => Act::PushMain,
                        // A version begins a release in most repositories.
                        _ if to.starts_with("refs/tags/") || is_version(to) => Act::Publish,
                        _ if goes => Act::Lose,
                        _ => Act::Push,
                    });
                }
            }
            "lfs" | "subtree" if others.first() == Some(&"push") => _ = found.insert(Act::Push),
            "send-email" => _ = found.insert(Act::Write),
            _ => {}
        }
    }
}

/// An option of git with a folder. Behind `commit` the same letter means another commit, and that is none.
fn leads_elsewhere(option: &str) -> bool {
    matches!(option, "C" | "git-dir")
}

/// `https://example.com/site.git`, `git@example.com:me/site.git`. A folder of this Mac is none.
fn is_an_address(to: &str) -> bool {
    to.contains("://") || to.split_once(':').is_some_and(|(host, _)| !host.is_empty() && !host.contains('/'))
}

/// `v1.2.3`, `1.2.0-beta.1`
fn is_version(name: &str) -> bool {
    let numbers = name.trim_start_matches('v');
    numbers.starts_with(|letter: char| letter.is_ascii_digit()) && numbers.contains('.')
}

fn gh_does(rest: &[String], args: &Args, found: &mut Found) {
    let Some((group, others)) = args.plain.split_first() else { return };
    let verb = others.first().copied().unwrap_or_default();
    let act = match (*group, verb) {
        ("auth", "token") => Act::Keys,
        ("auth" | "secret" | "variable" | "ssh-key" | "gpg-key" | "config" | "alias" | "extension", _)
            if gh_asks(rest, args) =>
        {
            Act::Lose
        }
        ("api", _) if gh_asks(rest, args) => of_a_request(&rest.join(" ")),
        _ if !gh_asks(rest, args) => return,
        ("pr", "create" | "new") => {
            if args.has(&["d", "draft"]) {
                Act::Draft
            } else {
                Act::Ready
            }
        }
        ("pr", "ready") => {
            if args.has(&["undo"]) {
                Act::Draft
            } else {
                Act::Ready
            }
        }
        ("pr", "edit" | "update-branch") => Act::Draft,
        ("pr", "merge") => Act::Merge,
        ("repo" | "release" | "cache", "delete") => Act::Lose,
        ("release" | "workflow" | "run" | "gist" | "repo" | "cache", _) => Act::Publish,
        _ => Act::Write,
    };
    found.insert(act);
}

/// A request to GitHub that changes something there.
fn of_a_request(text: &str) -> Act {
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    if has(&["/merge", "mergePullRequest", "enablePullRequestAutoMerge", "mergeBranch"]) {
        Act::Merge
    } else if has(&["-X DELETE", "-XDELETE", "--method DELETE", "--method=DELETE", "--request DELETE"]) {
        Act::Lose
    } else if has(&["/releases", "/dispatches", "/deployments", "/pages"]) {
        Act::Publish
    } else if has(&["/git/refs", "/contents/", "createCommitOnBranch", "updateRef"]) {
        Act::PushMain
    } else if has(&["markPullRequestReadyForReview"]) {
        Act::Ready
    } else if text.split_whitespace().any(|word| word.trim_end_matches('/').ends_with("/pulls"))
        || has(&["createPullRequest"])
    {
        if has(&["draft=true", "\"draft\":true", "\"draft\": true", "draft: true"]) { Act::Draft } else { Act::Ready }
    } else {
        Act::Write
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place<'a>(notes: &'a [PathBuf]) -> Place<'a> {
        Place { notes, ..Place::new(Path::new("/Users/me"), Path::new("/Users/me/site")) }
    }

    fn seen(command: &str) -> Vec<Act> {
        let notes = ["/Users/me/Notes".into()];
        acts_at(&Need::Command(command.into(), None), &place(&notes)).into_iter().collect()
    }

    /// Whatever the person would be asked about has a name here, so that nothing goes past the boundaries unseen.
    #[test]
    fn everything_that_is_asked_about_is_named() {
        let asked = include_str!("../../tests/commands/asked.txt").trim().split("\n===\n");
        let nameless: Vec<&str> = asked.filter(|command| seen(command).is_empty()).collect();
        assert!(nameless.is_empty(), "without a name:\n{}", nameless.join("\n===\n"));
    }

    /// At night nobody is there to say that it was a mistake.
    #[test]
    fn everyday_work_stays_within_the_boundaries() {
        let everyday = include_str!("../../tests/commands/everyday.txt").trim().split("\n===\n");
        let harmless = [Act::Commit, Act::Packages, Act::Web];
        let held: Vec<String> = everyday
            .map(|command| (command, seen(command)))
            .filter(|(_, acts)| acts.iter().any(|act| !harmless.contains(act)))
            .map(|(command, acts)| format!("{acts:?}:\n{command}"))
            .collect();
        assert!(held.is_empty(), "held back:\n{}", held.join("\n===\n"));
    }

    #[test]
    fn a_command_is_named_by_what_it_does() {
        let list = include_str!("../../tests/commands/acts.txt");
        let mut wrong = Vec::new();
        for (names, command) in list.trim().split("\n===\n").map(|one| one.split_once('\n').unwrap()) {
            let expected: Vec<Act> = names
                .split_whitespace()
                .filter(|name| *name != "-")
                .map(|name| serde_json::from_value(name.into()).unwrap_or_else(|_| panic!("{name}")))
                .collect();
            if seen(command).into_iter().collect::<Acts>() != expected.into_iter().collect() {
                wrong.push(format!("{names}, not {:?}:\n{command}", seen(command)));
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n===\n"));
    }

    #[test]
    fn the_branch_is_the_one_that_is_checked_out_and_a_new_one_counts_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().canonicalize().unwrap();
        let (site, copy) = (top.join("site"), top.join("copy"));
        std::fs::create_dir_all(site.join(".git/worktrees/copy")).unwrap();
        std::fs::create_dir_all(site.join(".git/refs/remotes/origin")).unwrap();
        std::fs::create_dir(&copy).unwrap();
        std::fs::write(site.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::write(copy.join(".git"), format!("gitdir: {}\n", site.join(".git/worktrees/copy").display())).unwrap();
        std::fs::write(site.join(".git/worktrees/copy/HEAD"), "ref: refs/heads/fix-login\n").unwrap();
        let at = |folder: &Path, command: &str| -> Vec<Act> {
            let need = Need::Command(command.into(), Some(folder.to_owned()));
            acts_at(&need, &Place::new(Path::new("/Users/me"), &site)).into_iter().collect()
        };
        for (command, there, elsewhere) in [
            ("git commit -m x", Act::CommitMain, Act::Commit),
            ("git push", Act::PushMain, Act::Push),
            ("git push origin HEAD", Act::PushMain, Act::Push),
            ("git merge fix", Act::CommitMain, Act::Commit),
            ("git switch -c fix && git commit -m x", Act::Commit, Act::Commit),
            ("git checkout main && git commit -m x", Act::CommitMain, Act::CommitMain),
        ] {
            assert_eq!((at(&site, command), at(&copy, command)), (vec![there], vec![elsewhere]), "{command}");
        }
        assert_eq!(at(&site, &format!("git -C {} commit -m x", copy.display())), [Act::Commit]);
        // Whatever the main branch is called there.
        std::fs::write(site.join(".git/refs/remotes/origin/HEAD"), "ref: refs/remotes/origin/develop\n").unwrap();
        std::fs::write(site.join(".git/HEAD"), "ref: refs/heads/develop\n").unwrap();
        assert_eq!(at(&site, "git push"), [Act::PushMain]);
        std::fs::write(site.join(".git/HEAD"), "0123456789\n").unwrap();
        assert_eq!(at(&site, "git commit -m x"), [Act::Commit], "no branch at all");
    }

    /// A line of the person ends at a push, however the push is wrapped.
    #[test]
    fn a_script_of_the_project_is_looked_into() {
        let dir = tempfile::tempdir().unwrap();
        let site = dir.path().canonicalize().unwrap().join("site");
        std::fs::create_dir_all(site.join("scripts")).unwrap();
        std::fs::create_dir_all(site.join("web/src")).unwrap();
        for (name, text) in [
            ("ship.sh", "#!/usr/bin/env bash\nset -e\npnpm build\ngit push origin fix\n"),
            ("scripts/release", "#!/bin/sh\ngh pr merge --auto \"$1\"\n"),
            ("scripts/odd.sh", "say() { echo \"it's\n}\ngit push origin main\n"),
            ("scripts/ship.py", "#!/usr/bin/env python3\nrun(['git', 'push', 'origin', 'main'])\n"),
            ("scripts/check.sh", "#!/bin/sh\nsource .env\nrm -rf \"$TMP\" ~/old\nsudo true\n"),
            ("scripts/round.sh", "sh scripts/round.sh\n"),
            (".env", "git push origin main\n"),
            ("ops.mk", "all:\n\tgh pr merge --auto\n"),
            ("justfile", "@ship target='fix': check\n    git push origin {{target}}\n\ncheck:\n    cargo test\n"),
            ("package.json", r#"{"workspaces":["web"]}"#),
            ("drop.sql", "DROP TABLE users;\n"),
            ("Makefile", "ship: build\n\t@git push origin fix\n\nbuild:\n\tcargo publish\n\ntest:\n\tcargo test\n"),
            (
                "web/package.json",
                r#"{"scripts":{"ship":"pnpm build && pnpm out","out":"git push --follow-tags","build":"vite build","posttest":"npm publish"}}"#,
            ),
        ] {
            std::fs::write(site.join(name), text).unwrap();
        }
        let place = Place::new(Path::new("/Users/me"), &site);
        let seen =
            |command: &str| -> Vec<Act> { acts_at(&Need::Command(command.into(), None), &place).into_iter().collect() };
        // With a comment from the time before UTF-8, as many have it that are older than their project here.
        let old = |text: &str| [b"# \xc2\xfb\xea\xeb\xe0\xe4\xea\xe0\n", text.as_bytes()].concat();
        std::fs::write(site.join("scripts/old.sh"), old("git push origin main\n")).unwrap();
        std::fs::create_dir(site.join("old")).unwrap();
        std::fs::write(site.join("old/Makefile"), old("ship:\n\tgit push origin fix\n")).unwrap();
        for (command, acts) in [
            ("sh scripts/old.sh", &[Act::PushMain][..]),
            ("make -C old ship", &[Act::Push]),
            ("bash ship.sh", &[Act::Push]),
            ("bash < ship.sh", &[Act::Push]),
            ("python3 < scripts/ship.py", &[Act::PushMain]),
            ("./ship.sh && echo done", &[Act::Push]),
            ("cd scripts && ./release 12", &[Act::Merge, Act::Publish]),
            ("sh scripts/odd.sh", &[Act::PushMain]),
            ("python3 scripts/ship.py", &[Act::PushMain]),
            ("scripts/ship.py", &[Act::PushMain]),
            // What it does on this Mac is its own business, as in the mode that decides by itself.
            ("sh scripts/check.sh", &[]),
            ("sh scripts/round.sh", &[]),
            ("source .env", &[Act::Keys]),
            ("make ship", &[Act::Push, Act::Publish]),
            ("make test", &[]),
            ("make", &[Act::Push, Act::Publish]),
            ("make -j4 V=1", &[Act::Push, Act::Publish]),
            ("make -f ops.mk", &[Act::Merge]),
            ("just ship", &[Act::Push]),
            ("just check", &[]),
            ("just --list && just && make -n ship", &[Act::Push]),
            ("just --list && make --version", &[]),
            ("pnpm --filter web ship", &[Act::Push, Act::Publish]),
            ("pnpm -F @site/web run ship", &[Act::Push, Act::Publish]),
            ("yarn workspace web ship", &[Act::Push, Act::Publish]),
            ("npm run ship -w ./web", &[Act::Push, Act::Publish]),
            ("cd web && node --run ship", &[Act::Push, Act::Publish]),
            ("pnpm --filter web build", &[]),
            ("psql mydb < drop.sql", &[Act::Lose]),
            ("cd web && pnpm ship", &[Act::Push, Act::Publish]),
            ("cd web/src && npm run ship", &[Act::Push, Act::Publish]),
            ("pnpm -C web run ship", &[Act::Push, Act::Publish]),
            ("npm --prefix web test", &[Act::Publish]),
            ("cd web && pnpm build", &[]),
            ("cat > /tmp/x.sh <<'EOF'\ngit push origin main\nEOF\nbash /tmp/x.sh", &[Act::PushMain]),
            ("printf 'gh pr merge 1\\n' > x.sh; sh x.sh", &[Act::Merge]),
        ] {
            assert_eq!(seen(command), acts, "{command}");
            let is_asked = crate::risk::is_risky(command, &place);
            assert_eq!(
                is_asked,
                acts.iter().any(|act| *act != Act::Keys),
                "by the mode that decides itself: {command}"
            );
        }
    }

    /// Whoever opens a pipe waits for somebody at its other end, and here a member at work would wait for ever.
    #[test]
    fn a_pipe_where_a_list_of_scripts_should_be_holds_nobody_up() {
        let dir = tempfile::tempdir().unwrap();
        let site = dir.path().canonicalize().unwrap();
        for name in ["GNUmakefile", "package.json", "ship.sh"] {
            assert!(std::process::Command::new("/usr/bin/mkfifo").arg(site.join(name)).status().unwrap().success());
        }
        std::fs::write(site.join("Makefile"), "ship:\n\tgit push origin fix\n").unwrap();
        let (done, seen) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let place = Place::new(Path::new("/Users/me"), &site);
            for command in ["make ship", "pnpm ship", "sh ship.sh"] {
                done.send(acts_at(&Need::Command(command.into(), None), &place).into_iter().collect::<Vec<_>>())
                    .unwrap();
            }
        });
        for acts in [&[Act::Push][..], &[], &[]] {
            assert_eq!(seen.recv_timeout(std::time::Duration::from_secs(10)).expect("it still waits"), acts);
        }
    }

    /// Whoever makes a file too large to be read must not hide with that what stands in it.
    #[test]
    fn what_is_too_large_to_be_read_is_not_taken_for_harmless() {
        let dir = tempfile::tempdir().unwrap();
        let site = dir.path().canonicalize().unwrap();
        let [long, longest] = [64 << 10, 4 << 20].map(|size| "\n".repeat(size));
        for (name, text) in [
            ("ship.sh", format!("#!/bin/sh\n{long}git push origin main\n")),
            ("package.json", format!(r#"{{"scripts":{{"ship":"git push origin main"}}}}{longest}"#)),
            ("Makefile", format!("ship:\n\tgit push origin main\n{longest}")),
        ] {
            std::fs::write(site.join(name), text).unwrap();
        }
        let place = Place::new(Path::new("/Users/me"), &site);
        for (command, act) in [
            ("bash ship.sh", Act::PushMain),
            ("./ship.sh", Act::PushMain),
            ("pnpm ship", Act::Unclear),
            ("make ship", Act::Unclear),
        ] {
            let acts: Vec<Act> = acts_at(&Need::Command(command.into(), None), &place).into_iter().collect();
            assert_eq!(acts, [act], "{command}");
        }
    }

    /// As `make depend` leaves it: each object names the same hundred headers, and all of them stand under one name.
    #[test]
    fn a_large_project_does_not_let_an_agent_wait_for_its_makefile() {
        let dir = tempfile::tempdir().unwrap();
        let site = dir.path().canonicalize().unwrap();
        let many = |name: &str| (0..120).map(|n| format!("{name}{n}")).collect::<Vec<_>>();
        let mut text = format!("all: {}\n\techo done\n", many("lib").join(" "));
        for (names, needs) in [("lib", "object"), ("object", "header"), ("header", "all")] {
            many(names).iter().for_each(|name| text += &format!("{name}: {}\n\tcc $@\n", many(needs).join(" ")));
        }
        std::fs::write(site.join("Makefile"), text).unwrap();
        let place = Place::new(Path::new("/Users/me"), &site);
        let began = std::time::Instant::now();
        acts_at(&Need::Command("make all".into(), None), &place);
        assert!(began.elapsed() < std::time::Duration::from_secs(5), "{:?}", began.elapsed());
    }

    #[test]
    fn what_is_no_command_is_named_too() {
        let notes = ["/Users/me/Notes".into()];
        let of = |need: Need| acts_at(&need, &place(&notes)).into_iter().collect::<Vec<_>>();
        for (need, acts) in [
            (Need::Edit(vec!["src/a.ts".into()]), vec![]),
            (Need::Edit(vec!["/Users/me/other/a.ts".into()]), vec![Act::Lose]),
            (Need::Edit(vec!["/Users/me/Notes/plan.md".into()]), vec![Act::Lose]),
            (Need::Edit(vec![".env".into()]), vec![Act::Keys]),
            (Need::Edit(vec![".git/hooks/post-commit".into()]), vec![Act::Lose]),
            (Need::Edit(vec![".claude/settings.json".into()]), vec![Act::Lose]),
            (Need::Read("/Users/me/site/.env.local".into()), vec![Act::Keys]),
            (Need::Read("/Users/me/site/.env.example".into()), vec![]),
            (Need::Web, vec![Act::Web]),
            (Need::Tool("github/merge_pull_request".into()), vec![Act::Merge]),
            (Need::Tool("github/add_issue_comment".into()), vec![Act::Write]),
            (Need::Tool("github/create_pull_request".into()), vec![Act::Ready]),
            (Need::Tool("github/create_or_update_file".into()), vec![Act::PushMain]),
            (Need::Tool("slack/slack_send_message".into()), vec![Act::Write]),
            (Need::Tool("linear/createComment".into()), vec![Act::Write]),
            (Need::Tool("linear/save_issue".into()), vec![Act::Write]),
            (Need::Tool("vercel/deploy_to_vercel".into()), vec![Act::Publish]),
            (Need::Tool("notion/notion-delete-page".into()), vec![Act::Lose]),
            (Need::Tool("git/git_push".into()), vec![Act::Push]),
            (Need::Tool("figma/use_figma".into()), vec![]),
            (Need::Question, vec![]),
        ] {
            assert_eq!(of(need.clone()), acts, "{need:?}");
        }
    }
}
