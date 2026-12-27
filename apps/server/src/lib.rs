//! The service: the page, its requests, and the guard before them.

mod api;
mod before;
mod believe;
mod book;
mod changes;
pub mod companion;
mod copies;
mod entrance;
mod face;
mod files;
mod folders;
mod guard;
mod journal;
mod knocks;
mod library;
mod mac;
mod marks;
mod misses;
mod near;
pub mod news;
mod outside;
mod page;
mod papers;
mod passing;
mod password;
mod pauses;
mod plain;
mod power;
mod profile;
pub mod push;
mod sent;
pub mod sites;
mod somebody;
mod stream;
mod there;
mod trust;
mod visits;
mod way;
mod whose;

use std::net::{Ipv4Addr, Ipv6Addr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use anyhow::{Context as _, Result};
use axum::middleware::{from_fn, from_fn_with_state};
use axum::{Extension, Router};
use gorynych_core::{Core, Hold, Paths};
use gorynych_core::{say, word};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, oneshot};

pub use book::Pace;
pub use guard::new_link;
pub use outside::Outside;
pub use password::Cost;
pub use there::{Everything, is_there};
pub use whose::home_door;

/// The name of this Mac for the window of the app and for a Gorynych of another account. Browsers come in below it (`Server::home`): they send
/// a cookie to every port of a name, so under plain `localhost` any other server on this Mac would be given the key.
pub const NAME: &str = "gorynych.localhost";
/// Under this the store keeps where browsers come in at the moment.
const HOME: &str = "the address at home";

/// The port that a person can remember.
pub const USUAL_PORT: u16 = 8800;

/// Where a request has come in. The listener knows it, and nothing that a visitor writes can change it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Door {
    /// The port that only this Mac can reach.
    Home,
    /// The connection that the Mac will keep open to the outside. Here a face is needed as well.
    Outside,
    /// The network at home (`near.rs`). Whoever comes from there holds another device in the hand, and has to show a face as well.
    Near,
}

impl Door {
    pub fn is_far(self) -> bool {
        self != Self::Home
    }
}

pub struct Server {
    pub core: Arc<Core>,
    port: u16,
    /// Where browsers of this Mac come in: `4f2a9c1b.gorynych.localhost`. While the app is closed a program of somebody else may take its
    /// port, and what that leaves behind in a browser (a worker that answers for us) stays with the name. So the app has another one after
    /// each start, and a browser is let in anew, by one press in its menu.
    street: OnceLock<String>,
    /// The public address, as soon as there is one.
    place: RwLock<Option<Arc<face::Place>>>,
    way: outside::Way,
    /// The same in the network at home.
    near: near::Way,
    questions: guard::Questions,
    /// Sites of this Mac that somebody looks at from outside.
    pub sites: sites::Sites,
    /// Other Macs that are in at this moment.
    guests: mac::Guests,
    /// People at the computer of somebody else, for an hour.
    visits: visits::Visits,
    /// The password, and whoever knocks with it.
    pub entrance: entrance::Entrance,
    /// Those where this one comes in.
    others: there::Others,
    /// The key of the window of the app, as a hash.
    window: OnceLock<String>,
    /// Devices that have just been disconnected. Their open streams end.
    cut: broadcast::Sender<String>,
    app: OnceLock<App>,
    update: Mutex<Option<Update>>,
    news: broadcast::Sender<News>,
    somebody: somebody::Somebody,
    /// What has become of the pushes lies in a file, and whoever changes it does so alone.
    sent: Mutex<()>,
}

/// What happens to the service itself and not to a chat. Open pages hear it with everything else.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum News {
    Outside {
        outside: Outside,
    },
    /// The same of the way through the network at home.
    Near {
        near: near::NearNow,
    },
    /// One more device, or one less, or its key: ask again.
    Devices,
    /// The password, the codes, or whether the door rests: ask again.
    Entrance,
    /// Somebody outside has said the password, and waits for a yes. Without one: nobody waits any more.
    Knock {
        knock: Option<knocks::Asked>,
    },
    /// Whether the Mac runs on its battery. Only whoever comes from outside is told.
    Power {
        battery: bool,
    },
    Update {
        update: Update,
    },
    /// Something is worth telling the person (`news.rs`), and this is what it is heard as. A page that is open makes the sound.
    #[serde(rename_all = "camelCase")]
    Rings {
        chat_id: String,
        sound: news::Sound,
    },
}

/// A newer version of the app, found on this Mac. Without a problem it is ready to take the place of the running one.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Update {
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

