//! Words that were spoken. The page records them, on the Mac or on a phone, and Whisper on this Mac writes them down.
//! Nothing of the sound leaves the Mac, and nothing of it stays: it is never written into a file.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail, ensure};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use tokio::io::AsyncReadExt as _;
use uuid::Uuid;

use crate::core::Core;
use crate::dictation::{Dictation, RATE, WINDOW};
use crate::ear::{self, Ear, Gone, Heard, Written};
use crate::model::Push;
use crate::program;
use crate::{say, word};

/// The small one of the best family: almost the same words for a third of the size.
const MODEL: &str = "ggml-large-v3-turbo-q5_0.bin";
const SIZE: u64 = 574_041_195;
/// Echo, the other app of the same person, brings larger ones, and so did the version of it before. They are used where
/// they lie, as long as there is none of our own: the largest takes two gigabytes of memory.
const OTHERS: [&str; 2] = ["ggml-large-v3-turbo.bin", "ggml-large-v3-turbo-q5_0.bin"];
const OF_ECHO: [&str; 2] = ["Echo/models", "echo-desktop/models"];
/// Finds where somebody speaks. Without it silence is written down as words that nobody has said.
const SILENCE: &str = "ggml-silero-v5.1.2.bin";

/// Half an hour of speech.
pub const LONGEST: usize = 60 * 1024 * 1024;

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    /// Speech can be written down.
    pub ready: bool,
    /// With the model of another app. Our own needs less memory, and can be fetched.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub borrowed: bool,
    /// How much of the model has come, 0 to 100, while it is being fetched.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fetched: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// How much there is to fetch, in bytes.
    pub size: u64,
}

/// Where the model comes from, and how to know that it is the right one.
pub struct Source {
    pub url: String,
    pub checksum: String,
}

impl Default for Source {
    fn default() -> Self {
        let place = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1";
        Self {
            url: format!("{place}/{MODEL}"),
            checksum: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2".into(),
        }
    }
}

#[derive(Default)]
pub struct Fetching {
    fetched: Option<u8>,
    problem: Option<String>,
}

fn ours(data: &Path) -> PathBuf {
    data.join("models").join(MODEL)
}

/// Our own model, or one that another app has brought.
fn model(data: &Path) -> Option<PathBuf> {
    let support = match std::env::var_os(program::STAND_INS) {
        // A test must not find what this Mac has.
        Some(_) => data.join("other-apps"),
        None => std::env::home_dir()?.join("Library/Application Support"),
    };
    let others = OF_ECHO.iter().flat_map(|folder| OTHERS.iter().map(move |name| Path::new(folder).join(name)));
    std::iter::once(ours(data)).chain(others.map(|place| support.join(place))).find(|path| path.is_file())
}

/// The samples of a WAV file as the page makes it: one channel, 16 000 samples a second, 16 bits.
fn samples_of(file: &[u8]) -> Option<Vec<i16>> {
    const OURS: [u8; 16] = [1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0];
    let mut rest = file.strip_prefix(b"RIFF")?.get(4..)?.strip_prefix(b"WAVE")?;
    let mut is_ours = false;
    while let Some((head, body)) = rest.split_at_checked(8) {
        let size = u32::from_le_bytes(head[4..].try_into().ok()?) as usize;
        match &head[..4] {
            b"fmt " => is_ours = body.starts_with(&OURS),
            b"data" => {
                let (samples, _) = body[..size.min(body.len())].as_chunks();
                return is_ours.then(|| samples.iter().copied().map(i16::from_le_bytes).collect());
            }
            _ => {}
        }
        rest = body.get(size.next_multiple_of(2)..)?;
    }
    None
}

fn in_words(Gone(why): &Gone) -> anyhow::Error {
    if why == "the model cannot be loaded" {
        return anyhow::anyhow!(word!(
            "Модель для голоса не загрузилась. Скорее всего, не хватило памяти: закрой что-нибудь большое и попробуй ещё раз",
            "The model for speech could not be loaded. There was probably not enough memory: close something large and try again"
        ));
    }
    anyhow::anyhow!(say!("Не получилось распознать речь. {}", "The speech could not be turned into text. {}", why))
}

