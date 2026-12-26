//! What the companions look like. The page draws them (web/src/companion), and its `flat.test.ts` writes their outlines down in
//! `drawings.json`, so nobody has to draw anybody twice. Here they are only read.

use std::collections::HashMap;

use anyhow::{Context as _, Result, bail, ensure};
use gorynych_core::language::{self, Language};
use objc2_core_foundation::{CFRetained, CGAffineTransform};
use objc2_core_graphics::{CGColor, CGMutablePath};
use serde::Deserialize;

const ALL: &str = include_str!("drawings.json");

/// By day and by night, or in Russian and in English.
type Both<T> = [T; 2];

#[derive(Deserialize)]
struct Book {
    /// Every outline once. A piece says which one it is.
    ways: Vec<String>,
    places: Vec<[f64; 6]>,
    inks: Vec<(String, Both<String>)>,
    /// In Russian and in English, in the order of the page.
    names: Vec<(String, Both<String>)>,
    /// The palettes of the page, for what he says.
    looks: HashMap<String, HashMap<String, Both<String>>>,
    figures: HashMap<String, HashMap<String, Vec<Written>>>,
}

#[derive(Deserialize)]
struct Written {
    way: usize,
    ink: usize,
    #[serde(default)]
    pale: bool,
    place: usize,
    #[serde(rename = "move")]
    moved: Option<Move>,
    inside: Option<usize>,
}

/// How a piece moves, as its styles say it on the page. `moves.rs` does it.
#[derive(Clone, PartialEq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Move {
    pub name: String,
    /// What it turns and grows about.
    pub about: (f64, f64),
    /// That is measured from the corner of the box around the piece.
    #[serde(default)]
    pub by_box: bool,
}

/// One flat shape.
pub struct Piece {
    pub way: CFRetained<CGMutablePath>,
    pub ink: Both<CFRetained<CGColor>>,
    pub is_pale: bool,
    /// Where it stands, around what moves and inside of it.
    pub place: CGAffineTransform,
    pub moved: Option<Move>,
    pub inside: CGAffineTransform,
}

/// One companion, and what is written on the page in its own colours.
pub struct Drawn {
    book: Book,
    pub who: String,
}

impl Drawn {
    /// Nobody, when this version of the app does not know him.
    pub fn read(who: &str) -> Option<Self> {
        let mut book: Book =
            serde_json::from_str(ALL).inspect_err(|problem| eprintln!("no companions: {problem}")).ok()?;
        // The others are not needed as long as he is there.
        book.figures.retain(|name, _| name == who);
        (!book.figures.is_empty()).then(|| Self { book, who: who.to_owned() })
    }

    pub fn name(&self) -> &str {
        self.everybody().find(|(who, _)| *who == self.who).map_or("", |(_, name)| name)
    }

    /// All that there are, each with its name for the person.
    pub fn everybody(&self) -> impl Iterator<Item = (&str, &str)> {
        let words = usize::from(language::now() == Language::En);
        self.book.names.iter().map(move |(who, names)| (who.as_str(), names[words].as_str()))
    }

    /// The first of these pictures that he has.
    pub fn pose(&self, names: &[&str]) -> Vec<Piece> {
        let all = &self.book.figures[&self.who];
        let pieces = names.iter().find_map(|name| all.get(*name)).map_or(&[][..], Vec::as_slice);
        pieces
            .iter()
            .filter_map(|piece| self.piece(piece).inspect_err(|problem| eprintln!("{problem:#}")).ok())
            .collect()
    }

    fn piece(&self, written: &Written) -> Result<Piece> {
        let Book { ways, places, inks, .. } = &self.book;
        let place = |at: usize| places.get(at).map(matrix).context("a piece stands nowhere");
        let (_, [day, night]) = inks.get(written.ink).context("a piece has no colour")?;
        Ok(Piece {
            way: outline(ways.get(written.way).context("a piece has no outline")?)?,
            ink: [color(day)?, color(night)?],
            is_pale: written.pale,
            place: place(written.place)?,
            moved: written.moved.clone(),
            inside: written.inside.map_or(Ok(matrix(&[1.0, 0.0, 0.0, 1.0, 0.0, 0.0])), place)?,
        })
    }

