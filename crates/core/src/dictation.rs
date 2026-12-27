//! What somebody says, from sound to text. Nothing in here waits or starts a program: it tells what is to be asked next and takes
//! the answer, so all of it can be tried without a model.
//!
//! Whisper looks at half a minute at once, however little of it is speech. So in every pause it reads everything since the last
//! finished sentence, and after the last word little is left to do. Where such a passage ends matters: a word that is cut
//! through is lost, and Whisper puts a full stop where there was only a breath. So it always ends in a pause, and it is read
//! again with what came after. When the same words have come twice, and the second time a sentence ends with them although
//! others follow, they are written down for good, and the next passage begins in that pause.
//!
//! Whoever speaks wants to see their words at once, and many go on for a long time without a pause. So in between there is a glance at
//! what has come since the last one: it ends in the middle of a word, is only shown, and counts for nothing.

use std::collections::VecDeque;
use std::ops::Range;

/// Samples a second.
pub const RATE: usize = 16_000;
/// So many samples are judged together, whether somebody speaks in them.
pub const WINDOW: usize = 512;

const fn windows(milliseconds: usize) -> usize {
    milliseconds * RATE / 1000 / WINDOW
}

/// Speech begins at the first, and goes on for as long as the second is reached.
const BEGINS: f32 = 0.5;
const GOES_ON: f32 = 0.35;
/// Anything shorter is a knock or a cough.
const SHORTEST: usize = windows(190);
/// Quiet for so long is a pause. It has begun a little earlier: the end of a word is only believed after a moment.
const PAUSE: usize = windows(230);
/// Whoever speaks for so long without a pause is read at the next breath, or there would be much left to do at the end. It may be
/// the middle of a word. Like everything else, what is written then is only believed when the same words come again.
const BREATHLESS: usize = windows(8000);
const BREATH: usize = windows(100);
/// Kept of a silence are its beginning and its end, a second together: the last word fades out, and the next one often begins
/// softly. The rest is left out, because Whisper hears words in it.
const AFTER: usize = windows(700);
const BEFORE: usize = windows(320);
/// From here on finished sentences are put aside, so that the last words never have to wait for many others,
const ENOUGH: usize = windows(8_000);
/// and from here on also what does not look finished, before it is more than Whisper can look at.
const TOO_MUCH: usize = windows(22_000);
/// More than this is only there when it has all come at once. Then Whisper goes through it by itself, one look after another, but
/// not for so long that others who dictate have to wait for minutes.
const LONGEST: usize = windows(5 * 60_000);
/// When nothing was written for so long although somebody has spoken, Whisper has stopped too early.
const MISSED: usize = windows(500);
/// By so much the times of Whisper may be wrong.
const BLUR: usize = windows(250);
/// What is shorter needs only half a look, which takes half the time.
const HALF: usize = 13 * RATE;
/// So much more has to be said before the next glance,
const GLANCE: usize = windows(600);
/// and out of less than this mostly something is made up. Tried on 2026-12-27 with two minutes of Russian: of 40 glances at half a second 31 were wrong,
/// of 40 at 1.2 seconds four, and all four were caught by the two limits below.
const GLIMPSE: usize = windows(1100);
/// So many letters a second are the credits of some subtitles, or the same words over and over.
const CREDITS: f64 = 25.0;
/// Whisper itself is less sure of what it makes up. Of real words it was 0.8 on the average.
const SURE: f64 = 0.5;
/// So many letters a second nobody says.
const FASTEST: f64 = 40.0;
/// How much of a text its last words are, in letters.
const TAIL: usize = 200;

#[derive(Default)]
pub struct Dictation {
    loudness: Loudness,
    /// Not enough for a window yet.
    rest: Vec<i16>,
    /// Whole windows that have not been judged yet.
    fresh: Vec<i16>,
    /// Everything but long silence, and for each window of it how likely somebody speaks.
    sound: Vec<i16>,
    speech: Vec<f32>,
    /// The end of a silence that is left out, for when somebody speaks again.
    silence: VecDeque<(Vec<i16>, f32)>,
    /// All of these count windows of `sound`. Up to here everything is written down for good,
    settled: usize,
    /// up to here it was read,
    read: usize,
    /// here was the last pause,
    paused: usize,
    /// and here the speech ends for now.
    spoken: usize,
    /// For good.
    written: String,
    /// What was read since then, each time up to another pause. The last one is what counts for now.
    drafts: Vec<(usize, String)>,
    /// Up to here the last glance has looked, and what it saw after the last draft.
    glanced: usize,
    glimpse: String,
}

