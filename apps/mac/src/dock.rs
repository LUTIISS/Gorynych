//! The icon in the Dock. The person can choose another picture for it in the settings of the page (web/src/state/look.ts), and
//! it is there as long as the app is open. The bundle keeps its own: to change that would break its signature.

use anyhow::{Context as _, Result};
use objc2::rc::Retained;
use objc2::{AnyThread as _, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage};
use objc2_foundation::NSData;

/// Without a name, or with one that nobody knows, it is the usual one.
pub fn wear(icon: Option<&str>) -> Result<()> {
    let main = MainThreadMarker::new().context("the Dock is changed from the main thread")?;
    let picture = icon.and_then(drawn).map(image).transpose()?;
    // SAFETY: an image or nothing, and nothing stands for the icon of the bundle.
    unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(picture.as_deref()) };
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
    fn a_name_that_nobody_knows_is_the_usual_icon() {
        assert!(["heads", "", "Egg", "../egg"].iter().all(|name| drawn(name).is_none()));
    }
}
