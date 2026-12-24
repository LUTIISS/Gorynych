//! A window is moved by its head, like every window of macOS. The page reaches up to the upper edge and gets every press there,
//! so macOS does not know where the window can be taken hold of. The app asks the page what lies under the pointer
//! (`grip.js`), and where nothing can be pressed the window comes along. A double press does what the person has chosen for it.

use std::cell::RefCell;
use std::ptr::NonNull;
use std::rc::Rc;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventType, NSWindow, NSWindowStyleMask};
use objc2_foundation::{NSString, NSUserDefaults};

/// In points from the upper edge. No head is higher, also not at the largest size of the page.
const REACH: f64 = 200.0;
/// The three buttons are above the page and hear their presses themselves.
const BUTTONS: (f64, f64) = (76.0, 28.0);

/// What lies there? `turn` comes back with the answer.
pub struct Question {
    pub window: isize,
    pub x: f64,
    pub y: f64,
    pub turn: u64,
}

struct Press {
    event: Retained<NSEvent>,
    window: Retained<NSWindow>,
    turn: u64,
    is_free: bool,
}

#[derive(Default)]
struct Hold {
    turn: u64,
    press: Option<Press>,
}

#[derive(Clone, Default)]
pub struct Grip(Rc<RefCell<Hold>>);

impl Grip {
    /// Watches the presses in the windows of this app for as long as it runs.
    pub fn new(ask: impl Fn(Question) + 'static) -> Self {
        let grip = Self::default();
        let hold = grip.0.clone();
        let watch = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            // SAFETY: macOS lends the event for the time of this call.
            let is_taken = look(&hold, unsafe { event.as_ref() }, &ask);
            if is_taken { std::ptr::null_mut() } else { event.as_ptr() }
        });
        let kinds = NSEventMask::LeftMouseDown | NSEventMask::LeftMouseDragged;
        // SAFETY: the block gives back the event that it has got, or nothing.
        std::mem::forget(unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(kinds, &watch) });
        grip
    }

    /// The page has answered. By then the pointer may be on its way already, or the press may be over.
    pub fn hear(&self, turn: u64, is_free: bool) {
        let mut hold = self.0.borrow_mut();
        let Some(press) = hold.press.as_mut().filter(|press| press.turn == turn) else { return };
        press.is_free = is_free;
        if is_free && press.event.clickCount() == 2 {
            let window = press.window.clone();
            // The window tells of its new size at once, and that must not find this in use.
            drop(hold);
            pressed_twice(&window);
        }
    }
}

/// Whether the event is dealt with. Otherwise the page gets it as well.
fn look(hold: &RefCell<Hold>, event: &NSEvent, ask: &impl Fn(Question)) -> bool {
    if event.r#type() == NSEventType::LeftMouseDragged {
        let press = hold.borrow_mut().press.take_if(|press| press.is_free);
        return press.is_some_and(|press| {
            press.window.performWindowDragWithEvent(&press.event);
            true
        });
    }
    let turn = {
        let mut hold = hold.borrow_mut();
        (hold.turn, hold.press) = (hold.turn + 1, None);
        hold.turn
    };
    let window = MainThreadMarker::new().and_then(|main| event.window(main));
    let Some(window) = window.filter(|window| !window.styleMask().contains(NSWindowStyleMask::FullScreen)) else {
        return false;
    };
    let at = event.locationInWindow();
    let (x, y) = (at.x, window.frame().size.height - at.y);
    if is_in_reach(x, y) {
        let question = Question { window: window.windowNumber(), x, y, turn };
        // SAFETY: an event is never changed, so it can be kept.
        let event = unsafe { Retained::retain(std::ptr::from_ref(event).cast_mut()) };
        hold.borrow_mut().press = event.map(|event| Press { event, window, turn, is_free: false });
        ask(question);
    }
    false
}

fn is_in_reach(x: f64, y: f64) -> bool {
    let is_on_a_button = x < BUTTONS.0 && y < BUTTONS.1;
    (0.0..REACH).contains(&y) && !is_on_a_button
}

/// System Settings, Desktop & Dock: what a double press on the title of a window does.
fn pressed_twice(window: &NSWindow) {
    let choice = NSUserDefaults::standardUserDefaults().stringForKey(&NSString::from_str("AppleActionOnDoubleClick"));
    match choice.map(|choice| choice.to_string()).as_deref() {
        Some("Minimize") => window.performMiniaturize(None),
        Some("None") => {}
        _ => window.performZoom(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_upper_part_of_a_window_is_asked_about_and_never_its_three_buttons() {
        for (x, y, is_asked) in [
            (300.0, 5.0, true),
            (300.0, 60.0, true),
            (40.0, 60.0, true),
            (90.0, 14.0, true),
            (20.0, 14.0, false),
            (68.0, 14.0, false),
            (300.0, 400.0, false),
            (300.0, -1.0, false),
        ] {
            assert_eq!(is_in_reach(x, y), is_asked, "{x} {y}");
        }
    }
}
