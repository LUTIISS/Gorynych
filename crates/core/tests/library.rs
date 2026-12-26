//! The library of skills, in a home folder of our own: who sees what, what is kept, and that nothing is ever lost.

mod common;

use std::collections::BTreeSet;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use common::Desk;
use gorynych_core::library::{By, Changed, Kept, NewSkill, Opened, Save};
use gorynych_core::provider::Provider::{self, Antigravity, Claude, Codex};
use tokio::test;

impl Desk {
    fn home(&self) -> PathBuf {
        self.data.join("home")
    }

    fn write(&self, path: &str, text: &str) -> PathBuf {
        let file = self.home().join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, text).unwrap();
        file
    }

    fn read(&self, path: &str) -> String {
        std::fs::read_to_string(self.home().join(path)).unwrap_or_else(|_| "-".into())
    }

    fn skill(&self, id: &str) -> Kept {
        self.core.library().unwrap().skills.into_iter().find(|skill| skill.id == id).unwrap()
    }

    fn open(&self, id: &str) -> Opened {
        self.core.open_skill(id, None).unwrap()
    }

    fn save(&self, id: &str, text: &str) -> Opened {
        let was = self.open(id).version;
        let save = Save { text: text.into(), was, note: Some("короче".into()), place: None };
        self.core.save_skill(id, &save).unwrap()
    }
}

fn text(name: &str, rest: &str) -> String {
    format!("---\nname: {name}\ndescription: Умеет {name}\n---\n{rest}\n")
}

fn programs(skill: &Kept) -> Vec<Provider> {
    let all: BTreeSet<Provider> = skill.places.iter().flat_map(|place| place.programs.iter().copied()).collect();
    all.into_iter().collect()
}

/// Who, how many lines more and less.
fn history(skill: &Opened) -> Vec<(By, u32, u32)> {
    skill.versions.iter().map(|version| (version.by, version.added, version.removed)).collect()
}

/// macOS does not let anybody see it for a moment, or it lies on a drive that is away.
#[test(flavor = "multi_thread")]
async fn a_shelf_that_nobody_can_look_at_has_not_lost_its_skills() {
    let desk = Desk::new().await;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    let is_gone = || desk.skill("yours:tidy").gone;
    assert!(!is_gone());
    let shelf = desk.home().join(".claude/skills");
    let lets_see = |mode| std::fs::set_permissions(&shelf, std::fs::Permissions::from_mode(mode)).unwrap();
    lets_see(0o000);
    let was_gone = is_gone();
    lets_see(0o755);
    assert!(!was_gone, "all of them stand among the deleted ones, and a press would lay them down anew");
    let drive = desk.home().join("drive");
    std::fs::create_dir(&drive).unwrap();
    std::fs::rename(&shelf, drive.join("skills")).unwrap();
    symlink(drive.join("skills"), &shelf).unwrap();
    assert!(!is_gone());
    std::fs::rename(&drive, desk.home().join("away")).unwrap();
    assert!(!is_gone(), "the drive is only away");
    // Whoever takes the shelf away means it.
    std::fs::remove_file(&shelf).unwrap();
    assert!(is_gone());
}

