//! News on the screen of a phone whose page is closed. The Mac seals them for the phone and hands them to the service that
//! the phone has named, which is Apple for an iPhone: it sees whom to wake up and cannot read what for.
//! The standards: RFC 8291 (what is sealed), RFC 8292 (who sends it), RFC 8030 (how it is handed over).

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes128Gcm, KeyInit as _};
use anyhow::{Context as _, Result, ensure};
use gorynych_core::log::{self, Speaker};
use gorynych_core::{PushTo, language, word};
use hmac::{Hmac, Mac as _};
use jiff::Timestamp;
use p256::ecdsa::signature::Signer as _;
use p256::ecdsa::{Signature, SigningKey};
use p256::elliptic_curve::sec1::ToSec1Point as _;
use p256::{PublicKey, SecretKey, ecdh};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::sync::broadcast::error::RecvError;
use tokio::task::{AbortHandle, JoinSet};
use ureq::Agent;
use ureq::config::IpFamily;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

use crate::Server;
use crate::face::{decode, encode};
use crate::news::{Bell, Can, Kind, News, Watch, Word};
use crate::sent::{self, Sent};

/// How long everything takes. Tests have less time.
#[derive(Clone, Copy)]
pub struct Pace {
    /// Somebody who sees it on the Mac at once does not need it on the phone as well.
    pub patience: Duration,
    /// After these pauses one goes again that nobody has taken: the net of the Mac was gone, or the service has too much to do.
    pub again: [Duration; 3],
}

impl Default for Pace {
    fn default() -> Self {
        Self { patience: Duration::from_secs(8), again: [10, 60, 300].map(Duration::from_secs) }
    }
}

/// After that it is no news any more.
const LIVES: Duration = Duration::from_secs(12 * 3600);
/// The name of our own key among the things that the service keeps for itself.
const KEY: &str = "push";

/// The services of the browsers. A page could name any address, and the Mac would knock there.
const SERVICES: &[&str] = &["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com"];

fn is_a_service(endpoint: &str) -> bool {
    // Read by those who will go there, or it could be one address for us and another for them.
    let Ok(address) = endpoint.parse::<ureq::http::Uri>() else { return false };
    let is_known = |host: &str| SERVICES.iter().any(|known| host == *known || host.ends_with(&format!(".{known}")));
    let is_plain = address.scheme_str() == Some("https") && address.port().is_none();
    // Tests have one of their own.
    let is_tried = ["http://127.0.0.1:", "https://127.0.0.1:"].iter().any(|own| endpoint.starts_with(own));
    is_plain && address.host().is_some_and(is_known) || std::env::var_os("GORYNYCH_PROGRAMS").is_some() && is_tried
}

pub fn check(to: &PushTo) -> Result<()> {
    ensure!(
        is_a_service(&to.endpoint),
        word!("Такой службы уведомлений я не знаю", "I do not know this notification service")
    );
    ensure!(to.secret.len() == 16 && PublicKey::from_sec1_bytes(&to.key).is_ok(), "bad keys");
    Ok(())
}

/// Ours, made once: the phone takes news only from the one it has said yes to.
fn our_key(server: &Server) -> Result<SigningKey> {
    own_key(server, KEY)
}

/// One of ours, under its name among what the service keeps for itself. It is made when somebody needs it for the first time.
pub fn own_key(server: &Server, name: &str) -> Result<SigningKey> {
    if let Some(kept) = server.core.own(name)? {
        return SigningKey::from_slice(&kept).context("our key is broken");
    }
    let mut bytes = [0u8; 32];
    loop {
        getrandom::fill(&mut bytes).expect("the system has no random numbers");
        // Almost any number is a key.
        if let Ok(key) = SigningKey::from_slice(&bytes) {
            server.core.keep_own(name, &bytes)?;
            return Ok(key);
        }
    }
}

fn open_part(key: &SigningKey) -> String {
    encode(key.verifying_key().to_sec1_point(false).as_bytes())
}

pub fn public_key(server: &Server) -> Result<String> {
    Ok(open_part(&our_key(server)?))
}

