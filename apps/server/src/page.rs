//! The built page, inside the program itself.

use std::sync::Arc;

use axum::Extension;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use rust_embed::RustEmbed;
use serde_json::Value;

use gorynych_core::language::{self, Language};

use crate::guard::{Pass, WINDOW, pass};
use crate::{Door, Server};

#[derive(RustEmbed)]
#[folder = "../../web/dist"]
struct Files;

pub async fn page(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    let path = uri.path().trim_start_matches('/');
    let (path, file) = match Files::get(path) {
        Some(file) if !path.is_empty() => (path, file),
        _ if is_address(path) => match Files::get("index.html") {
            Some(file) => ("index.html", file),
            None => return StatusCode::NOT_FOUND.into_response(),
        },
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let kind = match path.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("webmanifest" | "json") => "application/manifest+json",
        _ => "application/octet-stream",
    };
    // Built files carry a hash in their names, so a new version has new names.
    let keep = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    let body = match path {
        "index.html" => {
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
        _ => Body::from(file.data),
    };
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, keep)], body).into_response()
}

/// An address of the page itself, like /chat/1. A missing file is missing. Only the name of a skill may have a dot in it: the
/// page writes that as %2E, but whoever passes a link on may write it out.
fn is_address(path: &str) -> bool {
    path.starts_with("skills/") || !path.rsplit('/').next().unwrap_or_default().contains('.')
}

/// What stands in the page and in what a phone installs before any script runs. As it was built it is Russian. The page reads
/// from it in which language it has to begin.
fn spoken(page: &str, language: Language) -> String {
    const WORDS: [(&str, &str); 4] = [
        ("<html lang=\"ru\"", "<html lang=\"en\""),
        ("\"lang\": \"ru\"", "\"lang\": \"en\""),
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
        let (page, manifest) =
            (include_str!("../../../web/index.html"), include_str!("../../../web/public/manifest.webmanifest"));
        for whole in [page, manifest] {
            assert_eq!(spoken(whole, Language::Ru), whole);
            let english = spoken(whole, Language::En);
            assert!(english.contains("Gorynych") && english.contains("\"en\""), "{english}");
            assert!(!english.chars().any(|letter| ('а'..='я').contains(&letter.to_lowercase().next().unwrap())));
        }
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
    fn only_a_word_gets_into_the_page() {
        let look = |value: Value| dressed("<!doctype html><html lang=\"ru\">", &[("theme", Some(value))], false);
        assert_eq!(look("dark".into()), "<!doctype html><html data-theme=\"dark\" lang=\"ru\">");
        for value in ["\"><script>".into(), "".into(), "Dark".into(), 1.into(), Value::Null] {
            assert_eq!(look(value), "<!doctype html><html lang=\"ru\">");
        }
        assert_eq!(dressed("<html>", &[("palette", None)], true), "<html data-app>");
    }
}
