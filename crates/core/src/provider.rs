//! The programs behind the subscriptions.

use serde::{Deserialize, Serialize};

use crate::model::Mode;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Claude,
    Codex,
    Antigravity,
}

impl Provider {
    pub const ALL: [Self; 3] = [Self::Claude, Self::Codex, Self::Antigravity];

    pub fn key(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Antigravity => "antigravity",
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Self::Claude => "Claude",
            Self::Codex => "Codex",
            Self::Antigravity => "Antigravity",
        }
    }

    /// The name of the program that people type in a terminal.
    pub fn program(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Antigravity => "agy",
        }
    }

    /// Whether the program changes its mode while it runs. The way back to its own settings is always a new start.
    pub fn takes_mode(self, mode: Mode) -> bool {
        self != Self::Codex && mode != Mode::Program
    }

    /// Whether what the person has chosen counts already for the answer that is being written, though the program was
    /// started with something else. Codex cannot change its mode, but it asks, and the core gives the wider rights by
    /// itself. Narrower ones have to wait: it would not ask.
    pub fn counts_now(self, works_in: Mode, chosen: Mode) -> bool {
        let width =
            |mode: Mode| [Mode::Plan, Mode::Ask, Mode::Edits, Mode::Auto, Mode::Full].iter().position(|m| *m == mode);
        let is_wider = match works_in {
            // Whatever it is configured for, these two answer everything it still asks.
            Mode::Program => matches!(chosen, Mode::Auto | Mode::Full),
            works_in => width(works_in).zip(width(chosen)).is_some_and(|(is, wanted)| wanted >= is),
        };
        works_in == chosen || self == Self::Codex && is_wider
    }

    /// The variable that moves everything the program keeps, its login included, into another folder.
    /// Antigravity has none: its login goes with the home folder, and a false home would break the agent's own
    /// commands (git, ssh).
    pub fn folder_variable(self) -> Option<&'static str> {
        match self {
            Self::Claude => Some("CLAUDE_CONFIG_DIR"),
            Self::Codex => Some("CODEX_HOME"),
            Self::Antigravity => None,
        }
    }
}
