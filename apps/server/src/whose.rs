//! Whose program is at the other end of a line to the home door. A port of this Mac is open to every account on it, and a cookie knows no
//! ports: a browser hands the one of this door to whoever listens anywhere under our name (RFC 6265, 8.5). So another account can come by
//! it. Here only programs of the account in which this service runs are let in, whatever cookie the others bring.
//!
//! One kind of program may come from another account: a Gorynych that the person has let in there, by its key (`mac.rs`).
//!
//! This is no wall between the programs of one account, and a proxy of theirs that others may use, like the dev server of the page, lets
//! those others in as well. Through the other door comes only the helper (`outside.rs`), over a socket that nobody else can open.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::connect_info::{ConnectInfo, Connected, IntoMakeServiceWithConnectInfo};
use axum::extract::{Request, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::serve::IncomingStream;
use gorynych_core::word;
use tokio::net::TcpListener;
use tokio::sync::{OnceCell, Semaphore};

use crate::api::refuse;
use crate::guard::is_window;
use crate::{Door, Server, mac, plain, router};

/// Whether a program of this account holds the end of a line that lies `there`. The other end is `here`. A test answers as it likes.
pub type Ask = fn(there: SocketAddr, here: SocketAddr) -> bool;

/// Whoever opens many lines at once does not get all threads of the service for it.
static FEW: Semaphore = Semaphore::const_new(4);

/// Asked once, with the first request, and the answer is good for as long as the line lasts.
#[derive(Clone)]
pub struct Line {
    there: SocketAddr,
    /// Missing when it is dead already.
    here: Option<SocketAddr>,
    is_ours: Arc<OnceCell<bool>>,
}

impl Connected<IncomingStream<'_, TcpListener>> for Line {
    fn connect_info(line: IncomingStream<'_, TcpListener>) -> Self {
        Self { there: *line.remote_addr(), here: line.io().local_addr().ok(), is_ours: Arc::default() }
    }
}

impl Line {
    async fn is_ours(&self, ask: Ask) -> bool {
        let (there, Some(here)) = (self.there, self.here) else { return false };
        let look = async {
            let _one = FEW.acquire().await;
            tokio::task::spawn_blocking(move || ask(there, here)).await.unwrap_or(false)
        };
        *self.is_ours.get_or_init(|| look).await
    }
}

/// The home door for real lines, each of which knows where it comes from.
pub fn home_door(server: Arc<Server>, ask: Ask) -> IntoMakeServiceWithConnectInfo<Router, Line> {
    let door = router(server.clone(), Door::Home);
    door.layer(from_fn_with_state((server, ask), only_ours)).into_make_service_with_connect_info()
}

async fn only_ours(
    State((server, ask)): State<(Arc<Server>, Ask)>,
    ConnectInfo(line): ConnectInfo<Line>,
    mut request: Request,
    next: Next,
) -> Response {
    // The window of the app has a key that nobody else can have, so it is never shut out of its own app.
    if is_window(&server, request.headers()) || line.is_ours(ask).await {
        return next.run(request).await;
    }
    if mac::comes_by_itself(&server, request.uri().path(), request.headers()) {
        request.headers_mut().remove(header::COOKIE);
        return next.run(request).await;
    }
    let mut no = if request.uri().path().starts_with("/api") {
        let words = word!(
            "Горыныч открыт в другой учётной записи этого Mac и впускает только её программы",
            "Gorynych is open in another account of this Mac and lets in only the programs of that one"
        );
        refuse(StatusCode::FORBIDDEN, "other_account", words)
    } else {
        plain::of_another_account()
    };
    // Nothing was found out about the next line yet.
    no.headers_mut().insert(header::CONNECTION, HeaderValue::from_static("close"));
    no
}

