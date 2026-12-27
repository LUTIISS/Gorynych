//! The switch that cuts the net off. It belongs to the whole process, so the tests here come one after the other.

mod common;

use std::net::Ipv4Addr;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use common::Desk;
use gorynych_core::model::*;
use gorynych_core::tunnel::{self, Ways};
use gorynych_core::{cut, lock};
use tokio::sync::{Mutex, MutexGuard};
use tokio::test;

static ALONE: LazyLock<Mutex<()>> = LazyLock::new(Mutex::default);

/// Whatever becomes of a test, the next one finds the net open.
struct Alone {
    core: Option<Arc<gorynych_core::Core>>,
    _turn: MutexGuard<'static, ()>,
}

impl Alone {
    /// The turn comes first: a core looks at the net and at the lock as soon as it is there.
    async fn with(desk: impl Future<Output = Desk>) -> (Desk, Self) {
        let turn = ALONE.lock().await;
        let desk = desk.await;
        let core = Some(desk.core.clone());
        (desk, Self { core, _turn: turn })
    }
}

impl Drop for Alone {
    fn drop(&mut self) {
        tunnel::pretend(None);
        lock::pretend(None);
        let _ = self.core.take().map(|core| core.join_net());
    }
}

fn net(desk: &Desk) -> Net {
    desk.core.state().unwrap().net
}

/// How macOS calls what each program of the agents does: `T` is one that is held.
fn doing(desk: &Desk) -> Vec<char> {
    let programs = desk.core.programs();
    let ask = |pid: &i32| std::process::Command::new("/bin/ps").args(["-o", "stat=", "-p", &pid.to_string()]).output();
    programs
        .iter()
        .filter_map(|pid| String::from_utf8(ask(pid).unwrap().stdout).unwrap().trim().chars().next())
        .collect()
}

async fn quiet(time: u64) {
    tokio::time::sleep(Duration::from_millis(time)).await;
}

#[test(flavor = "multi_thread")]
async fn whoever_is_in_the_middle_of_an_answer_stands_still_and_goes_on_with_the_same_words() {
    let (mut desk, _alone) = Alone::with(Desk::new()).await;
    let chat = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<&str> = chat.members.iter().map(|one| one.id.as_str()).collect();
    desk.say(&chat, "медленно 12");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;

    desk.core.switch_net(true).unwrap();
    assert_eq!(net(&desk).cut.unwrap().by, By::Person);
    // Whatever was said before the switch is still on its way for a moment.
    quiet(900).await;
    assert_eq!(doing(&desk), ['T', 'T'], "both are held, and none has ended");
    let said = |desk: &Desk| desk.core.events(&chat.id, None, 500).unwrap().1;
    let before = said(&desk);
    quiet(900).await;
    assert_eq!(said(&desk), before, "nobody says a word");

    desk.core.switch_net(false).unwrap();
    assert!(net(&desk).cut.is_none());
    assert!(desk.turns(&ids).await.iter().all(|(status, _)| *status == TurnStatus::Done));
    for id in &ids {
        let answer = desk.said(&chat, id).pop().unwrap();
        assert_eq!(answer.matches("кусок").count(), 12, "nothing of it is lost: {answer}");
    }
}

#[test(flavor = "multi_thread")]
async fn what_is_said_while_the_net_is_cut_waits_and_is_answered_as_soon_as_it_is_open() {
    let (mut desk, _alone) = Alone::with(Desk::new()).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.switch_net(true).unwrap();
    desk.say(&chat, "привет");
    quiet(700).await;
    assert!(doing(&desk).is_empty(), "nobody has started a program for it");
    assert_eq!((desk.state_of(&chat, &id), desk.said(&chat, &id).len()), (MemberState::Idle, 0));
    // Whoever presses something that needs the net hears why nothing comes of it.
    let why = desk.core.again(&id).unwrap_err();
    assert!(why.is::<cut::NetIsCut>(), "{why:#}");

    desk.core.switch_net(false).unwrap();
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id), ["Ты сказал: привет"]);
}

#[test(flavor = "multi_thread")]
async fn nobody_is_taken_for_dead_for_the_time_in_which_they_were_held() {
    // So long somebody rests before the program is closed.
    let (mut desk, _alone) = Alone::with(Desk::with_patience(Duration::from_millis(600))).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "привет");
    desk.turns(&[&id]).await;
    desk.core.switch_net(true).unwrap();
    quiet(1500).await;
    assert_eq!(doing(&desk), ['T'], "it rests longer than it may, and nobody has closed it");
    let clock = tokio::spawn(async {
        let since = Instant::now();
        cut::passes(Duration::from_millis(300)).await;
        since.elapsed()
    });
    quiet(1000).await;
    assert!(!clock.is_finished(), "the time stands still with them");
    desk.core.switch_net(false).unwrap();
    assert!(clock.await.unwrap() >= Duration::from_millis(1200));
    let is_closed = async {
        while !desk.core.programs().is_empty() {
            quiet(50).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), is_closed).await.expect("it rests for ever now");
}

