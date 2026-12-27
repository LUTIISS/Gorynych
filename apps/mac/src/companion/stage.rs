//! The window he stands in. It has no frame and no ground, lies over the windows of all programs on every desktop, and never takes
//! the keyboard from the one the person works in. Where one program fills the screen he is not there.

use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};

use objc2::rc::{Allocated, Retained};
use objc2::runtime::AnyObject;
use objc2::{
    AnyThread as _, ClassType, DefinedClass as _, MainThreadMarker, MainThreadOnly, Message, define_class, msg_send,
};
use objc2_app_kit::{
    NSBackingStoreType, NSColor, NSEvent, NSEventModifierFlags, NSFloatingWindowLevel, NSGraphicsContext, NSPanel,
    NSTrackingArea, NSTrackingAreaOptions, NSView, NSWindowAnimationBehavior, NSWindowCollectionBehavior,
    NSWindowOcclusionState, NSWindowStyleMask,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

use gorynych_server::companion::Key;

use super::balloon::Button;
use super::figure::{FEET, Picture, SIZE, TALL, holds};
use super::health::{Pulse, Under, Verdict};
use super::slate::Left;
use super::world;

/// What the person does with him.
#[derive(Clone, PartialEq, Debug)]
pub enum Touch {
    /// A key of his balloon, and the news that stood in it at that moment.
    Key(Key, String),
    Press,
    /// On the letter that he has brought: whoever has sent it is opened.
    Letter,
    Menu,
    /// The pointer has come to him, or has left him.
    Near(bool),
    /// He is on his way in the hand of the person.
    Carried,
    PutDown,
    /// He is to go out of sight, until somebody calls him.
    Hide,
    /// Something has happened to his slate.
    Left(Left),
    /// The keys that open it from anywhere.
    Call,
    /// The pointer has touched the lower edge of his display, and a Dock that hides itself may come out.
    Edge,
}

/// A press that is not over yet, in the measures of the screen.
#[derive(Clone, Copy)]
struct Press {
    pointer: NSPoint,
    window: NSPoint,
    is_carried: bool,
}

pub struct Own {
    picture: RefCell<Picture>,
    press: Cell<Option<Press>>,
    /// For those who listen to the screen.
    says: RefCell<String>,
    heard: Box<dyn Fn(Touch)>,
}

define_class!(
    // SAFETY: a view has no demands on its subclasses that are not kept here, and there is no `Drop`.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "GorynychCompanion"]
    #[ivars = Own]
    pub struct Body;

    /// The names and the shapes of all of these are those of macOS.
    impl Body {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(drawRect:))]
        fn draw(&self, _: NSRect) {
            if let Some(context) = NSGraphicsContext::currentContext() {
                self.ivars().picture.borrow().draw(&context.CGContext(), Instant::now());
            }
        }

        /// Another program is in front, and the first press is meant for him all the same.
        #[unsafe(method(acceptsFirstMouse:))]
        fn hears_the_first_press(&self, _: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(mouseDown:))]
        fn pressed(&self, event: &NSEvent) {
            if event.modifierFlags().contains(NSEventModifierFlags::Control) {
                return (self.ivars().heard)(Touch::Menu);
            }
            let window = self.window().map(|window| window.frame().origin).unwrap_or_default();
            self.ivars().press.set(Some(Press { pointer: NSEvent::mouseLocation(), window, is_carried: false }));
        }

        #[unsafe(method(mouseDragged:))]
        fn dragged(&self, _: &NSEvent) {
            /// A hand is never quite still.
            const SLACK: f64 = 4.0;
            let Some(press) = self.ivars().press.get() else { return };
            let now = NSEvent::mouseLocation();
            let (right, up) = (now.x - press.pointer.x, now.y - press.pointer.y);
            if !press.is_carried && right.hypot(up) < SLACK {
                return;
            }
            if let Some(window) = self.window() {
                window.setFrameOrigin(NSPoint { x: press.window.x + right, y: press.window.y + up });
            }
            if !press.is_carried {
                self.ivars().press.set(Some(Press { is_carried: true, ..press }));
                (self.ivars().heard)(Touch::Carried);
            }
        }

        #[unsafe(method(mouseUp:))]
        fn let_go(&self, event: &NSEvent) {
            let Some(press) = self.ivars().press.take() else { return };
            let touch = match (press.is_carried, event.clickCount()) {
                (true, _) => Touch::PutDown,
                // The second press of a double one would undo what the first has done.
                (_, 2..) => return,
                _ if self.is_on_the_letter(event) => Touch::Letter,
                _ => Touch::Press,
            };
            (self.ivars().heard)(touch);
        }

        #[unsafe(method(rightMouseDown:))]
        fn pressed_right(&self, _: &NSEvent) {
            (self.ivars().heard)(Touch::Menu);
        }

        #[unsafe(method(mouseEntered:))]
        fn came_near(&self, _: &NSEvent) {
            (self.ivars().heard)(Touch::Near(true));
        }

        #[unsafe(method(mouseExited:))]
        fn went_away(&self, _: &NSEvent) {
            (self.ivars().heard)(Touch::Near(false));
        }

        #[unsafe(method(isAccessibilityElement))]
        fn is_something(&self) -> bool {
            true
        }

        #[unsafe(method_id(accessibilityRole))]
        fn role(&self) -> Retained<NSString> {
            NSString::from_str("AXButton")
        }

        #[unsafe(method_id(accessibilityLabel))]
        fn name(&self) -> Retained<NSString> {
            NSString::from_str(&self.ivars().says.borrow())
        }

        #[unsafe(method(accessibilityPerformPress))]
        fn press(&self) -> bool {
            (self.ivars().heard)(Touch::Press);
            true
        }

        #[unsafe(method(accessibilityPerformShowMenu))]
        fn show_menu(&self) -> bool {
            (self.ivars().heard)(Touch::Menu);
            true
        }
    }
);

