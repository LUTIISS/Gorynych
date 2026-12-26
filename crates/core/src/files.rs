//! What the person puts beside the words of a message: pictures and other files. The page brings them, maybe from a
//! phone, so they are copied into the data of the app: `files/ID/NAME`, with what is known about it in `files/ID.json` and
//! a smaller copy of a large picture in `files/ID.jpg`. An agent sees a picture together with the message and is told
//! where everything lies.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result, bail, ensure};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::agent::Picture;
use crate::core::Core;
use crate::model::{Attachment, Extent};
use crate::{say, word};

pub const LARGEST: usize = 30 * 1024 * 1024;
/// A message with more would be too much for the programs, which send all of it to their makers.
const MOST: usize = 10;
/// A picture up to this size is shown as it is. Of a larger one the page makes a smaller copy, because the programs refuse
/// or shrink it, and a phone would load it for long.
const FITS: usize = 1_500_000;
const FITS_ACROSS: u32 = 2000;
pub const LARGEST_COPY: usize = 3 * 1024 * 1024;
/// What was chosen and never sent.
const UNSENT: Duration = Duration::from_secs(24 * 3600);

#[derive(Serialize, Deserialize)]
struct About {
    #[serde(flatten)]
    file: Attachment,
    /// The chat it was sent in. With that it stays until the chat is erased.
    #[serde(default)]
    chat: Option<String>,
    /// Chats that branch off from that one and have it as well. It stays as long as one of them does.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    branches: Vec<String>,
}

impl About {
    fn chats(&self) -> impl Iterator<Item = &String> {
        self.chat.iter().chain(&self.branches)
    }
}

/// To be handed to a page.
pub struct Kept {
    pub path: PathBuf,
    pub name: String,
    /// Only of a picture that every browser shows. Anything else is a file to be saved.
    pub media: Option<&'static str>,
}

const KINDS: [(&str, &str); 4] =
    [("image/png", "png"), ("image/jpeg", "jpg"), ("image/gif", "gif"), ("image/webp", "webp")];

/// By the first bytes: a name can say anything.
pub fn media(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// How large a picture is, as it says of itself. The page keeps the room for it before it has come.
fn extent(bytes: &[u8]) -> Option<Extent> {
    let big = |at: usize| -> Option<u32> { Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?).into()) };
    let little =
        |at: usize| -> Option<u32> { Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?).into()) };
    let (width, height) = match media(bytes)? {
        "image/png" => {
            let long = |at: usize| -> Option<u32> { Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?)) };
            (long(16)?, long(20)?)
        }
        "image/gif" => (little(6)?, little(8)?),
        "image/jpeg" => {
            // Pieces follow each other, each with its length, and one of them has the size.
            let mut at = 2;
            loop {
                match (bytes.get(at)?, bytes.get(at + 1)?) {
                    (0xff, 0xff) => at += 1,
                    // Here the picture itself begins.
                    (0xff, 0xda) => return None,
                    (0xff, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) => {
                        break (big(at + 7)?, big(at + 5)?);
                    }
                    (0xff, _) => at += 2 + big(at + 2)? as usize,
                    _ => return None,
                }
            }
        }
        _ => match bytes.get(12..16)? {
            b"VP8 " => (little(26)? & 0x3fff, little(28)? & 0x3fff),
            b"VP8L" => {
                let both = little(21)? | (little(23)? << 16);
                ((both & 0x3fff) + 1, ((both >> 14) & 0x3fff) + 1)
            }
            b"VP8X" => {
                let long =
                    |at: usize| -> Option<u32> { Some((little(at)? | (u32::from(*bytes.get(at + 2)?) << 16)) + 1) };
                (long(24)?, long(27)?)
            }
            _ => return None,
        },
    };
    Some(Extent { width, height }).filter(Extent::is_real)
}

/// Whether this file in the data of the app was sent in this chat.
pub(crate) fn is_of(chat: &str, data: &Path, file: &Path) -> bool {
    let shelf = Shelf(data.join("files"));
    let id = file.strip_prefix(&shelf.0).ok().and_then(|inside| inside.components().next()?.as_os_str().to_str());
    id.and_then(|id| shelf.about(id).ok()).is_some_and(|about| about.chats().any(|known| known == chat))
}