/// It comes from a page and goes to a program.
pub fn check_language(language: &str) -> Result<()> {
    ensure!(language.len() <= 5 && language.chars().all(|letter| letter.is_ascii_lowercase()), "bad language");
    Ok(())
}

/// Goes with what somebody has said to the program, and comes back with the words.
pub struct Scribe<'a> {
    core: &'a Core,
    /// The program remembers the voice under it.
    name: String,
    language: &'a str,
    /// In which language the last words were.
    last: Option<String>,
    words: String,
    said: Dictation,
}

impl<'a> Scribe<'a> {
    pub fn new(core: &'a Core, language: &'a str, words: &str) -> Self {
        let words: String = words.chars().filter(|letter| !letter.is_control()).take(600).collect();
        // Whisper goes on in the style of what it is told. Behind a list without an end it writes no full stops either.
        let words = if words.trim().is_empty() { String::new() } else { format!("{}. ", words.trim()) };
        Self { core, name: Uuid::new_v4().to_string(), language, last: None, words, said: Dictation::default() }
    }

    pub async fn hear(&mut self, sound: &[i16]) -> Result<()> {
        // Half an hour in one question would be eighty megabytes.
        for piece in sound.chunks(30 * RATE) {
            let fresh = self.said.hear(piece);
            if !fresh.is_empty() {
                let Heard { speech } = self.core.ask_ear(ear::listen(&self.name, &fresh)).await?;
                self.said.judge(&speech);
            }
        }
        Ok(())
    }

    /// Reads what there is to read, and says whether there was something.
    pub async fn read(&mut self, is_over: bool) -> Result<bool> {
        let Some(passage) = self.said.passage(is_over) else { return Ok(false) };
        let words = format!("{}{}", self.words, passage.after);
        // Out of a single word many languages can be heard. The app speaks the first two, and the third was spoken before.
        let likely = ["ru", "en", self.last.as_deref().unwrap_or("ru")];
        let question = |half| ear::write(&passage.sound, self.language, half, &likely, words.trim());
        let mut written: Written = self.core.ask_ear(question(passage.is_short())).await?;
        if passage.is_short() && !passage.is_right(&mut written.said) {
            written = self.core.ask_ear(question(false)).await?;
        }
        self.said.write(&passage, &written.said);
        self.last = Some(written.language);
        Ok(true)
    }

    /// What was understood so far.
    pub fn text(&self) -> String {
        self.said.text()
    }

    pub async fn finish(mut self) -> Result<String> {
        // What did not fill a window yet.
        self.hear(&[0; WINDOW]).await?;
        while self.read(true).await? {}
        Ok(self.said.text())
    }
}

impl Drop for Scribe<'_> {
    fn drop(&mut self) {
        if let Some(ear) = &*self.core.hearing() {
            ear.forget(&self.name);
        }
    }
}

impl Core {
    pub fn voice(&self) -> Voice {
        let Fetching { fetched, problem } = &*self.fetching();
        let ready = model(self.data()).is_some() && program::helper(ear::PROGRAM).is_some();
        let borrowed = ready && !ours(self.data()).is_file();
        Voice { ready, borrowed, fetched: *fetched, problem: problem.clone(), size: SIZE }
    }

    /// The program that keeps the model. There is never more than one: what was asked of an older one it still answers, and
    /// ends.
    fn ear(&self) -> Result<Ear> {
        let missing = || word!("В этой сборке нет распознавания речи", "This build cannot turn speech into text");
        let program = program::helper(ear::PROGRAM).with_context(missing)?;
        let silence = program::helper(SILENCE).with_context(missing)?;
        let model = model(self.data())
            .context(word!("Сначала скачай модель для голоса", "Download the model for speech first"))?;
        let mut hearing = self.hearing();
        if let Some(ear) = hearing.as_ref().filter(|ear| ear.is_there() && ear.model() == model) {
            return Ok(ear.clone());
        }
        let ear = Ear::start(&program, &model, &silence)?;
        *hearing = Some(ear.clone());
        Ok(ear)
    }

