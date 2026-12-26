//! One connection to another Gorynych, over which this service speaks with it (`there.rs`). It is led to nowhere else, believes no
//! length that it is told, and waits for nobody for ever.

use std::net::SocketAddr;
use std::time::Duration;

use anyhow::{Context as _, Result, bail, ensure};
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, HeaderValue, Method, Request, Response, StatusCode, header};
use gorynych_core::{LARGEST_FILE, word};
use http_body_util::{BodyExt as _, Full, Limited};
use hyper::body::Incoming;
use hyper::client::conn::http1::{self, SendRequest};
use hyper_util::rt::TokioIo;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::{TcpStream, lookup_host};
use tokio::time::timeout;
use tokio_native_tls::TlsStream;

use crate::{NAME, face, files, papers};

const CONNECTS: Duration = Duration::from_secs(6);
/// One name may lead to several places, and most of them to one of each kind.
const MOST_PLACES: usize = 4;
/// A message waits there until what was said in a terminal has been read (`say` in api.rs).
const ANSWERS: Duration = Duration::from_secs(30);
/// So long a whole file may take.
const HANDS_OVER: Duration = Duration::from_secs(120);
/// So many bytes of words one answer may have.
pub const LARGEST_WORDS: usize = 16 * 1024 * 1024;
/// And as long as it has not shown who it is.
const LARGEST_FROM_A_STRANGER: usize = 32 * 1024;

/// Where another Gorynych is.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Address {
    /// Sealed, and from anywhere. Without that it is only another account of this very Mac.
    pub far: bool,
    pub host: String,
    pub port: u16,
}

impl Address {
    /// What the link of a new device says: the address, and the code that is good once.
    pub fn of_link(link: &str) -> Option<(Self, String)> {
        let (scheme, rest) = link.trim().split_once("://")?;
        let (place, code) = rest.split_once("/connect#")?;
        let (host, port) = match place.rsplit_once(':') {
            Some((host, port)) => (host, Some(port.parse().ok()?)),
            None => (place, None),
        };
        let is_plain =
            |part: &str| !part.is_empty() && part.bytes().all(|one| one.is_ascii_alphanumeric() || one == b'-');
        let is_code = (20..=100).contains(&code.len()) && code.bytes().all(|one| one.is_ascii_hexdigit());
        if host.len() > 253 || !host.split('.').all(is_plain) || !is_code {
            return None;
        }
        let host = host.to_ascii_lowercase();
        // The link for a browser on this Mac has a name in front (`Server::home`), and leads to the same door.
        let is_here = [NAME, "localhost", "127.0.0.1"].contains(&host.as_str())
            || host.strip_suffix(NAME).is_some_and(|street| street.ends_with('.'));
        let address = match scheme {
            "https" if !is_here => Self { far: true, host, port: port.unwrap_or(443) },
            // Without a seal nothing leaves this Mac.
            "http" if is_here => Self { far: false, host: NAME.to_owned(), port: port? },
            _ => return None,
        };
        Some((address, code.to_owned()))
    }

    /// As a browser writes it into `Host`.
    pub fn as_host(&self) -> String {
        if self.far && self.port == 443 { self.host.clone() } else { format!("{}:{}", self.host, self.port) }
    }
}

/// The other one has said no, in its own words.
#[derive(Debug)]
pub struct Refusal {
    pub status: StatusCode,
    pub code: String,
    problem: String,
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(&self.problem)
    }
}

impl std::error::Error for Refusal {}

impl Refusal {
    fn of(status: StatusCode, said: &[u8]) -> Self {
        let said: Value = serde_json::from_slice(said).unwrap_or_default();
        let short = |name: &str, most: usize, fits: fn(&char) -> bool| {
            said[name].as_str().unwrap_or_default().chars().filter(fits).take(most).collect::<String>()
        };
        let problem = short("problem", 300, |letter| !letter.is_control());
        let problem = if problem.is_empty() { strange().to_owned() } else { problem };
        Self { status, code: short("code", 40, |letter| letter.is_ascii_lowercase() || *letter == '_'), problem }
    }

    /// For the log: what it has said in words of its own does not get in there.
    pub fn without_words(&self) -> String {
        format!("{} {}", self.status.as_u16(), self.code)
    }
}

fn silent() -> &'static str {
    word!("Тот Mac не отвечает", "That Mac does not answer")
}

fn strange() -> &'static str {
    word!("Тот Mac ответил так, что не понять", "That Mac has answered something that makes no sense")
}

