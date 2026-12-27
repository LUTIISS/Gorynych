//! Where he stands: on the Dock, until somebody puts him somewhere else, and then wherever he was left on each display. Only
//! arithmetic, in the measures of macOS: to the right and upwards, over all displays.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use gorynych_core::note;
use objc2_foundation::{NSPoint, NSRect, NSSize};
use serde::{Deserialize, Serialize};

use super::figure::{HALF, TALL};

#[derive(Clone, PartialEq, Debug)]
pub struct Display {
    /// Who made it, which kind and which one: the number that macOS gives it changes with every plug.
    pub name: String,
    pub whole: NSRect,
    /// Without the menu bar and the Dock.
    pub free: NSRect,
}

/// Measured from what stays where it is when the resolution changes or the Dock grows.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Spot {
    /// From the right edge of the display, or from the left one, whichever is nearer.
    right: bool,
    off: f64,
    /// Over the ground.
    up: f64,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
struct Kept {
    /// Where he was put down last. When that display is gone he stands on the Dock, and when it is back he is there again.
    on: Option<String>,
    spots: BTreeMap<String, Spot>,
}

pub struct Places {
    file: PathBuf,
    kept: Kept,
}

impl Places {
    /// A file that cannot be read is no reason not to stand somewhere.
    pub fn open(data: &Path) -> Self {
        let file = data.join("companion.json");
        let read = std::fs::read(&file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Self { file, kept: read.unwrap_or_default() }
    }

    /// Where his feet are, and on which display. Only without any display he is nowhere.
    pub fn feet<'a>(&self, all: &'a [Display], dock: Option<NSRect>) -> Option<(NSPoint, &'a Display)> {
        let last = self.kept.on.as_ref().and_then(|on| all.iter().find(|display| display.name == *on));
        let has_dock = |display: &&Display| dock.map_or(is_cut_below(display), |dock| has(display.whole, middle(dock)));
        let display = last.or_else(|| all.iter().find(has_dock)).or(all.first())?;
        let at = match self.kept.spots.get(&display.name) {
            Some(Spot { right, off, up }) => {
                let x = if *right { end(display.whole).x - off } else { display.whole.origin.x + off };
                NSPoint { x, y: ground(display, dock, x) + up }
            }
            None => usual(display, dock),
        };
        Some((within(at, display, dock), display))
    }

    /// He was put down there. Whoever lets go of him near the ground wants him to stand on it. `top`: the upper edge of a Dock that has only come out
    /// for a moment. When it hides again he goes down with it.
    pub fn put_down(&mut self, feet: NSPoint, all: &[Display], dock: Option<NSRect>, top: Option<f64>) {
        const NEAR: f64 = 16.0;
        // Between two displays, or half outside: the nearest one.
        let far = |display: &Display| {
            let near = within(feet, display, dock);
            (near.x - feet.x).hypot(near.y - feet.y)
        };
        let Some(display) = all.iter().min_by(|a, b| far(a).total_cmp(&far(b))) else { return };
        let NSPoint { x, y } = within(feet, display, dock);
        let up = y - ground(display, dock, x);
        let (left, right) = (x - display.whole.origin.x, end(display.whole).x - x);
        let stands = up < NEAR || top.is_some_and(|top| y < top + NEAR);
        let spot =
            Spot { right: right < left, off: left.min(right).round(), up: if stands { 0.0 } else { up.round() } };
        self.kept.on = Some(display.name.clone());
        self.kept.spots.insert(display.name.clone(), spot);
        // Beside it first: a Mac that loses its power in the middle must not leave half a file.
        let fresh = self.file.with_extension("new");
        let written = serde_json::to_vec_pretty(&self.kept).map_err(std::io::Error::other);
        if let Err(problem) =
            written.and_then(|bytes| std::fs::write(&fresh, bytes)).and_then(|()| std::fs::rename(&fresh, &self.file))
        {
            note!("the place of the companion was not kept: {problem}");
        }
    }
}

/// At the right end of the Dock. Where there is none at the lower edge, in the corner.
fn usual(display: &Display, dock: Option<NSRect>) -> NSPoint {
    const FROM_THE_EDGE: f64 = 24.0;
    let x = match dock {
        Some(dock) if lies_below(display, dock) => end(dock).x - HALF,
        // It is there, and nobody knows how wide. No Dock ends so near to the middle.
        None if is_cut_below(display) => middle(display.whole).x + HALF,
        _ => end(display.free).x - FROM_THE_EDGE - HALF,
    };
    NSPoint { x, y: ground(display, dock, x) }
}

