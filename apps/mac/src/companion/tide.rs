//! A Dock that hides itself. It comes out when the pointer touches the edge of the display, and then it lies in front of whoever stands there. macOS
//! does not say when it comes nor how high it is, only whose window would get a press at a place. So it is felt for from where he stands
//! (`top_of_the_dock` in `world.rs`), and he rides up and down on it. Nothing is looked for while the pointer is somewhere else.

use std::cell::Cell;
use std::ptr::NonNull;
use std::rc::Rc;
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_app_kit::{NSEvent, NSEventMask};
use objc2_foundation::{NSPoint, NSRect};

use super::stage::Touch;

/// So long it takes at most until it has come out.
const HOPE: Duration = Duration::from_millis(1500);
/// As smooth as it moves itself.
const WHILE_IT_MOVES: Duration = Duration::from_millis(16);
const UNTIL_IT_COMES: Duration = Duration::from_millis(40);
const WHILE_IT_IS_OUT: Duration = Duration::from_millis(120);

#[derive(Default)]
pub struct Tide {
    ears: Option<Ears>,
    /// The pointer has touched the edge, and until then it may come.
    hope: Option<Instant>,
    next: Option<Instant>,
    /// Its upper edge, for as long as it lies there.
    top: Option<f64>,
    moves: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Step {
    /// It is on its way, and he with it.
    Moves,
    /// It was, and has come to rest.
    Rests,
    Nothing,
}

impl Tide {
    /// `display`: at whose lower edge he stands. Without one there is nothing that could come.
    pub fn watch(&mut self, display: Option<NSRect>, heard: &Rc<dyn Fn(Touch)>) {
        let Some(display) = display else { return *self = Self::default() };
        if self.ears.as_ref().is_none_or(|ears| ears.display != display) {
            self.ears = Some(Ears::new(display, heard.clone()));
        }
        // It may have been called with the keys.
        self.next = self.next.or(Some(Instant::now()));
    }

    pub fn touched(&mut self, now: Instant) {
        self.hope = Some(now + HOPE);
        self.next = Some(self.next.map_or(now, |next| next.min(now)));
    }

    pub fn next(&self) -> Option<Instant> {
        self.next
    }

    pub fn top(&self) -> Option<f64> {
        self.top
    }

    /// What was felt just now.
    pub fn feels(&mut self, top: Option<f64>, now: Instant) -> Step {
        let moves = std::mem::replace(&mut self.top, top) != top;
        let moved = std::mem::replace(&mut self.moves, moves);
        self.hope.take_if(|hope| top.is_some() || *hope <= now);
        self.next = match (moves, top, self.hope) {
            (true, ..) => Some(now + WHILE_IT_MOVES),
            (_, Some(_), _) => Some(now + WHILE_IT_IS_OUT),
            (_, None, Some(_)) => Some(now + UNTIL_IT_COMES),
            _ => None,
        };
        match (moves, moved) {
            (true, _) => Step::Moves,
            (_, true) => Step::Rests,
            _ => Step::Nothing,
        }
    }
}

/// Hears of every move of the pointer, in this app and in all others. macOS asks nobody for that.
struct Ears {
    display: NSRect,
    tokens: Vec<Retained<AnyObject>>,
}

impl Ears {
    fn new(display: NSRect, heard: Rc<dyn Fn(Touch)>) -> Self {
        /// Whoever moves along the edge does not say it again with every step.
        const AGAIN: Duration = Duration::from_millis(300);
        let said = Cell::new(None::<Instant>);
        let moved = Rc::new(move || {
            if is_at_the_edge(NSEvent::mouseLocation(), display) && said.get().is_none_or(|at| at.elapsed() > AGAIN) {
                said.set(Some(Instant::now()));
                heard(Touch::Edge);
            }
        });
        let what = NSEventMask::MouseMoved | NSEventMask::LeftMouseDragged;
        let elsewhere = {
            let moved = moved.clone();
            RcBlock::new(move |_: NonNull<NSEvent>| moved())
        };
        let here = RcBlock::new(move |event: NonNull<NSEvent>| {
            moved();
            event.as_ptr()
        });
        // SAFETY: the block hands on the event it was given.
        let here = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(what, &here) };
        let elsewhere = NSEvent::addGlobalMonitorForEventsMatchingMask_handler(what, &elsewhere);
        Self { display, tokens: here.into_iter().chain(elsewhere).collect() }
    }
}

impl Drop for Ears {
    fn drop(&mut self) {
        for token in &self.tokens {
            // SAFETY: macOS has given it for this.
            unsafe { NSEvent::removeMonitor(token) };
        }
    }
}

fn is_at_the_edge(pointer: NSPoint, display: NSRect) -> bool {
    let across = pointer.x - display.origin.x;
    (0.0..=display.size.width).contains(&across) && pointer.y <= display.origin.y + 2.0
}

#[cfg(test)]
mod tests {
    use objc2_foundation::NSSize;

    use super::*;

    #[test]
    fn he_rides_on_a_dock_that_comes_out_and_nobody_looks_for_it_otherwise() {
        let begun = Instant::now();
        let mut tide = Tide::default();
        assert_eq!(tide.next(), None);
        tide.touched(begun);
        assert_eq!(tide.next(), Some(begun));
        // It has not come yet.
        assert_eq!(tide.feels(None, begun), Step::Nothing);
        assert_eq!(tide.next(), Some(begun + UNTIL_IT_COMES));
        for top in [21.0, 48.0, 63.0] {
            assert_eq!(tide.feels(Some(top), begun), Step::Moves);
            assert_eq!((tide.top(), tide.next()), (Some(top), Some(begun + WHILE_IT_MOVES)));
        }
        assert_eq!(tide.feels(Some(63.0), begun), Step::Rests);
        assert_eq!(tide.feels(Some(63.0), begun), Step::Nothing);
        assert_eq!(tide.next(), Some(begun + WHILE_IT_IS_OUT), "however long the pointer stays on it");
        // It goes, and with that everything is quiet again.
        assert_eq!([(); 3].map(|()| tide.feels(None, begun)), [Step::Moves, Step::Rests, Step::Nothing]);
        assert_eq!((tide.top(), tide.next()), (None, None));
    }

    #[test]
    fn a_pointer_that_only_passes_the_edge_is_forgotten() {
        let begun = Instant::now();
        let mut tide = Tide::default();
        tide.touched(begun);
        assert_eq!(tide.feels(None, begun + HOPE), Step::Nothing);
        assert_eq!(tide.next(), None);
    }

    #[test]
    fn the_edge_is_the_lowest_row_of_his_display_and_not_of_another_one() {
        let display =
            NSRect { origin: NSPoint { x: -1512.0, y: 200.0 }, size: NSSize { width: 1512.0, height: 982.0 } };
        let is_there = |x, y| is_at_the_edge(NSPoint { x, y }, display);
        assert!(is_there(-700.0, 200.0) && is_there(-1512.0, 201.0));
        assert!(!is_there(-700.0, 204.0) && !is_there(300.0, 200.0));
    }
}