/// What is asked over a line, and over a new one when the first has died meanwhile.
pub struct Question<'a> {
    pub method: Method,
    /// One that we have put together ourselves. Nothing that the other one says leads anywhere.
    pub path: &'a str,
    pub kind: &'static str,
    pub body: Bytes,
    /// So many bytes the answer may have.
    pub most: usize,
}

impl<'a> Question<'a> {
    pub fn in_words(method: Method, path: &'a str, said: &Value) -> Result<Self> {
        let body = if said.is_null() { Bytes::new() } else { serde_json::to_vec(said)?.into() };
        Ok(Self { method, path, kind: "application/json", body, most: LARGEST_WORDS })
    }

    /// For something that is no words, so it may be as large as a file.
    pub fn for_a_file(path: &'a str) -> Self {
        Self { method: Method::GET, path, kind: "application/json", body: Bytes::new(), most: LARGEST_FILE }
    }
}

pub fn understood<T: DeserializeOwned>(answer: &[u8]) -> Result<T> {
    serde_json::from_slice(answer).context(strange())
}

pub struct Way {
    sender: SendRequest<Full<Bytes>>,
    host: HeaderValue,
    /// What we were given when we came in.
    token: Option<HeaderValue>,
    /// The one that was shown to us, as `helpers/tunnel/seal.go` calls it. None where nothing is sealed.
    certificate: Option<String>,
}

impl Way {
    pub async fn open(address: &Address) -> Result<Self> {
        let at = if address.far { address.host.as_str() } else { "127.0.0.1" };
        let found = timeout(CONNECTS, lookup_host((at, address.port))).await.context(silent())?.context(silent())?;
        let mut places: Vec<SocketAddr> = found.collect();
        // Behind some VPNs a place of the newer kind says yes at once and leads nowhere.
        places.sort_by_key(SocketAddr::is_ipv6);
        let mut problem = None;
        for place in places.into_iter().take(MOST_PLACES) {
            match timeout(CONNECTS, reach(address, place)).await.context(silent()).flatten() {
                Ok((sender, certificate)) => {
                    let host = HeaderValue::from_str(&address.as_host())?;
                    return Ok(Self { sender, host, token: None, certificate });
                }
                Err(why) => problem = problem.or(Some(why)),
            }
        }
        Err(problem.context(silent())?)
    }

    /// A line that is there already, as if this certificate had been shown on it.
    #[cfg(test)]
    pub async fn over(line: TcpStream, address: &Address, certificate: Option<String>) -> Result<Self> {
        let host = HeaderValue::from_str(&address.as_host())?;
        Ok(Self { sender: talk(line).await?, host, token: None, certificate })
    }

    pub fn certificate(&self) -> Option<&String> {
        self.certificate.as_ref()
    }

    pub fn comes_in(&mut self, token: &str) -> Result<()> {
        let mut said = HeaderValue::from_str(&format!("{}{token}", crate::mac::SAYS))?;
        said.set_sensitive(true);
        self.token = Some(said);
        Ok(())
    }

    /// Whether the other end is still there, as far as one can tell from here.
    pub fn is_open(&self) -> bool {
        !self.sender.is_closed()
    }

    /// `part`: of a file, as the page has asked for it.
    pub async fn send(&mut self, question: &Question<'_>, part: Option<&HeaderValue>) -> Result<Response<Incoming>> {
        let Question { method, path, kind, body, .. } = question;
        let mut request = Request::builder().method(method.clone()).uri(*path).body(Full::new(body.clone()))?;
        let headers = request.headers_mut();
        headers.insert(header::HOST, self.host.clone());
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
        headers.insert("x-gorynych", HeaderValue::from_static("1"));
        if let Some(part) = part {
            headers.insert(header::RANGE, part.clone());
        }
        if let Some(token) = &self.token {
            headers.insert(header::AUTHORIZATION, token.clone());
        }
        let sent = async {
            self.sender.ready().await?;
            self.sender.send_request(request).await
        };
        timeout(ANSWERS, sent).await.context(silent())?.context(silent())
    }

    /// What it says to that, and what stands above it.
    pub async fn whole(&mut self, question: &Question<'_>) -> Result<(HeaderMap, Bytes)> {
        let answer = self.send(question, None).await?;
        let headers = answer.headers().clone();
        Ok((headers, whole(answer, question.most).await?))
    }

