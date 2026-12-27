//! News for a phone with a closed page, and a service of its browser that only pretends.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes128Gcm, KeyInit as _};
use axum::body::{Body, Bytes};
use axum::extract::State;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::routing::post;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::model::{self, Chat, MemberState, Mode, NewMember, Push};
use gorynych_core::{Core, Paths, log};
use gorynych_server::news::{Watch, Word};
use gorynych_server::{Door, Server, new_link, push, router};
use hmac::{Hmac, Mac as _};
use p256::elliptic_curve::sec1::ToSec1Point as _;
use p256::{PublicKey, SecretKey, ecdh};
use serde_json::{Value, json};
use sha2::Sha256;
use tokio::io::AsyncReadExt as _;
use tokio::test;
use tower::util::ServiceExt as _;

const SECRET: [u8; 16] = [5; 16];

/// The service of the browser, and the phone behind it.
struct Phone {
    key: SecretKey,
    address: String,
    came: Arc<Mutex<Vec<(HeaderMap, Bytes)>>>,
    answers: Arc<Mutex<(StatusCode, String)>>,
}

type Kept = State<(Arc<Mutex<Vec<(HeaderMap, Bytes)>>>, Arc<Mutex<(StatusCode, String)>>)>;

impl Phone {
    async fn new() -> Self {
        let (came, answers) = (Arc::default(), Arc::new(Mutex::new((StatusCode::CREATED, String::new()))));
        async fn take(State((came, answers)): Kept, headers: HeaderMap, body: Bytes) -> (StatusCode, String) {
            came.lock().unwrap().push((headers, body));
            answers.lock().unwrap().clone()
        }
        let service =
            axum::Router::new().route("/{*path}", post(take)).with_state((Arc::clone(&came), Arc::clone(&answers)));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}/phone/1", listener.local_addr().unwrap());
        tokio::spawn(axum::serve(listener, service).into_future());
        Self { key: SecretKey::from_slice(&[3; 32]).unwrap(), address, came, answers }
    }

    fn open_key(&self) -> Vec<u8> {
        self.key.public_key().to_sec1_point(false).as_bytes().to_vec()
    }

    /// Waits for the next one and opens it as the browser does.
    async fn next(&self) -> (HeaderMap, Value) {
        for _ in 0..500 {
            let first = {
                let mut came = self.came.lock().unwrap();
                if came.is_empty() { None } else { Some(came.remove(0)) }
            };
            if let Some((headers, body)) = first {
                return (headers, self.unseal(&body));
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("nothing has come");
    }

    /// Written apart from the way it is sealed, from the side of the browser.
    fn unseal(&self, body: &[u8]) -> Value {
        let hash = |key: &[u8], said: &[u8]| -> Vec<u8> {
            let mut hmac = <Hmac<Sha256> as hmac::Mac>::new_from_slice(key).unwrap();
            hmac.update(said);
            hmac.finalize().into_bytes().to_vec()
        };
        let (salt, theirs, sealed) = (&body[..16], &body[21..86], &body[86..]);
        assert_eq!(body[20], 65);
        let shared =
            ecdh::diffie_hellman(self.key.to_nonzero_scalar(), PublicKey::from_sec1_bytes(theirs).unwrap().as_affine());
        let info = [b"WebPush: info\0", &self.open_key()[..], theirs, &[1]].concat();
        let first = hash(&hash(&SECRET, shared.raw_secret_bytes()), &info);
        let main = hash(salt, &first);
        let key = hash(&main, b"Content-Encoding: aes128gcm\0\x01");
        let nonce = hash(&main, b"Content-Encoding: nonce\0\x01");
        let cipher = Aes128Gcm::new_from_slice(&key[..16]).unwrap();
        let mut plain = cipher.decrypt(nonce[..12].into(), sealed).unwrap();
        assert_eq!(plain.pop(), Some(2));
        serde_json::from_slice(&plain).unwrap()
    }
}

/// Nobody waits for minutes in a test.
fn pace(patience: Duration) -> push::Pace {
    push::Pace { patience, again: [Duration::from_millis(100); 3] }
}

struct Desk {
    core: Arc<Core>,
    server: Arc<Server>,
    project: String,
    _dir: tempfile::TempDir,
}

impl Desk {
    fn new() -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Проект");
        std::fs::create_dir(&folder).unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        let server = Server::new(core.clone(), 8800, Some("https://hq.example.com"));
        Self { core, server, project, _dir: dir }
    }

    fn give(&self, phone: &Phone) {
        let (key, secret) = (BASE64.encode(phone.open_key()), BASE64.encode(SECRET));
        let to = push::read(phone.address.clone(), &key, &secret).unwrap();
        self.core.set_push("phone", Some(&to)).unwrap();
    }

    fn ask(&self, text: &str) -> String {
        let member =
            NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Ask, role: None };
        self.core.create_chat(&self.project, &[member], Some(text)).unwrap().id
    }
}

