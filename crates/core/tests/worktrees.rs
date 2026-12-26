//! Working copies of a project: what of each is nowhere else, what may go, and what becomes of the chats that work there.

mod common;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use common::{Desk, member};
use gorynych_core::model::Body;
use gorynych_core::worktrees::{Worktree, Worktrees};
use tokio::test;

fn git(folder: &Path, words: &[&str]) {
    let me = ["-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null"];
    let done = Command::new("git").arg("-C").arg(folder).args(me).args(words).output().unwrap();
    assert!(done.status.success(), "{words:?}: {}", String::from_utf8_lossy(&done.stderr));
}

impl Desk {
    fn repository(&self) {
        std::fs::write(self.folder.join(".gitignore"), ".env\nnode_modules/\nuploads/\n*.log\n").unwrap();
        std::fs::write(self.folder.join("a.txt"), "one\n").unwrap();
        git(&self.folder, &["init", "-q", "-b", "main"]);
        git(&self.folder, &["add", "-A"]);
        git(&self.folder, &["commit", "-q", "-m", "Первый шаг"]);
    }

    /// The same with a server, on which its main branch lies.
    fn on_a_server(&self) {
        self.repository();
        let server = self.folder.with_file_name("server.git");
        std::fs::create_dir(&server).unwrap();
        git(&server, &["init", "-q", "--bare", "-b", "main"]);
        git(&self.folder, &["remote", "add", "origin", server.to_str().unwrap()]);
        git(&self.folder, &["push", "-q", "-u", "origin", "main"]);
    }

    /// A new copy in which something has been done and committed.
    async fn copy(&self, branch: &str, way: &str) -> PathBuf {
        let copy = PathBuf::from(self.core.add_tree(&self.project, branch).await.unwrap().path);
        std::fs::write(copy.join(way), "one\ntwo\n").unwrap();
        git(&copy, &["add", "-A"]);
        git(&copy, &["commit", "-q", "-m", &format!("Работа: {branch}")]);
        copy
    }

    async fn all(&self) -> Worktrees {
        self.core.worktrees(&self.project).await.unwrap()
    }

    async fn drop(&self, copy: &Path, lose: &[&str]) -> Result<(), String> {
        let lose: Vec<String> = lose.iter().map(|one| (*one).to_owned()).collect();
        let done = self.core.drop_tree(&self.project, copy.to_str().unwrap(), &lose).await;
        done.map_err(|error| error.to_string())
    }
}

fn of<'a>(all: &'a Worktrees, branch: &str) -> &'a Worktree {
    all.copies.iter().find(|copy| copy.tree.branch.as_deref() == Some(branch)).unwrap()
}

/// Its drive is not there. Nobody finds a better name for the branch then.
#[test(flavor = "multi_thread")]
async fn what_is_wrong_with_the_folder_is_not_told_as_a_mistake_in_the_name_of_a_branch() {
    let desk = Desk::new().await;
    desk.repository();
    let name = "Так ветку назвать нельзя";
    let says = async |branch: &str| desk.core.add_tree(&desk.project, branch).await.unwrap_err().to_string();
    assert_eq!((says("a..b").await, says("--force").await), (name.into(), name.into()));
    std::fs::rename(&desk.folder, desk.folder.with_file_name("away")).unwrap();
    assert_ne!(says("fix").await, name);
}

