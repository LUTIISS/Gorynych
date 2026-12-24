//! Makes a PDF of what Quick Look has made of a file of Office: a folder with `Preview.html` and its pictures. macOS can turn such a
//! file into a page of the web and no further, so this lays the page out in WebKit, without a window, finds its slides or cuts it
//! into sheets of paper, and prints each of them.
//!
//! What is laid out is foreign. It is a program of its own, which macOS shuts in (`crates/core/src/office.rs`): it reads one folder,
//! writes nothing and starts nothing. No script of the file runs, and the page may load only what lies in the folder.
//!
//! `gorynych-lay FOLDER`: the PDF comes as its output.

#[cfg(target_os = "macos")]
mod fonts;
#[cfg(target_os = "macos")]
mod paper;
#[cfg(target_os = "macos")]
mod tidy;
#[cfg(target_os = "macos")]
mod web;

#[cfg(target_os = "macos")]
fn main() -> std::process::ExitCode {
    match std::env::args_os().nth(1) {
        Some(folder) => web::lay(std::path::Path::new(&folder)),
        None => std::process::ExitCode::from(5),
    }
}

/// Everything is drawn by macOS itself.
#[cfg(not(target_os = "macos"))]
fn main() -> std::process::ExitCode {
    std::process::ExitCode::FAILURE
}
