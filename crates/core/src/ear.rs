//! Whisper in a program of its own (`helpers/ear`), which keeps the model in memory: to read it takes longer than to write down
//! a sentence. It is started when somebody begins to speak, and ends when it was not needed for a while, because the model
//! takes as much memory as a large program. Everybody who dictates shares the one that runs.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use anyhow::Result;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::Instant;

use crate::dictation::Sentence;
use crate::health;
use crate::log::{self, Speaker};
use crate::program::{self, Program};
use crate::word;

pub const PROGRAM: &str = "gorynych-ear";
/// As `helpers/ear/main.cpp` says it.
pub const NOT_LOADED: &str = "the model cannot be loaded";

/// For so long the model stays after the last word of somebody who tries it once,
const KEPT: Duration = Duration::from_secs(5 * 60);
/// and for so long with whoever does it all day. An agent works for a quarter of an hour, and then the next words must not wait until two gigabytes
/// have been read again: on a Mac that is busy that has taken seven seconds, each time.
const HABIT: Duration = Duration::from_secs(40 * 60);
/// One that takes more than this part of the memory of this Mac is in everybody's way, and goes much sooner.
const PART: u64 = 12;
const SOONER: u32 = 5;
/// The same when macOS says that memory is short, which is looked at now and then.
const LOOK: Duration = Duration::from_secs(60);
/// For one answer. The very first takes longest: macOS compiles what the graphics card has to do.
const PATIENCE: Duration = Duration::from_secs(180);
/// It ends as soon as it is told to. Only a Mac that is very busy needs longer than a moment for that.
const ENDING: Duration = Duration::from_secs(10);

type Answer = oneshot::Sender<Result<String, String>>;

/// The running program. It ends as well when nobody has this any more.
#[derive(Clone)]
pub struct Ear {
    questions: mpsc::UnboundedSender<(Value, Answer)>,
    is_ready: watch::Receiver<bool>,
    model: PathBuf,
    kept: Arc<Mutex<Duration>>,
}

/// When somebody has dictated last, and whether they do it again and again.
#[derive(Default)]
pub struct Habit {
    last: Option<Instant>,
    is_one: bool,
}

impl Habit {
    /// Somebody begins to dictate.
    pub fn begins(&mut self) {
        self.is_one = self.last.is_some_and(|last| last.elapsed() < HABIT);
        self.last = Some(Instant::now());
    }

    /// For how long a model of this size stays when nobody needs it.
    pub fn keeps(&self, size: u64) -> Duration {
        let kept = if self.is_one { HABIT } else { KEPT };
        if size > memory_of_the_mac() / PART { kept / SOONER } else { kept }
    }
}

fn memory_of_the_mac() -> u64 {
    // SAFETY: `sysconf` only reads.
    let [pages, size] = [libc::_SC_PHYS_PAGES, libc::_SC_PAGESIZE].map(|what| unsafe { libc::sysconf(what) });
    // One that does not say counts as a small one.
    u64::try_from(pages).unwrap_or(0) * u64::try_from(size).unwrap_or(0)
}

/// The program is gone, and these were its last words. Another one may do better.
#[derive(Debug)]
pub struct Gone(pub String);

#[derive(Deserialize)]
pub struct Heard {
    pub speech: Vec<f32>,
}

/// What was said in a passage.
#[derive(Deserialize)]
pub struct Written {
    pub language: String,
    pub said: Vec<Sentence>,
    /// How likely the words are, from 0 to 1.
    pub sure: f64,
}

impl Ear {
    pub fn start(program: &Path, model: &Path, silence: &Path, kept: Duration) -> Result<Self> {
        let mut run = program::command(program);
        run.arg(model).arg(silence);
        let program = Program::start(run)?;
        let (questions, asked) = mpsc::unbounded_channel();
        let (ready, is_ready) = watch::channel(false);
        let kept = Arc::new(Mutex::new(kept));
        tokio::spawn(pass_on(program, asked, ready, kept.clone()));
        Ok(Self { questions, is_ready, model: model.to_owned(), kept })
    }

    pub fn is_there(&self) -> bool {
        !self.questions.is_closed()
    }

    pub fn model(&self) -> &Path {
        &self.model
    }

    /// Counts from the next question on.
    pub fn keep(&self, kept: Duration) {
        *self.kept.lock().unwrap_or_else(PoisonError::into_inner) = kept;
    }

    /// The model is in memory, and the next answer takes no longer than any other.
    pub fn is_ready(&self) -> bool {
        *self.is_ready.borrow()
    }

    pub async fn get_ready(&mut self) -> Result<(), Gone> {
        self.is_ready.wait_for(|yes| *yes).await.map(drop).map_err(|_| Gone(String::new()))
    }