impl Body {
    fn new(main: MainThreadMarker, picture: Picture, heard: Box<dyn Fn(Touch)>) -> Retained<Self> {
        let own = Own { picture: RefCell::new(picture), press: Cell::new(None), says: RefCell::default(), heard };
        let frame = NSRect { origin: NSPoint { x: 0.0, y: 0.0 }, size: SIZE };
        let body = Self::alloc(main).set_ivars(own);
        // SAFETY: the initializer of a view.
        let body: Retained<Self> = unsafe { msg_send![super(body), initWithFrame: frame] };
        hear_the_pointer(&body);
        body
    }

    fn is_on_the_letter(&self, event: &NSEvent) -> bool {
        let place = self.convertPoint_fromView(event.locationInWindow(), None);
        self.ivars().picture.borrow().letter().is_some_and(|letter| holds(letter, place))
    }
}

/// `mouseEntered` and `mouseExited`, also while another program is in front.
pub fn hear_the_pointer(view: &NSView) {
    let options = NSTrackingAreaOptions::MouseEnteredAndExited
        | NSTrackingAreaOptions::ActiveAlways
        | NSTrackingAreaOptions::InVisibleRect;
    // SAFETY: the view owns the area, so it outlives it, and it answers to both messages.
    let area = unsafe {
        let owner: &AnyObject = view.as_ref();
        NSTrackingArea::initWithRect_options_owner_userInfo(
            NSTrackingArea::alloc(),
            view.bounds(),
            options,
            Some(owner),
            None,
        )
    };
    view.addTrackingArea(&area);
}

/// A window without a frame that lies over all others and leaves the keyboard where it is. Where nothing is drawn in it macOS gives
/// the mouse to whatever lies behind, as long as nobody ever says anything about the mouse to it: so it is on macOS 27.2, from the
/// first two hundred and fiftieth part of a colour on. On another one that does it differently `Stage::is_deaf` finds that out.
pub fn panel(main: MainThreadMarker, frame: NSRect, view: &NSView) -> Retained<NSPanel> {
    dress(NSPanel::alloc(main), frame, view)
}

/// The same for a kind of window that can do more.
pub fn dress<P: ClassType + Message + AsRef<NSPanel>>(
    panel: Allocated<P>,
    frame: NSRect,
    view: &NSView,
) -> Retained<P> {
    let quiet = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
    dress_as(panel, quiet, frame, view)
}

/// A point at his feet that nobody sees and that lets the mouse through. macOS takes windows without `FullScreenAuxiliary` away by itself
/// where one program fills the screen, but not those that leave the keyboard where it is, when the app has an icon in the Dock: so it is
/// on macOS 27.2. This one would take the keyboard, so it is taken away, and he goes by it.
fn guide(main: MainThreadMarker, feet: NSPoint) -> Retained<NSPanel> {
    let frame = NSRect { origin: feet, size: NSSize { width: 1.0, height: 1.0 } };
    let view = NSView::initWithFrame(NSView::alloc(main), frame);
    let guide = dress_as(NSPanel::alloc(main), NSWindowStyleMask::Borderless, frame, &view);
    guide.setIgnoresMouseEvents(true);
    guide
}

