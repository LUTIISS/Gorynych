//! What macOS knows of a run that has ended all of a sudden. When a whole process falls, nothing of it is left that could write anything
//! down. macOS writes a report then, into a folder where nobody looks. What says why it was goes from there into the log (`log.rs`):
//! which signal, in which thread, and at which places of the code. Those are names of functions, and nothing that the person has. The person
//! hears of it from `falls.rs`.
//!
//! The report comes a while after the fall, and the app may be open again before that. So it is looked for more than once.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Deserialize;
use serde_json::Value;

use crate::falls::FallKind;
use crate::log::{self, Speaker};

/// macOS is done with it by then, also on a Mac that is very busy.
const LOOKS: [Duration; 6] = [
    Duration::ZERO,
    Duration::from_secs(3),
    Duration::from_secs(7),
    Duration::from_secs(20),
    Duration::from_secs(90),
    Duration::from_secs(5 * 60),
];
/// Where the fall was, and how it came to that.
const DEEP: usize = 30;

#[derive(PartialEq, Debug)]
pub(crate) struct Report {
    /// The number that macOS gives to each.
    id: String,
    /// The app itself, and none of its helpers.
    is_the_app: bool,
    pub version: String,
    pub kind: FallKind,
    what: String,
    pub trace: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Written {
    #[serde(default)]
    exception: Value,
    #[serde(default)]
    termination: Value,
    /// What a library has said before it gave up, by its name.
    #[serde(default)]
    asi: Value,
    #[serde(default)]
    faulting_thread: usize,
    #[serde(default)]
    threads: Vec<Thread>,
    #[serde(default)]
    last_exception_backtrace: Vec<Frame>,
    #[serde(default)]
    used_images: Vec<Image>,
}

#[derive(Deserialize)]
struct Thread {
    name: Option<String>,
    queue: Option<String>,
    #[serde(default)]
    frames: Vec<Frame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    image_index: Option<usize>,
    image_offset: Option<u64>,
    symbol: Option<String>,
    symbol_location: Option<u64>,
}

#[derive(Deserialize)]
struct Image {
    name: Option<String>,
}

impl Written {
    /// `libobjc.A.dylib objc_msgSend + 32`, or how far it is in, where nobody has kept the name.
    fn place(&self, frame: &Frame) -> String {
        let image = frame.image_index.and_then(|at| self.used_images.get(at)?.name.clone());
        let image = image.unwrap_or_else(|| "somewhere".into());
        match (&frame.symbol, frame.image_offset) {
            (Some(symbol), _) => format!("{image} {symbol} + {}", frame.symbol_location.unwrap_or_default()),
            (None, Some(offset)) => format!("{image} 0x{offset:x}"),
            (None, None) => image,
        }
    }

    fn places(&self, frames: &[Frame]) -> Vec<String> {
        frames.iter().take(DEEP).map(|frame| format!("  {}", self.place(frame))).collect()
    }

    fn kind(&self) -> FallKind {
        let fell = self.threads.get(self.faulting_thread);
        let has = |name: &str| fell.is_some_and(|fell| fell.frames.iter().any(|frame| frame.is_in(name)));
        let says = |of: &Value, words: &str| of.to_string().contains(words);
        // Rust sees that a stack is full, says so and ends the process: in this place.
        if has("stack_overflow") || says(&self.asi, "stack") && says(&self.asi, "overflow") {
            return FallKind::Endless;
        }
        let is_memory = says(&self.exception, "EXC_RESOURCE") || says(&self.termination, "JETSAM");
        if is_memory { FallKind::Memory } else { FallKind::Mistake }
    }
}

impl Frame {
    fn is_in(&self, name: &str) -> bool {
        self.symbol.as_ref().is_some_and(|symbol| symbol.contains(name))
    }
}

fn word<'a>(of: &'a Value, name: &str) -> Option<&'a str> {
    of.get(name)?.as_str().filter(|word| !word.is_empty())
}