    /// Of one that has not shown yet who it is.
    pub async fn ask_a_stranger<T: DeserializeOwned>(&mut self, path: &str, said: &Value) -> Result<T> {
        let question = Question { most: LARGEST_FROM_A_STRANGER, ..Question::in_words(Method::POST, path, said)? };
        understood(&self.whole(&question).await?.1)
    }
}

/// `%D0%9F` and the like in an address. `None` when it is no such thing.
pub fn decoded(text: &str) -> Option<String> {
    let (mut bytes, mut rest) = (Vec::new(), text.bytes());
    while let Some(one) = rest.next() {
        if one == b'%' {
            let code = [rest.next()?, rest.next()?];
            bytes.push(u8::from_str_radix(std::str::from_utf8(&code).ok()?, 16).ok()?);
        } else {
            bytes.push(one);
        }
    }
    String::from_utf8(bytes).ok()
}

/// How the other one calls a file that it hands over. Only a name: whatever would lead somewhere is taken out of it.
pub fn name_in(headers: &HeaderMap) -> Option<String> {
    let said = headers.get(header::CONTENT_DISPOSITION)?.to_str().ok()?;
    let (_, name) = said.split_once("filename*=UTF-8''")?;
    let is_plain = |letter: &char| !letter.is_control() && !"/\\:".contains(*letter);
    let name: String = decoded(name)?.chars().filter(is_plain).take(120).collect();
    (!name.trim_matches(['.', ' ']).is_empty()).then_some(name)
}

/// What a browser may show of a file as it is. The rest is only handed over.
const SHOWN: &[&str] = &["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"];

/// Piece by piece, for a film may be larger than the memory. Of its headers only these are believed, and each only when it is
/// one of those that we would write ourselves.
pub async fn hand_on(way: Way, answer: Response<Incoming>) -> Result<Response<Body>> {
    let status = answer.status();
    if !status.is_success() {
        // It says why, and that is an error.
        whole(answer, LARGEST_WORDS).await?;
        bail!(strange());
    }
    let (parts, body) = answer.into_parts();
    let said = |name: header::HeaderName| parts.headers.get(name).and_then(|value| value.to_str().ok());
    let kind = said(header::CONTENT_TYPE).unwrap_or_default();
    let is_shown = !said(header::CONTENT_DISPOSITION).is_some_and(|how| how.starts_with("attachment"))
        && (SHOWN.contains(&kind) || ["audio/", "video/"].iter().any(|begin| is_plain_kind(kind, begin)));
    let name = name_in(&parts.headers).unwrap_or_else(|| word!("Файл", "File").to_owned());
    // The connection lives as long as something still comes over it.
    let mut handed = Response::new(Body::from_stream(futures_util::stream::unfold((way, body), pieces)));
    *handed.status_mut() = if status == StatusCode::PARTIAL_CONTENT { status } else { StatusCode::OK };
    let headers = handed.headers_mut();
    let kind =
        if is_shown { HeaderValue::from_str(kind)? } else { HeaderValue::from_static("application/octet-stream") };
    headers.insert(header::CONTENT_TYPE, kind);
    let named = if is_shown { files::shown(&name)? } else { files::attached(&name)? };
    headers.insert(header::CONTENT_DISPOSITION, named);
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    for name in [header::CONTENT_LENGTH, header::CONTENT_RANGE] {
        let is_number = |value: &&HeaderValue| {
            value
                .to_str()
                .is_ok_and(|said| said.trim_start_matches("bytes ").bytes().all(|one| b"0123456789-/".contains(&one)))
        };
        if let Some(value) = parts.headers.get(&name).filter(is_number) {
            headers.insert(name, value.clone());
        }
    }
    papers::lock(headers, is_shown);
    Ok(handed)
}

/// `video/mp4`, and not a word more.
fn is_plain_kind(kind: &str, begin: &str) -> bool {
    kind.strip_prefix(begin).is_some_and(|rest| {
        !rest.is_empty() && rest.bytes().all(|one| one.is_ascii_alphanumeric() || b".-+".contains(&one))
    })
}

async fn pieces((way, mut body): (Way, Incoming)) -> Option<(std::io::Result<Bytes>, (Way, Incoming))> {
    loop {
        let frame = timeout(ANSWERS, body.frame()).await.ok()??;
        match frame {
            Ok(frame) => match frame.into_data() {
                Ok(data) => return Some((Ok(data), (way, body))),
                Err(_) => continue,
            },
            Err(why) => return Some((Err(std::io::Error::other(why)), (way, body))),
        }
    }
}

