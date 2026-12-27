//! How a device learns to believe this Mac in the network at home (`near.rs`). It needs one certificate for that, which the Mac has made for itself
//! (`helpers/tunnel/near/trust.go`). On an iPhone, an iPad or a Mac it comes as a profile, a file that their settings know how to take in.
//!
//! These pages stand at the same port, for whoever comes there without a seal: there is no trust yet, so there cannot be one. That is why they hold nothing
//! that is worth anything to somebody who reads along: no code, no name of a chat, and nothing of the person but the name of the Mac, which it tells its network anyway.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{Context as _, Result};
use axum::Router;
use axum::extract::State;
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse as _, Redirect, Response};
use axum::routing::get;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use gorynych_core::{say, word};
use sha2::{Digest as _, Sha256};

use crate::plain;

pub const PROFILE: &str = "Gorynych.mobileconfig";
const CERTIFICATE: &str = "gorynych.crt";

/// The certificate that a device takes in. The key to it never leaves the folder.
pub struct Root {
    /// As it stands in the file, without the lines around it.
    body: String,
    bytes: Vec<u8>,
}

impl Root {
    pub fn in_folder(folder: &Path) -> Result<Self> {
        let file = std::fs::read_to_string(folder.join("root.pem"))?;
        let body: String = file.lines().filter(|line| !line.starts_with("-----")).collect();
        let bytes = STANDARD.decode(&body).context("the certificate cannot be read")?;
        Ok(Self { body, bytes })
    }

    /// `4F7A 21BC`, as the fingerprint begins that a phone shows.
    pub fn mark(&self) -> String {
        let sum = Sha256::digest(&self.bytes);
        format!("{:02X}{:02X} {:02X}{:02X}", sum[0], sum[1], sum[2], sum[3])
    }

    /// One and the same root always has the same names, so whoever takes it in twice has it once.
    fn name(&self, of: &str) -> String {
        let sum = Sha256::digest([of.as_bytes(), &self.bytes].concat());
        let hex: String = sum[..16].iter().map(|byte| format!("{byte:02X}")).collect();
        [&hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]].join("-")
    }

    /// It holds the certificate and nothing else: no setting of the device changes with it.
    pub fn profile(&self) -> String {
        let title = "Gorynych";
        let about = word!(
            "Чтобы это устройство узнавало твой Mac в домашней сети. Годится только для него.",
            "So that this device knows your Mac in the home network. It is good for that Mac alone."
        );
        let (own, inner, body) = (self.name("the profile"), self.name("the certificate"), &self.body);
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>dev.gorynych.near.{own}</string>
<key>PayloadUUID</key><string>{own}</string>
<key>PayloadDisplayName</key><string>{title}</string>
<key>PayloadDescription</key><string>{about}</string>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>dev.gorynych.near.{own}.root</string>
<key>PayloadUUID</key><string>{inner}</string>
<key>PayloadDisplayName</key><string>{title}</string>
<key>PayloadCertificateFileName</key><string>{CERTIFICATE}</string>
<key>PayloadContent</key><data>{body}</data>
</dict></array>
</dict></plist>
"#
        )
    }
}

struct Steps {
    folder: PathBuf,
    /// `the-mac.local`
    name: String,
    /// The same with its port.
    host: String,
}

pub fn routes(folder: &Path, name: &str, port: &str) -> Router {
    let steps = Steps { folder: folder.to_owned(), name: name.to_owned(), host: format!("{name}:{port}") };
    Router::new()
        .route("/", get(page))
        .route(&format!("/{PROFILE}"), get(profile))
        .route(&format!("/{CERTIFICATE}"), get(certificate))
        .fallback(async || Redirect::temporary("/"))
        .with_state(Arc::new(steps))
}

fn not_there() -> Response {
    let title = word!("Сертификата ещё нет", "There is no certificate yet");
    let words = word!(
        "Открой на Mac Горыныча, «Телефон и доступ», и включи домашнюю сеть ещё раз.",
        "Open Gorynych on the Mac, “Phone and access”, and switch the home network on once more."
    );
    plain::sign(axum::http::StatusCode::NOT_FOUND, title, words, true)
}

async fn profile(State(steps): State<Arc<Steps>>) -> Response {
    let Ok(root) = Root::in_folder(&steps.folder) else { return not_there() };
    ([(header::CONTENT_TYPE, "application/x-apple-aspen-config"), (header::CACHE_CONTROL, "no-store")], root.profile())
        .into_response()
}

