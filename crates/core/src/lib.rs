//! The core of Gorynych: subscriptions, chats, and the agents that answer in them.
//!
//! A chat has members. A member is one subscription with a conversation of its own, and it stays on that
//! subscription for good. The programs of the subscriptions (Claude Code, Codex, Antigravity) do the work; the core
//! starts them, passes messages, and keeps what was said.

pub mod accounts;
pub mod agent;
mod antigravity;
mod awake;
pub mod begun;
pub mod boards;
pub mod bounds;
pub mod brief;
pub mod bring;
pub mod changes;
mod checks;
mod claude;
mod codex;
pub mod context;
pub mod copies;
pub mod core;
mod dictation;
pub mod digest;
mod drawer;
mod ear;
mod elsewhere;
mod export;
mod files;
mod github;
mod ground;
pub mod habits;
mod here;
pub mod inside;
mod kinds;
pub mod language;
pub mod library;
pub mod line;
mod login;
pub mod made;
mod member;
pub mod model;
mod names;
pub mod notes;
mod office;
pub mod papers;
pub mod program;
pub mod provider;
mod relay;
pub mod repeats;
pub mod replies;
pub mod risk;
pub mod roles;
mod search;
pub mod sessions;
mod shell;
pub mod skills;
mod small;
mod speaking;
mod store;
pub mod tables;
mod talk;
pub mod tasks;
mod tools;
pub mod traces;
mod transcript;
pub mod trees;
mod voice;
mod webpage;

pub use crate::awake::Caffeine;
pub use crate::core::{Core, Hold, Looking, Paths};
pub use crate::elsewhere::is_held_by_another;
pub use crate::export::Exported;
pub use crate::files::{Kept, LARGEST as LARGEST_FILE, LARGEST_COPY};
pub use crate::program::helper;
pub use crate::speaking::{Piece, Taken};
pub use crate::store::PushTo;
pub use crate::voice::{LONGEST as LONGEST_VOICE, Source, Voice};
