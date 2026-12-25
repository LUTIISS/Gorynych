//! Whether somebody sits before this Mac. A window only knows that it lies in front: with the lid closed, the screen locked or nobody
//! in the room it still does, and whatever came there would count as read. Then the phone would never hear of it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use gorynych_core::note;

use crate::Server;

/// Whoever reads a long answer touches nothing for a while.
const STILL: Duration = Duration::from_secs(3 * 60);
/// So often it is looked whether somebody is back.
const EVERY: Duration = Duration::from_secs(2);

/// What macOS says at this moment.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Signs {
    /// The screen is locked, or somebody else uses this Mac now.
    is_shut: bool,
    /// The display sleeps, as it does with the lid closed.
    is_dark: bool,
    /// For so long nobody has touched a key, the mouse or the trackpad.
    still: Duration,
}

impl Signs {
    fn of_somebody(self) -> bool {
        !self.is_shut && !self.is_dark && self.still < STILL
    }
}

type Sense = Box<dyn Fn() -> bool + Send + Sync>;

/// How far chats lie open on this Mac while nobody looks at it.
#[derive(Default)]
pub struct Somebody {
    sense: OnceLock<Sense>,
    unread: Mutex<HashMap<String, i64>>,
}

impl Somebody {
    fn is_here(&self) -> bool {
        // Tests run on machines where nobody ever is.
        const TRIED: &str = "GORYNYCH_PROGRAMS";
        self.sense.get_or_init(|| {
            if std::env::var_os(TRIED).is_some() { Box::new(|| true) } else { Box::new(|| signs().of_somebody()) }
        })()
    }

    fn unread(&self) -> MutexGuard<'_, HashMap<String, i64>> {
        self.unread.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl Server {
    /// For tests, before anybody has looked.
    pub fn feel(&self, sense: impl Fn() -> bool + Send + Sync + 'static) {
        assert!(self.somebody.sense.set(Box::new(sense)).is_ok(), "it has been looked already");
    }

    /// A window on this Mac shows a chat up to this event. It is read when somebody is here, or as soon as somebody is back: the window
    /// has not moved until then.
    pub(crate) fn lies_open(self: &Arc<Self>, chat: String, seq: i64) -> anyhow::Result<()> {
        if self.somebody.is_here() {
            return self.core.saw(&chat, seq);
        }
        let mut unread = self.somebody.unread();
        let waits = !unread.is_empty();
        let last = unread.entry(chat).or_insert(seq);
        *last = seq.max(*last);
        drop(unread);
        if !waits {
            let server = Arc::downgrade(self);
            tokio::spawn(async move {
                loop {
                    tokio::time::sleep(EVERY).await;
                    let Some(server) = server.upgrade() else { return };
                    if !server.somebody.is_here() {
                        continue;
                    }
                    for (chat, seq) in std::mem::take(&mut *server.somebody.unread()) {
                        if let Err(problem) = server.core.saw(&chat, seq) {
                            note!("a chat that lies open was not taken for read: {problem:#}");
                        }
                    }
                    return;
                }
            });
        }
        Ok(())
    }
}

/// From the frameworks of macOS that every program has at hand. None of this needs a permission.
#[cfg(target_os = "macos")]
fn signs() -> Signs {
    use std::ffi::{CStr, c_char, c_void};

    type Thing = *const c_void;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGMainDisplayID() -> u32;
        fn CGDisplayIsAsleep(display: u32) -> u32;
        fn CGEventSourceSecondsSinceLastEventType(source: i32, kind: u32) -> f64;
        fn CGSessionCopyCurrentDictionary() -> Thing;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFBooleanTrue: Thing;
        static kCFBooleanFalse: Thing;
        fn CFStringCreateWithCString(allocator: Thing, text: *const c_char, encoding: u32) -> Thing;
        fn CFDictionaryGetValue(dictionary: Thing, key: Thing) -> Thing;
        fn CFRelease(thing: Thing);
    }
    /// The hands at this Mac, and not what programs send themselves.
    const HANDS: i32 = 1;
    const ANY_TOUCH: u32 = u32::MAX;
    const UTF8: u32 = 0x0800_0100;

    // SAFETY: These take numbers and give numbers. What is copied or created is released once, and nothing is kept of it. A value of the
    // dictionary is only compared with two that live as long as the program.
    unsafe {
        let session = CGSessionCopyCurrentDictionary();
        let says = |key: &CStr, what: Thing| {
            let key = CFStringCreateWithCString(std::ptr::null(), key.as_ptr(), UTF8);
            let is = !key.is_null() && CFDictionaryGetValue(session, key) == what;
            if !key.is_null() {
                CFRelease(key);
            }
            is
        };
        // Without a session there is no window either, and nothing is known.
        let is_shut = !session.is_null()
            && (says(c"CGSSessionScreenIsLocked", kCFBooleanTrue) || says(c"kCGSSessionOnConsoleKey", kCFBooleanFalse));
        if !session.is_null() {
            CFRelease(session);
        }
        let still = CGEventSourceSecondsSinceLastEventType(HANDS, ANY_TOUCH);
        Signs {
            is_shut,
            is_dark: CGDisplayIsAsleep(CGMainDisplayID()) != 0,
            still: Duration::try_from_secs_f64(still).unwrap_or_default(),
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn signs() -> Signs {
    Signs { is_shut: false, is_dark: false, still: Duration::ZERO }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_that_lies_in_front_is_not_enough_for_somebody_to_be_there() {
        let here = Signs { is_shut: false, is_dark: false, still: Duration::from_secs(100) };
        assert!(here.of_somebody(), "whoever reads touches nothing for a while");
        assert!(!Signs { is_shut: true, ..here }.of_somebody(), "the screen is locked");
        assert!(!Signs { is_dark: true, ..here }.of_somebody(), "the lid is closed");
        assert!(!Signs { still: Duration::from_secs(181), ..here }.of_somebody(), "nobody has touched anything");
    }

    #[test]
    fn macos_answers_at_once_and_with_something_that_can_be() {
        let began = std::time::Instant::now();
        let signs = signs();
        assert!(began.elapsed() < Duration::from_secs(1), "it is asked every two seconds");
        assert!(signs.still < Duration::from_secs(400 * 24 * 3600), "{signs:?}");
        println!("{signs:?}");
    }
}
