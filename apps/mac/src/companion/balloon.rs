//! What he says: one line, what it is about, and what one can press. It stands beside him in a window like his, drawn in the colours
//! of the page, and goes by itself.

use std::cell::Cell;
use std::rc::Rc;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{AnyThread as _, DefinedClass as _, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAttributedStringNSExtendedStringDrawing as _, NSBezierPath, NSColor, NSEvent, NSFont, NSFontAttributeName,
    NSFontWeight, NSFontWeightMedium, NSFontWeightRegular, NSFontWeightSemibold, NSForegroundColorAttributeName,
    NSLineBreakMode, NSMutableParagraphStyle, NSPanel, NSParagraphStyleAttributeName, NSStringDrawingOptions, NSView,
    NSWindowAnimationBehavior, NSWritingDirection,
};
use objc2_core_foundation::CFRetained;
use objc2_core_graphics::CGColor;
use objc2_foundation::{NSAttributedString, NSDictionary, NSPoint, NSRect, NSSize, NSString};

use gorynych_core::word;
use gorynych_server::companion::{Below, Key};

use super::figure::holds;
use super::stage::{hear_the_pointer, panel};
use super::{place, world};

/// Everything in a balloon, in the words of the person.
#[derive(Clone, PartialEq, Debug)]
pub struct Words {
    /// The chat.
    pub title: String,
    /// Who it is and what they want.
    pub who: String,
    pub below: Option<Below>,
    pub keys: Vec<(Key, &'static str)>,
    /// Somebody waits, so the first key calls. What has ended is only told.
    pub calls: bool,
}

/// What the person does with it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Said {
    /// Beside the keys as well: that opens the chat.
    Pressed(Key),
    Near(bool),
}

/// Colours of the page, by their names there.
pub type Color<'a> = &'a dyn Fn(&str) -> CFRetained<CGColor>;

/// Around the balloon there is some air: the little cross lies half outside, as with the notices of macOS.
const AIR: f64 = 8.0;
const CROSS: f64 = 20.0;
const ALL_OF_THE_CROSS: NSRect =
    NSRect { origin: NSPoint { x: 0.0, y: 0.0 }, size: NSSize { width: CROSS, height: CROSS } };
const SIDE: f64 = 14.0;
const UP: f64 = 11.0;
const LINE: f64 = 18.0;
const ROUND: f64 = 16.0;
/// Not wider, however long the name of the chat is.
const WIDEST: f64 = 380.0;
const NARROWEST: f64 = 180.0;
/// So much is seen of a command, a question or a problem. What is longer is read in the chat.
const TALLEST: f64 = 105.0;
/// More letters than this never fit, and nobody measures a whole script.
const MOST: usize = 1_200;
/// Inside of the box with the command.
const BOX: (f64, f64) = (10.0, 7.0);
const KEY: f64 = 28.0;
const GAP: f64 = 6.0;

/// Where everything stands in it, from the upper left corner of its window.
#[derive(Debug, PartialEq)]
struct Layout {
    window: NSSize,
    balloon: NSRect,
    title: NSRect,
    who: NSRect,
    below: NSRect,
    note: NSRect,
    keys: Vec<NSRect>,
}

