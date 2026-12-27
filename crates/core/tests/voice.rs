//! Speech becomes text on this Mac. A stand-in plays Whisper, and says beside its model what it was asked.

mod common;

use std::path::{Path, PathBuf};
use std::time::Duration;

use common::{Desk, PATIENCE};
use gorynych_core::model::Push;
use gorynych_core::{Piece, Source, Taken};
use gorynych_stand_in::sound::{say, silence, text};
use tokio::io::AsyncWriteExt as _;
use tokio::test;

/// What the model of the tests consists of.
const MODEL: &[u8] = b"weights";
const CHECKSUM: &str = "9a129038d9a00aed0cf6a7ea059ca50a813449061ab87848cf1a13eafdf33b2c";

/// As the page sends it.
fn wav(samples: &[i16]) -> Vec<u8> {
    let size = samples.len() as u32 * 2;
    let mut file = [b"RIFF".as_slice(), &(36 + size).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes()].concat();
    file.extend([1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]);
    file.extend([b"data".as_slice(), &size.to_le_bytes()].concat());
    file.extend(samples.iter().flat_map(|sample| sample.to_le_bytes()));
    file
}

impl Desk {
    fn source(&self, checksum: &str) -> Source {
        let file = self.folder.join("model");
        std::fs::write(&file, MODEL).unwrap();
        let path = file.to_str().unwrap().replace(' ', "%20");
        Source { url: format!("file://{path}"), checksum: checksum.into(), ..Source::default() }
    }

    async fn fetched(&mut self) -> Option<String> {
        self.until("the model", |push| match push {
            Push::Voice { voice } if voice.fetched.is_none() => Some(voice.problem.clone()),
            _ => None,
        })
        .await
    }

    fn models(&self) -> PathBuf {
        self.data.join("models")
    }

    /// The model is there from the beginning.
    async fn with_a_model() -> Self {
        let desk = Self::new().await;
        std::fs::create_dir_all(desk.models()).unwrap();
        std::fs::write(desk.models().join("ggml-large-v3-turbo-q5_0.bin"), MODEL).unwrap();
        desk
    }

    async fn hears(&self, numbers: std::ops::RangeInclusive<usize>) -> String {
        self.core.hear(&wav(&say(numbers)), "ru", "").await.unwrap()
    }
}

/// What the program beside a model was asked, line by line.
fn asked(models: &Path) -> Vec<String> {
    let said = std::fs::read_to_string(models.join("ear-heard")).unwrap_or_default();
    said.lines().map(str::to_owned).collect()
}

fn count(models: &Path, line: &str) -> usize {
    asked(models).iter().filter(|said| *said == line).count()
}

async fn until(models: &Path, what: &str, is_so: impl Fn(&Path) -> bool) {
    let wait = async {
        while !is_so(models) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(PATIENCE, wait).await.unwrap_or_else(|_| panic!("waited too long until {what}"));
}

async fn until_it_ends(models: &Path) {
    until(models, "the program ends", |models| count(models, "ends") == count(models, "begins")).await;
}

#[test(flavor = "multi_thread")]
async fn the_model_is_fetched_once_and_a_wrong_one_is_thrown_away() {
    let mut desk = Desk::new().await;
    assert!(!desk.core.voice().ready);
    let refused = desk.core.hear(&wav(&say(1..=2)), "ru", "").await.unwrap_err();
    assert!(refused.to_string().contains("скачай"), "{refused}");
    assert_eq!(desk.core.fetch_model(desk.source("something else")).fetched, Some(0));
    assert!(desk.fetched().await.unwrap().contains("с ошибкой"));
    assert!(!desk.core.voice().ready);
    desk.core.fetch_model(Source { url: "file:///nowhere".into(), ..desk.source(CHECKSUM) });
    assert!(desk.fetched().await.unwrap().contains("не скачалась"));
    desk.core.fetch_model(desk.source(CHECKSUM));
    assert_eq!(desk.fetched().await, None);
    assert!(desk.core.voice().ready);
    // Once more does nothing: it is there.
    assert_eq!(desk.core.fetch_model(desk.source("something else")).fetched, None);
    desk.restart();
    assert!(desk.core.voice().ready);
}

#[test(flavor = "multi_thread")]
async fn a_model_that_stops_coming_and_one_that_cannot_be_written_are_told_apart() {
    let mut desk = Desk::new().await;
    // It begins, and then nobody says anything any more.
    let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/model", door.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut line, _) = door.accept().await.unwrap();
        line.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 7\r\n\r\nwei").await.unwrap();
        std::future::pending::<()>().await;
    });
    desk.core.fetch_model(Source { url, silence: 1, tries: 0, ..desk.source(CHECKSUM) });
    let problem = desk.fetched().await.unwrap();
    assert!(problem.contains("интернет"), "{problem}");
    // Nothing can be written there, as on a full disk.
    let part = desk.models().join("ggml-large-v3-turbo-q5_0.bin.part");
    std::fs::remove_file(&part).unwrap();
    std::fs::create_dir(&part).unwrap();
    desk.core.fetch_model(desk.source(CHECKSUM));
    let problem = desk.fetched().await.unwrap();
    assert!(problem.contains("на диск"), "{problem}");
}