/// The upper edge of the Dock, or beside it the lower edge of the display.
fn ground(display: &Display, dock: Option<NSRect>, x: f64) -> f64 {
    let is_beside = dock.is_some_and(|dock| lies_below(display, dock) && (x < dock.origin.x || x > end(dock).x));
    if is_beside { display.whole.origin.y } else { display.free.origin.y }
}

/// The Dock lies at the lower edge of this display, and not at a side of it or on another one.
fn lies_below(display: &Display, dock: NSRect) -> bool {
    has(display.whole, middle(dock)) && dock.size.width > dock.size.height && is_cut_below(display)
}

fn is_cut_below(display: &Display) -> bool {
    display.free.origin.y > display.whole.origin.y
}

/// All of him in sight, and not under the Dock.
fn within(feet: NSPoint, display: &Display, dock: Option<NSRect>) -> NSPoint {
    let (from, to) = (display.whole.origin.x + HALF, end(display.whole).x - HALF);
    let mut x = feet.x.clamp(from, to.max(from));
    // Behind the end of the Dock only half of him would be seen. He steps aside, and where there is no room for that he stands on it.
    if let Some(dock) = dock.filter(|dock| lies_below(display, *dock) && feet.y < display.free.origin.y) {
        let (left, right) = (dock.origin.x, end(dock).x);
        if x > right {
            x = if right + HALF <= to { x.max(right + HALF) } else { right };
        } else if x < left {
            x = if left - HALF >= from { x.min(left - HALF) } else { left };
        }
    }
    let ground = ground(display, dock, x);
    NSPoint { x, y: feet.y.clamp(ground, (end(display.free).y - TALL).max(ground)) }
}

/// On a Dock that has come out in front of him. `top`: its upper edge.
pub fn over(feet: NSPoint, top: Option<f64>) -> NSPoint {
    NSPoint { y: top.map_or(feet.y, |top| feet.y.max(top)), ..feet }
}

/// Where something of this size stands beside him: over his head, and at his side where there is no room for it. All of it in sight.
/// `tall`: how far he reaches over his feet at this moment.
pub fn beside(feet: NSPoint, tall: f64, size: NSSize, free: NSRect) -> NSRect {
    const GAP: f64 = 6.0;
    const EDGE: f64 = 8.0;
    let over = feet.y + tall + GAP;
    let is_room = over + size.height <= end(free).y - EDGE;
    let on_the_left = feet.x - free.origin.x > end(free).x - feet.x;
    let (x, y) = match (is_room, on_the_left) {
        (true, _) => (feet.x - size.width / 2.0, over),
        (_, true) => (feet.x - HALF - GAP - size.width, feet.y),
        _ => (feet.x + HALF + GAP, feet.y),
    };
    let between = |at: f64, from: f64, to: f64| at.clamp(from + EDGE, (to - EDGE).max(from + EDGE));
    let origin = NSPoint {
        x: between(x, free.origin.x, end(free).x - size.width).round(),
        y: between(y, free.origin.y, end(free).y - size.height).round(),
    };
    NSRect { origin, size }
}

/// Then he looks to the left, or he would turn his back to everything.
pub fn is_right_of_the_middle(feet: NSPoint, display: &Display) -> bool {
    feet.x > middle(display.whole).x
}

fn middle(NSRect { origin, size }: NSRect) -> NSPoint {
    NSPoint { x: origin.x + size.width / 2.0, y: origin.y + size.height / 2.0 }
}

/// The upper right corner.
fn end(NSRect { origin, size }: NSRect) -> NSPoint {
    NSPoint { x: origin.x + size.width, y: origin.y + size.height }
}