/// `note`: how wide the word is that not all of it is here, and `keys`, how wide each of them.
fn layout(title: f64, who: f64, below: Option<NSSize>, note: Option<f64>, keys: &[f64]) -> Layout {
    let row = keys.iter().sum::<f64>() + GAP * (keys.len().max(1) - 1) as f64;
    let below_width = below.map_or(0.0, |below| below.width + 2.0 * BOX.0);
    let inside = (title + who).max(row).max(below_width).max(note.unwrap_or(0.0)).clamp(NARROWEST, WIDEST);
    let rect =
        |x: f64, y: f64, width: f64, height: f64| NSRect { origin: NSPoint { x, y }, size: NSSize { width, height } };
    // A long name gives way: who it is and what they want has to be read whole.
    let title = title.min((inside - who).max(0.0));
    let (left, top) = (AIR + SIDE, AIR + UP);
    let mut y = top + LINE;
    let below = below.map_or(rect(left, y, 0.0, 0.0), |below| {
        let one = rect(left, y + GAP, inside, below.height + 2.0 * BOX.1);
        y += GAP + one.size.height;
        one
    });
    let note = note.map_or(rect(left, y, 0.0, 0.0), |_| {
        let one = rect(left, y + GAP, inside, LINE);
        y += GAP + LINE;
        one
    });
    let mut x = left;
    let keys: Vec<NSRect> = keys
        .iter()
        .map(|width| {
            let one = rect(x, y + GAP + 3.0, *width, KEY);
            x += width + GAP;
            one
        })
        .collect();
    if !keys.is_empty() {
        y += GAP + 3.0 + KEY;
    }
    let balloon = rect(AIR, AIR, inside + 2.0 * SIDE, y + UP - AIR);
    Layout {
        window: NSSize { width: balloon.size.width + 2.0 * AIR, height: balloon.size.height + 2.0 * AIR },
        balloon,
        title: rect(left, top, title, LINE),
        who: rect(left + title, top, inside - title, LINE),
        below,
        note,
        keys,
    }
}

/// Words as macOS draws them.
struct Text {
    whole: Retained<NSAttributedString>,
    lines: NSStringDrawingOptions,
}

impl Text {
    fn new(words: &str, font: &NSFont, color: &CGColor, breaks: NSLineBreakMode) -> Self {
        let style = NSMutableParagraphStyle::new();
        style.setLineBreakMode(breaks);
        if breaks == NSLineBreakMode::ByCharWrapping {
            // A command begins at the left, whatever letters are in it.
            style.setBaseWritingDirection(NSWritingDirection::LeftToRight);
        }
        let color = NSColor::colorWithCGColor(color).unwrap_or_else(NSColor::labelColor);
        // SAFETY: names that the system gives, each with what is documented for it.
        let whole = unsafe {
            let names = [NSFontAttributeName, NSForegroundColorAttributeName, NSParagraphStyleAttributeName];
            let looks: [&AnyObject; 3] = [font.as_ref(), color.as_ref(), style.as_ref()];
            NSAttributedString::initWithString_attributes(
                NSAttributedString::alloc(),
                &NSString::from_str(words),
                Some(&NSDictionary::from_slices(&names, &looks)),
            )
        };
        let line = NSStringDrawingOptions::UsesLineFragmentOrigin | NSStringDrawingOptions::TruncatesLastVisibleLine;
        Self { whole, lines: line }
    }

    /// How much room it needs when it may not be wider than that.
    fn size(&self, widest: f64) -> NSSize {
        self.size_in(NSSize { width: widest, height: 10_000.0 })
    }

    /// How much of a room it takes. What does not fit ends with an ellipsis, and mostly some way before the end of its line.
    fn size_in(&self, room: NSSize) -> NSSize {
        let NSSize { width, height } = self.whole.boundingRectWithSize_options_context(room, self.lines, None).size;
        NSSize { width: width.ceil(), height: height.ceil() }
    }

    /// In the middle of its height.
    fn draw(&self, NSRect { origin, size }: NSRect) {
        let high = self.size(size.width).height.min(size.height);
        let place = NSPoint { x: origin.x, y: origin.y + ((size.height - high) / 2.0).floor() };
        self.whole.drawWithRect_options_context(
            NSRect { origin: place, size: NSSize { height: high, ..size } },
            self.lines,
            None,
        );
    }
}

fn font(size: f64, weight: NSFontWeight) -> Retained<NSFont> {
    NSFont::systemFontOfSize_weight(size, weight)
}

fn fill(rect: NSRect, round: f64, color: &CGColor) {
    if let Some(color) = NSColor::colorWithCGColor(color) {
        color.setFill();
        NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(rect, round, round).fill();
    }
}

fn inset(NSRect { origin, size }: NSRect, by: f64) -> NSRect {
    NSRect {
        origin: NSPoint { x: origin.x + by, y: origin.y + by },
        size: NSSize { width: size.width - 2.0 * by, height: size.height - 2.0 * by },
    }
}

