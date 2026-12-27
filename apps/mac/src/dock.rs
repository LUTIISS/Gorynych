//! The icon in the Dock. The person can choose another picture for it in the settings of the page (web/src/state/look.ts). While the app is open
//! it wears it by itself. For the time when it is closed the picture lies on the app as if somebody had put it there in the Finder: the bundle
//! keeps its own, nothing in it changes, and macOS finds the signature as good as before. A plug-in for the Dock would be the other way, and
//! the Dock takes none from an app that Apple has not signed for.

use std::path::Path;

use anyhow::{Context as _, Result, ensure};
use gorynych_core::note;
use objc2::rc::Retained;
use objc2::{AnyThread as _, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage, NSWorkspace, NSWorkspaceIconCreationOptions};
use objc2_foundation::{NSData, NSString};

/// The file in which macOS keeps a picture that lies on a folder.
const ON_IT: &str = "Icon\r";
/// Here stands which one it is.
const NAME: &str = "dock-icon";

/// Without a name, or with one that nobody knows, it is the usual one.
pub fn wear(icon: Option<&str>, data: &Path) -> Result<()> {
    let main = MainThreadMarker::new().context("the Dock is changed from the main thread")?;
    let icon = icon.filter(|icon| drawn(icon).is_some());
    let picture = icon.and_then(drawn).map(image).transpose()?;
    // Whoever may not write there has it as long as the app is open, as before.
    if let Some(app) = this_app()
        && let Err(problem) = lay_on(&app, icon, picture.as_deref(), data)
    {
        note!("the icon does not stay when the app is closed: {problem:#}");
    }
    // SAFETY: an image or nothing, and nothing stands for the icon of the bundle.
    unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(picture.as_deref()) };
    Ok(())
}

/// Not there in a build for work on it, which is no bundle.
pub fn this_app() -> Option<std::path::PathBuf> {
    let program = std::env::current_exe().ok()?.canonicalize().ok()?;
    Some(program.ancestors().find(|folder| folder.extension().is_some_and(|end| end == "app"))?.to_owned())
}

/// Nothing is written when it lies there already. After an update the app is a new one, without it.
fn lay_on(app: &Path, icon: Option<&str>, picture: Option<&NSImage>, data: &Path) -> Result<()> {
    let known = std::fs::read_to_string(data.join(NAME)).ok();
    let is_there = app.join(ON_IT).exists();
    let is_done = if icon.is_none() { !is_there } else { is_there && known.as_deref() == icon };
    if is_done {
        return Ok(());
    }
    let file = NSString::from_str(&app.to_string_lossy());
    let options = NSWorkspaceIconCreationOptions(0);
    ensure!(NSWorkspace::sharedWorkspace().setIcon_forFile_options(picture, &file, options), "macOS does not let us");
    match icon {
        Some(icon) => std::fs::write(data.join(NAME), icon)?,
        None => drop(std::fs::remove_file(data.join(NAME))),
    }
    Ok(())
}

fn image(png: &[u8]) -> Result<Retained<NSImage>> {
    NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png)).context("not a picture")
}

/// Made by packaging/icons/make.sh, 512 pixels wide.
fn drawn(icon: &str) -> Option<&'static [u8]> {
    Some(match icon {
        "hats" => include_bytes!("../icons/dock/hats.png"),
        "asleep" => include_bytes!("../icons/dock/asleep.png"),
        "cough" => include_bytes!("../icons/dock/cough.png"),
        "fire" => include_bytes!("../icons/dock/fire.png"),
        "stove" => include_bytes!("../icons/dock/stove.png"),
        "hut" => include_bytes!("../icons/dock/hut.png"),
        "dark" => include_bytes!("../icons/dock/dark.png"),
        "dots" => include_bytes!("../icons/dock/dots.png"),
        "prince" => include_bytes!("../icons/dock/prince.png"),
        "egg" => include_bytes!("../icons/dock/egg.png"),
        "choir" => include_bytes!("../icons/dock/choir.png"),
        "newhead" => include_bytes!("../icons/dock/newhead.png"),
        "lens" => include_bytes!("../icons/dock/lens.png"),
        "rooster" => include_bytes!("../icons/dock/rooster.png"),
        "bun" => include_bytes!("../icons/dock/bun.png"),
        "turnip" => include_bytes!("../icons/dock/turnip.png"),
        "boots" => include_bytes!("../icons/dock/boots.png"),
        "unknown" => include_bytes!("../icons/dock/unknown.png"),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [&str; 18] = [
        "hats", "asleep", "cough", "fire", "stove", "hut", "dark", "dots", "prince", "egg", "choir", "newhead", "lens",
        "rooster", "bun", "turnip", "boots", "unknown",
    ];

    #[test]
    fn every_icon_that_can_be_chosen_is_a_picture_with_corners_like_those_of_the_others_in_the_dock() {
        for icon in ALL {
            let png = drawn(icon).unwrap();
            assert!(image(png).is_ok(), "{icon}");
            let mut reader = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
            let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
            let info = reader.next_frame(&mut pixels).unwrap();
            assert_eq!((info.width, info.height, info.color_type), (512, 512, png::ColorType::Rgba), "{icon}");
            let opacity = |x: usize, y: usize| pixels[(y * 512 + x) * 4 + 3];
            assert_eq!([opacity(0, 0), opacity(256, 20), opacity(60, 60), opacity(256, 256)], [0, 0, 0, 255], "{icon}");
        }
    }

    #[test]
    fn what_was_chosen_stays_on_the_app_and_goes_with_the_choice() {
        let dir = tempfile::tempdir().unwrap();
        let (app, data) = (dir.path().join("Try.app"), dir.path().join("data"));
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir(&app).unwrap();
        let lies_there = || app.join(ON_IT).exists();
        let lay = |icon: Option<&str>| {
            lay_on(&app, icon, icon.map(|icon| image(drawn(icon).unwrap()).unwrap()).as_deref(), &data)
        };
        lay(None).unwrap();
        assert!(!lies_there());
        lay(Some("fire")).unwrap();
        assert!(lies_there());
        let written = || std::fs::metadata(app.join(ON_IT)).unwrap().modified().unwrap();
        let first = written();
        lay(Some("fire")).unwrap();
        assert_eq!(written(), first, "it lies there already");
        // The newer version of the app is another folder under the same name.
        std::fs::remove_dir_all(&app).unwrap();
        std::fs::create_dir(&app).unwrap();
        lay(Some("fire")).unwrap();
        assert!(lies_there());
        lay(None).unwrap();
        assert!(!lies_there());
    }

    #[test]
    fn a_name_that_nobody_knows_is_the_usual_icon() {
        assert!(["heads", "", "Egg", "../egg"].iter().all(|name| drawn(name).is_none()));
    }
}
