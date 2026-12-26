//! What was said in a terminal with Codex and Antigravity. Claude Code writes down where a line was said, and its files are
//! read (sessions.rs). These two are asked. Codex keeps a name for every message, and ours begin in a way of their own.
//! Antigravity tells neither a time nor who it was, so there everything after the answer to our last words is new.
//! Asking starts the program, so it is only done when the file of the conversation has changed since.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::Result;
use serde_json::Value;

use crate::core::Core;
use crate::model::Body;
use crate::provider::Provider;
use crate::sessions::{COPY_OF, Dialogue, From, Mark, Session, turn_of_codex};
use crate::store::{self, MemberRow, Store};
use crate::transcript::Said;
use crate::{codex, note, talk, word};

/// Two clocks look at the end of one answer, ours and that of the program. In seconds.
const APART: i64 = 5;
/// So much of a chat is looked through for our own words.
const MANY: usize = 4000;
/// Whoever writes does not wait for longer until the words from the terminal stand before the message.
const PATIENCE: Duration = Duration::from_secs(8);

fn seconds(at: &str) -> Option<i64> {
    Some(at.parse::<jiff::Timestamp>().ok()?.as_second())
}

/// With the pages that a database has not taken in yet.
fn changed(file: &Path) -> Option<i64> {
    let beside = PathBuf::from(format!("{}-wal", file.display()));
    let of = |file: &Path| Some(jiff::Timestamp::try_from(file.metadata().ok()?.modified().ok()?).ok()?.as_second());
    of(file).max(of(&beside))
}

/// What we know of a conversation: when our answers have ended, and which messages it was given, how many and the last one.
#[derive(Default)]
struct Known {
    ends: HashSet<i64>,
    words: HashSet<String>,
    given: usize,
    last_words: String,
}

fn known(store: &Store, member: &MemberRow) -> Result<Known> {
    let mut known = Known::default();
    for event in store.page(&member.chat, i64::MAX, MANY)? {
        match event.body {
            Body::Turn { .. } if event.member_id.as_ref() == Some(&member.id) => {
                known.ends.extend(seconds(&event.at));
            }
            Body::User { text, to, .. } | Body::Relay { text, to, .. } if to.contains(&member.id) => {
                known.given += 1;
                known.last_words = talk::without_ours(&text).trim().to_owned();
                known.words.insert(known.last_words.clone());
            }
            _ => {}
        }
    }
    Ok(known)
}

/// Whether a turn of Codex was begun here.
fn is_ours(turn: &Value, known: &Known) -> bool {
    let messages = || turn["items"].as_array().into_iter().flatten().filter(|item| item["type"] == "userMessage");
    let names: Vec<&str> = messages().filter_map(|item| item["clientId"].as_str()).collect();
    if !names.is_empty() {
        return names.iter().any(|name| name.starts_with(codex::OURS));
    }
    // Until version 0.10 ours had no name either, and those of `codex exec` never have one.
    let ended = turn["completedAt"].as_i64();
    if ended.is_some_and(|ended| known.ends.iter().any(|ours| (ours - ended).abs() <= APART)) {
        return true;
    }
    // An answer that was cut off here ended at another time for each of us, but it is known by its message.
    messages().any(|item| {
        let words: String =
            item["content"].as_array().into_iter().flatten().filter_map(|it| it["text"].as_str()).collect();
        let theirs = talk::without_ours(&words).trim();
        !words.is_empty() && (theirs.is_empty() || known.words.contains(theirs))
    })
}

/// A turn in which Codex has only made room for itself tells nothing.
fn tells(turn: &Value) -> bool {
    let items = turn["items"].as_array().into_iter().flatten();
    items.map(|item| &item["type"]).any(|kind| kind == "userMessage" || kind == "agentMessage")
}

/// The turns from the end of a conversation back to the one that was seen last.
struct News<'a> {
    mark: &'a Mark,
    turns: Vec<Value>,
}

impl News<'_> {
    /// Whether to go on looking.
    fn take(&mut self, turn: &Value) -> bool {
        let begun = turn["startedAt"].as_i64();
        let is_seen = match &self.mark.turn {
            // It may be gone, when the person went back in the terminal.
            Some((last, when)) => turn["id"] == *last || begun.is_some_and(|begun| begun < *when),
            None => begun.zip(seconds(&self.mark.at)).is_some_and(|(begun, moment)| begun <= moment),
        };
        // One that is still going on comes when it is whole.
        if !is_seen && !(self.turns.is_empty() && turn["status"] == "inProgress") {
            self.turns.push(turn.clone());
        }
        !is_seen
    }

    /// What was said elsewhere, the oldest first, and up to which turn that is.
    fn told(&self, folder: &Path, known: &Known) -> (Vec<Said>, Option<(String, i64)>) {
        let new = self.turns.iter().rev().filter(|turn| tells(turn) && !is_ours(turn, known));
        let said = new.flat_map(|turn| turn_of_codex(turn, folder, 0)).collect();
        let last = self
            .turns
            .first()
            .and_then(|turn| Some((turn["id"].as_str()?.to_owned(), turn["startedAt"].as_i64().unwrap_or_default())));
        (said, last.or_else(|| self.mark.turn.clone()))
    }
}