/// One key.
pub struct Own {
    key: Key,
    label: Text,
    name: &'static str,
    /// Its ground, and that under the pointer.
    grounds: [CFRetained<CGColor>; 2],
    edge: Option<CFRetained<CGColor>>,
    is_under: Cell<bool>,
    is_down: Cell<bool>,
    born: Instant,
    said: Rc<dyn Fn(Said)>,
}

impl Own {
    /// Another balloon may come up under the finger that was meant for the one before it, and a yes would go to something else.
    fn is_too_early(&self) -> bool {
        self.born.elapsed() < Duration::from_millis(400)
    }

    fn draw(&self, all: NSRect) {
        let round = if self.key == Key::Hush { CROSS / 2.0 } else { 8.0 };
        let ground = &self.grounds[usize::from(self.is_under.get() || self.is_down.get())];
        match &self.edge {
            Some(edge) => {
                fill(all, round, edge);
                fill(inset(all, 1.0), round - 1.0, ground);
            }
            None => fill(all, round, ground),
        }
        let width = self.label.size(all.size.width).width;
        let x = all.origin.x + ((all.size.width - width) / 2.0).round();
        self.label.draw(NSRect { origin: NSPoint { x, ..all.origin }, size: NSSize { width, ..all.size } });
    }
}

define_class!(
    // SAFETY: a view has no demands on its subclasses that are not kept here, and there is no `Drop`.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "GorynychKey"]
    #[ivars = Own]
    pub struct Button;

    /// The names and the shapes of all of these are those of macOS.
    impl Button {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(drawRect:))]
        fn draw(&self, _: NSRect) {
            self.ivars().draw(self.bounds());
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn hears_the_first_press(&self, _: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(mouseDown:))]
        fn pressed(&self, _: &NSEvent) {
            self.ivars().is_down.set(!self.ivars().is_too_early());
            self.setNeedsDisplay(true);
        }

        #[unsafe(method(mouseUp:))]
        fn let_go(&self, event: &NSEvent) {
            let was_down = self.ivars().is_down.replace(false);
            self.setNeedsDisplay(true);
            // Whoever thinks better of it lets go somewhere else.
            let place = self.convertPoint_fromView(event.locationInWindow(), None);
            if was_down && self.mouse_inRect(place, self.bounds()) {
                (self.ivars().said)(Said::Pressed(self.ivars().key));
            }
        }

        #[unsafe(method(mouseEntered:))]
        fn came_near(&self, _: &NSEvent) {
            self.ivars().is_under.set(true);
            self.setNeedsDisplay(true);
        }

        #[unsafe(method(mouseExited:))]
        fn went_away(&self, _: &NSEvent) {
            self.ivars().is_under.set(false);
            self.setNeedsDisplay(true);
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
            NSString::from_str(self.ivars().name)
        }

        #[unsafe(method(accessibilityPerformPress))]
        fn press(&self) -> bool {
            (self.ivars().said)(Said::Pressed(self.ivars().key));
            true
        }
    }
);

/// Everything but the keys.
struct Inside {
    layout: Layout,
    title: Text,
    who: Text,
    below: Option<Text>,
    note: Option<Text>,
    ground: CFRetained<CGColor>,
    edge: CFRetained<CGColor>,
    sunken: CFRetained<CGColor>,
    /// For those who listen to the screen.
    whole: String,
    said: Rc<dyn Fn(Said)>,
}

impl Inside {
    fn draw(&self) {
        let all = self.layout.balloon;
        fill(all, ROUND, &self.edge);
        fill(inset(all, 1.0), ROUND - 1.0, &self.ground);
        self.title.draw(self.layout.title);
        self.who.draw(self.layout.who);
        if let Some(below) = &self.below {
            fill(self.layout.below, 8.0, &self.sunken);
            let NSRect { origin, size } = self.layout.below;
            below.draw(NSRect {
                origin: NSPoint { x: origin.x + BOX.0, y: origin.y + BOX.1 },
                size: NSSize { width: size.width - 2.0 * BOX.0, height: size.height - 2.0 * BOX.1 },
            });
        }
        if let Some(note) = &self.note {
            note.draw(self.layout.note);
        }
    }
}