#[test(flavor = "multi_thread")]
async fn a_closed_page_hears_that_somebody_waits_and_that_it_is_done() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    push::follow(&desk.server, pace(Duration::from_millis(30))).unwrap();
    let chat = desk.ask("команда");
    let (headers, asked) = phone.next().await;
    assert_eq!(headers["content-encoding"], "aes128gcm");
    assert_eq!(headers["urgency"], "high");
    assert!(headers["authorization"].to_str().unwrap().contains(&push::public_key(&desk.server).unwrap()));
    assert!(headers["topic"].len() <= 32);
    let body = "Claude просит разрешения\nrm -rf dist";
    // An iPhone reads this without the page, and shows nothing at all if a part of it has another shape.
    assert_eq!((&asked["web_push"], &asked["app_badge"]), (&json!(8030), &json!(1)));
    let notice = &asked["notification"];
    let name = notice["tag"].as_str().unwrap().to_owned();
    assert_eq!(
        notice,
        &json!({ "title": "команда", "body": body, "tag": name, "lang": "ru", "silent": false,
            "data": { "chat": chat, "page": format!("/chat/{chat}") }, "app_badge": "1",
            "navigate": format!("https://hq.example.com/chat/{chat}") })
    );
    let ask = name.strip_prefix("ask:").unwrap();
    desk.core.answer(ask, true, None, Default::default()).unwrap();
    let (headers, done) = phone.next().await;
    let done = &done["notification"];
    // Anything less than high may wait until somebody takes the phone into the hand.
    assert_eq!((&headers["urgency"], &done["tag"]), (&"high".parse().unwrap(), &json!(format!("done:{chat}"))));
    assert_eq!(done["body"], "Claude закончил\nОтвет был: да");
}