/// The whole answer, if it was a yes. One that is longer than it may be is none.
async fn whole(answer: Response<Incoming>, most: usize) -> Result<Bytes> {
    let status = answer.status();
    let read = timeout(HANDS_OVER, Limited::new(answer.into_body(), most).collect()).await.context(silent())?;
    let bytes = read.map_err(|_| anyhow::anyhow!(strange()))?.to_bytes();
    // Also when it wants to lead us somewhere else.
    ensure!(status.is_success(), Refusal::of(status, &bytes));
    Ok(bytes)
}

async fn reach(address: &Address, place: SocketAddr) -> Result<(SendRequest<Full<Bytes>>, Option<String>)> {
    let line = TcpStream::connect(place).await.context(silent())?;
    let _ = line.set_nodelay(true);
    if !address.far {
        return Ok((talk(line).await?, None));
    }
    let (line, certificate) = sealed(line, &address.host, native_tls::TlsConnector::new()?).await?;
    Ok((talk(line).await?, Some(certificate)))
}

/// This Mac believes whoever its system believes, and an employer can add somebody to that. So it is noted who has shown what.
async fn sealed(line: TcpStream, host: &str, seal: native_tls::TlsConnector) -> Result<(TlsStream<TcpStream>, String)> {
    let line = tokio_native_tls::TlsConnector::from(seal).connect(host, line).await.context(silent())?;
    let shown = line.get_ref().peer_certificate()?.context(strange())?.to_der()?;
    Ok((line, face::encode(&Sha256::digest(shown))))
}