    /// A colour of the page by its name, in the palette the person has chosen.
    pub fn token(&self, palette: &str, name: &str, night: bool) -> CFRetained<CGColor> {
        let looks = &self.book.looks;
        let look = looks.get(palette).unwrap_or(&looks["graphite"]);
        color(&look[name][usize::from(night)]).unwrap_or_else(|_| CGColor::new_srgb(0.5, 0.5, 0.5, 1.0))
    }
}

fn matrix(&[a, b, c, d, tx, ty]: &[f64; 6]) -> CGAffineTransform {
    CGAffineTransform { a, b, c, d, tx, ty }
}

/// `#rrggbb`, as every colour of the page is written.
fn color(words: &str) -> Result<CFRetained<CGColor>> {
    let number = words.strip_prefix('#').filter(|digits| digits.len() == 6).context("not a colour")?;
    let number = u32::from_str_radix(number, 16)?;
    let part = |shift: u32| f64::from(number >> shift & 0xff) / 255.0;
    Ok(CGColor::new_srgb(part(16), part(8), part(0), 1.0))
}

/// An outline in the four words that `flat.ts` writes: M, L, C and Z, and all of them say where to and not how far.
fn outline(way: &str) -> Result<CFRetained<CGMutablePath>> {
    let path = CGMutablePath::new();
    let (to, straight) = (Some(&*path), std::ptr::null());
    let mut rest = way;
    while !rest.is_empty() {
        let end = rest[1..].find(|letter: char| letter.is_ascii_alphabetic()).map_or(rest.len(), |end| end + 1);
        let (word, after) = rest.split_at(end);
        let numbers = word[1..].split_whitespace().map(str::parse).collect::<Result<Vec<f64>, _>>()?;
        // SAFETY: the path lives, and a transform may be missing.
        unsafe {
            match (&word[..1], &numbers[..]) {
                ("M", &[x, y]) => CGMutablePath::move_to_point(to, straight, x, y),
                ("L", &[x, y]) => CGMutablePath::add_line_to_point(to, straight, x, y),
                ("C", &[a, b, c, d, x, y]) => CGMutablePath::add_curve_to_point(to, straight, a, b, c, d, x, y),
                ("Z", []) => CGMutablePath::close_subpath(to),
                _ => bail!("no way to draw {word}"),
            }
        }
        rest = after;
    }
    ensure!(!way.is_empty(), "an outline without a line");
    Ok(path)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    impl Drawn {
        pub fn poses(&self) -> Vec<String> {
            self.book.figures[&self.who].keys().cloned().collect()
        }
    }

    pub fn everybody() -> Vec<Drawn> {
        let book: Book = serde_json::from_str(ALL).unwrap();
        book.figures.keys().map(|who| Drawn::read(who).unwrap()).collect()
    }

    #[test]
    fn everything_that_was_written_down_can_be_drawn() {
        let everybody = everybody();
        assert!(everybody.len() >= 17);
        for drawn in everybody {
            assert!(!drawn.name().is_empty() && drawn.everybody().count() == drawn.book.names.len());
            for (pose, pieces) in &drawn.book.figures[&drawn.who] {
                for piece in pieces {
                    let read = drawn.piece(piece);
                    assert!(read.is_ok(), "{} {pose}: {:#}", drawn.who, read.err().unwrap());
                }
                assert!(!pieces.is_empty(), "{} {pose}", drawn.who);
            }
        }
    }

    #[test]
    fn nobody_is_there_who_is_not_known() {
        assert!(["none", "", "dragon"].iter().all(|who| Drawn::read(who).is_none()));
    }

    #[test]
    fn a_palette_that_is_not_known_has_the_usual_colours() {
        let drawn = Drawn::read("cat").unwrap();
        let [usual, other, night] = [("graphite", false), ("neon", false), ("graphite", true)]
            .map(|(palette, night)| drawn.token(palette, "card", night));
        assert!(CGColor::equal_to_color(Some(&usual), Some(&other)));
        assert!(!CGColor::equal_to_color(Some(&usual), Some(&night)));
    }

    #[test]
    fn an_outline_that_is_broken_is_not_guessed() {
        assert!(outline("M1 2L3 4C1 2 3 4 5 6Z").is_ok());
        for broken in ["", "M1", "Q1 2 3 4", "m1 2", "M1 2L3 x"] {
            assert!(outline(broken).is_err(), "{broken}");
        }
    }
}
