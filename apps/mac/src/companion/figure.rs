//! One picture of him, in a square of its own that counts to the right and downwards like the page. Who shows it is `stage.rs`.

use std::time::{Duration, Instant};

use objc2_core_foundation::{CGAffineTransform, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGColor, CGContext, CGPath};

use super::drawings::Piece;
use super::moves::{self, Step};

/// The part of the drawing that is seen, in its own measures. The page shows less of it and lets the rest hang over; here there is
/// nothing to hang over. As wide on either side of him, so that he can turn around.
const LEFT: f64 = -28.0;
const TOP: f64 = -20.0;
const RIGHT: f64 = 100.0;
const BOTTOM: f64 = 70.0;
/// Between his feet, and the line that they stand on. Whoever sits sinks a little below it.
const MIDDLE: f64 = 36.0;
const GROUND: f64 = 64.0;
/// Points of the screen for one measure of the drawing. He is twice as large as on the edge of the field.
const SCALE: f64 = 1.18;
/// The letter is small, and a press on it is easy to miss: so far around it he hears one as well, in points.
const AROUND: f64 = 9.0;
/// So little is not seen by anybody, but macOS gives the mouse to the window wherever there is anything at all.
const BREATH: f64 = 1.0 / 255.0;

/// The size of his square, in points.
pub const SIZE: CGSize = CGSize { width: (RIGHT - LEFT) * SCALE, height: (BOTTOM - TOP) * SCALE };
/// His feet in it.
pub const FEET: CGPoint = CGPoint { x: (MIDDLE - LEFT) * SCALE, y: (GROUND - TOP) * SCALE };
/// How far his body reaches to either side of his feet, and how far over them at most.
pub const HALF: f64 = 42.0 * SCALE;
pub const TALL: f64 = 66.0 * SCALE;

const EVERY: Duration = Duration::from_millis(80);
/// What is done once is over soon, and has to be smooth.
const QUICK: Duration = Duration::from_millis(33);

pub struct Picture {
    pub pieces: Vec<Piece>,
    pub night: bool,
    pub looks_left: bool,
    /// When he took this pose.
    pub since: Instant,
    /// Since when words come. Without that nothing of his work moves.
    pub busy: Option<Instant>,
    /// The person has asked macOS for less movement.
    pub still: bool,
    /// He brings a letter. What is handed over otherwise is only for the eyes.
    pub needed: bool,
}

impl Picture {
    pub fn draw(&self, context: &CGContext, now: Instant) {
        let on = Some(context);
        CGContext::save_g_state(on);
        CGContext::concat_ctm(on, self.around());
        for piece in &self.pieces {
            let (whole, seen) = self.placed(piece, now);
            if seen <= 0.0 {
                continue;
            }
            CGContext::save_g_state(on);
            CGContext::concat_ctm(on, whole);
            CGContext::set_alpha(on, if piece.is_pale { seen / 2.0 } else { seen });
            CGContext::set_fill_color_with_color(on, Some(&piece.ink[usize::from(self.night)]));
            CGContext::add_path(on, Some(&piece.way));
            CGContext::eo_fill_path(on);
            CGContext::restore_g_state(on);
        }
        CGContext::restore_g_state(on);
        if let Some(letter) = self.letter() {
            CGContext::set_fill_color_with_color(on, Some(&CGColor::new_srgb(0.5, 0.5, 0.5, BREATH)));
            CGContext::fill_rect(on, letter);
        }
    }

    /// Whether he is there, at this place of his square, and not only the air around him.
    pub fn is_at(&self, place: CGPoint) -> bool {
        self.standing().any(|(piece, whole)| covers(piece, whole, place))
    }
    /// Where he holds a letter, and enough around it for a finger that is in a hurry.
    pub fn letter(&self) -> Option<CGRect> {
        let letter = self.standing().filter(|(piece, _)| self.needed && name_of(piece) == "hand-over");
        letter.map(boxed).reduce(joined).map(|all| CGRect {
            origin: CGPoint { x: all.origin.x - AROUND, y: all.origin.y - AROUND },
            size: CGSize { width: all.size.width + 2.0 * AROUND, height: all.size.height + 2.0 * AROUND },
        })
    }

