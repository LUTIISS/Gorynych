//! For tests: puts the stand-in where the core looks for the real programs.

use std::path::PathBuf;
use std::process::Command;
use std::sync::OnceLock;

/// Builds the stand-in once and gives it the names of the real programs.
pub fn install() -> &'static PathBuf {
    static PROGRAMS: OnceLock<PathBuf> = OnceLock::new();
    PROGRAMS.get_or_init(|| {
        let build = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
            .args(["build", "-q", "-p", "gorynych-stand-in", "--message-format=json"])
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .output()
            .unwrap();
        assert!(build.status.success(), "{}", String::from_utf8_lossy(&build.stderr));
        let said = String::from_utf8_lossy(&build.stdout).into_owned();
        let built = said.lines().filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok());
        let built = built.filter_map(|line| line["executable"].as_str().map(PathBuf::from)).next_back().unwrap();
        let dir = std::env::temp_dir().join(format!("gorynych-tests-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["claude", "codex", "agy", "whisper-cli", "gorynych-tunnel", "gh"] {
            let to = dir.join(name);
            let _ = std::fs::remove_file(&to);
            std::fs::copy(&built, to).unwrap();
        }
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