pub fn has(rect: NSRect, NSPoint { x, y }: NSPoint) -> bool {
    let end = end(rect);
    (rect.origin.x..end.x).contains(&x) && (rect.origin.y..end.y).contains(&y)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> NSRect {
        NSRect { origin: NSPoint { x, y }, size: NSSize { width, height } }
    }

    fn at(x: f64, y: f64) -> NSPoint {
        NSPoint { x, y }
    }

    /// A MacBook with its Dock.
    fn book() -> Display {
        Display { name: "book".into(), whole: rect(0.0, 0.0, 1512.0, 982.0), free: rect(0.0, 70.0, 1512.0, 880.0) }
    }

    /// A larger one to the left of it, without a Dock.
    fn large() -> Display {
        Display {
            name: "large".into(),
            whole: rect(-2560.0, 0.0, 2560.0, 1440.0),
            free: rect(-2560.0, 0.0, 2560.0, 1410.0),
        }
    }

    const DOCK: Option<NSRect> =
        Some(NSRect { origin: NSPoint { x: 356.0, y: 0.0 }, size: NSSize { width: 800.0, height: 70.0 } });

    fn places() -> (tempfile::TempDir, Places) {
        let dir = tempfile::tempdir().unwrap();
        let places = Places::open(dir.path());
        (dir, places)
    }

    fn stands(places: &Places, all: &[Display], dock: Option<NSRect>) -> (NSPoint, String) {
        let (feet, on) = places.feet(all, dock).unwrap();
        (feet, on.name.clone())
    }

    #[test]
    fn at_first_he_stands_at_the_right_end_of_the_dock_on_the_display_that_has_it() {
        let (_dir, places) = places();
        let usual = (at(1156.0 - HALF, 70.0), "book".to_owned());
        assert_eq!(stands(&places, &[book()], DOCK), usual);
        assert_eq!(
            stands(&places, &[large(), book()], DOCK),
            usual,
            "there is one of him, and he is where the Dock is"
        );
        assert_eq!(places.feet(&[], DOCK), None);
        // Without a Dock at the lower edge he is in the corner.
        let hidden = Display { free: rect(0.0, 0.0, 1512.0, 950.0), ..book() };
        assert_eq!(stands(&places, &[hidden], None).0, at(1512.0 - 24.0 - HALF, 0.0));
        // macOS does not say any more where its Dock ends: somewhere on it.
        assert_eq!(stands(&places, &[large(), book()], None), (at(756.0 + HALF, 70.0), "book".into()));
        let at_the_side = Display { free: rect(0.0, 0.0, 1440.0, 950.0), ..book() };
        let standing = Some(rect(1442.0, 100.0, 70.0, 780.0));
        assert_eq!(stands(&places, &[at_the_side], standing).0, at(1440.0 - 24.0 - HALF, 0.0));
    }

    #[test]
    fn where_he_was_put_he_stays_on_every_display_by_itself() {
        let (dir, mut places) = places();
        let all = [book(), large()];
        places.put_down(at(200.0, 500.0), &all, DOCK, None);
        assert_eq!(stands(&places, &all, DOCK), (at(200.0, 500.0), "book".into()));
        places.put_down(at(-300.0, 40.0), &all, DOCK, None);
        assert_eq!(stands(&places, &all, DOCK), (at(-300.0, 40.0), "large".into()));
        // It is taken away, and comes back.
        assert_eq!(stands(&places, &[book()], DOCK), (at(200.0, 500.0), "book".into()));
        assert_eq!(stands(&places, &all, DOCK), (at(-300.0, 40.0), "large".into()));
        // After a restart as well.
        assert_eq!(stands(&Places::open(dir.path()), &all, DOCK), (at(-300.0, 40.0), "large".into()));
    }

    #[test]
    fn another_resolution_and_a_larger_dock_leave_him_at_his_edge_and_on_his_feet() {
        let (_dir, mut places) = places();
        places.put_down(at(1100.0, 71.0), &[book()], DOCK, None);
        let grown = Display { free: rect(0.0, 110.0, 1512.0, 840.0), ..book() };
        assert_eq!(stands(&places, &[grown], DOCK).0, at(1100.0, 110.0));
        let small = Display { whole: rect(0.0, 0.0, 1280.0, 800.0), free: rect(0.0, 70.0, 1280.0, 700.0), ..book() };
        assert_eq!(stands(&places, &[small], Some(rect(240.0, 0.0, 800.0, 70.0))).0, at(868.0, 70.0));
    }

    #[test]
    fn let_go_near_the_ground_he_stands_on_it_and_beside_the_dock_on_the_edge_of_the_display() {
        let (_dir, mut places) = places();
        for (dropped, stood) in [
            ((900.0, 84.0), (900.0, 70.0)),
            ((900.0, 20.0), (900.0, 70.0)),
            ((900.0, 90.0), (900.0, 90.0)),
            ((1400.0, 12.0), (1400.0, 0.0)),
            ((1400.0, -30.0), (1400.0, 0.0)),
            ((5.0, 400.0), (HALF.round(), 400.0)),
            ((900.0, 2000.0), (900.0, (950.0 - TALL).round())),
        ] {
            places.put_down(at(dropped.0, dropped.1), &[book()], DOCK, None);
            let (feet, _) = stands(&places, &[book()], DOCK);
            assert!((feet.x - stood.0).abs() <= 1.0 && (feet.y - stood.1).abs() <= 1.0, "{dropped:?}: {feet:?}");
        }
    }

    #[test]
    fn beside_the_dock_all_of_him_is_seen_also_when_it_grows() {
        let (_dir, mut places) = places();
        let is_beside = |feet: NSPoint, end: f64| feet.y == 0.0 && (feet.x - end - HALF).abs() < 1.0;
        places.put_down(at(1170.0, 0.0), &[book()], DOCK, None);
        assert!(is_beside(stands(&places, &[book()], DOCK).0, 1156.0));
        let grown = |width: f64| Some(rect(756.0 - width / 2.0, 0.0, width, 70.0));
        assert!(is_beside(stands(&places, &[book()], grown(840.0)).0, 1176.0));
        assert_eq!(stands(&places, &[book()], grown(1100.0)).0.y, 70.0, "it has reached him, and he is on it");
        // Up to the edge of the display: there is no place beside it any more.
        places.put_down(at(1500.0, 0.0), &[book()], DOCK, None);
        assert_eq!(stands(&places, &[book()], grown(1400.0)).0, at(1456.0, 70.0));
        places.put_down(at(10.0, 0.0), &[book()], DOCK, None);
        assert_eq!(stands(&places, &[book()], grown(1400.0)).0, at(56.0, 70.0));
    }

    #[test]
    fn on_a_dock_that_only_comes_for_a_moment_he_is_over_it_and_goes_down_with_it() {
        let (_dir, mut places) = places();
        let hides = Display { free: rect(0.0, 0.0, 1512.0, 950.0), ..book() };
        // Let go while it is out: on it, behind it, and high above it.
        for (dropped, stays) in [(70.0, 0.0), (30.0, 0.0), (300.0, 300.0)] {
            places.put_down(at(700.0, dropped), std::slice::from_ref(&hides), None, Some(63.0));
            assert_eq!(stands(&places, std::slice::from_ref(&hides), None).0, at(700.0, stays), "{dropped}");
        }
        assert_eq!(over(at(700.0, 0.0), Some(63.0)), at(700.0, 63.0));
        assert_eq!(over(at(700.0, 300.0), Some(63.0)), at(700.0, 300.0));
        assert_eq!(over(at(700.0, 0.0), None), at(700.0, 0.0));
    }

    #[test]
    fn a_file_that_is_broken_or_foreign_puts_him_on_the_dock() {
        let dir = tempfile::tempdir().unwrap();
        for words in ["", "{", "[1]", r#"{"spots":{"book":{"right":1}}}"#] {
            std::fs::write(dir.path().join("companion.json"), words).unwrap();
            assert_eq!(stands(&Places::open(dir.path()), &[book()], DOCK).0, at(1156.0 - HALF, 70.0), "{words}");
        }
    }

    #[test]
    fn what_he_says_stands_over_his_head_and_never_outside() {
        let (free, size) = (book().free, NSSize { width: 300.0, height: 120.0 });
        let over = beside(at(700.0, 70.0), TALL, size, free);
        assert_eq!((over.origin.x, over.origin.y), (550.0, (70.0 + TALL + 6.0).round()));
        assert_eq!(beside(at(700.0, 70.0), 40.0, size, free).origin.y, 116.0, "nearer to whoever is small");
        for x in [0.0, 60.0, 755.0, 1460.0, 1512.0] {
            for y in [70.0, 400.0, 800.0, 950.0] {
                let NSRect { origin, size } = beside(at(x, y), TALL, size, free);
                assert!(origin.x >= 8.0 && origin.x + size.width <= 1504.0, "{x} {y}: {origin:?}");
                assert!(origin.y >= 78.0 && origin.y + size.height <= 942.0, "{x} {y}: {origin:?}");
                let is_over_him = origin.x < x + HALF
                    && origin.x + size.width > x - HALF
                    && origin.y < y + TALL
                    && origin.y + size.height > y;
                assert!(!is_over_him || !(HALF..=1512.0 - HALF).contains(&x) || y > 900.0, "{x} {y}: {origin:?}");
            }
        }
    }
}