async fn talk<T: AsyncRead + AsyncWrite + Send + Unpin + 'static>(line: T) -> Result<SendRequest<Full<Bytes>>> {
    let (sender, connection) = http1::handshake(TokioIo::new(line)).await.context(silent())?;
    // It ends when nobody holds the other half any more.
    tokio::spawn(async move {
        let _ = connection.await;
    });
    Ok(sender)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CODE: &str = "0123456789abcdef0123456789abcdef01234567";

    #[test]
    fn a_link_leads_to_a_sealed_address_or_to_this_very_mac() {
        let of = |link: &str| Address::of_link(link).map(|(address, code)| (address.far, address.as_host(), code));
        let code = || CODE.to_owned();
        assert_eq!(
            of(&format!(" https://gorynych.tail1.ts.net/connect#{CODE}\n")),
            Some((true, "gorynych.tail1.ts.net".into(), code()))
        );
        assert_eq!(
            of(&format!("https://Mac.example:8443/connect#{CODE}")),
            Some((true, "mac.example:8443".into(), code()))
        );
        assert_eq!(
            of(&format!("http://gorynych.localhost:8801/connect#{CODE}")),
            Some((false, "gorynych.localhost:8801".into(), code()))
        );
        for link in [
            // Without a seal it would go over the net for everybody to read.
            format!("http://gorynych.tail1.ts.net/connect#{CODE}"),
            format!("http://192.168.0.7:8800/connect#{CODE}"),
            format!("https://localhost:8800/connect#{CODE}"),
            format!("https://me:secret@gorynych.ts.net/connect#{CODE}"),
            format!("https://gorynych.ts.net/elsewhere#{CODE}"),
            format!("https://gorynych.ts.net/connect#{CODE}&more"),
            "https://claude.ai/code/session_01".into(),
            "gorynych.ts.net".into(),
        ] {
            assert_eq!(of(&link), None, "{link}");
        }
    }

    /// By hand: `cargo test -p gorynych --lib -- --ignored --nocapture sealed`. The other tests go from this Mac to this Mac, and there
    /// nothing is sealed.
    #[tokio::test]
    #[ignore = "asks www.apple.com for a page that everybody may read"]
    async fn a_sealed_line_is_opened_only_to_whoever_can_show_that_name() {
        let at = |host: &str| Address { far: true, host: host.to_owned(), port: 443 };
        let mut way = Way::open(&at("www.apple.com")).await.unwrap();
        let question = Question::in_words(Method::GET, "/robots.txt", &Value::Null).unwrap();
        let (headers, page) = way.whole(&question).await.unwrap();
        println!("{} bytes, {:?}", page.len(), headers.get(header::CONTENT_TYPE));
        assert!(page.len() > 100 && way.is_open(), "the same line is good for the next question");
        let place = lookup_host(("www.apple.com", 443)).await.unwrap().find(SocketAddr::is_ipv4).unwrap().ip();
        let problem = Way::open(&at(&place.to_string())).await.err().expect("nobody has a certificate for a number");
        println!("{problem:#}");
    }

    /// `openssl` sits at the other end with a certificate that nobody but this test believes. All of it stays on this computer.
    #[tokio::test]
    async fn what_is_shown_on_a_sealed_line_is_known_by_its_sum() {
        let dir = tempfile::tempdir().unwrap();
        let openssl = |words: &str| {
            let mut run = std::process::Command::new("openssl");
            run.args(words.split(' ')).current_dir(dir.path()).stdin(std::process::Stdio::null());
            run.stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            run
        };
        let about = "[req]\ndistinguished_name=n\nx509_extensions=x\nprompt=no\n[n]\nCN=mac.example\n[x]\nsubjectAltName=DNS:mac.example\n\
            extendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:true\n";
        std::fs::write(dir.path().join("about"), about).unwrap();
        let make = "req -x509 -newkey rsa:2048 -nodes -days 30 -sha256 -config about -keyout key.pem -out shown.pem";
        assert!(openssl(make).status().unwrap().success());
        assert!(openssl("x509 -in shown.pem -outform der -out shown.der").status().unwrap().success());
        let [pem, der] = ["shown.pem", "shown.der"].map(|name| std::fs::read(dir.path().join(name)).unwrap());
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let mut other =
            openssl(&format!("s_server -accept {port} -cert shown.pem -key key.pem -quiet -www")).spawn().unwrap();
        let line = async || loop {
            match TcpStream::connect(("127.0.0.1", port)).await {
                Ok(line) => return line,
                Err(_) => tokio::time::sleep(Duration::from_millis(20)).await,
            }
        };
        let believes = |builder: &mut native_tls::TlsConnectorBuilder| builder.build().unwrap();
        let root = native_tls::Certificate::from_pem(&pem).unwrap();
        let known = believes(native_tls::TlsConnector::builder().add_root_certificate(root));
        let met = timeout(Duration::from_secs(20), async {
            let shown = sealed(line().await, "mac.example", known).await.map(|(_, shown)| shown);
            let stranger =
                sealed(line().await, "mac.example", believes(&mut native_tls::TlsConnector::builder())).await;
            (shown, stranger.is_err())
        });
        let met = met.await;
        let _ = (other.kill(), other.wait());
        let (shown, is_refused) = met.unwrap();
        assert_eq!(shown.unwrap(), face::encode(&Sha256::digest(der)));
        assert!(is_refused, "nobody believes it otherwise");
    }

    #[test]
    fn a_file_keeps_its_name_and_nothing_that_leads_elsewhere() {
        let of = |said: &str| {
            let said = HeaderValue::from_str(said).unwrap();
            name_in(&HeaderMap::from_iter([(header::CONTENT_DISPOSITION, said)]))
        };
        assert_eq!(of("attachment; filename*=UTF-8''%D0%9F%D0%BB%D0%B0%D0%BD.pdf").as_deref(), Some("План.pdf"));
        assert_eq!(of("attachment; filename*=UTF-8''..%2F..%2F.zshrc%0A").as_deref(), Some(".....zshrc"));
        for said in [
            "inline",
            "attachment; filename*=UTF-8''%",
            "attachment; filename*=UTF-8''%FF",
            "attachment; filename*=UTF-8''..",
        ] {
            assert_eq!(of(said), None, "{said}");
        }
    }

    #[test]
    fn a_no_is_short_and_in_words() {
        let no = Refusal::of(StatusCode::GONE, br#"{"code":"bad_link","problem":"old"}"#);
        assert_eq!((no.code.as_str(), no.to_string().as_str()), ("bad_link", "old"));
        let long = Refusal::of(StatusCode::GONE, format!(r#"{{"problem":"{}"}}"#, "x".repeat(9000)).as_bytes());
        assert_eq!(long.to_string().len(), 300);
        assert_eq!(Refusal::of(StatusCode::FOUND, b"<html>").to_string(), strange());
        let sly = Refusal::of(StatusCode::GONE, br#"{"code":"old\n[error] all is lost","problem":"a\nb"}"#);
        assert_eq!((sly.without_words().as_str(), sly.to_string().as_str()), ("410 olderrorallislost", "ab"));
    }
}
