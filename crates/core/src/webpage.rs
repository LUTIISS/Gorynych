//! Pages in HTML that agents have made, for a locked frame. The frame itself lets nothing run and nothing load
//! (`apps/server/src/papers.rs`). Here is taken out what would call out all the same before any rule is asked, what would lead
//! away from the page, and what the frame would only stumble over. Styles and pictures that lie beside the page are put into it.

use std::collections::HashMap;

/// What has been read of the files beside the page, by the address that stands in it.
pub(crate) type Near = HashMap<String, Beside>;

pub(crate) enum Beside {
    Style(String),
    /// As an address with everything in it.
    Picture(String),
}

struct Tag<'a> {
    name: String,
    is_end: bool,
    attributes: Vec<(&'a str, Option<&'a str>)>,
    /// With the brackets.
    length: usize,
}

/// `<name a="b" c>`. `None`: it is only a sign for "less than".
fn read(text: &str) -> Option<Tag<'_>> {
    let bytes = text.as_bytes();
    let is_end = bytes.get(1) == Some(&b'/');
    let start = if is_end { 2 } else { 1 };
    if !bytes.get(start)?.is_ascii_alphabetic() {
        return None;
    }
    let is_over = |byte: u8| byte.is_ascii_whitespace() || byte == b'>' || byte == b'/';
    let mut at = start + bytes[start..].iter().position(|byte| is_over(*byte)).unwrap_or(bytes.len() - start);
    let name = text[start..at].to_ascii_lowercase();
    let mut attributes = Vec::new();
    loop {
        at += bytes[at..]
            .iter()
            .position(|byte| !byte.is_ascii_whitespace() && *byte != b'/')
            .unwrap_or(bytes.len() - at);
        if at >= bytes.len() {
            // Never closed: nothing of it is a page any more.
            return Some(Tag { name, is_end, attributes, length: bytes.len() });
        }
        if bytes[at] == b'>' {
            return Some(Tag { name, is_end, attributes, length: at + 1 });
        }
        let begin = at;
        // A name can begin with "=".
        at += 1;
        while at < bytes.len() && !is_over(bytes[at]) && bytes[at] != b'=' {
            at += 1;
        }
        let key = &text[begin..at];
        let next = at + bytes[at..].iter().position(|byte| !byte.is_ascii_whitespace()).unwrap_or(bytes.len() - at);
        if bytes.get(next) != Some(&b'=') {
            attributes.push((key, None));
            continue;
        }
        at = next + 1;
        at += bytes[at..].iter().position(|byte| !byte.is_ascii_whitespace()).unwrap_or(bytes.len() - at);
        let (from, to) = match bytes.get(at) {
            Some(quote @ (b'"' | b'\'')) => {
                let from = at + 1;
                let to = from + bytes[from..].iter().position(|byte| byte == quote).unwrap_or(bytes.len() - from);
                at = (to + 1).min(bytes.len());
                (from, to)
            }
            _ => {
                let from = at;
                while at < bytes.len() && !bytes[at].is_ascii_whitespace() && bytes[at] != b'>' {
                    at += 1;
                }
                (from, at)
            }
        };
        attributes.push((key, Some(&text[from..to])));
    }
}

impl<'a> Tag<'a> {
    fn value(&self, name: &str) -> Option<&'a str> {
        self.attributes.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).and_then(|(_, value)| *value)
    }

    /// With other attributes instead of its own.
    fn written(&self, change: impl Fn(&str, Option<&str>) -> Option<Option<String>>) -> String {
        let mut text = format!("<{}", self.name);
        for (key, value) in &self.attributes {
            // The value stays as it was written: it is escaped already, and only the quotes may be other ones.
            if let Some(value) = change(&key.to_ascii_lowercase(), *value) {
                text.push(' ');
                text.push_str(key);
                if let Some(value) = value {
                    text.push_str(&format!("=\"{}\"", value.replace('"', "&quot;")));
                }
            }
        }
        text.push('>');
        text
    }
}

/// An address of a file beside the page.
fn beside(address: &str) -> Option<&str> {
    let address = address.trim().split(['?', '#']).next()?;
    let is_other = address.is_empty() || address.starts_with('/') || address.contains(':') || address.contains('\\');
    (!is_other).then_some(address)
}

fn is_style(tag: &Tag) -> bool {
    tag.value("rel").is_some_and(|rel| rel.to_ascii_lowercase().split_whitespace().any(|one| one == "stylesheet"))
}

/// Where it ends, or the end of the page.
fn end_of(text: &str, name: &str) -> usize {
    let is_end = |at: &usize| {
        let after = text.as_bytes().get(at + 2..at + 2 + name.len());
        after.is_some_and(|after| after.eq_ignore_ascii_case(name.as_bytes()))
    };
    text.match_indices("</").map(|(at, _)| at).find(is_end).unwrap_or(text.len())
}

/// Files beside the page that it would like to have.
pub(crate) fn wanted(html: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        rest = &rest[at..];
        let Some(tag) = read(rest) else {
            rest = &rest[1..];
            continue;
        };
        let address = match tag.name.as_str() {
            "link" if is_style(&tag) => tag.value("href"),
            "img" => tag.value("src"),
            _ => None,
        };
        if let Some(address) = address.and_then(beside)
            && !found.iter().any(|known| known == address)
        {
            found.push(address.to_owned());
        }
        rest = &rest[tag.length..];
    }
    found
}