/// macOS shows a program only the lines of its own programs in the list of all lines (tried with `net.inet.tcp.pcblist_n` on 27.2), so
/// each program of this account is asked for its sockets. With 500 of them that takes a millisecond.
#[cfg(target_os = "macos")]
pub fn is_of_this_account(there: SocketAddr, here: SocketAddr) -> bool {
    let mut files = vec![macos::NO_FILE; 512];
    let mut look = || macos::programs().into_iter().any(|program| macos::holds(program, &mut files, there, here));
    // While it looks, a program can open more files than there was room for.
    look() || look()
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_int;
    use std::net::{IpAddr, SocketAddr};

    pub const NO_FILE: libc::proc_fdinfo = libc::proc_fdinfo { proc_fd: 0, proc_fdtype: 0 };

    // From sys/proc_info.h of macOS 27. The library does not have these.
    const OF_AN_ACCOUNT: u32 = 4;
    const ABOUT_A_SOCKET: c_int = 3;
    /// `struct socket_fdinfo`: its size, and where the numbers stand in it. If macOS ever lays it out in another way, no line is found any
    /// more, and the test below says so.
    const SIZE: usize = 792;
    const KIND: usize = 256;
    const FAR_PORT: usize = 264;
    const NEAR_PORT: usize = 268;
    const FAMILY: usize = 288;
    const FAR: usize = 296;
    const NEAR: usize = 312;
    const STATE: usize = 344;

    const IS_TCP: i32 = 2;
    const IS_IPV4: u8 = 1;
    const IS_IPV6: u8 = 2;
    /// Everything before it is no line yet, or none any more. What is dead keeps its numbers, and somebody else can have them by now.
    const ESTABLISHED: i32 = 4;

    pub fn programs() -> Vec<c_int> {
        // SAFETY: it only gives a number.
        let account = unsafe { libc::getuid() };
        // SAFETY: without a place to write to it says how much room would be needed.
        let size = unsafe { libc::proc_listpids(OF_AN_ACCOUNT, account, std::ptr::null_mut(), 0) };
        let mut all = vec![0; size.max(0) as usize / size_of::<c_int>() + 64];
        let size = size_of_val(all.as_slice()) as c_int;
        // SAFETY: the kernel fills in no more than the size that is told with it, and says how much it was.
        let filled = unsafe { libc::proc_listpids(OF_AN_ACCOUNT, account, all.as_mut_ptr().cast(), size) };
        all.truncate(filled.max(0) as usize / size_of::<c_int>());
        all
    }

    pub fn holds(program: c_int, files: &mut Vec<libc::proc_fdinfo>, near: SocketAddr, far: SocketAddr) -> bool {
        let count = loop {
            let size = size_of_val(files.as_slice()) as c_int;
            // SAFETY: as above.
            let filled =
                unsafe { libc::proc_pidinfo(program, libc::PROC_PIDLISTFDS, 0, files.as_mut_ptr().cast(), size) };
            if filled < size {
                break filled.max(0) as usize / size_of::<libc::proc_fdinfo>();
            }
            files.resize(files.len() * 2, NO_FILE);
        };
        let mut sockets = files[..count].iter().filter(|file| file.proc_fdtype == libc::PROX_FDTYPE_SOCKET as u32);
        sockets.any(|file| {
            let mut told = [0u8; SIZE];
            // SAFETY: as above. The file may be closed by now, and then it fills in nothing.
            let filled = unsafe {
                libc::proc_pidfdinfo(program, file.proc_fd, ABOUT_A_SOCKET, told.as_mut_ptr().cast(), SIZE as c_int)
            };
            filled == SIZE as c_int && is_line(&told, near, far)
        })
    }

    /// Both ends whole. The port alone says too little: somebody else can have the same one at the other family of addresses.
    fn is_line(told: &[u8; SIZE], near: SocketAddr, far: SocketAddr) -> bool {
        let number = |at: usize| i32::from_ne_bytes([told[at], told[at + 1], told[at + 2], told[at + 3]]);
        let port = |at: usize| u16::from_be_bytes([told[at], told[at + 1]]);
        // An address of IPv4 stands in the last four of the sixteen bytes.
        let is = |at: usize, address: IpAddr| match address {
            IpAddr::V4(address) => told[FAMILY] & IS_IPV4 != 0 && told[at + 12..at + 16] == address.octets(),
            IpAddr::V6(address) => told[FAMILY] & IS_IPV6 != 0 && told[at..at + 16] == address.octets(),
        };
        number(KIND) == IS_TCP
            && number(STATE) >= ESTABLISHED
            && (port(NEAR_PORT), port(FAR_PORT)) == (near.port(), far.port())
            && is(NEAR, near.ip())
            && is(FAR, far.ip())
    }
}

