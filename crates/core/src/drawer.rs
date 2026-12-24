//! Drawing pages and pictures of foreign files. A file that an agent has made, or that somebody has sent, may be broken or
//! made to break whoever opens it. So the core never looks into one: a small program does (`crates/draw`), one process for
//! each drawing. It is handed the open file and nothing else, runs in a box without files, without the net and without other
//! programs, and is ended when it takes too long or too much memory. If it dies, one drawing is missing.

use std::fs::File;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime};

use tokio::io::AsyncReadExt as _;
use tokio::process::{Child, Command};
use tokio::sync::{Semaphore, SemaphorePermit};

use crate::papers::Why;
use crate::program;

/// What the program can do there: read the frameworks and letters of macOS, and nothing of the person. The base is Apple's
/// own, for the programs of macOS, and what it still allows of other services is taken back.
const BOX: &str = r#"
(version 1)
(deny default)
(import "system.sb")
(import "com.apple.corefoundation.sb")
(corefoundation)
(deny mach-lookup (xpc-service-name-prefix ""))
(deny network*)
(deny process-fork)
(deny process-exec*)
(allow process-exec (literal (param "PROGRAM")))
(deny file-write*)
(allow file-write-data (literal "/dev/null") (literal "/dev/dtracehelper"))
(allow file-read-metadata)
(allow file-read* (literal (param "PROGRAM")) (subpath "/Library/Fonts") (subpath (param "LETTERS")))
(allow file-map-executable (literal (param "PROGRAM")))
(allow mach-lookup (global-name "com.apple.fonts") (global-name "com.apple.FontObjectsServer"))
; HEIC and AVIF are unpacked like a frame of a film.
(allow mach-lookup (xpc-service-name "com.apple.coremedia.videodecoder"))
(allow iokit-open (iokit-user-client-class "IOSurfaceRootUserClient"))
"#;

/// The agents and the voice need this Mac as well.
const AT_ONCE: usize = 3;
const PATIENCE: Duration = Duration::from_secs(12);
/// In bytes. A page of a deck needs a tenth of it.
const MOST_MEMORY: u64 = 1024 * 1024 * 1024;
const LARGEST_DRAWING: u64 = 64 * 1024 * 1024;

/// All drawings together, and how much is left of them when it was more.
const MOST_KEPT: u64 = 200 * 1024 * 1024;
const LEFT: u64 = 140 * 1024 * 1024;
const KEPT_FOR: Duration = Duration::from_secs(3 * 24 * 3600);

/// Any program in the box, with an open file as its input.
fn boxed(program: &Path, words: &[&str], input: File) -> Command {
    let letters = std::env::home_dir().unwrap_or_default().join("Library/Fonts");
    let mut run = Command::new("/usr/bin/sandbox-exec");
    run.env_clear().env("LANG", "en_US.UTF-8").current_dir("/");
    run.arg("-p").arg(BOX);
    for (name, path) in [("PROGRAM", program), ("LETTERS", &letters)] {
        let mut said = std::ffi::OsString::from(format!("{name}="));
        said.push(path);
        run.arg("-D").arg(said);
    }
    run.arg(program).args(words);
    run.stdin(Stdio::from(input)).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    run
}

/// How much memory a process of ours has at this moment.
#[cfg(target_os = "macos")]
fn memory(process: u32) -> u64 {
    // SAFETY: a struct of plain numbers, and the call fills in the version of it that it is asked for.
    unsafe {
        let mut about: libc::rusage_info_v2 = std::mem::zeroed();
        let to = (&raw mut about).cast::<libc::rusage_info_t>();
        let done = libc::proc_pid_rusage(process as i32, libc::RUSAGE_INFO_V2, to);
        if done == 0 { about.ri_phys_footprint } else { 0 }
    }
}

/// Elsewhere nothing is drawn, and there is no box either.
#[cfg(not(target_os = "macos"))]
fn memory(_: u32) -> u64 {
    0
}

/// Ends when it has taken too much. Until then it only looks, now and then.
async fn too_much(child: Option<u32>, most: u64) {
    loop {
        tokio::time::sleep(Duration::from_millis(25)).await;
        if child.is_some_and(|child| memory(child) > most) {
            return;
        }
    }
}

pub(crate) struct Limits {
    pub patience: Duration,
    pub memory: u64,
}

pub(crate) async fn run(mut command: Command, limits: &Limits) -> Result<Vec<u8>, Why> {
    let mut child: Child = command.spawn().map_err(|_| Why::NotDrawn)?;
    let process = child.id();
    let mut output = child.stdout.take().ok_or(Why::NotDrawn)?.take(LARGEST_DRAWING + 1);
    let draw = async {
        let mut drawn = Vec::new();
        let read = output.read_to_end(&mut drawn).await;
        if drawn.len() as u64 > LARGEST_DRAWING {
            return Err(Why::TooMuch);
        }
        let ended = child.wait().await.map_err(|_| Why::NotDrawn)?;
        // The numbers are those of `No` in crates/draw/src/main.rs.
        match (read.is_ok(), ended.code()) {
            (true, Some(0)) if !drawn.is_empty() => Ok(drawn),
            (_, Some(3)) => Err(Why::Locked),
            (_, Some(4)) => Err(Why::TooMuch),
            (_, Some(2) | None) => Err(Why::Broken),
            _ => Err(Why::NotDrawn),
        }
    };
    // Dropped, the process is ended.
    tokio::select! {
        drawn = draw => drawn,
        () = too_much(process, limits.memory) => Err(Why::TooMuch),
        () = tokio::time::sleep(limits.patience) => Err(Why::TooLong),
    }
}

