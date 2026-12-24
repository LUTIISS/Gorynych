//! The own window of macOS for choosing a folder: columns, lists, search, "Go to Folder", everything the Finder has.

use std::cell::Cell;
use std::path::PathBuf;

use block2::RcBlock;
use gorynych_core::word;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSModalResponse, NSModalResponseOK, NSOpenPanel, NSWindow};
use objc2_foundation::NSString;

/// Over a window, and without waiting. `then` hears what was chosen, or that nothing was.
pub fn choose_folder(window: &NSWindow, then: impl FnOnce(Option<PathBuf>) + 'static) {
    let Some(main) = MainThreadMarker::new() else { return then(None) };
    let panel = NSOpenPanel::openPanel(main);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setAllowsMultipleSelection(false);
    panel.setCanCreateDirectories(true);
    panel.setPrompt(Some(&NSString::from_str(word!("Выбрать", "Choose"))));
    panel.setMessage(Some(&NSString::from_str(word!(
        "Папка, в которой будут работать агенты",
        "The folder the agents will work in"
    ))));
    let then = Cell::new(Some(then));
    let shown = panel.clone();
    let done = RcBlock::new(move |pressed: NSModalResponse| {
        let chosen = (pressed == NSModalResponseOK).then(|| shown.URL()).flatten().and_then(|url| url.path());
        if let Some(then) = then.take() {
            then(chosen.map(|path| PathBuf::from(path.to_string())));
        }
    });
    panel.beginSheetModalForWindow_completionHandler(window, &done);
}
