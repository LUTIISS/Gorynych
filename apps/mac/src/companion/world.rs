//! What he has to know of this Mac: its displays, its Dock, whether somebody watches the screen, and when any of it has changed.

use std::ffi::CStr;
use std::ptr::NonNull;
use std::rc::Rc;
use std::sync::LazyLock;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{
    NSApplicationDidChangeScreenParametersNotification, NSRunningApplication, NSScreen, NSWindow, NSWorkspace,
    NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification,
    NSWorkspaceSessionDidBecomeActiveNotification,
};
use objc2_core_graphics::{
    CGDisplayModelNumber, CGDisplaySerialNumber, CGDisplayVendorNumber, CGWindowListCopyWindowInfo, CGWindowListOption,
};
use objc2_foundation::{
    NSArray, NSDictionary, NSNotification, NSNotificationCenter, NSNumber, NSOperationQueue, NSPoint, NSRect, NSString,
};

use super::health::Under;
use super::place::Display;

/// The one with the menu bar comes first.
pub fn displays(main: MainThreadMarker) -> Vec<Display> {
    let name = |screen: &NSScreen| {
        let number = screen.deviceDescription().objectForKey(&NSString::from_str("NSScreenNumber"));
        let id = number.and_then(|number| number.downcast::<NSNumber>().ok()).map_or(0, |number| number.as_u32());
        format!("{:x}-{:x}-{:x}", CGDisplayVendorNumber(id), CGDisplayModelNumber(id), CGDisplaySerialNumber(id))
    };
    let all = NSScreen::screens(main);
    all.iter()
        .map(|screen| Display { name: name(&screen), whole: screen.frame(), free: screen.visibleFrame() })
        .collect()
}

/// Where the Dock lies, as wide as it is. `all` as `displays` gives them.
pub fn dock(all: &[Display]) -> Option<NSRect> {
    type Ask = extern "C" fn(*mut NSRect);
    static ASK: LazyLock<Option<Ask>> = LazyLock::new(|| {
        unpromised(c"/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", c"CoreDockGetRect")
    });
    let (ask, first) = ((*ASK)?, all.first()?);
    let mut dock = NSRect::ZERO;
    ask(&raw mut dock);
    // It is told from the upper edge of the first display, and windows are measured from the lower one.
    dock.origin.y = first.whole.size.height - dock.origin.y - dock.size.height;
    (dock.size.width > 0.0 && dock.size.height > 0.0).then_some(dock)
}

/// It hides until the pointer comes to its edge.
pub fn dock_hides() -> bool {
    type Ask = extern "C" fn() -> u8;
    static ASK: LazyLock<Option<Ask>> = LazyLock::new(|| {
        unpromised(
            c"/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
            c"CoreDockGetAutoHideEnabled",
        )
    });
    ASK.is_some_and(|ask| ask() != 0)
}

/// How high the Dock lies at this place, `x` along the lower edge of a display, `floor`. Nothing: it is not there at this moment. Of one that hides macOS
/// tells no height, but whose window would get a press.
pub fn top_of_the_dock(x: f64, floor: f64, main: MainThreadMarker) -> Option<f64> {
    /// Higher than any Dock is.
    const HIGHEST: f64 = 220.0;
    /// So much of its rim lets the mouse through. Measured on macOS 26.7.
    const RIM: f64 = 2.0;
    let window_at = |up| {
        let place = NSPoint { x, y: floor + up };
        NSWindow::windowNumberAtPoint_belowWindowWithWindowNumber(place, 0, main)
    };
    let (mut low, mut high) = (3.0, HIGHEST);
    let dock = window_at(low);
    // Higher than that it is something else that it shows: a folder that lies open, or all windows at once.
    if window_at(high) == dock || !is_the_dock(u32::try_from(dock).ok()?) {
        return None;
    }
    while high - low > 0.5 {
        let middle = f64::midpoint(low, high);
        if window_at(middle) == dock { low = middle } else { high = middle }
    }
    Some(floor + high.round() + RIM)
}

/// A dock with displays that no graphics card draws, and its driver takes the whole screen all the time to send it there. For macOS that is somebody
/// who watches, from the first minute to the last.
const DRIVER: &str = "com.displaylink.DisplayLinkUserAgent";

/// Whether somebody else sees this screen as well: in a call, in a recording, over the net. As far as macOS knows it. Beside such a driver it knows
/// nothing, and then he stays: he would never be seen at all.
pub fn is_watched() -> bool {
    says_so() && NSRunningApplication::runningApplicationsWithBundleIdentifier(&NSString::from_str(DRIVER)).is_empty()
}

fn says_so() -> bool {
    type Ask = extern "C" fn() -> bool;
    static ASK: LazyLock<Option<Ask>> = LazyLock::new(|| {
        unpromised(c"/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", c"SLSIsScreenWatcherPresent")
    });
    ASK.is_some_and(|ask| ask())
}

