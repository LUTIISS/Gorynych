//! How Excel writes a number, by the code of its format: `#,##0.00 "₽"`, `0%`, `dd.mm.yyyy`. Only what people really use: of a
//! code that says more than this the number itself is shown.

/// What stands between the whole and the parts, and between the thousands.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Language {
    Ru,
    En,
}

impl Language {
    fn point(self) -> char {
        if self == Self::Ru { ',' } else { '.' }
    }

    fn thousands(self) -> char {
        if self == Self::Ru { '\u{a0}' } else { ',' }
    }

    fn month(self, month: u8, is_long: bool) -> &'static str {
        const RU: [&str; 12] = [
            "января",
            "февраля",
            "марта",
            "апреля",
            "мая",
            "июня",
            "июля",
            "августа",
            "сентября",
            "октября",
            "ноября",
            "декабря",
        ];
        const RU_SHORT: [&str; 12] =
            ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
        const EN: [&str; 12] = [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
        ];
        let at = usize::from(month.clamp(1, 12)) - 1;
        match (self, is_long) {
            (Self::Ru, true) => RU[at],
            (Self::Ru, false) => RU_SHORT[at],
            (Self::En, true) => EN[at],
            (Self::En, false) => &EN[at][..3],
        }
    }
}

/// Year, month, day, hour, minute, second.
pub type Moment = (u16, u8, u8, u8, u8, u8);

#[derive(Clone, PartialEq, Debug)]
enum Piece {
    /// To be written as it is.
    Words(String),
    /// Letters of a date, or the places of a number.
    Sign(char),
}

/// The code without what only says how to look at it: colours, conditions, room at the sides.
fn pieces(code: &str) -> Vec<Piece> {
    let mut found = Vec::new();
    let mut letters = code.chars();
    while let Some(letter) = letters.next() {
        match letter {
            '"' => found.push(Piece::Words(letters.by_ref().take_while(|one| *one != '"').collect())),
            '\\' => found.extend(letters.next().map(|one| Piece::Words(one.into()))),
            '_' => {
                letters.next();
                found.push(Piece::Words(" ".into()));
            }
            '*' => _ = letters.next(),
            '[' => {
                let inside: String = letters.by_ref().take_while(|one| *one != ']').collect();
                // `[$₽-419]` is a sign of money and where it is used, `[h]` counts hours over a day.
                if let Some(money) = inside.strip_prefix('$') {
                    let money = money.split('-').next().unwrap_or_default();
                    found.push(Piece::Words(money.into()));
                } else if ["h", "hh", "m", "mm", "s", "ss"].contains(&inside.to_lowercase().as_str()) {
                    found.extend(inside.chars().map(|one| Piece::Sign(one.to_ascii_uppercase())));
                }
            }
            letter => found.push(Piece::Sign(letter)),
        }
    }
    found
}

/// The part of a code for this number, and whether it says by itself that the number is less than nothing.
fn part_for(code: &str, value: f64) -> (String, bool) {
    let mut parts = vec![String::new()];
    let mut is_quoted = false;
    for letter in code.chars() {
        is_quoted ^= letter == '"';
        if letter == ';' && !is_quoted {
            parts.push(String::new());
        } else if let Some(last) = parts.last_mut() {
            last.push(letter);
        }
    }
    match parts.len() {
        2.. if value < 0.0 => (parts[1].clone(), true),
        3.. if value == 0.0 => (parts[2].clone(), true),
        _ => (parts[0].clone(), false),
    }
}

/// As Excel shows a number that nobody has given a format.
pub fn general(value: f64, language: Language) -> String {
    let size = value.abs();
    if !value.is_finite() {
        return value.to_string();
    }
    if size != 0.0 && !(1e-9..1e15).contains(&size) {
        return format!("{value:E}").replace('.', &language.point().to_string());
    }
    // Eleven digits are all that a cell has room for.
    let whole = if size < 1.0 { 1 } else { size.log10().floor() as usize + 1 };
    let text = format!("{value:.*}", 10_usize.saturating_sub(whole.min(10)));
    let text = if text.contains('.') { text.trim_end_matches('0').trim_end_matches('.') } else { &text };
    let text = if text == "-0" { "0" } else { text };
    text.replace('.', &language.point().to_string())
}

