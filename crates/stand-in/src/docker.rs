//! Plays `docker`, as far as the core asks it (`crates/core/src/containers.rs`): a list, what each uses, what one has written, start, stop and
//! restart. Its containers lie in
//! `.docker/world.json` of the folder it is started in, as a list of `{ id, name, image, state, status, ports, group, service, folder,
//! mounts, memory, processor }`. With `.docker/off` there it cannot reach its engine. The words for that are those of 29.1, and the shapes of
//! the list are held against the real one on GitHub (`crates/core/tests/servers.rs`).

use serde_json::{Value, json};

pub fn docker(words: &[&str]) -> i32 {
    if std::path::Path::new(".docker/off").exists() {
        eprintln!("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?");
        return 1;
    }
    let world = std::fs::read_to_string(".docker/world.json").unwrap_or_else(|_| "[]".to_owned());
    let mut world: Vec<Value> = serde_json::from_str(&world).unwrap();
    let text = |one: &Value, name: &str| one[name].as_str().unwrap_or_default().to_owned();
    let format = words.iter().position(|word| *word == "--format").map_or("", |at| words[at + 1]);
    match words {
        ["ps", ..] => {
            for one in &world {
                let mut line = format.to_owned();
                for (sign, name) in [
                    (".ID", "id"),
                    (".Names", "name"),
                    (".Image", "image"),
                    (".State", "state"),
                    (".Status", "status"),
                    (".Ports", "ports"),
                    (".Mounts", "mounts"),
                    ("(.Label \"com.docker.compose.project\")", "group"),
                    ("(.Label \"com.docker.compose.service\")", "service"),
                    ("(.Label \"com.docker.compose.project.working_dir\")", "folder"),
                ] {
                    line = line.replace(&format!("{{{{json {sign}}}}}"), &json!(text(one, name)).to_string());
                }
                println!("{line}");
            }
        }
        ["stats", ..] => {
            for one in world.iter().filter(|one| words.contains(&text(one, "id").as_str())) {
                let line = format.replace("{{.ID}}", &text(one, "id")).replace("{{.MemUsage}}", &text(one, "memory"));
                println!("{}", line.replace("{{.CPUPerc}}", &text(one, "processor")));
            }
        }
        ["logs", "--tail", _, id] => {
            println!("{id} is ready");
            eprintln!("{id} warns");
        }
        [what @ ("start" | "stop" | "restart"), ids @ ..] => {
            for id in ids {
                let Some(one) = world.iter_mut().find(|one| one["id"] == **id) else {
                    eprintln!("Error response from daemon: No such container: {id}");
                    return 1;
                };
                one["state"] = json!(if *what == "stop" { "exited" } else { "running" });
                one["status"] =
                    json!(if *what == "stop" { "Exited (0) 1 second ago" } else { "Up Less than a second" });
                println!("{id}");
            }
            std::fs::write(".docker/world.json", serde_json::to_string(&world).unwrap()).unwrap();
        }
        _ => {
            eprintln!("unknown command: docker {}", words.join(" "));
            return 1;
        }
    }
    0
}
