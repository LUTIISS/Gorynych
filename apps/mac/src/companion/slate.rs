//! The slate that he holds out: a small card on which one gives him a task. It is a page of the service (web/src/slate) in a window of its
//! own, made when it is wanted and gone some minutes after that, so whoever does not need it pays nothing for it. It takes the keyboard
//! while it is open, and still the program that the person works in stays in front.

use std::ffi::c_void;
use std::ptr::NonNull;
use std::rc::Rc;
use std::time::{Duration, Instant};

use anyhow::Result;
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
use objc2::{MainThreadMarker, MainThreadOnly, define_class};
use objc2_app_kit::{NSApplication, NSPanel, NSView, NSWindowCollectionBehavior, NSWindowDidResignKeyNotification};
use objc2_foundation::{
    NSNotification, NSNotificationCenter, NSNotificationName, NSOperationQueue, NSPoint, NSRect, NSSize,
};
use wry::raw_window_handle::{AppKitWindowHandle, HandleError, HasWindowHandle, WindowHandle};
use wry::{
    NewWindowResponse, PermissionKind, PermissionResponse, WebView, WebViewBuilder, WebViewBuilderExtDarwin as _,
};

use super::place;
use super::stage::dress;
use crate::microphones;
use crate::sheet::{SAFARI, is_ours, open_in_browser};

/// The page has so much room and takes from it what it needs, from the lower edge up.
const SIZE: NSSize = NSSize { width: 440.0, height: 560.0 };
/// The air around the slate in its page, which its shadow needs.
const AIR: f64 = 24.0;
/// Whoever has just closed it often wants it once more.
const STAYS: Duration = Duration::from_secs(3 * 60);

/// What happens to it without the person pressing anything in it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Left {
    /// Another window has the keyboard now.
    Behind,
    /// macOS has ended the process that draws it, or nothing in it is worth keeping any more.
    Gone,
}

define_class!(
    // SAFETY: a window has no demands on its subclasses that are not kept here, and there is no `Drop`.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "GorynychSlate"]
    struct Panel;

    impl Panel {
        /// macOS gives the keyboard to no window without a frame, unless it says so itself.
        #[unsafe(method(canBecomeKeyWindow))]
        fn takes_the_keyboard(&self) -> bool {
            true
        }
    }
);

/// Hears of something for as long as it is held. macOS keeps whoever listens until it is told that they are gone, and what is made in
/// their place at the same address would be heard by both.
struct Listener(Retained<ProtocolObject<dyn NSObjectProtocol>>);

impl Listener {
    /// `queue`: where it is told. Without one that is where it happens.
    fn new(
        name: &NSNotificationName,
        of: &AnyObject,
        queue: Option<&NSOperationQueue>,
        heard: impl Fn() + 'static,
    ) -> Self {
        let heard = RcBlock::new(move |_: NonNull<NSNotification>| heard());
        // SAFETY: the block needs nothing of whoever it is told about, and it is called where the caller has said.
        Self(unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(name),
                Some(of),
                queue,
                &heard,
            )
        })
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // SAFETY: it is what the same center has given for it.
        unsafe { NSNotificationCenter::defaultCenter().removeObserver(self.0.as_ref()) };
    }
}

/// wry wants to know which view the page stands in.
struct Inside(NonNull<c_void>);

impl HasWindowHandle for Inside {
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        // SAFETY: the view lives in its window, and that is held as long as the page is made.
        Ok(unsafe { WindowHandle::borrow_raw(AppKitWindowHandle::new(self.0).into()) })
    }
}

pub struct Slate {
    page: WebView,
    panel: Retained<Panel>,
    /// When it was closed. Without that it is open.
    closed: Option<Instant>,
    left: Rc<dyn Fn(Left)>,
    /// Hears when another window gets the keyboard.
    _behind: Listener,
}

impl Slate {
    /// `origin` and `key` as for the windows of the app.
    pub fn new(
        main: MainThreadMarker,
        origin: &str,
        key: &str,
        chat: Option<&str>,
        left: Rc<dyn Fn(Left)>,
    ) -> Result<Self> {
        let frame = NSRect { origin: NSPoint { x: 0.0, y: 0.0 }, size: SIZE };
        let view = NSView::initWithFrame(NSView::alloc(main), frame);
        let panel = dress(Panel::alloc(main), frame, &view);
        // Whoever has called it wants to see it, also over a program that fills the screen, where he himself is not.
        panel.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        let home = origin.to_owned();
        let gone = left.clone();
        let page = WebViewBuilder::new()
            .with_incognito(true)
            .with_user_agent(format!("{SAFARI}{key}"))
            .with_url(format!("{origin}{}", address(chat)))
            .with_transparent(true)
            .with_accept_first_mouse(true)
            // Otherwise wry brings the whole app to the front. The slate takes the keyboard by itself when it opens.
            .with_focused(false)
            .with_devtools(cfg!(debug_assertions))
            // To speak instead of typing.
            .with_permission_handler(|what| match what {
                PermissionKind::Microphone => PermissionResponse::Allow,
                _ => PermissionResponse::Deny,
            })
            .with_navigation_handler(move |url| {
                let is_at_home = url == "about:blank" || is_ours(&url, &home);
                if !is_at_home {
                    open_in_browser(&url);
                }
                is_at_home
            })
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_on_web_content_process_terminate_handler(move || gone(Left::Gone))
            .build(&Inside(NonNull::from(&*view).cast()))?;
        microphones::name_them(&page);
        let behind = left.clone();
        let queue = NSOperationQueue::mainQueue();
        // SAFETY: a name that the system gives.
        let name = unsafe { NSWindowDidResignKeyNotification };
        let behind = Listener::new(name, panel.as_ref(), Some(&queue), move || behind(Left::Behind));
        Ok(Self { page, panel, closed: Some(Instant::now()), left, _behind: behind })
    }

