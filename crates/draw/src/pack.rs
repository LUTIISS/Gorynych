//! Files that are a zip inside: those of Office and those of Pages, Numbers and Keynote.

use std::io::{Cursor, Read as _};

use zip::ZipArchive;

use crate::No;
use crate::table::is_locked;

/// Unpacked, all of it. A deck full of photographs has a fifth of this.
const MOST: u64 = 1024 * 1024 * 1024;
const MOST_ENTRIES: usize = 20_000;
/// Of the picture that a program puts into its file for others.
const LARGEST_COVER: u64 = 64 * 1024 * 1024;

fn open(bytes: &'static [u8]) -> Result<ZipArchive<Cursor<&'static [u8]>>, No> {
    ZipArchive::new(Cursor::new(bytes)).map_err(|_| No::Broken)
}

/// Whether macOS may be asked to read this file of Office. It does so in a program of its own that nobody here holds, so a file
/// that is small and becomes endless has to be found before. Says how many files there are in it.
pub fn is_sound(bytes: &'static [u8]) -> Result<Vec<u8>, No> {
    if is_locked(bytes) {
        return Err(No::Locked);
    }
    // Older files, and those in RTF, are no archives, and as large as they are.
    if !bytes.starts_with(b"PK") {
        return Ok(b"0".to_vec());
    }
    let mut pack = open(bytes)?;
    if pack.len() > MOST_ENTRIES {
        return Err(No::TooMuch);
    }
    let mut left = MOST;
    let mut buffer = vec![0; 64 * 1024];
    for at in 0..pack.len() {
        let mut entry = pack.by_index(at).map_err(|_| No::Broken)?;
        // What it says of its size can be a lie, so it is unpacked and thrown away.
        loop {
            let read = entry.read(&mut buffer).map_err(|_| No::Broken)? as u64;
            if read == 0 {
                break;
            }
            left = left.checked_sub(read).ok_or(No::TooMuch)?;
        }
    }
    Ok(pack.len().to_string().into_bytes())
}

/// Pages, Numbers and Keynote keep to themselves how their files are written, and put a picture of the first page into them. The
/// older ones have all pages there, as a PDF.
pub fn cover(bytes: &'static [u8]) -> Result<Vec<u8>, No> {
    let mut pack = open(bytes)?;
    for name in ["QuickLook/Preview.pdf", "preview.jpg", "QuickLook/Thumbnail.jpg", "preview-web.jpg"] {
        let Ok(entry) = pack.by_name(name) else { continue };
        let mut cover = Vec::new();
        entry.take(LARGEST_COVER + 1).read_to_end(&mut cover).map_err(|_| No::Broken)?;
        if cover.len() as u64 > LARGEST_COVER {
            return Err(No::TooMuch);
        }
        if !cover.is_empty() {
            return Ok(cover);
        }
    }
    Err(No::Unknown)
}
