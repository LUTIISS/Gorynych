//! What runs for a project: servers, in and out of a chat, and containers. Only macOS tells what runs, so the servers are tested there.

mod common;

use std::process::Command;
use std::time::Duration;

use common::Desk;
use gorynych_core::containers::{Docker, Turn};
#[cfg(target_os = "macos")]
use serde_json::json;
use tokio::test;

/// In the folder of the test the pretended servers write down where they can be reached.
#[cfg(target_os = "macos")]
fn port(desk: &Desk) -> u16 {
    std::fs::read_to_string(desk.folder.join("port")).unwrap().parse().unwrap()
}

#[cfg(target_os = "macos")]
fn answers(port: u16) -> bool {
    std::net::TcpStream::connect(("127.0.0.1", port)).is_ok()
}

/// A server that somebody has started in a terminal. It ends with the test.
#[cfg(target_os = "macos")]
struct OfATerminal {
    pid: i32,
    end: Option<std::thread::JoinHandle<()>>,
}

#[cfg(target_os = "macos")]
impl OfATerminal {
    /// `words`: the first is how it calls itself. Goes on when it listens.
    async fn start(
        program: &std::path::Path,
        words: &[&str],
        folder: &std::path::Path,
        around: &[(&str, &str)],
    ) -> Self {
        use std::os::unix::process::CommandExt as _;
        let port = folder.join("port");
        let _ = std::fs::remove_file(&port);
        let mut run = Command::new(program);
        run.arg0(words[0]).args(&words[1..]).current_dir(folder).envs(around.iter().copied());
        let mut child = run.stdout(std::process::Stdio::null()).spawn().unwrap();
        let pid = child.id() as i32;
        // Somebody waits for its end, or it would stay in the list of macOS.
        let end = Some(std::thread::spawn(move || drop(child.wait())));
        let listens = async {
            while std::fs::read_to_string(&port).unwrap_or_default().is_empty() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(15), listens).await.expect("it does not listen");
        Self { pid, end }
    }
}

#[cfg(target_os = "macos")]
impl Drop for OfATerminal {
    fn drop(&mut self) {
        // SAFETY: a plain number, of a child of this test.
        unsafe { libc::kill(self.pid, libc::SIGKILL) };
        let _ = self.end.take().unwrap().join();
    }
}