/// Tells the open pages at once and the phones after a while what happens, until the core is gone.
pub fn follow(server: &Arc<Server>, pace: Pace) -> Result<()> {
    let (first, mut pushes) = server.everything()?;
    let server = Arc::downgrade(server);
    tokio::spawn(async move {
        let mut watch = Watch::default();
        let mut waiting: HashMap<String, AbortHandle> = HashMap::new();
        let bell = Arc::new(Mutex::new(Bell::default()));
        let mut count = 0;
        for push in first {
            watch.hear(&push);
        }
        loop {
            let push = match pushes.recv().await {
                Ok(push) => push,
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => return,
            };
            for word in watch.hear(&push) {
                match word {
                    Word::Count(chats) => count = chats,
                    Word::Take(name) => {
                        if let Some(task) = waiting.remove(&name) {
                            task.abort();
                        }
                    }
                    Word::Tell(mut news) => {
                        let Some(server) = server.upgrade() else { return };
                        if let Some(sound) = news.sound.filter(|_| !news.quiet) {
                            server.tell(crate::News::Rings { chat_id: news.chat.clone(), sound });
                        }
                        let name = news.name.clone();
                        // When the first of this name has not gone yet, nobody has heard anything.
                        news.quiet &= !waiting.get(&name).is_some_and(|task| !task.is_finished());
                        let bell = bell.clone();
                        // It ends when somebody has answered, read or taken it back, and then nothing of it goes out any more.
                        let task = tokio::spawn(async move {
                            tokio::time::sleep(pace.patience).await;
                            let says_more = news.quiet;
                            // A phone has only the sound of its own system, and that is asked for as rarely as ours.
                            let rings = |sound| {
                                let mut bell = bell.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                                bell.rings(sound, Instant::now())
                            };
                            news.quiet = news.quiet || !news.sound.is_some_and(rings);
                            tell(&server, &news, says_more, Some(count.max(1)), None, pace).await;
                        });
                        if let Some(older) = waiting.insert(name, task.abort_handle()) {
                            older.abort();
                        }
                    }
                    Word::Begins | Word::Now(_) => {}
                }
            }
            waiting.retain(|_, task| !task.is_finished());
        }
    });
    Ok(())
}

/// What goes to one phone after another.
struct Letter {
    /// A later one of the same name takes the place of one that has not arrived yet.
    name: String,
    said: String,
    /// Anything less than high may wait until somebody takes the phone into the hand.
    urgency: &'static str,
}

/// `says_more`: only about what was told already.
async fn tell(
    server: &Arc<Server>,
    news: &News,
    says_more: bool,
    count: Option<usize>,
    except: Option<&str>,
    pace: Pace,
) {
    let Ok(phones) = server.core.pushes() else { return };
    let phones = phones.into_iter().filter(|(device, _)| Some(device.as_str()) != except);
    let origin = server.place().map(|place| place.origin.clone());
    let said = in_words(news, count, origin.as_deref()).to_string();
    let urgency = if says_more { "normal" } else { "high" };
    let letter = Arc::new(Letter { name: news.name.clone(), said, urgency });
    // Each for itself: one that does not get through makes nobody else wait. All of them end with this one.
    let mut all = JoinSet::new();
    for (device, to) in phones.filter(|(_, to)| !says_more || takes_the_place(&to.endpoint)) {
        let (server, letter) = (server.clone(), letter.clone());
        all.spawn(async move {
            for pause in [Duration::ZERO].into_iter().chain(pace.again) {
                tokio::time::sleep(pause).await;
                // The phone may be lost and disconnected by now, and what agents write is nothing for whoever has found it.
                if !gets_news(&server, &device, &to) {
                    return;
                }
                let sent = send(&server, &device, &to, &letter).await;
                // Whoever has said no says it again. Only silence, and a service that has too much to do, are worth another try.
                if sent.status.is_some_and(|status| status != 429 && status < 500) {
                    return;
                }
            }
        });
    }
    while all.join_next().await.is_some() {}
}

