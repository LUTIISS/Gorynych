//! Whether the VPN is there without which the person lets nobody out. It is only looked at: nobody here touches it, asks its program or knows how
//! it is called. What a VPN of any make leaves behind on a Mac is a tunnel, an interface that leads from one point to another and has an address.
//! Either the way out goes through it, or it stands beside and leads to the network of a company alone.
//!
//! macOS tells of every change of a way at once, and between that and the moment when everybody is held lie some milliseconds (`cut.rs`). A program
//! whose line has broken off waits longer than that before it opens another one.

use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context as _, Result, ensure};
use serde::{Deserialize, Serialize};

use crate::core::Core;
use crate::cut::is_cut;
use crate::model::{By, Push, Tunnel, Vpn};
use crate::{note, word};

const KEPT: &str = "vpn";
/// Also without a word from macOS: a word can be lost when very many of them come at once, and a Mac that has slept has heard none.
#[cfg(target_os = "macos")]
const LOOKS_AGAIN: Duration = Duration::from_secs(2);
#[cfg(not(target_os = "macos"))]
const LOOKS_AGAIN: Duration = Duration::from_millis(250);

/// By what it is known again. The name of the interface and the address in it are others each time.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Likeness {
    /// Everything goes through it.
    Whole,
    /// It leads into a network whose addresses begin like this.
    Beside([u8; 2]),
}

/// What there is at this moment.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Ways {
    /// The address that something said to the whole world would come from. Without a net there is none.
    pub out: Option<Ipv4Addr>,
    /// The addresses of all tunnels.
    pub tunnels: Vec<Ipv4Addr>,
}

/// For tests: nobody switches off the VPN of whoever runs them.
static INSTEAD: Mutex<Option<Ways>> = Mutex::new(None);

#[doc(hidden)]
pub fn pretend(ways: Option<Ways>) {
    *INSTEAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = ways;
}

impl Ways {
    fn now() -> Self {
        let instead = INSTEAD.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
        instead.unwrap_or_else(|| Self { out: way_out(), tunnels: tunnels() })
    }

    fn has(&self, sign: &Likeness) -> bool {
        match sign {
            Likeness::Whole => self.out.is_some_and(|out| self.tunnels.contains(&out)),
            Likeness::Beside(begins) => self.tunnels.iter().any(|one| one.octets()[..2] == begins[..]),
        }
    }

    /// The one that the person most likely means. A link among the devices of one person is a tunnel as well, and it hides nobody.
    fn sign(&self) -> Option<Likeness> {
        let is_among_devices = |one: &&Ipv4Addr| one.octets()[0] == 100 && (64..128).contains(&one.octets()[1]);
        if self.has(&Likeness::Whole) {
            return Some(Likeness::Whole);
        }
        self.tunnels
            .iter()
            .find(|one| !is_among_devices(one))
            .map(|one| Likeness::Beside([one.octets()[0], one.octets()[1]]))
    }
}

/// Nothing is sent: this only asks the Mac which way it would take.
fn way_out() -> Option<Ipv4Addr> {
    let ask = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    ask.connect((Ipv4Addr::new(1, 1, 1, 1), 443)).ok()?;
    match ask.local_addr().ok()?.ip() {
        IpAddr::V4(own) if !own.is_unspecified() => Some(own),
        _ => None,
    }
}

fn tunnels() -> Vec<Ipv4Addr> {
    let mut found = Vec::new();
    let mut first: *mut libc::ifaddrs = std::ptr::null_mut();
    // SAFETY: it fills in the pointer, and says whether it has.
    if unsafe { libc::getifaddrs(&mut first) } != 0 {
        return found;
    }
    let mut next = first;
    // SAFETY: a list that `getifaddrs` has made, whole until it is given back below. An interface without an address has none here either.
    while let Some(one) = unsafe { next.as_ref() } {
        next = one.ifa_next;
        let leads_to_one =
            one.ifa_flags & libc::IFF_POINTOPOINT as u32 != 0 && one.ifa_flags & libc::IFF_UP as u32 != 0;
        // SAFETY: from the same list. The address says itself of which kind it is, and only one of this kind is read as one below.
        let kind = unsafe { one.ifa_addr.as_ref() }.map(|of| i32::from(of.sa_family));
        if leads_to_one && kind == Some(libc::AF_INET) {
            // SAFETY: as above. It may lie at any address, so it is read without counting on that.
            let address = unsafe { one.ifa_addr.cast::<libc::sockaddr_in>().read_unaligned() };
            found.push(Ipv4Addr::from(u32::from_be(address.sin_addr.s_addr)));
        }
    }
    // SAFETY: from `getifaddrs`, given back once.
    unsafe { libc::freeifaddrs(first) };
    found
}