pub fn number(value: f64, code: &str, language: Language) -> String {
    let (part, says_minus) = part_for(code, value);
    if part.is_empty() && !code.is_empty() {
        return String::new();
    }
    let is_plain = part.is_empty() || part.trim() == "@" || part.trim().eq_ignore_ascii_case("general");
    if is_plain || !value.is_finite() {
        return general(value, language);
    }
    let all = pieces(&part);
    let is_place = |piece: &Piece| matches!(piece, Piece::Sign('0' | '#' | '?'));
    let (Some(first), Some(last)) = (all.iter().position(is_place), all.iter().rposition(is_place)) else {
        // Only words, or something that nobody knows.
        let words = all.iter().filter_map(|piece| match piece {
            Piece::Words(words) => Some(words.as_str()),
            Piece::Sign(_) => None,
        });
        return words.collect();
    };
    let middle = &all[first..=last];
    // Fractions and powers are rare, and the number itself says as much.
    if middle.iter().any(|piece| matches!(piece, Piece::Sign('/' | 'E' | 'e'))) {
        return general(value, language);
    }
    let percent = all.iter().filter(|piece| **piece == Piece::Sign('%')).count() as i32;
    // Commas behind the last place leave out thousands.
    let left_out = all[last + 1..].iter().take_while(|piece| **piece == Piece::Sign(',')).count() as i32;
    let value = value * 100_f64.powi(percent) / 1000_f64.powi(left_out);
    let point = middle.iter().position(|piece| *piece == Piece::Sign('.'));
    let parts = point.map_or(&[][..], |point| &middle[point + 1..]);
    let places = parts.iter().filter(|piece| is_place(piece)).count();
    let least = parts.iter().filter(|piece| **piece == Piece::Sign('0')).count();
    let whole = &middle[..point.unwrap_or(middle.len())];
    let digits = whole.iter().filter(|piece| **piece == Piece::Sign('0')).count();
    let is_grouped = whole.contains(&Piece::Sign(','));

    let text = format!("{:.*}", places.min(20), value.abs());
    let (whole, parts) = text.split_once('.').unwrap_or((&text, ""));
    let whole = format!("{whole:0>digits$}");
    let whole = if digits == 0 && whole == "0" && places > 0 { String::new() } else { whole };
    let mut shown = if is_grouped { grouped(&whole, language.thousands()) } else { whole };
    let kept = parts.trim_end_matches('0').len().max(least).min(parts.len());
    if kept > 0 {
        shown.push(language.point());
        shown.push_str(&parts[..kept]);
    }

    let is_nothing = text.chars().all(|letter| letter == '0' || letter == '.');
    let mut out = String::new();
    if value < 0.0 && !says_minus && !is_nothing {
        out.push('-');
    }
    let around = |pieces: &[Piece], out: &mut String| {
        for piece in pieces {
            match piece {
                Piece::Words(words) => out.push_str(words),
                Piece::Sign(',') => {}
                Piece::Sign(sign) => out.push(*sign),
            }
        }
    };
    around(&all[..first], &mut out);
    out.push_str(&shown);
    around(&all[last + 1..], &mut out);
    out.trim().to_owned()
}

fn grouped(digits: &str, between: char) -> String {
    let mut out = String::new();
    for (at, digit) in digits.chars().enumerate() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            out.push(between);
        }
        out.push(digit);
    }
    out
}

