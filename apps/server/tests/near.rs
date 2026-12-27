//! The way in through the network at home: a door that is only open there, what a device needs in order to believe this Mac, and everything after that as
//! from outside. The program that keeps the door is a stand-in; the real one has its own tests (helpers/tunnel/near).

mod phone;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::http::{Request, StatusCode, header};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::Paths;
use gorynych_core::core::Core;
use gorynych_server::{Door, Server, Wish, router};
use http_body_util::BodyExt;
use hyper_util::rt::TokioIo;
use phone::{Phone, client};
use serde_json::{Value, json};
use tokio::test;
use tower::ServiceExt as _;

struct Desk {
    home: Router,
    near: Router,
    server: Arc<Server>,
    window: String,
    dir: tempfile::TempDir,
}

struct Said {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    text: String,
}

impl Said {
    fn json(&self) -> Value {
        serde_json::from_str(&self.text).unwrap_or_else(|_| panic!("{}: {}", self.status, self.text))
    }

    fn cookie(&self) -> String {
        let cookie = self.headers.get(header::SET_COOKIE).unwrap_or_else(|| panic!("no cookie: {}", self.text));
        cookie.to_str().unwrap().split(';').next().unwrap().to_owned()
    }
}

async fn hear(answer: axum::http::Response<impl BodyExt<Data = Bytes, Error: std::fmt::Debug>>) -> Said {
    let (status, headers) = (answer.status(), answer.headers().clone());
    let bytes = answer.into_body().collect().await.unwrap().to_bytes();
    Said { status, headers, text: String::from_utf8_lossy(&bytes).into_owned() }
}

impl Desk {
    /// A Mac in a network of this name, or in none.
    fn new(network: Option<&str>) -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let server = Server::new(core, 8800, None);
        server.live_in("try");
        let [home, near] = [Door::Home, Door::Near].map(|door| router(server.clone(), door));
        let window = server.window_key().unwrap();
        let desk = Self { home, near, server, window, dir };
        std::fs::create_dir_all(desk.folder()).unwrap();
        if let Some(network) = network {
            desk.carry_to(network);
        }
        desk.server.open_near_again();
        desk
    }

    fn folder(&self) -> std::path::PathBuf {
        self.dir.path().join("data/near")
    }

    fn carry_to(&self, network: &str) {
        std::fs::write(self.folder().join("network"), network).unwrap();
    }

    async fn window(&self, method: &str, path: &str, body: Value) -> Said {
        let request = Request::builder().method(method).uri(path).header("host", "127.0.0.1:8800");
        let request = request.header("user-agent", format!("Mozilla/5.0{}", self.window)).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap();
        hear(self.home.clone().oneshot(request).await.unwrap()).await
    }

    async fn phone(&self, host: &str, cookie: &str, path: &str, body: Value) -> Said {
        let request = Request::post(path).header("host", host).header("origin", format!("https://{host}"));
        let request =
            request.header("cookie", cookie).header("x-gorynych", "1").header("content-type", "application/json");
        hear(self.near.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap()).await
    }

    async fn until(&self, near: &str) -> Value {
        let wait = async {
            loop {
                let now = self.window("GET", "/api/near", json!(null)).await.json();
                if now["near"] == near {
                    return now;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(10), wait).await.unwrap_or_else(|_| panic!("never {near}"))
    }
}

/// Asks at one of the sockets, as the program that keeps the door leads somebody there.
async fn ask(door: &std::path::Path, path: &str, browser: &str) -> Said {
    let line = tokio::net::UnixStream::connect(door).await.unwrap();
    let (mut sender, line) = hyper::client::conn::http1::handshake(TokioIo::new(line)).await.unwrap();
    tokio::spawn(line);
    let request = Request::get(path).header("host", "the-mac.local:8850").header("user-agent", browser);
    hear(sender.send_request(request.body(Body::empty()).unwrap()).await.unwrap()).await
}

const IPHONE: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)";