/// From which second of a passage and to which it was said, roughly, and the words.
pub type Sentence = (f64, f64, String);

/// To be read at once.
#[derive(PartialEq, Debug)]
pub struct Passage {
    windows: Range<usize>,
    /// Something comes after it that has been said already.
    is_cut: bool,
    /// Nothing comes after it any more.
    is_last: bool,
    pub sound: Vec<i16>,
    /// What was said right before it.
    pub after: String,
}

impl Passage {
    /// Half a look is enough.
    pub fn is_short(&self) -> bool {
        self.sound.len() < HALF
    }

    /// Half a look now and then adds a sentence that nobody has said: the last one once more, or one from under the films that
    /// Whisper has learned from. It has hardly any time for it, or ends long after the sound. What was only repeated is left
    /// out. Whatever else may be wrong needs a whole look, and then the answer is no.
    pub fn is_right(&self, said: &mut Vec<Sentence>) -> bool {
        let length = self.sound.len() as f64 / RATE as f64;
        let can_be_said =
            |(from, to, words): &Sentence| words.chars().count() as f64 <= FASTEST * (to.min(length) - from);
        while let Some((last, before)) = said.split_last()
            && !can_be_said(last)
            && words_of(before).ends_with(&words_of(std::slice::from_ref(last)))
        {
            said.pop();
        }
        let words = words_of(said);
        let ends_twice = (1..=words.len() / 2).any(|count| {
            let (before, last) = words.split_at(words.len() - count);
            before.ends_with(last)
        });
        said.iter().all(can_be_said) && !ends_twice
    }
}

impl Dictation {
    /// More sound. Gives back what has to be judged now, as loud as speech should be.
    pub fn hear(&mut self, sound: &[i16]) -> Vec<i16> {
        self.rest.extend_from_slice(sound);
        let whole = self.rest.len() / WINDOW * WINDOW;
        self.fresh = self.rest.drain(..whole).collect();
        self.fresh.chunks(WINDOW).for_each(|window| self.loudness.hear(window));
        self.loudness.raise(&self.fresh)
    }

    /// How likely somebody speaks in each window of that.
    pub fn judge(&mut self, speech: &[f32]) {
        let fresh = std::mem::take(&mut self.fresh);
        for (window, &likely) in fresh.chunks(WINDOW).zip(speech) {
            let quiet = self.quiet();
            let speaks = self.spoken > 0 && quiet < PAUSE;
            if likely >= if speaks { GOES_ON } else { BEGINS } {
                for (window, likely) in std::mem::take(&mut self.silence) {
                    self.keep(&window, likely);
                }
                self.keep(window, likely);
                self.spoken = self.speech.len();
            } else if self.spoken > 0 && quiet < AFTER {
                self.keep(window, likely);
            } else {
                self.silence.push_back((window.to_vec(), likely));
                if self.silence.len() > BEFORE {
                    self.silence.pop_front();
                }
            }
            // It may be over again before anybody asks for a passage.
            if self.quiet() == PAUSE || (self.quiet() == BREATH && self.is_breathless()) {
                self.paused = self.speech.len();
            }
        }
    }

    /// For how long nobody has spoken.
    fn quiet(&self) -> usize {
        self.speech.len() - self.spoken
    }

    fn is_breathless(&self) -> bool {
        self.words_in(self.read..self.spoken) > BREATHLESS && self.speech.len() < self.settled + TOO_MUCH
    }

    fn keep(&mut self, window: &[i16], likely: f32) {
        self.sound.extend_from_slice(window);
        self.speech.push(likely);
    }