    pub fn is_open(&self) -> bool {
        self.closed.is_none()
    }

    /// Beside him, for something new or to go on with a chat.
    pub fn open(&mut self, chat: Option<&str>, feet: NSPoint, tall: f64, free: NSRect) {
        let say =
            format!("history.replaceState(null, '', '{}'); dispatchEvent(new Event('gorynych:opened'))", address(chat));
        let _ = self.page.evaluate_script(&say);
        // The air below the slate lies over his head.
        let mut frame = place::beside(feet, tall, NSSize { height: SIZE.height - AIR, ..SIZE }, free);
        frame.origin.y -= AIR;
        frame.size.height += AIR;
        self.panel.setFrame_display(frame, true);
        self.panel.makeKeyAndOrderFront(None);
        let _ = self.page.focus();
        self.closed = None;
    }

    pub fn close(&mut self, now: Instant) {
        if self.is_open() {
            self.panel.orderOut(None);
            self.closed = Some(now);
        }
    }

    /// Whether the keyboard has gone to another window than one that the slate itself has opened, like the one for choosing a file.
    pub fn is_left(&self, main: MainThreadMarker, sheets: &[isize]) -> bool {
        let front = NSApplication::sharedApplication(main).keyWindow();
        self.is_open() && front.is_none_or(|front| sheets.contains(&front.windowNumber()))
    }

    /// When it is no longer worth the memory.
    pub fn ends(&self) -> Option<Instant> {
        self.closed.map(|closed| closed + STAYS)
    }

    /// Words that were begun, or a file that is still on its way, are worth it. The page says so, and stays otherwise as well.
    pub fn end(&mut self, now: Instant) {
        const ASK: &str = "Boolean(document.querySelector('[data-file]') || document.querySelector('textarea')?.value)";
        self.closed = Some(now);
        let left = SendOnMain(self.left.clone());
        let _ = self.page.evaluate_script_with_callback(ASK, move |has_something| {
            if has_something != "true" {
                left.tell(Left::Gone);
            }
        });
    }
}

impl Drop for Slate {
    fn drop(&mut self) {
        self.panel.orderOut(None);
        self.panel.close();
    }
}

/// wry wants something that could go to another thread, and calls it on the main one.
struct SendOnMain(Rc<dyn Fn(Left)>);

// SAFETY: WebKit answers on the main thread, where it was asked, and nobody else touches it.
unsafe impl Send for SendOnMain {}

impl SendOnMain {
    fn tell(&self, left: Left) {
        (self.0)(left);
    }
}

fn address(chat: Option<&str>) -> String {
    // It stands in a script, so nothing but the letters of an id may come through. One from another Mac has its mark in front (`~mac~id`).
    let is_id =
        |id: &&str| !id.is_empty() && id.chars().all(|letter| letter.is_ascii_alphanumeric() || "-_~".contains(letter));
    chat.filter(is_id).map_or_else(|| "/slate".to_owned(), |id| format!("/slate?chat={id}"))
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use objc2_foundation::NSString;

    use super::*;

    #[test]
    fn whoever_has_listened_to_a_slate_that_is_gone_hears_nothing_of_the_next_one() {
        let (window, other) = (NSString::from_str("a window"), NSString::from_str("another one"));
        let name = NSString::from_str("gorynych-test-of-the-slate");
        let center = NSNotificationCenter::defaultCenter();
        // SAFETY: nobody but this test listens to that name, and it only counts.
        let tell = |of: &NSString| unsafe { center.postNotificationName_object(&name, Some(of)) };
        let heard = Rc::new(Cell::new(0));
        let count = heard.clone();
        let listener = Listener::new(&name, &window, None, move || count.set(count.get() + 1));
        tell(&window);
        tell(&other);
        assert_eq!(heard.get(), 1, "it hears of its own window only");
        drop(listener);
        tell(&window);
        assert_eq!(heard.get(), 1);
        assert_eq!(Rc::strong_count(&heard), 1, "and nothing of it is kept");
    }

    #[test]
    fn only_the_id_of_a_chat_comes_into_the_address() {
        assert_eq!(address(None), "/slate");
        assert_eq!(address(Some("chat-1a")), "/slate?chat=chat-1a");
        assert_eq!(address(Some("~52d244~7136-0845")), "/slate?chat=~52d244~7136-0845");
        for foreign in ["", "a'); alert(1)//", "../settings", "чат"] {
            assert_eq!(address(Some(foreign)), "/slate", "{foreign}");
        }
    }
}
