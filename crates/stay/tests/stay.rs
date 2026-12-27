//! With processes that really end, each in its own way, and with a program that only writes down what it was asked to open.
#![cfg(target_os = "macos")]

use std::path::Path;
use std::process::{Child, Command};
use std::time::Duration;

/// The app is a shell that does what it is told after a moment. Gives what has been opened in the end.
fn after(end: &str) -> String {
    let dir = tempfile::tempdir().unwrap();
    let (opened, opener) = (dir.path().join("opened"), dir.path().join("open"));
    std::fs::write(&opener, format!("#!/bin/sh\necho \"$@\" >> '{}'\n", opened.display())).unwrap();
    make_a_program(&opener);
    let mut app = Command::new("/bin/sh").args(["-c", &format!("sleep 0.4; {end}")]).spawn().unwrap();
    let mut stay = stays(&app, dir.path(), &opener);
    let _ = app.wait();
    assert!(stay.wait().unwrap().success(), "it goes when it is done");
    std::fs::read_to_string(opened).unwrap_or_default()
}

fn stays(app: &Child, folder: &Path, opener: &Path) -> Child {
    let note = folder.join("came-back");
    let mut stay = Command::new(env!("CARGO_BIN_EXE_gorynych-stay"));
    stay.arg(app.id().to_string()).arg("/Applications/Gorynych.app").arg(note).arg(opener).spawn().unwrap()
}

fn make_a_program(path: &Path) {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn an_app_that_has_fallen_is_opened_again_and_not_to_the_front() {
    for end in ["kill -ABRT $$", "kill -SEGV $$"] {
        assert_eq!(after(end), "-g -a /Applications/Gorynych.app --args --came-back\n", "{end}");
    }
}

#[test]
fn an_app_that_was_closed_or_ended_by_somebody_stays_closed() {
    for end in ["exit 0", "exit 1", "kill -KILL $$", "kill -TERM $$"] {
        assert_eq!(after(end), "", "{end}");
    }
}

#[test]
fn whoever_comes_too_late_does_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let mut gone = Command::new("/usr/bin/true").spawn().unwrap();
    gone.wait().unwrap();
    std::thread::sleep(Duration::from_millis(50));
    assert!(stays(&gone, dir.path(), Path::new("/usr/bin/false")).wait().unwrap().success());
}