fn dress_as<P: ClassType + Message + AsRef<NSPanel>>(
    panel: Allocated<P>,
    style: NSWindowStyleMask,
    frame: NSRect,
    view: &NSView,
) -> Retained<P> {
    // SAFETY: the initializer of a window, called on the main thread, where it was allocated.
    let whole: Retained<P> = unsafe {
        msg_send![panel, initWithContentRect: frame, styleMask: style, backing: NSBackingStoreType::Buffered, defer: false]
    };
    let panel = (*whole).as_ref();
    // SAFETY: it is `Retained` that releases it.
    unsafe { panel.setReleasedWhenClosed(false) };
    panel.setLevel(NSFloatingWindowLevel);
    // On every desktop, and staying where he is while they change.
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle
            | NSWindowCollectionBehavior::FullScreenNone,
    );
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(false);
    // The app may be hidden, or behind others: that is when he is needed.
    panel.setHidesOnDeactivate(false);
    panel.setCanHide(false);
    panel.setExcludedFromWindowsMenu(true);
    panel.setAllowsToolTipsWhenApplicationIsInactive(true);
    panel.setAnimationBehavior(NSWindowAnimationBehavior::None);
    panel.setContentView(Some(view));
    whole
}

pub struct Stage {
    panel: Retained<NSPanel>,
    body: Retained<Body>,
    guide: Retained<NSPanel>,
    /// One program fills the screen, and he has given way.
    is_away: bool,
    pulse: Pulse,
    /// With one press on it he goes. Only while the pointer is near.
    cross: Option<Retained<Button>>,
    /// When he has to be drawn again by himself.
    frame: Option<Instant>,
    /// This macOS gives him the mouse also for the air around him, and then he has to look where the pointer is.
    glance: Option<Instant>,
}

impl Stage {
    pub fn new(main: MainThreadMarker, picture: Picture, feet: NSPoint, heard: Box<dyn Fn(Touch)>) -> Self {
        let body = Body::new(main, picture, heard);
        let (panel, guide) = (panel(main, square(feet), &body), guide(main, feet));
        let (pulse, cross, frame, glance) = (Pulse::default(), None, None, None);
        let mut stage = Self { panel, body, guide, is_away: false, pulse, cross, frame, glance };
        stage.draw();
        stage
    }

    /// In sight, without coming to the front as a window does.
    pub fn show(&self) {
        self.guide.orderFrontRegardless();
        self.panel.orderFrontRegardless();
    }

    pub fn stand(&self, feet: NSPoint) {
        self.panel.setFrameOrigin(square(feet).origin);
        self.guide.setFrameOrigin(feet);
    }

    /// He goes where one program fills the screen, and is back as soon as it does not. Gives whether that has just changed.
    pub fn gives_way(&mut self) -> bool {
        let is_filled = !self.guide.isOnActiveSpace();
        if self.is_away == is_filled {
            return false;
        }
        self.is_away = is_filled;
        match is_filled {
            true => self.panel.orderOut(None),
            false => self.panel.orderFrontRegardless(),
        }
        true
    }

    pub fn is_away(&self) -> bool {
        self.is_away
    }

    /// Where his feet are now, also while he is carried.
    pub fn feet(&self) -> NSPoint {
        let NSPoint { x, y } = self.panel.frame().origin;
        NSPoint { x: x + FEET.x, y: y + SIZE.height - FEET.y }
    }

    /// Asked of the mouse as well: a press whose end was never told would leave him in the hand for good.
    pub fn is_held(&self) -> bool {
        const LEFT: usize = 1;
        self.body.ivars().press.get().is_some() && NSEvent::pressedMouseButtons() & LEFT != 0
    }

    pub fn change(&mut self, change: impl FnOnce(&mut Picture)) {
        change(&mut self.body.ivars().picture.borrow_mut());
        self.draw();
        if let Some(cross) = &self.cross {
            cross.setFrame(self.shoulder(cross));
        }
    }

    /// The little cross over his shoulder, or none.
    pub fn wear(&mut self, cross: Option<Retained<Button>>) {
        if let Some(before) = self.cross.take() {
            before.removeFromSuperview();
        }
        if let Some(cross) = &cross {
            cross.setFrame(self.shoulder(cross));
            self.body.addSubview(cross);
        }
        self.cross = cross;
    }

