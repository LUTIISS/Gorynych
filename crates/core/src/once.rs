//! An answer that takes a while and that several may want at the same moment.

use std::time::{Duration, Instant};

use anyhow::Result;
use tokio::sync::Mutex;

/// What has come the last time, and when.
pub type Once<T> = Mutex<Option<(Instant, T)>>;

/// Goes on to its end, also when whoever has asked is gone. The work of a request ends where it is as soon as its line breaks, and for
/// what changes files or stops an answer that may be the middle.
pub async fn to_the_end<T: Send + 'static>(work: impl Future<Output = Result<T>> + Send + 'static) -> Result<T> {
    tokio::spawn(work).await?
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