/// Holds up the thread that asks until macOS says that some way has changed, or for a while.
struct Changes(#[cfg(target_os = "macos")] Option<std::fs::File>);

impl Changes {
    #[cfg(target_os = "macos")]
    fn listen() -> Self {
        use std::os::fd::FromRawFd as _;
        // SAFETY: plain numbers. Everybody may listen there.
        let door = unsafe { libc::socket(libc::PF_ROUTE, libc::SOCK_RAW, libc::AF_UNSPEC) };
        if door < 0 {
            return Self(None);
        }
        // SAFETY: opened a moment ago, and nobody else has it.
        let door = unsafe { std::fs::File::from_raw_fd(door) };
        let while_ = libc::timeval { tv_sec: LOOKS_AGAIN.as_secs() as _, tv_usec: 0 };
        // SAFETY: the option is a `timeval`, and its length is said.
        let is_set = unsafe {
            use std::os::fd::AsRawFd as _;
            let long = size_of::<libc::timeval>() as libc::socklen_t;
            libc::fcntl(door.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC);
            libc::setsockopt(door.as_raw_fd(), libc::SOL_SOCKET, libc::SO_RCVTIMEO, (&raw const while_).cast(), long)
        };
        Self((is_set == 0).then_some(door))
    }

    #[cfg(target_os = "macos")]
    fn next(&mut self) {
        use std::io::Read as _;
        let mut words = [0; 2048];
        // Which way it was does not matter: all of them are looked at.
        if self
            .0
            .as_mut()
            .is_none_or(|door| door.read(&mut words).is_err_and(|why| why.kind() != std::io::ErrorKind::WouldBlock))
        {
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    #[cfg(not(target_os = "macos"))]
    fn listen() -> Self {
        Self()
    }

    #[cfg(not(target_os = "macos"))]
    fn next(&mut self) {
        std::thread::sleep(LOOKS_AGAIN);
    }
}

impl Core {
    /// As long as the app lives. A thread of its own: it only waits, and nothing that is busy may hold it up.
    pub fn watch_the_vpn(self: &Arc<Self>) -> Result<()> {
        let core = Arc::downgrade(self);
        let runtime = tokio::runtime::Handle::current();
        let watch = move || {
            let _inside = runtime.enter();
            let mut changes = Changes::listen();
            while let Some(core) = core.upgrade() {
                // First whether everybody has to be held: that cannot wait for anything.
                let ways = Ways::now();
                core.look_at_the_vpn(&ways);
                core.look_at_the_lock();
                core.hold_as_the_lock_does(&ways);
                drop(core);
                changes.next();
            }
        };
        std::thread::Builder::new().name("vpn".into()).spawn(watch).context("no thread")?;
        Ok(())
    }

    /// What the store knows of it. Before anybody is woken: an app that is opened without the VPN holds everybody from the beginning.
    pub(crate) fn watch_as_before(self: &Arc<Self>) -> Result<()> {
        let kept = self.lock().store.own(KEPT)?;
        self.lock().sign = kept.and_then(|kept| serde_json::from_slice(&kept).ok());
        self.look_at_the_lock();
        if self.lock().sign.is_some() {
            self.look_at_the_vpn(&Ways::now());
        }
        Ok(())
    }

    /// Where macOS lets nobody past the VPN, an agent that goes on would only hear that nobody answers. The lock belongs to the whole Mac, and may have been
    /// put up from another account.
    fn hold_as_the_lock_does(self: &Arc<Self>, ways: &Ways) {
        let is_new = {
            let inner = self.lock();
            inner.lock.is_some() && inner.sign.is_none()
        };
        if let Some(sign) = ways.sign().filter(|_| is_new)
            && let Err(problem) = self.keep_sign(Some(sign))
        {
            note!("nobody is held with the lock: {problem:#}");
        }
    }

    /// Cuts the net when the VPN is gone, and opens it when it is back, unless the person has cut it.
    fn look_at_the_vpn(self: &Arc<Self>, ways: &Ways) {
        let mut inner = self.lock();
        let Some(sign) = &inner.sign else { return };
        let is_there = ways.has(sign);
        let by = inner.cut.as_ref().map(|cut| cut.by);
        // Whoever has opened it without the VPN means this time only.
        let is_let_through = inner.goes_without && !is_there;
        inner.goes_without = is_let_through;
        if std::mem::replace(&mut inner.vpn_is_there, is_there) != is_there {
            let net = inner.net();
            self.send(Push::Net { net });
        }
        drop(inner);
        match (is_there, by) {
            (false, None) if !is_let_through => self.cut_net(By::Vpn),
            (true, Some(By::Vpn)) => {
                if let Err(problem) = self.join_net() {
                    note!("not everybody goes on: {problem:#}");
                }
            }
            // Beside a cut that the person has made only the word about the VPN is another one.
            _ => {}
        }
    }

    /// What it would hold to if the person said so now.
    pub fn sees_a_vpn(&self) -> Option<Tunnel> {
        Ways::now().sign().as_ref().map(Tunnel::from)
    }

    /// From now on nobody goes out without the VPN that is there at this moment.
    pub fn hold_to_the_vpn(self: &Arc<Self>, yes: bool) -> Result<()> {
        let ways = Ways::now();
        let sign = if yes {
            Some(ways.sign().context(word!(
                "Сейчас VPN выключен. Включи его и попробуй ещё раз",
                "The VPN is off right now. Switch it on and try again"
            ))?)
        } else {
            None
        };
        self.keep_sign(sign)?;
        // What was cut for its sake has no reason any more.
        if !yes && self.lock().cut.as_ref().is_some_and(|cut| cut.by == By::Vpn) {
            self.join_net()?;
        }
        Ok(())
    }

    fn keep_sign(&self, sign: Option<Likeness>) -> Result<()> {
        let mut inner = self.lock();
        inner.store.write(|to| match &sign {
            Some(sign) => to.keep_own(KEPT, &serde_json::to_vec(sign)?),
            None => to.forget_own(KEPT),
        })?;
        (inner.sign, inner.vpn_is_there, inner.goes_without) = (sign, true, false);
        let net = inner.net();
        self.send(Push::Net { net });
        Ok(())
    }

    /// What the person has pressed. Opened while the VPN is gone, it stays open until it has been back.
    pub fn switch_net(self: &Arc<Self>, cut: bool) -> Result<()> {
        if cut {
            self.cut_net(By::Person);
            return Ok(());
        }
        {
            let mut inner = self.lock();
            let is_gone = inner.sign.is_some() && !inner.vpn_is_there;
            ensure!(
                !is_gone || inner.lock.is_none(),
                word!(
                    "Без VPN агентов не выпустит замок. Включи VPN или сними замок в настройках",
                    "Without the VPN the lock lets no agent out. Switch the VPN on or take the lock off in the settings"
                )
            );
            inner.goes_without = is_gone;
        }
        if is_cut() { self.join_net() } else { Ok(()) }
    }
}

impl From<&Likeness> for Tunnel {
    fn from(sign: &Likeness) -> Self {
        match sign {
            Likeness::Whole => Self::Whole,
            Likeness::Beside(_) => Self::Beside,
        }
    }
}

impl crate::core::Inner {
    pub(crate) fn net(&self) -> crate::model::Net {
        let vpn = self.sign.as_ref().map(|sign| Vpn { kind: sign.into(), is_there: self.vpn_is_there });
        crate::model::Net { cut: self.cut.clone(), vpn, lock: self.lock }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ways(out: Option<[u8; 4]>, tunnels: &[[u8; 4]]) -> Ways {
        Ways { out: out.map(Into::into), tunnels: tunnels.iter().copied().map(Into::into).collect() }
    }

    #[test]
    fn a_vpn_is_known_by_its_tunnel_and_known_again_with_another_address() {
        let home = [192, 168, 1, 20];
        let through = ways(Some([10, 8, 0, 2]), &[[10, 8, 0, 2]]);
        assert_eq!(through.sign(), Some(Likeness::Whole));
        assert!(ways(Some([10, 9, 4, 7]), &[[10, 9, 4, 7]]).has(&Likeness::Whole), "it has another address each time");
        assert!(!ways(Some(home), &[]).has(&Likeness::Whole), "it is gone, and everything goes past it");
        assert!(!ways(Some(home), &[[10, 8, 0, 2]]).has(&Likeness::Whole), "it is there, but nothing goes through it");
        assert!(!ways(None, &[]).has(&Likeness::Whole), "without any net nobody knows how it comes back");
    }

    #[test]
    fn a_vpn_that_leads_only_to_a_company_is_known_by_its_network() {
        let home = Some([192, 168, 1, 20]);
        let office = ways(home, &[[100, 101, 5, 6], [10, 20, 3, 4]]);
        let sign = office.sign().unwrap();
        assert_eq!(sign, Likeness::Beside([10, 20]), "a link among devices of one person is not it");
        assert!(ways(home, &[[10, 20, 77, 1]]).has(&sign));
        assert!(!ways(home, &[[100, 101, 5, 6]]).has(&sign));
        assert_eq!(ways(home, &[[100, 101, 5, 6]]).sign(), None, "that one hides nobody");
        assert_eq!(ways(home, &[]).sign(), None);
    }

    #[test]
    fn the_mac_says_which_way_it_would_take() {
        let ways = Ways::now();
        // On a Mac without any net there is nothing to see, and that is no mistake either.
        assert!(ways.out.is_none_or(|out| !out.is_loopback()));
        assert!(!ways.tunnels.contains(&Ipv4Addr::LOCALHOST));
    }
}