/// Conversations from a terminal come by the hundred, or twenty agents write, and whoever tells the person falls behind. What happens meanwhile is told
/// all the same, a question that waits above all, and what is settled is taken back. Nothing is told that was told before, or that the person has seen to.
#[test(flavor = "multi_thread")]
async fn what_is_news_while_too_much_happens_at_once_is_told_and_only_once() {
    let desk = Desk::new();
    let patience = Duration::from_secs(20);
    let (first, mut all) = desk.server.everything().unwrap();
    let mut watch = Watch::default();
    first.iter().for_each(|push| _ = watch.hear(push));
    let mut hear = async |is_enough: &dyn Fn(&Push, usize) -> bool| {
        let (mut told, mut taken) = (Vec::new(), Vec::new());
        loop {
            let push = tokio::time::timeout(patience, all.recv()).await.expect("nothing comes any more");
            let push = push.expect("something was missed");
            for word in watch.hear(&push) {
                match word {
                    Word::Tell(news) => told.push((news.chat, news.text)),
                    Word::Take(name) => taken.push(name),
                    _ => {}
                }
            }
            if is_enough(&push, told.len()) {
                told.sort();
                return (told, taken);
            }
        }
    };
    let sorted = |mut news: Vec<(&String, &str)>| {
        news.sort();
        news.into_iter().map(|(chat, text)| (chat.clone(), text.to_owned())).collect::<Vec<_>>()
    };
    let until = async |chat: &String, is_so: &dyn Fn(&Chat) -> bool| {
        let comes = async {
            while !is_so(&desk.core.chat(chat).unwrap()) {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::time::timeout(patience, comes).await.unwrap();
    };
    let is_over = |chat: &Chat| chat.outcome.is_some();
    let waits = |chat: &Chat| chat.members[0].state == MemberState::Waiting;
    let says_yes = |chat: &String| {
        let events = desk.core.events(chat, None, 50).unwrap().0;
        let asked = events
            .into_iter()
            .find_map(|event| if let model::Body::Ask { id, .. } = event.body { Some(id) } else { None });
        desk.core.answer(asked.as_deref().unwrap(), true, None, Default::default()).unwrap();
        format!("ask:{}", asked.unwrap())
    };
    let (goes_on, gone) = (desk.ask("команда"), desk.ask("который раз"));
    assert_eq!(hear(&|_, told| told == 2).await.0, sorted(vec![(&goes_on, "rm -rf dist"), (&gone, "раз 1")]));
    // From here on nobody listens.
    let (ends, read, asks) = (desk.ask("который раз"), desk.ask("который раз"), desk.ask("команда"));
    until(&read, &is_over).await;
    desk.core.saw(&read, desk.core.events(&read, None, 1).unwrap().0[0].seq).unwrap();
    until(&asks, &waits).await;
    says_yes(&asks);
    until(&asks, &is_over).await;
    desk.core.say(&asks, "команда", &[desk.core.chat(&asks).unwrap().members[0].id.clone()]).unwrap();
    until(&asks, &waits).await;
    let settled = says_yes(&goes_on);
    until(&goes_on, &is_over).await;
    until(&ends, &is_over).await;
    let thrown = model::ChatChange { deleted: Some(true), ..Default::default() };
    desk.core.change_chat(&gone, &thrown).unwrap();
    desk.core.erase_chat(&gone).unwrap();
    desk.core.set(json!({ "theme": "night" }).as_object().unwrap()).unwrap();
    // More than is kept for anybody.
    (0..9000).for_each(|_| desk.core.set(&serde_json::Map::new()).unwrap());
    let has = |push: &Push, name| matches!(push, Push::Settings { settings, .. } if settings.contains_key(name));
    let (told, taken) = hear(&|push, _| has(push, "theme")).await;
    assert_eq!(told, sorted(vec![(&ends, "раз 1"), (&goes_on, "Ответ был: да"), (&asks, "rm -rf dist")]));
    assert!(taken.contains(&settled) && taken.contains(&format!("done:{gone}")), "{taken:?}");
    desk.core.set(json!({ "end": true }).as_object().unwrap()).unwrap();
    assert!(hear(&|push, _| has(push, "end")).await.0.is_empty(), "nothing of it is told again");
}

/// Whoever wants to hear nothing of agents has not meant the lock of the door.
#[test(flavor = "multi_thread")]
async fn whoever_comes_in_is_told_on_the_phones_that_are_there_and_leaves_the_number_on_the_icon_alone() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    let quiet = json!({ "notices": "none", "soundAsks": false });
    desk.core.set(quiet.as_object().unwrap()).unwrap();
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    let keep = |code: &str, ends| desk.core.add_link(code, ends, None);
    let (url, _) = new_link(&desk.server.home(), keep).unwrap();
    let pair = json!({ "code": url.split_once('#').unwrap().1, "name": "Safari" });
    let request = Request::post("/api/pair")
        .header("host", desk.server.home().trim_start_matches("http://"))
        .header("x-gorynych", "1");
    let request = request.header("content-type", "application/json").body(Body::from(pair.to_string())).unwrap();
    let said = router(desk.server.clone(), Door::Home).oneshot(request).await.unwrap();
    assert_eq!(said.status(), StatusCode::OK);
    let (headers, said) = phone.next().await;
    assert_eq!((&headers["urgency"], &said["app_badge"]), (&"high".parse().unwrap(), &Value::Null));
    let notice = &said["notification"];
    assert_eq!((&notice["title"], &notice["silent"]), (&json!("Подключился браузер на этом Mac"), &json!(true)));
    assert!(notice["body"].as_str().unwrap().starts_with("Safari, "), "{notice}");
    assert_eq!(notice["navigate"], "https://hq.example.com/settings/devices");
    assert_eq!(notice["data"], json!({ "chat": "", "page": "/settings/devices" }));
}

/// Up to 0.12.0 the line to Apple was opened and closed again without a word, because the library had not been told with what to seal
/// it, and no push has ever come. The service of the other tests has no seal, so nobody noticed.
#[test(flavor = "multi_thread")]
async fn the_line_to_a_real_service_is_sealed_and_something_is_said_on_it() {
    let (desk, listener) = (Desk::new(), tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap());
    let address = format!("https://{}/phone/1", listener.local_addr().unwrap());
    desk.give(&Phone { address, ..Phone::new().await });
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    desk.ask("привет");
    let first = async {
        let (mut line, _) = listener.accept().await.unwrap();
        let mut first = [0; 6];
        line.read_exact(&mut first).await.map(|_| first)
    };
    let first = tokio::time::timeout(Duration::from_secs(10), first).await.expect("nobody has knocked");
    let first = first.expect("the line was closed without a word");
    assert_eq!((first[0], first[5]), (22, 1), "this is how a greeting of TLS begins");
}

#[test(flavor = "multi_thread")]
async fn a_phone_makes_no_sound_for_what_is_switched_off_and_one_for_several_that_end_at_once() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    push::follow(&desk.server, pace(Duration::from_millis(30))).unwrap();
    let is_silent = async |text: &str| {
        let chat = desk.ask(text);
        let (_, said) = phone.next().await;
        assert_eq!(said["notification"]["data"]["chat"], json!(chat));
        said["notification"]["silent"].as_bool().unwrap()
    };
    let set = |ready: Value| {
        desk.core.set(json!({ "soundReady": ready }).as_object().unwrap()).unwrap();
    };
    set(json!(false));
    assert!(is_silent("привет").await, "it is switched off");
    set(Value::Null);
    assert!(!is_silent("привет").await, "the one that nobody has heard has not used up the sound");
    assert!(is_silent("привет").await && is_silent("ошибка").await, "one after another");
    assert!(!is_silent("команда").await, "somebody waits");
}

