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
/// One for each of the parts of [`read_list`].
const LIST: &str = "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}\t{{.Ports}}\t{{.Label \"com.docker.compose.project\"}}\t{{.Label \"com.docker.compose.service\"}}\t{{.Label \"com.docker.compose.project.working_dir\"}}\t{{.Mounts}}";
const USED: &str = "{{.ID}}\t{{.MemUsage}}\t{{.CPUPerc}}";

/// `0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 9000/tcp`: only what stands before an arrow can be reached from outside of it.
fn ports(said: &str) -> Vec<u16> {
    let mut found: Vec<u16> = Vec::new();
    for outside in said.split(", ").filter_map(|one| one.split_once("->")).map(|(outside, _)| outside) {
        let last = outside.rsplit(':').next().unwrap_or_default();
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
    let is_inside =
        |path: &str| path.starts_with('/') && folders.iter().any(|folder| Path::new(path).starts_with(folder));
    let read = |line: &str| {
        let parts: Vec<&str> = line.split('\t').collect();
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
        bail!(crate::say!("Docker ответил: {last}", "Docker said: {last}"));
    }
    Ok(String::from_utf8_lossy(&said.stdout).into_owned())
}

/// Where only a Mac tells what runs, elsewhere the program is asked at once.
fn is_awake() -> bool {
    cfg!(not(target_os = "macos")) || processes::all().iter().any(is_shared)
}

impl Core {
    pub async fn containers(&self, project: &str) -> Result<Containers> {
        let folders = self.folders_of_project(project)?;
        let has_compose = folders.iter().any(|folder| FILES.iter().any(|file| folder.join(file).is_file()));
        let nothing = |docker| Containers { docker, has_compose, all: Vec::new() };
        let Some(docker) = program::find("docker") else { return Ok(nothing(Docker::Missing)) };
        if !tokio::task::spawn_blocking(is_awake).await? {
            return Ok(nothing(Docker::Off));
        }
        let Ok(said) = ask(&docker, &folders[0], &["ps", "--all", "--no-trunc", "--format", LIST], PATIENCE).await
        else {
            return Ok(nothing(Docker::Off));
        };
        let mut all = read_list(&said, &folders);
        let running: Vec<String> = all.iter().filter(|one| one.runs).map(|one| one.id.clone()).collect();
        if !running.is_empty() {
            let mut words = vec!["stats", "--no-stream", "--no-trunc", "--format", USED];
            words.extend(running.iter().map(String::as_str));
            // Without it the list is as good as before.
            if let Ok(said) = ask(&docker, &folders[0], &words, PATIENCE).await {
                add_used(&mut all, &said);
            }
        }
        Ok(Containers { docker: Docker::On, has_compose, all })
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

    #[test]
    fn a_container_belongs_to_the_folder_in_which_it_was_made_or_that_it_has_inside() {
        let line = |id: &str, made_in: &str, mounts: &str| {
            format!(
                "{id}\tshop-db-1\tpostgres:16\trunning\tUp 2 hours (healthy)\t0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp\tshop\tdb\t{made_in}\t{mounts}"
            )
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
    fn a_port_is_the_one_outside_of_the_container() {
        assert_eq!(ports("0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 9000/tcp"), [8080]);
        assert_eq!(ports("0.0.0.0:8000-8002->8000-8002/tcp, 127.0.0.1:5432->5432/tcp"), [5432, 8000, 8001, 8002]);
        assert_eq!(ports(""), Vec::<u16>::new());
    }

    #[test]
    fn what_it_uses_is_read_in_every_unit() {
        let one = |said| bytes(said).unwrap();
        assert_eq!((one("0B / 0B"), one("512KiB / 1GiB"), one("1.5GiB / 7.6GiB")), (0, 524_288, 1_610_612_736));
        assert_eq!((one("12.5MiB / 7.6GiB"), bytes("--"), bytes("")), (13_107_200, None, None));
        let mut all =
            read_list("a\tx\ty\trunning\tUp\t\t\t\t/p\t\nb\tx\ty\texited\tExited (0)\t\t\t\t/p\t", &["/p".into()]);
        add_used(&mut all, "a\t10MiB / 1GiB\t149.51%\nc\t1MiB / 1GiB\t0.00%\nbroken");
        assert_eq!((all[0].memory, all[0].processor, all[1].memory), (Some(10_485_760), Some(150), None));
    }
}