/// What only the app can do. The page may ask for it in a window of the app: elsewhere nobody would see it.
pub enum Wish {
    /// The window of macOS for choosing a folder.
    Folder(oneshot::Sender<Option<PathBuf>>),
    /// Shows a folder or a file in the Finder.
    Reveal(PathBuf),
    /// Opens a note, or a file that a chat speaks of, in the program that it belongs to.
    Open(PathBuf),
    /// How the app is set up in macOS, after the change, if there is one.
    Facts {
        at_login: Option<bool>,
        tell: oneshot::Sender<Result<Facts>>,
    },
    /// Closes the app and opens the newer version of it.
    Renew,
    /// Closes the app and opens it again.
    Restart,
    /// Opens the settings of macOS where it is allowed to use the microphone.
    Microphone,
    /// The page in the window that is in front goes to the printer, by way of the window of macOS for that.
    Print,
    /// Hands a file to a device nearby, by way of the window of macOS for that.
    AirDrop(PathBuf),
    /// Asks for a finger or the password of the Mac, in a window of macOS. `why` goes on after "Gorynych wants to".
    Owner {
        why: String,
        tell: oneshot::Sender<bool>,
    },
    /// Something about the door that the person has to know, whatever lies in front (`entrance.rs`).
    Tell(news::News),
    /// It is over. By its name.
    TakeBack(String),
    Slate(SlateWish),
}

/// What is wanted on the slate that the companion on the desktop holds out (web/src/slate).
#[derive(Clone, PartialEq, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SlateWish {
    Close,
    /// The window of the app.
    App,
    /// A chat in that window.
    Chat(String),
    /// Something was said in this chat, and the slate has done its work.
    Begun(String),
}

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Facts {
    /// It opens when the person signs in to the Mac.
    pub at_login: bool,
    /// macOS shows its notices. Missing while the person has not been asked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notices: Option<bool>,
    /// The keys that open the slate of the companion are ours. `false`: another program has them. Missing while nobody wants them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keys: Option<bool>,
    /// The companion on the desktop has stepped aside, because somebody else sees the screen as well.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aside: Option<bool>,
}

pub type App = Box<dyn Fn(Wish) + Send + Sync>;

impl Server {
    pub fn new(core: Arc<Core>, port: u16, address: Option<&str>) -> Arc<Self> {
        let place = RwLock::new(address.and_then(face::Place::of).map(Arc::new));
        Arc::new(Self {
            core,
            port,
            street: OnceLock::new(),
            place,
            way: Default::default(),
            near: Default::default(),
            questions: Default::default(),
            sites: Default::default(),
            guests: Default::default(),
            visits: Default::default(),
            entrance: Default::default(),
            others: Default::default(),
            window: OnceLock::new(),
            cut: broadcast::channel(16).0,
            app: OnceLock::new(),
            update: Mutex::new(None),
            news: broadcast::channel(64).0,
            somebody: Default::default(),
            sent: Default::default(),
        })
    }

    /// A name that is known before. Nobody has asked for it yet.
    pub fn live_in(&self, street: &str) {
        assert!(self.street.set(street.to_owned()).is_ok(), "it has a name already");
    }

    fn move_in(&self, is_the_app: bool) -> Result<()> {
        if is_the_app {
            // Their names lead nowhere any more.
            self.core.forget_browsers_of_this_mac()?;
        } else if let Some(street) = self.core.own(HOME)?.as_deref().and_then(street_of) {
            self.live_in(street);
        }
        self.core.keep_own(HOME, self.home().as_bytes())
    }

    fn street(&self) -> &str {
        self.street.get_or_init(|| guard::secret()[..8].to_owned())
    }

    /// `host`: as a browser writes it, with the port.
    fn is_home(&self, host: &str) -> bool {
        self.home().strip_prefix("http://") == Some(host)
    }

    /// Where a browser on this Mac opens the page.
    pub fn home(&self) -> String {
        format!("http://{}.{NAME}:{}", self.street(), self.port)
    }

    fn keep_sent(&self, sent: sent::Sent) {
        let _alone = self.sent.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut known = sent::read(self.core.data());
        sent::add(&mut known, sent);
        sent::write(self.core.data(), &known);
    }

    fn last_sent(&self, device: &str) -> Option<sent::Sent> {
        sent::last(&sent::read(self.core.data()), device)
    }

    /// The service is a part of an app with windows of its own.
    pub fn belongs_to(&self, app: App) {
        let _ = self.app.set(app);
    }

    /// The app has found a newer version of itself.
    pub fn tell_update(&self, update: Update) {
        *self.update.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(update.clone());
        self.tell(News::Update { update });
    }

    fn update(&self) -> Option<Update> {
        self.update.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }

    fn place(&self) -> Option<Arc<face::Place>> {
        self.place.read().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }

