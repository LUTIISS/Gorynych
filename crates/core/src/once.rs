//! An answer that takes a while and that several may want at the same moment.

use std::time::{Duration, Instant};

use anyhow::{Result, anyhow};
use tokio::sync::Mutex;

use crate::word;

/// What has come the last time, and when.
pub type Once<T> = Mutex<Option<(Instant, T)>>;

/// Goes on to its end, also when whoever has asked is gone. The work of a request ends where it is as soon as its line breaks, and for
/// what changes files or stops an answer that may be the middle. And when it falls over, whoever waits for it hears of that and goes on.
pub async fn to_the_end<T: Send + 'static>(work: impl Future<Output = Result<T>> + Send + 'static) -> Result<T> {
    let has_fallen = || {
        anyhow!(word!(
            "Здесь что-то сломалось, и это записано в журнал",
            "Something broke here, and the log knows what"
        ))
    };
    tokio::spawn(work).await.unwrap_or_else(|_| Err(has_fallen()))
}

/// What has come a moment ago, or the answer to a new question. It is held while somebody asks, so whoever comes meanwhile waits for
/// that answer and does not ask once more.
pub async fn once<T: Clone>(
    place: &Once<T>,
    anew: bool,
    fresh: Duration,
    ask: impl Future<Output = Result<T>> + Send,
) -> Result<T> {
    let now = Instant::now();
    let mut kept = place.lock().await;
    if let Some((came, known)) = kept.as_ref()
        && (*came > now || !anew && came.elapsed() < fresh)
    {
        return Ok(known.clone());
    }
    let said = ask.await?;
    Ok(kept.insert((Instant::now(), said)).1.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn whoever_waits_for_somebody_who_has_fallen_over_hears_of_it_and_goes_on() {
        let falls = to_the_end(async { if true { panic!("on purpose") } else { Ok(()) } }).await;
        assert!(falls.unwrap_err().to_string().contains("журнал"));
        assert_eq!(to_the_end(async { Ok(1) }).await.unwrap(), 1);
    }
}
