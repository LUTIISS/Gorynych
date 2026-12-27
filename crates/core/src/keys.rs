//! Keys and passwords among what leaves this Mac in a file that may be given to anybody (`profile.rs`). It knows how those who
//! give keys out begin them, and how the files are called that are there to hold some. It cannot know every password.

use std::collections::HashSet;

/// As those who give them out begin them.
const BEGINNINGS: &[&str] = &[
    "sk-ant-",
    "sk-proj-",
    "sk-or-",
    "sk_live_",
    "rk_live_",
    "whsec_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "xapp-",
    "AKIA",
    "ASIA",
    "AIza",
    "ya29.",
    "hf_",
    "npm_",
    "pypi-",
    "figd_",
    "lin_api_",
    "ntn_",
    "shpat_",
    "dop_v1_",
    "SG.",
    "eyJhbGciOi",
];
const BLOCK: &str = "PRIVATE KEY-----";

/// Whether one of them stands in these words. A placeholder is none.
pub fn has_a_key(words: &str) -> bool {
    let begins = |begin: &&str| {
        words.match_indices(*begin).any(|(place, _)| {
            let is_inside = words[..place].chars().next_back().is_some_and(|letter| letter.is_ascii_alphanumeric());
            !is_inside && goes_on(&words[place + begin.len()..])
        })
    };
    let is_block = |(place, _): (usize, &str)| {
        let rest = words[place + BLOCK.len()..].trim_start();
        rest.chars().take(40).take_while(|letter| letter.is_ascii_alphanumeric() || "+/=".contains(*letter)).count()
            == 40
    };
    BEGINNINGS.iter().any(begins) || words.match_indices(BLOCK).any(is_block)
}

/// "xxxxxxxxxxxxxxxx" and "your-key-goes-here" are no keys. What is one shows it in its first letters, and one word may be as long as the file, with a
/// beginning at every fourth letter of it.
fn goes_on(rest: &str) -> bool {
    let is_of_a_key = |letter: &char| letter.is_ascii_alphanumeric() || "-_".contains(*letter);
    let tail: Vec<char> = rest.chars().take(100).take_while(is_of_a_key).collect();
    let kinds: HashSet<&char> = tail.iter().collect();
    tail.len() >= 16 && kinds.len() >= 8 && tail.iter().any(char::is_ascii_digit)
}

/// Whether a file of a skill has to stay here, by its name or by what is in it.
pub fn holds_a_key(path: &str, bytes: &[u8]) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    let is_example = [".example", ".sample", ".template"].iter().any(|end| name.ends_with(end));
    let is_called_so = name == ".env"
        || name.starts_with(".env.")
        || [".env", ".pem", ".p12", ".pfx", ".key", ".p8"].iter().any(|end| name.ends_with(end))
        || ["id_rsa", "id_ed25519", ".netrc", ".npmrc", "credentials.json", "auth.json", "token.json"]
            .contains(&name.as_str());
    is_called_so && !is_example || std::str::from_utf8(bytes).is_ok_and(has_a_key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_known_by_its_beginning_and_a_placeholder_is_none() {
        // Put together here, so that nobody who looks for keys in this repository finds one.
        let made = |begin: &str| format!("export TOKEN={begin}{}", "a1B2c3D4e5F6g7H8i9J0");
        for begin in ["sk-ant-", "ghp_", "AKIA", "xoxb-", "AIza"] {
            assert!(has_a_key(&made(begin)), "{begin}");
        }
        let block = format!("-----BEGIN {BLOCK}\n{}\n", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIB");
        assert!(has_a_key(&block));
        for words in [
            "export TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx",
            "export TOKEN=ghp_00000000000000000000",
            "ANTHROPIC_API_KEY=sk-ant-...",
            "sk-ant-your-key-goes-here",
            "-----BEGIN PRIVATE KEY-----\n...",
            "Паспорт AKIAK, npm_config_registry_of_the_team",
            "Проверь на телефоне",
        ] {
            assert!(!has_a_key(words), "{words}");
        }
    }

    #[test]
    fn a_word_as_long_as_a_file_takes_a_moment_and_no_hour() {
        let words = format!("{} ghp_a1B2c3D4e5F6g7H8i9J0", "ghp_".repeat(100_000));
        let (done, is_known) = std::sync::mpsc::channel();
        std::thread::spawn(move || done.send(has_a_key(&words)));
        // It takes a second, and on a Mac that is busy with ten other things many of them.
        assert_eq!(is_known.recv_timeout(std::time::Duration::from_secs(120)), Ok(true));
    }

    #[test]
    fn a_file_that_is_there_for_keys_is_known_by_its_name() {
        for path in [".env", "scripts/.env.local", "cert/server.pem", "credentials.json"] {
            assert!(holds_a_key(path, b"x"), "{path}");
        }
        for path in ["SKILL.md", ".env.example", "scripts/env.sh", "keys.md"] {
            assert!(!holds_a_key(path, b"x"), "{path}");
        }
        assert!(holds_a_key("notes.md", format!("token: glpat-{}", "a1B2c3D4e5F6g7H8i9J0").as_bytes()));
    }
}