    /// Waits for the answer, and before that for those to all earlier questions.
    pub async fn ask<T: DeserializeOwned>(&self, question: Value) -> Result<T, Gone> {
        let (answer, answered) = oneshot::channel();
        self.questions.send((question, answer)).map_err(|_| Gone(String::new()))?;
        let said = answered.await.map_err(|_| Gone(String::new()))?.map_err(Gone)?;
        serde_json::from_str(&said).map_err(|error| Gone(error.to_string()))
    }

    /// Nothing more comes under this name.
    pub fn forget(&self, name: &str) {
        let _ = self.questions.send((json!({ "forget": name }), oneshot::channel().0));
    }
}

/// How likely somebody speaks, for every [`crate::dictation::WINDOW`] of samples. Sound under the same name goes on where the
/// last one has ended. The answer is [`Heard`].
pub fn listen(name: &str, sound: &[i16]) -> Value {
    json!({ "listen": name, "sound": in_base64(sound) })
}

/// What was said. `language` may be `auto`, and then those that are `likely` need so many times less to be believed. With `half` a look it
/// takes half the time (`helpers/ear/main.cpp`). The answer is [`Written`].
pub fn write(sound: &[i16], language: &str, half: bool, likely: &Value, words: &str) -> Value {
    json!({ "write": language, "half": half, "likely": likely, "words": words, "sound": in_base64(sound) })
}

/// The same for a glance at something that goes on: half a look, and one guess instead of five.
pub fn glance(sound: &[i16], language: &str, likely: &Value, words: &str) -> Value {
    json!({ "write": language, "glance": true, "likely": likely, "words": words, "sound": in_base64(sound) })
}

fn in_base64(sound: &[i16]) -> String {
    BASE64.encode(sound.iter().flat_map(|sample| sample.to_le_bytes()).collect::<Vec<u8>>())
}