    /// What can be read now: up to the last pause, or everything when nothing more comes. Nothing if that is read already.
    pub fn passage(&self, is_over: bool) -> Option<Passage> {
        let mut end = if is_over { self.speech.len().min(self.spoken + PAUSE) } else { self.paused };
        if self.words_in(self.read..end) < SHORTEST {
            return None;
        }
        let longest = self.settled + LONGEST;
        let is_cut = end > longest;
        if is_cut {
            // The longest pause is most likely the end of a sentence.
            let pauses = self.pauses(self.settled + LONGEST / 2..longest);
            end = pauses.max_by_key(ExactSizeIterator::len).map_or(longest, |pause| middle(&pause));
        }
        let windows = self.settled..end;
        let sound = self.loudness.raise(&self.sound[windows.start * WINDOW..windows.end * WINDOW]);
        let after = tail(self.written.trim(), TAIL).to_owned();
        Some(Passage { windows, is_cut, is_last: is_over && !is_cut, sound, after })
    }

    /// What was said since the last pause, while somebody goes on, and what was said right before it.
    pub fn glance(&mut self) -> Option<(Vec<i16>, String)> {
        let (from, to) = (self.read, self.speech.len());
        let is_speaking = self.spoken > 0 && self.quiet() < BREATH;
        let is_new = self.words_in(from..to) >= GLIMPSE && to >= self.glanced + GLANCE;
        // More than half a look takes as long as reading it, and by then a breath has come.
        if !is_speaking || !is_new || (to - from) * WINDOW >= HALF {
            return None;
        }
        self.glanced = to;
        let sound = self.loudness.raise(&self.sound[from * WINDOW..to * WINDOW]);
        Some((sound, tail(&self.text(), TAIL).to_owned()))
    }

    /// What that was, without the last word: somebody is in the middle of it. When it can be nothing but made up, the glance before it stays.
    pub fn glimpse(&mut self, said: &[Sentence], sure: f64) {
        let words = said.iter().map(|(_, _, words)| words.as_str()).collect::<String>();
        let words = words.trim();
        let seconds = (self.glanced - self.read.min(self.glanced)) as f64 * WINDOW as f64 / RATE as f64;
        if sure < SURE || words.chars().count() as f64 > CREDITS * seconds {
            return;
        }
        self.glimpse = words.rsplit_once(char::is_whitespace).map_or(String::new(), |(before, _)| before.to_owned());
    }

    /// What was said in a passage.
    pub fn write(&mut self, passage: &Passage, said: &[Sentence]) {
        self.glimpse.clear();
        let text = &said.iter().map(|(_, _, words)| words.as_str()).collect::<String>();
        let heard = said.last().map_or(0.0, |(_, to, _)| *to);
        let Range { start, end } = passage.windows;
        // It sometimes stops in the middle. Then it begins anew from there.
        let heard = (start + (heard * RATE as f64) as usize / WINDOW).min(end);
        if heard > start + SHORTEST && self.words_in((heard + BLUR).min(end)..end) >= MISSED {
            let next = self.pauses(heard - SHORTEST..end).next().map_or(heard, |pause| middle(&pause));
            return self.settle(text, next);
        }
        if passage.is_cut {
            return self.settle(text, end);
        }
        let length = end - start;
        let finished = self.drafts.iter().rev().find_map(|(at, before)| Some((*at, behind(text, before)?.to_owned())));
        if length > ENOUGH
            && let Some((at, rest)) = finished
        {
            let before = text[..text.len() - rest.len()].to_owned();
            self.settle(&before, at);
            self.drafts.push((end, rest));
        } else if length > TOO_MUCH
            && !passage.is_last
            && let Some(place) = self.drafts.iter().rposition(|(at, _)| self.is_in_a_pause(*at))
        {
            // The words have changed since the pauses before, or it is one endless sentence. What comes after is read again.
            let (at, before) = self.drafts.swap_remove(place);
            return self.settle(&before, at);
        } else {
            self.drafts.push((end, text.to_owned()));
        }
        self.read = end;
    }

    fn settle(&mut self, text: &str, at: usize) {
        self.written = joined(&self.written, text);
        self.drafts.clear();
        (self.settled, self.read) = (at, at);
    }

    /// Everything that was said, as far as it was read.
    pub fn text(&self) -> String {
        let draft = self.drafts.last().map_or("", |(_, text)| text);
        joined(&self.written, draft).split_whitespace().collect::<Vec<_>>().join(" ")
    }

    /// With what a glance has seen of the rest.
    pub fn shown(&self) -> String {
        joined(&self.text(), &self.glimpse)
    }

