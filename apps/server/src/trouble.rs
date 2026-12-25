//! What has broken on a page, written down beside the chats for whoever repairs it. Not a word of a chat is in it.

use std::io::Write as _;
use std::path::Path;

use anyhow::Result;
use serde::Deserialize;

/// Nobody reads more than this, and a page that breaks again and again must not fill the disk.
const LARGEST: u64 = 1_000_000;

#[derive(Deserialize)]
pub struct Trouble {
    /// Which part of the page.
    #[serde(rename = "where")]
    place: String,
    /// What the browser has said.
    what: String,
    /// Where in the program.
    #[serde(default)]
    trace: String,
}

pub fn keep(data: &Path, trouble: &Trouble, browser: &str) -> Result<()> {
    let folder = data.join("logs");
    std::fs::create_dir_all(&folder)?;
    let log = folder.join("page.log");
    if std::fs::metadata(&log).is_ok_and(|file| file.len() > LARGEST) {
        std::fs::rename(&log, folder.join("page.1.log"))?;
    }
    let (now, version) = (jiff::Timestamp::now(), env!("CARGO_PKG_VERSION"));
    let [place, what, browser] = [(&*trouble.place, 40), (&*trouble.what, 300), (browser, 300)].map(line);
    let trace: Vec<String> = trouble.trace.lines().take(80).map(|one| line((one, 300))).collect();
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(log)?;
    write!(file, "{now:.3} {version} {place}: {what}\n{browser}\n{}\n\n", trace.join("\n"))?;
    Ok(())
}

/// It comes from a page: one line stays one line.
fn line((said, longest): (&str, usize)) -> String {
    said.chars().filter(|letter| !letter.is_control()).take(longest).collect()
}