/// Everything that has been drawn, for a while: a folder for each version of a file.
pub struct Drawer {
    kept: PathBuf,
    few: Semaphore,
    /// Files of Office take a second and more, and all of a processor.
    press: Semaphore,
    tidied: std::sync::Mutex<Option<SystemTime>>,
}

impl Drawer {
    pub fn new(data: &Path) -> Self {
        Self {
            kept: data.join("drawn"),
            few: Semaphore::new(AT_ONCE),
            press: Semaphore::new(1),
            tidied: Default::default(),
        }
    }

    pub fn place(&self, version: &str, name: &str) -> PathBuf {
        self.kept.join(version).join(name)
    }

    /// Where everything is kept, for whoever has to work there.
    pub fn folder(&self) -> Result<&Path, Why> {
        std::fs::create_dir_all(&self.kept).map_err(|_| Why::NotDrawn)?;
        Ok(&self.kept)
    }

    pub async fn press(&self) -> Result<SemaphorePermit<'_>, Why> {
        self.press.acquire().await.map_err(|_| Why::NotDrawn)
    }

    /// What is in an archive, as `tar` tells it.
    pub async fn list(&self, version: &str, open: impl FnOnce() -> Result<File, Why>) -> Result<Vec<u8>, Why> {
        self.by(Some(PathBuf::from("/usr/bin/bsdtar")), version, "list", &["-tvf", "-"], open).await
    }

    /// `version` names the file as it is now, `name` the drawing. `open` gives the file, when it is needed after all.
    pub async fn draw(
        &self,
        version: &str,
        name: &str,
        words: &[&str],
        open: impl FnOnce() -> Result<File, Why>,
    ) -> Result<Vec<u8>, Why> {
        let program = program::helper("gorynych-draw").and_then(|program| program.canonicalize().ok());
        self.by(program, version, name, words, open).await
    }

    async fn by(
        &self,
        program: Option<PathBuf>,
        version: &str,
        name: &str,
        words: &[&str],
        open: impl FnOnce() -> Result<File, Why>,
    ) -> Result<Vec<u8>, Why> {
        let place = self.place(version, name);
        if let Some(drawn) = self.recall(&place).await {
            return Ok(drawn);
        }
        let _one = self.few.acquire().await.map_err(|_| Why::NotDrawn)?;
        // Somebody else may have wanted the same meanwhile.
        if let Some(drawn) = self.recall(&place).await {
            return Ok(drawn);
        }
        let program = program.ok_or(Why::NotDrawn)?;
        let limits = Limits { patience: PATIENCE, memory: MOST_MEMORY };
        let drawn = run(boxed(&program, words, open()?), &limits).await?;
        self.keep(&place, &drawn).await;
        Ok(drawn)
    }

    async fn recall(&self, place: &Path) -> Option<Vec<u8>> {
        let drawn = tokio::fs::read(place).await.ok().filter(|drawn| !drawn.is_empty())?;
        if let Some(folder) = place.parent().and_then(|folder| File::open(folder).ok()) {
            // Looked at: it is not the next one to go.
            let _ = folder.set_modified(SystemTime::now());
        }
        Some(drawn)
    }

    /// Without it everything is only slower, so a full disk is no reason to show nothing.
    pub(crate) async fn keep(&self, place: &Path, drawn: &[u8]) {
        let Some(folder) = place.parent() else { return };
        // A half of a drawing would be shown for days.
        let half = place.with_extension("half");
        let kept = async {
            tokio::fs::create_dir_all(folder).await?;
            tokio::fs::write(&half, drawn).await?;
            tokio::fs::rename(&half, place).await
        };
        if kept.await.is_err() {
            let _ = tokio::fs::remove_file(&half).await;
        }
        self.tidy();
    }

    /// Now and then: what nobody has looked at for days goes, and the oldest when it is too much.
    fn tidy(&self) {
        let mut tidied = self.tidied.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let is_fresh = |last: SystemTime| last.elapsed().is_ok_and(|ago| ago < Duration::from_secs(60));
        if !tidied.is_some_and(is_fresh) {
            *tidied = Some(SystemTime::now());
            let kept = self.kept.clone();
            tokio::task::spawn_blocking(move || tidy(&kept, MOST_KEPT, LEFT));
        }
    }
}