    /// How much is spoken there, in windows.
    fn words_in(&self, range: Range<usize>) -> usize {
        self.speech[range.start.min(range.end)..range.end].iter().filter(|likely| **likely >= GOES_ON).count()
    }

    /// Not only in a breath.
    fn is_in_a_pause(&self, at: usize) -> bool {
        let speaks = |window: &usize| self.speech[*window] >= GOES_ON;
        let from = (0..at).rev().find(speaks).map_or(0, |last| last + 1);
        let to = (at..self.speech.len()).find(speaks).unwrap_or(self.speech.len());
        to - from >= PAUSE
    }

    /// Wherever nobody speaks for more than a window. A single one may be a "t".
    fn pauses(&self, range: Range<usize>) -> impl Iterator<Item = Range<usize>> {
        let mut at = range.start;
        std::iter::from_fn(move || {
            while at < range.end {
                let from = at;
                while at < range.end && self.speech[at] < GOES_ON {
                    at += 1;
                }
                if at > from + 1 {
                    return Some(from..at);
                }
                at += 1;
            }
            None
        })
    }
}

fn middle(pause: &Range<usize>) -> usize {
    usize::midpoint(pause.start, pause.end)
}

/// A word without anything around it.
fn bare(word: &str) -> String {
    word.chars().filter(|letter| letter.is_alphanumeric()).collect::<String>().to_lowercase()
}

fn words_of(said: &[Sentence]) -> Vec<String> {
    let words = said.iter().flat_map(|(_, _, words)| words.split_whitespace()).map(bare);
    words.filter(|word| !word.is_empty()).collect()
}

/// What follows in a text behind the words of an earlier one: only when they are the same words, a sentence ends with them, and
/// something does follow.
fn behind<'a>(text: &'a str, before: &str) -> Option<&'a str> {
    let mut rest = text;
    let mut is_end = false;
    for expected in before.split_whitespace().map(bare).filter(|word| !word.is_empty()) {
        loop {
            let begin = rest.trim_start();
            let (word, after) = begin.split_at(begin.find(char::is_whitespace).unwrap_or(begin.len()));
            rest = after;
            match bare(word) {
                word if word == expected => break,
                sign if sign.is_empty() && !after.is_empty() => {}
                _ => return None,
            }
        }
        is_end = ends_a_sentence(&text[..text.len() - rest.len()]);
    }
    (is_end && !rest.trim().is_empty()).then_some(rest)
}

fn joined(text: &str, more: &str) -> String {
    let gap = if text.is_empty() || more.is_empty() || more.starts_with(' ') { "" } else { " " };
    format!("{text}{gap}{more}")
}

fn ends_a_sentence(text: &str) -> bool {
    text.trim_end().trim_end_matches(['"', '»', '”', ')']).ends_with(['.', '!', '?', '…'])
}

/// The last words of a text, so many letters at most.
pub fn tail(text: &str, most: usize) -> &str {
    let from = text.char_indices().rev().nth(most - 1);
    from.map_or(text, |(at, _)| text[at..].split_once(' ').map_or("", |(_, rest)| rest))
}

/// Raises what is too quiet, or Whisper takes it for silence: said from afar, or into a microphone that is turned down. How loud
/// the speech is, its loudest windows tell. The rest is still to come, so it goes by those that were there until now.
#[derive(Default)]
struct Loudness {
    /// The loudest windows, in decibels under the loudest there can be, and how many there were in all.
    loudest: Vec<f32>,
    count: usize,
}

impl Loudness {
    /// How loud speech should be, and by how much a quiet one is raised to that at most.
    const SPEECH: f32 = -20.0;
    const MOST: f32 = 36.0;
    /// So many of the loudest may be a knock on the table: half a second of them, but not more than a tenth of all.
    const KNOCKS: usize = windows(500);

    fn hear(&mut self, window: &[i16]) {
        let power = window.iter().map(|sample| f32::from(*sample).powi(2)).sum::<f32>() / window.len() as f32;
        let level = 10.0 * (power / 32_768f32.powi(2)).max(1e-12).log10();
        self.count += 1;
        let place = self.loudest.partition_point(|louder| *louder > level);
        self.loudest.insert(place, level);
        self.loudest.truncate(Self::KNOCKS + 1);
    }

