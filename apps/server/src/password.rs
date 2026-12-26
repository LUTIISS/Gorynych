//! A password and the codes to come back with, as this Mac keeps them: nobody can read them out of it again. What they open, and how
//! often one may guess, is in `entrance.rs`.

use std::sync::LazyLock;

use anyhow::{Result, anyhow};
use argon2::password_hash::phc::PasswordHash;
use argon2::{Algorithm, Argon2, Params, PasswordHasher as _, PasswordVerifier as _, Version};
use gorynych_core::word;
use sha2::{Digest as _, Sha256};
use unicode_normalization::UnicodeNormalization as _;

use crate::guard::{hash, random};

/// What one look at a password costs: this much memory in KiB, gone over so many times. A tenth of a second here, and just as much for
/// whoever has stolen the data and tries out millions.
#[derive(Clone, Copy, Debug)]
pub struct Cost {
    pub memory: u32,
    pub rounds: u32,
}

impl Default for Cost {
    fn default() -> Self {
        Self { memory: 64 * 1024, rounds: 3 }
    }
}

impl Cost {
    fn argon(self) -> Result<Argon2<'static>> {
        let params = Params::new(self.memory, self.rounds, 1, None).map_err(|problem| anyhow!("{problem}"))?;
        Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
    }
}

/// A keyboard may put a space behind it, and one letter can be written in two ways.
fn as_meant(password: &str) -> String {
    password.trim().nfkc().collect()
}

/// As it is kept: `$argon2id$v=19$m=65536,t=3,p=1$...`.
pub fn keep(password: &str, cost: Cost) -> Result<String> {
    let kept = cost.argon()?.hash_password_with_salt(as_meant(password).as_bytes(), &random::<16>());
    Ok(kept.map_err(|problem| anyhow!("{problem}"))?.to_string())
}

/// Without a kept one the same work is done for nothing: how long the answer takes must not say that there is none.
pub fn fits(password: &str, kept: Option<&str>, cost: Cost) -> bool {
    let password = as_meant(password);
    let Some(kept) = kept.and_then(|kept| PasswordHash::new(kept).ok()) else {
        let mut nothing = [0; 32];
        let _ = cost.argon().map(|argon| argon.hash_password_into(password.as_bytes(), &[0; 16], &mut nothing));
        return false;
    };
    // It says itself what it has cost.
    Argon2::default().verify_password(password.as_bytes(), &kept).is_ok()
}

pub const SHORTEST: usize = 10;
/// Whoever wants to pay for a longer one with our time does not get it.
pub const LONGEST: usize = 200;
/// Fewer than these are not a password but a row of keys.
const FEWEST_LETTERS: usize = 5;

/// The first five bytes of SHA-256 of each, sorted: the most common passwords of ten letters and more. scripts/common-passwords.ts makes
/// it and says where they are from.
const COMMON: &[u8] = include_bytes!("common-passwords.bin");
const OF_ONE: usize = 5;

fn is_common(password: &str) -> bool {
    let wanted = Sha256::digest(password.as_bytes());
    let all: &[[u8; OF_ONE]] = COMMON.as_chunks().0;
    all.binary_search_by(|one| one[..].cmp(&wanted[..OF_ONE])).is_ok()
}

/// Why nobody should take this one. `names`: how this Mac and its address are called. Of digits and signs nothing is said: they make a
/// password hard to remember and hardly harder to guess.
pub fn too_easy(password: &str, names: &[String]) -> Option<&'static str> {
    let password = as_meant(password).to_lowercase();
    let length = password.chars().count();
    if length < SHORTEST {
        return Some(word!("Нужно хотя бы десять знаков", "It needs at least ten characters"));
    }
    if length > LONGEST {
        return Some(word!("Это слишком длинно", "That is too long"));
    }
    let letters = |words: &str| words.to_lowercase().chars().filter(|one| one.is_alphanumeric()).collect::<String>();
    let mut different: Vec<char> = password.chars().collect();
    different.sort_unstable();
    different.dedup();
    if different.len() < FEWEST_LETTERS || is_a_row(&password) || is_common(&password) {
        return Some(word!(
            "Этот пароль есть в списках украденных. Возьми другой",
            "This password is on the lists of stolen ones. Take another"
        ));
    }
    let own = letters(&password);
    let own = own.trim_matches(|one: char| one.is_ascii_digit());
    if names.iter().map(|name| letters(name)).any(|name| !own.is_empty() && name.chars().count() > 3 && own == name) {
        return Some(word!(
            "Это имя видно всем, кто знает адрес. Возьми другой",
            "Everybody who knows the address can see that name. Take another"
        ));
    }
    None
}

/// `23456789abc` or `9876543210`: each letter is a neighbour of the one before it.
fn is_a_row(password: &str) -> bool {
    let codes: Vec<i64> = password.chars().map(|one| i64::from(u32::from(one))).collect();
    [1, -1].iter().any(|step| codes.windows(2).filter(|two| two[1] - two[0] == *step).count() + 3 > codes.len())
}

/// Letters and digits that nobody takes for one another, on paper or over the phone: without 0, O, 1, I, L and U.
const LETTERS: &[u8; 30] = b"23456789ABCDEFGHJKMNPQRSTVWXYZ";
/// 78 bits.
const OF_A_CODE: usize = 16;
/// 49 bits. They live for three minutes, and nobody counts the wrong ones: with a count a stranger could take them away from the person.
/// Through every line at once, and with a second for each no, there is time for 72 000 tries, and there are 590 trillion of them.
const OF_THE_SHORT_ONES: usize = 10;

