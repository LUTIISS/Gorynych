//! Whose hand it was that has changed a file. Tools say which files they edit. A command says nothing, so whatever was touched while it
//! ran is its work. What nobody here has had in hand was changed by the person in an editor, or by a program of theirs.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use super::look::{Change, Stand};

/// The clock of the disk and the moment in which a program says something are not quite the same.
const EARLY: Duration = Duration::from_secs(1);
const LATE: Duration = Duration::from_secs(2);

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub(super) enum Who {
    /// A member, in its answer to this message. `has_said`: it has named the file. Otherwise only a command of it ran then.
    Member {
        id: String,
        seq: i64,
        has_said: bool,
    },
    /// The person, on this page.
    You,
    /// It was taken back, in this chat.
    Back(String),
    Nobody,
}

impl Who {
    pub fn written(all: &BTreeSet<Self>) -> String {
        let words = all.iter().map(|who| match who {
            Self::Member { id, seq, has_said: true } => format!("{id}:{seq}"),
            Self::Member { id, seq, has_said: false } => format!("{id}:{seq}?"),
            Self::You => "you".into(),
            Self::Back(chat) => format!("back:{chat}"),
            Self::Nobody => "?".into(),
        });
        words.collect::<Vec<_>>().join(" ")
    }

    pub fn read(written: &str) -> Vec<Self> {
        let member = |id: &str, seq: &str| {
            let (seq, has_said) = seq.strip_suffix('?').map_or((seq, true), |seq| (seq, false));
            Some(Self::Member { id: id.to_owned(), seq: seq.parse().ok()?, has_said })
        };
        let words = written.split(' ').map(|word| match word.rsplit_once(':') {
            Some(("back", chat)) => Self::Back(chat.to_owned()),
            Some((id, seq)) => member(id, seq).unwrap_or(Self::Nobody),
            None if word == "you" => Self::You,
            None => Self::Nobody,
        });
        words.collect()
    }
}

/// From when until when. Without an end it still goes on.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) struct Span {
    pub from: SystemTime,
    pub until: Option<SystemTime>,
}

/// Something that somebody does in a folder, as far as it is heard of.
#[derive(Clone, PartialEq, Debug)]
pub(super) struct Deed {
    pub who: Who,
    /// Its name among the tools of a member.
    pub name: String,
    /// What it says that it changes. Empty for a command, which may change anything.
    pub files: Vec<PathBuf>,
    /// Something that a member has left running while nobody waits for it: a server, a build that watches. It may go on for hours, so
    /// what is touched meanwhile may be its work, and may as well be the person's.
    pub beside: bool,
    /// It stands still while the person is asked about it, and what they do meanwhile is theirs.
    pub spans: Vec<Span>,
    pub is_done: bool,
}

impl Deed {
    /// It begins now.
    pub fn new(who: Who, name: &str, files: Vec<PathBuf>) -> Self {
        let mut deed = Self { who, name: name.to_owned(), files, beside: false, spans: Vec::new(), is_done: false };
        deed.goes_on();
        deed
    }

    pub fn goes_on(&mut self) {
        if self.spans.last().is_none_or(|span| span.until.is_some()) {
            self.spans.push(Span { from: SystemTime::now(), until: None });
        }
    }

    pub fn stands_still(&mut self) {
        if let Some(span) = self.spans.last_mut() {
            span.until.get_or_insert_with(SystemTime::now);
        }
    }

    pub fn ends(&mut self) {
        self.stands_still();
        self.is_done = true;
    }

    /// Whether it is this one of a member, and not over yet.
    pub fn goes_on_as(&self, member: &str, name: &str) -> bool {
        !self.is_done && self.name == name && matches!(&self.who, Who::Member { id, .. } if id == member)
    }

    fn goes_on_at(&self, at: SystemTime, early: Duration, late: Duration) -> bool {
        self.spans.iter().any(|span| at + early >= span.from && span.until.is_none_or(|until| at <= until + late))
    }

    /// Nothing that a look after this moment finds can be its work. A tool that names its file has written it before it is over, and
    /// what a command has started may still write.
    pub fn is_over(&self, before: SystemTime) -> bool {
        let late = if self.files.is_empty() { LATE } else { Duration::ZERO };
        self.is_done && self.spans.iter().all(|span| span.until.is_some_and(|until| until + late < before))
    }