/// A later notice of the same name takes the place of the earlier one, everywhere but on an iPhone and an iPad: there both would lie side by
/// side (WebKit bug 319860). So one that only says more about what was told already does not go there.
fn takes_the_place(endpoint: &str) -> bool {
    let host = endpoint.split('/').nth(2).unwrap_or_default();
    host != "push.apple.com" && !host.ends_with(".push.apple.com")
}

/// Whether this device still wants them, at this very address.
fn gets_news(server: &Server, device: &str, to: &PushTo) -> bool {
    let now = server.core.pushes().unwrap_or_default();
    now.iter().any(|(one, there)| one == device && there.endpoint == to.endpoint)
}

/// Something to look at, because the person wants to see whether anything comes at all. It does not wait and goes only once.
pub async fn try_it(server: &Arc<Server>, device: &str) -> Result<Sent> {
    let to = server.core.pushes()?.into_iter().find(|(one, _)| one == device).map(|(_, to)| to);
    let to = to.context(word!("Сюда уведомления не включены", "Notifications are not turned on there"))?;
    let news = News {
        name: TRY.into(),
        chat: String::new(),
        title: word!("Уведомления доходят", "Notifications arrive").into(),
        who: String::new(),
        text: word!(
            "Так Горыныч позовёт, когда агент закончит или спросит.",
            "This is how Gorynych calls you when an agent finishes or has a question."
        )
        .into(),
        can: Can::Open,
        kind: Kind::Ended,
        quiet: false,
        sound: None,
    };
    let origin = server.place().map(|place| place.origin.clone());
    let said = in_words(&news, None, origin.as_deref()).to_string();
    Ok(send(server, device, &to, &Letter { name: news.name, said, urgency: "high" }).await)
}

/// Words about the door, to every phone but the one that they are about. They do not wait whether somebody sees them on the Mac first, and
/// they leave the number on the icon alone: it counts chats.
pub fn tell_at_once(server: &Arc<Server>, mut news: News, except: Option<&str>) {
    let (server, except) = (server.clone(), except.map(str::to_owned));
    news.quiet = news.quiet || news.sound.is_none();
    tokio::spawn(async move {
        tell(&server, &news, false, None, except.as_deref(), Pace::default()).await;
    });
}

const TRY: &str = "try";

/// In the shape that iOS understands by itself from 18.4 on (Declarative Web Push): it shows the notice also when it could
/// not start the page's own worker, and a touch leads to the chat, which the way through the worker does not always do.
/// `count` is the number on the icon, and without it that stays as it is.
fn in_words(news: &News, count: Option<usize>, origin: Option<&str>) -> Value {
    let mut said = json!({
        "notification": {
            "title": news.title,
            "body": format!("{}\n{}", news.who, news.text).trim(),
            "tag": news.name,
            "lang": language::now(),
            "silent": news.quiet,
            // Where the worker of the page leads to (web/public/sw.js).
            "data": { "chat": news.chat, "page": News::page(&news.name, &news.chat) },
        },
    });
    if let Some(count) = count {
        said["app_badge"] = json!(count);
        // Where iOS 18 looks for it.
        said["notification"]["app_badge"] = json!(count.to_string());
    }
    // Without an address to lead to it would be a broken one. Then the worker of the page shows it.
    if let Some(origin) = origin {
        said["web_push"] = json!(8030);
        said["notification"]["navigate"] = json!(format!("{origin}{}", News::page(&news.name, &news.chat)));
    }
    said
}