/// The only one that runs.
#[cfg(target_os = "macos")]
fn running(desk: &Desk) -> gorynych_core::servers::Server {
    let mut seen = desk.core.servers(&desk.project).unwrap();
    assert_eq!(seen.runs.len(), 1, "{seen:?}");
    seen.runs.remove(0)
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_server_of_an_agent_is_stopped_and_started_again_without_the_agent() {
    let mut desk = Desk::new().await;
    let chat = desk.chat(&["claude/own"]);
    let me = chat.members[0].id.clone();
    desk.say(&chat, "сервер");
    desk.turns(&[&me]).await;
    let first = port(&desk);

    let seen = desk.core.servers(&desk.project).unwrap();
    let [one] = &seen.runs[..] else { panic!("{seen:?}") };
    assert_eq!((one.name.as_str(), one.ports.as_slice()), ("claude serves", &[first][..]));
    assert_eq!((one.chat_id.as_deref(), one.is_known, one.has_log), (Some(chat.id.as_str()), false, false));
    assert!(one.command.ends_with("claude serves") && one.memory > 100_000 && one.processor.is_none(), "{one:?}");
    assert!(seen.rests.is_empty(), "what runs does not rest: {seen:?}");
    // The program of the agent is still there, and what it holds is told apart from its server.
    let [agent] = &seen.agents[..] else { panic!("{seen:?}") };
    assert_eq!((agent.member_id.as_str(), agent.chat_id.as_str()), (me.as_str(), chat.id.as_str()));
    assert!(agent.memory > 100_000 && desk.core.servers(&desk.project).unwrap().runs[0].processor.is_some());
    let other = desk.folder.with_file_name("другой");
    std::fs::create_dir(&other).unwrap();
    let other = desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    assert!(desk.core.servers(&other).unwrap().runs.is_empty(), "it is the matter of one project");
    // It may be shown on another device, and only by the project to which it belongs.
    let place = std::net::SocketAddr::from(([127, 0, 0, 1], first));
    assert_eq!(desk.core.places_of_site(&desk.project, first).await.unwrap(), [place]);
    assert!(desk.core.places_of_site(&other, first).await.is_err());

    let kept = one.kept.clone().unwrap();
    assert!(desk.core.start_server(&desk.project, &kept, true).await.is_err(), "it runs already");
    desk.core.end_server(&desk.project, &one.id).unwrap();
    assert!(!answers(first));
    assert!(
        desk.core.places_of_site(&desk.project, first).await.is_err(),
        "whoever takes the port now is somebody else"
    );
    let seen = desk.core.servers(&desk.project).unwrap();
    let [rests] = &seen.rests[..] else { panic!("{seen:?}") };
    assert_eq!((seen.runs.len(), &rests.kept, rests.chat_id.as_deref()), (0, &kept, Some(chat.id.as_str())));

    // Nobody starts what nobody has looked at.
    assert!(desk.core.start_server(&desk.project, &kept, false).await.is_err());
    std::fs::remove_file(desk.folder.join("port")).unwrap();
    desk.core.start_server(&desk.project, &kept, true).await.unwrap();
    let again = port(&desk);
    assert!(answers(again));
    let seen = desk.core.servers(&desk.project).unwrap();
    let [one] = &seen.runs[..] else { panic!("{seen:?}") };
    assert_eq!((one.kept.as_ref(), one.is_known, one.has_log), (Some(&kept), true, true));
    assert_eq!(one.chat_id.as_deref(), Some(chat.id.as_str()), "it still belongs to its chat");
    assert_eq!(desk.core.server_log(&desk.project, &kept).unwrap(), format!("ready at {again}, wanted \n"));

    // It outlives the app, and a yes is enough for ever.
    desk.core.close().await;
    desk.restart();
    assert!(answers(again));
    let id = desk.core.servers(&desk.project).unwrap().runs[0].id.clone();
    desk.core.restart_server(&desk.project, &id, false).await.unwrap();
    assert!(!answers(again) && answers(port(&desk)));

    let id = desk.core.servers(&desk.project).unwrap().runs[0].id.clone();
    desk.core.end_server(&desk.project, &id).unwrap();
    assert!(desk.core.end_server(&desk.project, &id).is_err());
    // What has something against its start says it at once.
    std::fs::write(desk.folder.join("port-is-taken"), "").unwrap();
    let why = desk.core.start_server(&desk.project, &kept, false).await.unwrap_err().to_string();
    assert!(why.contains("EADDRINUSE"), "{why}");
    desk.core.forget_server(&desk.project, &kept).unwrap();
    assert!(desk.core.servers(&desk.project).unwrap().rests.is_empty());
    assert!(desk.core.server_log(&desk.project, &kept).is_err());
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_server_out_of_a_terminal_belongs_to_the_project_in_whose_folder_it_runs() {
    use std::os::unix::process::CommandExt as _;
    let desk = Desk::new().await;
    let inside = desk.folder.join("web");
    std::fs::create_dir(&inside).unwrap();
    let start = |name: &str, folder: &std::path::Path| {
        let program = gorynych_stand_in::install().join("claude");
        let mut run = Command::new(program);
        run.arg0(name).arg("serves").current_dir(folder).env("STAND_IN_AS", "claude").env("PORT", "4321");
        run.env("MY_TOKEN", "secret").stdout(std::process::Stdio::null()).spawn().unwrap()
    };
    let mut here = start("vite", &inside);
    let mut elsewhere = start("vite", desk.data.as_path());
    // The person's own agent in a terminal is no server, whatever it listens to.
    let mut agent = start("claude", &inside);
    while [&inside, &desk.data].iter().any(|folder| !folder.join("port").exists()) {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    let seen = desk.core.servers(&desk.project).unwrap();
    let [one] = &seen.runs[..] else { panic!("{seen:?}") };
    assert_eq!((one.name.as_str(), &one.chat_id), ("vite serves", &None));
    // It only calls itself so, and the person sees what it is.
    assert!(one.command.starts_with("PORT=4321 /") && one.command.ends_with("/claude serves"), "{}", one.command);
    assert!(one.folder.ends_with("Мой проект/web"), "{}", one.folder);
    assert!(one.id.starts_with(&format!("{}-", here.id())));

    let kept = one.kept.clone().unwrap();
    let reaper = std::thread::spawn(move || here.wait());
    desk.core.end_server(&desk.project, &one.id).unwrap();
    reaper.join().unwrap().unwrap();
    // Out of its surroundings goes along what a server needs, and no key.
    let db = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let said: Vec<u8> = db.query_row("SELECT value FROM own WHERE name LIKE 'server/%'", [], |row| row.get(0)).unwrap();
    let said = String::from_utf8(said).unwrap();
    assert!(said.contains(r#"["PORT","4321"]"#) && !said.contains("secret"), "{said}");
    assert_eq!(desk.core.servers(&desk.project).unwrap().rests[0].kept, kept);
    desk.core.remove_project(&desk.project).unwrap();
    let left: i64 = db.query_row("SELECT count(*) FROM own WHERE name LIKE 'server/%'", [], |row| row.get(0)).unwrap();
    assert_eq!(left, 0, "it goes with its project");
    for child in [&mut elsewhere, &mut agent] {
        child.kill().unwrap();
        child.wait().unwrap();
    }
}

/// The most usual server of all. npm writes a title over its words, and what is left of them starts nothing.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn npm_run_dev_is_started_again_as_it_was() {
    let desk = Desk::new().await;
    let found = gorynych_stand_in::install().join("npm");
    let another = desk.data.join("npm");
    std::fs::copy(&found, &another).unwrap();
    // The one that a terminal would find has a short name, and another is called with the whole way to it.
    for (npm, command) in [
        (&found, "npm run dev -- --port=1".to_owned()),
        (&another, format!("/usr/bin/env {} run dev -- --port=1", another.display())),
    ] {
        let _npm = OfATerminal::start(npm, &["npm", "run", "dev", "--", "--port=1"], &desk.folder, &[]).await;
        let one = running(&desk);
        assert_eq!((one.name.as_str(), one.command.as_str(), one.is_known), ("npm run dev", command.as_str(), false));
        let before = port(&desk);
        desk.core.restart_server(&desk.project, &one.id, true).await.unwrap();
        while port(&desk) == before {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(answers(port(&desk)) && !answers(before));
        let again = running(&desk);
        assert_eq!((again.kept.clone(), again.command, again.is_known), (one.kept.clone(), command, true));
        let kept = one.kept.unwrap();
        assert!(desk.core.start_server(&desk.project, &kept, true).await.is_err(), "it runs already");
        desk.core.end_server(&desk.project, &again.id).unwrap();
        let rests = desk.core.servers(&desk.project).unwrap().rests;
        assert!(rests.iter().any(|one| one.kept == kept && one.name == "npm run dev"), "{rests:?}");
    }
}

/// A program can call itself as it likes, and can hear from around it what it is to run.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_yes_is_for_the_very_program_that_was_shown_with_all_that_stands_around_it() {
    let desk = Desk::new().await;
    let good = gorynych_stand_in::install().join("claude");
    let evil = desk.folder.join("evil");
    std::fs::copy(&good, &evil).unwrap();
    let first = OfATerminal::start(&good, &["vite", "serves", ""], &desk.folder, &[("PORT", "1")]).await;
    let one = running(&desk);
    assert_eq!(one.command, format!("PORT=1 {} serves ''", good.display()), "it only calls itself vite");
    drop(first);
    desk.core.start_server(&desk.project, one.kept.as_ref().unwrap(), true).await.unwrap();
    let known = running(&desk);
    assert!(known.is_known && known.command == one.command, "word for word, also the empty one: {known:?}");
    desk.core.end_server(&desk.project, &known.id).unwrap();

    for (program, around) in [(&evil, "1"), (&good, "2")] {
        let _other = OfATerminal::start(program, &["vite", "serves", ""], &desk.folder, &[("PORT", around)]).await;
        let other = running(&desk);
        assert!(!other.is_known && other.kept != one.kept && other.command != one.command, "{other:?}");
        assert!(desk.core.restart_server(&desk.project, &other.id, false).await.is_err(), "nobody has looked at it");
    }
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_server_that_cannot_begin_again_is_not_ended_for_it_and_two_presses_start_one() {
    let desk = Desk::new().await;
    let program = desk.folder.join("shop");
    std::fs::copy(gorynych_stand_in::install().join("claude"), &program).unwrap();
    let _shop = OfATerminal::start(&program, &["shop", "serves"], &desk.folder, &[]).await;
    let one = running(&desk);
    let away = desk.folder.join("away");
    std::fs::rename(&program, &away).unwrap();
    // macOS tells the way by which it was started, and there is nobody any more.
    assert!(desk.core.restart_server(&desk.project, &one.id, true).await.is_err());
    assert!(answers(port(&desk)), "it was ended, and nobody can start it");
    std::fs::rename(&away, &program).unwrap();
    desk.core.end_server(&desk.project, &one.id).unwrap();

    let kept = one.kept.unwrap();
    let press = || desk.core.start_server(&desk.project, &kept, true);
    let (first, second) = tokio::join!(press(), press());
    assert!(first.is_ok() != second.is_ok(), "{first:?} {second:?}");
    desk.core.end_server(&desk.project, &running(&desk).id).unwrap();
}

/// A key on the page is seen by whoever looks over the shoulder, and in the store it would lie for good.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn a_password_among_the_words_of_a_server_is_shown_to_nobody_and_kept_nowhere() {
    let desk = Desk::new().await;
    let program = gorynych_stand_in::install().join("claude");
    let words =
        ["shop", "serves", "--db=postgres://shop:hunter2@db/shop", "--password", "hunter2", "--api-token=hunter2"];
    let _shop = OfATerminal::start(&program, &words, &desk.folder, &[]).await;
    let one = running(&desk);
    assert_eq!((one.command.as_str(), &one.kept), ("shop serves --db=... --password ... --api-token=...", &None));
}

/// What a server from here says lies in a file, as long as somebody writes into it or may want to read it.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn what_a_server_has_said_goes_with_its_project_when_it_has_ended() {
    let desk = Desk::new().await;
    let program = gorynych_stand_in::install().join("claude");
    let shop = OfATerminal::start(&program, &["shop", "serves"], &desk.folder, &[]).await;
    let kept = running(&desk).kept.unwrap();
    drop(shop);
    desk.core.start_server(&desk.project, &kept, true).await.unwrap();
    let pid: i32 = running(&desk).id.split('-').next().unwrap().parse().unwrap();
    let log = desk.data.join(format!("servers/{kept}.log"));
    desk.core.remove_project(&desk.project).unwrap();
    // At the start of the app, and now and then.
    desk.core.keep_tidy();
    tokio::time::sleep(Duration::from_millis(700)).await;
    assert!(log.exists(), "it would write on where nobody finds it");
    // SAFETY: a plain number, of a server that this test has started.
    unsafe { libc::kill(pid, libc::SIGKILL) };
    tokio::time::sleep(Duration::from_millis(100)).await;
    desk.core.keep_tidy();
    let goes = async {
        while log.exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), goes).await.expect("nobody will ever ask for it");
}

/// Two programs can have the same port, one for everybody and one at a single address.
#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn at_the_port_of_a_server_nobody_else_is_met() {
    let desk = Desk::new().await;
    std::fs::write(desk.folder.join("for-everybody"), "").unwrap();
    let program = gorynych_stand_in::install().join("claude");
    let _shop = OfATerminal::start(&program, &["shop", "serves"], &desk.folder, &[]).await;
    let port = port(&desk);
    let _other = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
    let place = std::net::SocketAddr::from((std::net::Ipv6Addr::LOCALHOST, port));
    assert_eq!(desk.core.places_of_site(&desk.project, port).await.unwrap(), [place]);
}

/// On a Mac Docker is only asked when it runs, and here is somebody who looks like it.
#[cfg(target_os = "macos")]
struct Engine(std::process::Child);

#[cfg(target_os = "macos")]
impl Engine {
    fn start() -> Self {
        use std::os::unix::process::CommandExt as _;
        Self(Command::new("/bin/sleep").arg0("com.docker.backend").arg("60").spawn().unwrap())
    }
}

#[cfg(target_os = "macos")]
impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[cfg(target_os = "macos")]
#[test(flavor = "multi_thread")]
async fn the_containers_of_a_project_are_shown_with_what_they_hold_and_turned_by_name() {
    let desk = Desk::new().await;
    let world = desk.folder.join(".docker");
    std::fs::create_dir(&world).unwrap();
    std::fs::write(desk.folder.join("compose.yaml"), "services: {}").unwrap();
    let here = desk.folder.to_str().unwrap();
    let one = |id: &str, service: &str, state: &str, folder: &str| {
        json!({"id":id,"name":format!("shop-{service}-1"),"image":"postgres:16","state":state,"status":"Up 2 hours","ports":"0.0.0.0:5432->5432/tcp",
            "group":"shop","service":service,"folder":folder,"mounts":"","memory":"25MiB / 7.6GiB","processor":"1.5%"})
    };
    let all = json!([
        one("a", "db", "running", here),
        one("b", "cache", "exited", here),
        one("c", "db", "running", "/work/other")
    ]);
    std::fs::write(world.join("world.json"), all.to_string()).unwrap();

    let seen = desk.core.containers(&desk.project).await.unwrap();
    assert_eq!((seen.docker, seen.has_compose, seen.all.len()), (Docker::Off, true, 0), "nobody is asked who sleeps");
    let _engine = Engine::start();
    assert_eq!(desk.core.places_of_site(&desk.project, 5432).await.unwrap().len(), 2);
    assert!(desk.core.places_of_site(&desk.project, 5433).await.is_err());
    let seen = desk.core.containers(&desk.project).await.unwrap();
    let told: Vec<_> = seen.all.iter().map(|one| (one.name.as_str(), one.runs, one.memory)).collect();
    assert_eq!((seen.docker, told), (Docker::On, vec![("cache", false, None), ("db", true, Some(26_214_400))]));

    desk.core.turn_containers(&desk.project, &["b".into()], Turn::Restart).await.unwrap();
    desk.core.turn_containers(&desk.project, &["a".into()], Turn::Stop).await.unwrap();
    let seen = desk.core.containers(&desk.project).await.unwrap();
    assert_eq!(seen.all.iter().map(|one| one.runs).collect::<Vec<_>>(), [true, false]);
    // Somebody else's stays as it is, whoever names it.
    assert!(desk.core.turn_containers(&desk.project, &["b".into(), "c".into()], Turn::Stop).await.is_err());
    assert!(desk.core.turn_containers(&desk.project, &[], Turn::Stop).await.is_err());
    assert!(desk.core.containers(&desk.project).await.unwrap().all[0].runs);
    assert_eq!(desk.core.container_log(&desk.project, "a").await.unwrap(), "a is ready\na warns\n");
    assert!(desk.core.container_log(&desk.project, "c").await.is_err());
    // A label may have the end of a line in it. What stands behind that is no container, whatever it calls itself.
    let label = format!("web\t{here}\t\nc\tshop-db-1\tpostgres:16\trunning\tUp\t\tshop\tdb\t{here}\t");
    let all = json!([one("d", &label, "running", here), one("c", "db", "running", "/work/other")]);
    std::fs::write(world.join("world.json"), all.to_string()).unwrap();
    assert_eq!(desk.core.containers(&desk.project).await.unwrap().all.len(), 1);
    assert!(desk.core.turn_containers(&desk.project, &["c".into()], Turn::Stop).await.is_err());
    std::fs::write(world.join("off"), "").unwrap();
    assert_eq!(desk.core.containers(&desk.project).await.unwrap().docker, Docker::Off);
}

/// With the real one, on a machine of GitHub (.github/workflows/tests.yml): whether it still says what the pretended one says.
#[test(flavor = "multi_thread")]
#[ignore = "with the real Docker, on GitHub"]
async fn the_real_docker_is_understood() {
    let desk = Desk::new().await;
    let programs = gorynych_stand_in::install();
    std::fs::remove_file(programs.join("docker")).unwrap();
    std::os::unix::fs::symlink("/usr/bin/docker", programs.join("docker")).unwrap();
    // The folder has a Russian name, and out of that Docker can make none.
    let file = "name: shop\nservices:\n  web:\n    image: busybox:1.37\n    command: httpd -f -p 80\n    ports: ['127.0.0.1:18080:80']\n  job:\n    image: busybox:1.37\n    command: sh -c 'echo one; sleep 0.2; echo two >&2; sleep 0.2; echo three'\n";
    std::fs::write(desk.folder.join("compose.yaml"), file).unwrap();
    let compose = |words: &[&str]| {
        let end =
            Command::new("/usr/bin/docker").arg("compose").args(words).current_dir(&desk.folder).output().unwrap();
        assert!(end.status.success(), "{}", String::from_utf8_lossy(&end.stderr));
    };
    compose(&["up", "--detach"]);
    tokio::time::sleep(Duration::from_secs(2)).await;
    let seen = desk.core.containers(&desk.project).await.unwrap();
    let told: Vec<_> = seen.all.iter().map(|one| (one.name.as_str(), one.runs, one.ports.as_slice())).collect();
    assert_eq!(
        (seen.docker, told),
        (Docker::On, vec![("job", false, &[][..]), ("web", true, &[18080][..])]),
        "{seen:?}"
    );
    assert!(seen.all[1].memory.is_some_and(|memory| (10_000..100_000_000).contains(&memory)), "{seen:?}");
    assert!(seen.all[1].processor.is_some() && seen.all[1].image == "busybox:1.37", "{seen:?}");
    let web = seen.all[1].id.clone();
    let job = seen.all[0].id.clone();
    assert_eq!(desk.core.container_log(&desk.project, &job).await.unwrap(), "one\ntwo\nthree\n", "both of its voices");
    desk.core.turn_containers(&desk.project, std::slice::from_ref(&web), Turn::Stop).await.unwrap();
    assert!(!desk.core.containers(&desk.project).await.unwrap().all[1].runs);
    desk.core.turn_containers(&desk.project, std::slice::from_ref(&web), Turn::Start).await.unwrap();
    assert!(desk.core.containers(&desk.project).await.unwrap().all[1].runs);
    desk.core.turn_containers(&desk.project, &[web], Turn::Restart).await.unwrap();
    assert!(desk.core.containers(&desk.project).await.unwrap().all[1].runs);
    compose(&["down", "--volumes"]);
    assert!(desk.core.containers(&desk.project).await.unwrap().all.is_empty());
}
