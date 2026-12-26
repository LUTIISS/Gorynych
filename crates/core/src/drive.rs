//! A drive that sleeps takes seconds to answer, and one over the net may never do it. Whoever has to look there before a message goes to an agent
//! holds a thread of the runtime meanwhile, and there are only as many as this Mac has processors: a dozen members with their notes on such a
//! drive would hold up every page.

use tokio::runtime::{Handle, RuntimeFlavor};

/// The same as `act()`, only that everything else which this thread would have to do is done by another one from now on.
pub(crate) fn may_sleep<T>(act: impl FnOnce() -> T) -> T {
    match Handle::try_current().map(|here| here.runtime_flavor()) {
        Ok(RuntimeFlavor::MultiThread) => tokio::task::block_in_place(act),
        // There is one thread only, as in some tests, or none that anybody waits for.
        _ => act(),
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::may_sleep;

    #[tokio::test(flavor = "multi_thread", worker_threads = 1)]
    async fn whoever_waits_for_a_drive_holds_nobody_else_up() {
        let (begins, has_begun) = tokio::sync::oneshot::channel();
        let (wakes, awake) = std::sync::mpsc::channel::<()>();
        let looks = tokio::spawn(async move {
            begins.send(()).unwrap();
            may_sleep(|| awake.recv()).unwrap();
        });
        has_begun.await.unwrap();
        // From outside of the runtime: while its only thread waits, no clock of its own goes on either.
        let late = wakes.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(5));
            let _ = late.send(());
        });
        tokio::spawn(async {}).await.unwrap();
        assert!(!looks.is_finished(), "a page had to wait until the drive was awake");
        wakes.send(()).unwrap();
        looks.await.unwrap();
    }

    #[tokio::test]
    async fn with_one_thread_alone_it_is_only_done() {
        assert_eq!(may_sleep(|| 7), 7);
    }
}