    /// `has_said`: it has named the file that this is about.
    fn by(&self, has_said: bool) -> Who {
        match &self.who {
            Who::Member { id, seq, .. } => Who::Member { id: id.clone(), seq: *seq, has_said },
            who => who.clone(),
        }
    }
}

/// Everybody who can have made this change since the last look.
pub(super) fn whose(change: &Change, folder: &Path, deeds: &[Deed]) -> BTreeSet<Who> {
    let path = folder.join(&change.path);
    // Of a file that is gone nobody knows when.
    let covers = |deed: &Deed, early, late| change.at.is_none_or(|at| deed.goes_on_at(at, early, late));
    let named: Vec<&Deed> = deeds.iter().filter(|deed| deed.files.contains(&path)).collect();
    if let Some(back) = named.iter().find(|deed| matches!(deed.who, Who::Back(_)) && covers(deed, EARLY, LATE)) {
        return BTreeSet::from([back.who.clone()]);
    }
    let mut who: BTreeSet<Who> = named.iter().map(|deed| deed.by(true)).collect();
    if named.iter().any(|deed| covers(deed, EARLY, LATE)) {
        return who;
    }
    // Somebody has touched it after the last of them, or nobody has named it at all.
    let is_member = |deed: &&Deed| matches!(deed.who, Who::Member { .. }) && !deed.files.contains(&path);
    let others: Vec<&Deed> = deeds.iter().filter(is_member).collect();
    // A command that has ended a moment ago only when nobody else was at it in this very moment. A tool that has named another file may
    // write more than it says, but only while it runs: right after it the person may do something themselves.
    for (early, late) in [(Duration::ZERO, Duration::ZERO), (EARLY, LATE)] {
        let may_be = |deed: &Deed| deed.files.is_empty() || late.is_zero() && change.at.is_some();
        let ran = others.iter().filter(|deed| !deed.beside && may_be(deed) && covers(deed, early, late));
        let ran: Vec<Who> = ran.map(|deed| deed.by(false)).collect();
        if !ran.is_empty() {
            who.extend(ran);
            return who;
        }
    }
    let beside = others.iter().filter(|deed| deed.beside && covers(deed, EARLY, LATE));
    who.extend(beside.map(|deed| deed.by(false)));
    who.insert(Who::Nobody);
    who
}

/// Everybody else who has touched one of the files of a deed since the last look and before it began, each with the moment in which it
/// was. They are not known yet: a tool says its files, a command and the person say nothing.
pub(super) fn earlier(deed: &Deed, folder: &Path, deeds: &[Deed], looked: SystemTime) -> Vec<Deed> {
    let mut found = Vec::new();
    for file in &deed.files {
        let Ok(path) = file.strip_prefix(folder) else { continue };
        let written = file.symlink_metadata().and_then(|about| about.modified()).ok();
        let Some(at) = written.filter(|at| *at > looked) else { continue };
        let path = path.to_string_lossy().into_owned();
        let change = Change { path, was: Stand::Nothing, now: Stand::Nothing, at: Some(at) };
        let named: BTreeSet<Who> =
            deeds.iter().filter(|one| one.files.contains(file)).map(|one| one.by(true)).collect();
        for who in whose(&change, folder, deeds).difference(&named) {
            let spans = vec![Span { from: at, until: Some(at) }];
            let files = vec![file.clone()];
            found.push(Deed { who: who.clone(), name: String::new(), files, beside: false, spans, is_done: true });
        }
    }
    found
}

