//! What is taken out of the page that Quick Look has made, before anybody looks at it.

use std::collections::HashSet;
use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::path::Path;

/// What could lead out of the page or call somebody before any rule is asked. Quick Look writes nothing of it, and should a file
/// ever find a way to, it ends here.
const WAYS_OUT: &[&str] = &["base", "embed", "form", "frame", "iframe", "link", "meta", "object"];

pub fn without_ways_out(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let name = rest[1..].split(|letter: char| !letter.is_ascii_alphanumeric()).next().unwrap_or_default();
        let end = if WAYS_OUT.iter().any(|way| way.eq_ignore_ascii_case(name)) {
            rest.find('>').map_or(rest.len(), |end| end + 1)
        } else {
            out.push('<');
            1
        };
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
}

const SLIDE: &str = "<div class=\"slide\"";

/// Quick Look draws a shape of a slide twice now and then, and the second one lies over the words. It is the same picture at the
/// same place, so only the first of them stays.
pub fn without_twins(html: &str, folder: &Path) -> String {
    let mut out = String::with_capacity(html.len());
    for (at, slide) in html.split(SLIDE).enumerate() {
        if at > 0 {
            out.push_str(SLIDE);
        }
        let mut seen = HashSet::new();
        let mut rest = slide;
        while let Some(start) = rest.find("<img ") {
            out.push_str(&rest[..start]);
            rest = &rest[start..];
            let end = rest.find('>').map_or(rest.len(), |end| end + 1);
            let image = &rest[..end];
            rest = &rest[end..];
            if picture(image, folder).is_none_or(|what| seen.insert((what, value(image, "style").map(str::to_owned)))) {
                out.push_str(image);
            }
        }
        out.push_str(rest);
    }
    out
}

fn value<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let start = tag.find(&format!(" {name}=\""))? + name.len() + 3;
    tag[start..].split('"').next()
}

/// By what is in it: each of the twins is a file of its own.
fn picture(tag: &str, folder: &Path) -> Option<u64> {
    let bytes = std::fs::read(folder.join(Path::new(value(tag, "src")?).file_name()?)).ok()?;
    let mut hash = DefaultHasher::new();
    bytes.hash(&mut hash);
    Some(hash.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_leads_out_of_a_page_of_office() {
        let page = "<html><head><meta charset=\"utf-8\"><LINK rel=preconnect href=http://x><title>1 < 2</title></head>\
            <body><iframe src=\"http://x\"></iframe><p>Слова</p><linking></body>";
        let left = "<html><head><title>1 < 2</title></head><body></iframe><p>Слова</p><linking></body>";
        assert_eq!(without_ways_out(page), left);
        assert_eq!(without_ways_out("<meta http-equiv=refresh"), "");
    }

    #[test]
    fn a_shape_that_was_drawn_twice_is_there_once() {
        let dir = tempfile::tempdir().unwrap();
        for (name, words) in [("a.pdf", "one"), ("b.pdf", "one"), ("c.pdf", "other")] {
            std::fs::write(dir.path().join(name), words).unwrap();
        }
        let html = "<body><div class=\"slide\"><img src=\"a.pdf\" style=\"top:1\"><p>Слова</p><img src=\"b.pdf\" style=\"top:1\">\
            <img src=\"b.pdf\" style=\"top:9\"><img src=\"c.pdf\" style=\"top:1\"></div>\
            <div class=\"slide\"><img src=\"a.pdf\" style=\"top:1\"></div></body>";
        let left = "<body><div class=\"slide\"><img src=\"a.pdf\" style=\"top:1\"><p>Слова</p>\
            <img src=\"b.pdf\" style=\"top:9\"><img src=\"c.pdf\" style=\"top:1\"></div>\
            <div class=\"slide\"><img src=\"a.pdf\" style=\"top:1\"></div></body>";
        assert_eq!(without_twins(html, dir.path()), left);
        assert_eq!(without_twins("<p>Слова</p>", dir.path()), "<p>Слова</p>");
    }
}
