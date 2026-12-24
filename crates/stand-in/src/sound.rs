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

/// What Whisper would write, sentence by sentence, with the seconds from which and to which. Like the real one it puts a full stop
/// at the end of whatever it is given, is not quite sure of the time, and now and then writes nothing more behind some word
/// (`stops`).
pub fn written(sound: &[i16], stops: Option<usize>) -> Vec<(f64, f64, String)> {
    let mut said: Vec<(f64, f64, String)> = Vec::new();
    for (place, number) in numbers(sound) {
        let (from, to) = (place.start as f64 / 16_000.0, place.end as f64 / 16_000.0 + 0.1);
        let word = number.map_or(" cut".into(), |number| format!(" {number}{}", if ends(number) { "." } else { "" }));
        match said.last_mut() {
            Some((_, end, words)) if !words.ends_with('.') => {
                *end = to;
                *words += &word;
            }
            _ => said.push((from, to, word)),
        }
        if number.is_some() && number == stops {
            break;
        }
    }
    if let Some((_, _, words)) = said.last_mut()
        && !words.ends_with('.')
    {
        *words += ".";
    }
    said
}

/// The text of `say` with the same numbers, when nothing went wrong.
pub fn text(numbers: impl IntoIterator<Item = usize>) -> String {
    let words = numbers.into_iter().map(|number| format!("{number}{}", if ends(number) { "." } else { "" }));
    let text = words.collect::<Vec<_>>().join(" ");
    if text.is_empty() || text.ends_with('.') { text } else { text + "." }
}

/// What was said and where, without a number where a word is cut through. The sound may have come a long way and be a little
/// blurred by it.
pub fn numbers(sound: &[i16]) -> Vec<(Range<usize>, Option<usize>)> {
    // Between two words nothing is loud for longer than while a tone turns over.
    const TURN: usize = 100;
    let loud = |at: &usize| sound[*at].unsigned_abs() > 500;
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(first) = (at..sound.len()).find(loud) {
        let mut last = first;
        while let Some(next) = (last + 1..sound.len().min(last + TURN)).find(loud) {
            last = next;
        }
        at = last + 1;
        let word = &sound[first..at];
        let turns: Vec<usize> = (1..word.len()).filter(|at| (word[*at] > 0) != (word[at - 1] > 0)).collect();
        let half = match turns[..] {
            [first, .., last] => Some((last - first + (turns.len() - 1) / 2) / (turns.len() - 1)),
            _ => None,
        };
        let is_whole = word.len().abs_diff(WORD) < TURN;
        found.push((first..at, half.filter(|_| is_whole).and_then(|half| half.checked_sub(10))));
    }
    found
}