async fn certificate(State(steps): State<Arc<Steps>>) -> Response {
    let Ok(root) = Root::in_folder(&steps.folder) else { return not_there() };
    ([(header::CONTENT_TYPE, "application/x-x509-ca-cert"), (header::CACHE_CONTROL, "no-store")], root.bytes)
        .into_response()
}

/// Which way the settings of a device have to be gone.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    /// An iPhone or an iPad.
    Apple,
    /// An iPad says that it is one as well.
    Mac,
    Other,
}

fn kind_of(headers: &HeaderMap) -> Kind {
    let said = headers.get(header::USER_AGENT).and_then(|value| value.to_str().ok()).unwrap_or_default();
    match said {
        _ if said.contains("iPhone") || said.contains("iPad") => Kind::Apple,
        _ if said.contains("Macintosh") => Kind::Mac,
        _ => Kind::Other,
    }
}

struct Step {
    what: &'static str,
    how: String,
    /// A file to fetch, and the words on its button.
    file: Option<(&'static str, &'static str)>,
}

impl Step {
    fn new(what: &'static str, how: impl Into<String>) -> Self {
        Self { what, how: how.into(), file: None }
    }

    fn with(what: &'static str, how: &str, file: &'static str) -> Self {
        Self { what, how: how.into(), file: Some((file, what)) }
    }
}

/// `name`: under which the certificate stands among those of a phone.
fn way_of(kind: Kind, name: &str) -> Vec<Step> {
    let profile = word!("Скачай профиль", "Get the profile");
    let install = word!("Установи его", "Install it");
    match kind {
        Kind::Apple => vec![
            Step::with(
                profile,
                word!("Safari спросит, можно ли. Нажми «Разрешить».", "Safari asks whether it may. Press “Allow”."),
                PROFILE,
            ),
            Step::new(
                install,
                word!(
                    "Открой Настройки: вверху стоит «Профиль загружен». Нажми его, потом «Установить». Там сказано, что он не подписан: его сделал твой Mac, и поручиться за него больше некому.",
                    "Open Settings: “Profile Downloaded” stands at the top. Press it, then “Install”. It says there that nobody has signed it: your Mac has made it, and nobody else can vouch for it."
                ),
            ),
            Step::new(
                word!("Включи доверие", "Switch the trust on"),
                say!(
                    "Настройки, Основные, Об этом устройстве, в самом низу «Доверие сертификатам». Включи «Gorynych, {name}».",
                    "Settings, General, About, at the very bottom “Certificate Trust Settings”. Switch “Gorynych, {name}” on."
                ),
            ),
        ],
        Kind::Mac => vec![
            Step::with(
                profile,
                word!(
                    "Он ляжет в «Загрузки». Открой его двойным нажатием.",
                    "It goes to Downloads. Open it with a double click."
                ),
                PROFILE,
            ),
            Step::new(
                install,
                word!(
                    "Системные настройки, Основные, Управление устройством: дважды нажми «Gorynych», потом «Установить». macOS попросит пароль этого Mac.",
                    "System Settings, General, Device Management: press “Gorynych” twice, then “Install”. macOS asks for the password of this Mac."
                ),
            ),
        ],
        Kind::Other => vec![
            Step::with(
                word!("Скачай сертификат", "Get the certificate"),
                word!("Это маленький файл с твоего Mac.", "It is a small file from your Mac."),
                CERTIFICATE,
            ),
            Step::new(
                word!("Добавь его к доверенным", "Add it to those you trust"),
                word!(
                    "На Android: Настройки, Безопасность, Шифрование и учётные данные, Установить сертификат, Сертификат ЦС. На Windows открой файл и выбери «Доверенные корневые центры сертификации».",
                    "On Android: Settings, Security, Encryption and credentials, Install a certificate, CA certificate. On Windows open the file and choose “Trusted Root Certification Authorities”."
                ),
            ),
        ],
    }
}