/// Safe as the name of a file and between the words for an agent.
fn plain(name: &str) -> String {
    let is_bad = |letter: char| letter.is_control() || "/\\:<>\"".contains(letter);
    let name: String = name.chars().map(|letter| if is_bad(letter) { '-' } else { letter }).collect();
    let name = name.trim().trim_start_matches('.');
    let (body, end) = match name.rsplit_once('.') {
        Some((body, end)) if !body.is_empty() && end.chars().count() <= 10 => (body, format!(".{end}")),
        _ => (name, String::new()),
    };
    let body: String = body.chars().take(80).collect();
    if body.is_empty() { say!("файл{end}", "file{end}") } else { format!("{body}{end}") }
}

struct Shelf(PathBuf);

impl Shelf {
    /// Only our own ids lead to a file.
    fn at(&self, id: &str) -> Result<PathBuf> {
        let id = Uuid::parse_str(id).ok().context(word!("Такого файла нет", "There is no such file"))?;
        Ok(self.0.join(id.to_string()))
    }

    fn about(&self, id: &str) -> Result<About> {
        let said = std::fs::read(self.at(id)?.with_extension("json"))
            .ok()
            .context(word!("Такого файла больше нет", "This file is gone"))?;
        Ok(serde_json::from_slice(&said)?)
    }

    fn write(&self, about: &About) -> Result<()> {
        Ok(std::fs::write(self.at(&about.file.id)?.with_extension("json"), serde_json::to_vec(about)?)?)
    }

    fn path(&self, file: &Attachment) -> Result<PathBuf> {
        Ok(self.at(&file.id)?.join(&file.name))
    }

    /// Its end says what it is, because Codex is given the path and may look at nothing else.
    fn copies(&self, id: &str) -> Result<impl Iterator<Item = PathBuf>> {
        let place = self.at(id)?;
        Ok(KINDS.into_iter().map(move |(_, end)| place.with_extension(end)))
    }

    fn drop(&self, id: &str) -> Result<()> {
        let place = self.at(id)?;
        let _ = std::fs::remove_dir_all(&place);
        for copy in self.copies(id)? {
            let _ = std::fs::remove_file(copy);
        }
        // The last, so that what is left after a failure is found again.
        let _ = std::fs::remove_file(place.with_extension("json"));
        Ok(())
    }

    /// The bytes to be shown, or nothing if it is no picture.
    fn shown(&self, file: &Attachment) -> Option<(PathBuf, Vec<u8>, &'static str)> {
        file.picture?;
        let copy = self.copies(&file.id).ok()?.find(|copy| copy.exists());
        let path = copy.or_else(|| self.path(file).ok())?;
        let bytes = std::fs::read(&path).ok()?;
        let media = media(&bytes)?;
        Some((path, bytes, media))
    }
}

impl Core {
    fn files(&self) -> Shelf {
        Shelf(self.data().join("files"))
    }

    /// Keeps a copy. `picture`: how large it is when a browser could draw it. If the answer has no `picture` all the same, a
    /// smaller copy is wanted (`keep_copy`).
    pub fn keep_file(&self, name: &str, bytes: &[u8], picture: Option<Extent>) -> Result<Attachment> {
        ensure!(!bytes.is_empty(), word!("Файл пустой", "The file is empty"));
        ensure!(
            bytes.len() <= LARGEST,
            word!(
                "Файл больше 30 МБ. Напиши путь к нему, если он лежит на этом Mac",
                "The file is larger than 30 MB. Write its path if it is on this Mac"
            )
        );
        let files = self.files();
        let fits = |extent: &Extent| extent.width.max(extent.height) <= FITS_ACROSS && extent.is_real();
        let picture = picture.filter(|extent| fits(extent) && bytes.len() <= FITS && media(bytes).is_some());
        let id = Uuid::new_v4().to_string();
        let file = Attachment { id: id.clone(), name: plain(name), size: bytes.len() as u64, picture };
        let about = About { file, chat: None, branches: Vec::new() };
        let keep = || -> Result<()> {
            std::fs::create_dir_all(files.at(&id)?)?;
            files.write(&about)?;
            Ok(std::fs::write(files.path(&about.file)?, bytes)?)
        };
        if let Err(problem) = keep() {
            files.drop(&id)?;
            return Err(problem.context(word!("Файл не сохранился", "The file could not be saved")));
        }
        Ok(about.file)
    }

