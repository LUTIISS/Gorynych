//! Questions and bad news in the system's own window.

use std::cell::Cell;

use block2::RcBlock;
use gorynych_core::word;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSModalResponse, NSWindow};
use objc2_foundation::NSString;

/// Before there is a window. Waits until it has been read.
pub fn tell(title: &str, words: &str) {
    if let Some(alert) = alert(title, words, &[word!("Понятно", "OK")]) {
        alert.runModal();
    }
}

/// The same over a window, and without waiting.
pub fn tell_over(window: &NSWindow, title: &str, words: &str) {
    if let Some(alert) = alert(title, words, &[word!("Понятно", "OK")]) {
        alert.window().setPreventsApplicationTerminationWhenModal(false);
        alert.beginSheetModalForWindow_completionHandler(window, None);
    }
}

/// Over a window, and without waiting: everything else goes on behind the question, and a Mac that shuts down meanwhile
/// is not held up. `then` hears whether the person has chosen to do it. Escape means no.
pub fn ask(window: &NSWindow, title: &str, words: &str, yes: &str, no: &str, then: impl FnOnce(bool) + 'static) {
    choose(window, title, words, &[yes, no], move |pressed| then(pressed == 0));
}

/// The same with more than two ways out. `then` hears which button it was, and the last one is Escape.
pub fn choose(window: &NSWindow, title: &str, words: &str, buttons: &[&str], then: impl FnOnce(usize) + 'static) {
    let Some(alert) = alert(title, words, buttons) else { return };
    alert.window().setPreventsApplicationTerminationWhenModal(false);
    let then = Cell::new(Some(then));
    let answered = RcBlock::new(move |pressed: NSModalResponse| {
        if let Some(then) = then.take() {
            then((pressed - NSAlertFirstButtonReturn).unsigned_abs());
        }
    });
    alert.beginSheetModalForWindow_completionHandler(window, Some(&answered));
}

/// The first button is pressed by Enter, the last one by Escape.
fn alert(title: &str, words: &str, buttons: &[&str]) -> Option<Retained<NSAlert>> {
    let alert = NSAlert::new(MainThreadMarker::new()?);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(words));
    for (place, name) in buttons.iter().enumerate() {
        let button = alert.addButtonWithTitle(&NSString::from_str(name));
        if place > 0 && place + 1 == buttons.len() {
            button.setKeyEquivalent(&NSString::from_str("\u{1b}"));
        }
    }
    Some(alert)
}
