//! For tests: puts the stand-in where the core looks for the real programs.

pub mod docker;
pub mod github;
pub mod minds;
pub mod site;
pub mod sound;
pub mod strange;

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

/// With the number of the process whose tests run from it.
const FOLDER: &str = "gorynych-tests-";

/// Builds the stand-in once and gives it the names of the real programs. What draws foreign files is the real one: it reads
/// nothing but what it is handed.
pub fn install() -> &'static PathBuf {
    static PROGRAMS: OnceLock<PathBuf> = OnceLock::new();
    PROGRAMS.get_or_init(|| {
        let build = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
            .args(["build", "-q", "-p", "gorynych-stand-in", "-p", "gorynych-draw", "--message-format=json"])
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .output()
            .unwrap();
        assert!(build.status.success(), "{}", String::from_utf8_lossy(&build.stderr));
        let said = String::from_utf8_lossy(&build.stdout).into_owned();
        let built = said.lines().filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok());
        let built: Vec<PathBuf> = built.filter_map(|line| line["executable"].as_str().map(PathBuf::from)).collect();
        let named = |name: &str| built.iter().find(|path| path.ends_with(name)).unwrap();
        sweep(&std::env::temp_dir());
        let dir = std::env::temp_dir().join(format!("{FOLDER}{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let played = ["claude", "codex", "agy", "gorynych-ear", "gorynych-tunnel", "gh", "docker", "npm"]
            .map(|name| (name, "stand-in"));
        let real = ["gorynych-draw", "gorynych-lay"].map(|name| (name, name));
        for (name, from) in played.into_iter().chain(real) {
            let to = dir.join(name);
            let _ = std::fs::remove_file(&to);
            std::fs::copy(named(from), to).unwrap();
        }
        // Nobody looks into it: the stand-in tells speech from silence by itself.
        std::fs::write(dir.join("ggml-silero-v5.1.2.bin"), "").unwrap();
        // Working copies are the real thing: git changes nothing outside of the folder of a test.
        let git = ["/usr/bin/git", "/usr/local/bin/git"].into_iter().find(|git| std::path::Path::new(git).exists());
        let _ = std::fs::remove_file(dir.join("git"));
        std::os::unix::fs::symlink(git.unwrap(), dir.join("git")).unwrap();
        // SAFETY: this happens once, before any test has started a program or a thread that reads the environment.
        unsafe {
            std::env::set_var("GORYNYCH_PROGRAMS", &dir);
            std::env::set_var("STAND_IN_HOME", dir.join("stand-in-home"));
            // What a core started from inside Claude Code would inherit. None of it may reach an agent.
            std::env::set_var("CLAUDECODE", "1");
            std::env::set_var("ANTHROPIC_API_KEY", "secret");
            std::env::set_var("OPENAI_API_KEY", "secret");
        }
        dir
    })
}

/// Tests cannot tell which of them is the last, so the next ones take away what is left of those before.
fn sweep(temporary: &Path) {
    for entry in std::fs::read_dir(temporary).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let Some(process) = name.to_str().and_then(|name| name.strip_prefix(FOLDER)) else { continue };
        let is_at_work = Command::new("/bin/kill").args(["-0", process]).stderr(Stdio::null()).status();
        if is_at_work.is_ok_and(|status| !status.success()) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}
