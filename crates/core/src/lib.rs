//! The core of Shtab: subscriptions, chats, and the agents that answer in them.
//!
//! A chat has members. A member is one subscription with a conversation of its own, and it stays on that
//! subscription for good. The programs of the subscriptions (Claude Code, Codex, Antigravity) do the work; the core
//! starts them, passes messages, and keeps what was said.

pub mod accounts;
pub mod agent;
mod antigravity;
mod awake;
mod checks;
mod claude;
mod codex;
pub mod core;
mod login;
mod member;
pub mod model;
pub mod program;
pub mod provider;
mod store;
mod talk;
mod tools;

pub use crate::core::{Core, Hold, Paths};