    fn raise(&self, sound: &[i16]) -> Vec<i16> {
        let speech = self.loudest.get(Self::KNOCKS.min(self.count / 10)).copied().unwrap_or(Self::SPEECH);
        let gain = 10f32.powf((Self::SPEECH - speech).clamp(0.0, Self::MOST) / 20.0);
        // Loud enough is left as it is. What becomes too large stays the largest there can be.
        sound.iter().map(|sample| (f32::from(*sample) * gain) as i16).collect()
    }
}

#[cfg(test)]
mod tests {
    use gorynych_stand_in::sound::{self, say, silence, text, word};

    use super::*;

    /// Somebody who dictates, with the pretend Whisper of the stand-in.
    #[derive(Default)]
    struct Room {
        said: Dictation,
        /// How long the passages were that it was given to read.
        read: Vec<usize>,
        stops: Option<usize>,
    }

    impl Room {
        fn hear(&mut self, sound: &[i16]) {
            let fresh = self.said.hear(sound);
            self.said.judge(&fresh.chunks(WINDOW).map(sound::is_speech).collect::<Vec<_>>());
        }

        fn read(&mut self, is_over: bool) {
            while let Some(passage) = self.said.passage(is_over) {
                self.said.write(&passage, &sound::written(&passage.sound, self.stops));
                self.read.push(passage.sound.len());
                assert!(self.read.len() < 200, "it never ends");
            }
        }

        /// Everything has been said.
        fn end(mut self) -> (String, Vec<usize>) {
            self.hear(&[0; WINDOW]);
            self.read(true);
            (self.said.text(), self.read)
        }

        /// As it comes from a microphone. Gives back what the person has seen after each piece.
        fn live(&mut self, sound: &[i16]) -> Vec<String> {
            let mut seen = Vec::new();
            for piece in sound.chunks(RATE / 4) {
                self.hear(piece);
                self.read(false);
                if let Some((sound, _)) = self.said.glance() {
                    self.said.glimpse(&sound::written(&sound, None), 0.9);
                }
                seen.push(self.said.shown());
            }
            seen
        }
    }

    fn seconds(samples: usize) -> f64 {
        samples as f64 / RATE as f64
    }

    #[test]
    fn the_words_are_seen_a_moment_after_they_were_said_also_without_a_pause() {
        // Seven seconds without a breath, then a pause, and more of the same.
        let some = |from: usize| (from..from + 25).filter(|number| !number.is_multiple_of(5));
        let sound = [say(some(1)), silence(0.5), say(some(101))].concat();
        let mut live = Room::default();
        let seen = live.live(&sound);
        let whole = text(some(1).chain(some(101)));
        let bare = |text: &str| text.replace('.', "");
        assert!(seen.iter().all(|now| bare(&whole).starts_with(&bare(now))), "{seen:?}");
        // After three seconds there are the words of the first two.
        assert!(seen[11].split(' ').count() >= 4, "{}", seen[11]);
        // And never does the text go back, but for the last word of it.
        let count = |text: &String| text.split_whitespace().count();
        assert!(seen.windows(2).all(|two| count(&two[1]) + 1 >= count(&two[0])), "{seen:?}");
        let (written, _) = live.end();
        assert_eq!(bare(&written), bare(&whole), "what was only seen is not written down");
    }

    /// Two of those that Whisper has made up on 2026-12-27 out of the beginning of a sentence.
    #[test]
    fn what_a_glance_has_made_up_is_not_shown() {
        let mut room = Room::default();
        room.hear(&say([1, 2, 3, 4]));
        let glance = |room: &mut Room, words: &str, sure| {
            room.said.glanced = 0;
            room.said.glance().expect("somebody speaks");
            room.said.glimpse(&[(0.0, 1.4, words.to_owned())], sure);
            room.said.shown()
        };
        assert_eq!(glance(&mut room, " Раз два три", 0.8), "Раз два");
        assert_eq!(
            glance(&mut room, " Субтитры создавал DimaTorzok и ещё кто-то", 0.85),
            "Раз два",
            "nobody speaks so fast"
        );
        assert_eq!(glance(&mut room, " В этом видео", 0.29), "Раз два", "it is not sure of it itself");
        assert_eq!(glance(&mut room, " Раз два три четыре", 0.8), "Раз два три");
    }