    /// How far he reaches over the line that he stands on.
    pub fn tall(&self) -> f64 {
        FEET.y - self.standing().map(boxed).reduce(joined).map_or(0.0, |all| all.origin.y)
    }

    /// Where something of this size stands at his back, over his shoulder. What he holds is in front of him, and whoever has a letter in
    /// each hand has it over his head.
    pub fn shoulder(&self, size: CGSize) -> CGRect {
        let all = self.standing().map(boxed).reduce(joined);
        let all = all.unwrap_or(CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size: SIZE });
        let back = if self.looks_left { all.origin.x + all.size.width - size.width } else { all.origin.x };
        let over = all.origin.y - size.height / 3.0;
        let place = |y: f64| {
            let (x, y) = (back.clamp(0.0, SIZE.width - size.width), y.clamp(0.0, SIZE.height - size.height));
            CGRect { origin: CGPoint { x: x.floor(), y: y.floor() }, size }
        };
        match self.letter().filter(|letter| meet(*letter, place(over))) {
            Some(letter) => place(letter.origin.y - size.height),
            None => place(over),
        }
    }

    /// Every piece that is there when nothing moves, and where it stands.
    fn standing(&self) -> impl Iterator<Item = (&Piece, CGAffineTransform)> {
        let is_there = |piece: &&Piece| moves::step(name_of(piece), None).seen > 0.0;
        self.pieces.iter().filter(is_there).map(|piece| {
            let whole = times(self.around(), times(piece.place, piece.inside));
            (piece, whole)
        })
    }

    /// A place that is surely him, whatever he does, and one that is surely only air. There macOS is asked who hears the mouse. `beside`:
    /// something else that hears it.
    pub fn him_and_air(&self, beside: Option<CGRect>) -> Option<(CGPoint, CGPoint)> {
        const STEP: f64 = 4.0;
        /// So far from an edge of him, and so far where all of him moves while he works.
        const SURE: f64 = 2.0;
        const MOVING: f64 = 5.0;
        // Everywhere around it: an eye is a hole with a lid across.
        let around = |at: CGPoint, sure: f64| {
            let steps = [-1.0, -0.5, 0.0, 0.5, 1.0];
            steps
                .into_iter()
                .flat_map(move |down| steps.map(move |right| CGPoint { x: at.x + right * sure, y: at.y + down * sure }))
        };
        // A hammer is there and gone again.
        let is_firm =
            |at: CGPoint| self.standing().any(|(piece, whole)| piece.moved.is_none() && covers(piece, whole, at));
        let others: Vec<CGRect> = self.letter().into_iter().chain(beside).collect();
        let is_other = |at: CGPoint| others.iter().any(|other| holds(*other, at));
        let (columns, rows) = ((SIZE.width / STEP) as u32, (SIZE.height / STEP) as u32);
        let all = || {
            (1..rows).flat_map(|row| {
                (1..columns).map(move |column| CGPoint { x: f64::from(column) * STEP, y: f64::from(row) * STEP })
            })
        };
        let him = all()
            .find(|at| around(*at, SURE).all(is_firm))
            .or_else(|| all().find(|at| around(*at, MOVING).all(|at| self.is_at(at))))?;
        let air = all().find(|at| around(*at, SURE).all(|at| !self.is_at(at) && !is_other(at)))?;
        Some((him, air))
    }

    /// When he has to be drawn again by himself. Mostly never.
    pub fn next(&self, now: Instant) -> Option<Instant> {
        if self.still {
            return None;
        }
        let once = self.pieces.iter().filter_map(|piece| moves::once(name_of(piece))).max();
        // One more after the end, so that the last picture is the one that stays.
        if once.is_some_and(|whole| now < self.since + whole + QUICK) {
            return Some(now + QUICK);
        }
        let has_work =
            || self.pieces.iter().any(|piece| piece.moved.is_some() && moves::once(name_of(piece)).is_none());
        self.busy.filter(|_| has_work()).map(|_| now + EVERY)
    }

    /// From the measures of the drawing to the points of the square.
    fn around(&self) -> CGAffineTransform {
        let scale = CGAffineTransform { a: SCALE, b: 0.0, c: 0.0, d: SCALE, tx: -LEFT * SCALE, ty: -TOP * SCALE };
        let turned = CGAffineTransform { a: -1.0, b: 0.0, c: 0.0, d: 1.0, tx: 2.0 * MIDDLE, ty: 0.0 };
        if self.looks_left { times(scale, turned) } else { scale }
    }

    /// Where a piece is at this moment, and how much of it is seen.
    fn placed(&self, piece: &Piece, now: Instant) -> (CGAffineTransform, f64) {
        let Some(own) = &piece.moved else { return (times(piece.place, piece.inside), 1.0) };
        let since = match moves::once(&own.name) {
            // Whoever wants no movement sees the end of it at once.
            Some(whole) if self.still => Some(whole),
            Some(_) => Some(now.saturating_duration_since(self.since)),
            None if self.still => None,
            None => self.busy.map(|begin| now.saturating_duration_since(begin)),
        };
        let step = moves::step(&own.name, since);
        let around = CGPath::path_bounding_box(Some(&piece.way));
        let corner = if own.by_box { around.origin } else { CGPoint { x: 0.0, y: 0.0 } };
        let about = CGPoint { x: corner.x + own.about.0, y: corner.y + own.about.1 };
        (times(times(piece.place, turned(step, about, around.size)), piece.inside), step.seen)
    }
}