define_class!(
    // SAFETY: a view has no demands on its subclasses that are not kept here, and there is no `Drop`.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "GorynychBalloon"]
    #[ivars = Inside]
    struct Ground;

    /// The names and the shapes of all of these are those of macOS.
    impl Ground {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(drawRect:))]
        fn draw(&self, _: NSRect) {
            self.ivars().draw();
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn hears_the_first_press(&self, _: Option<&NSEvent>) -> bool {
            true
        }

        /// Without this it is not told that the button was let go.
        #[unsafe(method(mouseDown:))]
        fn pressed(&self, _: &NSEvent) {}

        #[unsafe(method(mouseUp:))]
        fn let_go(&self, _: &NSEvent) {
            (self.ivars().said)(Said::Pressed(Key::Open));
        }

        #[unsafe(method(mouseEntered:))]
        fn came_near(&self, _: &NSEvent) {
            (self.ivars().said)(Said::Near(true));
        }

        #[unsafe(method(mouseExited:))]
        fn went_away(&self, _: &NSEvent) {
            (self.ivars().said)(Said::Near(false));
        }

        #[unsafe(method(isAccessibilityElement))]
        fn is_something(&self) -> bool {
            true
        }

        #[unsafe(method_id(accessibilityRole))]
        fn role(&self) -> Retained<NSString> {
            NSString::from_str("AXGroup")
        }

        #[unsafe(method_id(accessibilityLabel))]
        fn name(&self) -> Retained<NSString> {
            NSString::from_str(&self.ivars().whole)
        }
    }
);

pub struct Balloon {
    panel: Retained<NSPanel>,
    /// Only while the pointer is near.
    cross: Retained<Button>,
    size: NSSize,
}

impl Balloon {
    pub fn new(main: MainThreadMarker, words: &Words, color: Color, said: Rc<dyn Fn(Said)>) -> Self {
        let (view, cross, size) = drawn(main, words, color, &said);
        let panel = panel(main, NSRect { origin: NSPoint { x: 0.0, y: 0.0 }, size }, &view);
        panel.setHasShadow(true);
        // Comes and goes softly, and at once for whoever wants no movement.
        if !world::wants_no_movement() {
            panel.setAnimationBehavior(NSWindowAnimationBehavior::UtilityWindow);
        }
        Self { panel, cross, size }
    }

    /// The pointer is on it or on him.
    pub fn is_near(&self, near: bool) {
        self.cross.setHidden(!near);
    }

    pub fn is_under_the_pointer(&self) -> bool {
        holds(self.panel.frame(), NSEvent::mouseLocation())
    }

    /// `free`: the part of the display that he may use.
    pub fn stand(&self, feet: NSPoint, tall: f64, free: NSRect) {
        self.panel.setFrameOrigin(place::beside(feet, tall, self.size, free).origin);
        self.panel.orderFrontRegardless();
    }
}

impl Drop for Balloon {
    fn drop(&mut self) {
        self.panel.orderOut(None);
        self.panel.close();
    }
}

