//! Files that tell a program what to start by itself, or what an agent may do without a question: hooks, servers, rights. Whoever may change
//! one of them needs no yes for anything after that.
//!
//! The one list for all who ask: the mode that decides by itself (`risk.rs`), changes that are put back by hand (`changes.rs`), and what is
//! kept of a folder before a message (`before/look.rs`). What stands in such a file, and whether somebody trusts it, is a matter of
//! `trust/brings.rs`.

use std::path::Path;

/// Folders of which nothing is changed from the page, whatever lies there.
const WHOLE: &[&str] = &[".claude", ".codex", ".gemini", ".git", ".husky"];
/// Wherever they lie.
const NAMES: &[&str] = &[".envrc", ".lefthook.yml", ".mcp.json", ".pre-commit-config.yaml", "lefthook.yml", "mcp.json"];
/// The app itself: who may come in, and up to where agents may go.
const OWN: &[&str] = &["/library/application support/gorynych/", "/library/application support/shtab/"];

/// The names from the top down, in small letters: most disks of a Mac do not tell them from large ones.
fn names_of(way: &Path) -> Vec<String> {
    way.components().map(|part| part.as_os_str().to_string_lossy().to_lowercase()).collect()
}

/// Whether something with this name gives orders in this folder. Skills, commands, rules in words and the working copies that Claude Code
/// makes for itself do not.
fn is_one_in(folder: &str, name: &str) -> bool {
    match folder {
        ".claude" => name.starts_with("settings") || name == "hooks",
        ".codex" | ".githooks" | ".husky" => true,
        ".cursor" => name.ends_with(".json"),
        ".gemini" | ".agents" | ".agent" | "_agents" | "_agent" => {
            name.ends_with(".json") && !["rules.json", "skills.json"].contains(&name)
                || ["plugins", "workflows"].contains(&name)
        }
        // What git runs with the next commit or push, and what tells it where that lies.
        ".git" => ["config", "hooks"].contains(&name),
        _ => false,
    }
}

/// Whether it gives orders, or is a folder that is made of them.
pub(crate) fn is_order(way: &Path) -> bool {
    let names = names_of(way);
    let own = names.join("/");
    names.windows(2).any(|pair| is_one_in(&pair[0], &pair[1]))
        || names.last().is_some_and(|name| NAMES.contains(&name.as_str()))
        || OWN.iter().any(|place| format!("{own}/").contains(place))
}

/// The same for a folder that comes as a whole, from which nobody can see here what is in it: `cp -R template/.claude .`
pub(crate) fn may_hold_orders(way: &Path) -> bool {
    let is_such =
        |name: &String| WHOLE.contains(&name.as_str()) || [".agents", ".cursor", ".githooks"].contains(&name.as_str());
    is_order(way) || names_of(way).last().is_some_and(is_such)
}

/// Whether it lies where programs look for their orders. Such a file is read on the page and changed elsewhere.
pub(crate) fn is_among_orders(way: &Path) -> bool {
    is_order(way) || names_of(way).iter().any(|name| WHOLE.contains(&name.as_str()))
}

/// Code in another language that names such a file and writes something: nobody reads here what.
pub(crate) fn are_changed_by(code: &str) -> bool {
    const WRITES: &[&str] =
        &["write", "dump(", "'w", "\"w", "'a'", "\"a\"", "rename", "replace(", "copy", "move", "unlink", "remove"];
    let is_name = |word: &str| !word.is_empty() && is_order(Path::new(word));
    let mut words = code.split(|letter: char| letter.is_whitespace() || "\"'`()[]{},;=".contains(letter));
    let small = code.to_lowercase();
    // There is a space in it.
    let is_own = OWN.iter().any(|place| small.contains(place));
    WRITES.iter().any(|word| code.contains(word)) && (is_own || words.any(is_name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_programs_take_for_orders_is_known_and_words_are_none() {
        for (name, yes) in [
            (".git/hooks/pre-commit", true),
            ("web/.git/config", true),
            (".git/HEAD", false),
            (".claude/settings.json", true),
            (".CLAUDE/Settings.local.json", true),
            ("web/.claude/hooks/format.sh", true),
            (".claude/skills/ux/SKILL.md", false),
            (".claude/worktrees/fix/src/a.ts", false),
            (".codex/config.toml", true),
            (".codex/rules/default.rules", true),
            (".gemini/settings.json", true),
            (".agents/hooks.json", true),
            (".agents/skills/ux/SKILL.md", false),
            (".cursor/mcp.json", true),
            (".cursor/rules/ts.mdc", false),
            (".vscode/mcp.json", true),
            (".vscode/settings.json", false),
            (".mcp.json", true),
            (".husky/pre-push", true),
            ("lefthook.yml", true),
            (".envrc", true),
            ("/Users/me/Library/Application Support/Gorynych/gates", true),
            ("src/app.tsx", false),
            ("CLAUDE.md", false),
            ("docs/.gitignore", false),
        ] {
            assert_eq!(is_order(Path::new(name)), yes, "{name}");
        }
        assert!(may_hold_orders(Path::new("template/.claude")) && !is_order(Path::new("template/.claude")));
        assert!(is_among_orders(Path::new(".claude/skills/ux/SKILL.md")), "from the page nothing is changed there");
    }

    #[test]
    fn code_that_only_reads_them_changes_nothing() {
        assert!(are_changed_by("json.dump(d, open('.claude/settings.json', 'w'))"));
        assert!(are_changed_by("Path('.husky/pre-commit').write_text('x')"));
        assert!(!are_changed_by("print(json.load(open('.claude/settings.json')))"));
        assert!(!are_changed_by("open('src/a.json', 'w').write('x')"));
    }
}