pub(crate) fn locked(html: &str, near: &Near) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(at) = rest.find('<') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        if rest.starts_with("<!--") {
            rest = rest[4..].find("-->").map_or("", |end| &rest[4 + end + 3..]);
            continue;
        }
        let Some(tag) = read(rest) else {
            // `<!doctype html>`, and signs of arithmetic.
            out.push('<');
            rest = &rest[1..];
            continue;
        };
        let (whole, behind) = rest.split_at(tag.length);
        rest = behind;
        match tag.name.as_str() {
            // With everything that stands in them.
            "script" | "iframe" | "object" | "applet" | "noframes" | "noembed" if !tag.is_end => {
                let end = end_of(rest, &tag.name);
                rest = &rest[end..];
                rest = read(rest).map_or("", |end| &rest[end.length..]);
            }
            "script" | "iframe" | "object" | "applet" | "noframes" | "noembed" => {}
            "link" => {
                let style = tag.value("href").filter(|_| is_style(&tag)).and_then(beside);
                if let Some(Beside::Style(style)) = style.and_then(|address| near.get(address)) {
                    // It cannot end the piece that it stands in.
                    out.push_str(&format!("<style>{}</style>", style.replace("</", "<\\/")));
                }
            }
            "meta" | "base" | "embed" | "frame" | "frameset" | "portal" | "param" => {}
            // Letters, whatever they look like.
            "style" | "title" | "textarea" | "xmp" if !tag.is_end => {
                let end = end_of(rest, &tag.name);
                out.push_str(whole);
                out.push_str(&rest[..end]);
                rest = &rest[end..];
            }
            // Only to another place of this very page.
            "a" | "area" if !tag.is_end => out.push_str(&tag.written(|key, value| match (key, value) {
                ("href", Some(address)) if address.trim_start().starts_with('#') => Some(value.map(str::to_owned)),
                ("href" | "ping" | "target" | "download", _) => None,
                _ => Some(value.map(str::to_owned)),
            })),
            "img" => out.push_str(&tag.written(|key, value| match (key, value) {
                ("src", Some(address)) if address.trim_start().starts_with("data:") => Some(value.map(str::to_owned)),
                ("src", Some(address)) => match beside(address).and_then(|address| near.get(address)) {
                    Some(Beside::Picture(picture)) => Some(Some(picture.clone())),
                    _ => None,
                },
                ("src" | "srcset", _) => None,
                _ => Some(value.map(str::to_owned)),
            })),
            _ => out.push_str(whole),
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_keeps_its_looks_and_loses_whatever_runs_leads_away_or_calls_out() {
        let near: Near = [
            ("style.css".into(), Beside::Style("h1 { color: red } </style><script>x</script>".into())),
            ("img/a b.png".into(), Beside::Picture("data:image/png;base64,AA==".into())),
        ]
        .into();
        let is = |html: &str| locked(html, &near);
        for (html, left) in [
            ("<!doctype html><h1 class='a'>Привет</h1>", "<!doctype html><h1 class='a'>Привет</h1>"),
            ("<p>1 < 2 && 3 > 2</p>", "<p>1 < 2 && 3 > 2</p>"),
            ("a<script>alert('</b>')</script>b", "ab"),
            ("a<SCRIPT src=\"https://x\"></SCRIPT >b", "ab"),
            ("a<script>never ended", "a"),
            ("<!-- <h1> -->x", "x"),
            ("<link rel=preconnect href=https://x><link rel='dns-prefetch' href='//x'>y", "y"),
            ("<meta http-equiv=refresh content='0;url=https://x'><base href=https://x>y", "y"),
            ("<iframe src=https://x>z</iframe>y", "y"),
            ("<a href='https://x' class=b>y</a>", "<a class=\"b\">y</a>"),
            ("<a href='#c'>y</a>", "<a href=\"#c\">y</a>"),
            ("<img src='https://x/a.png' alt='вид'>", "<img alt=\"вид\">"),
            ("<img src='data:image/png;base64,BB=='>", "<img src=\"data:image/png;base64,BB==\">"),
            ("<img src=\"img/a b.png\" width=5>", "<img src=\"data:image/png;base64,AA==\" width=\"5\">"),
            ("<style>a > b { content: '<script>' }</style>", "<style>a > b { content: '<script>' }</style>"),
            ("<title><script></title>x", "<title><script></title>x"),
        ] {
            assert_eq!(is(html), left, "{html}");
        }
        let styled = is("<link rel=\"stylesheet\" href=\"style.css?v=2\">x");
        assert_eq!(styled, "<style>h1 { color: red } <\\/style><script>x<\\/script></style>x");
        assert_eq!(is("<link rel=stylesheet href=other.css>x"), "x", "nobody has read this one");
    }

    #[test]
    fn it_says_which_files_beside_it_it_would_like_to_have() {
        let html = "<link rel=stylesheet href='style.css?v=2'><link rel=icon href=a.ico><img src=./img/a.png>\
            <img src=https://x/b.png><img src=/etc/c.png><img src=style.css><img src='file:///d.png'>";
        assert_eq!(wanted(html), ["style.css", "./img/a.png"]);
    }

    #[test]
    fn no_page_breaks_it() {
        for html in [
            "<",
            "<a",
            "<a b",
            "<a b=",
            "<a b='",
            "</",
            "<>",
            "<!--",
            "<script",
            "<style>",
            "<img src=\"",
            "я<я",
            "<a\u{0}>",
        ] {
            let _ = (locked(html, &Near::new()), wanted(html));
        }
        let begun = std::time::Instant::now();
        for many in ["<div ", "<style></style>", "<script>", "<!--", "</"] {
            let many = many.repeat(100_000);
            assert!(locked(&many, &Near::new()).len() <= many.len() * 2);
        }
        // Far too long also for a Mac that has much else to do.
        assert!(begun.elapsed().as_secs() < 20, "{:?}", begun.elapsed());
    }
}
