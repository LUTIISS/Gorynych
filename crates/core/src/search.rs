//! Looking for words in everything that was said. The store finds the places, this makes them readable: one line around
//! the match, and where in it the words are.

use crate::model::Hit;

/// How much is shown before and after the match.
const BEFORE: usize = 48;
const AFTER: usize = 120;

/// What the person has written, word by word.
pub fn words(asked: &str) -> Vec<String> {
    let mut words: Vec<String> =
        asked.split_whitespace().take(8).map(|word| fold(word).into_iter().collect()).collect();
    words.dedup();
    words
}

/// Letter by letter, so that a place in the folded text is the same place in the text itself.
pub fn fold(text: &str) -> Vec<char> {
    text.chars()
        .map(|letter| match letter.to_lowercase().next().unwrap_or(letter) {
            'ё' => 'е',
            letter => letter,
        })
        .collect()
}

fn places(text: &[char], word: &[char]) -> Vec<(usize, usize)> {
    let mut places = Vec::new();
    let mut from = 0;
    while let Some(place) = text[from..].windows(word.len().max(1)).position(|piece| piece == word) {
        places.push((from + place, from + place + word.len()));
        from += place + word.len();
    }
    places
}

/// `None` when one of the words is not there.
pub fn hit(text: &str, words: &[String]) -> Option<(String, Vec<[usize; 2]>)> {
    let line: Vec<char> = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().collect();
    let folded = fold(&line.iter().collect::<String>());
    let words: Vec<Vec<char>> = words.iter().map(|word| word.chars().collect()).collect();
    let mut first = usize::MAX;
    for word in &words {
        first = first.min(places(&folded, word).first()?.0);
    }
    // Whole words at both ends, unless the word is endless.
    let mut from = first.saturating_sub(BEFORE);
    if from > 0
        && let Some(space) = line[from..first].iter().position(|letter| *letter == ' ')
    {
        from += space + 1;
    }
    let mut to = (first + AFTER).min(line.len());
    if to < line.len()
        && let Some(space) = line[first..to].iter().rposition(|letter| *letter == ' ')
        && space > AFTER / 2
    {
        to = first + space;
    }
    let mut shown: Vec<char> = Vec::new();
    if from > 0 {
        shown.push('…');
    }
    shown.extend(&line[from..to]);
    if to < line.len() {
        shown.push('…');
    }
    let shown: String = shown.into_iter().collect();
    let folded = fold(&shown);
    let mut found: Vec<(usize, usize)> = words.iter().flat_map(|word| places(&folded, word)).collect();
    found.sort_unstable();
    // Pages count in UTF-16.
    let units: Vec<usize> = shown
        .chars()
        .scan(0, |sum, letter| {
            let before = *sum;
            *sum += letter.len_utf16();
            Some(before)
        })
        .chain([shown.encode_utf16().count()])
        .collect();
    let mut marks: Vec<[usize; 2]> = Vec::new();
    for (from, to) in found {
        match marks.last_mut() {
            Some(last) if units[from] <= last[1] => last[1] = last[1].max(units[to]),
            _ => marks.push([units[from], units[to]]),
        }
    }
    Some((shown, marks))
}

/// At most three of one chat: one long conversation must not hide the others.
pub fn thin_out(hits: impl Iterator<Item = Hit>, most: usize) -> (Vec<Hit>, bool) {
    let mut kept: Vec<Hit> = Vec::new();
    let mut more = false;
    for hit in hits {
        let of_chat = kept.iter().filter(|other| other.chat_id == hit.chat_id).count();
        if kept.len() >= most || of_chat >= 3 {
            more = true;
        } else {
            kept.push(hit);
        }
    }
    (kept, more)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn marked(text: &str, asked: &str) -> Option<String> {
        let (shown, marks) = hit(text, &words(asked))?;
        let units: Vec<u16> = shown.encode_utf16().collect();
        let mut out = String::new();
        let mut at = 0;
        for [from, to] in marks {
            out += &String::from_utf16(&units[at..from]).unwrap();
            out += &format!("[{}]", String::from_utf16(&units[from..to]).unwrap());
            at = to;
        }
        Some(out + &String::from_utf16(&units[at..]).unwrap())
    }

    #[test]
    fn letters_may_be_large_or_small_and_yo_is_ye() {
        assert_eq!(marked("Ёлка стоит в УГЛУ", "елка углу").unwrap(), "[Ёлка] стоит в [УГЛУ]");
        assert_eq!(marked("Зелёный цвет", "ЗЕЛЕН").unwrap(), "[Зелён]ый цвет");
    }

    #[test]
    fn all_the_words_have_to_be_there() {
        assert_eq!(marked("Почини вход", "вход выход"), None);
        assert_eq!(marked("Почини вход", "вход почини").unwrap(), "[Почини] [вход]");
    }

    #[test]
    fn a_long_text_is_cut_to_whole_words_around_the_match() {
        let text = format!("{} нужное слово {}", "раз два три ".repeat(40), "четыре пять ".repeat(40));
        let shown = marked(&text, "нужное").unwrap();
        assert!(shown.starts_with("…") && shown.ends_with("…") && shown.contains("[нужное] слово"), "{shown}");
        assert!(shown.chars().count() < 190 && !shown.contains("  "), "{shown}");
        assert!(shown.starts_with("…раз") || shown.starts_with("…два") || shown.starts_with("…три"), "{shown}");
    }

    #[test]
    fn marks_are_counted_as_a_page_counts() {
        let (shown, marks) = hit("😀😀 слово", &words("слово")).unwrap();
        assert_eq!((shown.as_str(), marks), ("😀😀 слово", vec![[5, 10]]));
    }

    #[test]
    fn words_that_touch_are_one_mark() {
        assert_eq!(marked("канбан-доска", "канбан бан-доска").unwrap(), "[канбан-доска]");
    }
}