async fn page(State(steps): State<Arc<Steps>>, headers: HeaderMap) -> Response {
    let Ok(root) = Root::in_folder(&steps.folder) else { return not_there() };
    let Steps { name, host, .. } = &*steps;
    let title = word!("Познакомь это устройство с твоим Mac", "Let this device get to know your Mac");
    let lead = word!(
        "Один раз. После этого Горыныч дома открывается здесь как приложение: по твоему лицу и с уведомлениями.",
        "Once. After that Gorynych opens here at home like an app: with your face, and with notifications."
    );
    let written = |kind: Kind, id: &str, hidden: &str| {
        let steps = way_of(kind, name).into_iter().map(|Step { what, how, file }| {
            let button = file.map_or(String::new(), |(file, words)| {
                format!("<p class=\"row\"><a class=\"button main\" href=\"/{file}\">{words}</a></p>")
            });
            format!("<li><h2>{what}</h2><p>{}</p>{button}</li>", plain::safe(&how))
        });
        format!("<ol class=\"steps\" id=\"{id}\"{hidden}>{}</ol>", steps.collect::<String>())
    };
    let list = match kind_of(&headers) {
        // The page tells them apart by the finger.
        Kind::Mac => written(Kind::Mac, "mac", "") + &written(Kind::Apple, "ipad", " hidden"),
        kind => written(kind, "steps", ""),
    };
    let waits = word!(
        "Жду, когда всё будет готово. Страницу можно не закрывать.",
        "Waiting until all of it is done. This page can stay open."
    );
    let done = word!("Готово: это устройство узнаёт твой Mac.", "Done: this device knows your Mac.");
    let open = word!("Открыть Горыныча", "Open Gorynych");
    let what = word!("Что это за файл", "What this file is");
    let about = say!(
        "В нём один сертификат. Он годится только для имени {name}: выдать себя с ним за банк или почту не сможет никто, даже если его украдут. Его сделал твой Mac. Отпечаток начинается с {}, и на Mac должно стоять то же.",
        "It holds one certificate. That is good only for the name {name}: with it nobody can pass for a bank or a mailbox, not even whoever steals it. Your Mac has made it. Its fingerprint begins with {}, and the Mac should say the same.",
        root.mark()
    );
    let body = format!(
        "<h1>{title}</h1><p>{lead}</p>{list}\
         <section id=\"waits\"><p role=\"status\">{waits}</p></section>\
         <section id=\"done\" hidden><p role=\"status\">{done}</p>\
         <p class=\"row\"><a class=\"button main\" href=\"https://{host}/\">{open}</a></p></section>\
         <details><summary>{what}</summary><p class=\"quiet\">{}</p></details>",
        plain::safe(&about),
    );
    // The answer cannot be read from here, and nothing has to be: that there is one at all means that the certificate is believed.
    let script = format!(
        "const its=document.getElementById(\"ipad\");\
         if(its&&navigator.maxTouchPoints>1){{its.hidden=false;document.getElementById(\"mac\").hidden=true}}\
         const ask=()=>fetch(\"https://{host}/api/hello\",{{mode:\"no-cors\",cache:\"no-store\"}})\
         .then(()=>{{waits.hidden=true;done.hidden=false}},()=>setTimeout(ask,2000));ask()"
    );
    plain::with_a_script(title, &body, &script, &format!("https://{host}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made by the program that keeps the door, on 2026-12-27.
    const ROOT: &str = "-----BEGIN CERTIFICATE-----\nAAECAwQFBgcICQoLDA0ODw==\n-----END CERTIFICATE-----\n";

    fn folder() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("root.pem"), ROOT).unwrap();
        dir
    }

    #[test]
    fn a_profile_holds_the_certificate_and_nothing_else() {
        let dir = folder();
        let root = Root::in_folder(dir.path()).unwrap();
        assert_eq!(root.bytes, (0..16).collect::<Vec<u8>>());
        let profile = root.profile();
        assert_eq!(profile.matches("<key>PayloadType</key>").count(), 2, "the profile and one thing in it");
        assert!(profile.contains("<string>com.apple.security.root</string>"));
        assert!(profile.contains("<data>AAECAwQFBgcICQoLDA0ODw==</data>"));
        assert_eq!(profile, Root::in_folder(dir.path()).unwrap().profile(), "to take it in twice changes nothing");
        assert_eq!(root.mark().len(), 9);
        assert!(Root::in_folder(Path::new("/nowhere")).is_err());
    }

    #[test]
    fn every_device_is_told_the_way_through_its_own_settings() {
        let of = |said: &str| kind_of(&[(header::USER_AGENT, said.parse().unwrap())].into_iter().collect());
        assert_eq!(of("Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)"), Kind::Apple);
        assert_eq!(of("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), Kind::Mac);
        assert_eq!(of("Mozilla/5.0 (Linux; Android 16; Pixel 9)"), Kind::Other);
        for kind in [Kind::Apple, Kind::Mac, Kind::Other] {
            let way = way_of(kind, "the-mac.local");
            assert!(way[0].file.is_some() && way[1..].iter().all(|step| step.file.is_none()), "{kind:?}");
        }
    }
}
