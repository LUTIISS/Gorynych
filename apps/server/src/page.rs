//! The built page, inside the program itself.

use std::sync::{Arc, LazyLock};

use axum::Extension;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use rust_embed::RustEmbed;
use serde_json::Value;
use sha2::{Digest as _, Sha256};

use gorynych_core::language::{self, Language};

use crate::guard::{Pass, WINDOW, pass};
use crate::{Door, Server};

#[derive(RustEmbed)]
#[folder = "../../web/dist"]
struct Files;

/// Whom the page of a phone asks whether there is a net at all, while it cannot reach this Mac (web/src/way/way.ts).
const OTHERS: &str = "https://www.apple.com https://derp1.tailscale.com";
/// One page for every address, and a small one for the slate on the desktop.
const MAIN: &str = "index.html";
const SLATE: &str = "slate.html";

/// Agents write what is shown in the page. Nothing of theirs may run, and no picture of theirs may call out. The one script that
/// stands in the page itself is let in by what it says.
pub static RULES: LazyLock<HeaderValue> = LazyLock::new(|| {
    let page = Files::get(MAIN).map(|file| String::from_utf8_lossy(&file.data).into_owned());
    let own = scripts_in(&page.unwrap_or_default())
        .map(|script| format!(" 'sha256-{}'", STANDARD.encode(Sha256::digest(script))))
        .collect::<String>();
    let rules = format!(
        "default-src 'self'; connect-src 'self' {OTHERS}; script-src 'self'{own}; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    );
    HeaderValue::from_str(&rules).expect("only letters")
});

fn scripts_in(page: &str) -> impl Iterator<Item = &str> {
    page.split("<script>").skip(1).filter_map(|rest| Some(rest.split_once("</script>")?.0))
}

pub async fn page(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    let path = uri.path().trim_start_matches('/');
    let (path, file) = match Files::get(path) {
        Some(file) if !path.is_empty() => (path, file),
        _ if is_address(path) => {
            let own = file_of(path);
            match Files::get(own) {
                Some(file) => (own, file),
                None => return StatusCode::NOT_FOUND.into_response(),
            }
        }
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let kind = match path.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("webmanifest" | "json") => "application/manifest+json",
        _ => "application/octet-stream",
    };
    // Built files carry a hash in their names, so a new version has new names.
    let keep = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    let pressed = reads_brotli(&headers).then(|| Files::get(&format!("{path}.br"))).flatten();
    let is_pressed = pressed.is_some();
    let body = match path {
        MAIN | SLATE => {
            let page = spoken(&String::from_utf8_lossy(&file.data), language::now());
            Body::from(match pass(&server, door, &headers, false) {
                Pass::Yes(who) => {
                    let look = ["palette", "theme"].map(|name| (name, server.core.setting(name)));
                    dressed(&page, &look, who == WINDOW)
                }
                _ => page,
            })
        }
        "manifest.webmanifest" => Body::from(spoken(&String::from_utf8_lossy(&file.data), language::now())),
        _ => Body::from(pressed.unwrap_or(file).data),
    };
    let mut answer = ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, keep)], body).into_response();
    if is_pressed {
        answer.headers_mut().insert(header::CONTENT_ENCODING, HeaderValue::from_static("br"));
        answer.headers_mut().insert(header::VARY, HeaderValue::from_static("accept-encoding"));
    }
    answer
}

/// The script of the page is a quarter as large then (web/vite.config.ts), which a phone far away feels.
fn reads_brotli(headers: &HeaderMap) -> bool {
    let said = headers.get(header::ACCEPT_ENCODING).and_then(|value| value.to_str().ok()).unwrap_or_default();
    said.split(',').any(|one| one.split(';').next().is_some_and(|name| name.trim() == "br"))
}

fn file_of(address: &str) -> &'static str {
    if address == "slate" { SLATE } else { MAIN }
}

/// An address of the page itself, like /chat/1. A missing file is missing. Only the name of a skill may have a dot in it: the
/// page writes that as %2E, but whoever passes a link on may write it out.
fn is_address(path: &str) -> bool {
    path.starts_with("skills/") || !path.rsplit('/').next().unwrap_or_default().contains('.')
}

/// What stands in the page and in what a phone installs before any script runs. As it was built it is Russian. The page reads
/// from it in which language it has to begin.
fn spoken(page: &str, language: Language) -> String {
    const WORDS: [(&str, &str); 6] = [
        ("<html lang=\"ru\"", "<html lang=\"en\""),
        ("\"lang\": \"ru\"", "\"lang\": \"en\""),
        ("Mac отвечает медленно. Горыныч откроется сам.", "The Mac is slow to answer. Gorynych opens on its own."),
        ("Что сломалось", "What is broken"),
        ("Горыныч", "Gorynych"),
        ("Разговор с несколькими агентами сразу", "One chat with several agents at once"),
    ];
    match language {
        Language::Ru => page.to_owned(),
        Language::En => WORDS.iter().fold(page.to_owned(), |page, (ru, en)| page.replace(ru, en)),
    }
}

