//! Speech that only the stand-in understands. A number is a tone of its own for a quarter of a second, so a test sees whether a
//! word was lost, heard twice or cut through.

use std::ops::Range;

/// Samples of one word.
const WORD: usize = 4096;
const LOUD: i16 = 8000;

/// Whether a sentence ends with it.
fn ends(number: usize) -> bool {
    number.is_multiple_of(5)
}

/// One number after another, as fast as people speak, and a breath behind each that five goes into.
pub fn say(numbers: impl IntoIterator<Item = usize>) -> Vec<i16> {
    let sentence = |number: usize| {
        let gap = if ends(number) { silence(0.4) } else { silence(0.1) };
        word(number).into_iter().chain(gap)
    };
    numbers.into_iter().flat_map(sentence).collect()
}

pub fn word(number: usize) -> Vec<i16> {
    let half = 10 + number;
    (0..WORD).map(|at| if (at / half).is_multiple_of(2) { LOUD } else { -LOUD }).collect()
}

pub fn silence(seconds: f64) -> Vec<i16> {
    vec![0; (seconds * 16_000.0) as usize]
}

/// How likely somebody speaks.
pub fn is_speech(window: &[i16]) -> f32 {
    let sum: i64 = window.iter().map(|sample| i64::from(*sample).abs()).sum();
    if sum > 500 * window.len() as i64 { 0.98 } else { 0.01 }
}

/// What Whisper would write, and in which second it ends. Like the real one it puts a full stop at the end of whatever it is
/// given, is not quite sure of the time, and now and then writes nothing more behind some word (`stops`).
pub fn written(sound: &[i16], stops: Option<usize>) -> (String, f64) {
    let mut text = String::new();
    let mut heard = 0.0;
    for (place, number) in numbers(sound) {
        text += &number.map_or(" cut".into(), |number| format!(" {number}{}", if ends(number) { "." } else { "" }));
        heard = place.end as f64 / 16_000.0 + 0.1;
        if number.is_some() && number == stops {
            break;
        }
    }
    if !text.is_empty() && !text.ends_with('.') {
        text += ".";
    }
    (text, heard)
}

/// The text of `say` with the same numbers, when nothing went wrong.
pub fn text(numbers: impl IntoIterator<Item = usize>) -> String {
    let words = numbers.into_iter().map(|number| format!("{number}{}", if ends(number) { "." } else { "" }));
    let text = words.collect::<Vec<_>>().join(" ");
    if text.is_empty() || text.ends_with('.') { text } else { text + "." }
}

/// What was said and where, without a number where a word is cut through.
pub fn numbers(sound: &[i16]) -> Vec<(Range<usize>, Option<usize>)> {
    let mut found = Vec::new();
    let mut from = None;
    for at in 0..=sound.len() {
        let is_loud = sound.get(at).is_some_and(|sample| sample.unsigned_abs() > 500);
        match from {
            None if is_loud => from = Some(at),
            Some(first) if !is_loud => {
                from = None;
                let word = &sound[first..at];
                let turns: Vec<usize> = (1..word.len()).filter(|at| (word[*at] > 0) != (word[at - 1] > 0)).collect();
                let half = turns.windows(2).next().map(|two| two[1] - two[0]);
                found.push((first..at, half.filter(|_| word.len() == WORD).map(|half| half - 10)));
            }
            _ => {}
        }
    }
    found
}
