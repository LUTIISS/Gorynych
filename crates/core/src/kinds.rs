//! What a file is, first by its name and, when it is opened, by its first bytes: a name can say anything.

use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Pdf,
    Picture,
    Markdown,
    Code,
    /// Other text, in no language that anybody knows.
    Text,
    Table,
    /// A text with pages, like those of Word.
    Document,
    Slides,
    Sound,
    Film,
    /// A page in HTML.
    Page,
    Archive,
    Folder,
    Other,
}

/// By the end of their names.
const ENDS: &[(Kind, &str)] = &[
    (Kind::Pdf, "pdf ai"),
    (
        Kind::Picture,
        "apng arw avif bmp cr2 cr3 dng exr gif heic heif hdr icns ico jp2 jpeg jpg nef orf png psb psd raf svg tga tif tiff webp",
    ),
    (Kind::Markdown, "markdown md mdown mdx"),
    (Kind::Table, "csv numbers ods tsv xls xlsb xlsm xlsx"),
    (Kind::Document, "doc docm docx dotx odt pages rtf rtfd"),
    (Kind::Slides, "key odp potx pps ppsx ppt pptm pptx"),
    (Kind::Sound, "aac aif aifc aiff caf flac m4a m4b mp3 oga ogg opus wav"),
    (Kind::Film, "avi m4v mkv mov mp4 mpeg mpg ogv webm"),
    (Kind::Page, "htm html xhtml"),
    (Kind::Archive, "7z bz2 cbz crate epub gz iso jar rar tar tbz tgz txz whl xz zip zst"),
    (
        Kind::Code,
        "astro bash bat c cc cjs clj cmake conf cpp cs css cts cxx dart diff editorconfig el ex exs fish \
         gitattributes gitignore go gql gradle graphql h hpp hs ini ipynb java js json json5 jsonc jsonl \
         jsx kt kts less lock lua m map mjs ml mm mts ndjson nix patch php pl plist po prisma proto ps1 \
         py r rb rs sass scala scss sh sol sql strings svelte swift tf toml ts tsx vim vue webmanifest \
         xml xsd xsl yaml yml zig zsh",
    ),
    (Kind::Text, "log srt text txt vtt"),
];

const CODE: &[&str] = &["Brewfile", "Dockerfile", "Gemfile", "Justfile", "Makefile", "Podfile", "Procfile", "Rakefile"];

/// The end of a name, in small letters.
pub fn end_of(name: &str) -> String {
    name.rsplit_once('.').map(|(_, end)| end.to_lowercase()).unwrap_or_default()
}

pub fn by_name(name: &str) -> Kind {
    let end = end_of(name);
    let known = ENDS.iter().find(|(_, ends)| ends.split(' ').any(|one| one == end)).map(|(kind, _)| *kind);
    known.unwrap_or(if CODE.contains(&name) { Kind::Code } else { Kind::Other })
}

/// Whether macOS may be asked to open it in the program that it belongs to. What is only read there: a file that a program
/// runs, a script or something that calls itself one, would be started by this.
pub fn opens_in_its_program(name: &str) -> bool {
    let is_read = |kind| matches!(kind, Kind::Pdf | Kind::Picture | Kind::Markdown | Kind::Table | Kind::Document);
    let is_seen = |kind| matches!(kind, Kind::Slides | Kind::Sound | Kind::Film | Kind::Page | Kind::Text);
    let kind = by_name(name);
    !end_of(name).is_empty() && (is_read(kind) || is_seen(kind))
}

/// A folder that every program shows as one file.
pub fn is_package(name: &str) -> bool {
    ["key", "numbers", "pages", "rtfd"].contains(&end_of(name).as_str())
}