#[test(flavor = "multi_thread")]
async fn whoever_sees_it_on_the_mac_is_not_told_again() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    push::follow(&desk.server, pace(Duration::from_millis(400))).unwrap();
    let (first, mut pushes) = desk.core.subscribe(None).unwrap();
    drop(first);
    let chat = desk.ask("привет");
    loop {
        let push = serde_json::to_value(&*pushes.recv().await.unwrap()).unwrap();
        if push["type"] == "chat" && push["chat"]["unread"] == true {
            break;
        }
    }
    desk.core.saw(&chat, i64::MAX).unwrap();
    tokio::time::sleep(Duration::from_millis(900)).await;
    assert!(phone.came.lock().unwrap().is_empty());
}

#[test(flavor = "multi_thread")]
async fn a_page_that_was_removed_from_the_phone_is_forgotten() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    phone.answers.lock().unwrap().0 = StatusCode::GONE;
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    desk.ask("привет");
    phone.next().await;
    let forgotten = async {
        while !desk.core.pushes().unwrap().is_empty() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), forgotten).await.unwrap();
}

/// For two days `eprintln!` had said that no push ever left the Mac, and nobody was there to read it.
#[test(flavor = "multi_thread")]
async fn a_push_that_did_not_get_there_is_in_the_log_with_the_reason_and_without_the_phone() {
    let kept = tempfile::tempdir().unwrap();
    log::begin(kept.path());
    let found = async |what: &str| {
        let looks = async {
            loop {
                if let Some(found) = log::last(100).into_iter().find(|entry| entry.what.starts_with(what)) {
                    return found;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(10), looks).await.expect("nothing is written down")
    };
    let (desk, phone) = (Desk::new(), Phone::new().await);
    let address = phone.address.replace("/phone/1", "/QGuQyavXutnMH");
    let why = json!({ "reason": format!("BadJwtToken of {address}, that is QGuQyavXutnMH") }).to_string();
    *phone.answers.lock().unwrap() = (StatusCode::FORBIDDEN, why);
    let phone = Phone { address, ..phone };
    desk.give(&phone);
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    desk.ask("привет");
    phone.next().await;
    let refused = found("was refused, 403 Bad").await;
    assert_eq!((refused.place.as_str(), refused.mistake), ("push", true));
    assert_eq!(refused.what, "was refused, 403 BadJwtToken of <address>, that is …");

    // Nobody listens there any more.
    let nobody = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    desk.give(&Phone { address: format!("http://{nobody}/QGuQyavXutnMH"), ..phone });
    desk.ask("привет ещё раз");
    let lost = found("was not handed over: ").await;
    assert!(lost.mistake && !lost.what.contains("QGuQ") && !lost.what.contains(&nobody.to_string()), "{lost:?}");
}

/// Behind a VPN the net of a Mac is gone for half a minute now and then.
#[test(flavor = "multi_thread")]
async fn a_push_that_nobody_has_taken_goes_again_as_long_as_it_is_news() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    let answer = |status| phone.answers.lock().unwrap().0 = status;
    answer(StatusCode::SERVICE_UNAVAILABLE);
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    let chat = desk.ask("привет");
    let first = phone.next().await.1;
    answer(StatusCode::CREATED);
    assert_eq!(phone.next().await.1, first, "the same once more");
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(phone.came.lock().unwrap().is_empty(), "it was taken, and once is enough");

    // The next one is read on the Mac before anybody has taken it.
    answer(StatusCode::SERVICE_UNAVAILABLE);
    desk.core.say_again(&chat, "привет").unwrap();
    phone.next().await;
    desk.core.saw(&chat, i64::MAX).unwrap();
    phone.came.lock().unwrap().clear();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(phone.came.lock().unwrap().is_empty(), "it is no news any more");
}

#[test(flavor = "multi_thread")]
async fn what_the_service_refuses_is_not_sent_again_and_one_can_read_why() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    phone.answers.lock().unwrap().0 = StatusCode::FORBIDDEN;
    let tried = push::try_it(&desk.server, "phone").await.unwrap();
    assert_eq!((tried.what.as_str(), tried.status, tried.is_taken()), ("try", Some(403), false));
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    desk.ask("привет");
    phone.next().await;
    phone.next().await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(phone.came.lock().unwrap().is_empty(), "whoever says no says it again");
}