#[test(flavor = "multi_thread")]
async fn every_working_copy_says_by_name_what_of_it_is_nowhere_else() {
    let desk = Desk::new().await;
    desk.on_a_server();
    let sent = desk.copy("sent", "b.txt").await;
    git(&sent, &["push", "-q", "-u", "origin", "sent"]);
    desk.copy("only-here", "c.txt").await;
    let open = desk.copy("open", "d.txt").await;
    git(&open, &["push", "-q", "-u", "origin", "open"]);
    std::fs::write(open.join("d.txt"), "три").unwrap();
    std::fs::create_dir(open.join("новое")).unwrap();
    for name in ["раз.md", "два.md"] {
        std::fs::write(open.join("новое").join(name), "1").unwrap();
    }
    desk.core.add_tree(&desk.project, "fresh").await.unwrap();
    // Its commits became a single other one in the main branch, as GitHub does it, and that one goes on.
    let done = desk.copy("done", "e.txt").await;
    std::fs::write(done.join("e.txt"), "готово").unwrap();
    git(&done, &["commit", "-q", "-a", "-m", "Ещё раз"]);
    git(&desk.folder, &["merge", "-q", "--squash", "done"]);
    git(&desk.folder, &["commit", "-q", "-m", "Готово (#12)"]);
    std::fs::write(desk.folder.join("a.txt"), "three\n").unwrap();
    git(&desk.folder, &["commit", "-q", "-a", "-m", "Дальше"]);

    let before = loose(&desk.folder);
    let all = desk.all().await;
    assert_eq!((all.main.as_deref(), all.server, all.copies.len()), (Some("main"), true, 6));
    let main = &all.copies[0];
    assert_eq!((main.tree.main, main.alone, main.commits[0].as_str()), (true, 2, "Дальше"), "nobody has sent it yet");
    let sent = of(&all, "sent");
    assert_eq!((sent.alone, sent.files.len(), sent.merged, sent.from_main), (0, 0, false, Some((1, 2))));
    let only = of(&all, "only-here");
    assert_eq!((only.alone, &only.commits), (1, &vec!["Работа: only-here".to_owned()]));
    let open = of(&all, "open");
    assert_eq!(open.files, ["d.txt", "новое/два.md", "новое/раз.md"]);
    assert_eq!(open.tree.changed, 3, "file by file, as everywhere");
    let done = of(&all, "done");
    assert_eq!((done.merged, done.alone, done.from_main), (true, 2, Some((2, 2))));
    let fresh = of(&all, "fresh");
    assert_eq!((fresh.merged, fresh.alone, fresh.from_main), (false, 0, Some((0, 2))), "nothing was done here yet");

    assert_eq!(loose(&desk.folder), before, "looking leaves nothing behind in the repository");
    // What the main branch has on the server is safe as well, also when the folder of the project is behind it.
    git(&desk.folder, &["push", "-q"]);
    git(&desk.folder, &["reset", "-q", "--hard", "HEAD~2"]);
    let all = desk.all().await;
    assert_eq!((all.copies[0].alone, of(&all, "done").merged), (0, true));
}

#[test(flavor = "multi_thread")]
async fn looking_at_the_copies_starts_no_program_that_the_repository_names() {
    let desk = Desk::new().await;
    desk.repository();
    let copy = desk.copy("one", "a.txt").await;
    std::fs::write(desk.folder.join("a.txt"), "one\nthree\n").unwrap();
    git(&desk.folder, &["commit", "-q", "-a", "-m", "Дальше"]);
    let trace = desk.folder.with_file_name("started");
    git(&desk.folder, &["config", "merge.own.driver", &format!("touch '{}'", trace.display())]);
    std::fs::write(desk.folder.join(".git/info/attributes"), "*.txt merge=own\n").unwrap();
    let all = desk.all().await;
    assert!(!trace.exists());
    assert_eq!((of(&all, "one").merged, of(&all, "one").from_main), (false, Some((1, 1))));
    assert!(copy.exists());
}

/// How many objects lie in a repository one by one. Beside them there may be the lock of the maintenance that every commit starts.
fn loose(folder: &Path) -> usize {
    let folders = std::fs::read_dir(folder.join(".git/objects")).unwrap().flatten().map(|entry| entry.path());
    let is_of_objects = |path: &PathBuf| path.file_name().is_some_and(|name| name.len() == 2);
    folders.filter(is_of_objects).map(|path| std::fs::read_dir(path).unwrap().count()).sum()
}

#[test(flavor = "multi_thread")]
async fn what_git_leaves_out_goes_only_after_the_person_has_seen_it_by_name() {
    let desk = Desk::new().await;
    desk.repository();
    std::fs::write(desk.folder.join(".env"), "PORT=1").unwrap();
    let copy = desk.copy("one", "b.txt").await;
    std::fs::write(copy.join(".env"), "PORT=1").unwrap();
    std::fs::create_dir_all(copy.join("node_modules/x")).unwrap();
    std::fs::write(copy.join("node_modules/x/index.js"), "1").unwrap();
    std::fs::write(copy.join("build.log"), "1").unwrap();
    assert!(
        of(&desk.all().await, "one").unknown.is_empty(),
        "the project has the same, and programs make the rest again"
    );

    std::fs::write(copy.join(".env"), "PORT=2").unwrap();
    std::fs::create_dir(copy.join("uploads")).unwrap();
    std::fs::write(copy.join("uploads/фото.png"), "1").unwrap();
    assert_eq!(of(&desk.all().await, "one").unknown, [".env", "uploads/"]);
    let problem = desk.drop(&copy, &[".env"]).await.unwrap_err();
    assert!(problem.contains("пропало бы") && problem.ends_with(": uploads"), "{problem}");
    assert!(copy.join(".env").exists());
    desk.drop(&copy, &[".env", "uploads/"]).await.unwrap();
    assert!(!copy.exists());
    // The branch is still there, and lies in no folder now.
    let all = desk.all().await;
    let free: Vec<_> = all.branches.iter().map(|branch| (branch.name.as_str(), branch.merged, branch.alone)).collect();
    assert_eq!((free, all.server), (vec![("one", false, true)], false));
}

