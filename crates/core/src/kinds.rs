//! What a file is, first by its name and, when it is opened, by its first bytes: a name can say anything.

use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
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
    fn nothing_that_runs_is_opened_in_its_program() {
        for name in ["Отчёт.pdf", "макет.psd", "Смета.xlsx", "заметка.txt", "ролик.mov", "index.html"]
        {
            assert!(opens_in_its_program(name), "{name}");
        }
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