/// Two pieces of JSON, one below the other: what it is about, and all the rest.
fn read(said: &str) -> Option<Report> {
    let (head, body) = said.split_once('\n')?;
    let head: Value = serde_json::from_str(head).ok()?;
    let report: Written = serde_json::from_str(body).ok()?;
    let id = word(&head, "incident_id")?.to_owned();
    let signs = [
        word(&report.exception, "type"),
        word(&report.exception, "signal"),
        word(&report.exception, "subtype"),
        word(&report.termination, "indicator"),
    ];
    let mut what: Vec<&str> = Vec::new();
    for sign in signs.into_iter().flatten() {
        if !what.contains(&sign) {
            what.push(sign);
        }
    }
    let fell = report.threads.get(report.faulting_thread);
    let thread = fell.map(|thread| thread.name.clone().or(thread.queue.clone()).unwrap_or_else(|| "a thread".into()));
    let version = word(&head, "app_version").unwrap_or("unknown").to_owned();
    let is_the_app = word(&head, "app_name") == Some("Gorynych");
    let mut trace = vec![format!("version {version}, {id}")];
    for (library, words) in report.asi.as_object().into_iter().flatten() {
        let words = words.as_array().into_iter().flatten().filter_map(Value::as_str);
        // They may name what the person has.
        trace.extend(words.map(|words| format!("{library}: {}", log::clean(words, Speaker::Program))));
    }
    if !report.last_exception_backtrace.is_empty() {
        trace.push("thrown at".into());
        trace.extend(report.places(&report.last_exception_backtrace));
    }
    if let (Some(fell), Some(thread)) = (fell, thread) {
        trace.push(format!("fell in {thread}"));
        trace.extend(report.places(&fell.frames));
    }
    Some(Report { id, is_the_app, version, kind: report.kind(), what: what.join(", "), trace: trace.join("\n") })
}

/// Those of ours that have come since then, the oldest first.
fn reports(folder: &Path, since: SystemTime) -> Vec<PathBuf> {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut found: Vec<(SystemTime, PathBuf)> = files
        .filter(|file| {
            let name = file.file_name().to_string_lossy().to_lowercase();
            name.starts_with("gorynych") && name.ends_with(".ips")
        })
        .filter_map(|file| Some((file.metadata().ok()?.modified().ok()?, file.path())))
        .filter(|(at, _)| *at >= since)
        .collect();
    found.sort();
    found.into_iter().map(|(_, path)| path).collect()
}

/// Tells of every fall since the last sign of life, once. In a thread of its own, because nobody has to wait for that. `then` gets that of the app.
pub(crate) fn tell(since: SystemTime, then: impl Fn(Report) + Send + 'static) {
    // The log is none of a test, and whoever has no log has nobody to tell it to.
    if log::folder().is_none() {
        return;
    }
    let folder = std::env::home_dir().unwrap_or_default().join("Library/Logs/DiagnosticReports");
    std::thread::spawn(move || {
        for wait in LOOKS {
            std::thread::sleep(wait);
            if let Some(reports) = tell_of(&folder, since) {
                return reports.into_iter().filter(|report| report.is_the_app).for_each(then);
            }
        }
    });
}