fn name_of(piece: &Piece) -> &str {
    piece.moved.as_ref().map_or("", |own| &own.name)
}

/// A step around a point, as CSS puts them together: moved, then turned, then grown.
fn turned(step: Step, about: CGPoint, size: CGSize) -> CGAffineTransform {
    let (sin, cos) = step.turn.to_radians().sin_cos();
    let (right, down) = (step.right + step.part.0 * size.width, step.down + step.part.1 * size.height);
    let (a, b, c, d) = (cos * step.wide, sin * step.wide, -sin * step.high, cos * step.high);
    CGAffineTransform {
        a,
        b,
        c,
        d,
        tx: about.x + right - a * about.x - c * about.y,
        ty: about.y + down - b * about.x - d * about.y,
    }
}

/// `inner` first, and then `outer`.
fn times(outer: CGAffineTransform, inner: CGAffineTransform) -> CGAffineTransform {
    CGAffineTransform {
        a: outer.a * inner.a + outer.c * inner.b,
        b: outer.b * inner.a + outer.d * inner.b,
        c: outer.a * inner.c + outer.c * inner.d,
        d: outer.b * inner.c + outer.d * inner.d,
        tx: outer.a * inner.tx + outer.c * inner.ty + outer.tx,
        ty: outer.b * inner.tx + outer.d * inner.ty + outer.ty,
    }
}

fn covers(piece: &Piece, whole: CGAffineTransform, place: CGPoint) -> bool {
    // SAFETY: a transform may be missing.
    let holds = |at| unsafe { CGPath::contains_point(Some(&piece.way), std::ptr::null(), at, true) };
    before(whole, place).is_some_and(holds)
}

pub fn holds(CGRect { origin, size }: CGRect, CGPoint { x, y }: CGPoint) -> bool {
    (origin.x..origin.x + size.width).contains(&x) && (origin.y..origin.y + size.height).contains(&y)
}

/// Whether they have a place in common.
fn meet(one: CGRect, other: CGRect) -> bool {
    let along = one.origin.x < other.origin.x + other.size.width && other.origin.x < one.origin.x + one.size.width;
    along && one.origin.y < other.origin.y + other.size.height && other.origin.y < one.origin.y + one.size.height
}

/// Which point has come to this place. None, when everything has shrunk to a line there.
fn before(whole: CGAffineTransform, place: CGPoint) -> Option<CGPoint> {
    let CGAffineTransform { a, b, c, d, tx, ty } = whole;
    let (size, x, y) = (a * d - b * c, place.x - tx, place.y - ty);
    (size.abs() > 1e-9).then(|| CGPoint { x: (d * x - c * y) / size, y: (a * y - b * x) / size })
}

