//! Files of Word and PowerPoint as pages. macOS reads them by itself, for Quick Look, and makes a page of the web of them; what
//! comes out is laid out and printed by a program of ours (`crates/draw/src/lay`), so that there is a PDF in the end and
//! everything else goes on as with any other. No Office is needed, and no window.
//!
//! `qlmanage` is Apple's own program for trying a preview. It shuts itself in: no net, and nothing written but where it was told.
//! Texts in RTF and of OpenOffice go through `textutil` first, because Quick Look has nothing but words for them.

use std::fs::File;
use std::io::{Read as _, Seek as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use crate::drawer::{Drawer, Limits, run};
use crate::kinds;
use crate::papers::Why;
use crate::program;

/// Like the box of the drawer, for programs that need all of WebKit and of the text system of macOS. They may look into one folder
/// and write nowhere.
const BOX: &str = r#"
(version 1)
(allow default)
(deny network*)
(deny process-fork)
(deny process-exec*)
(allow process-exec (literal (param "PROGRAM")))
(deny file-write*)
(allow file-write-data (literal "/dev/null") (literal "/dev/dtracehelper"))
(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))
(allow file-read-data (literal (param "PROGRAM")) (subpath (param "LETTERS")) (subpath (param "FOLDER")))
"#;
/// The first time after a start macOS wakes up a program for it.
const LIMITS: Limits = Limits { patience: Duration::from_secs(20), memory: 2 * 1024 * 1024 * 1024 };
const LARGEST: u64 = 200 * 1024 * 1024;

const PAGES: &str = "office.pdf";

fn boxed(program: &Path, folder: &Path) -> Command {
    let letters = std::env::home_dir().unwrap_or_default().join("Library/Fonts");
    let mut run = Command::new("/usr/bin/sandbox-exec");
    run.current_dir("/").arg("-p").arg(BOX);
    for (name, path) in [("PROGRAM", program), ("LETTERS", &letters), ("FOLDER", folder)] {
        let mut said = std::ffi::OsString::from(format!("{name}="));
        said.push(path);
        run.arg("-D").arg(said);
    }
    run.arg(program).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    run
}

/// Pages, Numbers and Keynote: nobody but them can read their files, and there is only a picture of the first page.
pub fn is_apples(name: &str) -> bool {
    ["key", "numbers", "pages"].contains(&kinds::end_of(name).as_str())
}

impl Drawer {
    /// A file of Office as a PDF, made once for every version of it.
    pub async fn office(
        &self,
        version: &str,
        name: &str,
        open: impl FnOnce() -> Result<File, Why>,
    ) -> Result<File, Why> {
        let place = self.place(version, PAGES);
        if let Ok(pages) = File::open(&place) {
            return Ok(pages);
        }
        let _one = self.press().await?;
        // Somebody else may have wanted the same meanwhile.
        if let Ok(pages) = File::open(&place) {
            return Ok(pages);
        }
        let file = open()?;
        let again = file.try_clone().map_err(|_| Why::Broken)?;
        self.draw(version, "sound", &["sound"], || Ok(again)).await?;
        let work = tempfile::Builder::new().prefix("office-").tempdir_in(self.folder()?).map_err(|_| Why::NotDrawn)?;
        // Without links in it: the box compares letters.
        let folder = work.path().canonicalize().map_err(|_| Why::NotDrawn)?;
        let copy = folder.join(format!("file.{}", kinds::end_of(name)));
        let to = copy.clone();
        tokio::task::spawn_blocking(move || copied(file, &to)).await.map_err(|_| Why::NotDrawn)??;
        let page = page_of(&copy, &folder).await?;
        let program = program::helper("gorynych-lay").and_then(|program| program.canonicalize().ok());
        let program = program.ok_or(Why::NotDrawn)?;
        let mut lay = boxed(&program, &folder);
        lay.arg(&page);
        let pages = run(lay, &LIMITS).await?;
        self.keep(&place, &pages).await;
        File::open(&place).map_err(|_| Why::NotDrawn)
    }
}

/// The file that was checked, and not another one that has its name by now.
fn copied(mut file: File, to: &Path) -> Result<(), Why> {
    let done = || -> std::io::Result<u64> {
        file.rewind()?;
        let mut copy = File::create(to)?;
        let size = std::io::copy(&mut file.take(LARGEST + 1), &mut copy)?;
        copy.flush()?;
        Ok(size)
    };
    match done() {
        Ok(size) if size > LARGEST => Err(Why::TooMuch),
        Ok(_) => Ok(()),
        Err(_) => Err(Why::Broken),
    }
}

/// What Quick Look makes of it: a folder with a page of the web and its pictures.
async fn page_of(file: &Path, folder: &Path) -> Result<PathBuf, Why> {
    let mut file = file.to_owned();
    let end = kinds::end_of(&file.to_string_lossy());
    if ["odt", "rtf"].contains(&end.as_str()) {
        let text = File::open(&file).map_err(|_| Why::Broken)?;
        let mut turn = boxed(Path::new("/usr/bin/textutil"), folder);
        turn.args(["-stdin", "-stdout", "-format", &end, "-convert", "docx"]).stdin(Stdio::from(text));
        let text = run(turn, &LIMITS).await?;
        file = folder.join("text.docx");
        tokio::fs::write(&file, text).await.map_err(|_| Why::NotDrawn)?;
    }
    let mut look = Command::new("/usr/bin/qlmanage");
    look.args(["-p", "-o"]).arg(folder).arg(&file).current_dir(folder);
    look.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    match run(look, &LIMITS).await {
        // It ended well, or had nothing to say: what it has made tells more.
        Ok(_) | Err(Why::NotDrawn) => {}
        Err(why) => return Err(why),
    }
    let page = folder.join(format!("{}.qlpreview", file.file_name().unwrap_or_default().to_string_lossy()));
    // For some kinds it only says what the file is.
    if page.join("Preview.html").is_file() { Ok(page) } else { Err(Why::NotDrawn) }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn whatever_a_page_of_office_would_like_to_have_it_gets_nothing_but_what_lies_beside_it() {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().canonicalize().unwrap();
        let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let net = format!("http://{}", door.local_addr().unwrap());
        let page = format!(
            "<meta http-equiv=refresh content='0;url={net}/a'><link rel=preconnect href={net}><link rel=stylesheet href={net}/b>\
            <style>@import '{net}/c'; p {{ background: url({net}/d) }}</style><p>Words</p><img src={net}/e><img src=/../../etc/hosts>\
            <iframe src={net}/f></iframe><video src={net}/g></video><svg><image href={net}/h /></svg>\
            <script>fetch('{net}/i'); document.body.innerHTML = ''</script><style onload=\"fetch('{net}/j')\"></style>"
        );
        std::fs::write(folder.join("Preview.html"), format!("<body><div>{page}</div></body>")).unwrap();
        let program = program::helper("gorynych-lay").unwrap().canonicalize().unwrap();
        let mut lay = boxed(&program, &folder);
        lay.arg(&folder);
        assert!(run(lay, &LIMITS).await.unwrap().starts_with(b"%PDF-"));
        let heard = tokio::time::timeout(Duration::from_millis(300), door.accept()).await;
        assert!(heard.is_err(), "somebody has called: {heard:?}");
    }
}
