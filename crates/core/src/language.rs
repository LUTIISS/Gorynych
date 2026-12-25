//! In which language the app speaks with the person. One for the whole process: there is one person, and every device of
//! theirs shows the same.

use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    Ru = 0,
    En = 1,
}

/// The name of the setting. `"system"` follows the Mac.
pub const SETTING: &str = "language";
pub const SYSTEM: &str = "system";

/// Russian until somebody says otherwise: the tests are written in it.
static NOW: AtomicU8 = AtomicU8::new(Language::Ru as u8);
static OF_THE_MAC: AtomicU8 = AtomicU8::new(Language::Ru as u8);
/// Somebody who reads macOS in English may speak Russian all the same.
static HAS_RUSSIAN: AtomicBool = AtomicBool::new(false);

fn read(from: &AtomicU8) -> Language {
    if from.load(Ordering::Relaxed) == Language::En as u8 { Language::En } else { Language::Ru }
}

pub fn now() -> Language {
    read(&NOW)
}

/// Words without anything to fill in, both languages side by side, so that nobody changes one without seeing the other.
#[macro_export]
macro_rules! word {
    ($ru:expr, $en:expr $(,)?) => {
        match $crate::language::now() {
            $crate::language::Language::Ru => $ru,
            $crate::language::Language::En => $en,
        }
    };
}

/// A sentence with something to fill in, as `format!`.
#[macro_export]
macro_rules! say {
    ($ru:literal, $en:literal $(, $($value:tt)*)?) => {
        match $crate::language::now() {
            $crate::language::Language::Ru => format!($ru $(, $($value)*)?),
            $crate::language::Language::En => format!($en $(, $($value)*)?),
        }
    };
}

impl Language {
    fn named(name: &str) -> Option<Self> {
        match name {
            "ru" => Some(Self::Ru),
            "en" => Some(Self::En),
            _ => None,
        }
    }
}

/// Which one the person has chosen. Without the setting the data are from before there was a choice, and then it was Russian.
pub fn chosen(setting: Option<&Value>) -> Language {
    match setting.and_then(Value::as_str) {
        Some(SYSTEM) => read(&OF_THE_MAC),
        Some(name) => Language::named(name).unwrap_or(Language::Ru),
        None => Language::Ru,
    }
}

/// Everything that is said from now on is said in it.
pub fn speak(language: Language) {
    NOW.store(language as u8, Ordering::Relaxed);
}

/// Asks the Mac once, at the start, and speaks its language until the setting is known. A try says it by a variable.
pub fn learn_from_the_mac() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let said = std::env::var("GORYNYCH_LANGUAGE").ok().and_then(|name| Language::named(&name));
        let listed = Command::new("/usr/bin/defaults").args(["read", "-g", "AppleLanguages"]).output();
        let listed = listed.map(|said| String::from_utf8_lossy(&said.stdout).into_owned()).unwrap_or_default();
        HAS_RUSSIAN.store(known(&listed).any(|language| language == Language::Ru), Ordering::Relaxed);
        let language = said.unwrap_or_else(|| first_known(&listed));
        OF_THE_MAC.store(language as u8, Ordering::Relaxed);
        speak(language);
    });
}

pub fn is_russian_among_those_of_the_mac() -> bool {
    HAS_RUSSIAN.load(Ordering::Relaxed)
}

/// The languages of the person that the app has. `listed` is what `defaults` prints: a language to a line, in quotes when it has more than
/// letters in it.
fn known(listed: &str) -> impl Iterator<Item = Language> {
    let names = listed.lines().map(|line| line.trim().trim_matches([',', '"']));
    names.filter_map(|name| Language::named(name.split('-').next()?))
}

/// The first of them, as macOS itself chooses one.
fn first_known(listed: &str) -> Language {
    known(listed).next().unwrap_or(Language::En)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_first_language_that_the_app_has_is_taken() {
        let of = |names: &[&str]| first_known(&format!("(\n    {}\n)\n", names.join(",\n    ")));
        assert_eq!(of(&["\"en-US\"", "\"ru-US\""]), Language::En);
        assert_eq!(of(&["\"ru-RU\"", "\"en-US\""]), Language::Ru);
        assert_eq!(of(&["de", "ru"]), Language::Ru);
        assert_eq!(of(&["\"de-DE\"", "\"uk-UA\""]), Language::En);
        assert_eq!(first_known(""), Language::En);
        let has_russian = |listed: &str| known(listed).any(|language| language == Language::Ru);
        assert!(has_russian("(\n    \"en-US\",\n    \"ru-US\"\n)") && !has_russian("(\n    \"en-US\",\n    de\n)"));
    }

    #[test]
    fn whoever_has_never_been_asked_goes_on_in_russian() {
        assert_eq!(chosen(None), Language::Ru);
        assert_eq!(chosen(Some(&json!("en"))), Language::En);
        assert_eq!(chosen(Some(&json!("ru"))), Language::Ru);
        for other in [json!("klingon"), json!(1), json!(null)] {
            assert_eq!(chosen(Some(&other)), Language::Ru);
        }
    }
}