fn boxed((piece, whole): (&Piece, CGAffineTransform)) -> CGRect {
    applied(whole, CGPath::path_bounding_box(Some(&piece.way)))
}

/// The box around a box that was turned.
fn applied(whole: CGAffineTransform, CGRect { origin, size }: CGRect) -> CGRect {
    let corners =
        [(0.0, 0.0), (size.width, 0.0), (0.0, size.height), (size.width, size.height)].map(|(right, down)| {
            let (x, y) = (origin.x + right, origin.y + down);
            CGPoint { x: whole.a * x + whole.c * y + whole.tx, y: whole.b * x + whole.d * y + whole.ty }
        });
    let one = |at: CGPoint| CGRect { origin: at, size: CGSize { width: 0.0, height: 0.0 } };
    corners.into_iter().map(one).reduce(joined).unwrap_or_else(|| one(origin))
}

/// The box around two.
fn joined(one: CGRect, other: CGRect) -> CGRect {
    let (left, top) = (one.origin.x.min(other.origin.x), one.origin.y.min(other.origin.y));
    let right = (one.origin.x + one.size.width).max(other.origin.x + other.size.width);
    let bottom = (one.origin.y + one.size.height).max(other.origin.y + other.size.height);
    CGRect { origin: CGPoint { x: left, y: top }, size: CGSize { width: right - left, height: bottom - top } }
}

#[cfg(test)]
pub mod tests {
    use objc2_core_foundation::CFRetained;
    use objc2_core_graphics::{
        CGBitmapContextCreate, CGBitmapContextGetData, CGColorSpace, CGImageAlphaInfo, kCGColorSpaceSRGB,
    };

    use super::super::drawings::Drawn;
    use super::super::drawings::tests::everybody;
    use super::*;

    pub const WIDE: usize = 152;
    pub const HIGH: usize = 107;

    pub fn picture(pieces: Vec<Piece>, busy: bool) -> Picture {
        let since = Instant::now();
        Picture {
            pieces,
            night: false,
            looks_left: false,
            since,
            busy: busy.then_some(since),
            still: false,
            needed: false,
        }
    }

    /// A sheet that counts downwards, as the view does. Four bytes for a pixel: red, green, blue, and how much there is.
    pub fn sheet(wide: usize, high: usize) -> CFRetained<CGContext> {
        // SAFETY: macOS finds the room for the pixels by itself.
        let sheet = unsafe {
            let space = CGColorSpace::with_name(Some(kCGColorSpaceSRGB)).unwrap();
            CGBitmapContextCreate(
                std::ptr::null_mut(),
                wide,
                high,
                8,
                wide * 4,
                Some(&space),
                CGImageAlphaInfo::PremultipliedLast.0,
            )
        };
        let sheet = sheet.unwrap();
        CGContext::translate_ctm(Some(&sheet), 0.0, high as f64);
        CGContext::scale_ctm(Some(&sheet), 1.0, -1.0);
        sheet
    }

    pub fn pixels(sheet: &CGContext, wide: usize, high: usize) -> &[u8] {
        // SAFETY: the sheet keeps its pixels as long as it lives, and nobody draws meanwhile.
        unsafe { std::slice::from_raw_parts(CGBitmapContextGetData(Some(sheet)).cast(), wide * high * 4) }
    }

    fn drawn(picture: &Picture, after: Duration) -> Vec<u8> {
        let sheet = sheet(WIDE, HIGH);
        picture.draw(&sheet, picture.since + after);
        pixels(&sheet, WIDE, HIGH).to_vec()
    }

    fn how_much(pixels: &[u8], x: usize, y: usize) -> u8 {
        pixels[(y * WIDE + x) * 4 + 3]
    }

    /// Every pose that anybody has, and every one of them also turned around.
    fn all_pictures() -> impl Iterator<Item = (String, Picture)> {
        everybody().into_iter().flat_map(|who| {
            let poses = who.poses();
            poses.into_iter().flat_map(move |pose| {
                [false, true].map(|looks_left| {
                    let needed = pose.starts_with("needed");
                    let own = Picture { looks_left, needed, ..picture(who.pose(&[&pose]), true) };
                    (format!("{} {pose} {looks_left}", who.who), own)
                })
            })
        })
    }