    #[test]
    fn a_long_dictation_has_every_word_once_and_in_its_place() {
        // Two minutes and a half, as somebody speaks them.
        let sound = say(1..=360);
        let mut live = Room::default();
        live.live(&sound);
        let (written, read) = live.end();
        assert_eq!(written, text(1..=360));
        assert!(
            read.iter().all(|length| seconds(*length) < 20.0),
            "nobody waits for more than the last sentences: {read:?}"
        );

        // And eleven minutes at once, after the way from a phone was broken.
        let sound = say((1..=1600).map(|number| number % 800 + 1));
        let mut at_once = Room::default();
        sound.chunks(30 * RATE).for_each(|piece| at_once.hear(piece));
        let (written, read) = at_once.end();
        assert_eq!(written, text((1..=1600).map(|number| number % 800 + 1)));
        assert!(read.len() == 3 && read.iter().all(|length| seconds(*length) <= 300.0), "{read:?}");
    }

    #[test]
    fn after_the_last_pause_there_is_nothing_left_to_read() {
        let mut room = Room::default();
        room.live(&say(1..=10));
        let before = room.read.len();
        assert_eq!(room.said.text(), text(1..=10), "it is there before anybody presses");
        let (written, read) = room.end();
        assert_eq!((written, read.len()), (text(1..=10), before));
    }

    #[test]
    fn a_pause_is_noticed_although_somebody_speaks_again() {
        // The way was slow, and all of it comes at once.
        let mut room = Room::default();
        room.hear(&say(1..=7));
        room.read(false);
        assert_eq!((room.said.text(), room.read.len()), (text(1..=5), 1));
        assert_eq!(room.end().0, text(1..=7));
    }

    #[test]
    fn whoever_makes_no_pause_does_not_wait_for_all_of_it_at_the_end() {
        // Words without an end, with nothing but a breath between them: for twenty seconds, and for more than half a minute
        // with a pause after most of them.
        let endless: Vec<usize> = (1..=130).filter(|number| number % 5 != 0).collect();
        for (first, others) in [(56, 0), (90, 14)] {
            let mut room = Room::default();
            room.live(&say(endless[..first].iter().copied()));
            let before = room.said.text();
            assert!(before.split(' ').count() > 25, "much of it is there already: {before}");
            room.live(&silence(if others > 0 { 0.4 } else { 0.0 }));
            room.live(&say(endless[first..first + others].iter().copied()));
            let (written, read) = room.end();
            assert_eq!(written, text(endless[..first + others].iter().copied()), "a breath is no full stop");
            assert!(read.len() < 4, "it is not read again and again: {read:?}");
        }
    }

    #[test]
    fn a_breath_in_a_sentence_is_no_full_stop() {
        let mut room = Room::default();
        room.live(&say(1..=2));
        room.live(&silence(1.5));
        assert_eq!(room.said.text(), "1 2.", "so far it looks like one");
        room.live(&say(3..=5));
        assert_eq!(room.end().0, "1 2 3 4 5.");
    }

    #[test]
    fn a_sentence_goes_on_behind_those_that_are_done() {
        // Twenty seconds: the first ones are written down for good, and the last one is said in two parts.
        let mut room = Room::default();
        room.live(&say(1..=52));
        room.live(&silence(2.0));
        assert!(room.said.settled > 0 && !room.said.written.contains("52"), "{}", room.said.written);
        assert!(room.said.text().ends_with(" 50. 51 52."), "{}", room.said.text());
        room.live(&say(53..=54));
        let passage = room.said.passage(true).expect("there is something left");
        assert!(passage.after.ends_with('.') && text(1..=60).contains(&passage.after), "{}", passage.after);
        room.live(&say(55..=57));
        assert_eq!(room.end().0, text(1..=57));
    }

    #[test]
    fn a_silence_is_not_read_however_long_it_is() {
        let mut room = Room::default();
        room.live(&silence(5.0));
        room.live(&say(1..=5));
        room.live(&silence(20.0));
        room.live(&say(6..=10));
        let (written, read) = room.end();
        assert_eq!(written, text(1..=10));
        // Ten words, the breaths between them, and a second for the long one.
        assert!(seconds(*read.last().unwrap()) < 6.0, "{read:?}");

        for nothing in [silence(3.0), [silence(1.0), word(3)[..1500].to_vec(), silence(1.0)].concat(), Vec::new()] {
            let mut room = Room::default();
            room.live(&nothing);
            assert_eq!(room.end(), (String::new(), Vec::new()), "a knock is no word");
        }
    }