/// The app is for macOS. This is for its tests, and for whoever works on it elsewhere.
#[cfg(target_os = "linux")]
pub fn is_of_this_account(there: SocketAddr, here: SocketAddr) -> bool {
    use std::net::IpAddr;
    const ESTABLISHED: &str = "01";
    // As the kernel writes them: numbers of 32 bits in the order of this machine.
    let spelled = |end: SocketAddr| {
        let parts: Vec<[u8; 4]> = match end.ip() {
            IpAddr::V4(address) => vec![address.octets()],
            IpAddr::V6(address) => address.octets().as_chunks().0.to_vec(),
        };
        let parts: String = parts.into_iter().map(|part| format!("{:08X}", u32::from_ne_bytes(part))).collect();
        format!("{parts}:{:04X}", end.port())
    };
    let file = if there.is_ipv4() { "/proc/net/tcp" } else { "/proc/net/tcp6" };
    // SAFETY: it only gives a number.
    let account = unsafe { libc::getuid() }.to_string();
    let ends = [spelled(there), spelled(here)];
    std::fs::read_to_string(file).unwrap_or_default().lines().any(|line| {
        // Its number, the near end, the far one, how it stands, and as the eighth word the account. One that is over is listed for a while.
        let words: Vec<&str> = line.split_whitespace().collect();
        words.len() > 7 && words[1..3] == ends && words[3] == ESTABLISHED && words[7] == account
    })
}

/// Nobody has found out yet how Windows says it. There this door is as open as it was: to every account that has a cookie.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn is_of_this_account(_: SocketAddr, _: SocketAddr) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use std::net::{Ipv4Addr, Ipv6Addr};
    use std::time::Duration;

    use tokio::net::TcpStream;

    use super::*;

    /// In another process nothing is different: macOS is asked about every program of this account, and this is one of them.
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[tokio::test]
    async fn a_line_of_a_program_of_this_account_is_known_by_both_of_its_ends_and_while_it_lives() {
        let doors = [
            TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap(),
            TcpListener::bind((Ipv6Addr::LOCALHOST, 0)).await.unwrap(),
        ];
        for door in &doors {
            let here = door.local_addr().unwrap();
            let line = TcpStream::connect(here).await.unwrap();
            let (ours, there) = door.accept().await.unwrap();
            assert!(is_of_this_account(there, here), "{there} to {here}");

            let next = |mut end: SocketAddr| {
                end.set_port(end.port() ^ 1);
                end
            };
            assert!(!is_of_this_account(next(there), here) && !is_of_this_account(there, next(here)));
            // The same numbers at the other family of addresses are somebody else's line.
            let other = |mut end: SocketAddr| {
                end.set_ip(if end.is_ipv4() { Ipv6Addr::LOCALHOST.into() } else { Ipv4Addr::LOCALHOST.into() });
                end
            };
            assert!(!is_of_this_account(other(there), other(here)));

            drop(line);
            // Another test may start a program in this very moment, and that has a copy of every line until it is really there.
            let is_over = async {
                while is_of_this_account(there, here) {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            };
            tokio::time::timeout(Duration::from_secs(5), is_over).await.expect("nobody holds it any more");
            drop(ours);
        }
    }

    /// Nobody can come from another account here, so this is looked up in the code.
    #[test]
    fn every_line_to_the_home_door_is_asked_whose_it_is() {
        let served: Vec<&str> = include_str!("lib.rs").lines().filter(|line| line.contains("axum::serve(")).collect();
        assert!(matches!(served[..], [one] if one.contains("home_door(")), "{served:?}");
    }
}