/// Nobody on the Mac sees that nothing has come, so whatever becomes of it is written down.
async fn send(server: &Arc<Server>, device: &str, to: &PushTo, letter: &Letter) -> Sent {
    let (status, said) = match knock(server, to, letter).await {
        Ok((status, said)) => (Some(status), said),
        Err(problem) => (None, format!("{problem:#}")),
    };
    let what = letter.name.split(':').next().unwrap_or_default().to_owned();
    let mut sent = Sent { at: Timestamp::now(), device: device.to_owned(), what, status, why: None };
    if !sent.is_taken() {
        sent.why = sent::short(&reason(&said, to));
    }
    let why = sent.why.as_deref().unwrap_or("without a reason");
    match status {
        Some(200..300) => {}
        // The page was removed from the phone, or the person has taken the permission back. The page asks for another address at its
        // next opening, because the Mac has none.
        Some(404 | 410) => {
            log::event("push", "a phone does not take them any more, and gets none from now on");
            if gets_news(server, device, to) {
                let _ = server.core.set_push(device, None);
            }
        }
        Some(status) => log::heard(Speaker::Us, "push", &format!("was refused, {status} {why}"), ""),
        None => log::heard(Speaker::Us, "push", &format!("was not handed over: {why}"), ""),
    }
    server.keep_sent(sent.clone());
    sent
}

/// Why a service does not want it, in its own words and without the address of the phone, if that is in them. Apple says
/// `{"reason":"BadJwtToken"}`, Mozilla has a `message`, and Google only words.
fn reason(said: &str, to: &PushTo) -> String {
    let read: Option<Value> = serde_json::from_str(said).ok();
    let named =
        |read: &Value| ["reason", "message", "error"].iter().find_map(|name| read[name].as_str().map(str::to_owned));
    let mut words = read.as_ref().and_then(named).unwrap_or_else(|| said.to_owned());
    // The name of the phone is what stands behind the host.
    let names = to.endpoint.split('/').skip(3).filter(|name| name.len() > 4);
    for name in names {
        words = words.replace(name, "…");
    }
    words.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Gives what the service has answered, and why when it does not want it.
async fn knock(server: &Arc<Server>, to: &PushTo, letter: &Letter) -> Result<(u16, String)> {
    check(to)?;
    let sealed = seal(letter.said.as_bytes(), to, &secret_key(), &random())?;
    let from =
        server.place().map_or_else(|| "https://github.com/LUTIISS/Gorynych".into(), |place| place.origin.clone());
    let now = jiff::Timestamp::now().as_second();
    let pass = pass(&our_key(server)?, &to.endpoint, &from, now)?;
    let words = vec![
        ("authorization", pass),
        ("content-encoding", "aes128gcm".into()),
        ("content-type", "application/octet-stream".into()),
        ("ttl", LIVES.as_secs().to_string()),
        ("urgency", letter.urgency.into()),
        ("topic", encode(&Sha256::digest(&letter.name)[..24])),
    ];
    let endpoint = to.endpoint.clone();
    tokio::task::spawn_blocking(move || hand_over(&endpoint, &words, &sealed)).await?
}

/// The library speaks TLS only when it was told with what. Otherwise it opens the line, finds that it must not say anything on it and
/// closes it again: up to 0.12.0 no push has ever left a Mac. One is for IPv4 and one for IPv6, which behind some VPNs says yes at once
/// and leads nowhere.
static WAYS: LazyLock<[Agent; 2]> = LazyLock::new(|| {
    [IpFamily::Ipv4Only, IpFamily::Ipv6Only].map(|family| {
        let tls = TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier);
        let config = Agent::config_builder().tls_config(tls.build()).ip_family(family).http_status_as_error(false);
        // A line that was used a while ago may be dead, and nobody says so.
        config.max_idle_connections(0).timeout_global(Some(Duration::from_secs(20))).build().new_agent()
    })
});

fn hand_over(endpoint: &str, words: &[(&str, String)], sealed: &[u8]) -> Result<(u16, String)> {
    let mut first = None;
    for way in WAYS.iter() {
        let request = words.iter().fold(way.post(endpoint), |request, (name, word)| request.header(*name, word));
        match request.send(sealed) {
            Ok(mut answer) => {
                let why = answer.body_mut().read_to_string().unwrap_or_default();
                return Ok((answer.status().as_u16(), why));
            }
            Err(problem) => _ = first.get_or_insert(problem),
        }
    }
    Err(first.map_or_else(|| anyhow::anyhow!("no way there"), Into::into))
}

