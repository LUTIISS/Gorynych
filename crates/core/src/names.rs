//! The files that words name: `src/app.tsx:42` between the words of an agent, a path with spaces after a colon, one in
//! quotes or behind a link. Only the words are read here. Whether there is such a file, and whether it may be opened, is
//! the business of `papers.rs`, and there is no other place that knows how a path is written: the page is told what to mark.

/// A place in the words where a file may be named.
#[derive(Clone, PartialEq, Debug)]
pub struct Place {
    /// Where it begins, in bytes.
    pub at: usize,
    /// What may be meant, the longest first. The first of them that is there is what is meant.
    pub readings: Vec<Reading>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Reading {
    /// Letter by letter as it stands in the words: the page looks for this.
    pub said: String,
    /// Without quotes, escapes and the number of the line. It may begin with `~` or lie anywhere below a folder.
    pub path: String,
    pub line: Option<u32>,
}

/// So far after its beginning the name of a file can go on.
const LONGEST: usize = 400;
/// So many words can belong to one name.
const MOST_WORDS: usize = 14;
/// More places than this are in no answer that somebody reads.
const MOST_PLACES: usize = 600;

/// Files that have no end in their names and are known all the same.
const KNOWN: &[&str] = &[
    "Brewfile",
    "Dockerfile",
    "Gemfile",
    "Justfile",
    "LICENSE",
    "Makefile",
    "Podfile",
    "Procfile",
    "README",
    "Rakefile",
];

/// What an agent has written, in Markdown. What stands in a block of code is no name.
pub fn in_answer(text: &str) -> Vec<Place> {
    let mut places = Vec::new();
    let mut fence: Option<(char, usize)> = None;
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let bare = line.trim_start_matches([' ', '\t', '>', '-', '*', '+']);
        let mark = bare.chars().next().filter(|mark| ['`', '~'].contains(mark));
        let count = mark.map_or(0, |mark| bare.chars().take_while(|letter| *letter == mark).count());
        let is_fence = count >= 3 && !(mark == Some('`') && bare[count..].contains('`'));
        match (fence, is_fence) {
            (None, true) => fence = mark.map(|mark| (mark, count)),
            (Some((begun, least)), true)
                if mark == Some(begun) && count >= least && bare[count..].trim().is_empty() =>
            {
                fence = None;
            }
            (None, false) => in_line(line, at, &mut places),
            _ => {}
        }
        at += line.len();
    }
    places.sort_by_key(|place| place.at);
    places.truncate(MOST_PLACES);
    places
}

/// Plain words: of the person, of a command, of what it has printed.
pub fn in_words(text: &str) -> Vec<Place> {
    let mut places = Vec::new();
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        words(line, at, &mut places);
        at += line.len();
    }
    places.truncate(MOST_PLACES);
    places
}

/// All of the text is one path, as in the title of an edit.
pub fn whole(text: &str) -> Option<Place> {
    let readings = readings(text.trim(), true);
    (!readings.is_empty()).then_some(Place { at: 0, readings })
}

/// One line of Markdown: what is in backticks and behind links first, then the words between them.
fn in_line(line: &str, at: usize, places: &mut Vec<Place>) {
    let mut from = 0;
    let mut plain = 0;
    while let Some(step) = line[from..].find(['`', ']', '<']) {
        let here = from + step;
        let found = match line.as_bytes()[here] {
            b'`' => code(line, here),
            b']' => link(line, here),
            _ => web(line, here),
        };
        let Some((inside, end)) = found else {
            from = here + 1;
            continue;
        };
        words(&line[plain..here], at + plain, places);
        if let Some(inside) = inside {
            let begin = inside.as_ptr() as usize - line.as_ptr() as usize;
            let readings = readings(inside, true);
            if !readings.is_empty() {
                places.push(Place { at: at + begin, readings });
            }
        }
        (from, plain) = (end, end);
    }
    words(&line[plain..], at + plain, places);
}

/// `inside`, and where the text goes on behind it.
type Found<'a> = Option<(Option<&'a str>, usize)>;