fn tidy(kept: &Path, most: u64, left: u64) {
    let files = |folder: &Path| std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut all: Vec<(SystemTime, u64, PathBuf)> = files(kept)
        .map(|entry| {
            let used = entry.metadata().and_then(|about| about.modified()).unwrap_or(SystemTime::UNIX_EPOCH);
            let size = files(&entry.path()).filter_map(|file| file.metadata().ok()).map(|about| about.len()).sum();
            (used, size, entry.path())
        })
        .collect();
    all.sort();
    let mut whole: u64 = all.iter().map(|(_, size, _)| size).sum();
    let goal = if whole > most { left } else { u64::MAX };
    for (used, size, path) in all {
        if whole > goal || used.elapsed().is_ok_and(|ago| ago > KEPT_FOR) {
            let _ = std::fs::remove_dir_all(path);
            whole -= size;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    fn nothing() -> File {
        File::open("/dev/null").unwrap()
    }

    /// Whether a program can do this in the box, and what it says.
    #[cfg(target_os = "macos")]
    async fn done(program: &str, words: &[&str], input: File) -> (bool, String) {
        let program = Path::new(program).canonicalize().unwrap();
        let said = boxed(&program, words, input).output().await.unwrap();
        (said.status.success(), String::from_utf8_lossy(&said.stdout).into_owned())
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn whatever_reads_a_foreign_file_has_no_other_files_no_net_and_no_other_programs() {
        let dir = tempfile::tempdir_in(std::env::home_dir().unwrap().join("Library/Caches")).unwrap();
        let (own, foreign, made) = (dir.path().join("own"), dir.path().join("foreign"), dir.path().join("made"));
        std::fs::write(&own, "что дали").unwrap();
        std::fs::write(&foreign, "чужое").unwrap();
        let [foreign, made] = [&foreign, &made].map(|path| path.to_str().unwrap());
        assert_eq!(done("/bin/cat", &[], File::open(&own).unwrap()).await, (true, "что дали".into()));
        assert_eq!(done("/bin/cat", &[foreign], nothing()).await, (false, String::new()));
        assert!(!done("/usr/bin/touch", &[made], nothing()).await.0 && !Path::new(made).exists());
        assert!(!done("/bin/sh", &["-c", "/bin/echo ran"], nothing()).await.1.contains("ran"));
        let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = door.local_addr().unwrap().port().to_string();
        assert!(!done("/usr/bin/nc", &["-z", "-w", "2", "127.0.0.1", &port], nothing()).await.0);
        // The same without the box, so that this is about the box and not about the programs.
        for (program, words) in
            [("/bin/cat", vec![foreign]), ("/usr/bin/nc", vec!["-z", "-w", "2", "127.0.0.1", &port])]
        {
            let said = Command::new(program).args(&words).stdin(nothing()).output().await.unwrap();
            assert!(said.status.success(), "{program} {words:?}");
        }
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn what_takes_too_long_or_too_much_is_ended_and_leaves_nothing_behind() {
        let limits = |patience, memory| Limits { patience: Duration::from_millis(patience), memory };
        let sleep = || boxed(Path::new("/bin/sleep"), &["30"], nothing());
        let begun = std::time::Instant::now();
        assert_eq!(run(sleep(), &limits(200, u64::MAX)).await, Err(Why::TooLong));
        assert_eq!(run(sleep(), &limits(20_000, 1)).await, Err(Why::TooMuch));
        assert!(begun.elapsed() < Duration::from_secs(10), "{:?}", begun.elapsed());
        // It has not said anything that could be shown, and nobody waits for it either.
        assert_eq!(
            run(boxed(Path::new("/usr/bin/true"), &[], nothing()), &limits(9_000, u64::MAX)).await,
            Err(Why::NotDrawn)
        );
        let endless = boxed(Path::new("/usr/bin/yes"), &[], nothing());
        assert_eq!(run(endless, &limits(20_000, u64::MAX)).await, Err(Why::TooMuch));
    }

    #[tokio::test]
    async fn drawings_are_kept_for_a_while_and_the_oldest_go_first() {
        let dir = tempfile::tempdir().unwrap();
        let put = |name: &str, size: usize, age: u64| {
            let folder = dir.path().join(name);
            std::fs::create_dir(&folder).unwrap();
            std::fs::write(folder.join("page-1-480"), vec![0; size]).unwrap();
            File::open(&folder).unwrap().set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
        };
        let left = || {
            let mut names: Vec<_> =
                std::fs::read_dir(dir.path()).unwrap().map(|entry| entry.unwrap().file_name()).collect();
            names.sort();
            names.into_iter().map(|name| name.into_string().unwrap()).collect::<Vec<_>>()
        };
        for (name, size, age) in [("a", 500, 40), ("b", 300, 30), ("c", 300, 20), ("d", 100, 5 * 24 * 3600)] {
            put(name, size, age);
        }
        tidy(dir.path(), 5_000, 900);
        assert_eq!(left(), ["a", "b", "c"], "what nobody has looked at for days goes in any case");
        tidy(dir.path(), 1_000, 900);
        assert_eq!(left(), ["b", "c"]);
        // Whoever looks at an old one keeps it.
        let mut drawer = Drawer::new(dir.path());
        drawer.kept = dir.path().to_owned();
        let never = || panic!("it was drawn before");
        assert_eq!(drawer.draw("b", "page-1-480", &[], never).await.unwrap().len(), 300);
        tidy(dir.path(), 500, 400);
        assert_eq!(left(), ["b"]);
    }
}