/// A date or a time. `value` is the number behind it, for hours that go on after a day.
pub fn moment((year, month, day, hour, minute, second): Moment, value: f64, code: &str, language: Language) -> String {
    let (part, _) = part_for(code, value);
    // The usual date is written as the Mac has it, and in the file stands the American one.
    let usual = ["mm-dd-yy", "m/d/yy", "m/d/yyyy", "mm/dd/yyyy", "m/d/yy h:mm", "m/d/yyyy h:mm"];
    let part = match usual.iter().position(|one| part.eq_ignore_ascii_case(one)) {
        Some(at) if language == Language::Ru && at < 4 => "dd.mm.yyyy".into(),
        Some(_) if language == Language::Ru => "dd.mm.yyyy h:mm".into(),
        _ if part.trim().is_empty() || part.trim().eq_ignore_ascii_case("general") => {
            match (language, value.fract() == 0.0) {
                (Language::Ru, true) => "dd.mm.yyyy".into(),
                (Language::Ru, false) => "dd.mm.yyyy h:mm".into(),
                (Language::En, true) => "m/d/yyyy".into(),
                (Language::En, false) => "m/d/yyyy h:mm".into(),
            }
        }
        _ => part,
    };
    let is_twelve = part.to_uppercase().contains("AM/PM") || part.to_uppercase().contains("A/P");
    let part = part.replace("AM/PM", "a").replace("am/pm", "a").replace("A/P", "a");
    let all = pieces(&part);
    let mut out = String::new();
    let mut at = 0;
    let mut was_hour = false;
    while at < all.len() {
        let Piece::Sign(sign) = &all[at] else {
            if let Piece::Words(words) = &all[at] {
                out.push_str(words);
            }
            at += 1;
            continue;
        };
        let count = all[at..].iter().take_while(|piece| **piece == Piece::Sign(*sign)).count();
        let next = all[at + count..].iter().find_map(|piece| match piece {
            Piece::Sign(sign) if sign.is_alphabetic() => Some(sign.to_ascii_lowercase()),
            _ => None,
        });
        let two = |number: u64| if count > 1 { format!("{number:02}") } else { number.to_string() };
        let shown_hour = if is_twelve { (hour + 11) % 12 + 1 } else { hour };
        let is_minute = was_hour || next == Some('s');
        match sign {
            'y' | 'Y' => out.push_str(&if count > 2 { year.to_string() } else { format!("{:02}", year % 100) }),
            'm' | 'M' if is_minute && count < 3 => out.push_str(&two(minute.into())),
            'm' | 'M' if count < 3 => out.push_str(&two(month.into())),
            'm' | 'M' => out.push_str(language.month(month, count > 3)),
            // Days of the week are left out: the date says the same.
            'd' | 'D' if count < 3 => out.push_str(&two(day.into())),
            'd' | 'D' => {}
            'H' if part.contains('[') => out.push_str(&two((value * 24.0 + 1e-6).floor().max(0.0) as u64)),
            'h' | 'H' => out.push_str(&two(shown_hour.into())),
            's' | 'S' => out.push_str(&two(second.into())),
            'a' => out.push_str(if hour < 12 { "AM" } else { "PM" }),
            '0' | '#' | '?' | '@' => {}
            other => (0..count).for_each(|_| out.push(*other)),
        }
        if sign.is_alphabetic() {
            was_hour = matches!(sign, 'h' | 'H');
        }
        at += count;
    }
    out.trim().trim_matches(',').trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_look_as_they_do_in_the_table() {
        for (value, code, ru, en) in [
            (1234.5, "General", "1234,5", "1234.5"),
            (0.1 + 0.2, "General", "0,3", "0.3"),
            (1e6, "", "1000000", "1000000"),
            (1234.5, "#,##0.00", "1\u{a0}234,50", "1,234.50"),
            (-1234567.0, "#,##0", "-1\u{a0}234\u{a0}567", "-1,234,567"),
            (0.256, "0%", "26%", "26%"),
            (0.256, "0.0%", "25,6%", "25.6%"),
            (1200.0, "#,##0 \"₽\"", "1\u{a0}200 ₽", "1,200 ₽"),
            (1200.0, "[$₽-419]#,##0.00", "₽1\u{a0}200,00", "₽1,200.00"),
            (-5.0, "#,##0;[Red](#,##0)", "(5)", "(5)"),
            (0.0, "0.00;-0.00;\"нет\"", "нет", "нет"),
            (7.0, "000", "007", "007"),
            (0.5, "#.##", ",5", ".5"),
            (3.0, "0.##", "3", "3"),
            (1_234_567.0, "0.0,,\" млн\"", "1,2 млн", "1.2 млн"),
            (-0.001, "0.00", "0,00", "0.00"),
            (5.0, "_-* #,##0.00_-", "5,00", "5.00"),
            (2.0, "# ?/?", "2", "2"),
            (1e20, "General", "1E20", "1E20"),
        ] {
            assert_eq!(number(value, code, Language::Ru), ru, "{value} {code}");
            assert_eq!(number(value, code, Language::En), en, "{value} {code}");
        }
    }

    #[test]
    fn dates_and_hours_look_as_they_do_in_the_table() {
        let at = (2026, 12, 24, 15, 4, 5);
        let value = 46_380.627_835_6;
        for (code, ru, en) in [
            ("dd.mm.yyyy", "24.12.2026", "24.12.2026"),
            ("mm-dd-yy", "24.12.2026", "12-24-26"),
            ("m/d/yy h:mm", "24.12.2026 15:04", "12/24/26 15:04"),
            ("d mmm yyyy", "24 дек 2026", "24 Dec 2026"),
            ("[$-419]d mmmm yyyy\" г.\"", "24 декабря 2026 г.", "24 December 2026 г."),
            ("h:mm:ss", "15:04:05", "15:04:05"),
            ("h:mm AM/PM", "3:04 PM", "3:04 PM"),
            ("mm:ss", "04:05", "04:05"),
            ("yyyy-mm-dd\\Thh:mm", "2026-12-24T15:04", "2026-12-24T15:04"),
        ] {
            assert_eq!(moment(at, value, code, Language::Ru), ru, "{code}");
            assert_eq!(moment(at, value, code, Language::En), en, "{code}");
        }
        // A sum of hours goes on after a day.
        assert_eq!(moment((1900, 1, 1, 6, 30, 0), 1.270_833_333, "[h]:mm", Language::Ru), "30:30");
    }

    #[test]
    fn no_code_breaks_it() {
        for code in ["\"", "[", "\\", "_", "*", ";;;", ";", "[$", "0.0.0", "%%%", "yyyyyyyy", "hhhh:mmmmmm", "E+", "я"]
        {
            for value in [0.0, -1.5, 1e300, f64::NAN, f64::INFINITY] {
                let _ = (number(value, code, Language::Ru), moment((0, 0, 0, 0, 0, 0), value, code, Language::En));
            }
        }
    }
}