/// Those that have come since then, if that is any.
fn tell_of(folder: &Path, since: SystemTime) -> Option<Vec<Report>> {
    let falls: Vec<Report> = reports(folder, since)
        .iter()
        .filter_map(|path| read(&String::from_utf8_lossy(&std::fs::read(path).ok()?)))
        .collect();
    let told = log::last(1_000);
    for fall in &falls {
        if !told.iter().any(|entry| entry.trace.contains(&fall.id)) {
            log::fell(&fall.what, &fall.trace);
        }
    }
    (!falls.is_empty()).then_some(falls)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As macOS 27.2 writes it, with what is not read left out.
    const REPORT: &str = r#"{"app_name":"Gorynych","timestamp":"2026-12-27 12:09:41.00 +0100","app_version":"0.15.2","bug_type":"309","os_version":"macOS 27.2.1 (26B131)","incident_id":"7E0CB3DF-A453"}
{"procPath":"/Users/USER/Applications/Gorynych.app/Contents/MacOS/Gorynych","exception":{"codes":"0x0, 0x0","type":"EXC_CRASH","signal":"SIGABRT"},"termination":{"flags":0,"code":6,"namespace":"SIGNAL","indicator":"Abort trap: 6"},"asi":{"libsystem_c.dylib":["abort() called"],"CoreFoundation":["*** Terminating app, reason: 'cannot open /Users/anna/secret.mov'"]},"faultingThread":1,"lastExceptionBacktrace":[{"imageOffset":10,"symbol":"__exceptionPreprocess","symbolLocation":176,"imageIndex":1}],"threads":[{"id":1,"frames":[]},{"id":2,"triggered":true,"queue":"com.apple.main-thread","frames":[{"imageOffset":38480,"symbol":"__pthread_kill","symbolLocation":8,"imageIndex":2},{"imageOffset":4096,"imageIndex":0},{"imageOffset":12,"imageIndex":77}]}],"usedImages":[{"name":"Gorynych"},{"name":"CoreFoundation"},{"name":"libsystem_kernel.dylib"}]}"#;

    #[test]
    fn a_report_of_macos_says_why_it_fell_and_where_and_nothing_of_the_person() {
        let Report { id, is_the_app, version, kind, what, trace } = read(REPORT).unwrap();
        assert_eq!((id.as_str(), what.as_str()), ("7E0CB3DF-A453", "EXC_CRASH, SIGABRT, Abort trap: 6"));
        assert_eq!((is_the_app, version.as_str(), kind), (true, "0.15.2", FallKind::Mistake));
        for line in [
            "version 0.15.2, 7E0CB3DF-A453",
            "libsystem_c.dylib: abort() called",
            "thrown at\n  CoreFoundation __exceptionPreprocess + 176",
            "fell in com.apple.main-thread\n  libsystem_kernel.dylib __pthread_kill + 8\n  Gorynych 0x1000\n  somewhere 0xc",
        ] {
            assert!(trace.contains(line), "{line}\nin\n{trace}");
        }
        assert!(!trace.contains("anna") && !trace.contains("secret"), "{trace}");
    }

    #[test]
    fn it_is_told_apart_whether_it_went_in_circles_or_macos_needed_the_memory() {
        // As the names stand in the reports of 2026-12-27.
        let endless =
            REPORT.replace("__pthread_kill", "_RNvNtNtNtCsh_3std3sys3pal14stack_overflow3imp14signal_handler");
        assert_eq!(read(&endless).unwrap().kind, FallKind::Endless);
        let memory = REPORT.replace(r#""namespace":"SIGNAL""#, r#""namespace":"JETSAM""#);
        assert_eq!(read(&memory).unwrap().kind, FallKind::Memory);
        assert!(!read(&REPORT.replace(r#""app_name":"Gorynych""#, r#""app_name":"gorynych-ear""#)).unwrap().is_the_app);
    }

    #[test]
    fn what_is_no_report_is_left_alone() {
        for said in ["", "{}", "{}\n{}", "no\njson", "{\"incident_id\":\"1\"}\nno json"] {
            assert_eq!(read(said), None, "{said}");
        }
    }

    #[test]
    fn only_those_of_ours_count_that_have_come_since_the_last_sign_of_life() {
        let dir = tempfile::tempdir().unwrap();
        let put = |name: &str, ago: u64| {
            let path = dir.path().join(name);
            std::fs::write(&path, REPORT).unwrap();
            let at = SystemTime::now() - Duration::from_secs(ago);
            std::fs::File::options().write(true).open(&path).unwrap().set_modified(at).unwrap();
            path
        };
        put("Gorynych-old.ips", 3600);
        let [helper, app] = [put("gorynych-ear-1.ips", 50), put("Gorynych-1.ips", 10)];
        put("Safari-1.ips", 10);
        put("Gorynych-1.txt", 10);
        assert_eq!(reports(dir.path(), SystemTime::now() - Duration::from_secs(60)), [helper, app]);
    }
}