fn code(line: &str, here: usize) -> Found<'_> {
    let ticks = line[here..].bytes().take_while(|byte| *byte == b'`').count();
    let mut from = here + ticks;
    loop {
        let end = from + line[from..].find('`')?;
        let closing = line[end..].bytes().take_while(|byte| *byte == b'`').count();
        if closing == ticks {
            return Some((Some(line[here + ticks..end].trim()), end + closing));
        }
        from = end + closing;
    }
}

/// `](address)`, `](<address with spaces> "title")`.
fn link(line: &str, here: usize) -> Found<'_> {
    let rest = line[here..].strip_prefix("](")?;
    let begin = here + 2;
    if let Some(inside) = rest.strip_prefix('<') {
        let end = inside.find('>')?;
        let close = inside[end..].find(')')?;
        return Some((Some(&inside[..end]), begin + 1 + end + close + 1));
    }
    let mut open = 0;
    let end = rest.char_indices().find(|(_, letter)| {
        match letter {
            '(' => open += 1,
            ')' if open == 0 => return true,
            ')' => open -= 1,
            _ => {}
        }
        false
    });
    let end = end?.0;
    // Behind the address there may be a title in quotes.
    let address = rest[..end].split_once(" \"").map_or(&rest[..end], |(address, _)| address);
    Some((Some(address.trim()), begin + end + 1))
}

/// `<https://example.com>` is an address and nothing of ours.
fn web(line: &str, here: usize) -> Found<'_> {
    let inside = &line[here + 1..];
    let end = inside.find('>')?;
    inside[..end].contains("://").then_some((None, here + 1 + end + 1))
}

/// Signs that stand before a name and are no part of it.
const OPENS: &[char] =
    &['(', '[', '{', '<', '"', '\'', '«', '“', '„', '‘', '`', '*', '=', ':', ',', ';', '|', '—', '–', '>'];
/// Signs that stand behind it.
const CLOSES: &[char] =
    &['.', ',', ';', ':', '!', '?', '…', ')', ']', '}', '>', '"', '\'', '»', '”', '“', '’', '`', '*', '|', '—', '–'];

/// The sign that ends what this one has begun.
fn closing(quote: char) -> Option<char> {
    Some(match quote {
        '"' => '"',
        '\'' => '\'',
        '`' => '`',
        '«' => '»',
        '“' => '”',
        '„' => '“',
        '‘' => '’',
        _ => return None,
    })
}

fn words(line: &str, at: usize, places: &mut Vec<Place>) {
    let mut from = 0;
    while let Some((begin, end)) = word(line, from) {
        from = end;
        let text = &line[begin..end];
        // An address in the net.
        if text.contains("://") && !text.contains("file://") {
            continue;
        }
        let start = begin + (text.len() - text.trim_start_matches(OPENS).len());
        let before = line[..start].chars().next_back();
        if let Some(quote) = before.and_then(closing)
            && let Some(inside) = line[start..].find(quote).map(|length| &line[start..start + length])
            && !inside.is_empty()
        {
            let quoted = readings(inside, true);
            if !quoted.is_empty() {
                places.push(Place { at: at + start, readings: quoted });
                from = from.max(start + inside.len());
                continue;
            }
        }
        // `to=/tmp/a.png`, `Файл:/Users/me/a.pdf`.
        let start = if is_far(&line[start..end]) { Some(start) } else { inner(line, start, end) };
        let Some(start) = start else {
            let one = line[begin..end].trim_start_matches(OPENS);
            if is_near(one) {
                let readings = readings(one, false);
                if !readings.is_empty() {
                    places.push(Place { at: at + end - one.len(), readings });
                }
            }
            continue;
        };
        let readings = far_readings(line, start, end);
        if !readings.is_empty() {
            places.push(Place { at: at + start, readings });
        }
    }
}

/// The next word at or after `from`. `\ ` is a part of it, as in a terminal.
fn word(line: &str, from: usize) -> Option<(usize, usize)> {
    let begin = from + line[from..].find(|letter: char| !letter.is_whitespace())?;
    let mut is_escaped = false;
    let end = line[begin..].char_indices().find(|(_, letter)| {
        let ends = letter.is_whitespace() && !is_escaped;
        is_escaped = *letter == '\\';
        ends
    });
    Some((begin, end.map_or(line.len(), |(length, _)| begin + length)))
}