/// Says who sends it. The service lets nobody else write to this phone.
fn pass(key: &SigningKey, endpoint: &str, from: &str, now: i64) -> Result<String> {
    let service: Vec<&str> = endpoint.splitn(4, '/').collect();
    ensure!(service.len() >= 3, "bad address");
    let head = encode(json!({ "typ": "JWT", "alg": "ES256" }).to_string().as_bytes());
    let ends = now + LIVES.as_secs() as i64;
    let claims = json!({ "aud": service[..3].join("/"), "exp": ends, "sub": from }).to_string();
    let said = format!("{head}.{}", encode(claims.as_bytes()));
    let signature: Signature = key.sign(said.as_bytes());
    Ok(format!("vapid t={said}.{}, k={}", encode(&signature.to_bytes()), open_part(key)))
}

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).expect("the system has no random numbers");
    bytes
}

/// For one message only.
fn secret_key() -> SecretKey {
    loop {
        if let Ok(key) = SecretKey::from_slice(&random::<32>()) {
            return key;
        }
    }
}

fn hmac(key: &[u8], said: &[&[u8]]) -> [u8; 32] {
    let mut hmac = <Hmac<Sha256> as hmac::Mac>::new_from_slice(key).expect("any length is a key");
    said.iter().for_each(|part| hmac.update(part));
    hmac.finalize().into_bytes().into()
}

/// The names are those of RFC 8291.
fn seal(plaintext: &[u8], to: &PushTo, ours: &SecretKey, salt: &[u8; 16]) -> Result<Vec<u8>> {
    const RECORD: u32 = 4096;
    let ua_public = PublicKey::from_sec1_bytes(&to.key).context("the key of the phone is broken")?;
    let as_public = ours.public_key().to_sec1_point(false);
    let ecdh_secret = ecdh::diffie_hellman(ours.to_nonzero_scalar(), ua_public.as_affine());
    let prk_key = hmac(&to.secret, &[ecdh_secret.raw_secret_bytes()]);
    let ikm = hmac(&prk_key, &[b"WebPush: info\0", &to.key, as_public.as_bytes(), &[1]]);
    let prk = hmac(salt, &[&ikm]);
    let cek = hmac(&prk, &[b"Content-Encoding: aes128gcm\0", &[1]]);
    let nonce = hmac(&prk, &[b"Content-Encoding: nonce\0", &[1]]);
    // One record, and this byte says that it is the last one.
    let padded = [plaintext, &[2]].concat();
    ensure!(padded.len() + 16 <= RECORD as usize, "too long for one push");
    let cipher = Aes128Gcm::new_from_slice(&cek[..16]).expect("sixteen bytes");
    let sealed = cipher.encrypt(nonce[..12].into(), &padded[..]).map_err(|_| anyhow::anyhow!("cannot seal"))?;
    let head = [&salt[..], &RECORD.to_be_bytes(), &[as_public.len() as u8], as_public.as_bytes()].concat();
    Ok([head, sealed].concat())
}

/// From the words of a browser.
pub fn read(endpoint: String, key: &str, secret: &str) -> Result<PushTo> {
    let to = PushTo { endpoint, key: decode(key)?, secret: decode(secret)? };
    check(&to)?;
    Ok(to)
}

#[cfg(test)]
mod tests {
    use p256::ecdsa::VerifyingKey;
    use p256::ecdsa::signature::Verifier as _;

    use super::*;