    fn shoulder(&self, cross: &Button) -> NSRect {
        self.body.ivars().picture.borrow().shoulder(cross.frame().size)
    }

    fn draw(&mut self) {
        self.body.setNeedsDisplay(true);
        self.frame = self.body.ivars().picture.borrow().next(Instant::now());
    }

    /// Moves on, when it is time.
    pub fn turn(&mut self, now: Instant) {
        if self.frame.is_some_and(|due| due <= now) {
            self.draw();
        }
        if self.glance.is_some_and(|due| due <= now) {
            self.follow(now);
        }
    }

    /// When there is something to do in `turn`. Mostly never.
    pub fn next(&self) -> Option<Instant> {
        self.frame.into_iter().chain(self.glance).min()
    }

    /// How far he reaches over his feet.
    pub fn tall(&self) -> f64 {
        self.body.ivars().picture.borrow().tall()
    }

    pub fn looks_left(&self) -> bool {
        self.body.ivars().picture.borrow().looks_left
    }

    pub fn says(&self, words: String) {
        self.body.ivars().says.replace(words);
    }

    pub fn is_under_the_pointer(&self) -> bool {
        holds(self.panel.frame(), NSEvent::mouseLocation())
    }

    /// Whether the person can see him: not where a program fills the screen, and not on one that sleeps or is locked.
    pub fn is_in_sight(&self) -> bool {
        self.panel.isOnActiveSpace() && self.panel.occlusionState().contains(NSWindowOcclusionState::Visible)
    }

    /// Asks macOS who would get a press on him. A yes means that he has to be made anew.
    pub fn is_deaf(&mut self, main: MainThreadMarker, now: Instant) -> bool {
        /// What has changed a moment ago macOS may not have drawn yet, and it goes by what it has drawn.
        const FRESH: Duration = Duration::from_millis(600);
        if self.body.ivars().picture.borrow().since.elapsed() < FRESH {
            return false;
        }
        if self.glance.is_some() {
            self.panel.setIgnoresMouseEvents(false);
        }
        let Some([him, air]) = self.places_under(main) else { return false };
        let verdict = self.pulse.feel(him, air);
        if self.glance.is_some() || verdict == Verdict::Leaks {
            self.follow(now);
        }
        verdict == Verdict::Deaf
    }

    /// Who gets the mouse on him, and in the air around him.
    pub fn places_under(&self, main: MainThreadMarker) -> Option<[Under; 2]> {
        let cross = self.cross.as_ref().map(|cross| cross.frame());
        let places = self.body.ivars().picture.borrow().him_and_air(cross)?;
        let NSPoint { x, y } = self.panel.frame().origin;
        Some(<[_; 2]>::from(places).map(|at| {
            let on_the_screen = NSPoint { x: x + at.x, y: y + SIZE.height - at.y };
            world::under(on_the_screen, &self.panel, main)
        }))
    }

    /// Only where his air keeps the mouse from the windows behind: he takes it while the pointer is on him and lets go of it otherwise.
    fn follow(&mut self, now: Instant) {
        let (pointer, NSRect { origin, .. }) = (NSEvent::mouseLocation(), self.panel.frame());
        let place = NSPoint { x: pointer.x - origin.x, y: origin.y + SIZE.height - pointer.y };
        let is_on_him = self.is_held() || {
            let picture = self.body.ivars().picture.borrow();
            let cross = self.cross.as_ref().map(|cross| cross.frame());
            picture.is_at(place) || picture.letter().into_iter().chain(cross).any(|one| holds(one, place))
        };
        self.panel.setIgnoresMouseEvents(!is_on_him);
        let is_near = (place.x - FEET.x).hypot(place.y - FEET.y) < 4.0 * TALL;
        self.glance = Some(now + Duration::from_millis(if is_near { 60 } else { 400 }));
    }

    /// For a menu that opens on him.
    pub fn view(&self) -> *const std::ffi::c_void {
        Retained::as_ptr(&self.body).cast()
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        for panel in [&self.panel, &self.guide] {
            panel.orderOut(None);
            panel.close();
        }
    }
}

fn square(feet: NSPoint) -> NSRect {
    NSRect { origin: NSPoint { x: feet.x - FEET.x, y: feet.y - (SIZE.height - FEET.y) }, size: SIZE }
}