/// It says by itself where it is, and is not only a sign.
fn is_far(text: &str) -> bool {
    let rest = ["file://", "~/", "/"].iter().find_map(|start| text.strip_prefix(start));
    rest.is_some_and(|rest| rest.starts_with(|letter: char| letter.is_alphanumeric() || "/._~%\\-".contains(letter)))
        && !text.starts_with("//")
}

/// A path in the middle of a word, behind `=` or `:`.
fn inner(line: &str, start: usize, end: usize) -> Option<usize> {
    let text = &line[start..end];
    text.char_indices().find_map(|(place, letter)| {
        let next = start + place + letter.len_utf8();
        ("=:".contains(letter) && is_far(&line[next..end])).then_some(next)
    })
}

/// A name with spaces may go on behind this word, up to the end of the line. Whatever is there is meant, and the longest
/// is asked about first.
fn far_readings(line: &str, start: usize, first: usize) -> Vec<Reading> {
    let mut ends = vec![first];
    while ends.len() < MOST_WORDS
        && let Some((begin, end)) = word(line, ends[ends.len() - 1])
        && end - start <= LONGEST
        && !is_far(&line[begin..end])
    {
        ends.push(end);
        // None of these is in any name.
        if line[begin..end].contains(['"', '<', '>', '|', '`']) {
            break;
        }
    }
    let mut all = Vec::new();
    for end in ends.into_iter().rev() {
        for reading in readings(&line[start..end], false) {
            if !all.contains(&reading) {
                all.push(reading);
            }
        }
    }
    all
}

/// A name without the way to it, or the way from the folder where everybody works. Between other words it has to look like
/// one: `a/b`, `notes.md`, `.gitignore`.
fn is_near(text: &str) -> bool {
    let text = text.trim_end_matches(CLOSES);
    let has_letters = text.chars().any(char::is_alphabetic);
    let has_end = text.rsplit_once('.').is_some_and(|(_, end)| {
        (1..=10).contains(&end.len())
            && end.bytes().all(|byte| byte.is_ascii_alphanumeric())
            && end.bytes().any(|byte| byte.is_ascii_alphabetic())
    });
    has_letters && text.len() <= LONGEST && (text.contains('/') || has_end) && !text.contains(['@', '\\', '='])
}

/// What one piece of text may mean. `alone`: nothing else stands beside it, as between backticks.
fn readings(text: &str, alone: bool) -> Vec<Reading> {
    let mut found: Vec<Reading> = Vec::new();
    let is_address = text.contains("://") && !text.starts_with("file://");
    if text.is_empty() || text.len() > LONGEST || text.contains(['\n', '\0']) || is_address {
        return found;
    }
    let trimmed = text.trim_end_matches(CLOSES);
    for said in [text, trimmed] {
        for (path, line) in [(said, None)].into_iter().chain(numbered(said)) {
            let path = unwritten(path);
            let is_name = is_far(&path) || is_near(&path) || path.starts_with('.') && path.len() > 2;
            let is_known = alone && KNOWN.contains(&path.as_str());
            let is_nothing = path.is_empty() || path.trim_matches(['.', '/', '~']).is_empty();
            let reading = Reading { said: said.into(), path, line };
            if (is_name || is_known) && !is_nothing && !found.contains(&reading) {
                found.push(reading);
            }
        }
    }
    found
}

/// `app.tsx:42`, `app.tsx:42:7`, `app.tsx:42-50`, `app.tsx#L42`, `app.tsx#L42-L50`.
fn numbered(text: &str) -> Option<(&str, Option<u32>)> {
    let number = |text: &str| -> Option<u32> {
        let digits = text.split([':', '-', '–']).next()?;
        let rest = &text[digits.len()..];
        let is_plain = rest.chars().all(|letter| letter.is_ascii_digit() || ":-–L".contains(letter));
        digits.parse().ok().filter(|line| is_plain && *line > 0)
    };
    if let Some((path, line)) = text.rsplit_once("#L") {
        return number(line).map(|line| (path, Some(line)));
    }
    let end = text.find(':').filter(|end| *end > 0)?;
    number(&text[end + 1..]).map(|line| (&text[..end], Some(line)))
}