#[test(flavor = "multi_thread")]
async fn what_was_said_is_written_down_and_the_sound_does_not_stay() {
    let desk = Desk::with_a_model().await;
    desk.core.get_ready_to_hear().await.unwrap();
    assert_eq!(desk.hears(1..=7).await, "1 2 3 4 5. 6 7.");
    let said = desk.core.hear(&wav(&say(8..=9)), "auto", "Gorynych,\nmember.rs").await.unwrap();
    assert_eq!(said, "8 9.");
    let questions: Vec<String> = asked(&desk.models()).into_iter().filter(|line| line.contains(':')).collect();
    assert_eq!(questions[0], r#"ru {"ru":10,"en":10} "": 1 2 3 4 5. 6 7."#);
    assert_eq!(questions[1], r#"auto {"ru":10,"en":10} "Gorynych,member.rs.": 8 9."#);
    assert_eq!(desk.core.hear(&wav(&silence(3.0)), "ru", "").await.unwrap(), "", "silence has no words");

    let mut other = wav(&say(1..=2));
    other[24..28].copy_from_slice(&48_000u32.to_le_bytes());
    for (sound, language) in [
        (b"GIF89a".to_vec(), "ru"),
        (other, "ru"),
        (wav(&[])[..30].to_vec(), "ru"),
        (wav(&say(1..=2)), "ru; rm"),
        (wav(&say(1..=2)), "--help"),
    ] {
        assert!(desk.core.hear(&sound, language, "").await.is_err());
    }
    let left: Vec<String> = std::fs::read_dir(desk.models())
        .unwrap()
        .map(|file| file.unwrap().file_name())
        .map(|name| name.into_string().unwrap())
        .collect();
    assert_eq!(left.len(), 2, "the model and what the stand-in tells: {left:?}");
    let left = std::fs::read_dir(&desk.data).unwrap().map(|file| file.unwrap().file_name().into_string().unwrap());
    assert!(!left.into_iter().any(|name| name.contains("voice") || name.contains("wav")), "nothing of the sound stays");
}

/// Words that are taken for another language come back translated into it.
#[test(flavor = "multi_thread")]
async fn whoever_writes_in_russian_is_heard_in_russian_also_with_english_words_in_it() {
    let mut desk = Desk::with_a_model().await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    for (text, likely) in [
        ("git push origin main", r#"{"ru":10,"en":10}"#),
        ("Запушь в main", r#"{"ru":500,"en":10}"#),
        ("npm run build", r#"{"ru":500,"en":10}"#),
        ("Continue", r#"{"ru":500,"en":10}"#),
        ("Now the texts of the page", r#"{"ru":500,"en":10}"#),
        // One of six is less than now and then.
        ("And the colours", r#"{"ru":10,"en":10}"#),
    ] {
        desk.say(&chat, text);
        desk.turns(&[&id]).await;
        desk.core.hear(&wav(&say(8..=9)), "auto", "").await.unwrap();
        let question = asked(&desk.models()).into_iter().rfind(|line| line.contains(':')).unwrap();
        assert_eq!(question, format!(r#"auto {likely} "": 8 9."#), "after {text}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_long_recording_keeps_every_word() {
    let desk = Desk::with_a_model().await;
    // Seven minutes, and not more than five are read at once.
    assert_eq!(desk.hears(1..=1000).await, text(1..=1000));
    let passages: Vec<String> = asked(&desk.models()).into_iter().filter(|line| line.starts_with("ru")).collect();
    assert_eq!(passages.len(), 2);
    // The second one is told what was said right before it.
    let (before, words) = passages[1].split_once(".\": ").unwrap();
    let last: usize = before.rsplit(' ').next().unwrap().parse().unwrap();
    assert!(words.starts_with(&format!("{} {} ", last + 1, last + 2)), "{before} and then {words}");
}

#[test(flavor = "multi_thread")]
async fn the_model_stays_for_the_next_sentence_and_goes_with_the_core() {
    let mut desk = Desk::with_a_model().await;
    for first in [1, 11, 21] {
        assert_eq!(desk.hears(first..=first + 4).await, text(first..=first + 4));
    }
    assert_eq!(count(&desk.models(), "begins"), 1);
    until(&desk.models(), "everybody's voice is forgotten", |models| count(models, "forgets") == 3).await;
    // The app is closed, or renewed while it runs.
    desk.restart();
    until_it_ends(&desk.models()).await;
}

#[test(flavor = "multi_thread")]
async fn two_windows_and_a_phone_speak_at_once_and_each_gets_its_own_words() {
    let desk = Desk::with_a_model().await;
    std::fs::write(desk.models().join("ear-slow"), "30").unwrap();
    let all = tokio::join!(desk.hears(1..=200), desk.hears(301..=303), desk.hears(401..=440), desk.hears(501..=501));
    assert_eq!(all, (text(1..=200), text(301..=303), text(401..=440), text(501..=501)));
    assert_eq!(count(&desk.models(), "begins"), 1, "never two at once");
    // Whoever has said one word does not wait for the end of a long recording.
    let order = asked(&desk.models());
    let place = |words: &str| order.iter().rposition(|line| line.ends_with(words)).unwrap();
    assert!(place(": 501.") < place(" 200.") && place(": 301 302 303.") < place(" 200."), "{order:#?}");
}

#[test(flavor = "multi_thread")]
async fn a_program_that_ends_in_the_middle_is_replaced_and_no_word_is_lost() {
    let desk = Desk::with_a_model().await;
    let fails = desk.models().join("ear-fails");
    std::fs::write(&fails, "").unwrap();
    assert_eq!(desk.hears(1..=8).await, text(1..=8));
    assert_eq!(count(&desk.models(), "begins"), 2);

    // Not enough memory, for as long as it lasts.
    std::fs::write(&fails, "always").unwrap();
    let problem = desk.core.hear(&wav(&say(1..=3)), "ru", "").await.unwrap_err().to_string();
    assert_eq!(problem, "Не получилось распознать речь. the graphics card is gone");
    std::fs::remove_file(&fails).unwrap();
    assert_eq!(desk.hears(1..=3).await, "1 2 3.");
}

#[test(flavor = "multi_thread")]
async fn what_whisper_leaves_out_is_read_once_more() {
    let desk = Desk::with_a_model().await;
    std::fs::write(desk.models().join("ear-stops"), "12").unwrap();
    assert_eq!(desk.hears(1..=30).await.replace("12. 13", "12 13"), text(1..=30));
}

#[test(flavor = "multi_thread")]
async fn what_half_a_look_has_written_twice_stands_there_once() {
    let desk = Desk::with_a_model().await;
    assert_eq!(desk.hears(1..=7).await, "1 2 3 4 5. 6 7.");
    let looks = |desk: &Desk| asked(&desk.models()).iter().filter(|line| line.starts_with("ru")).count();
    assert_eq!(looks(&desk), 1);
    let echoes = desk.models().join("ear-echoes");
    std::fs::write(&echoes, "").unwrap();
    assert_eq!(desk.hears(1..=7).await, "1 2 3 4 5. 6 7.");
    assert_eq!(looks(&desk), 2, "nobody can have said it in no time");
    std::fs::write(&echoes, "as if somebody had said it").unwrap();
    assert_eq!(desk.hears(1..=7).await, "1 2 3 4 5. 6 7.");
    assert_eq!(looks(&desk), 4, "it was looked at once more, and as a whole");
    // What is longer gets a whole look at once.
    assert_eq!(desk.hears(1..=40).await, text(1..=40));
    assert_eq!(looks(&desk), 5);
}

#[test(flavor = "multi_thread")]
async fn the_model_of_another_app_is_used_until_there_is_our_own_smaller_one() {
    let mut desk = Desk::new().await;
    let echo = desk.data.join("other-apps/Echo/models");
    std::fs::create_dir_all(&echo).unwrap();
    std::fs::write(echo.join("ggml-large-v3-turbo.bin"), "large").unwrap();
    let voice = desk.core.voice();
    assert!(voice.ready && voice.borrowed);
    assert_eq!(desk.hears(1..=2).await, "1 2.");
    assert_eq!(count(&echo, "begins"), 1);

    let voice = desk.core.fetch_model(desk.source(CHECKSUM));
    assert!(voice.ready && voice.fetched == Some(0), "one can speak meanwhile: {voice:?}");
    assert_eq!(desk.fetched().await, None);
    let voice = desk.core.voice();
    assert!(voice.ready && !voice.borrowed);
    assert_eq!(desk.hears(3..=4).await, "3 4.");
    assert_eq!((count(&echo, "begins"), count(&desk.models(), "begins")), (1, 1));
    until_it_ends(&echo).await;

    // Deleted while the program still has it in memory: the page offers to fetch it, so nobody may hear another answer.
    std::fs::remove_file(desk.models().join("ggml-large-v3-turbo-q5_0.bin")).unwrap();
    std::fs::remove_file(echo.join("ggml-large-v3-turbo.bin")).unwrap();
    assert!(!desk.core.voice().ready);
    let refused = desk.core.hear(&wav(&say(1..=2)), "ru", "").await.unwrap_err();
    assert!(refused.to_string().contains("скачай"), "{refused}");
}

/// Says a piece of a dictation, as the page does.
impl Desk {
    async fn says(&self, id: &str, at: usize, sound: &[i16], is_last: bool) -> anyhow::Result<Taken> {
        // Only the first one tells the language and the names.
        let (language, words) = if at == 0 { ("ru", "Gorynych") } else { ("en", "") };
        let (language, words, sound) = (language.into(), words.into(), sound.to_vec());
        let piece = Piece { at, sound, is_last, seen: None, language, words };
        self.core.hear_on(id, piece).await
    }

    /// Speaks at the speed of the test, a quarter of a second at a time, and tells what was written down after each.
    async fn speaks(&self, id: &str, sound: &[i16]) -> Vec<Taken> {
        let mut taken = Vec::new();
        for (number, piece) in sound.chunks(4000).enumerate() {
            taken.push(self.says(id, number * 4000, piece, false).await.unwrap());
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        taken
    }
}

#[test(flavor = "multi_thread")]
async fn the_words_come_while_somebody_speaks_and_the_rest_right_after_the_last_one() {
    let desk = Desk::with_a_model().await;
    let sound = say(1..=120);
    let along = desk.speaks("a", &sound).await;
    assert!(along.iter().enumerate().all(|(number, taken)| taken.have == ((number + 1) * 4000).min(sound.len())));
    assert!(along.iter().all(|taken| !taken.done));
    let early = along[along.len() / 2].text.as_ref().unwrap();
    assert!(!early.is_empty() && text(1..=120).starts_with(early.trim_end_matches('.')), "{early}");
    let end = desk.says("a", sound.len(), &[], true).await.unwrap();
    assert_eq!((end.have, end.text.as_deref(), end.done), (sound.len(), Some(&*text(1..=120)), true));
    // The answer was lost on the way.
    assert_eq!(desk.says("a", sound.len(), &[], true).await.unwrap(), end);
    let questions = asked(&desk.models()).into_iter().filter(|line| line.starts_with("ru")).collect::<Vec<_>>();
    let (before, words) = questions.last().unwrap().split_once("\": ").unwrap();
    assert!(before.contains("\"Gorynych. ") && before.ends_with('.'), "{before}");
    assert!(words.split(' ').count() < 45, "only the end was read at the end: {words}");
}

/// Numbers with only a moment between them: nobody takes a breath.
fn breathless(until: usize) -> impl Iterator<Item = usize> {
    (1..=until).filter(|number| !number.is_multiple_of(5))
}

#[test(flavor = "multi_thread")]
async fn whoever_speaks_without_a_pause_sees_their_words_all_the_same_and_hears_of_each_text_once() {
    let desk = Desk::with_a_model().await;
    let sound = say(breathless(20));
    let along = desk.speaks("a", &sound).await;
    let all = text(breathless(20));
    let seen: Vec<_> = along.iter().map(|taken| taken.text.clone().unwrap()).collect();
    assert!(seen.iter().filter(|text| !text.is_empty()).count() > seen.len() / 3, "{seen:?}");
    assert!(seen.iter().all(|text| all.starts_with(text.trim_end_matches('.'))), "{seen:?}");
    assert!(std::fs::read_to_string(desk.models().join("ear-glances")).unwrap().len() > 1);

    let asks = async |seen| {
        let (language, words) = (String::new(), String::new());
        let piece = Piece { at: sound.len(), sound: Vec::new(), is_last: false, seen, language, words };
        desk.core.hear_on("a", piece).await.unwrap()
    };
    let now = asks(None).await;
    assert!(now.text.is_some() && now.version > 0);
    assert_eq!(asks(Some(now.version)).await.text, None, "the page has it already");
    assert_eq!(asks(Some(now.version - 1)).await.text, now.text);

    // What was only seen counts for nothing at the end.
    let end = desk.says("a", sound.len(), &[], true).await.unwrap();
    assert_eq!(end.text, Some(all));
}

#[test(flavor = "multi_thread")]
async fn what_comes_twice_is_taken_once_and_behind_a_gap_nothing_is() {
    let desk = Desk::with_a_model().await;
    let sound = say(1..=20);
    let (half, rest) = sound.split_at(sound.len() / 2);
    assert_eq!(desk.says("a", 0, half, false).await.unwrap().have, half.len());
    // It had arrived, and only the answer was lost.
    assert_eq!(desk.says("a", 0, &sound[..half.len() + 100], false).await.unwrap().have, half.len() + 100);
    // Something in between is missing.
    let taken = desk.says("a", half.len() + 5000, &rest[5000..], true).await.unwrap();
    assert_eq!((taken.have, taken.done), (half.len() + 100, false));
    // The first one again: it was on its way for long.
    assert_eq!(desk.says("a", 0, half, false).await.unwrap().have, half.len() + 100);
    let taken = desk.says("a", half.len() + 100, &rest[100..], true).await.unwrap();
    assert_eq!((taken.text, taken.done), (Some(text(1..=20)), true));

    // It may even come after the last one, while that is still being read.
    std::fs::write(desk.models().join("ear-slow"), "500").unwrap();
    desk.says("b", 0, half, false).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let late = async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        desk.says("b", 0, half, false).await.unwrap()
    };
    let (taken, late) = tokio::join!(desk.says("b", half.len(), rest, true), late);
    let taken = taken.unwrap();
    assert_eq!((taken.text, taken.done, late.have), (Some(text(1..=20)), true, sound.len()));
}

#[test(flavor = "multi_thread")]
async fn a_new_start_of_the_app_costs_nobody_a_word() {
    let mut desk = Desk::with_a_model().await;
    let sound = say(1..=20);
    desk.speaks("a", &sound).await;
    desk.restart();
    let unknown = desk.says("a", sound.len(), &[], true).await.unwrap();
    assert_eq!((unknown.have, unknown.done), (0, false), "the page sends it once more");
    assert_eq!(desk.says("a", 0, &sound, true).await.unwrap().text, Some(text(1..=20)));
    let question = asked(&desk.models()).into_iter().rfind(|line| line.contains(':')).unwrap();
    assert!(
        question.starts_with("ru ") && question.contains("\"Gorynych."),
        "in the language of the person: {question}"
    );
}

#[test(flavor = "multi_thread")]
async fn what_fails_is_told_and_begins_anew_when_the_person_tries_again() {
    let desk = Desk::with_a_model().await;
    let fails = desk.models().join("ear-fails");
    std::fs::write(&fails, "always").unwrap();
    let sound = say(1..=8);
    let problem = desk.says("a", 0, &sound, true).await.unwrap_err().to_string();
    assert_eq!(problem, "Не получилось распознать речь. the graphics card is gone");
    std::fs::remove_file(&fails).unwrap();
    assert_eq!(desk.says("a", sound.len(), &[], true).await.unwrap().have, 0);
    assert_eq!(desk.says("a", 0, &sound, true).await.unwrap().text, Some(text(1..=8)));

    let piece = Piece { at: 0, sound, is_last: false, seen: None, language: "ru; rm".into(), words: String::new() };
    assert!(desk.core.hear_on("b", piece).await.is_err());
    let problem = desk.says("c", 0, &vec![0; 33 * 60 * 16_000], false).await.unwrap_err().to_string();
    assert!(problem.contains("больше получаса"), "{problem}");
}

#[test(flavor = "multi_thread")]
async fn the_page_knows_whether_the_model_is_still_being_read() {
    let desk = Desk::with_a_model().await;
    std::fs::write(desk.models().join("ear-slow"), "300").unwrap();
    let sound = say(1..=2);
    let taken = desk.says("a", 0, &sound, false).await.unwrap();
    assert!(taken.loading && taken.text.as_deref() == Some(""), "{taken:?}");
    let taken = desk.says("a", sound.len(), &[], true).await.unwrap();
    assert_eq!((taken.text.as_deref(), taken.loading), (Some("1 2."), false));
}

#[test(flavor = "multi_thread")]
async fn what_the_person_throws_away_is_written_down_by_nobody() {
    let desk = Desk::with_a_model().await;
    let sound = say(1..=20);
    desk.says("a", 0, &sound, false).await.unwrap();
    until(&desk.models(), "somebody listens", |models| count(models, "begins") == 1).await;
    desk.core.hear_no_more("a");
    desk.core.hear_no_more("never heard of");
    assert_eq!(desk.says("a", sound.len(), &sound, false).await.unwrap().have, 0);
    until(&desk.models(), "the voice is forgotten", |models| count(models, "forgets") == 1).await;
}