    /// The address at which this door is known to a browser. At home there are several (`Self::home`).
    fn place_at(&self, door: Door) -> Option<Arc<face::Place>> {
        match door {
            Door::Home => None,
            Door::Outside => self.place(),
            Door::Near => self.near_place(),
        }
    }

    /// Where a new device opens the page.
    pub fn address(&self) -> String {
        let place = self.place().filter(|_| self.is_reached());
        place.map_or_else(|| self.home(), |place| place.origin.clone())
    }

    /// A device, or another Mac, is let in no more. Its open streams end.
    fn disconnect(&self, device: &str) -> Result<()> {
        // The browser of a phone and its page on the Home Screen are two devices with one key, and go together.
        let mut gone = self.core.remove_device(device)?;
        if gone.is_empty() {
            // A guest is on no list of the store.
            gone.push(device.to_owned());
        }
        for gone in gone {
            self.guests.put_out(&gone);
            for guest in self.visits.put_out(&gone) {
                self.entrance.knocks.forget(&guest);
                let _ = self.cut.send(guest);
            }
            self.entrance.knocks.forget(&gone);
            let _ = self.cut.send(gone);
        }
        self.tell(News::Devices);
        Ok(())
    }

    fn tell(&self, news: News) {
        let _ = self.news.send(news);
    }

    /// The end of the app. Every program saves what it is saving, and whoever is inside from far away hears of it.
    pub async fn close(&self) {
        tokio::join!(self.core.close(), self.leave_outside(), self.leave_near());
    }
}

/// For the window of the app, which does not need a name of its own: it is known by its key.
pub fn home_address(port: u16) -> String {
    format!("http://{NAME}:{port}")
}

pub fn router(server: Arc<Server>, door: Door) -> Router {
    let guarded = api::routes()
        // Inside of all the others: only for whoever was let in does anything go on without them.
        .route_layer(from_fn(api::to_its_end))
        .route_layer(from_fn(journal::listen))
        .route_layer(from_fn_with_state(server.clone(), there::pass_on))
        .route_layer(from_fn_with_state(server.clone(), guard::connected));
    let open = api::open_routes();
    Router::new()
        .nest("/api", guarded.merge(open).fallback(api::nothing_here))
        .merge(plain::routes())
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

/// `4f2a9c1b` of `http://4f2a9c1b.gorynych.localhost:8800`.
fn street_of(home: &[u8]) -> Option<&str> {
    let (street, _) = std::str::from_utf8(home).ok()?.strip_prefix("http://")?.split_once('.')?;
    Some(street)
}

/// Where the service that runs lets a browser in, for the command line. An app that has found its usual port taken is at another one.
pub fn home_of(paths: &Paths) -> Result<String> {
    let home = paths.own(HOME)?.and_then(|kept| String::from_utf8(kept).ok());
    home.context(word!("Сначала запусти службу: gorynych serve", "Start the service first: gorynych serve"))
}

impl Service {
    /// Only programs of this account on this Mac get in. Other devices will come through a connection that the Mac opens itself.
    /// `is_the_app`: there is a menu that leads a browser in. Without one the name stays, or the page would be lost with every start.
    pub async fn start(paths: &Paths, home: Home, is_the_app: bool) -> Result<Self> {
        gorynych_core::program::allow_more_files();
        let hold = paths.hold()?;
        let port = home.port;
        let core = Core::open(paths)?;
        core.watch_the_vpn()?;
        core.watch_accounts();
        core.watch_terminals();
        core.bring_new_ones();
        core.watch_skills();
        core.keep_tidy();
        core.keep_copies();
        core.follow_the_clock();
        core.learn_by_the_clock();
        let server = Server::new(core, port, None);
        server.move_in(is_the_app)?;
        server.open_outside_again();
        server.open_near_again();
        server.meet_again()?;
        push::follow(&server, push::Pace::default())?;
        for listener in home.listeners {
            tokio::spawn(axum::serve(listener, home_door(server.clone(), whose::is_of_this_account)).into_future());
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
        let taken = || say!("Порт {port} занят другой программой", "Port {port} is taken by another program");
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

    /// The usual port, or one right after it: another account of this Mac may have an app of its own there. They stay close
    /// together, so that one finds the other (`there.rs`).
    pub async fn usual() -> Result<Self> {
        for port in there::PORTS {
            if let Ok(home) = Self::at(port).await {
                return Ok(home);
            }
        }
        Self::anywhere().await
    }

    /// Any port that is free.
    pub async fn anywhere() -> Result<Self> {
        for _ in 0..20 {
            if let Ok(home) = Self::at(0).await {
                return Ok(home);
            }
        }
        anyhow::bail!(word!("Не нашлось свободного порта", "No free port was found"))
    }
}