#[test(flavor = "multi_thread")]
async fn a_push_to_try_shows_something_and_leaves_the_number_on_the_icon_alone() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    assert!(push::try_it(&desk.server, "phone").await.is_err(), "nobody has asked for news there");
    desk.give(&phone);
    let tried = push::try_it(&desk.server, "phone").await.unwrap();
    assert!(tried.is_taken() && tried.why.is_none(), "{tried:?}");
    let (headers, said) = phone.next().await;
    assert_eq!((&headers["urgency"], &said["web_push"]), (&"high".parse().unwrap(), &json!(8030)));
    assert!(said["app_badge"].is_null() && said["notification"]["app_badge"].is_null(), "{said}");
    assert_eq!(said["notification"]["title"], "Уведомления доходят");
    assert_eq!(said["notification"]["navigate"], "https://hq.example.com/settings/notices");
}

/// What agents write is nothing for whoever has found the phone.
#[test(flavor = "multi_thread")]
async fn a_lost_phone_gets_nothing_more_also_when_something_was_on_its_way() {
    let (desk, phone) = (Desk::new(), Phone::new().await);
    desk.give(&phone);
    phone.answers.lock().unwrap().0 = StatusCode::SERVICE_UNAVAILABLE;
    push::follow(&desk.server, pace(Duration::ZERO)).unwrap();
    desk.ask("привет");
    phone.next().await;
    // The person disconnects it on the Mac, and with that its address is gone.
    desk.core.set_push("phone", None).unwrap();
    phone.came.lock().unwrap().clear();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(phone.came.lock().unwrap().is_empty());
}

#[test]
async fn whoever_asks_for_our_key_at_the_same_moment_for_the_first_time_hears_the_same_one() {
    for _ in 0..12 {
        let dir = tempfile::tempdir().unwrap();
        let server = Server::new(Core::open(&Paths::new(dir.path().join("data"))).unwrap(), 8800, None);
        // Two pages that are opened together: the phone and the Mac.
        let start = Arc::new(std::sync::Barrier::new(8));
        let ask = |_| {
            let (server, start) = (server.clone(), start.clone());
            std::thread::spawn(move || {
                start.wait();
                push::public_key(&server).unwrap()
            })
        };
        let all: Vec<_> = (0..8).map(ask).collect();
        let keys: std::collections::HashSet<String> = all.into_iter().map(|one| one.join().unwrap()).collect();
        assert_eq!(keys.len(), 1, "a phone would wait for news that are sealed with another one");
    }
}
