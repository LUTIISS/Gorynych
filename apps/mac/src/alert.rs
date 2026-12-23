//! Questions and bad news in the system's own window.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn};
use objc2_foundation::NSString;

pub fn tell(title: &str, words: &str) {
    show(title, words, &["Понятно"]);
}

/// Whether the person has chosen to do it. Escape means no.
pub fn ask(title: &str, words: &str, yes: &str, no: &str) -> bool {
    show(title, words, &[yes, no]) == 0
}

/// Gives the place of the pressed button. The first one is pressed by Enter.
fn show(title: &str, words: &str, buttons: &[&str]) -> isize {
    let Some(main) = MainThreadMarker::new() else { return -1 };
    let alert = NSAlert::new(main);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(words));
    for (place, name) in buttons.iter().enumerate() {
        let button = alert.addButtonWithTitle(&NSString::from_str(name));
        if place > 0 {
            button.setKeyEquivalent(&NSString::from_str("\u{1b}"));
        }
    }
    alert.runModal() - NSAlertFirstButtonReturn
}
