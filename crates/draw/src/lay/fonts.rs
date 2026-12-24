//! Letters of Office that a Mac without Office does not have. Without a word about it WebKit would take Times for all of them.

use std::collections::HashSet;

use objc2::MainThreadMarker;
use objc2_app_kit::NSFontManager;

/// What macOS has instead, and how much smaller its letters have to be so that a line takes as much room as it did.
const INSTEAD: &[(&str, &str, u32)] = &[
    ("Aptos", "Helvetica Neue", 98),
    ("Aptos Display", "Helvetica Neue", 96),
    ("Aptos Narrow", "Arial Narrow", 100),
    ("Calibri", "Helvetica Neue", 91),
    ("Calibri Light", "Helvetica Neue", 91),
    ("Cambria", "Times New Roman", 102),
    ("Candara", "Trebuchet MS", 96),
    ("Consolas", "Menlo", 91),
    ("Constantia", "Georgia", 95),
    ("Corbel", "Trebuchet MS", 95),
    ("Franklin Gothic Book", "Arial", 98),
    ("Garamond", "Times New Roman", 95),
    ("Century Gothic", "Futura", 100),
    ("Segoe UI", "Helvetica Neue", 98),
    ("Tenorite", "Verdana", 90),
    ("Roboto", "Helvetica Neue", 97),
    ("Inter", "Helvetica Neue", 104),
    ("Open Sans", "Helvetica Neue", 104),
    ("Montserrat", "Avenir Next", 108),
    ("Liberation Sans", "Arial", 100),
    ("Carlito", "Helvetica Neue", 91),
];

/// Rules for those that are not here.
pub fn rules(main: MainThreadMarker) -> String {
    let there: HashSet<String> =
        NSFontManager::sharedFontManager(main).availableFontFamilies().iter().map(|name| name.to_string()).collect();
    let missing = INSTEAD.iter().filter(|(name, other, _)| !there.contains(*name) && there.contains(*other));
    let faces = [
        ("normal", "normal", ""),
        ("bold", "normal", " Bold"),
        ("normal", "italic", " Italic"),
        ("bold", "italic", " Bold Italic"),
    ];
    missing
        .flat_map(|(name, other, size)| {
            faces.map(|(weight, slant, end)| {
                format!(
                    "@font-face {{ font-family: \"{name}\"; font-weight: {weight}; font-style: {slant}; size-adjust: {size}%; \
                     src: local(\"{other}{end}\"), local(\"{other}\"); }}\n"
                )
            })
        })
        .collect()
}
