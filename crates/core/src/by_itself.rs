//! What a program asks about by itself, when nobody has chosen anything for it here: the mode "as set up in the program" was a door without a sign.
//! Both programs that have such a setting tell it when they are asked for their accounts (`checks.rs`). Nothing is read from their files.

use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ByItself {
    /// Every edit and every command that it was not allowed before.
    AsksAboutAll,
    AsksAboutCommands,
    /// It judges by itself what is worth a question.
    Decides,
    AsksNothing,
    OnlyPlans,
    /// It asks nothing, and leaves out whatever it was not allowed before.
    LeavesOut,
    /// It works in the folder of the project, and asks about the net and about everything beyond that folder.
    WorksInside,
    /// The same, and it does without what lies beyond.
    StaysInside,
    OnlyReads,
}

/// `defaultMode` of its settings, as Claude Code 2.1.332 has them in its answer to `get_settings`. Without one it is `default`.
pub(crate) fn of_claude(settings: &Value) -> Option<ByItself> {
    match settings["permissions"]["defaultMode"].as_str().unwrap_or("default") {
        "default" => Some(ByItself::AsksAboutAll),
        "acceptEdits" => Some(ByItself::AsksAboutCommands),
        "auto" => Some(ByItself::Decides),
        "bypassPermissions" => Some(ByItself::AsksNothing),
        "plan" => Some(ByItself::OnlyPlans),
        "dontAsk" => Some(ByItself::LeavesOut),
        _ => None,
    }
}

/// `approval_policy` and `sandbox_mode` of its settings, as Codex 0.178.0 has them in its answer to `config/read`. Without them it asks when it
/// wants to leave the folder.
pub(crate) fn of_codex(config: &Value) -> Option<ByItself> {
    let asks = config["approval_policy"].as_str().unwrap_or("on-request");
    match config["sandbox_mode"].as_str().unwrap_or("workspace-write") {
        "read-only" => Some(ByItself::OnlyReads),
        "workspace-write" if asks == "never" => Some(ByItself::StaysInside),
        "danger-full-access" if asks == "never" => Some(ByItself::AsksNothing),
        "workspace-write" | "danger-full-access" if asks == "untrusted" => Some(ByItself::AsksAboutAll),
        "workspace-write" => Some(ByItself::WorksInside),
        "danger-full-access" => Some(ByItself::Decides),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_program_without_settings_does_what_it_does_everywhere() {
        assert_eq!(of_claude(&json!({})), Some(ByItself::AsksAboutAll));
        assert_eq!(of_codex(&json!({ "approval_policy": null, "sandbox_mode": null })), Some(ByItself::WorksInside));
    }

    #[test]
    fn what_the_person_has_set_up_is_told_and_what_nobody_here_knows_is_not_guessed() {
        let claude = |mode: &str| of_claude(&json!({ "permissions": { "defaultMode": mode } }));
        assert_eq!(claude("acceptEdits"), Some(ByItself::AsksAboutCommands));
        assert_eq!(claude("bypassPermissions"), Some(ByItself::AsksNothing));
        assert_eq!(claude("something new"), None);
        let codex = |asks: &str, reaches: &str| of_codex(&json!({ "approval_policy": asks, "sandbox_mode": reaches }));
        assert_eq!(codex("never", "danger-full-access"), Some(ByItself::AsksNothing));
        assert_eq!(codex("never", "workspace-write"), Some(ByItself::StaysInside));
        assert_eq!(codex("untrusted", "workspace-write"), Some(ByItself::AsksAboutAll));
        assert_eq!(codex("on-request", "read-only"), Some(ByItself::OnlyReads));
        assert_eq!(codex("on-request", "something new"), None);
    }
}