#[test(flavor = "multi_thread")]
async fn a_skill_is_one_wherever_it_lies() {
    let desk = Desk::new().await;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    desk.write(".claude/skills/tidy/scripts/run.sh", "#!/bin/sh\n");
    desk.write(".claude/skills/tidy/node_modules/big/index.js", "built");
    desk.write(".agents/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    desk.write(".agents/skills/tidy/scripts/run.sh", "#!/bin/sh\n");
    let shelf = desk.home().join(".gemini/config/skills");
    std::fs::create_dir_all(&shelf).unwrap();
    symlink(desk.home().join(".claude/skills/tidy"), shelf.join("tidy")).unwrap();
    desk.write(".claude/commands/pickup.md", "Подними работу");
    // No skills: what a program keeps for itself, a folder without words, a file beside the folders.
    desk.write(".codex/skills/.system/imagegen/SKILL.md", &text("imagegen", ""));
    desk.write(".claude/skills/.old/SKILL.md", &text("old", ""));
    desk.write(".claude/skills/synced/one/SKILL.md", &text("one", ""));
    desk.write(".claude/skills/README.md", "О скиллах");
    std::fs::create_dir_all(desk.folder.join(".claude/skills/deploy")).unwrap();
    std::fs::write(desk.folder.join(".claude/skills/deploy/SKILL.md"), text("deploy", "Выложи")).unwrap();

    let library = desk.core.library().unwrap();
    let names: Vec<&str> = library.skills.iter().map(|skill| skill.name.as_str()).collect();
    assert_eq!(names, ["deploy", "pickup", "tidy"]);
    let [deploy, pickup, tidy] = library.skills.as_slice() else { panic!() };
    assert_eq!((deploy.project_id.as_ref(), programs(deploy)), (Some(&desk.project), vec![Claude]));
    assert!(pickup.command && !tidy.command);
    assert_eq!((tidy.description.as_str(), tidy.files, tidy.versions, tidy.apart), ("Умеет tidy", 2, 1, false));
    let places: Vec<(bool, &[Provider])> = tidy.places.iter().map(|one| (one.same, one.programs.as_slice())).collect();
    assert_eq!(places, [(true, [Claude, Antigravity].as_slice()), (true, &[Codex, Antigravity])]);
    assert!(library.kept_since.is_some());
    // When it was changed is known from the files, not from the first look at them.
    let long_ago = SystemTime::now() - Duration::from_secs(9 * 24 * 3600);
    let file = desk.write(".codex/prompts/old.md", "Старое");
    std::fs::File::open(file).unwrap().set_modified(long_ago).unwrap();
    let old = desk.skill("yours:old.md");
    assert!(old.changed_at < tidy.changed_at, "{}", old.changed_at);
    assert_eq!(programs(&old), [Codex]);
}

#[test(flavor = "multi_thread")]
async fn every_version_is_kept_whoever_makes_it_and_comes_back_whole() {
    let mut desk = Desk::new().await;
    let id = "yours:tidy";
    let first = text("tidy", "Раз\nДва");
    desk.write(".claude/skills/tidy/SKILL.md", &first);
    desk.write(".claude/skills/tidy/more/notes.md", "Заметки\n");
    desk.write(".agents/skills/tidy/SKILL.md", &first);
    desk.write(".agents/skills/tidy/more/notes.md", "Заметки\n");
    assert_eq!(history(&desk.open(id)), [(By::First, 7, 0)]);

    // Here, into both places.
    let mine = desk.save(id, &text("tidy", "Раз\nТри"));
    assert_eq!((mine.versions[0].by, mine.versions[0].note.as_deref()), (By::You, Some("короче")));
    assert_eq!(desk.read(".agents/skills/tidy/SKILL.md"), text("tidy", "Раз\nТри"));
    // The same again is no version.
    assert_eq!(desk.save(id, &text("tidy", "Раз\nТри")).versions.len(), 2);
    // An agent changes one file and takes another away.
    desk.write(".claude/skills/tidy/run.sh", "#!/bin/sh\necho раз\n");
    desk.write(".agents/skills/tidy/run.sh", "#!/bin/sh\necho раз\n");
    for shelf in [".claude", ".agents"] {
        std::fs::remove_dir_all(desk.home().join(shelf).join("skills/tidy/more")).unwrap();
    }
    // Nobody has the page open, and the core looks by itself.
    desk.core.watch_skills();
    desk.until("news of the library", |push| matches!(push, gorynych_core::model::Push::Library {}).then_some(()))
        .await;
    let now = desk.open(id);
    assert_eq!(history(&now), [(By::Outside, 2, 1), (By::You, 1, 1), (By::First, 7, 0)]);

    let old = desk.core.old_skill(id, &now.versions[1].id).unwrap();
    assert_eq!(old.text, text("tidy", "Раз\nТри"));
    let wanted = "diff --git a/SKILL.md b/SKILL.md\n--- a/SKILL.md\n+++ b/SKILL.md\n@@ -3,4 +3,4 @@\n description: Умеет tidy\n ---\n Раз\n-Два\n+Три\n";
    assert_eq!(old.changes, wanted);
    let last = desk.core.old_skill(id, &now.versions[0].id).unwrap().changes;
    assert!(
        last.contains("--- a/more/notes.md\n+++ /dev/null") && last.contains("--- /dev/null\n+++ b/run.sh"),
        "{last}"
    );

    // Back to the first one, with all of its files and without those that came later.
    let back = desk.core.restore_skill(id, &now.versions[2].id).unwrap();
    assert_eq!((back.versions[0].by, back.versions[0].note.as_ref()), (By::Restore, Some(&now.versions[2].at)));
    for shelf in [".claude/skills/tidy", ".agents/skills/tidy"] {
        assert_eq!(desk.read(&format!("{shelf}/SKILL.md")), first);
        assert_eq!(desk.read(&format!("{shelf}/more/notes.md")), "Заметки\n");
        assert_eq!(desk.read(&format!("{shelf}/run.sh")), "-");
    }
    // And forward again: a script can be run as before.
    desk.core.restore_skill(id, &now.versions[0].id).unwrap();
    let about = desk.home().join(".claude/skills/tidy/run.sh").metadata().unwrap();
    assert_eq!(about.permissions().mode() & 0o111, 0o111);
    assert!(!desk.home().join(".claude/skills/tidy/more").exists(), "an empty folder is left");
    assert!(desk.core.restore_skill(id, "999").is_err() && desk.core.old_skill("yours:other", "1").is_err());
}

#[test(flavor = "multi_thread")]
async fn what_somebody_else_has_changed_meanwhile_is_not_written_over() {
    let desk = Desk::new().await;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    let was = desk.open("yours:tidy").version;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Агент"));
    let save = Save { text: text("tidy", "Я"), was, note: None, place: None };
    let refused = desk.core.save_skill("yours:tidy", &save).unwrap_err();
    assert!(refused.is::<Changed>(), "{refused}");
    assert_eq!(desk.read(".claude/skills/tidy/SKILL.md"), text("tidy", "Агент"));
    let empty = Save { text: " \n".into(), was: desk.open("yours:tidy").version, note: None, place: None };
    assert!(desk.core.save_skill("yours:tidy", &empty).is_err());
}

#[test(flavor = "multi_thread")]
async fn copies_that_went_apart_are_all_kept_and_become_one_again() {
    let desk = Desk::new().await;
    let id = "yours:tidy";
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Клод"));
    desk.write(".agents/skills/tidy/SKILL.md", &text("tidy", "Кодекс"));
    let both = desk.skill(id);
    assert!(both.apart && both.places[0].same && !both.places[1].same);
    let place = both.places[1].path.as_str();
    let copy = desk.core.open_skill(id, Some(place)).unwrap();
    assert_eq!((copy.text.as_str(), copy.versions[0].place.as_deref()), (text("tidy", "Кодекс").as_str(), Some(place)));
    assert_eq!(history(&copy), [(By::First, 1, 1), (By::First, 5, 0)]);

    // Each of them can be changed alone.
    let save = |text: String, was: &str, place: Option<&str>| {
        let save = Save { text, was: was.into(), note: None, place: place.map(str::to_owned) };
        desk.core.save_skill(id, &save).unwrap()
    };
    let copy = save(text("tidy", "Кодекс 2"), &copy.version, Some(place));
    assert_eq!(copy.text, text("tidy", "Кодекс 2"));
    assert_eq!(desk.read(".claude/skills/tidy/SKILL.md"), text("tidy", "Клод"));
    let main = save(text("tidy", "Клод 2"), &desk.open(id).version, None);
    assert_eq!(main.text, text("tidy", "Клод 2"));
    assert_eq!(desk.read(".agents/skills/tidy/SKILL.md"), text("tidy", "Кодекс 2"));
    assert!(desk.core.give_skill_to(id, &[Claude]).is_err(), "which one is right is not known");

    let one = desk.core.join_skill(id, place).unwrap();
    assert!(!one.skill.apart && one.text == text("tidy", "Кодекс 2"));
    assert_eq!(desk.read(".claude/skills/tidy/SKILL.md"), text("tidy", "Кодекс 2"));
    let texts: Vec<String> =
        one.versions.iter().map(|version| desk.core.old_skill(id, &version.id).unwrap().text).collect();
    for lost in ["Клод", "Кодекс", "Клод 2"] {
        assert!(texts.contains(&text("tidy", lost)), "{lost}");
    }
    // From now on they have one history again.
    let before = one.versions.len();
    assert_eq!(desk.save(id, &text("tidy", "Общее")).versions.len(), before + 1);
    assert!(desk.core.open_skill(id, Some("/etc")).is_err() && desk.core.join_skill(id, "/etc").is_err());
}

#[test(flavor = "multi_thread")]
async fn a_new_skill_is_given_to_those_who_should_know_it() {
    let desk = Desk::new().await;
    let new = |name: &str, programs: &[Provider]| NewSkill {
        name: name.into(),
        description: r#"Меняет: "всё" \ и ещё"#.into(),
        text: None,
        programs: programs.to_vec(),
    };
    let made = desk.core.new_skill(&new("Порядок", &[Claude, Codex, Antigravity])).unwrap();
    assert_eq!((made.skill.name.as_str(), made.skill.description.as_str()), ("Порядок", r#"Меняет: "всё" \ и ещё"#));
    assert_eq!((programs(&made.skill), made.versions[0].by), (vec![Claude, Codex, Antigravity], By::You));
    let id = made.skill.id.clone();
    let links = |desk: &Desk| -> Vec<(&str, bool)> {
        let shelves = [".claude/skills", ".agents/skills", ".codex/skills", ".gemini/config/skills"];
        let there = shelves.into_iter().map(|shelf| (shelf, desk.home().join(shelf).join("Порядок")));
        there
            .filter(|(_, path)| path.symlink_metadata().is_ok())
            .map(|(shelf, path)| (shelf, path.is_symlink()))
            .collect()
    };
    assert_eq!(links(&desk), [(".claude/skills", false), (".agents/skills", true)]);
    // What the library does not keep moves with it.
    desk.write(".claude/skills/Порядок/.venv/lib.py", "built");
    let given = desk.core.give_skill_to(&id, &[Codex]).unwrap();
    assert_eq!((programs(&given.skill), links(&desk)), (vec![Codex], vec![(".codex/skills", false)]));
    assert_eq!(desk.read(".codex/skills/Порядок/.venv/lib.py"), "built");
    let given = desk.core.give_skill_to(&id, &[Antigravity, Claude]).unwrap();
    assert_eq!(programs(&given.skill), [Claude, Antigravity]);
    assert_eq!(links(&desk), [(".claude/skills", true), (".gemini/config/skills", false)]);
    assert_eq!(given.versions.len(), 1, "to move is not to change");
    // A name that is taken, no name, a way out of the folder.
    for name in ["Порядок", "порядок", "", "../x", ".hidden", "два слова", "a.md"] {
        assert!(desk.core.new_skill(&new(name, &[Claude])).is_err(), "{name}");
    }

    // Antigravity was told to read the folder of Claude as well: it cannot be left out there.
    desk.write(".gemini/config/skills.json", r#"{"entries":[{"path":"~/.claude/skills"}]}"#);
    let refused = desk.core.give_skill_to(&id, &[Claude]).unwrap_err().to_string();
    assert!(refused.contains("Claude"), "{refused}");
    assert_eq!(programs(&desk.core.give_skill_to(&id, &[Claude, Antigravity]).unwrap().skill), [Claude, Antigravity]);
}

#[test(flavor = "multi_thread")]
async fn a_deleted_skill_comes_back_to_all_of_its_places() {
    let desk = Desk::new().await;
    let id = "yours:tidy";
    desk.write(".agents/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    let shelf = desk.home().join(".claude/skills");
    std::fs::create_dir_all(&shelf).unwrap();
    // As the installers of skills do it.
    symlink("../../.agents/skills/tidy", shelf.join("tidy")).unwrap();
    let last = desk.open(id).version;
    desk.core.delete_skill(id).unwrap();
    assert!(shelf.join("tidy").symlink_metadata().is_err() && !desk.home().join(".agents/skills/tidy").exists());
    let gone = desk.skill(id);
    assert_eq!((gone.gone, gone.places.len(), gone.description.as_str()), (true, 0, "Умеет tidy"));
    assert_eq!(desk.open(id).text, text("tidy", "Раз"));
    let back = desk.core.restore_skill(id, &last).unwrap();
    assert_eq!((back.skill.gone, programs(&back.skill)), (false, vec![Claude, Codex, Antigravity]));
    assert!(shelf.join("tidy").is_symlink());
    // Deleted by somebody else.
    std::fs::remove_file(shelf.join("tidy")).unwrap();
    std::fs::remove_dir_all(desk.home().join(".agents/skills/tidy")).unwrap();
    assert!(desk.skill(id).gone);

    // A folder with something that nobody has a copy of is not deleted.
    desk.write(".claude/skills/own/SKILL.md", &text("own", ""));
    desk.write(".claude/skills/own/.git/config", "[core]");
    assert!(desk.core.delete_skill("yours:own").unwrap_err().to_string().contains("git"));
    let large = desk.write(".claude/skills/large/film.mov", "");
    std::fs::File::options().write(true).open(large).unwrap().set_len(3 << 20).unwrap();
    desk.write(".claude/skills/large/SKILL.md", &text("large", ""));
    assert!(desk.core.delete_skill("yours:large").is_err());
    assert!(desk.home().join(".claude/skills/large/SKILL.md").exists());
}

#[test(flavor = "multi_thread")]
async fn a_link_to_a_folder_elsewhere_is_only_a_link() {
    let desk = Desk::new().await;
    // The person writes a skill in a repository and links it.
    let own = desk.data.with_file_name("skills/tidy");
    std::fs::create_dir_all(own.join(".git")).unwrap();
    std::fs::write(own.join(".git/config"), "[core]").unwrap();
    std::fs::write(own.join("SKILL.md"), text("tidy", "Раз")).unwrap();
    let shelf = desk.home().join(".claude/skills");
    std::fs::create_dir_all(&shelf).unwrap();
    symlink(&own, shelf.join("tidy")).unwrap();
    let id = "yours:tidy";
    let read = || std::fs::read_to_string(own.join("SKILL.md")).unwrap();
    let first = desk.open(id).version;
    desk.save(id, &text("tidy", "Два"));
    assert_eq!(read(), text("tidy", "Два"));

    let given = desk.core.give_skill_to(id, &[Codex, Antigravity]).unwrap();
    assert_eq!(programs(&given.skill), [Codex, Antigravity]);
    assert!(own.join(".git/config").exists() && desk.home().join(".agents/skills/tidy").is_symlink());
    desk.core.delete_skill(id).unwrap();
    assert_eq!(read(), text("tidy", "Два"), "only the link is gone");
    // Meanwhile the work there goes on, and that is not lost when the skill comes back.
    std::fs::write(own.join("SKILL.md"), text("tidy", "Три")).unwrap();
    let back = desk.core.restore_skill(id, &first).unwrap();
    assert_eq!((back.text.as_str(), read()), (text("tidy", "Раз").as_str(), text("tidy", "Раз")));
    assert!(desk.home().join(".agents/skills/tidy").is_symlink());
    let texts = back.versions.iter().map(|version| desk.core.old_skill(id, &version.id).unwrap().text);
    assert!(texts.collect::<Vec<_>>().contains(&text("tidy", "Три")));
}

#[test(flavor = "multi_thread")]
async fn folders_that_are_linked_with_each_other_are_one() {
    let desk = Desk::new().await;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    std::fs::create_dir_all(desk.home().join(".agents")).unwrap();
    symlink(desk.home().join(".claude/skills"), desk.home().join(".agents/skills")).unwrap();
    let skill = desk.skill("yours:tidy");
    assert_eq!((skill.places.len(), programs(&skill)), (1, vec![Claude, Codex, Antigravity]));
    // To take it from one would take it from all.
    assert!(desk.core.give_skill_to("yours:tidy", &[Claude]).is_err());
    assert!(desk.home().join(".claude/skills/tidy/SKILL.md").exists());
}

#[test(flavor = "multi_thread")]
async fn a_project_that_is_away_has_not_lost_its_skills() {
    let mut desk = Desk::new().await;
    let shelf = desk.folder.join(".agents/skills/deploy");
    std::fs::create_dir_all(&shelf).unwrap();
    std::fs::write(shelf.join("SKILL.md"), text("deploy", "Выложи")).unwrap();
    let id = format!("{}:deploy", desk.project);
    let first = desk.open(&id).version;
    assert!(desk.core.give_skill_to(&id, &[Claude]).is_err(), "the project lays out its skills itself");
    let away = desk.folder.with_file_name("away");
    std::fs::rename(&desk.folder, &away).unwrap();
    assert!(desk.core.library().unwrap().skills.is_empty(), "it is neither there nor gone");
    desk.restart();
    std::fs::rename(&away, &desk.folder).unwrap();
    let again = desk.open(&id);
    assert_eq!((again.skill.gone, again.versions.len()), (false, 1));
    // Deleted with its whole project, it does not bring back a folder that nobody has.
    std::fs::rename(&desk.folder, &away).unwrap();
    assert!(desk.core.restore_skill(&id, &first).unwrap_err().to_string().contains("Проекта"));
    assert!(!desk.folder.exists());
    desk.core.remove_project(&desk.project).unwrap();
    assert!(desk.core.library().unwrap().skills.is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_backup_can_be_read_without_the_app() {
    let desk = Desk::new().await;
    desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    desk.write(".claude/skills/tidy/logo.png", "\u{0}png");
    desk.write(".claude/commands/pickup.md", "Подними");
    desk.open("yours:tidy");
    desk.save("yours:tidy", &text("tidy", "Два"));
    desk.core.delete_skill("yours:pickup.md").unwrap();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("a.zip"), desk.core.library_backup().unwrap()).unwrap();
    let done = std::process::Command::new("unzip").args(["-q", "a.zip"]).current_dir(dir.path()).status().unwrap();
    assert!(done.success());
    let root = dir.path().join("Скиллы");
    let all = |path: &str| -> Vec<PathBuf> {
        let mut all: Vec<_> = std::fs::read_dir(root.join(path)).unwrap().map(|one| one.unwrap().path()).collect();
        all.sort();
        all
    };
    assert_eq!(std::fs::read_to_string(root.join("Сейчас/Мои/tidy/SKILL.md")).unwrap(), text("tidy", "Два"));
    assert!(!root.join("Сейчас/Мои/pickup.md").exists());
    let versions = all("История/Мои/tidy");
    let files = |version: &Path| std::fs::read_dir(version).unwrap().count();
    assert_eq!(versions.iter().map(|one| files(one)).collect::<Vec<_>>(), [2, 1], "only what has changed");
    assert_eq!(all("История/Мои/pickup.md").len(), 1);
    assert!(root.join("library.db").exists());
}

#[test(flavor = "multi_thread")]
async fn what_lies_beside_the_words_of_a_skill_can_be_read_and_nothing_else_can() {
    let desk = Desk::new().await;
    let id = "yours:tidy";
    desk.write(".ssh/id", "a key\n");
    let words = desk.write(".claude/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    let folder = words.parent().unwrap().to_owned();
    desk.write(".claude/skills/tidy/references/voice.md", "На ты\n");
    desk.write(".claude/skills/tidy/log.txt", &"й".repeat(200_000));
    std::fs::write(folder.join("logo.png"), b"\x89PNG\0").unwrap();
    symlink(desk.home().join(".ssh/id"), folder.join("key")).unwrap();
    let page = |path: &str, place: Option<&str>| desk.core.skill_page(id, path, place);
    let voice = || page("references/voice.md", None).unwrap();
    assert_eq!((voice().text.as_deref(), voice().cut), (Some("На ты\n"), false));
    assert_eq!(page("logo.png", None).unwrap().text, None);
    // Of a long one the beginning, and no letter of it by halves.
    let long = page("log.txt", None).unwrap();
    assert_eq!((long.text.unwrap().chars().count(), long.cut), (131_072, true));
    for other in ["key", "../../../.ssh/id", "references", "", "references/../SKILL.md"] {
        assert!(format!("{:#}", page(other, None).unwrap_err()).contains("нет"), "{other}");
    }
    // Of a copy that has gone its own way it is the one that lies there.
    desk.write(".agents/skills/tidy/SKILL.md", &text("tidy", "Раз"));
    desk.write(".agents/skills/tidy/references/voice.md", "На вы\n");
    let copy = desk.skill(id).places[1].path.clone();
    assert_eq!(page("references/voice.md", Some(&copy)).unwrap().text.as_deref(), Some("На вы\n"));
    let sums: Vec<_> = [None, Some(copy.as_str())]
        .into_iter()
        .map(|place| desk.core.open_skill(id, place).unwrap().files)
        .map(|files| files.into_iter().find(|file| file.path.ends_with("voice.md")).unwrap())
        .collect();
    assert!(sums[0].size == sums[1].size && sums[0].sum != sums[1].sum, "{sums:?}");
    // Also of one that is gone.
    std::fs::remove_dir_all(&copy).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    assert!(desk.skill(id).gone);
    assert!(voice().text.is_some());
}
