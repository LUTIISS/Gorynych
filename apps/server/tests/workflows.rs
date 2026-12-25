//! What runs for us on GitHub. The page about the app is published from there, and whoever comes here for the app follows its links.

use std::path::Path;

fn workflows() -> Vec<(String, String)> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.github/workflows");
    let files = std::fs::read_dir(folder).unwrap().map(|file| file.unwrap().path());
    let read = |path: std::path::PathBuf| {
        (path.file_name().unwrap().to_string_lossy().into_owned(), std::fs::read_to_string(&path).unwrap())
    };
    files.filter(|path| path.extension().is_some_and(|end| end == "yml")).map(read).collect()
}

/// A tag is a name that its owner can give to another program, and whoever gets into their account as well.
#[test]
fn every_program_of_somebody_else_is_named_by_its_commit() {
    let mut count = 0;
    for (name, text) in workflows() {
        for used in text.lines().filter_map(|line| line.trim().trim_start_matches("- ").strip_prefix("uses: ")) {
            let commit = used.split(['@', ' ']).nth(1).unwrap_or_default();
            let is_a_commit = commit.len() == 40 && commit.bytes().all(|letter| letter.is_ascii_hexdigit());
            assert!(is_a_commit, "{name}: {used}");
            count += 1;
        }
    }
    assert!(count > 10, "{count}");
}

/// Packages of others are run while the page is built. The right to publish it is not theirs.
#[test]
fn whoever_installs_packages_may_not_publish() {
    for (name, text) in workflows() {
        let (before, jobs) = text.split_once("\njobs:\n").unwrap();
        assert!(!before.contains(": write"), "{name}: every job gets this");
        // A job begins two letters from the edge.
        let mut job = String::new();
        for line in jobs.lines().chain(["  end:"]) {
            if line.starts_with("  ") && !line.starts_with("   ") && !line.trim_start().starts_with('#') {
                assert!(!(job.contains(": write") && job.contains("- run:")), "{name}: {job}");
                job.clear();
            }
            job.push_str(line);
            job.push('\n');
        }
    }
}