    #[test]
    fn a_word_that_begins_softly_is_heard_from_its_beginning() {
        // Too soft to be taken for speech by itself.
        let soft = vec![300; RATE / 5];
        let mut room = Room::default();
        room.hear(&[silence(2.0), soft.clone(), word(7), silence(3.0), soft.clone(), word(8)].concat());
        let sound = room.said.passage(true).unwrap().sound;
        assert_eq!(sound.iter().filter(|sample| **sample == 300).count(), 2 * soft.len());
    }

    #[test]
    fn what_whisper_has_left_out_is_read_again() {
        for stops in [2, 7, 30, 31] {
            let mut room = Room { stops: Some(stops), ..Room::default() };
            room.hear(&say(1..=40));
            let (written, _) = room.end();
            let words = |text: &str| text.replace('.', "").split(' ').map(str::to_owned).collect::<Vec<_>>();
            assert_eq!(words(&written), words(&text(1..=40)), "stopped behind {stops}");
        }
    }

    #[test]
    fn somebody_who_never_ends_a_sentence_loses_no_word_either() {
        let endless: Vec<usize> = (1..=200).filter(|number| number % 5 != 0).collect();
        // Out of breath after every seventh word.
        let sentence = endless.chunks(7).flat_map(|words| [say(words.iter().copied()), silence(0.4)].concat());
        let mut live = Room::default();
        live.live(&sentence.collect::<Vec<_>>());
        live.live(&say([201, 202]));
        let before = live.read.len();
        let (written, read) = live.end();
        assert_eq!(read.len(), before + 1, "at the end nothing has to be cut any more");
        let endless = [endless, vec![201, 202]].concat();
        let words: Vec<usize> =
            written.replace('.', "").split(' ').map(|word| word.parse().expect("a whole word")).collect();
        assert_eq!(words, endless);
        assert!(read.iter().all(|length| seconds(*length) < 26.0), "{read:?}");

        // Not even a breath, as next to a loud fan. It comes to an end all the same.
        let mut fan = Room::default();
        fan.live(&vec![8000; 70 * RATE]);
        assert_eq!(fan.end().1.len(), 1);
    }

    #[test]
    fn a_quiet_voice_is_raised_and_a_knock_does_not_keep_it_down() {
        let quiet = |sound: Vec<i16>| sound.into_iter().map(|sample| sample / 100).collect::<Vec<_>>();
        let mut room = Room::default();
        room.live(&quiet(say(1..=12)));
        assert_eq!(room.end().0, text(1..=12));

        // The words count, however long the pauses are.
        let mut room = Room::default();
        room.live(&quiet([silence(60.0), say(1..=2), silence(20.0), say(3..=5)].concat()));
        assert_eq!(room.end().0, text(1..=5));

        let mut room = Room::default();
        room.live(&[quiet(silence(0.5)), vec![30_000; 2 * WINDOW], quiet(silence(1.0)), quiet(say(1..=40))].concat());
        assert!(
            room.said.sound.contains(&30_000) && room.said.loudness.raise(&[30_000, -30_000]) == [i16::MAX, i16::MIN]
        );
        assert!(room.end().0.ends_with(&text(30..=40)), "the knock is forgotten after a while");

        let loud = say(1..=3);
        let mut loudness = Loudness::default();
        loud.chunks(WINDOW).for_each(|window| loudness.hear(window));
        assert_eq!(loudness.raise(&loud), loud, "what is loud enough stays as it is");
        // The hiss of a silent room does not become a voice.
        let hiss: Vec<i16> = (0..RATE).map(|at| if at % 3 == 0 { 3 } else { -2 }).collect();
        let mut loudness = Loudness::default();
        hiss.chunks(WINDOW).for_each(|window| loudness.hear(window));
        assert!(loudness.raise(&hiss).iter().all(|sample| sample.unsigned_abs() < 300));
    }

