//! Windows of macOS itself: for choosing a folder, with columns, lists, search, "Go to Folder" and everything else the Finder has, and for AirDrop.

use std::cell::Cell;
use std::path::{Path, PathBuf};

use block2::RcBlock;
use gorynych_core::word;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSModalResponse, NSModalResponseOK, NSOpenPanel, NSSharingService, NSSharingServiceNameSendViaAirDrop, NSWindow,
};
use objc2_foundation::{NSArray, NSString, NSURL};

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

/// Hands a file to a device nearby. macOS shows who is there, and the person chooses.
pub fn hand_over(file: &Path) {
    // SAFETY: a name that macOS has given to the service.
    let service = NSSharingService::sharingServiceNamed(unsafe { NSSharingServiceNameSendViaAirDrop });
    let (Some(service), Some(file)) = (service, file.to_str()) else { return };
    let file = NSURL::fileURLWithPath(&NSString::from_str(file));
    let items = NSArray::from_slice(&[file.as_ref() as &objc2::runtime::AnyObject]);
    // SAFETY: AirDrop takes the addresses of files.
    unsafe { service.performWithItems(&items) };
}
