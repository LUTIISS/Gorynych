//! When the app falls, nobody is there to open it again, and a phone far away finds a closed door. So somebody small stays beside it and does that
//! (`crates/stay`). Whoever has closed the app or has ended it by force is not brought back.

use std::path::Path;
use std::process::{Command, Stdio};

use gorynych_core::{note, program};

use crate::dock;

/// With this the one beside has opened the app, and nobody has asked for its window at this moment.
const CAME_BACK: &str = "--came-back";

pub fn came_back() -> bool {
    std::env::args().any(|word| word == CAME_BACK)
}

/// For as long as this app runs. `data`: where the one beside remembers how often it had to open it.
pub fn stay(data: &Path) {
    // An app that is tried out has data of its own, and the one that would be opened knows nothing of that. Without a bundle there is none to open.
    let is_tried_out = std::env::var_os("GORYNYCH_DATA").is_some();
    let Some(app) = dock::this_app().filter(|_| !is_tried_out) else { return };
    let Some(stay) = program::helper("gorynych-stay") else { return };
    let mut command = Command::new(stay);
    command.arg(std::process::id().to_string()).arg(app).arg(data.join("came-back"));
    command.env_clear().stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    // What is meant for the app and everything it has started is not meant for this one.
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    if let Err(problem) = command.spawn() {
        note!("nobody stays beside the app: {problem}");
    }
}
