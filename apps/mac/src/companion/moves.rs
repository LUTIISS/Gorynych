//! What moves on him. Everything here has the name of its keyframes in web/src/index.css and does the same: a turn or a step of
//! something flat. Only arithmetic.

use std::time::Duration;

/// What happens to a piece at one moment.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Step {
    pub right: f64,
    pub down: f64,
    /// The same two, in parts of the box around the piece.
    pub part: (f64, f64),
    /// In degrees, as the hands of a clock go.
    pub turn: f64,
    pub wide: f64,
    pub high: f64,
    /// How much of it is seen, up to 1.
    pub seen: f64,
}

pub const STILL: Step = Step { right: 0.0, down: 0.0, part: (0.0, 0.0), turn: 0.0, wide: 1.0, high: 1.0, seen: 1.0 };

/// How long it takes, for what is done once as soon as he stands there. Everything else goes on while words come.
pub fn once(name: &str) -> Option<Duration> {
    Some(Duration::from_millis(match name {
        "hand-over" => 420,
        "flare" => 1500,
        "puff" => 1800,
        _ => return None,
    }))
}

/// `since`: how long it moves already. Without that it stands still, and a spark that does not fly is not there.
pub fn step(name: &str, since: Option<Duration>) -> Step {
    let Some(since) = since.map(|since| since.as_secs_f64()) else {
        return if name == "spark" { Step { seen: 0.0, ..STILL } } else { STILL };
    };
    // How far it is, from 0 to 1: in this round, or on its only way.
    let round = |seconds: f64| since.rem_euclid(seconds) / seconds;
    let done = once(name).map_or(1.0, |whole| (since / whole.as_secs_f64()).min(1.0));
    match name {
        "forge" => Step { down: 2.5 * there_and_back(round(1.1)), ..STILL },
        "sway" => Step { turn: -9.0 * there_and_back(round(1.6)), ..STILL },
        "strike" => {
            // Down, a moment on the iron, and up again.
            let at = round(1.1);
            Step { turn: -26.0 + 42.0 * gently((at.min(1.0 - at) / 0.45).min(1.0)), ..STILL }
        }
        "spark" => {
            let at = round(1.1);
            Step { seen: ((at - 0.44) / 0.06).min((0.8 - at) / 0.1).clamp(0.0, 1.0), ..STILL }
        }
        "drift" => {
            let way = quickly(round(3.2));
            Step { part: (0.2 * way, -0.9 * way), ..as_large_as(0.4 * (1.0 - way)) }
        }
        "hand-over" => as_large_as(quickly(done)),
        "puff" if done < 0.18 => {
            let way = quickly(done / 0.18);
            Step { part: (0.0, -0.2 * way), ..as_large_as(way) }
        }
        "puff" => {
            let way = quickly((done - 0.18) / 0.82);
            Step { part: (0.3 * way, -0.2 - 1.7 * way), ..as_large_as(1.0 - way) }
        }
        "flare" => {
            let (wide, high) = flame(done);
            Step { wide, high, ..STILL }
        }
        _ => STILL,
    }
}

fn as_large_as(size: f64) -> Step {
    Step { wide: size, high: size, ..STILL }
}

/// Fire comes, flickers twice and goes.
fn flame(done: f64) -> (f64, f64) {
    const FULL: (f64, f64) = (1.0, 1.0);
    const LEAN: (f64, f64) = (0.82, 1.08);
    const WAY: [(f64, (f64, f64)); 7] =
        [(0.0, (0.0, 0.0)), (0.25, FULL), (0.35, LEAN), (0.45, FULL), (0.58, LEAN), (0.7, FULL), (1.0, (0.0, 0.0))];
    let next = WAY.iter().position(|(at, _)| *at > done).unwrap_or(WAY.len() - 1);
    let ((from, a), (to, b)) = (WAY[next - 1], WAY[next]);
    let way = gently((done - from) / (to - from));
    (a.0 + (b.0 - a.0) * way, a.1 + (b.1 - a.1) * way)
}

fn there_and_back(at: f64) -> f64 {
    gently(1.0 - (2.0 * at - 1.0).abs())
}

/// Slow at both ends, like `ease-in-out`.
fn gently(way: f64) -> f64 {
    way * way * (3.0 - 2.0 * way)
}

/// Quick at first, like `ease-out`.
fn quickly(way: f64) -> f64 {
    1.0 - (1.0 - way).powi(3)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(name: &str, seconds: f64) -> Step {
        step(name, Some(Duration::from_secs_f64(seconds)))
    }

    #[test]
    fn he_strikes_the_iron_again_and_again_and_the_sparks_fly_when_he_has_hit_it() {
        for round in [0.0, 1.1, 7.7] {
            assert!((at("strike", round).turn + 26.0).abs() < 0.01);
            assert!((at("strike", round + 0.55).turn - 16.0).abs() < 0.01);
            assert_eq!((at("spark", round + 0.3).seen, at("spark", round + 0.66).seen), (0.0, 1.0));
            assert!((at("forge", round + 0.55).down - 2.5).abs() < 0.01);
        }
    }

    #[test]
    fn whoever_does_not_work_stands_still_and_makes_no_sparks() {
        for name in ["forge", "strike", "sway", "drift", "something new"] {
            assert_eq!(step(name, None), STILL, "{name}");
        }
        assert_eq!(step("spark", None).seen, 0.0);
    }

    #[test]
    fn what_is_done_once_comes_to_its_end_and_stays_there() {
        let size = |name, seconds| at(name, seconds).wide;
        assert_eq!((size("hand-over", 0.0), size("hand-over", 0.42), size("hand-over", 60.0)), (0.0, 1.0, 1.0));
        for name in ["flare", "puff"] {
            let whole = once(name).unwrap().as_secs_f64();
            assert_eq!((size(name, 0.0), size(name, whole), size(name, 60.0)), (0.0, 0.0, 0.0), "{name}");
            assert!(size(name, whole * 0.2) > 0.7, "{name}");
        }
        assert!(at("puff", 1.5).part.1 < at("puff", 0.4).part.1, "the smoke goes up");
        assert_eq!(once("strike"), None);
    }

    #[test]
    fn nothing_jumps() {
        for name in ["forge", "strike", "spark", "sway", "hand-over", "puff", "flare"] {
            for place in 0..400 {
                let now = f64::from(place) / 100.0;
                let (one, next) = (at(name, now), at(name, now + 0.01));
                assert!((one.turn - next.turn).abs() < 3.5, "{name} at {now}");
                assert!((one.wide - next.wide).abs() < 0.12 && (one.down - next.down).abs() < 0.2, "{name} at {now}");
            }
        }
    }
}