#[test(flavor = "multi_thread")]
async fn an_app_that_is_opened_again_does_not_begin_to_talk_by_that() {
    let (mut desk, alone) = Alone::with(Desk::new()).await;
    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.core.switch_net(true).unwrap();
    desk.say(&chat, "привет");
    desk.restart();
    assert_eq!(net(&desk).cut.map(|cut| cut.by), Some(By::Person));
    quiet(700).await;
    assert!(doing(&desk).is_empty() && desk.said(&chat, &id).is_empty());
    desk.core.switch_net(false).unwrap();
    desk.turns(&[&id]).await;
    assert_eq!(desk.said(&chat, &id), ["Ты сказал: привет"]);
    drop(alone);
}

fn through(address: [u8; 4]) -> Ways {
    Ways { out: Some(Ipv4Addr::from(address)), tunnels: vec![address.into()] }
}

fn past() -> Ways {
    Ways { out: Some(Ipv4Addr::new(192, 168, 1, 20)), tunnels: Vec::new() }
}

async fn becomes(desk: &Desk, by: Option<By>) {
    let is_so = async {
        while net(desk).cut.map(|cut| cut.by) != by {
            quiet(20).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(8), is_so)
        .await
        .unwrap_or_else(|_| panic!("it is not {by:?}: {:?}", net(desk)));
}

#[test(flavor = "multi_thread")]
async fn without_the_vpn_nobody_goes_out_and_with_it_they_go_on() {
    let (mut desk, _alone) = Alone::with(Desk::new()).await;
    tunnel::pretend(Some(past()));
    let refused = desk.core.hold_to_the_vpn(true).unwrap_err();
    assert!(refused.to_string().contains("Сейчас VPN выключен"), "{refused}");
    tunnel::pretend(Some(through([10, 8, 0, 2])));
    assert_eq!(desk.core.sees_a_vpn(), Some(Tunnel::Whole));
    desk.core.hold_to_the_vpn(true).unwrap();
    desk.core.watch_the_vpn().unwrap();
    assert_eq!(net(&desk), Net { cut: None, vpn: Some(Vpn { kind: Tunnel::Whole, is_there: true }), lock: None });

    let chat = desk.chat(&["claude/own"]);
    let id = chat.members[0].id.clone();
    desk.say(&chat, "медленно 12");
    desk.until("the first words", |push| matches!(push, Push::Live { .. }).then_some(())).await;
    tunnel::pretend(Some(past()));
    becomes(&desk, Some(By::Vpn)).await;
    quiet(300).await;
    assert_eq!((doing(&desk), net(&desk).vpn.unwrap().is_there), (vec!['T'], false));

    // It comes back with another address, and nobody has to press anything.
    tunnel::pretend(Some(through([10, 9, 4, 7])));
    becomes(&desk, None).await;
    assert_eq!(desk.turns(&[&id]).await[0].0, TurnStatus::Done);

    // Whoever opens it without the VPN means this time, and the next time it is cut again.
    tunnel::pretend(Some(past()));
    becomes(&desk, Some(By::Vpn)).await;
    desk.core.switch_net(false).unwrap();
    quiet(2500).await;
    assert_eq!(net(&desk).cut, None, "it stays open for as long as the VPN is away");
    tunnel::pretend(Some(through([10, 8, 0, 2])));
    quiet(2500).await;
    tunnel::pretend(Some(past()));
    becomes(&desk, Some(By::Vpn)).await;

    // What the person has cut stays so when the VPN is back.
    desk.core.switch_net(true).unwrap();
    tunnel::pretend(Some(through([10, 8, 0, 2])));
    quiet(2500).await;
    assert_eq!(net(&desk).cut.map(|cut| cut.by), Some(By::Person));
    desk.core.hold_to_the_vpn(false).unwrap();
    desk.core.switch_net(false).unwrap();
    assert_eq!(net(&desk), Net::default());
}

/// Where the lock of these tests lies. What macOS says before the password, and what comes of it afterwards, are the numbers that the script ends with.
static PLACE: LazyLock<tempfile::TempDir> = LazyLock::new(|| tempfile::tempdir().unwrap());
static CAN: AtomicI32 = AtomicI32::new(0);
static DOES: AtomicI32 = AtomicI32::new(0);

/// In place of macOS and its window for the password.
fn hands(order: &str) -> tokio::process::Command {
    let here = PLACE.path().display();
    let wanted = order.trim_end().lines().last().unwrap();
    let does = DOES.load(Ordering::Relaxed);
    let what = if wanted.starts_with("can ") {
        format!("exit {}", CAN.load(Ordering::Relaxed))
    } else if does != 0 {
        format!("echo '0:1: execution error: no ({does})' >&2; exit 1")
    } else if let Some((_, closes)) = wanted.split_once(" close ") {
        format!("echo {} > '{here}/scope'; date > '{here}/holds'", closes.split(' ').next().unwrap())
    } else {
        assert!(wanted.ends_with(" open"), "{wanted}");
        format!("rm '{here}/scope' '{here}/holds'")
    };
    let mut command = tokio::process::Command::new("/bin/sh");
    command.args(["-c", &what]);
    command
}

fn locked(desk: &Desk) -> Option<Lock> {
    net(desk).lock
}

#[test(flavor = "multi_thread")]
async fn macos_closes_the_way_past_the_vpn_when_the_person_gives_the_password_and_says_why_not() {
    let (mut desk, _alone) = Alone::with(Desk::new()).await;
    lock::pretend(Some((PLACE.path().to_owned(), hands)));
    tunnel::pretend(Some(through([10, 8, 0, 2])));

    // Whatever can be known beforehand is said before anybody has to type a password.
    CAN.store(3, Ordering::Relaxed);
    let refused = desk.core.stop_without_the_vpn(Stops::Sites).await.unwrap_err();
    assert!(refused.to_string().contains("доступен мимо VPN"), "{refused}");
    CAN.store(0, Ordering::Relaxed);
    DOES.store(-128, Ordering::Relaxed);
    assert!(!desk.core.stop_without_the_vpn(Stops::Sites).await.unwrap(), "the person has thought better of it");
    DOES.store(4, Ordering::Relaxed);
    let refused = desk.core.stop_without_the_vpn(Stops::Sites).await.unwrap_err();
    assert!(refused.to_string().contains("Всё возвращено, как было"), "{refused}");
    assert_eq!(net(&desk), Net::default(), "nothing has come of it, and nobody is held either");

    DOES.store(0, Ordering::Relaxed);
    desk.core.watch_the_vpn().unwrap();
    assert!(desk.core.stop_without_the_vpn(Stops::Sites).await.unwrap());
    assert_eq!(locked(&desk), Some(Lock { closes: Closes::Agents, holds: true }));
    assert!(net(&desk).vpn.is_some(), "whoever is closed out is held as well");
    let told = desk.until("the lock", |push| match push {
        Push::Net { net } => net.lock,
        _ => None,
    });
    assert_eq!(told.await.closes, Closes::Agents);
    assert!(desk.core.stop_without_the_vpn(Stops::Everything).await.unwrap());
    assert_eq!(locked(&desk).unwrap().closes, Closes::All);

    // Without the VPN nobody would get anywhere, so nobody is let go.
    tunnel::pretend(Some(past()));
    becomes(&desk, Some(By::Vpn)).await;
    let refused = desk.core.switch_net(false).unwrap_err();
    assert!(refused.to_string().contains("не выпустит замок"), "{refused}");

    // Whoever takes it away because the VPN does not come up keeps the pause.
    assert!(desk.core.stop_without_the_vpn(Stops::Agents).await.unwrap());
    assert_eq!((locked(&desk), net(&desk).cut.map(|cut| cut.by)), (None, Some(By::Vpn)));
    assert!(net(&desk).vpn.is_some());
    assert!(desk.core.stop_without_the_vpn(Stops::Nobody).await.unwrap());
    assert_eq!(net(&desk), Net::default());
}

#[test(flavor = "multi_thread")]
async fn a_lock_that_was_put_up_from_another_account_holds_the_agents_here_as_well() {
    let (desk, _alone) = Alone::with(Desk::new()).await;
    lock::pretend(Some((PLACE.path().to_owned(), hands)));
    tunnel::pretend(Some(through([10, 8, 0, 2])));
    std::fs::write(PLACE.path().join("scope"), "agents\n").unwrap();
    desk.core.watch_the_vpn().unwrap();
    let is_so = async {
        while net(&desk).vpn.is_none() {
            quiet(20).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(8), is_so).await.unwrap();
    assert_eq!(locked(&desk), Some(Lock { closes: Closes::Agents, holds: false }), "nobody has tried it yet");
    tunnel::pretend(Some(past()));
    becomes(&desk, Some(By::Vpn)).await;
    std::fs::remove_file(PLACE.path().join("scope")).unwrap();
}