    /// A picture out of a conversation that was led somewhere else. `None`: no browser would show it.
    pub(crate) fn keep_picture(&self, bytes: &[u8]) -> Option<Attachment> {
        let (_, end) = KINDS.into_iter().find(|(name, _)| Some(*name) == media(bytes))?;
        self.keep_file(&say!("картинка.{end}", "picture.{end}"), bytes, Some(extent(bytes)?)).ok()
    }

    /// A smaller copy of a picture, made by a browser, for the page and for the programs.
    pub fn keep_copy(&self, id: &str, bytes: &[u8], extent: Extent) -> Result<Attachment> {
        let end = media(bytes).and_then(|media| KINDS.into_iter().find(|(name, _)| *name == media)).map(|(_, end)| end);
        let end = end
            .filter(|_| bytes.len() <= LARGEST_COPY && extent.is_real())
            .context(word!("Это не картинка", "That is not a picture"))?;
        let files = self.files();
        let mut about = files.about(id)?;
        ensure!(about.chat.is_none(), word!("Этот файл уже отправлен", "This file has already been sent"));
        std::fs::write(files.at(id)?.with_extension(end), bytes)
            .context(word!("Файл не сохранился", "The file could not be saved"))?;
        about.file.picture = Some(extent);
        files.write(&about)?;
        Ok(about.file)
    }

    /// The person has taken it back before it was sent.
    pub fn drop_file(&self, id: &str) -> Result<()> {
        let files = self.files();
        if files.about(id).is_ok_and(|about| about.chat.is_some()) {
            bail!(word!("Этот файл уже отправлен", "This file has already been sent"));
        }
        files.drop(id)
    }

    /// `small`: what is shown in the chat. Otherwise the file as it came.
    pub fn kept_file(&self, id: &str, small: bool) -> Result<Kept> {
        let files = self.files();
        let file = files.about(id)?.file;
        if small && let Some((path, _, media)) = files.shown(&file) {
            return Ok(Kept { path, name: file.name, media: Some(media) });
        }
        let path = files.path(&file)?;
        let mut first = [0; 16];
        let mut open =
            std::fs::File::open(&path).ok().context(word!("Такого файла больше нет", "This file is gone"))?;
        let read = std::io::Read::read(&mut open, &mut first)?;
        Ok(Kept { path, name: file.name, media: media(&first[..read]) })
    }

    /// One that has not been sent yet, as the page knows it.
    pub fn attachment(&self, id: &str) -> Result<Attachment> {
        Ok(self.files().about(id)?.file)
    }

    /// Before anything is made of a message: whether it can have these files.
    pub(crate) fn look_at_files(&self, ids: &[String]) -> Result<()> {
        ensure!(
            ids.len() <= MOST,
            say!("К сообщению можно приложить до {MOST} файлов", "A message can have up to {MOST} files")
        );
        ids.iter().try_for_each(|id| self.files().about(id).map(|_| ()))
    }

    pub(crate) fn known_file(&self, id: &str) -> Option<Attachment> {
        self.files().about(id).ok().map(|about| about.file)
    }

    /// From now on they belong to the chat.
    pub(crate) fn give_files(&self, ids: &[String], chat: &str) -> Result<Vec<Attachment>> {
        self.look_at_files(ids)?;
        let files = self.files();
        let give = |id: &String| {
            let mut about = files.about(id)?;
            // A message that was not delivered is sent again, with the same files.
            if !about.chats().any(|known| known == chat) {
                ensure!(
                    about.chat.is_none(),
                    word!("Этот файл уже в другом чате", "This file is already in another chat")
                );
                about.chat = Some(chat.to_owned());
                files.write(&about)?;
            }
            Ok(about.file)
        };
        ids.iter().map(give).collect()
    }

