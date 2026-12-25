//! What this Mac runs on. With its lid closed it falls asleep on the battery and nothing from outside can wake it up, so a
//! phone that has lost it can say then what has most likely happened.

use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;
use tokio::sync::mpsc;

/// So often it is asked, and only while somebody from outside has a page open.
const EVERY: Duration = Duration::from_secs(30);

/// Whether the Mac runs on its battery: at once, and with every change, for as long as anybody listens. It is asked apart from the
/// stream, because on a Mac that has too much to do an answer can take seconds.
pub fn changes() -> mpsc::Receiver<bool> {
    let (tell, told) = mpsc::channel(1);
    tokio::spawn(async move {
        let mut last = None;
        loop {
            let battery = is_on_battery().await;
            if last.replace(battery) != Some(battery) && tell.send(battery).await.is_err() {
                return;
            }
            tokio::select! {
                () = tokio::time::sleep(EVERY) => {}
                () = tell.closed() => return,
            }
        }
    });
    told
}

async fn is_on_battery() -> bool {
    const PATIENCE: Duration = Duration::from_secs(5);
    let mut ask = Command::new("/usr/bin/pmset");
    ask.args(["-g", "ps"]).stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    match tokio::time::timeout(PATIENCE, ask.output()).await {
        Ok(Ok(said)) => says_battery(&String::from_utf8_lossy(&said.stdout)),
        // Whoever does not know says nothing that would worry anybody.
        _ => false,
    }
}

/// The first line has it, whatever batteries follow.
fn says_battery(said: &str) -> bool {
    said.lines().next().is_some_and(|line| line.contains("'Battery Power'"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mac_on_its_battery_is_told_from_one_on_the_charger() {
        // As macOS 27 says it. The words are not translated.
        const BATTERY: &str = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=22085731)\t80%; discharging; 7:12 remaining present: true\n";
        const CHARGER: &str = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=22085731)\t80%; AC attached; not charging present: true\n";
        assert!(says_battery(BATTERY));
        for other in [CHARGER, "Now drawing from 'AC Power'\n", ""] {
            assert!(!says_battery(other), "{other}");
        }
    }
}
