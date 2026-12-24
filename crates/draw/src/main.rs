//! Draws one page of a PDF, or one picture, and ends. The file is foreign and may be made to break whoever opens it, so
//! this is a program of its own: the core hands over the open file as its input, takes the drawing from its output, ends it
//! when it takes too long or too much memory, and runs it in a box without files and without the net
//! (`crates/core/src/drawer.rs`).
//!
//! - `pdf`: how many pages and how large each is, as JSON;
//! - `page NUMBER WIDTH`: one of them, that many pixels wide, as PNG or JPEG;
//! - `measure`: how large a picture is and whether it moves, as JSON;
//! - `picture MOST`: the picture, at most so many pixels on its longer side;
//! - `sheet NUMBER LANGUAGE`: one sheet of a table of Excel, as JSON;
//! - `sound`: whether a file of Office may be unpacked at all;
//! - `cover`: the picture that Pages, Numbers and Keynote put into their files, or the PDF of an older one.

#[cfg(target_os = "macos")]
mod encode;
#[cfg(target_os = "macos")]
mod format;
#[cfg(target_os = "macos")]
mod input;
#[cfg(target_os = "macos")]
mod pack;
#[cfg(target_os = "macos")]
mod pdf;
#[cfg(target_os = "macos")]
mod picture;
#[cfg(target_os = "macos")]
mod table;

use std::process::ExitCode;

/// Why nothing was drawn. The core has the words for the person.
#[cfg(target_os = "macos")]
#[derive(Clone, Copy, PartialEq, Debug)]
enum No {
    Broken = 2,
    Locked = 3,
    TooMuch = 4,
    /// The core has asked for something that there is not.
    Unknown = 5,
}

#[cfg(target_os = "macos")]
fn main() -> ExitCode {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    match draw(&words) {
        Ok(drawn) if std::io::Write::write_all(&mut std::io::stdout(), &drawn).is_ok() => ExitCode::SUCCESS,
        Ok(_) => ExitCode::FAILURE,
        Err(no) => ExitCode::from(no as u8),
    }
}

#[cfg(target_os = "macos")]
fn draw(words: &[&str]) -> Result<Vec<u8>, No> {
    let number = |word: &str| word.parse::<usize>().map_err(|_| No::Unknown);
    match words {
        ["pdf"] => pdf::facts(input::input()?),
        ["page", page, width] => pdf::page(input::input()?, number(page)?, number(width)?),
        ["measure"] => picture::measure(input::input()?),
        ["picture", most] => picture::draw(input::input()?, number(most)?),
        ["sheet", place, language] => {
            let language = if *language == "ru" { format::Language::Ru } else { format::Language::En };
            table::sheet(input::input()?, number(place)?, language)
        }
        ["sound"] => pack::is_sound(input::input()?),
        ["cover"] => pack::cover(input::input()?),
        _ => Err(No::Unknown),
    }
}

/// Everything is drawn by macOS itself.
#[cfg(not(target_os = "macos"))]
fn main() -> ExitCode {
    ExitCode::FAILURE
}