/// Everything after the answer to our last words. Nothing when more was said than we know of, and nobody can tell what.
fn after(said: Vec<Said>, known: &Known) -> Option<Vec<Said>> {
    let is_message = |(_, body): &Said| matches!(body, Body::User { .. });
    let messages: Vec<usize> = (0..said.len()).filter(|place| is_message(&said[*place])).collect();
    let is_ours = |place: &usize| {
        // The program was given more than the words: where the files lie, for example.
        matches!(&said[*place].1, Body::User { text, .. } if !known.last_words.is_empty() && text.contains(&known.last_words))
    };
    // By its number, because the person may have said the same once more. After a talk was shortened the numbers are others.
    let by_number = known.given.checked_sub(1).and_then(|last| messages.get(last)).filter(|place| is_ours(place));
    let Some(ours) = by_number.or_else(|| messages.iter().rfind(|place| is_ours(place))) else {
        return (messages.len() <= known.given).then(Vec::new);
    };
    let next = messages.iter().find(|place| *place > ours);
    Some(next.map_or_else(Vec::new, |next| said[*next..].to_vec()))
}

/// Whether a process that is not one of ours has this file open. Two would write into one conversation then.
#[cfg(target_os = "macos")]
pub fn is_held_by_another(file: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt as _;
    unsafe extern "C" {
        fn proc_listpidspath(
            kind: u32,
            of: u32,
            path: *const libc::c_char,
            flags: u32,
            buffer: *mut libc::c_void,
            size: libc::c_int,
        ) -> libc::c_int;
    }
    const ALL: u32 = 1;
    let Ok(path) = std::ffi::CString::new(file.as_os_str().as_bytes()) else { return false };
    let mut found = [0_i32; 64];
    let size = libc::c_int::try_from(size_of_val(&found)).unwrap_or_default();
    // SAFETY: the path ends with a zero, and the buffer is as large as is said.
    let written = unsafe { proc_listpidspath(ALL, 0, path.as_ptr(), 0, found.as_mut_ptr().cast(), size) };
    let many = usize::try_from(written).unwrap_or_default() / size_of::<i32>();
    let me = std::process::id();
    found.iter().take(many).any(|pid| *pid > 0 && pid.unsigned_abs() != me && parent(*pid) != Some(me))
}

#[cfg(target_os = "macos")]
fn parent(pid: i32) -> Option<u32> {
    crate::sessions::about(pid).map(|about| about.pbi_ppid)
}

#[cfg(not(target_os = "macos"))]
pub fn is_held_by_another(_file: &Path) -> bool {
    false
}

impl Core {
    /// Where Antigravity keeps a conversation.
    pub(crate) fn file_of_antigravity(&self, id: &str) -> Option<PathBuf> {
        uuid::Uuid::parse_str(id).ok()?;
        Some(self.home().join(".gemini/antigravity-cli/conversations").join(format!("{id}.db")))
    }

    /// Codex has said where it keeps the conversation of a member.
    pub(crate) fn kept_in(&self, member: &str, file: PathBuf) {
        let inner = self.lock();
        let kept = Mark::of(&inner.store, member).and_then(|mark| {
            // A copy lies elsewhere, and what we know of the time of the first one says nothing about it.
            let changed = mark.changed.filter(|_| mark.file.as_ref() == Some(&file));
            inner.store.write(|to| Mark { file: Some(file), changed, ..mark }.keep(to, member))
        });
        if let Err(problem) = kept {
            note!("it was not noted where a conversation lies: {problem:#}");
        }
    }

    /// What was said with these two in a terminal comes into the chat, for whoever opens it. That takes a second or a few, and
    /// only when something has changed.
    pub async fn follow_elsewhere(self: &Arc<Self>, chat: &str) -> Result<()> {
        // Whoever comes while somebody asks already waits for the same answer.
        let one = {
            let mut asking = self.asking.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            asking.entry(chat.to_owned()).or_default().clone()
        };
        let _one = one.lock().await;
        let members = self.lock().store.members(chat)?;
        for member in members.iter().filter(|member| member.account.provider != Provider::Claude && !member.busy) {
            // Until a copy has been made there is nothing of its own that could go on elsewhere.
            let session = member.session.as_ref().filter(|session| !session.starts_with(COPY_OF));
            if let Some(session) = session
                && let Some(mark) = self.is_to_ask(member, session)?
            {
                self.ask_one(member, session, mark).await?;
            }
        }
        Ok(())
    }