    #[test]
    fn his_square_is_large_enough_for_everything_that_he_does() {
        assert_eq!((SIZE.width.ceil() as usize, SIZE.height.ceil() as usize), (WIDE, HIGH));
        for (name, picture) in all_pictures() {
            for after in [0, 300, 600, 900] {
                let pixels = drawn(&picture, Duration::from_millis(after));
                let is_there = |x: usize, y: usize| how_much(&pixels, x, y) > 8;
                assert!(!(0..WIDE).any(|x| is_there(x, 0)), "{name}: over his head");
                assert!(!(0..HIGH).any(|y| is_there(0, y) || is_there(WIDE - 1, y)), "{name}: at the side");
                assert!(
                    pixels.chunks(4).filter(|pixel| pixel[3] > 200).count() > 200,
                    "{name}: hardly anything is there"
                );
            }
        }
    }

    #[test]
    fn nothing_is_drawn_again_while_nothing_moves() {
        let cat = Drawn::read("cat").unwrap();
        for (pose, busy, moves) in
            [("rests", true, false), ("works", true, true), ("works", false, false), ("sleeps", true, false)]
        {
            let picture = picture(cat.pose(&[pose]), busy);
            let later = picture.since + Duration::from_secs(5);
            assert_eq!(picture.next(later).is_some(), moves, "{pose}");
            assert_eq!(
                Picture { still: true, ..picture }.next(later),
                None,
                "{pose}, and the person wants no movement"
            );
        }
        let letter = picture(cat.pose(&["needed"]), false);
        assert!(letter.next(letter.since).is_some(), "he hands it over");
        assert_eq!(letter.next(letter.since + Duration::from_secs(1)), None);
    }

    #[test]
    fn who_wants_no_movement_sees_the_letter_at_once_and_no_sparks() {
        let gorynych = Drawn::read("gorynych").unwrap();
        let still = |pose: &str| Picture { still: true, ..picture(gorynych.pose(&[pose]), true) };
        let letter = still("needed - waits -");
        assert_eq!(drawn(&letter, Duration::ZERO), drawn(&letter, Duration::from_secs(9)));
        let smith = still("works - works -");
        assert_eq!(drawn(&smith, Duration::ZERO), drawn(&smith, Duration::from_millis(660)));
        let moving = picture(gorynych.pose(&["works - works -"]), true);
        assert_ne!(drawn(&moving, Duration::ZERO), drawn(&moving, Duration::from_millis(660)));
    }

    #[test]
    fn the_mouse_finds_him_where_he_is_seen_and_goes_through_where_he_is_not() {
        for (name, mut picture) in all_pictures().filter(|(name, _)| name.contains("rests") || name.contains("needed"))
        {
            picture.still = true;
            let pixels = drawn(&picture, Duration::ZERO);
            for (x, y) in (0..WIDE).step_by(7).flat_map(|x| (0..HIGH).step_by(7).map(move |y| (x, y))) {
                let place = CGPoint { x: x as f64 + 0.5, y: y as f64 + 0.5 };
                match how_much(&pixels, x, y) {
                    255 => assert!(picture.is_at(place), "{name}: he is at {x} {y}"),
                    0 => assert!(!picture.is_at(place), "{name}: he is not at {x} {y}"),
                    // On an edge.
                    _ => {}
                }
            }
        }
    }

    #[test]
    fn the_letter_is_easy_to_hit_and_whoever_has_none_has_no_place_for_it() {
        for (name, picture) in all_pictures() {
            let letter = picture.letter();
            // Gorynych has a picture for whoever needs somebody, and in this one it is not said who.
            let is_bare = name.starts_with("gorynych needed ") && !name.contains("waits");
            assert_eq!(letter.is_some(), name.contains("needed") && !is_bare, "{name}");
            let Some(CGRect { origin, size }) = letter else { continue };
            assert!(size.width >= 28.0 && size.height >= 24.0, "{name}: {size:?}");
            // The mouse is given to him over the whole of it, though nobody sees that.
            let pixels = drawn(&Picture { still: true, ..picture }, Duration::ZERO);
            let corner = (origin.x + 1.5, origin.y + 1.5);
            if corner.0 > 0.0 && corner.1 > 0.0 {
                assert!(how_much(&pixels, corner.0 as usize, corner.1 as usize) >= 1, "{name}");
            }
        }
    }

