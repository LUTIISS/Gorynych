//! The service: the page, its requests, and the guard before them.

mod api;
mod face;
mod folders;
mod guard;
mod page;
mod stream;

use std::net::Ipv4Addr;
use std::sync::{Arc, OnceLock};

use anyhow::{Context as _, Result};
use axum::Router;
use axum::middleware::from_fn_with_state;
use shtab_core::{Core, Hold, Paths};
use tokio::net::TcpListener;
use tokio::sync::broadcast;

pub use guard::new_link;

pub struct Server {
    pub core: Arc<Core>,
    /// Hosts a request may name. Any other is a foreign page that has pointed its own name at this Mac.
    pub hosts: Vec<String>,
    /// Where other devices reach the service. From there a face is needed as well.
    pub place: Option<face::Place>,
    pub questions: guard::Questions,
    /// The key of the window of the app, as a hash.
    window: OnceLock<String>,
    /// Devices that have just been disconnected. Their open streams end.
    pub cut: broadcast::Sender<String>,
}

impl Server {
    pub fn new(core: Arc<Core>, port: u16, address: Option<String>) -> Arc<Self> {
        let mut hosts = vec![format!("localhost:{port}"), format!("127.0.0.1:{port}"), format!("[::1]:{port}")];
        let place = address.and_then(|address| {
            let origin = address.trim_end_matches('/').to_owned();
            let host = origin.strip_prefix("https://")?.to_owned();
            Some(face::Place { origin, host })
        });
        hosts.extend(place.as_ref().map(|place| place.host.clone()));
        Arc::new(Self {
            core,
            hosts,
            place,
            questions: Default::default(),
            window: OnceLock::new(),
            cut: broadcast::channel(16).0,
        })
    }
}

/// The port that a person can remember.
pub const USUAL_PORT: u16 = 8800;

/// The service at work.
pub struct Service {
    pub core: Arc<Core>,
    pub server: Arc<Server>,
    pub port: u16,
    _hold: Hold,
}

impl Service {
    /// Only this Mac can reach the port. Other devices come through a connection that the Mac opens itself.
    pub async fn start(paths: &Paths, listener: TcpListener, address: Option<String>) -> Result<Self> {
        let hold = paths.hold()?;
        let port = listener.local_addr()?.port();
        let core = Core::open(paths)?;
        core.watch_accounts();
        let server = Server::new(core.clone(), port, address);
        tokio::spawn(axum::serve(listener, router(server.clone())).into_future());
        Ok(Self { core, server, port, _hold: hold })
    }
}

pub async fn listen(port: u16) -> Result<TcpListener> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await;
    listener.with_context(|| format!("Порт {port} занят другой программой"))
}

pub fn router(server: Arc<Server>) -> Router {
    let guarded = api::routes().route_layer(from_fn_with_state(server.clone(), guard::connected));
    let open = api::open_routes();
    Router::new()
        .nest("/api", guarded.merge(open).fallback(api::nothing_here))
        .fallback(page::page)
        .layer(from_fn_with_state(server.clone(), guard::from_our_page))
        .with_state(server)
}