/// The balloon and its keys, each with its place, before there is a view of any of them.
fn parts(words: &Words, color: Color, said: &Rc<dyn Fn(Said)>) -> (Inside, Vec<Own>) {
    // SAFETY: numbers that the system gives.
    let (usual, medium, semibold) = unsafe { (NSFontWeightRegular, NSFontWeightMedium, NSFontWeightSemibold) };
    let (ink, soft) = (color("foreground"), color("soft-foreground"));
    let line = NSLineBreakMode::ByTruncatingTail;
    let title = Text::new(&words.title, &font(13.0, semibold), &ink, line);
    let who = if words.who.is_empty() { String::new() } else { format!(": {}", words.who) };
    let who = Text::new(&who, &font(13.0, usual), &soft, line);
    let below = words.below.as_ref().map(|below| match below {
        // Between words a command would break at a hyphen as well, and then nobody knows where a word of it ends.
        Below::Whole(_) => {
            let mono = NSFont::monospacedSystemFontOfSize_weight(12.0, usual);
            Text::new(beginning(below), &mono, &ink, NSLineBreakMode::ByCharWrapping)
        }
        Below::Words(_) => Text::new(beginning(below), &font(12.5, usual), &ink, NSLineBreakMode::ByWordWrapping),
    });
    let whole = below.as_ref().map(|below| below.size(WIDEST - 2.0 * BOX.0));
    let room = whole.map(|whole| NSSize { height: whole.height.min(TALLEST), ..whole });
    let is_cut =
        whole != room || words.below.as_ref().is_some_and(|below| beginning(below).len() < letters(below).len());
    let note = is_cut.then(|| Text::new(not_all(), &font(12.0, usual), &soft, line));
    let offered = offered(&words.keys, is_cut);
    let one = |key: Key, name: &'static str, ink: &str, grounds: [&str; 2], edge: Option<&str>| Own {
        key,
        label: Text::new(name, &font(13.0, medium), &color(ink), line),
        name,
        grounds: grounds.map(color),
        edge: edge.map(color),
        is_under: Cell::new(false),
        is_down: Cell::new(false),
        born: Instant::now(),
        said: said.clone(),
    };
    let keys = offered.iter().enumerate().map(|(at, (key, name))| match (key, at) {
        (_, 0) if words.calls => one(*key, name, "primary-foreground", ["primary", "primary-hover"], None),
        (Key::Deny, _) | (_, 0) => one(*key, name, "foreground", ["raised", "sunken"], Some("border")),
        _ => one(*key, name, "foreground", ["card", "raised"], None),
    });
    let keys: Vec<Own> = keys.collect();
    let widths: Vec<f64> = keys.iter().map(|key| key.label.size(WIDEST).width + 24.0).collect();
    let wide = note.as_ref().map(|note| note.size(WIDEST).width);
    let mut layout = layout(title.size(WIDEST).width, who.size(WIDEST).width, room, wide, &widths);
    // Nobody leaves a gap before a colon.
    layout.who.origin.x = layout.title.origin.x + title.size_in(layout.title.size).width.min(layout.title.size.width);
    let (ground, edge, sunken) = (color("card"), color("border"), color("sunken"));
    let whole = in_words(words, is_cut);
    (Inside { layout, title, who, below, note, ground, edge, sunken, whole, said: said.clone() }, keys)
}