fn letters(many: usize) -> String {
    // Only bytes that belong to a whole round of the letters, or the first of them would come more often.
    static ROUND: LazyLock<u8> = LazyLock::new(|| (256 / LETTERS.len() * LETTERS.len()) as u8);
    let drawn = std::iter::repeat_with(random::<32>).flatten().filter(|byte| *byte < *ROUND);
    drawn.take(many).map(|byte| char::from(LETTERS[usize::from(byte) % LETTERS.len()])).collect()
}

/// `7KQ49FMTH3VX6RDP`
pub fn new_code() -> String {
    letters(OF_A_CODE)
}

pub fn short_letters() -> String {
    letters(OF_THE_SHORT_ONES)
}

/// `7KQ4 9FMT H3VX 6RDP`, and the short ones as `7KQ4M 9FMTH`.
pub fn in_groups(code: &str) -> String {
    let letters: Vec<char> = code.chars().collect();
    let group = if letters.len() == OF_THE_SHORT_ONES { 5 } else { 4 };
    letters.chunks(group).map(|group| group.iter().collect::<String>()).collect::<Vec<_>>().join(" ")
}

/// What somebody has typed, as it was meant: with or without the gaps, in small letters, or on a Russian keyboard, where half of them look
/// the same.
pub fn read(typed: &str) -> String {
    let latin = |one: char| match one {
        'А' => 'A',
        'В' => 'B',
        'Е' | 'Ё' => 'E',
        'К' => 'K',
        'М' => 'M',
        'Н' => 'H',
        'Р' => 'P',
        'С' => 'C',
        'Т' => 'T',
        'У' => 'Y',
        'Х' => 'X',
        'З' => '3',
        other => other,
    };
    typed.to_uppercase().chars().filter(|one| one.is_alphanumeric()).map(latin).take(2 * OF_A_CODE).collect()
}

/// As a code is kept. There are so many of them that nobody finds one by trying, so it does not have to be slow like a password.
pub fn mark(code: &str) -> String {
    hash(&format!("a code to come back: {code}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIGHT: Cost = Cost { memory: 64, rounds: 1 };

    #[test]
    fn a_password_is_kept_so_that_nobody_can_read_it() {
        let [kept, again] = [(); 2].map(|()| keep("зелёный чайник поёт", LIGHT).unwrap());
        assert!(kept.starts_with("$argon2id$v=19$m=64,t=1,p=1$") && !kept.contains("чайник"), "{kept}");
        assert_ne!(kept, again, "two people with one password cannot see that");
        for (password, right) in [
            ("зелёный чайник поёт", true),
            // From a keyboard that puts a space behind a word, and from one that writes the dots of ё and й as letters of their own.
            (" зелёный чайник поёт ", true),
            ("зеле\u{308}ныи\u{306} чаи\u{306}ник пое\u{308}т", true),
            ("Зелёный чайник поёт", false),
            ("зелёный чайник", false),
            ("", false),
        ] {
            assert_eq!(fits(password, Some(&kept), LIGHT), right, "{password}");
        }
        assert!(!fits("зелёный чайник поёт", None, LIGHT) && !fits("x", Some("no hash at all"), LIGHT));
    }

    #[test]
    fn a_look_costs_what_it_should_unless_a_test_says_otherwise() {
        let Cost { memory, rounds } = Cost::default();
        assert_eq!((memory, rounds), (65_536, 3));
    }

    #[test]
    fn what_everybody_tries_first_is_not_taken() {
        let names = ["MacBook Pro Анны".to_owned(), "gorynych.tail1a2b3c.ts.net".into(), "gorynych".into()];
        let easy = |password: &str| too_easy(password, &names).is_some();
        for password in [
            "коротко12",
            "1234567890",
            "qwertyuiop",
            "QwertyUiop",
            "йцукенгшщзхъ",
            "password123",
            "аааааааааааа",
            "121212121212",
            "abcdefghijkl",
            "98765432109",
            "macbook pro анны",
            "MacBookProАнны2026",
            "Gorynych.tail1a2b3c.ts.net",
            "gorynych2026",
            &"длинно ".repeat(40),
        ] {
            assert!(easy(password), "{password}");
        }
        for password in
            ["зелёный чайник поёт", "correct horse battery", "ночью в Питере дождь", "x7$kQ!m2Zp", "жираф4жираф"]
        {
            assert!(!easy(password), "{password}: {:?}", too_easy(password, &names));
        }
    }

    #[test]
    fn a_code_can_be_read_out_and_typed_in_any_way() {
        let code = new_code();
        assert!(code.len() == 16 && code.bytes().all(|one| LETTERS.contains(&one)), "{code}");
        let shown = in_groups(&code);
        assert_eq!((shown.len(), shown.split(' ').count()), (19, 4));
        for typed in [&shown, &code, &shown.to_lowercase(), &shown.replace(' ', "-"), &format!(" {shown}\n")] {
            assert_eq!(read(typed), code, "{typed}");
        }
        assert_eq!((read("авек мнрс туxз").as_str(), short_letters().len()), ("ABEKMHPCTYX3", 10));
        assert_ne!(new_code(), new_code());
        assert!(mark(&code).len() == 64 && !mark(&code).contains(&code));
    }

    #[test]
    fn no_letter_comes_more_often_than_the_others() {
        let mut found = [0u32; 256];
        letters(60_000).bytes().for_each(|one| found[usize::from(one)] += 1);
        let found: Vec<u32> = LETTERS.iter().map(|one| found[usize::from(*one)]).collect();
        assert!(found.iter().all(|many| (1700..2300).contains(many)), "{found:?}");
    }
}