/// As the disk names it, also when the file itself is not there yet.
pub(super) fn whole(path: &Path) -> PathBuf {
    let place = path.parent().and_then(|folder| folder.canonicalize().ok()).zip(path.file_name());
    place.map_or_else(|| path.to_owned(), |(folder, name)| folder.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::before::look::Stand;

    const START: SystemTime = SystemTime::UNIX_EPOCH;

    fn at(seconds: u64) -> SystemTime {
        START + Duration::from_secs(1000 + seconds)
    }

    fn deed(id: &str, files: &[&str], from: u64, until: Option<u64>) -> Deed {
        let files = files.iter().map(|file| Path::new("/p").join(file)).collect();
        let who = Who::Member { id: id.into(), seq: 7, has_said: true };
        let spans = vec![Span { from: at(from), until: until.map(at) }];
        Deed { who, name: "t".into(), files, beside: false, spans, is_done: until.is_some() }
    }

    fn change(path: &str, touched: Option<u64>) -> Change {
        Change { path: path.into(), was: Stand::Nothing, now: Stand::Nothing, at: touched.map(at) }
    }

    fn hands(change: &Change, deeds: &[Deed]) -> String {
        Who::written(&whose(change, Path::new("/p"), deeds))
    }

    #[test]
    fn a_file_belongs_to_whoever_has_named_it_or_had_a_command_running_when_it_was_touched() {
        let deeds = [deed("claude", &["a.ts"], 0, Some(1)), deed("codex", &[], 10, Some(20))];
        assert_eq!(hands(&change("a.ts", Some(1)), &deeds), "claude:7");
        assert_eq!(hands(&change("lock", Some(15)), &deeds), "codex:7?", "a command says no names");
        assert_eq!(hands(&change("lock", Some(22)), &deeds), "codex:7?", "the disk may be a little late");
        assert_eq!(hands(&change("lock", Some(30)), &deeds), "?", "nobody here did anything then");
        assert_eq!(hands(&change("a.ts", Some(15)), &deeds), "claude:7 codex:7?");
        let quick = [deed("claude", &[], 0, Some(10)), deed("codex", &[], 11, Some(20))];
        assert_eq!(hands(&change("lock", Some(12)), &quick), "codex:7?", "whoever is at it goes before whoever was");
        let both = [deed("claude", &[], 0, Some(20)), deed("codex", &[], 5, Some(20))];
        assert_eq!(hands(&change("lock", Some(12)), &both), "claude:7? codex:7?", "nobody can tell them apart");
    }

    #[test]
    fn whoever_edits_a_file_after_the_agent_is_somebody_else() {
        let deeds = [deed("claude", &["a.ts"], 0, Some(1))];
        assert_eq!(hands(&change("a.ts", Some(30)), &deeds), "claude:7 ?");
        // It still runs.
        assert_eq!(hands(&change("b.ts", Some(500)), &[deed("claude", &[], 0, None)]), "claude:7?");
    }

    #[test]
    fn a_tool_may_write_more_than_it_says_while_it_runs_and_not_a_moment_longer() {
        let deeds = [deed("claude", &["a.ts"], 10, Some(12))];
        assert_eq!(hands(&change("b.ts", Some(11)), &deeds), "claude:7?", "a formatter that runs with it");
        assert_eq!(hands(&change("b.ts", Some(13)), &deeds), "?", "the person, beside it");
        assert_eq!(hands(&change("b.ts", None), &deeds), "?");
        let both = [deed("claude", &["a.ts"], 10, Some(12)), deed("codex", &[], 0, Some(50))];
        assert_eq!(hands(&change("b.ts", Some(11)), &both), "claude:7? codex:7?");
        assert_eq!(hands(&change("b.ts", Some(13)), &both), "codex:7?");
    }

    #[test]
    fn what_the_person_does_while_an_agent_waits_for_a_yes_is_theirs() {
        let spans = vec![Span { from: at(0), until: Some(at(1)) }, Span { from: at(600), until: None }];
        let asked = Deed { spans, is_done: false, ..deed("claude", &[], 0, None) };
        assert_eq!(hands(&change("a.ts", Some(300)), std::slice::from_ref(&asked)), "?");
        assert_eq!(hands(&change("a.ts", Some(601)), std::slice::from_ref(&asked)), "claude:7?");
        assert!(!asked.is_over(at(5000)), "it goes on");
    }

    #[test]
    fn whoever_has_touched_a_file_before_a_tool_writes_into_it_is_not_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        let folder = &dir.path().canonicalize().unwrap();
        let file = folder.join("a.ts");
        std::fs::write(&file, "by hand").unwrap();
        let at = file.metadata().unwrap().modified().unwrap();
        let second = Duration::from_secs(1);
        let edit = |from| {
            let spans = vec![Span { from, until: None }];
            Deed { files: vec![file.clone()], spans, ..deed("claude", &[], 0, None) }
        };
        let who = |deeds: &[Deed], looked| -> Vec<String> {
            let found = earlier(&deeds[0], folder, deeds, looked);
            assert!(found.iter().all(|one| one.is_done && one.files == deeds[0].files));
            found.iter().map(|one| Who::written(&BTreeSet::from([one.who.clone()]))).collect()
        };
        let before = at - 60 * second;
        assert_eq!(who(&[edit(at + 5 * second)], before), ["?"], "in an editor");
        assert!(who(&[edit(at + 5 * second)], at + second).is_empty(), "the last look has seen that already");
        assert!(who(&[edit(at)], before).is_empty(), "that was the tool itself");
        let spans = vec![Span { from: at - second, until: Some(at + second) }];
        let command = Deed { spans, ..deed("codex", &[], 0, Some(1)) };
        assert_eq!(who(&[edit(at + 5 * second), command], before), ["codex:7?"]);

        // The tool writes, and the disk tells only of that.
        let mut deeds = vec![edit(at + 5 * second)];
        deeds.extend(earlier(&deeds[0], folder, &deeds, before));
        let change =
            Change { path: "a.ts".into(), was: Stand::Nothing, now: Stand::Nothing, at: Some(at + 6 * second) };
        assert_eq!(Who::written(&whose(&change, folder, &deeds)), "claude:7 ?");
    }

    #[test]
    fn a_file_that_is_gone_was_removed_by_a_command_when_there_was_one() {
        assert_eq!(hands(&change("a.ts", None), &[deed("codex", &[], 0, Some(1))]), "codex:7?");
        assert_eq!(hands(&change("a.ts", None), &[deed("codex", &["b.ts"], 0, Some(1))]), "?");
    }

    #[test]
    fn what_a_server_in_the_background_may_have_written_may_be_the_persons_as_well() {
        let server = || Deed { beside: true, ..deed("claude", &[], 0, None) };
        assert_eq!(hands(&change("a.ts", Some(500)), &[server()]), "claude:7? ?");
        let both = [server(), deed("codex", &[], 400, Some(501))];
        assert_eq!(hands(&change("a.ts", Some(500)), &both), "codex:7?", "somebody else was at it in this very moment");
    }

    #[test]
    fn a_file_that_was_taken_back_a_moment_after_the_agent_was_stopped_is_taken_back_and_nothing_else() {
        let back = Deed { who: Who::Back("chat".into()), ..deed("", &["a.ts", "b.ts"], 11, Some(11)) };
        let deeds = [deed("claude", &["a.ts"], 0, Some(10)), back, deed("claude", &[], 9, Some(10))];
        assert_eq!(hands(&change("a.ts", Some(11)), &deeds), "back:chat");
        assert_eq!(hands(&change("b.ts", None), &deeds), "back:chat", "one that goes has no time");
        assert_eq!(hands(&change("a.ts", Some(500)), &deeds), "claude:7 back:chat ?");
    }

    #[test]
    fn an_edit_is_done_with_at_the_next_look_and_a_command_a_little_later() {
        assert!(deed("claude", &["a.ts"], 0, Some(10)).is_over(at(11)));
        assert!(!deed("claude", &[], 0, Some(10)).is_over(at(11)));
        assert!(deed("claude", &[], 0, Some(10)).is_over(at(13)));
        assert!(!deed("claude", &["a.ts"], 0, None).is_over(at(500)));
        // It has stopped only to ask.
        let asked = Deed { is_done: false, ..deed("claude", &[], 0, Some(10)) };
        assert!(!asked.is_over(at(500)));
    }

    #[test]
    fn what_is_written_down_is_read_as_it_was() {
        let member = |has_said| Who::Member { id: "a-b".into(), seq: 12, has_said };
        let all = BTreeSet::from([member(true), member(false), Who::You, Who::Back("c-d".into()), Who::Nobody]);
        assert_eq!(BTreeSet::from_iter(Who::read(&Who::written(&all))), all);
    }
}
