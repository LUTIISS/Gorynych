//! The service: the page, its requests, and the guard before them.

mod api;
mod face;
mod folders;
mod guard;
mod page;
mod stream;

use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::{Arc, OnceLock};

use anyhow::{Context as _, Result};
use axum::middleware::from_fn_with_state;
use axum::{Extension, Router};
use shtab_core::{Core, Hold, Paths};
use tokio::net::TcpListener;
use tokio::sync::broadcast;

pub use guard::new_link;

/// Where browsers on this Mac open the page. They send a cookie to every port of a name, so under plain `localhost` any
/// other server on this Mac would be given the key. This name is ours alone, and it leads to this Mac as well.
pub const NAME: &str = "shtab.localhost";

/// The port that a person can remember.
pub const USUAL_PORT: u16 = 8800;

/// Where a request has come in. The listener knows it, and nothing that a visitor writes can change it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Door {
    /// The port that only this Mac can reach.
    Home,
    /// The connection that the Mac will keep open to the outside. Here a face is needed as well.
    Outside,
}

pub struct Server {
    pub core: Arc<Core>,
    port: u16,
    /// The public address.
    place: Option<face::Place>,
    questions: guard::Questions,
    /// The key of the window of the app, as a hash.
    window: OnceLock<String>,
    /// Devices that have just been disconnected. Their open streams end.
    cut: broadcast::Sender<String>,
}

impl Server {
    pub fn new(core: Arc<Core>, port: u16, address: Option<&str>) -> Arc<Self> {
        let place = address.and_then(face::Place::of);
        Arc::new(Self {
            core,
            port,
            place,
            questions: Default::default(),
            window: OnceLock::new(),
            cut: broadcast::channel(16).0,
        })
    }

    /// Where a new device opens the page.
    pub fn address(&self) -> String {
        self.place.as_ref().map_or_else(|| home_address(self.port), |place| place.origin.clone())
    }
}

pub fn home_address(port: u16) -> String {
    format!("http://{NAME}:{port}")
}

pub fn router(server: Arc<Server>, door: Door) -> Router {
    let guarded = api::routes().route_layer(from_fn_with_state(server.clone(), guard::connected));
    let open = api::open_routes();
    Router::new()
        .nest("/api", guarded.merge(open).fallback(api::nothing_here))
        .fallback(page::page)
        .layer(from_fn_with_state(server.clone(), guard::from_our_page))
        .layer(Extension(door))
        .with_state(server)
}

/// The service at work.
pub struct Service {
    pub server: Arc<Server>,
    pub port: u16,
    _hold: Hold,
}

impl Service {
    /// Only this Mac can reach it. Other devices will come through a connection that the Mac opens itself.
    pub async fn start(paths: &Paths, home: Home) -> Result<Self> {
        let hold = paths.hold()?;
        let port = home.port;
        let core = Core::open(paths)?;
        core.watch_accounts();
        let server = Server::new(core, port, None);
        for listener in home.listeners {
            tokio::spawn(axum::serve(listener, router(server.clone(), Door::Home)).into_future());
        }
        Ok(Self { server, port, _hold: hold })
    }
}

/// The port on both of the addresses that `localhost` means. If only one of them were ours, a program of somebody else
/// could wait at the other, and browsers try that one first.
pub struct Home {
    listeners: Vec<TcpListener>,
    pub port: u16,
}

impl Home {
    pub async fn at(port: u16) -> Result<Self> {
        let taken = || format!("Порт {port} занят другой программой");
        let first = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await.with_context(taken)?;
        let port = first.local_addr()?.port();
        let mut listeners = vec![first];
        match TcpListener::bind((Ipv6Addr::LOCALHOST, port)).await {
            Ok(second) => listeners.push(second),
            Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => return Err(error).with_context(taken),
            // A Mac without that kind of address at all.
            Err(_) => {}
        }
        Ok(Self { listeners, port })
    }

    /// Any port that is free.
    pub async fn anywhere() -> Result<Self> {
        for _ in 0..20 {
            if let Ok(home) = Self::at(0).await {
                return Ok(home);
            }
        }
        anyhow::bail!("Не нашлось свободного порта")
    }
}