/// Stands between everybody who asks and the program, which answers in the order of the questions.
async fn pass_on(
    mut program: Program,
    mut asked: mpsc::UnboundedReceiver<(Value, Answer)>,
    ready: watch::Sender<bool>,
    kept: Arc<Mutex<Duration>>,
) {
    let mut waiting: VecDeque<Answer> = VecDeque::new();
    let mut is_wanted = true;
    // When it was last heard, or asked while it had nothing to do.
    let mut since = Instant::now();
    let why = loop {
        if waiting.is_empty() && !is_wanted {
            return program.close(ENDING).await;
        }
        let is_idle = waiting.is_empty() && *ready.borrow();
        let kept = *kept.lock().unwrap_or_else(PoisonError::into_inner);
        let kept = if is_idle && kept > KEPT && health::is_tight() { kept / SOONER } else { kept };
        let patience = if is_idle { kept } else { PATIENCE };
        tokio::select! {
            question = asked.recv(), if is_wanted => match question {
                Some((question, answer)) => {
                    if waiting.is_empty() {
                        since = Instant::now();
                    }
                    waiting.push_back(answer);
                    program.send(&question);
                }
                None => is_wanted = false,
            },
            line = program.line() => {
                let Some(line) = line else { break program.last_words().await };
                since = Instant::now();
                if line.starts_with(r#"{"ready""#) {
                    ready.send_replace(true);
                } else if let Some(answer) = waiting.pop_front() {
                    // Whoever has asked may be gone.
                    let _ = answer.send(Ok(line));
                }
            }
            () = tokio::time::sleep_until((since + patience).min(Instant::now() + LOOK)) => {
                if since.elapsed() < patience {
                    continue;
                }
                if waiting.is_empty() {
                    return program.close(ENDING).await;
                }
                break word!("Программа не отвечает", "The program is not responding").to_owned();
            }
        }
    };
    // Whoever hears of it asks another one at once, and must not find this one still open.
    asked.close();
    let status = program.status().await;
    // Until then it has only read its model. A library that gives up there names places in its code, and nobody can do anything with those.
    let gave_up = !*ready.borrow() && status.starts_with("signal");
    let said = if gave_up { NOT_LOADED } else { why.lines().last().unwrap_or_default() };
    while let Ok((_, answer)) = asked.try_recv() {
        waiting.push_back(answer);
    }
    for answer in waiting {
        let _ = answer.send(Err(said.to_owned()));
    }
    let how = format!("has ended by itself, {status}");
    log::heard(Speaker::Helper, "ear", &how, &why);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Asks again and again for twice as long as it is kept, and says whether that was possible: a Mac that is busy with other
    /// things may not let anybody speak for so long.
    async fn keeps_asking(ear: &Ear, kept: Duration) -> bool {
        let begun = Instant::now();
        let mut last = begun;
        while begun.elapsed() < 2 * kept {
            tokio::time::sleep(kept / 8).await;
            let answer = ear.ask::<Heard>(listen("a", &[0; 512])).await;
            if last.elapsed() > kept / 2 {
                return false;
            }
            assert_eq!(answer.expect("it has ended while somebody spoke").speech, [0.01]);
            last = Instant::now();
        }
        true
    }

    #[test]
    fn a_model_stays_longer_with_whoever_dictates_again_and_again_and_a_large_one_goes_sooner() {
        let gigabyte = 1 << 30;
        assert!(memory_of_the_mac() > gigabyte);
        let (small, large) = (gigabyte / 100, memory_of_the_mac());
        let mut habit = Habit::default();
        habit.begins();
        assert_eq!((habit.keeps(small), habit.keeps(large)), (KEPT, KEPT / SOONER));
        habit.begins();
        assert_eq!((habit.keeps(small), habit.keeps(large)), (HABIT, HABIT / SOONER));
        // The next day.
        habit.last = Instant::now().checked_sub(HABIT * 2);
        habit.begins();
        assert_eq!(habit.keeps(small), KEPT);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn it_ends_when_nobody_speaks_for_a_while_and_not_before() {
        let program = gorynych_stand_in::install().join(PROGRAM);
        let silence = program.with_file_name("ggml-silero-v5.1.2.bin");
        let kept = Duration::from_millis(800);
        let (folder, ear) = loop {
            let folder = tempfile::tempdir().unwrap();
            let ear = Ear::start(&program, &folder.path().join("model"), &silence, kept).unwrap();
            if ear.clone().get_ready().await.is_ok() && keeps_asking(&ear, kept).await {
                break (folder, ear);
            }
        };
        let ends = async {
            while ear.is_there() {
                tokio::time::sleep(kept / 8).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(60), ends).await.expect("it holds its memory for ever");
        assert!(ear.ask::<Heard>(listen("a", &[0; 512])).await.is_err());
        let heard = std::fs::read_to_string(folder.path().join("ear-heard")).unwrap();
        assert_eq!(heard, "begins\nends\n", "it was asked to go, and not killed");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn whoever_asks_while_it_is_dying_hears_why_as_well_and_is_not_sent_to_it_again() {
        let folder = tempfile::tempdir().unwrap();
        let dies = folder.path().join("model");
        let script =
            "echo '{\"ready\":true}'\nread question\nexec >&-\nsleep 0.5\necho 'the graphics card is gone' >&2\n";
        std::fs::write(&dies, script).unwrap();
        let ear = Ear::start(Path::new("/bin/sh"), &dies, &dies, KEPT).unwrap();
        let early = ear.ask::<Heard>(listen("a", &[0; 512]));
        let late = async {
            tokio::time::sleep(Duration::from_millis(250)).await;
            ear.ask::<Heard>(listen("a", &[0; 512])).await
        };
        let (early, late) = tokio::join!(early, late);
        for answer in [early, late] {
            assert_eq!(answer.err().unwrap().0, "the graphics card is gone");
        }
        assert!(!ear.is_there());
    }

    /// Tried on 2026-12-26 with the helper of 0.15.0 and eight broken models: three of them end it with `abort`, and then its last words are
    /// a list of places in its code.
    #[tokio::test(flavor = "multi_thread")]
    async fn a_model_that_ends_the_program_while_it_is_read_is_told_as_one_that_cannot_be_loaded() {
        let folder = tempfile::tempdir().unwrap();
        let said = async |script: &str| {
            let model = folder.path().join("model");
            std::fs::write(&model, script).unwrap();
            let ear = Ear::start(Path::new("/bin/sh"), &model, &model, KEPT).unwrap();
            ear.ask::<Heard>(listen("a", &[0; 512])).await.err().unwrap().0
        };
        assert_eq!(said("echo '8 dyld start + 6652' >&2\nkill -ABRT $$\n").await, "the model cannot be loaded");
        let later = "echo '{\"ready\":true}'\nread question\necho 'the graphics card is gone' >&2\nkill -ABRT $$\n";
        assert_eq!(said(later).await, "the graphics card is gone", "it had been read by then");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_last_question_is_answered_although_nobody_can_ask_another() {
        let program = gorynych_stand_in::install().join(PROGRAM);
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("ear-slow"), "200").unwrap();
        let (model, silence) = (folder.path().join("model"), program.with_file_name("ggml-silero-v5.1.2.bin"));
        let ear = Ear::start(&program, &model, &silence, KEPT).unwrap();
        let (answer, answered) = oneshot::channel();
        ear.questions.send((write(&gorynych_stand_in::sound::word(7), "en", true, &json!({}), ""), answer)).unwrap();
        // The model has changed, and the core has let this one go.
        drop(ear);
        let said: Written = serde_json::from_str(&answered.await.unwrap().unwrap()).unwrap();
        assert_eq!((said.language.as_str(), said.said[0].2.as_str()), ("en", " 7."));
    }
}
