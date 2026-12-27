//! A dictation that comes in pieces, while somebody is still speaking. So the text is there soon after the last word, however
//! long it was, and the page can show what has been understood until now.
//!
//! The page says with every piece where it begins, and hears how much has arrived. What comes twice is not taken twice, and
//! behind a gap nothing is taken. Of a dictation that is not known here nothing has arrived: the page keeps all of it until it
//! has the text, and sends it once more. So neither a way that breaks nor a new start of the app costs anybody a word.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail, ensure};
use serde::Serialize;
use tokio::sync::{Notify, watch};
use tokio::task::AbortHandle;
use tokio::time::timeout;

use crate::core::Core;
use crate::dictation::{RATE, tail};
use crate::small::larger;
use crate::voice::{LONGEST, Scribe, check_language};
use crate::{trail, word};

/// How long the next piece is waited for, and how long the text is kept for a page that has not got the answer.
const PATIENCE: Duration = Duration::from_secs(3 * 60);
/// So many letters of a text that may still change go to the page. Nobody looks further back while they speak.
const SHOWN: usize = 2000;
/// How long the last piece waits for the whole text. After that the page asks again, so it notices soon when its way is broken.
const ANSWER: Duration = Duration::from_secs(8);

/// Everybody who is speaking at this moment.
pub type Speakers = Mutex<HashMap<String, (Arc<Speaker>, AbortHandle)>>;

pub struct Piece {
    /// Which sample of the dictation it begins with.
    pub at: usize,
    pub sound: Vec<i16>,
    /// Nothing more comes.
    pub is_last: bool,
    /// The text that the page has already.
    pub seen: Option<u32>,
    /// Heard with the first piece.
    pub language: String,
    pub words: String,
}

impl Piece {
    /// The samples as they come from a page: 16 bits each, or in a quarter of their size (`small.rs`).
    pub fn samples(bytes: &[u8], are_small: bool) -> Result<Vec<i16>> {
        let as_they_are = || Some(bytes.as_chunks().0.iter().copied().map(i16::from_le_bytes).collect());
        let samples = if are_small { larger(bytes) } else { as_they_are() };
        samples.context(word!("Это не запись голоса", "That is not a recording of a voice"))
    }
}

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Taken {
    /// So many samples have arrived without a gap.
    pub have: usize,
    /// What was understood until now, of a long one the end. Missing when the page knows it already (`seen`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Which text that is, counted from the first one.
    pub version: u32,
    /// Nothing more comes, and this is all of it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub done: bool,
    /// The model is still on its way into memory.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub loading: bool,
}

/// Somebody who is speaking.
#[derive(Default)]
pub struct Speaker {
    inbox: Mutex<Inbox>,
    comes: Notify,
    said: watch::Sender<Said>,
}

#[derive(Default)]
struct Inbox {
    have: usize,
    /// What has arrived and was not looked at yet.
    fresh: Vec<i16>,
    is_over: bool,
}

#[derive(Clone, Default)]
struct Said {
    text: String,
    version: u32,
    /// Nothing more comes of it, and in the second case this is why.
    end: Option<Result<(), String>>,
}

impl Speaker {
    fn inbox(&self) -> MutexGuard<'_, Inbox> {
        self.inbox.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Says how much there is now.
    fn take(&self, piece: &Piece) -> Result<usize> {
        let mut inbox = self.inbox();
        let end = piece.at + piece.sound.len();
        ensure!(
            end <= LONGEST / 2,
            word!("Запись слишком длинная, больше получаса", "The recording is too long, more than half an hour")
        );
        if piece.at <= inbox.have {
            // One that the page has given up may come after all, and later than the last one.
            let known = inbox.have - piece.at;
            inbox.fresh.extend(piece.sound.iter().skip(known));
            inbox.have = inbox.have.max(end);
            inbox.is_over |= piece.is_last;
            self.comes.notify_one();
        }
        Ok(inbox.have)
    }

    /// What has come since the last time, and whether it was all.
    async fn next(&self) -> (Vec<i16>, bool) {
        loop {
            {
                let mut inbox = self.inbox();
                if !inbox.fresh.is_empty() || inbox.is_over {
                    return (std::mem::take(&mut inbox.fresh), inbox.is_over);
                }
            }
            self.comes.notified().await;
        }
    }

    /// What somebody sees while they speak.
    fn shows(&self, text: String) {
        self.said.send_if_modified(|said| {
            let is_new = said.text != text;
            if is_new {
                (said.text, said.version) = (text, said.version + 1);
            }
            is_new
        });
    }