    /// The same before a message: what was said in the terminal stands before it, and not behind it.
    pub async fn bring_up_to_date(self: &Arc<Self>, chat: &str) {
        if let Ok(Err(problem)) = tokio::time::timeout(PATIENCE, self.follow_elsewhere(chat)).await {
            note!("what was said elsewhere did not come: {problem:#}");
        }
    }

    /// And before an answer that has broken off is taken up: in the terminal it may have gone on already.
    pub async fn bring_member_up_to_date(self: &Arc<Self>, member: &str) {
        let row = self.lock().store.member(member);
        if let Ok(Some(row)) = row {
            self.catch_up(&row.chat);
            self.bring_up_to_date(&row.chat).await;
        }
    }

    /// Somebody takes a message, and nobody has asked before what was said elsewhere: the clock has sent it, or the program was
    /// too slow. After the answer nothing would look new, so it is noted.
    pub(crate) fn note_if_behind(&self, member: &str) {
        let row = self.lock().store.member(member);
        let Ok(Some(row)) = row else { return };
        let session = row.session.as_ref().filter(|session| !session.starts_with(COPY_OF));
        if row.account.provider != Provider::Claude
            && let Some(session) = session
            && let Ok(Some(mark)) = self.is_to_ask(&row, session)
        {
            let _ = self.lock().store.write(|to| Mark { is_behind: true, ..mark }.keep(to, member));
        }
    }

    /// How far we are with it, if there may be more.
    fn is_to_ask(&self, member: &MemberRow, session: &str) -> Result<Option<Mark>> {
        let inner = self.lock();
        let mut mark = Mark::of(&inner.store, &member.id)?;
        let is_codex = member.account.provider == Provider::Codex;
        if !is_codex {
            mark.file = self.file_of_antigravity(session);
        }
        // Where Codex keeps it is not known before it was asked once.
        let Some(file) = &mark.file else { return Ok(is_codex.then_some(mark)) };
        // A file that is not there has nothing to tell.
        let Some(now) = changed(file) else { return Ok(None) };
        // It also changes with every answer that is given here, a moment after its end at the latest.
        let ours = inner.store.last_end(member)?.as_deref().and_then(seconds).unwrap_or_default();
        let is_new = now > ours + APART && mark.changed.is_none_or(|before| now > before);
        Ok((is_new || mark.is_behind).then_some(mark))
    }