#[test(flavor = "multi_thread")]
async fn a_phone_in_the_network_at_home_comes_in_with_a_link_and_a_face() {
    let desk = Desk::new(Some("at home"));
    assert_eq!(desk.until("off").await, json!({ "near": "off" }));
    assert_eq!(desk.window("POST", "/api/near", json!({ "on": true })).await.status, StatusCode::OK);
    let open = desk.until("open").await;
    let address = open["address"].as_str().unwrap().to_owned();
    let host = address.strip_prefix("https://").unwrap().to_owned();
    let name = host.split(':').next().unwrap().to_owned();
    assert!(name.ends_with(".local"), "{address}");
    assert_eq!(open["steps"], format!("http://{host}"));
    assert_eq!(open["mark"].as_str().unwrap().len(), 9);

    let link = desk.window("POST", "/api/devices/link?near=true", json!(null)).await.json();
    let (at, code) = link["url"].as_str().unwrap().split_once("/connect#").unwrap();
    assert_eq!(at, address);
    let stranger = desk.phone(&host, "", "/api/face", json!({})).await.json();
    assert_eq!(stranger["host"], name);
    let cookie = desk.phone(&host, "", "/api/pair", json!({ "code": code, "name": "iPhone" })).await.cookie();
    assert!(cookie.starts_with("__Host-"), "it is sealed, and stays at this address: {cookie}");
    let asked = desk.phone(&host, &cookie, "/api/face/new", json!({})).await.json();
    let phone = Phone::new(1);
    let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), &address);
    let key = json!({ "client": BASE64.encode(words), "attestation": BASE64.encode(phone.attestation(&name)) });
    assert_eq!(desk.phone(&host, &cookie, "/api/face/new/done", key).await.status, StatusCode::OK);
    let state = Request::get("/api/state").header("host", &host).header("cookie", &cookie).body(Body::empty()).unwrap();
    let state = hear(desk.near.clone().oneshot(state).await.unwrap()).await;
    assert_eq!(state.status, StatusCode::OK, "{}", state.text);
    assert!(state.headers.get(header::STRICT_TRANSPORT_SECURITY).is_none(), "the same port also shows the steps");
    assert!(desk.until("open").await["came"].is_string(), "the page on the Mac hears that a device believes it");

    // Its page on the Home Screen knows nothing of what the browser knew. There the face alone is enough.
    let asked = desk.phone(&host, "", "/api/face", json!({})).await.json();
    let words = client("webauthn.get", asked["challenge"].as_str().unwrap(), &address);
    let (data, signature) = phone.sign(&words, &name);
    let face = json!({ "id": BASE64.encode(&phone.id), "client": BASE64.encode(&words), "data": BASE64.encode(data),
        "signature": BASE64.encode(signature), "name": "iPhone, приложение" });
    let shown = desk.phone(&host, "", "/api/face/done", face).await;
    assert!(shown.status == StatusCode::OK && shown.cookie().starts_with("__Host-"), "{}", shown.text);

    // Whatever is only for the Mac itself is not for a phone, however near it is.
    for (method, path) in [("POST", "/api/near"), ("DELETE", "/api/near"), ("POST", "/api/near/here")] {
        let request = Request::builder().method(method).uri(path).header("host", &host).header("origin", &address);
        let request =
            request.header("cookie", &cookie).header("x-gorynych", "1").header("content-type", "application/json");
        let said =
            hear(desk.near.clone().oneshot(request.body(Body::from(r#"{"on":false}"#)).unwrap()).await.unwrap()).await;
        assert!(said.status.is_client_error(), "{method} {path}: {}", said.status);
    }
    // And another name that somebody has pointed at this Mac leads nowhere.
    let foreign = desk.phone("evil.example", &cookie, "/api/face", json!({})).await;
    assert_eq!(foreign.status, StatusCode::MISDIRECTED_REQUEST);
}

#[test(flavor = "multi_thread")]
async fn in_another_network_the_door_is_closed_until_the_person_says_that_this_is_a_home() {
    let desk = Desk::new(Some("at home"));
    desk.server.open_near().unwrap();
    desk.until("open").await;
    desk.carry_to("in a café");
    let away = desk.until("elsewhere").await;
    assert_eq!(away, json!({ "near": "elsewhere" }), "nothing is shown that leads nowhere");
    let refused = desk.window("POST", "/api/devices/link?near=true", json!(null)).await;
    assert_eq!(refused.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", refused.text);
    assert_eq!(desk.window("POST", "/api/near/here", json!(null)).await.status, StatusCode::OK);
    desk.until("open").await;

    // It is as it was after a new start, and switched off it stays off.
    desk.window("POST", "/api/near", json!({ "on": false })).await;
    desk.until("off").await;
    desk.server.open_near_again();
    assert_eq!(desk.window("GET", "/api/near", json!(null)).await.json()["near"], "off");
    // With the other end all devices have to believe it anew.
    assert!(desk.folder().join("root.pem").exists());
    assert_eq!(desk.window("DELETE", "/api/near", json!(null)).await.status, StatusCode::OK);
    assert!(!desk.folder().exists());
}

#[test(flavor = "multi_thread")]
async fn whoever_comes_without_a_seal_is_only_shown_how_to_believe_this_mac() {
    let desk = Desk::new(Some("at home"));
    let app = desk.shown_by_the_app();
    desk.server.open_near().unwrap();
    let open = desk.until("open").await;
    let steps = desk.folder().join("steps");
    let page = ask(&steps, "/", IPHONE).await;
    assert_eq!(page.status, StatusCode::OK);
    for words in ["Скачай профиль", "Доверие сертификатам", open["mark"].as_str().unwrap()]
    {
        assert!(page.text.contains(words), "{words}");
    }
    let rules = page.headers[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
    assert!(rules.starts_with("default-src 'none'") && rules.contains(open["address"].as_str().unwrap()), "{rules}");
    let profile = ask(&steps, "/Gorynych.mobileconfig", IPHONE).await;
    assert_eq!(profile.headers[header::CONTENT_TYPE], "application/x-apple-aspen-config");
    assert!(profile.text.contains("com.apple.security.root"));
    let certificate = ask(&steps, "/gorynych.crt", "Mozilla/5.0 (Linux; Android 16)").await;
    assert_eq!(certificate.headers[header::CONTENT_TYPE], "application/x-x509-ca-cert");
    // Nothing else is there, whatever somebody asks for.
    for path in ["/api/state", "/api/hello", "/state", "/root.key", "/connect"] {
        let said = ask(&steps, path, IPHONE).await;
        assert_eq!(
            (said.status, said.headers[header::LOCATION].to_str().unwrap()),
            (StatusCode::TEMPORARY_REDIRECT, "/"),
            "{path}"
        );
    }
    // The way through AirDrop, for a device nearby.
    assert_eq!(desk.window("POST", "/api/near/airdrop", json!(null)).await.status, StatusCode::OK);
    let given = app.lock().unwrap().pop().unwrap();
    assert!(std::fs::read_to_string(given).unwrap().contains("com.apple.security.root"));
}

impl Desk {
    fn shown_by_the_app(&self) -> Arc<std::sync::Mutex<Vec<std::path::PathBuf>>> {
        let shown = Arc::new(std::sync::Mutex::new(Vec::new()));
        let done = shown.clone();
        self.server.belongs_to(Box::new(move |wish| {
            if let Wish::AirDrop(file) = wish {
                done.lock().unwrap().push(file);
            }
        }));
        shown
    }
}