/// Something that macOS can do and does not promise. A version of it without that is no mistake: then he does without.
fn unpromised<F: Copy>(library: &CStr, name: &CStr) -> Option<F> {
    assert_eq!(size_of::<F>(), size_of::<*mut libc::c_void>(), "a function");
    // SAFETY: both are names of macOS, and what is found stays as long as the app runs.
    let found = unsafe {
        let library = libc::dlopen(library.as_ptr(), libc::RTLD_LAZY);
        if library.is_null() { library } else { libc::dlsym(library, name.as_ptr()) }
    };
    // SAFETY: the caller has written down what is known of its shape, and it is as large as a pointer.
    (!found.is_null()).then(|| unsafe { std::mem::transmute_copy(&found) })
}

/// The person has asked macOS for less movement.
pub fn wants_no_movement() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

/// The screen is read aloud. Then a notice of macOS says more than a creature does.
pub fn is_read_aloud() -> bool {
    NSWorkspace::sharedWorkspace().isVoiceOverEnabled()
}

/// What has become of the Mac around him.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Change {
    /// Another display, another resolution, a Dock that has moved, or somebody is back after a sleep or from another account.
    Displays,
    /// Another desktop is in front, or a program that fills the screen.
    Space,
}

/// Several of them may come at once.
pub fn watch(then: impl Fn(Change) + 'static) {
    let (usual, own) = (NSNotificationCenter::defaultCenter(), NSWorkspace::sharedWorkspace().notificationCenter());
    let then = Rc::new(then);
    let queue = NSOperationQueue::mainQueue();
    // SAFETY: names that the system gives.
    let all = unsafe {
        [
            (&usual, NSApplicationDidChangeScreenParametersNotification, Change::Displays),
            (&own, NSWorkspaceDidWakeNotification, Change::Displays),
            (&own, NSWorkspaceScreensDidWakeNotification, Change::Displays),
            (&own, NSWorkspaceSessionDidBecomeActiveNotification, Change::Displays),
            (&own, NSWorkspaceActiveSpaceDidChangeNotification, Change::Space),
        ]
    };
    for (center, name, change) in all {
        let then = then.clone();
        let heard = RcBlock::new(move |_: NonNull<NSNotification>| then(change));
        // SAFETY: the block is only called on the main queue, where it was made.
        let token =
            unsafe { center.addObserverForName_object_queue_usingBlock(Some(name), None, Some(&queue), &heard) };
        // For as long as the app runs.
        std::mem::forget(token);
    }
}

/// Who would get a press there. `own` is his window.
pub fn under(place: NSPoint, own: &NSWindow, main: MainThreadMarker) -> Under {
    let found = NSWindow::windowNumberAtPoint_belowWindowWithWindowNumber(place, 0, main);
    if found == own.windowNumber() {
        return Under::Him;
    }
    let level = u32::try_from(found).ok().filter(|found| *found > 0).and_then(level_of);
    if level.is_some_and(|level| level >= own.level()) { Under::Above } else { Under::Behind }
}

/// How high a window of any app lies.
fn level_of(window: u32) -> Option<isize> {
    let level = known_of(window)?.objectForKey(&NSString::from_str("kCGWindowLayer"))?;
    Some(level.downcast::<NSNumber>().ok()?.as_isize())
}

fn is_the_dock(window: u32) -> bool {
    /// `kCGDockWindowLevel`, which AppKit has no name for any more.
    const LEVEL: isize = 20;
    let whose = known_of(window).and_then(|known| known.objectForKey(&NSString::from_str("kCGWindowOwnerName")));
    let is_its =
        whose.and_then(|whose| whose.downcast::<NSString>().ok()).is_some_and(|whose| whose.to_string() == "Dock");
    // Its other windows are the picture of the desktop, and what lies over everything when all windows are shown.
    is_its && level_of(window) == Some(LEVEL)
}

fn known_of(window: u32) -> Option<Retained<NSDictionary<NSString>>> {
    let all = CGWindowListCopyWindowInfo(CGWindowListOption::OptionIncludingWindow, window)?;
    // SAFETY: an array of macOS is the same thing in both worlds, and it is documented what is in this one.
    let all: Retained<NSArray<NSDictionary<NSString>>> = unsafe { Retained::cast_unchecked(all.into()) };
    all.firstObject()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_macos_does_not_have_is_simply_missing() {
        type Ask = extern "C" fn() -> bool;
        assert!(
            unpromised::<Ask>(c"/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", c"SLSNoSuchThing")
                .is_none()
        );
        assert!(unpromised::<Ask>(c"/System/Library/PrivateFrameworks/NoSuch.framework/NoSuch", c"anything").is_none());
    }

    #[test]
    fn a_dock_is_asked_for_without_a_display_and_nothing_happens() {
        assert_eq!(dock(&[]), None);
        // Whatever it says of this Mac, it comes back.
        let _ = is_watched();
    }
}