    /// The example of RFC 8291, section 5 and appendix A.
    #[test]
    fn a_message_is_sealed_as_the_standard_shows() {
        let bytes = |text: &str| decode(&text.replace([' ', '\n'], "")).unwrap();
        let to = PushTo {
            endpoint: "https://web.push.apple.com/x".into(),
            key: bytes("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
            secret: bytes("BTBZMqHH6r4Tts7J_aSIgg"),
        };
        let ours = SecretKey::from_slice(&bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")).unwrap();
        let salt: [u8; 16] = bytes("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap();
        let sealed = seal(b"When I grow up, I want to be a watermelon", &to, &ours, &salt).unwrap();
        let head = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
        let rest = "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ";
        assert_eq!(sealed, [bytes(head), bytes(rest)].concat());
        assert!(seal(&[b'x'; 5000], &to, &ours, &salt).is_err());
    }

    #[test]
    fn a_no_is_told_in_the_words_of_the_service_and_without_the_name_of_the_phone() {
        let name = "QGuQyavXutnMH";
        let to = PushTo { endpoint: format!("https://web.push.apple.com/{name}"), key: vec![], secret: vec![] };
        assert_eq!(reason(r#"{"reason":"BadJwtToken"}"#, &to), "BadJwtToken");
        assert_eq!(reason(&format!(r#"{{"code":410,"message":"{name} is gone"}}"#), &to), "… is gone");
        assert_eq!(reason("<html>\n  Bad gateway", &to), "<html> Bad gateway");
    }

    #[test]
    fn the_pass_names_the_service_and_is_signed_by_us() {
        let key = SigningKey::from_slice(&[7; 32]).unwrap();
        let pass = pass(&key, "https://web.push.apple.com/abc/def", "https://hq.example.com", 1_000).unwrap();
        let (token, open) = pass.strip_prefix("vapid t=").unwrap().split_once(", k=").unwrap();
        let (said, signature) = token.rsplit_once('.').unwrap();
        let open = VerifyingKey::from_sec1_bytes(&decode(open).unwrap()).unwrap();
        open.verify(said.as_bytes(), &Signature::from_slice(&decode(signature).unwrap()).unwrap()).unwrap();
        let claims: serde_json::Value =
            serde_json::from_slice(&decode(said.split_once('.').unwrap().1).unwrap()).unwrap();
        assert_eq!(
            claims,
            json!({ "aud": "https://web.push.apple.com", "exp": 44_200, "sub": "https://hq.example.com" })
        );
    }

    /// By hand: `cargo test -p gorynych --lib -- --ignored --nocapture apple`. Nobody is woken up by it, no phone has this address.
    #[test]
    #[ignore = "it asks Apple"]
    fn apple_reads_what_we_hand_over_and_knows_no_such_phone() {
        let ours = SigningKey::from_slice(&[7; 32]).unwrap();
        let phone = SecretKey::from_slice(&[3; 32]).unwrap();
        let key = phone.public_key().to_sec1_point(false).as_bytes().to_vec();
        let to =
            PushTo { endpoint: format!("https://web.push.apple.com/{}", encode(&[1; 96])), key, secret: vec![5; 16] };
        let sealed = seal(b"{}", &to, &secret_key(), &random()).unwrap();
        let now = jiff::Timestamp::now().as_second();
        let words = [
            ("authorization", pass(&ours, &to.endpoint, "https://github.com/LUTIISS/Gorynych", now).unwrap()),
            ("content-encoding", "aes128gcm".into()),
            ("content-type", "application/octet-stream".into()),
            ("ttl", "60".into()),
        ];
        let answer = hand_over(&to.endpoint, &words, &sealed).unwrap();
        println!("{answer:?}");
        assert!((400..500).contains(&answer.0) && !answer.1.contains("Jwt"), "{answer:?}");
    }

    #[test]
    fn an_iphone_does_not_get_a_second_notice_about_the_same() {
        assert!(!takes_the_place("https://web.push.apple.com/abc/def"));
        for other in
            ["https://fcm.googleapis.com/fcm/send/x", "https://push.apple.com.example/a", "http://127.0.0.1:9/a"]
        {
            assert!(takes_the_place(other), "{other}");
        }
    }

    #[test]
    fn the_mac_knocks_only_at_the_services_of_the_browsers() {
        for good in ["https://web.push.apple.com/a", "https://fcm.googleapis.com/fcm/send/x"] {
            assert!(is_a_service(good), "{good}");
        }
        for bad in [
            "http://web.push.apple.com/a",
            "https://push.apple.com.evil.example/a",
            "https://evilpush.apple.com.example/",
            "https://notpush.apple.community/",
            "https://192.168.1.1/admin",
            "http://127.0.0.1:8800/api",
        ] {
            assert!(!is_a_service(bad), "{bad}");
        }
    }
}