    /// Writes down what comes, for as long as something does.
    async fn write_along(&self, core: &Core, language: &str, words: &str) -> Result<String> {
        let mut scribe = Scribe::new(core, language, words);
        let mut rested = Instant::now();
        let (begun, mut samples) = (Instant::now(), 0);
        let (mut model, mut first) = (None, None);
        loop {
            let (fresh, is_over) = timeout(PATIENCE, self.next()).await.context("nobody speaks any more")?;
            scribe.hear(&fresh).await?;
            samples += fresh.len();
            model.get_or_insert_with(|| begun.elapsed());
            if is_over {
                let ended = Instant::now();
                let text = scribe.finish().await?;
                tell_how_long(samples, model, first, ended.elapsed());
                return Ok(text);
            }
            let mut is_new = false;
            while scribe.read(false).await? {
                is_new = true;
                self.shows(scribe.text());
            }
            // Half of the time the graphics card is left to others, however slow it is.
            let looks = Instant::now();
            if !is_new && looks >= rested && scribe.glance().await? {
                rested = Instant::now() + looks.elapsed();
                self.shows(scribe.text());
            }
            if first.is_none() && !scribe.text().is_empty() {
                first = Some(begun.elapsed());
            }
        }
    }
}

/// For the report, when somebody says that the words come late (`trail.rs`). Not one of the words is in it.
fn tell_how_long(samples: usize, model: Option<Duration>, first: Option<Duration>, end: Duration) {
    let after = |time: Option<Duration>| {
        time.map_or_else(|| "never".to_owned(), |time| format!("after {} ms", time.as_millis()))
    };
    let (seconds, model, first, end) = (samples / RATE, after(model), after(first), end.as_millis());
    trail::step(
        "voice",
        &format!(
            "{seconds} s of speech, the model {model}, the first words {first}, all of them {end} ms after the last one"
        ),
    );
}

impl Core {
    /// A piece of what somebody is saying. The last one is answered with the whole text, if that does not take too long.
    pub async fn hear_on(self: &Arc<Self>, id: &str, piece: Piece) -> Result<Taken> {
        let Some(speaker) = self.speaker(id, &piece)? else {
            return Ok(Taken { have: 0, text: None, version: 0, done: false, loading: false });
        };
        let have = speaker.take(&piece)?;
        let mut said = speaker.said.subscribe();
        if piece.is_last && have == piece.at + piece.sound.len() {
            let _ = timeout(ANSWER, said.wait_for(|said| said.end.is_some())).await;
        }
        let Said { text, version, end } = said.borrow().clone();
        if let Some(Err(problem)) = end {
            // The page may try it once more, and then it begins anew.
            self.hear_no_more(id);
            bail!(problem);
        }
        let done = end.is_some();
        // Every piece is answered, ten times a second, and most of the time nothing is new.
        let text = if done { text } else { tail(&text, SHOWN).to_owned() };
        let text = (done || piece.seen != Some(version)).then_some(text);
        let loading = !self.hearing().as_ref().is_some_and(|ear| ear.is_ready());
        Ok(Taken { have, text, version, done, loading })
    }

    /// Nobody wants to have it written down any more.
    pub fn hear_no_more(&self, id: &str) {
        if let Some((_, work)) = self.known().remove(id) {
            work.abort();
        }
    }

    fn known(&self) -> MutexGuard<'_, HashMap<String, (Arc<Speaker>, AbortHandle)>> {
        self.speakers().lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The one that this piece comes from, a new one with the first piece, and nobody when others were lost before it.
    fn speaker(self: &Arc<Self>, id: &str, piece: &Piece) -> Result<Option<Arc<Speaker>>> {
        let mut speakers = self.known();
        if let Some((speaker, _)) = speakers.get(id) {
            return Ok(Some(speaker.clone()));
        }
        if piece.at > 0 {
            return Ok(None);
        }
        let Piece { language, words, .. } = piece;
        check_language(language)?;
        let speaker = Arc::new(Speaker::default());
        let work = {
            let (core, speaker, id) = (self.clone(), speaker.clone(), id.to_owned());
            let (language, words) = (language.clone(), words.clone());
            tokio::spawn(async move {
                let written = speaker.write_along(&core, &language, &words).await;
                speaker.said.send_modify(|said| {
                    let end = written.map(|text| (said.text, said.version) = (text, said.version + 1));
                    said.end = Some(end.map_err(|problem| format!("{problem:#}")));
                });
                drop(speaker);
                tokio::time::sleep(PATIENCE).await;
                core.known().remove(&id);
            })
        };
        speakers.insert(id.to_owned(), (speaker.clone(), work.abort_handle()));
        Ok(Some(speaker))
    }
}