/// The page with the look the person has chosen from its first moment on. Its own settings come later, and until then
/// it would be seen in another color.
fn dressed(page: &str, look: &[(&str, Option<Value>)], in_the_app: bool) -> String {
    let is_word = |word: &str| (1..=20).contains(&word.len()) && word.bytes().all(|letter| letter.is_ascii_lowercase());
    let mut marks: String = look
        .iter()
        .filter_map(|(name, value)| {
            let word = value.as_ref()?.as_str().filter(|word| is_word(word))?;
            Some(format!(" data-{name}=\"{word}\""))
        })
        .collect();
    if in_the_app {
        marks.push_str(" data-app");
    }
    page.replacen("<html", &format!("<html{marks}"), 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_russian_is_left_in_an_english_page_before_its_script_runs() {
        let page = include_str!("../../../web/index.html");
        let slate = include_str!("../../../web/slate.html");
        let manifest = include_str!("../../../web/public/manifest.webmanifest");
        for whole in [page, slate, manifest] {
            assert_eq!(spoken(whole, Language::Ru), whole);
            let english = spoken(whole, Language::En);
            assert!(english.contains("Gorynych") && english.contains("\"en\""), "{english}");
            assert!(!english.chars().any(|letter| ('а'..='я').contains(&letter.to_lowercase().next().unwrap())));
        }
    }

    #[test]
    fn the_slate_of_the_companion_has_a_page_of_its_own_and_every_other_address_the_usual_one() {
        assert_eq!(["slate", "", "chat/1", "slate/1", "w/slate"].map(file_of), [SLATE, MAIN, MAIN, MAIN, MAIN]);
    }

    #[test]
    fn a_link_to_a_skill_leads_there_however_its_dots_are_written() {
        for page in [
            "",
            "chat/1",
            "skills",
            "skills/yours%3Agoal%2Emd",
            "skills/yours:goal.md",
            "skills/yours:goal.md/history/1.2",
        ] {
            assert!(is_address(page), "{page}");
        }
        for file in ["missing.js", "assets/old-1a2b.css", ".env", "chat/robots.txt"] {
            assert!(!is_address(file), "{file}");
        }
    }

    #[test]
    fn only_the_script_that_stands_in_our_own_page_may_run() {
        let rules = RULES.to_str().unwrap();
        let script = rules.split("; ").find(|rule| rule.starts_with("script-src")).unwrap();
        assert!(script.starts_with("script-src 'self'") && !script.contains("unsafe"), "{script}");
        // The slate has none that stands in it, so its rules are the same.
        assert_eq!(scripts_in(include_str!("../../../web/slate.html")).count(), 0);
        // Without a build of the page there is no script in it.
        let page = Files::get("index.html").unwrap();
        let page = std::str::from_utf8(&page.data).unwrap();
        assert_eq!(script.matches("'sha256-").count(), scripts_in(page).count());
        // It is known by its letters, so nothing in it may be put into the other language.
        assert!(scripts_in(&spoken(page, Language::En)).eq(scripts_in(page)));
        // As `openssl dgst -sha256 -binary | base64` says it of the words between the tags.
        assert_eq!(scripts_in("<script>a()</script><script src=\"/b.js\"></script>").collect::<Vec<_>>(), ["a()"]);
        assert_eq!(STANDARD.encode(Sha256::digest("a()")), "qVpDBgj7bpq5hMAcGp3AOc79J3Y1Z4HvySTwKrWDoy4=");
    }

    #[test]
    fn the_page_speaks_to_this_mac_and_to_two_others_that_say_whether_there_is_a_net() {
        let calls = RULES.to_str().unwrap().split("; ").find(|rule| rule.starts_with("connect-src")).unwrap();
        assert_eq!(calls, "connect-src 'self' https://www.apple.com https://derp1.tailscale.com");
    }

    #[test]
    fn only_who_can_read_a_pressed_file_gets_one() {
        let reads =
            |said: &str| reads_brotli(&HeaderMap::from_iter([(header::ACCEPT_ENCODING, said.parse().unwrap())]));
        // Safari and Chrome over https, and the window of the app over http.
        assert!(reads("gzip, deflate, br") && reads("gzip, deflate, br;q=0.9, zstd") && reads("br"));
        assert!(!reads("gzip, deflate") && !reads("") && !reads("brotli") && !reads_brotli(&HeaderMap::new()));
    }

    #[test]
    fn only_a_word_gets_into_the_page() {
        let look = |value: Value| dressed("<!doctype html><html lang=\"ru\">", &[("theme", Some(value))], false);
        assert_eq!(look("dark".into()), "<!doctype html><html data-theme=\"dark\" lang=\"ru\">");
        for value in ["\"><script>".into(), "".into(), "Dark".into(), 1.into(), Value::Null] {
            assert_eq!(look(value), "<!doctype html><html lang=\"ru\">");
        }
        assert_eq!(dressed("<html>", &[("palette", None)], true), "<html data-app>");
    }
}