/// What the first bytes say, where they say something. `None`: the name knows it better.
pub fn by_bytes(first: &[u8]) -> Option<Kind> {
    // Some programs write a few bytes of their own before the mark.
    let is_pdf = first[..first.len().min(1024)].windows(5).any(|part| part == b"%PDF-");
    let is_picture = matches!(
        first,
        [0x89, b'P', b'N', b'G', ..]
            | [0xff, 0xd8, 0xff, ..]
            | [b'G', b'I', b'F', b'8', ..]
            | [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..]
            | [b'I', b'I', 0x2a, 0, ..]
            | [b'M', b'M', 0, 0x2a, ..]
            | [b'8', b'B', b'P', b'S', ..]
            | [_, _, _, _, b'f', b't', b'y', b'p', b'h' | b'm', b'e' | b'i', ..]
            | [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', ..]
    );
    if is_pdf {
        Some(Kind::Pdf)
    } else if is_picture {
        Some(Kind::Picture)
    } else {
        None
    }
}

/// Whether these are the letters of somebody. A file that is cut in the middle of a letter is text as well.
pub fn is_text(first: &[u8]) -> bool {
    match first {
        [0xff, 0xfe, ..] | [0xfe, 0xff, ..] => true,
        _ if first.contains(&0) => false,
        _ => {
            // Old Russian texts are no UTF-8. What no text has are the signs that once moved a printer.
            let is_odd = |byte: &u8| *byte < 0x20 && !matches!(byte, b'\n' | b'\r' | b'\t' | 0x0c | 0x1b);
            first.iter().filter(|byte| is_odd(byte)).count() * 200 <= first.len()
        }
    }
}

/// As what a browser takes a sound or a film. `None`: it knows no such thing, or the file is not what it is called.
pub fn plays(kind: Kind, name: &str, first: &[u8]) -> Option<&'static str> {
    let end = end_of(name);
    let is_film = match kind {
        Kind::Film => true,
        Kind::Sound => false,
        _ => return None,
    };
    Some(match first {
        [_, _, _, _, b'f', b't', b'y', b'p', ..] if end == "mov" => "video/quicktime",
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => {
            if is_film {
                "video/mp4"
            } else {
                "audio/mp4"
            }
        }
        // Older films of QuickTime begin with what is in them.
        [_, _, _, _, b'm', b'o', b'o', b'v', ..]
        | [_, _, _, _, b'm', b'd', b'a', b't', ..]
        | [_, _, _, _, b'w', b'i', b'd', b'e', ..] => "video/quicktime",
        [0x1a, 0x45, 0xdf, 0xa3, ..] => "video/webm",
        [b'O', b'g', b'g', b'S', ..] => {
            if is_film {
                "video/ogg"
            } else {
                "audio/ogg"
            }
        }
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'A', b'V', b'E', ..] => "audio/wav",
        [b'F', b'O', b'R', b'M', _, _, _, _, b'A', b'I', b'F', ..] => "audio/aiff",
        [b'f', b'L', b'a', b'C', ..] => "audio/flac",
        [b'c', b'a', b'f', b'f', ..] => "audio/x-caf",
        [b'I', b'D', b'3', ..] => "audio/mpeg",
        [0xff, second, ..] if end == "aac" && second & 0xf0 == 0xf0 => "audio/aac",
        [0xff, second, ..] if second & 0xe0 == 0xe0 => "audio/mpeg",
        [0, 0, 1, 0xb3 | 0xba, ..] => "video/mpeg",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_known_by_its_name() {
        for (name, kind) in [
            ("RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf", Kind::Pdf),
            ("Снимок экрана.PNG", Kind::Picture),
            ("app.test.tsx", Kind::Code),
            ("Dockerfile", Kind::Code),
            (".gitignore", Kind::Code),
            ("README.md", Kind::Markdown),
            ("Смета.xlsx", Kind::Table),
            ("site.tar.gz", Kind::Archive),
            ("без конца", Kind::Other),
        ] {
            assert_eq!(by_name(name), kind, "{name}");
        }
    }

    #[test]
    fn a_film_is_what_is_in_it_and_nothing_else_plays() {
        for (name, first, media) in [
            ("a.mp4", &b"\0\0\0\x20ftypisom"[..], Some("video/mp4")),
            ("a.mov", b"\0\0\0\x14ftypqt  ", Some("video/quicktime")),
            ("a.m4a", b"\0\0\0\x20ftypM4A ", Some("audio/mp4")),
            ("a.mp3", b"ID3\x04\0\0", Some("audio/mpeg")),
            ("a.mp3", b"\xff\xfb\x90\x64", Some("audio/mpeg")),
            ("a.wav", b"RIFF\x24\0\0\0WAVEfmt ", Some("audio/wav")),
            ("a.webm", b"\x1a\x45\xdf\xa3", Some("video/webm")),
            // Called a film, and a page of the web.
            ("a.mp4", b"<!doctype html><script>", None),
            ("a.html", b"\0\0\0\x20ftypisom", None),
        ] {
            assert_eq!(plays(by_name(name), name, first), media, "{name}");
        }
    }

    #[test]
    fn nothing_that_runs_is_opened_in_its_program() {
        for name in ["Отчёт.pdf", "макет.psd", "Смета.xlsx", "заметка.txt", "ролик.mov", "index.html"]
        {
            assert!(opens_in_its_program(name), "{name}");
        }
        assert!(is_package("Доклад.key") && !is_package("Доклад.pdf"));
        for name in [
            "a.command",
            "a.sh",
            "a.py",
            "a.js",
            "a.terminal",
            "a.scpt",
            "a.app",
            "a.pkg",
            "a.dmg",
            "a.jar",
            "a.webloc",
            "a.workflow",
            "a.tool",
            "a.zip",
            "Makefile",
            "txt",
            "a",
        ] {
            assert!(!opens_in_its_program(name), "{name}");
        }
    }

    #[test]
    fn its_first_bytes_know_it_better() {
        for (first, kind) in [
            (&b"%PDF-1.7\n"[..], Some(Kind::Pdf)),
            (b"\n\n%PDF-1.4", Some(Kind::Pdf)),
            (b"\x89PNG\r\n\x1a\n", Some(Kind::Picture)),
            (b"\0\0\0\x18ftypheic", Some(Kind::Picture)),
            (b"\0\0\0\x18ftypavif", Some(Kind::Picture)),
            (b"\0\0\0\x18ftypmp42", None),
            (b"PK\x03\x04", None),
            (b"", None),
        ] {
            assert_eq!(by_bytes(first), kind, "{first:?}");
        }
        assert!(is_text("Привет\n".as_bytes()) && is_text(b"\xcf\xf0\xe8\xe2\xe5\xf2, 1251\r\n") && is_text(b""));
        assert!(is_text(&"Привет".as_bytes()[..3]), "cut in the middle of a letter");
        assert!(!is_text(b"\x7fELF\0\0") && !is_text(&[1, 2, 3, 4, 5, 6, 7, 8]));
    }
}