    /// A chat that branches off, or that has come from somewhere else, has the files of the messages it begins with.
    pub(crate) fn share_files<'a>(&self, shared: impl Iterator<Item = &'a Attachment>, chat: &str) -> Result<()> {
        let files = self.files();
        for file in shared {
            // One that is gone is gone in both.
            let Ok(mut about) = files.about(&file.id) else { continue };
            if !about.chats().any(|known| known == chat) {
                if about.chat.is_some() {
                    about.branches.push(chat.to_owned());
                } else {
                    about.chat = Some(chat.to_owned());
                }
                files.write(&about)?;
            }
        }
        Ok(())
    }

    /// Of a message that was never said.
    pub(crate) fn lose_file(&self, id: &str) {
        let _ = self.files().drop(id);
    }

    /// Where the files of a message lie, for the words to an agent.
    pub(crate) fn paths_of(&self, files: &[Attachment]) -> Vec<PathBuf> {
        files.iter().filter_map(|file| self.files().path(file).ok()).collect()
    }

    /// What an agent sees by itself.
    pub(crate) fn pictures_of(&self, files: &[Attachment]) -> Vec<Picture> {
        let see = |(path, bytes, media)| Picture { path, media, data: BASE64.encode::<Vec<u8>>(bytes) };
        files.iter().filter_map(|file| self.files().shown(file)).map(see).collect()
    }

    /// Those of chats that are gone, and those that were never sent. `begun`: they lie beside words that wait to be sent.
    pub(crate) fn tidy_files(&self, is_there: impl Fn(&str) -> bool, begun: &HashSet<String>) {
        let files = self.files();
        let Ok(all) = std::fs::read_dir(&files.0) else { return };
        let is_old = |path: &Path| {
            let changed = path.metadata().and_then(|about| about.modified()).unwrap_or(SystemTime::now());
            changed.elapsed().is_ok_and(|age| age > UNSENT)
        };
        for path in
            all.flatten().map(|entry| entry.path()).filter(|path| path.extension().is_some_and(|end| end == "json"))
        {
            let Some(id) = path.file_stem().and_then(|name| name.to_str()) else { continue };
            let is_wanted = match files.about(id) {
                Ok(about) if about.chat.is_some() => about.chats().any(|chat| is_there(chat)),
                _ => begun.contains(id) || !is_old(&path),
            };
            if !is_wanted {
                let _ = files.drop(id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_leads_nowhere_and_ends_as_it_did() {
        for (given, kept) in [
            ("Снимок экрана 2026-12-24 в 10.00.00.png", "Снимок экрана 2026-12-24 в 10.00.00.png"),
            ("../../.ssh/config", "-..-.ssh-config"),
            ("a\n</attached>.txt", "a---attached-.txt"),
            (".env", "env"),
            ("...", "файл"),
            ("", "файл"),
        ] {
            assert_eq!(plain(given), kept, "{given:?}");
        }
        let long = plain(&format!("{}.jpeg", "я".repeat(300)));
        assert!(long.ends_with(".jpeg") && long.chars().count() < 100, "{long}");
    }

    #[test]
    fn a_picture_is_known_by_its_bytes() {
        assert_eq!(media(b"\x89PNG\r\n\x1a\n...."), Some("image/png"));
        assert_eq!(media(b"\xff\xd8\xff\xe0...."), Some("image/jpeg"));
        assert_eq!(media(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        // Each of them says in its own way how large it is.
        let of = |bytes: &[u8]| extent(bytes).map(|Extent { width, height }| (width, height));
        assert_eq!(of(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\x20\0\0\x02\x58"), Some((800, 600)));
        assert_eq!(of(b"GIF89a\x20\x03\x58\x02"), Some((800, 600)));
        let jpeg = b"\xff\xd8\xff\xe0\0\x04\0\0\xff\xc4\0\x03\0\xff\xff\xc2\0\x0b\x08\x02\x58\x03\x20\x03";
        assert_eq!(of(jpeg), Some((800, 600)));
        assert_eq!(of(&jpeg[..20]), None, "cut off before it was told");
        let webp = |kind: &[u8], rest: &[u8]| of(&[&b"RIFF\0\0\0\0WEBP"[..], kind, b"\0\0\0\0", rest].concat());
        assert_eq!(webp(b"VP8 ", b"\0\0\0\x9d\x01\x2a\x20\x03\x58\x02"), Some((800, 600)));
        assert_eq!(webp(b"VP8L", b"\x2f\x1f\xc3\x95\0"), Some((800, 600)));
        assert_eq!(webp(b"VP8X", b"\0\0\0\0\x1f\x03\0\x57\x02\0"), Some((800, 600)));
        assert_eq!(webp(b"WHAT", b"\0\0\0\0\x1f\x03\0\x57\x02\0"), None);
        for other in [&b"<svg onload=alert(1)>"[..], b"<html>", b"RIFF\0\0\0\0WAVEfmt ", b"%PDF-1.7", b""] {
            assert_eq!(media(other), None);
        }
    }
}
