//! A VPN that really falls, and agents who talk all the time. How much of that goes past it before they are held? It makes a tunnel, which takes the
//! rights of an administrator, so it runs only on a Mac of GitHub that is thrown away (.github/workflows/lock.yml).
#![cfg(target_os = "macos")]

mod common;

use std::io::{BufRead as _, BufReader};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use common::Desk;
use gorynych_core::model::*;
use tokio::test;

/// Nobody lives there.
const FAR: &str = "203.0.113.9";
const TUNNEL: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../scripts/lock/tunnel.py");

fn administrator(words: &[&str]) -> Command {
    let mut command = Command::new("/usr/bin/sudo");
    command.arg("-n").args(words);
    command
}

fn tunnel_up() -> Child {
    let mut up = administrator(&["/usr/bin/python3", TUNNEL, "1.1.1.1/32", "203.0.113.0/24"]);
    let mut up = up.stdout(Stdio::piped()).spawn().unwrap();
    let mut name = String::new();
    BufReader::new(up.stdout.take().unwrap()).read_line(&mut name).unwrap();
    assert!(name.starts_with("utun"), "{name}");
    up
}

fn tunnel_down(mut up: Child) {
    assert!(administrator(&["/usr/bin/pkill", "-9", "-f", "scripts/lock/tunnel.py"]).status().unwrap().success());
    up.wait().unwrap();
}

/// Whoever stands at the interface itself: the moments at which something went past the tunnel, in milliseconds.
async fn past(work: impl AsyncFnOnce()) -> Vec<f64> {
    let line = Command::new("/bin/sh").args(["-c", "route -n get default | awk '/interface:/ { print $2 }'"]).output();
    let line = String::from_utf8(line.unwrap().stdout).unwrap().trim().to_owned();
    let words = ["/usr/sbin/tcpdump", "-i", &line, "-n", "-tt", "-l", "--immediate-mode", "udp and dst host", FAR];
    let sees = administrator(&words).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap();
    tokio::time::sleep(Duration::from_secs(2)).await;
    work().await;
    tokio::time::sleep(Duration::from_millis(700)).await;
    administrator(&["/usr/bin/pkill", "-x", "tcpdump"]).status().unwrap();
    let said = String::from_utf8(sees.wait_with_output().unwrap().stdout).unwrap();
    said.lines().filter_map(|line| line.split(' ').next()?.parse::<f64>().ok()).map(|at| at * 1000.0).collect()
}

async fn until(desk: &Desk, is_cut: bool) {
    let is_so = async {
        while desk.core.state().unwrap().net.cut.is_some() != is_cut {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(8), is_so).await.unwrap_or_else(|_| panic!("it is not cut: {is_cut}"));
}

#[ignore = "makes a tunnel: only on a Mac that is thrown away"]
#[test(flavor = "multi_thread")]
async fn between_the_fall_of_a_vpn_and_the_pause_lie_milliseconds() {
    assert!(std::env::var_os("GITHUB_ACTIONS").is_some(), "this Mac belongs to somebody");
    // SAFETY: nobody else runs in this program yet.
    unsafe { std::env::set_var("STAND_IN_TALKS", format!("{FAR}:443")) };
    let mut up = tunnel_up();
    let desk = Desk::new().await;
    assert_eq!(desk.core.sees_a_vpn(), Some(Tunnel::Whole));
    desk.core.hold_to_the_vpn(true).unwrap();
    desk.core.watch_the_vpn().unwrap();
    let chat = desk.chat(&["claude/own", "codex/own"]);
    desk.say(&chat, "медленно 6000");
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(past(async || {}).await.len(), 0, "with the VPN nothing goes past it");

    let mut windows = Vec::new();
    for _ in 0..12 {
        let moments = past(async || {
            tunnel_down(up);
            until(&desk, true).await;
        });
        let moments = moments.await;
        let window = moments.last().zip(moments.first()).map_or(0.0, |(last, first)| last - first);
        println!("{:4} packets in {window:5.1} ms", moments.len());
        windows.push(window);
        up = tunnel_up();
        until(&desk, false).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    tunnel_down(up);
    windows.sort_by(f64::total_cmp);
    println!("the middle one: {:.1} ms, the longest: {:.1} ms", windows[windows.len() / 2], windows.last().unwrap());
    assert!(windows[windows.len() / 2] < 60.0, "{windows:?}");
}