/// Nobody says yes to what cannot be read to its end. A no does not need all of it.
fn offered(keys: &[(Key, &'static str)], is_cut: bool) -> Vec<(Key, &'static str)> {
    let mut keys: Vec<_> = keys.iter().copied().filter(|(key, _)| !is_cut || *key != Key::Allow).collect();
    // What is meant to be pressed first is a yes or the way to the chat, and never a no.
    keys.sort_by_key(|(key, _)| (*key != Key::Allow) as u8 + (*key == Key::Deny && is_cut) as u8);
    keys
}

fn not_all() -> &'static str {
    word!("Здесь не всё. Целиком видно в чате", "This is not all of it. The chat shows the whole")
}

/// For those who listen to the screen.
fn in_words(words: &Words, is_cut: bool) -> String {
    let first = if words.who.is_empty() { words.title.clone() } else { format!("{}: {}", words.title, words.who) };
    let below = words.below.as_ref().map(|below| beginning(below).to_owned());
    let all = [Some(first), below, is_cut.then(|| not_all().to_owned())];
    all.into_iter().flatten().collect::<Vec<_>>().join(". ")
}

fn letters(below: &Below) -> &str {
    let (Below::Whole(all) | Below::Words(all)) = below;
    all
}

fn beginning(below: &Below) -> &str {
    let all = letters(below);
    all.char_indices().nth(MOST).map_or(all, |(end, _)| &all[..end])
}

/// The little cross alone, for whoever is to be sent away with one press. `name`: what it does.
pub fn cross(main: MainThreadMarker, name: &'static str, color: Color, said: Rc<dyn Fn(Said)>) -> Retained<Button> {
    let cross = button(main, ALL_OF_THE_CROSS, key_of_the_cross(name, color, said));
    cross.setToolTip(Some(&NSString::from_str(name)));
    cross
}

fn key_of_the_cross(name: &'static str, color: Color, said: Rc<dyn Fn(Said)>) -> Own {
    // SAFETY: a number that the system gives.
    let medium = unsafe { NSFontWeightMedium };
    Own {
        key: Key::Hush,
        label: Text::new("×", &font(13.0, medium), &color("soft-foreground"), NSLineBreakMode::ByTruncatingTail),
        name,
        grounds: [color("raised"), color("sunken")],
        edge: Some(color("border")),
        is_under: Cell::new(false),
        is_down: Cell::new(false),
        born: Instant::now(),
        said,
    }
}

fn button(main: MainThreadMarker, place: NSRect, own: Own) -> Retained<Button> {
    let button = Button::alloc(main).set_ivars(own);
    // SAFETY: the initializer of a view.
    let button: Retained<Button> = unsafe { msg_send![super(button), initWithFrame: place] };
    hear_the_pointer(&button);
    button
}

/// The view of it, its cross, and how large it has to be.
fn drawn(
    main: MainThreadMarker,
    words: &Words,
    color: Color,
    said: &Rc<dyn Fn(Said)>,
) -> (Retained<Ground>, Retained<Button>, NSSize) {
    let (inside, keys) = parts(words, color, said);
    let (size, places) = (inside.layout.window, inside.layout.keys.clone());
    let origin = NSPoint { x: 0.0, y: 0.0 };
    let ground = Ground::alloc(main).set_ivars(inside);
    // SAFETY: the initializer of a view.
    let ground: Retained<Ground> = unsafe { msg_send![super(ground), initWithFrame: NSRect { origin, size }] };
    hear_the_pointer(&ground);
    for (place, key) in places.into_iter().zip(keys) {
        ground.addSubview(&button(main, place, key));
    }
    let cross = cross(main, word!("Закрыть", "Close"), color, said.clone());
    cross.setHidden(true);
    ground.addSubview(&cross);
    (ground, cross, size)
}

/// How large it is, and what draws it, for whoever only wants to see it (`look.rs`).
#[cfg(test)]
pub fn on_a_sheet(words: &Words, color: Color, near: bool) -> (NSSize, impl Fn()) {
    let said: Rc<dyn Fn(Said)> = Rc::new(|_| {});
    let (inside, keys) = parts(words, color, &said);
    let cross = near.then(|| key_of_the_cross("", color, said));
    (inside.layout.window, move || {
        inside.draw();
        inside.layout.keys.iter().zip(&keys).for_each(|(place, key)| key.draw(*place));
        cross.iter().for_each(|cross| cross.draw(ALL_OF_THE_CROSS));
    })
}

/// The little cross that he wears himself, at the upper left corner of what is drawn.
#[cfg(test)]
pub fn cross_on_a_sheet(color: Color) -> (NSSize, impl Fn()) {
    let cross = key_of_the_cross("", color, Rc::new(|_| {}));
    (ALL_OF_THE_CROSS.size, move || cross.draw(ALL_OF_THE_CROSS))
}

#[cfg(test)]
mod tests {
    use objc2_app_kit::NSGraphicsContext;

    use super::super::figure::tests::{pixels, sheet};
    use super::*;

    fn size(width: f64, height: f64) -> NSSize {
        NSSize { width, height }
    }

    #[test]
    fn a_short_word_makes_a_small_balloon_and_a_long_name_gives_way_to_what_is_wanted() {
        let small = layout(40.0, 60.0, None, None, &[70.0, 60.0]);
        assert_eq!(small.balloon.size.width, NARROWEST + 2.0 * SIDE);
        let long = layout(900.0, 150.0, None, None, &[70.0]);
        assert_eq!(long.balloon.size.width, WIDEST + 2.0 * SIDE);
        assert_eq!((long.title.size.width, long.who.size.width), (WIDEST - 150.0, 150.0));
        assert_eq!(long.who.origin.x, long.title.origin.x + long.title.size.width, "nothing lies over the other");
    }

    #[test]
    fn everything_in_it_has_its_own_place() {
        let all = layout(120.0, 160.0, Some(size(300.0, 45.0)), Some(200.0), &[90.0, 80.0, 70.0]);
        assert!(all.below.origin.y >= all.title.origin.y + LINE);
        assert!(all.note.origin.y >= all.below.origin.y + all.below.size.height);
        assert_eq!(all.below.size.height, 45.0 + 2.0 * BOX.1);
        for pair in all.keys.windows(2) {
            assert!(pair[1].origin.x >= pair[0].origin.x + pair[0].size.width + GAP);
        }
        let last = all.keys.last().unwrap();
        assert!(last.origin.x + last.size.width <= all.balloon.origin.x + all.balloon.size.width - SIDE);
        assert!(last.origin.y >= all.note.origin.y + LINE);
        assert_eq!(all.window.height, last.origin.y + KEY + UP + AIR);
        let bare = layout(120.0, 160.0, None, None, &[]);
        assert_eq!(bare.balloon.size.height, 2.0 * UP + LINE);
    }

    fn balloon(below: Below) -> (Inside, Vec<Key>) {
        let words = Words {
            title: "Сайт".into(),
            who: "Codex просит разрешения".into(),
            below: Some(below),
            keys: vec![(Key::Allow, "Разрешить"), (Key::Deny, "Отказать"), (Key::Open, "Открыть")],
            calls: true,
        };
        seen(&words)
    }

    fn seen(words: &Words) -> (Inside, Vec<Key>) {
        let said: Rc<dyn Fn(Said)> = Rc::new(|_| {});
        let (inside, keys) = parts(words, &|_| CGColor::new_srgb(0.0, 0.0, 0.0, 1.0), &said);
        (inside, keys.iter().map(|key| key.key).collect())
    }

    #[test]
    fn a_yes_is_there_only_as_long_as_every_letter_of_the_command_is_seen_and_what_is_missing_is_told() {
        use Key::{Allow, Deny, Open};
        let lines = |many| (1..=many).map(|line| format!("echo {line}")).collect::<Vec<_>>().join("\n");
        for (whole, is_whole) in [
            ("git push".to_owned(), true),
            (lines(7), true),
            (lines(8), false),
            // As one line it is short. What follows the gap would be a surprise.
            (format!("ls{}; rm -rf x", " ".repeat(600)), false),
            (format!("ls{}rm -rf x", "\n".repeat(20)), false),
            ("x".repeat(90_000), false),
            // All of these stand over one and the same letter.
            (format!("ls{}; rm -rf x", "\u{301}".repeat(2 * MOST)), false),
        ] {
            let (inside, keys) = balloon(Below::Whole(whole.clone()));
            let expected = if is_whole { vec![Allow, Deny, Open] } else { vec![Open, Deny] };
            assert_eq!(keys, expected, "{whole:.40}");
            assert_eq!((inside.note.is_none(), !inside.whole.contains(not_all())), (is_whole, is_whole), "{whole:.40}");
            assert!(inside.layout.below.size.height <= TALLEST + 2.0 * BOX.1);
        }
    }

    /// Where the last letter ends that is seen there.
    fn end_of(text: &Text, place: NSRect) -> f64 {
        let (wide, high) = (500, 60);
        let sheet = sheet(wide, high);
        let own = NSGraphicsContext::graphicsContextWithCGContext_flipped(&sheet, true);
        NSGraphicsContext::setCurrentContext(Some(&own));
        text.draw(place);
        NSGraphicsContext::setCurrentContext(None);
        let pixels = pixels(&sheet, wide, high);
        let is_there = |x: &usize| (0..high).any(|y| pixels[(y * wide + x) * 4 + 3] > 40);
        (0..wide).rev().find(is_there).unwrap() as f64 + 1.0
    }

    #[test]
    fn what_is_wanted_begins_right_behind_the_name_also_when_that_was_cut() {
        for title in ["Сайт", "Порядок лимитов в списке аккаунтов и подписок на главном экране"]
        {
            let who = "Codex просит разрешения".to_owned();
            let words = Words { title: title.into(), who, below: None, keys: Vec::new(), calls: true };
            let (inside, _) = seen(&words);
            let gap = inside.layout.who.origin.x - end_of(&inside.title, inside.layout.title);
            assert!((0.0..3.0).contains(&gap), "{title}: {gap} between them");
        }
    }

    #[test]
    fn whoever_listens_hears_all_that_is_seen() {
        let (inside, _) = balloon(Below::Words("Какой цвет?".into()));
        assert_eq!(inside.whole, "Сайт: Codex просит разрешения. Какой цвет?");
    }
}
