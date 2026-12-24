//! Words that were spoken. The page records them, on the Mac or on a phone, and Whisper on this Mac writes them down.
//! Nothing of the sound leaves the Mac, and nothing of it stays.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result, bail, ensure};
use serde::Serialize;
use sha2::{Digest as _, Sha256};
use tokio::io::AsyncReadExt as _;

use crate::core::Core;
use crate::model::Push;
use crate::program;
use crate::{say, word};

/// The small one of the best family: almost the same words for a third of the size.
const MODEL: &str = "ggml-large-v3-turbo-q5_0.bin";
const SIZE: u64 = 574_041_195;
/// Echo, the other app of the same person, brings larger ones, and so did the version of it before. They are used where
/// they lie.
const OTHERS: [&str; 2] = ["ggml-large-v3-turbo.bin", "ggml-large-v3-turbo-q5_0.bin"];
const OF_ECHO: [&str; 2] = ["Echo/models", "echo-desktop/models"];
/// Finds where somebody speaks. Without it silence is written down as words that nobody has said.
const SILENCE: &str = "ggml-silero-v5.1.2.bin";

/// Half an hour of speech.
pub const LONGEST: usize = 60 * 1024 * 1024;
const PATIENCE: Duration = Duration::from_secs(180);

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    /// Speech can be written down.
    pub ready: bool,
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

fn model(data: &Path) -> Option<PathBuf> {
    let ours = data.join("models").join(MODEL);
    let support = std::env::home_dir()?.join("Library/Application Support");
    let others = OF_ECHO.iter().flat_map(|folder| OTHERS.iter().map(move |name| Path::new(folder).join(name)));
    let others = others.map(|place| support.join(place));
    // A test must not find what this Mac has.
    let others = others.filter(|_| std::env::var_os(program::STAND_INS).is_none());
    std::iter::once(ours).chain(others).find(|path| path.is_file())
}

/// What Whisper has written, without the times at the beginning of its lines. It has to write them: told not to, it goes on by
/// half a minute at a time wherever a sentence ends, and what is said around that place is lost.
fn without_times(said: &str) -> String {
    let mut text = String::new();
    for line in said.lines() {
        match line.split_once("]  ") {
            // A line may go on in the middle of a word. Then no space comes before it.
            Some((times, rest)) if times.starts_with('[') && times.contains(" --> ") => text.push_str(rest),
            _ => text.extend([" ", line]),
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Core {
    pub fn voice(&self) -> Voice {
        let Fetching { fetched, problem } = &*self.fetching();
        let ready = model(self.data()).is_some() && program::helper("whisper-cli").is_some();
        Voice { ready, fetched: *fetched, problem: problem.clone(), size: SIZE }
    }

    /// `words`: names that are likely to be said, so that they are written as they should be.
    pub async fn hear(&self, sound: &[u8], language: &str, words: &str) -> Result<String> {
        ensure!(
            sound.len() <= LONGEST,
            word!("Запись слишком длинная, больше получаса", "The recording is too long, more than half an hour")
        );
        ensure!(
            sound.starts_with(b"RIFF") && sound.len() > 44,
            word!("Это не запись голоса", "That is not a recording of a voice")
        );
        ensure!(language.len() <= 5 && language.chars().all(|letter| letter.is_ascii_lowercase()), "bad language");
        let mut more = vec!["-l".into(), language.into()];
        if let Some(silence) = program::helper(SILENCE) {
            more.extend(["--vad".into(), "--vad-model".into(), silence.into_os_string()]);
        }
        let words: String = words.chars().filter(|letter| !letter.is_control()).take(600).collect();
        if !words.is_empty() {
            more.extend(["--prompt".into(), words.into()]);
        }
        self.whisper(sound, more).await
    }

    /// Reads the model from the disk and makes it ready for the graphics card, which takes ten seconds the first time.
    /// The person begins to speak, and it is done before the last word.
    pub async fn get_ready_to_hear(&self) -> Result<()> {
        const SECOND: usize = 32_000;
        let mut silence =
            b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data\0\x7d\0\0".to_vec();
        silence.resize(silence.len() + SECOND, 0);
        self.whisper(&silence, Vec::new()).await.map(drop)
    }

    async fn whisper(&self, sound: &[u8], more: Vec<OsString>) -> Result<String> {
        let whisper = program::helper("whisper-cli")
            .context(word!("В этой сборке нет распознавания речи", "This build cannot turn speech into text"))?;
        let model = model(self.data())
            .context(word!("Сначала скачай модель для голоса", "Download the model for speech first"))?;
        let folder = tempfile::Builder::new().prefix("voice-").tempdir_in(self.data())?;
        let file = folder.path().join("said.wav");
        tokio::fs::write(&file, sound).await?;
        // One at a time: two of them would fight for the graphics card and both would be late.
        let _one = self.hearing().lock().await;
        let mut run = program::command(&whisper);
        run.arg("-m").arg(model).arg("-f").arg(&file).args(["-np", "-t", "6"]).args(more);
        let said = program::ask(run, PATIENCE).await?;
        if !said.status.success() {
            let problem = String::from_utf8_lossy(&said.stderr);
            bail!(say!(
                "Не получилось распознать речь. {}",
                "The speech could not be turned into text. {}",
                problem.lines().last().unwrap_or_default()
            ));
        }
        Ok(without_times(&String::from_utf8_lossy(&said.stdout)))
    }

    /// Fetches the model once, in the background. Everybody hears how far it is.
    pub fn fetch_model(self: &Arc<Self>, from: Source) -> Voice {
        {
            let mut fetching = self.fetching();
            if fetching.fetched.is_some() || model(self.data()).is_some() {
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

#[cfg(test)]
mod tests {
    use super::without_times;

    #[test]
    fn the_times_of_whisper_are_taken_off_and_nothing_else() {
        let said = "\n[00:00:22.390 --> 00:00:26.770]   Если найдёшь ошибки, исправь.\n\
                    [00:00:27.070 --> 00:00:35.420]   Список [a --> b]  лежит  рядом\n[00:00:35.420 --> 00:00:36.000]  , под столом.\n";
        assert_eq!(without_times(said), "Если найдёшь ошибки, исправь. Список [a --> b] лежит рядом, под столом.");
        assert_eq!(without_times("\n"), "");
        assert_eq!(without_times("[смех]  Да\nнет"), "[смех] Да нет");
    }
}