    #[test]
    fn a_sentence_is_finished_when_the_same_words_come_again_and_others_after_them() {
        let text = "Открой настройки, пожалуйста. Потом «Голос» и проверь";
        assert_eq!(behind(text, " открой Настройки пожалуйста"), Some(" Потом «Голос» и проверь"));
        assert_eq!(behind(text, "Открой настройки."), None, "it was only a breath");
        assert_eq!(behind(text, "Закрой настройки, пожалуйста."), None, "the words have changed");
        assert_eq!(behind(text, "Открой настройки, пожалуйста. Потом «Голос» и проверь."), None, "nothing follows");
        assert_eq!(behind(text, text), None);
        assert_eq!(behind("Да — это он. Нет", "Да, это он."), Some(" Нет"), "a dash alone is no word");
        assert_eq!(behind("— Да. Нет", "Да."), Some(" Нет"));
        assert_eq!(behind("Он сказал: «Нет.» И ушёл", "Он сказал нет."), Some(" И ушёл"));
        assert_eq!((behind(text, ""), behind("", "Да."), behind("Да", "Да. Нет.")), (None, None, None));
    }

    /// Nine seconds, what was written after them and whether that is right.
    fn after_half_a_look(said: &[(f64, f64, &str)]) -> (String, bool) {
        let mut room = Room::default();
        room.hear(&say(1..=21));
        let passage = room.said.passage(true).unwrap();
        assert!((8.0..10.0).contains(&seconds(passage.sound.len())));
        let mut said = said.iter().map(|(from, to, words)| (*from, *to, (*words).to_owned())).collect();
        let is_right = passage.is_right(&mut said);
        (said.into_iter().map(|(_, _, words)| words).collect(), is_right)
    }

    #[test]
    fn what_nobody_has_said_does_not_stand_there() {
        // As Whisper has written it, with one more try of our own at the end.
        for (said, text) in [
            (&[(0.0, 2.56, " Запусти сервер на порту 8800."), (2.56, 2.56, " Запусти сервер на порту 8800.")][..], 1),
            (&[(0.0, 2.92, " Запусти сервер на порту 8800."), (2.92, 2.96, " Запусти сервер на порту 8800.")], 1),
            (
                &[
                    (0.0, 5.2, " И ещё."),
                    (5.86, 8.6, " Там текст почти не видно."),
                    (8.6, 24.4, " Текст почти не видно."),
                ],
                2,
            ),
            (&[(0.0, 1.0, " Стоп."), (1.0, 1.0, " Стоп!"), (1.0, 1.0, " Стоп.")], 1),
        ] {
            let text = said[..text].iter().map(|(_, _, words)| *words).collect();
            assert_eq!(after_half_a_look(said), (text, true));
        }
        // Only a whole look can tell whether somebody has said these.
        for said in [
            &[(0.0, 2.56, " Запусти сервер на порту 8800."), (2.56, 2.8, " Субтитры создавал DimaTorzok")][..],
            &[(0.0, 1.0, " Да."), (1.0, 1.2, " Продолжение следует..."), (1.2, 2.4, " Нет.")],
            &[(0.0, 1.2, " Да нет."), (1.2, 2.4, " Да нет.")],
            &[(0.0, 2.4, " И вот. да нет, да нет")],
            &[(0.0, 1.0, " Стоп. Стоп.")],
        ] {
            let all: String = said.iter().map(|(_, _, words)| *words).collect();
            assert_eq!(after_half_a_look(said), (all, false));
        }
        // And these are nothing special.
        for said in [
            &[][..],
            &[(0.0, 0.2, " Да.")],
            &[(0.0, 2.0, " Раз два три."), (2.0, 24.0, " Раз два четыре.")],
            &[(0.0, 2.0, " Стоп! Стоп. Подожди.")],
        ] {
            let all: String = said.iter().map(|(_, _, words)| *words).collect();
            assert_eq!(after_half_a_look(said), (all, true));
        }
    }

    #[test]
    fn a_passage_is_given_the_last_words_before_it_and_no_half_ones() {
        assert_eq!(tail("Раз. Два.", TAIL), "Раз. Два.");
        let long = "слово ".repeat(100);
        let end = tail(long.trim_end(), TAIL);
        assert!(end.starts_with("слово ") && end.ends_with("слово") && end.chars().count() < TAIL, "{end}");
        assert_eq!(tail(&"а".repeat(500), TAIL), "");
    }
}
