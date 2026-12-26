//! What is written down about a panic. The hook for that belongs to the whole process, so each of these has one of its own: this same
//! program once more, which does nothing but fall.

use std::path::Path;
use std::process::{Command, Output};

const INSIDE: &str = "A_PANIC_OF_ITS_OWN";
/// As Vite writes it, and as a message in Chinese has it: no space before the address, and no letter of one byte.
const SAID: &str = "→http://localhost:5173";

fn alone(name: &str, logs: &Path) -> Output {
    let this = std::env::current_exe().unwrap();
    Command::new(this).args([name, "--exact", "--nocapture"]).env(INSIDE, logs).output().unwrap()
}

#[test]
fn a_panic_about_foreign_letters_is_written_down_and_takes_nobody_along() {
    if let Some(logs) = std::env::var_os(INSIDE) {
        gorynych_core::log::begin(logs.as_ref());
        // What a mistake in reading somebody's words looks like, in one task of many.
        assert!(std::thread::spawn(|| SAID[..1].len()).join().is_err());
        return;
    }
    let logs = tempfile::tempdir().unwrap();
    let done = alone("a_panic_about_foreign_letters_is_written_down_and_takes_nobody_along", logs.path());
    assert!(done.status.success(), "the whole app has ended with it: {done:?}");
    let written = std::fs::read_dir(logs.path()).unwrap().flatten().map(|file| std::fs::read_to_string(file.path()));
    let written: String = written.map(Result::unwrap).collect();
    assert!(written.contains("panic") && written.contains("panic.rs"), "nobody will find out where: {written}");
    assert!(!written.contains("5173"), "whatever it was about is nobody's concern: {written}");
}

#[test]
fn the_last_words_of_a_program_are_only_words_whatever_letters_they_have() {
    if let Some(logs) = std::env::var_os(INSIDE) {
        gorynych_core::log::begin(logs.as_ref());
        gorynych_core::log::heard(gorynych_core::log::Speaker::Program, "claude", "has ended by itself", SAID);
        return;
    }
    let logs = tempfile::tempdir().unwrap();
    let done = alone("the_last_words_of_a_program_are_only_words_whatever_letters_they_have", logs.path());
    assert!(done.status.success(), "a program has said this, and the app has ended: {done:?}");
}