    #[test]
    fn whoever_wants_him_gone_does_not_hit_his_letter() {
        let size = CGSize { width: 20.0, height: 20.0 };
        for (name, picture) in all_pictures() {
            let cross @ CGRect { origin: CGPoint { x, y }, .. } = picture.shoulder(size);
            assert!(x >= 0.0 && y >= 0.0 && x + 20.0 <= SIZE.width && y + 20.0 <= SIZE.height, "{name}: {x} {y}");
            let is_on_it = picture.letter().is_some_and(|letter| meet(letter, cross));
            assert!(!is_on_it, "{name}: the letter {:?} and the cross at {x} {y}", picture.letter());
        }
    }

    #[test]
    fn everybody_has_a_place_that_is_surely_him_and_one_that_is_surely_air() {
        for (name, picture) in all_pictures() {
            let beside = picture.shoulder(CGSize { width: 20.0, height: 20.0 });
            let (him, air) = picture.him_and_air(Some(beside)).unwrap_or_else(|| panic!("{name}"));
            assert!(picture.is_at(him) && !picture.is_at(air) && !holds(beside, air), "{name}");
            // Also in the middle of whatever he does. Otherwise he would pass for deaf with every stroke of his hammer.
            for after in (400..3600).step_by(200) {
                let pixels = drawn(&picture, Duration::from_millis(after));
                let [on_him, in_the_air] = [him, air].map(|at| how_much(&pixels, at.x as usize, at.y as usize));
                // Some of him is pale, and macOS hears the mouse on that as well.
                assert!(
                    on_him > 100 && in_the_air == 0,
                    "{name}, {after} ms: {on_him} at {him:?}, {in_the_air} in the air"
                );
            }
        }
    }

    #[test]
    fn macos_is_not_asked_about_a_hammer_that_is_gone_the_next_moment() {
        let smith = || Drawn::read("gorynych").unwrap().pose(&["works - works -"]).into_iter().enumerate();
        let bottom = |piece: Piece| {
            let alone = picture(vec![piece], true);
            let all = alone.standing().map(boxed).next().unwrap();
            all.origin.y + all.size.height
        };
        // Of everything that stands still only the lowest is left, so the hammer is much easier to find.
        let firm = smith().filter(|(_, piece)| piece.moved.is_none()).map(|(at, piece)| (at, bottom(piece)));
        let (lowest, _) = firm.max_by(|one, other| one.1.total_cmp(&other.1)).unwrap();
        let left = smith().filter(|(at, piece)| piece.moved.is_some() || *at == lowest);
        let (him, _) = picture(left.map(|(_, piece)| piece).collect(), true).him_and_air(None).unwrap();
        let ground = picture(smith().filter(|(at, _)| *at == lowest).map(|(_, piece)| piece).collect(), true);
        assert!(ground.is_at(him), "{him:?}");
    }

    #[test]
    fn he_can_turn_around() {
        let bear = || Drawn::read("bear").unwrap().pose(&["rests"]);
        let right = drawn(&picture(bear(), false), Duration::ZERO);
        let left = drawn(&Picture { looks_left: true, ..picture(bear(), false) }, Duration::ZERO);
        assert_ne!(right, left);
        let there = |pixels: &[u8]| (0..WIDE).filter(|x| how_much(pixels, *x, 70) > 200).collect::<Vec<_>>();
        let mirrored: Vec<usize> =
            there(&right).into_iter().map(|x| 2 * FEET.x.round() as usize - 1 - x).rev().collect();
        let close = |a: &[usize], b: &[usize]| a.len().abs_diff(b.len()) <= 3;
        assert!(close(&mirrored, &there(&left)), "{mirrored:?} {:?}", there(&left));
    }
}