    async fn ask_one(self: &Arc<Self>, member: &MemberRow, session: &str, mark: Mark) -> Result<()> {
        let (known, folder, before) = {
            let inner = self.lock();
            let folder = PathBuf::from(inner.store.folder_of(&member.chat)?.unwrap_or_default());
            (known(&inner.store, member)?, folder, Mark::of(&inner.store, &member.id)?)
        };
        // From before the question: what is written after it is asked for the next time.
        let mut seen = Mark { changed: mark.file.as_deref().and_then(changed), is_behind: false, ..mark };
        let _at_work = self.at_work();
        let mut talk = Dialogue::open(self, &member.account).await?;
        let mut asked = Session::unknown(&member.account, session);
        asked.folder = folder.to_string_lossy().into_owned();
        asked.at = store::now();
        let said = if member.account.provider == Provider::Codex {
            let mut news = News { mark: &seen, turns: Vec::new() };
            let told = talk.turns(session, From::End, |turn| news.take(turn)).await;
            let (said, last) = news.told(&folder, &known);
            seen.turn = last;
            told.map(|()| Some(said))
        } else {
            talk.tell(&asked).await.map(|story| after(story.said, &known))
        };
        talk.close().await;
        // It has gone on, and nobody can say with what.
        let said = said?.unwrap_or_else(|| {
            let text = word!(
                "В терминале этот разговор ушёл дальше. Агент помнит всё, но показать здесь, что там сказано, не может",
                "This conversation went on in the terminal. The agent remembers all of it but cannot show here what was said there"
            );
            vec![(store::now(), Body::Note { text: text.into() })]
        });
        self.take_in(member, said, &before, seen)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn words(said: &[Said]) -> Vec<&str> {
        let of = |(_, body): &'_ Said| matches!(body, Body::User { .. } | Body::Answer { .. });
        said.iter()
            .filter(|one| of(one))
            .map(|(_, body)| match body {
                Body::User { text, .. } | Body::Answer { text } => text.as_str(),
                _ => unreachable!(),
            })
            .collect()
    }

    /// As codex 0.178.0 tells it. `ended`: missing while it goes on.
    fn turn(begun: i64, ended: Option<i64>, name: Option<&str>, words: &str) -> Value {
        let status = if ended.is_some() { "completed" } else { "inProgress" };
        json!({"id":format!("turn {begun}"),"status":status,"startedAt":begun,"completedAt":ended,"items":[
            {"type":"userMessage","id":"1","clientId":name,"content":[{"type":"text","text":words,"text_elements":[]}]},
            {"type":"agentMessage","id":"2","text":"да"}]})
    }

    fn told(turns: &[Value], mark: &Mark, known: &Known) -> (Vec<Said>, Option<(String, i64)>) {
        let mut news = News { mark, turns: Vec::new() };
        // It tells them from the end.
        for turn in turns.iter().rev() {
            if !news.take(turn) {
                break;
            }
        }
        news.told(Path::new("/p"), known)
    }

    #[test]
    fn of_the_turns_of_codex_only_those_of_others_are_news() {
        let known = Known {
            ends: HashSet::from([212]),
            words: HashSet::from(["здесь, и оборвано".to_owned()]),
            ..Known::default()
        };
        let cut_off = |begun: i64, words: &str| {
            let mut turn = turn(begun, None, None, words);
            turn["status"] = json!("interrupted");
            turn
        };
        let turns = [
            turn(100, Some(110), Some("a-terminal"), "давно"),
            // Ours, from before the app gave names to its messages: it has ended with one of our answers.
            turn(200, Some(210), None, "здесь, без имени"),
            // The app was closed in the middle, and then it went on with a press.
            cut_off(220, "<about>\nкто ты здесь\n</about>\n\nздесь, и оборвано"),
            cut_off(230, talk::GO_ON),
            turn(300, Some(310), Some("gorynych-1"), "здесь"),
            turn(400, Some(410), Some("a-terminal"), "там"),
            // Somebody has only made room.
            json!({"id":"turn 500","status":"completed","startedAt":500,"completedAt":501,"items":[{"type":"contextCompaction","id":"c"}]}),
            turn(600, Some(601), None, "по команде"),
            turn(700, None, Some("a-terminal"), "ещё идёт"),
        ];
        let begun_here = Mark::default();
        let (said, last) = told(&turns, &begun_here, &known);
        assert_eq!(words(&said), ["давно", "да", "там", "да", "по команде", "да"]);
        assert_eq!(last, Some(("turn 600".into(), 600)), "the one that goes on is asked for once more");
        // It came from a terminal, and everything up to then is here.
        let opened = Mark { at: "1970-01-01T00:01:50Z".into(), ..Mark::default() };
        assert_eq!(words(&told(&turns, &opened, &known).0), ["там", "да", "по команде", "да"]);
        let looked = Mark { turn: Some(("turn 400".into(), 400)), ..Mark::default() };
        assert_eq!(words(&told(&turns, &looked, &known).0), ["по команде", "да"]);
        // The person went back in the terminal, and the turn we have seen last is not there any more.
        let gone_back = [turns[0].clone(), turn(420, Some(430), Some("a-terminal"), "иначе")];
        assert_eq!(words(&told(&gone_back, &looked, &known).0), ["иначе", "да"], "and nothing comes twice");
        // Nothing new: we stay where we were.
        assert_eq!(told(&turns[..6], &looked, &known), (Vec::new(), looked.turn.clone()));
    }

    #[test]
    fn without_times_everything_after_the_answer_to_our_last_words_is_news() {
        let user = |text: &str| {
            let (to, files) = (Vec::new(), Vec::new());
            (String::new(), Body::User { text: text.into(), to, files, repeated: false, offered: false })
        };
        let answer = |text: &str| (String::new(), Body::Answer { text: text.into() });
        let known = |given: usize, words: &str| Known { given, last_words: words.into(), ..Known::default() };
        // The program was told where a file lies as well.
        let all =
            [user("раз"), answer("1"), user("дальше\n/a/b.png"), answer("2"), answer("3"), user("там"), answer("4")];
        assert_eq!(words(&after(all.to_vec(), &known(2, "дальше")).unwrap()), ["там", "4"]);
        assert_eq!(after(all[..5].to_vec(), &known(2, "дальше")), Some(Vec::new()));
        // The same words once more, over there: they are not taken for ours.
        let again = [&all[..], &[user("дальше"), answer("5")]].concat();
        assert_eq!(words(&after(again.clone(), &known(2, "дальше")).unwrap()), ["там", "4", "дальше", "5"]);
        // It was shortened, so the numbers are others, and still our words are found.
        assert_eq!(words(&after(again[2..7].to_vec(), &known(9, "дальше")).unwrap()), ["там", "4"]);
        // Nobody can tell what is new. And when there is no more than we know of, nothing is.
        assert_eq!(after(all.to_vec(), &known(2, "чего там нет")), None);
        assert_eq!(after(all.to_vec(), &known(3, "чего там нет")), Some(Vec::new()));
    }
}