/// From now on git says nothing about what is in this folder, as when it takes too long, and does everything else.
fn is_silent_about(copy: &Path) {
    use std::os::unix::fs::PermissionsExt as _;
    let git = gorynych_stand_in::install().join("git");
    let real = git.canonicalize().unwrap();
    let words = format!(
        "#!/bin/sh\ncase \" $* \" in *' {} status '*) exit 1 ;; esac\nexec '{}' \"$@\"\n",
        copy.display(),
        real.display()
    );
    let new = git.with_extension("new");
    std::fs::write(&new, words).unwrap();
    std::fs::set_permissions(&new, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::rename(new, git).unwrap();
}

#[test(flavor = "multi_thread")]
async fn a_copy_of_which_git_does_not_say_what_is_in_it_stays() {
    let desk = Desk::new().await;
    desk.repository();
    let copy = desk.copy("one", "b.txt").await;
    std::fs::write(copy.join(".env"), "KEY=there is no other").unwrap();
    is_silent_about(&copy);
    let done = desk.drop(&copy, &[]).await;
    assert!(copy.join(".env").exists(), "the only one there was is gone, and nobody was asked: {done:?}");
    assert!(done.unwrap_err().contains("git не ответил"));
}

#[test(flavor = "multi_thread")]
async fn commits_that_belong_to_no_branch_keep_their_copy() {
    let desk = Desk::new().await;
    desk.repository();
    let copy = desk.copy("one", "b.txt").await;
    git(&copy, &["checkout", "-q", "--detach"]);
    assert!(!desk.all().await.copies[1].adrift, "the branch has them");
    std::fs::write(copy.join("b.txt"), "3").unwrap();
    git(&copy, &["commit", "-q", "-a", "-m", "Без ветки"]);
    let all = desk.all().await;
    assert_eq!((all.copies[1].adrift, all.copies[1].commits[0].as_str()), (true, "Без ветки"));
    let problem = desk.drop(&copy, &[]).await.unwrap_err();
    assert!(problem.contains("нет ни в одной ветке"), "{problem}");
    git(&copy, &["branch", "спасённое"]);
    desk.drop(&copy, &[]).await.unwrap();
    // Somebody may have a copy as a project of its own.
    let other = desk.copy("two", "c.txt").await;
    let project = desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    assert!(desk.drop(&other, &[]).await.unwrap_err().contains("добавлена как проект"));
    assert!(other.exists());
    desk.core.remove_project(&project).unwrap();
    desk.drop(&other, &[]).await.unwrap();
    assert!(!other.exists());
}

#[test(flavor = "multi_thread")]
async fn how_much_room_a_copy_takes_is_told_as_soon_as_it_is_counted() {
    let desk = Desk::new().await;
    desk.repository();
    let copy = desk.copy("large", "b.txt").await;
    std::fs::write(copy.join("own.log"), vec![7; 2_000_000]).unwrap();
    // A file that lies elsewhere as well under another name frees nothing.
    std::fs::write(copy.join("shared.log"), vec![7; 3_000_000]).unwrap();
    std::fs::hard_link(copy.join("shared.log"), desk.folder.join("shared.log")).unwrap();
    let mut all = desk.all().await;
    for _ in 0..200 {
        if !all.counting {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
        all = desk.all().await;
    }
    let size = of(&all, "large").size.unwrap();
    assert!((2_000_000..3_000_000).contains(&size), "{size}");
}

#[test(flavor = "multi_thread")]
async fn a_chat_whose_copy_goes_works_on_in_the_folder_of_the_project() {
    let mut desk = Desk::new().await;
    desk.repository();
    let copy = desk.copy("one", "b.txt").await;
    let path = copy.to_str().unwrap();
    let chat = desk.core.create_chat_in(&desk.project, Some(path), &[member("codex/own")], None, &[]).unwrap();
    assert_eq!(chat.folder.as_deref(), Some(path));
    let codex = chat.members[0].id.as_str();
    // Long enough for the slowest Mac.
    desk.say(&chat, "медленно 9000");
    assert!(desk.drop(&copy, &[]).await.unwrap_err().contains("сейчас отвечает агент"));
    desk.core.stop(codex).unwrap();
    desk.turns(&[codex]).await;

    desk.drop(&copy, &[]).await.unwrap();
    assert!(!copy.exists());
    let now = desk.core.state().unwrap().chats.into_iter().find(|one| one.id == chat.id).unwrap();
    assert_eq!((now.folder, now.project_id), (None, desk.project.clone()));
    desk.say(&chat, "среда");
    desk.turns(&[codex]).await;
    let said = desk.said(&chat, codex).pop().unwrap();
    assert!(said.contains(&format!("папка={}", desk.folder.display())), "{said}");
    let events = desk.core.events(&chat.id, None, 50).unwrap().0;
    assert!(events.iter().any(|event| matches!(event.body, Body::Moved { .. })), "and it is said in the chat");
}
