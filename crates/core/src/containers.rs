//! The containers of a project: those that `docker compose` has made in its folder, and those that have a part of that folder inside. They are
//! started and stopped by their names, one or all of a group. Docker itself is neither: databases of other projects stand on it, and nothing
//! opens by itself on this Mac. When it does not run, that is said, and it is not even asked, because some of its kind begin with a question.
//!
//! Asked is the program `docker`, which knows by itself whether it speaks to Docker Desktop, OrbStack or Colima. It takes a second or two, so a
//! page asks for this apart from the servers (`servers.rs`).

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context as _, Result, bail, ensure};
use serde::Serialize;

use crate::core::Core;
use crate::left::is_shared;
use crate::program::LastWords;
use crate::servers::end_of;
use crate::{processes, program, word};

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Containers {
    pub docker: Docker,
    /// There is a file for `docker compose` in the folder of the project, so somebody expects containers.
    pub has_compose: bool,
    pub all: Vec<Container>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Docker {
    /// There is no such program here.
    Missing,
    /// It is there and does not run.
    Off,
    On,
}

/// What is done with a container.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Turn {
    Start,
    Stop,
    Restart,
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Container {
    pub id: String,
    /// As its file calls it, or as Docker does.
    pub name: String,
    pub image: String,
    /// Those of one `docker compose` belong together.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Where a browser on this Mac finds it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ports: Vec<u16>,
    pub runs: bool,
    /// It runs, and says itself that something is wrong with it.
    pub is_ill: bool,
    /// In bytes. Missing when it rests.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory: Option<u64>,
    /// Of one core, in percent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub processor: Option<u32>,
}

const PATIENCE: Duration = Duration::from_secs(12);
/// Docker gives each of them ten seconds to end by itself.
const ENDING: Duration = Duration::from_secs(40);
/// So many lines of what one has written, from its end.
const LINES: &str = "1000";
const FILES: [&str; 4] = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"];
/// One for each of the parts of [`read_list`]. In quotes: a label may have the end of a line in it, and what stands behind that would be a
/// container of its own, with the name of somebody else's.
const LIST: &str = "{{json .ID}}\t{{json .Names}}\t{{json .Image}}\t{{json .State}}\t{{json .Status}}\t{{json .Ports}}\t{{json (.Label \"com.docker.compose.project\")}}\t{{json (.Label \"com.docker.compose.service\")}}\t{{json (.Label \"com.docker.compose.project.working_dir\")}}\t{{json .Mounts}}";
const USED: &str = "{{.ID}}\t{{.MemUsage}}\t{{.CPUPerc}}";

/// `0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 9000/tcp`: only what stands before an arrow can be reached from outside of it, and only what is
/// reached at this Mac: at another address of it the same port is somebody else's.
fn ports(said: &str) -> Vec<u16> {
    const HERE: [&str; 6] = ["0.0.0.0", "127.0.0.1", "[::]", "[::1]", "::", "::1"];
    let mut found: Vec<u16> = Vec::new();
    for outside in said.split(", ").filter_map(|one| one.split_once("->")).map(|(outside, _)| outside) {
        let (at, last) = outside.rsplit_once(':').unwrap_or_default();
        if !HERE.contains(&at) {
            continue;
        }
        let (from, to) = last.split_once('-').unwrap_or((last, last));
        if let (Ok(from), Ok(to)) = (from.parse::<u16>(), to.parse::<u16>()) {
            found.extend((from..=to).take(10));
        }
    }
    found.sort_unstable();
    found.dedup();
    found
}

/// `12.5MiB / 7.6GiB`.
fn bytes(said: &str) -> Option<u64> {
    let used = said.split('/').next()?.trim();
    let end = used.find(|letter: char| !letter.is_ascii_digit() && letter != '.')?;
    let number: f64 = used[..end].parse().ok()?;
    let unit = match used[end..].trim() {
        "B" => 1.0,
        "kB" => 1e3,
        "KiB" => 1024.0,
        "MB" => 1e6,
        "MiB" => 1024.0 * 1024.0,
        "GB" => 1e9,
        "GiB" => 1024.0 * 1024.0 * 1024.0,
        _ => return None,
    };
    Some((number * unit) as u64)
}

/// Those that belong to these folders. The names are foreign words, and only shown.
fn read_list(said: &str, folders: &[PathBuf]) -> Vec<Container> {
    // Docker says a folder as somebody has gone there, and that may be by a link. Only one that is called alike is looked up: the others may lie
    // on a drive that is asleep.
    let is_alike =
        |path: &Path, folder: &Path| path.components().any(|part| Some(part.as_os_str()) == folder.file_name());
    let is_inside = |path: &str| {
        let path = Path::new(path);
        path.is_absolute()
            && folders.iter().any(|folder| {
                path.starts_with(folder)
                    || is_alike(path, folder) && path.canonicalize().is_ok_and(|real| real.starts_with(folder))
            })
    };
    let read = |line: &str| {
        let parts = line.split('\t').map(serde_json::from_str::<String>).collect::<Result<Vec<_>, _>>().ok()?;
        let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
        let [id, name, image, state, status, reached, group, service, made_in, mounts] = parts[..] else { return None };
        // One that has the whole of a home folder in it belongs to everybody and to nobody.
        if !is_inside(made_in) && !mounts.split(',').any(is_inside) {
            return None;
        }
        let some = |word: &str| (!word.is_empty()).then(|| word.to_owned());
        Some(Container {
            id: id.to_owned(),
            name: some(service).unwrap_or_else(|| name.to_owned()),
            image: image.to_owned(),
            group: some(group),
            ports: ports(reached),
            runs: state == "running",
            is_ill: status.contains("(unhealthy)"),
            memory: None,
            processor: None,
        })
    };
    let mut all: Vec<Container> = said.lines().filter_map(read).collect();
    all.sort_by(|one, other| (&one.group, &one.name, &one.id).cmp(&(&other.group, &other.name, &other.id)));
    all
}

fn add_used(all: &mut [Container], said: &str) {
    for line in said.lines() {
        let mut parts = line.split('\t');
        let (Some(id), Some(memory), Some(processor)) = (parts.next(), parts.next(), parts.next()) else { continue };
        if let Some(one) = all.iter_mut().find(|one| one.id == id) {
            one.memory = bytes(memory);
            one.processor = processor.trim_end_matches('%').parse::<f64>().ok().map(|share| share.round() as u32);
        }
    }
}

async fn ask(docker: &Path, folder: &Path, words: &[&str], patience: Duration) -> Result<String> {
    let mut run = program::command(docker);
    run.args(words).current_dir(folder);
    let said = program::ask(run, patience).await?;
    if !said.status.success() {
        let why = String::from_utf8_lossy(&said.stderr).into_owned();
        let last = why.lines().map(str::trim).rfind(|line| !line.is_empty()).unwrap_or_default();
        bail!(LastWords(crate::say!("Docker ответил: {last}", "Docker said: {last}")));
    }
    Ok(String::from_utf8_lossy(&said.stdout).into_owned())
}

/// Where only a Mac tells what runs, elsewhere the program is asked at once.
fn is_awake() -> bool {
    cfg!(not(target_os = "macos")) || processes::all().iter().any(is_shared)
}

/// What `docker` has said of the containers of a project.
pub(crate) struct Asked {
    pub found: Containers,
    /// It runs, and has not answered.
    pub is_silent: bool,
    /// The program and the folder in which it was asked, when it has answered.
    docker: Option<(PathBuf, PathBuf)>,
}

impl Core {
    pub async fn containers(&self, project: &str) -> Result<Containers> {
        let Asked { mut found, docker, .. } = self.ask_docker(project).await?;
        let running: Vec<String> = found.all.iter().filter(|one| one.runs).map(|one| one.id.clone()).collect();
        if let Some((docker, folder)) = docker.filter(|_| !running.is_empty()) {
            let mut words = vec!["stats", "--no-stream", "--no-trunc", "--format", USED];
            words.extend(running.iter().map(String::as_str));
            // Without it the list is as good as before.
            if let Ok(said) = ask(&docker, &folder, &words, PATIENCE).await {
                add_used(&mut found.all, &said);
            }
        }
        Ok(found)
    }

    /// Without what each of them uses: Docker measures that for two seconds.
    pub(crate) async fn ask_docker(&self, project: &str) -> Result<Asked> {
        let mut folders = self.folders_of_project(project)?;
        let has_compose = folders.iter().any(|folder| FILES.iter().any(|file| folder.join(file).is_file()));
        let nothing = |docker, is_silent| {
            Ok(Asked { found: Containers { docker, has_compose, all: Vec::new() }, is_silent, docker: None })
        };
        let Some(docker) = program::find("docker") else { return nothing(Docker::Missing, false) };
        if !tokio::task::spawn_blocking(is_awake).await? {
            return nothing(Docker::Off, false);
        }
        let Ok(said) = ask(&docker, &folders[0], &["ps", "--all", "--no-trunc", "--format", LIST], PATIENCE).await
        else {
            return nothing(Docker::Off, true);
        };
        let found = Containers { docker: Docker::On, has_compose, all: read_list(&said, &folders) };
        Ok(Asked { found, is_silent: false, docker: Some((docker, folders.swap_remove(0))) })
    }

    /// The program and the folder in which it is asked, when all of these containers belong to the project. Nobody reaches those of another.
    async fn docker_of(&self, project: &str, ids: &[String]) -> Result<(PathBuf, PathBuf)> {
        let mut folders = self.folders_of_project(project)?;
        let docker =
            program::find("docker").context(word!("Docker здесь не установлен", "Docker is not installed here"))?;
        let said = ask(&docker, &folders[0], &["ps", "--all", "--no-trunc", "--format", LIST], PATIENCE).await?;
        let known = read_list(&said, &folders);
        ensure!(
            !ids.is_empty() && ids.iter().all(|id| known.iter().any(|one| one.id == *id)),
            word!("Такого контейнера у проекта нет", "The project has no such container")
        );
        Ok((docker, folders.swap_remove(0)))
    }

    /// By the names that Docker has given them.
    pub async fn turn_containers(&self, project: &str, ids: &[String], turn: Turn) -> Result<()> {
        let (docker, folder) = self.docker_of(project, ids).await?;
        let mut words = vec![match turn {
            Turn::Start => "start",
            Turn::Stop => "stop",
            Turn::Restart => "restart",
        }];
        words.extend(ids.iter().map(String::as_str));
        ask(&docker, &folder, &words, ENDING).await.map(drop)
    }

    /// The end of what a container has written.
    pub async fn container_log(&self, project: &str, id: &str) -> Result<String> {
        let (docker, folder) = self.docker_of(project, &[id.to_owned()]).await?;
        // Docker gives what went well and what went wrong apart from each other. A shell lays them into one again, in their order.
        let mut run = program::command(Path::new("/bin/sh"));
        run.args(["-c", r#"exec "$0" "$@" 2>&1"#]).arg(docker).args(["logs", "--tail", LINES, id]).current_dir(folder);
        Ok(end_of(&program::ask(run, PATIENCE).await?.stdout))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As Docker writes a line of it.
    fn quoted(line: &str) -> String {
        line.split('\t').map(|part| serde_json::json!(part).to_string()).collect::<Vec<_>>().join("\t")
    }

    #[test]
    fn a_container_belongs_to_the_folder_in_which_it_was_made_or_that_it_has_inside() {
        let line = |id: &str, made_in: &str, mounts: &str| {
            quoted(&format!(
                "{id}\tshop-db-1\tpostgres:16\trunning\tUp 2 hours (healthy)\t0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp\tshop\tdb\t{made_in}\t{mounts}"
            ))
        };
        let said = [
            line("a", "/work/shop", "shop_data"),
            line("b", "", "/work/shop/site,cache"),
            line("c", "/work/shop-two", ""),
            line("d", "", "/work"),
            "half a line".to_owned(),
        ]
        .join("\n");
        let all = read_list(&said, &[PathBuf::from("/work/shop")]);
        assert_eq!(all.iter().map(|one| one.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        let Container { name, group, ports, runs, is_ill, .. } = &all[0];
        assert_eq!((name.as_str(), group.as_deref(), ports.as_slice()), ("db", Some("shop"), &[5432][..]));
        assert!(*runs && !is_ill);
    }

    #[test]
    fn a_label_says_nothing_of_another_container_and_a_folder_may_be_behind_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let disk = dir.path().canonicalize().unwrap().join("disk");
        std::fs::create_dir_all(disk.join("shop")).unwrap();
        std::os::unix::fs::symlink(&disk, dir.path().join("Projects")).unwrap();
        let made_in = dir.path().join("Projects/shop");
        let label = format!("web\t{0}\t\nother\tdb\tx\trunning\tUp\t\tshop\tdb\t{0}\t", made_in.display());
        let parts = ["a", "shop-web-1", "x", "running", "Up", "", "shop", &label, made_in.to_str().unwrap(), ""];
        let said = parts.map(|part| serde_json::json!(part).to_string()).join("\t");
        let all = read_list(&said, &[disk.join("shop")]);
        assert_eq!(all.iter().map(|one| one.id.as_str()).collect::<Vec<_>>(), ["a"]);
    }

    #[test]
    fn a_port_is_the_one_outside_of_the_container() {
        assert_eq!(ports("0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 9000/tcp"), [8080]);
        assert_eq!(ports("0.0.0.0:8000-8002->8000-8002/tcp, 127.0.0.1:5432->5432/tcp"), [5432, 8000, 8001, 8002]);
        assert_eq!(ports(""), Vec::<u16>::new());
        assert_eq!(
            ports("192.168.1.5:5432->5432/tcp, 127.0.0.2:80->80/tcp"),
            Vec::<u16>::new(),
            "there it is not localhost"
        );
    }

    #[test]
    fn what_it_uses_is_read_in_every_unit() {
        let one = |said| bytes(said).unwrap();
        assert_eq!((one("0B / 0B"), one("512KiB / 1GiB"), one("1.5GiB / 7.6GiB")), (0, 524_288, 1_610_612_736));
        assert_eq!((one("12.5MiB / 7.6GiB"), bytes("--"), bytes("")), (13_107_200, None, None));
        let said =
            ["a\tx\ty\trunning\tUp\t\t\t\t/p\t", "b\tx\ty\texited\tExited (0)\t\t\t\t/p\t"].map(quoted).join("\n");
        let mut all = read_list(&said, &["/p".into()]);
        add_used(&mut all, "a\t10MiB / 1GiB\t149.51%\nc\t1MiB / 1GiB\t0.00%\nbroken");
        assert_eq!((all[0].memory, all[0].processor, all[1].memory), (Some(10_485_760), Some(150), None));
    }
}