    /// Asks the program. When it has ended meanwhile, for which there are many reasons, another one gets the same question.
    async fn ask_ear<T: DeserializeOwned>(&self, question: Value) -> Result<T> {
        if let Ok(answer) = self.ear()?.ask(question.clone()).await {
            return Ok(answer);
        }
        self.ear()?.ask(question).await.map_err(|gone| in_words(&gone))
    }

    /// Brings the model into memory, for which the disk and the graphics card may take seconds. The person begins to speak,
    /// and it is done before the last word.
    pub async fn get_ready_to_hear(&self) -> Result<()> {
        if self.ear()?.get_ready().await.is_ok() {
            return Ok(());
        }
        self.ear()?.get_ready().await.map_err(|gone| in_words(&gone))
    }

    /// `words`: names that are likely to be said, so that they are written as they should be.
    pub async fn hear(&self, sound: &[u8], language: &str, words: &str) -> Result<String> {
        ensure!(
            sound.len() <= LONGEST,
            word!("Запись слишком длинная, больше получаса", "The recording is too long, more than half an hour")
        );
        check_language(language)?;
        // The model is read while the sound is still looked at.
        self.ear()?;
        let sound = samples_of(sound).context(word!("Это не запись голоса", "That is not a recording of a voice"))?;
        let mut scribe = Scribe::new(self, language, words);
        scribe.hear(&sound).await?;
        scribe.finish().await
    }

    /// Fetches the model once, in the background. Everybody hears how far it is.
    pub fn fetch_model(self: &Arc<Self>, from: Source) -> Voice {
        {
            let mut fetching = self.fetching();
            if fetching.fetched.is_some() || ours(self.data()).is_file() {
                drop(fetching);
                return self.voice();
            }
            *fetching = Fetching { fetched: Some(0), problem: None };
        }
        let core = self.clone();
        tokio::spawn(async move {
            let done = core.fetch(&from).await;
            *core.fetching() = Fetching { fetched: None, problem: done.err().map(|problem| format!("{problem:#}")) };
            core.send(Push::Voice { voice: core.voice() });
        });
        self.voice()
    }

    async fn fetch(&self, from: &Source) -> Result<()> {
        let folder = self.data().join("models");
        tokio::fs::create_dir_all(&folder).await?;
        let part = folder.join(format!("{MODEL}.part"));
        let mut run = tokio::process::Command::new("/usr/bin/curl");
        // It goes on where it was broken off.
        run.args(["-fsSL", "--retry", "5", "-C", "-", "-o"]).arg(&part).arg(&from.url);
        run.stdin(std::process::Stdio::null()).stderr(std::process::Stdio::piped()).kill_on_drop(true);
        let mut child =
            run.spawn().context(word!("Не удалось начать загрузку", "The download could not be started"))?;
        let mut shown = 0;
        let status = loop {
            if let Ok(status) = tokio::time::timeout(Duration::from_millis(500), child.wait()).await {
                break status?;
            }
            let have = tokio::fs::metadata(&part).await.map_or(0, |file| file.len());
            let percent = (have * 100 / SIZE).min(99) as u8;
            if percent != shown {
                shown = percent;
                self.fetching().fetched = Some(percent);
                self.send(Push::Voice { voice: self.voice() });
            }
        };
        ensure!(
            status.success(),
            word!(
                "Модель не скачалась. Проверь интернет и попробуй ещё раз",
                "The model was not downloaded. Check the internet and try again"
            )
        );
        let mut file = tokio::fs::File::open(&part).await?;
        let (mut sum, mut piece) = (Sha256::new(), vec![0; 1 << 20]);
        loop {
            match file.read(&mut piece).await? {
                0 => break,
                read => sum.update(&piece[..read]),
            }
        }
        let sum: String = sum.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
        if sum != from.checksum {
            tokio::fs::remove_file(&part).await?;
            bail!(word!("Модель скачалась с ошибкой. Попробуй ещё раз", "The model was damaged on its way. Try again"));
        }
        tokio::fs::rename(&part, folder.join(MODEL)).await?;
        Ok(())
    }
}
