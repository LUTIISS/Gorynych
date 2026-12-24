//! Speech becomes text on this Mac. A stand-in plays Whisper.

mod common;

use common::Desk;
use gorynych_core::Source;
use gorynych_core::model::Push;
use tokio::test;

/// What the model of the tests consists of.
const MODEL: &[u8] = b"weights";
const CHECKSUM: &str = "9a129038d9a00aed0cf6a7ea059ca50a813449061ab87848cf1a13eafdf33b2c";

fn sound(end: &str) -> Vec<u8> {
    let mut sound = b"RIFF\x24\x00\x00\x00WAVEfmt ".to_vec();
    sound.resize(60, 0);
    sound.extend(end.as_bytes());
    sound
}

impl Desk {
    fn source(&self, checksum: &str) -> Source {
        let file = self.folder.join("model");
        std::fs::write(&file, MODEL).unwrap();
        let path = file.to_str().unwrap().replace(' ', "%20");
        Source { url: format!("file://{path}"), checksum: checksum.into() }
    }

    async fn fetched(&mut self) -> Option<String> {
        self.until("the model", |push| match push {
            Push::Voice { voice } if voice.fetched.is_none() => Some(voice.problem.clone()),
            _ => None,
        })
        .await
    }
}

#[test(flavor = "multi_thread")]
async fn the_model_is_fetched_once_and_a_wrong_one_is_thrown_away() {
    let mut desk = Desk::new().await;
    assert!(!desk.core.voice().ready);
    let refused = desk.core.hear(&sound(""), "ru", "").await.unwrap_err();
    assert!(refused.to_string().contains("скачай"), "{refused}");
    assert_eq!(desk.core.fetch_model(desk.source("something else")).fetched, Some(0));
    assert!(desk.fetched().await.unwrap().contains("с ошибкой"));
    assert!(!desk.core.voice().ready);
    desk.core.fetch_model(Source { url: "file:///nowhere".into(), checksum: CHECKSUM.into() });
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
async fn what_was_said_is_written_down_and_the_sound_does_not_stay() {
    let mut desk = Desk::new().await;
    desk.core.fetch_model(desk.source(CHECKSUM));
    desk.fetched().await;
    desk.core.get_ready_to_hear().await.unwrap();
    assert_eq!(desk.core.hear(&sound(""), "ru", "").await.unwrap(), "Почини вход ru без слов");
    let words = "Gorynych,\nmember.rs";
    assert_eq!(desk.core.hear(&sound(""), "auto", words).await.unwrap(), "Почини вход auto Gorynych,member.rs");
    let problem = desk.core.hear(&sound("noise"), "ru", "").await.unwrap_err().to_string();
    assert!(problem.contains("failed to read the audio"), "{problem}");
    for (sound, language) in [(b"GIF89a".to_vec(), "ru"), (sound(""), "ru; rm"), (sound(""), "--help")] {
        assert!(desk.core.hear(&sound, language, "").await.is_err());
    }
    let left = std::fs::read_dir(&desk.data).unwrap().map(|file| file.unwrap().file_name().into_string().unwrap());
    assert!(!left.into_iter().any(|name| name.starts_with("voice")), "nothing of the sound stays");
}

#[test(flavor = "multi_thread")]
async fn a_sentence_that_is_said_across_half_a_minute_is_not_lost() {
    let mut desk = Desk::new().await;
    desk.core.fetch_model(desk.source(CHECKSUM));
    desk.fetched().await;
    let mut long = sound("");
    long.resize(40 * 32_000, 0);
    assert_eq!(desk.core.hear(&long, "ru", "").await.unwrap(), "Почини вход и выход ru без слов");
}