/// The path itself: without what only a terminal or an address needs.
fn unwritten(text: &str) -> String {
    let (text, is_address) = match text.strip_prefix("file://") {
        Some(rest) => (rest.strip_prefix("localhost").unwrap_or(rest), true),
        None => (text, false),
    };
    let text = if text.contains('\\') {
        text.replace("\\ ", " ").replace("\\(", "(").replace("\\)", ")")
    } else {
        text.into()
    };
    // Links of Markdown are written like this as well.
    if is_address || text.contains("%20") || text.contains("%D0") || text.contains("%D1") {
        decoded(&text)
    } else {
        text
    }
}

pub(crate) fn decoded(text: &str) -> String {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.as_bytes();
    while let Some((first, after)) = rest.split_first() {
        let pair = after.get(..2).and_then(|pair| std::str::from_utf8(pair).ok());
        match pair.and_then(|pair| u8::from_str_radix(pair, 16).ok()).filter(|byte| *first == b'%' && *byte != 0) {
            Some(byte) => {
                bytes.push(byte);
                rest = &after[2..];
            }
            None => {
                bytes.push(*first);
                rest = after;
            }
        }
    }
    String::from_utf8(bytes).unwrap_or_else(|_| text.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The paths of every place, the longest reading first.
    fn paths(places: &[Place]) -> Vec<Vec<&str>> {
        places.iter().map(|place| place.readings.iter().map(|reading| reading.path.as_str()).collect()).collect()
    }

    /// Whether some place can mean this path, and what stands there in the words.
    fn said_for<'a>(places: &'a [Place], path: &str) -> Option<(&'a str, Option<u32>)> {
        let all = places.iter().flat_map(|place| &place.readings);
        all.filter(|reading| reading.path == path)
            .min_by_key(|reading| reading.said.len())
            .map(|reading| (reading.said.as_str(), reading.line))
    }

    #[test]
    fn a_path_is_found_however_an_agent_writes_it() {
        let desktop = "/Users/me/Desktop/RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf";
        for (words, path, said, line) in [
            (format!("Файл: `{desktop}`"), desktop, desktop, None),
            (format!("Файл: {desktop}. Добавить строку?"), desktop, desktop, None),
            (format!("**{desktop}**"), desktop, desktop, None),
            (format!("[Отчёт]({desktop})"), desktop, desktop, None),
            (
                "[Отчёт](</Users/me/Мой отчёт.pdf> \"вот\")".into(),
                "/Users/me/Мой отчёт.pdf",
                "/Users/me/Мой отчёт.pdf",
                None,
            ),
            (
                "[a](file:///Users/me/%D0%AF%20a.pdf)".into(),
                "/Users/me/Я a.pdf",
                "file:///Users/me/%D0%AF%20a.pdf",
                None,
            ),
            ("Лежит в `~/Desktop/Мой отчёт.pdf`.".into(), "~/Desktop/Мой отчёт.pdf", "~/Desktop/Мой отчёт.pdf", None),
            ("Лежит в «~/Desktop/Мой отчёт.pdf»".into(), "~/Desktop/Мой отчёт.pdf", "~/Desktop/Мой отчёт.pdf", None),
            (
                "open ~/Desktop/Мой\\ отчёт.pdf сейчас".into(),
                "~/Desktop/Мой отчёт.pdf",
                "~/Desktop/Мой\\ отчёт.pdf",
                None,
            ),
            ("поправил `src/app.tsx:42`".into(), "src/app.tsx", "src/app.tsx:42", Some(42)),
            ("поправил src/app.tsx:42:7, и всё".into(), "src/app.tsx", "src/app.tsx:42:7", Some(42)),
            ("see src/app.tsx#L42-L50.".into(), "src/app.tsx", "src/app.tsx#L42-L50", Some(42)),
            ("(см. ./docs/api.md)".into(), "./docs/api.md", "./docs/api.md", None),
            ("Правила в CLAUDE.md, а".into(), "CLAUDE.md", "CLAUDE.md", None),
            ("добавил в .gitignore:".into(), ".gitignore", ".gitignore", None),
            ("`Makefile` тоже".into(), "Makefile", "Makefile", None),
            ("--out=/tmp/a.png".into(), "/tmp/a.png", "/tmp/a.png", None),
            ("Путь:/tmp/a.png".into(), "/tmp/a.png", "/tmp/a.png", None),
            ("В папке `docs/`".into(), "docs/", "docs/", None),
            ("`report (1).pdf`".into(), "report (1).pdf", "report (1).pdf", None),
        ] {
            let places = in_answer(&words);
            assert_eq!(said_for(&places, path), Some((said, line)), "{words}: {:?}", paths(&places));
        }
    }

    #[test]
    fn a_name_with_spaces_between_words_is_tried_at_every_length_the_longest_first() {
        let words = "Готово: /Users/me/Desktop/Отчёт за неделю.pdf лежит рядом с ~/b.txt";
        let places = in_answer(words);
        let first: Vec<&str> = places[0].readings.iter().map(|reading| reading.path.as_str()).collect();
        assert_eq!(first[0], "/Users/me/Desktop/Отчёт за неделю.pdf лежит рядом с");
        assert!(
            first.contains(&"/Users/me/Desktop/Отчёт за неделю.pdf") && first.ends_with(&["/Users/me/Desktop/Отчёт"])
        );
        // A path that says where it lies is a place of its own, and no part of the one before it.
        let last = places.last().unwrap();
        assert_eq!((last.readings[0].path.as_str(), &words[last.at..]), ("~/b.txt", "~/b.txt"));
    }

    #[test]
    fn what_stands_in_a_block_of_code_or_leads_into_the_net_names_nothing() {
        for words in [
            "```sh\ncat /etc/hosts src/app.tsx\n```",
            "- так:\n  ~~~\n  /etc/hosts\n  ~~~",
            "https://example.com/a/b.pdf",
            "[страница](https://example.com/a.pdf)",
            "<https://example.com/a.pdf>",
            "напиши на me@example.com",
            "версия 0.7.1, т.е. новая, 24/7 и 3.5",
            "`main` и `pnpm`",
            "`/`, `~`, `..` и `./`",
        ] {
            let places = in_answer(words);
            assert!(places.is_empty(), "{words}: {:?}", paths(&places));
        }
        let after = in_answer("```\n/a/b.txt\n```\nи /c/d.txt");
        assert_eq!(paths(&after), [["/c/d.txt"]], "behind the block words are words again");
        let open = in_answer("````md\n```\n/a/b.txt\n```\n/c/d.txt\n````\n/e/f.txt");
        assert_eq!(paths(&open), [["/e/f.txt"]], "a block with a block in it");
    }

    #[test]
    fn what_a_command_has_printed_names_files_too() {
        let said = "Saved to \"/Users/me/My Pictures/a b.png\"\n  adding: site/index.html (deflated 60%)\n";
        let places = in_words(said);
        assert_eq!(said_for(&places, "/Users/me/My Pictures/a b.png").unwrap().0, "/Users/me/My Pictures/a b.png");
        assert_eq!(said_for(&places, "site/index.html").unwrap().0, "site/index.html");
        assert_eq!(&said[places[1].at..places[1].at + 15], "site/index.html");
        assert_eq!(whole("web/src/новый файл.ts").unwrap().readings[0].path, "web/src/новый файл.ts");
        assert_eq!(whole("   "), None);
    }

    #[test]
    fn no_words_break_it_and_none_take_long() {
        let odd =
            ["`", "``", "[](", "](", "](<", "«", "/", "~", "\\", "file://", "a:", ":1", "#L", "%", "%D0%", "\u{301}/x"];
        for one in odd {
            for other in odd {
                in_answer(&format!("{one}{other} {one} {other}\n{other}"));
                in_words(&format!("{one}{other} {one}"));
            }
        }
        let long = format!("{} {}", "/a ".repeat(40_000), "`".repeat(9_000));
        let begun = std::time::Instant::now();
        assert!(in_answer(&long).len() <= MOST_PLACES);
        // Far more than a busy computer needs, and far less than if every place were compared with every other.
        assert!(begun.elapsed().as_secs() < 15, "{:?}", begun.elapsed());
    }
}
