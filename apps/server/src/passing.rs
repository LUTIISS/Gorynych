//! What goes between a browser far away and a site on this Mac (`sites.rs`). The site hears that somebody has come from this Mac: servers for work in
//! progress let in nobody else. And the browser hears nothing from the site about what belongs to our page: both have the same name, and for
//! cookies, certificates and the like a browser does not look at the port.

use std::future::Future;
use std::net::SocketAddr;
use std::time::Duration;

use anyhow::Result;
use axum::body::Body;
use axum::http::header::{self, HeaderName};
use axum::http::{HeaderMap, HeaderValue, Request, StatusCode, Uri};
use axum::response::Response;
use futures_util::StreamExt as _;
use http_body_util::BodyExt as _;
use hyper::client::conn::http1;
use hyper_util::rt::TokioIo;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;

/// A server on this Mac answers at once, or nobody is there.
const TO_CONNECT: Duration = Duration::from_secs(5);

/// About one line and not about what goes over it.
const OF_ONE_LINE: [HeaderName; 9] = [
    header::CONNECTION,
    HeaderName::from_static("keep-alive"),
    HeaderName::from_static("proxy-connection"),
    header::PROXY_AUTHENTICATE,
    header::PROXY_AUTHORIZATION,
    header::TE,
    header::TRAILER,
    header::TRANSFER_ENCODING,
    header::UPGRADE,
];

/// With these a site would decide for everything that has our name: the cookies of our page, how it is reached, and where.
const OF_THE_WHOLE_NAME: [HeaderName; 4] = [
    HeaderName::from_static("clear-site-data"),
    header::STRICT_TRANSPORT_SECURITY,
    HeaderName::from_static("alt-svc"),
    header::PUBLIC_KEY_PINS,
];

/// How a site is called on both sides.
pub struct Names {
    /// `https://mac.example.ts.net:8443`, as the browser knows it.
    pub outside: String,
    pub port: u16,
}

impl Names {
    /// As it is called on this Mac.
    fn home(&self) -> String {
        format!("http://localhost:{}", self.port)
    }

    /// An address of ours, as the site knows it. Anybody else's stays as it is.
    fn homewards(&self, address: &HeaderValue) -> Option<HeaderValue> {
        let rest = address.to_str().ok()?.strip_prefix(&self.outside)?;
        HeaderValue::from_str(&format!("{}{rest}", self.home())).ok()
    }

    /// Where the site leads, when that is the site itself: the same without a name, which is good on both sides.
    fn outwards(&self, address: &HeaderValue) -> Option<HeaderValue> {
        let (_, rest) = std::str::from_utf8(address.as_bytes()).ok()?.split_once("://")?;
        let (name, way) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
        let (host, port) = name.rsplit_once(':')?;
        let is_here = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].contains(&host) && port == self.port.to_string();
        let way = if way.starts_with('/') { way.to_owned() } else { format!("/{way}") };
        is_here.then(|| HeaderValue::from_bytes(way.as_bytes()).ok()).flatten()
    }
}

/// Cookies of this app: those of our page under its names of all times, and that of the door itself.
fn is_ours(cookie: &[u8]) -> bool {
    let cookie = String::from_utf8_lossy(cookie);
    let name = cookie.split('=').next().unwrap_or_default().trim();
    let name = name.strip_prefix("__Host-").or_else(|| name.strip_prefix("__Secure-")).unwrap_or(name);
    ["gorynych", "fugue"].iter().any(|ours| name.eq_ignore_ascii_case(ours)) || name.starts_with("gorynych-")
}

fn drop_what_is_of_one_line(headers: &mut HeaderMap) {
    let named: Vec<HeaderName> = headers
        .get_all(header::CONNECTION)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|names| names.split(','))
        .filter_map(|name| name.trim().parse().ok())
        .collect();
    for name in OF_ONE_LINE.iter().chain(&named) {
        headers.remove(name);
    }
}

/// As the site would hear it from a browser on this Mac.
fn to_the_site(request: &mut Request<Body>, names: &Names, is_changing: bool) {
    let way = request.uri().path_and_query().map_or("/", |way| way.as_str());
    *request.uri_mut() = way.parse().unwrap_or(Uri::from_static("/"));
    *request.version_mut() = axum::http::Version::HTTP_11;
    let headers = request.headers_mut();
    let speech = headers.get(header::UPGRADE).cloned();
    drop_what_is_of_one_line(headers);
    if let Some(speech) = speech.filter(|_| is_changing) {
        headers.insert(header::CONNECTION, HeaderValue::from_static("upgrade"));
        headers.insert(header::UPGRADE, speech);
    }
    let host = HeaderValue::from_str(&format!("localhost:{}", names.port)).expect("only letters");
    headers.insert(header::HOST, host);
    for name in [header::ORIGIN, header::REFERER] {
        if let Some(address) = headers.get(&name).and_then(|address| names.homewards(address)) {
            headers.insert(name, address);
        }
    }
    // As bytes: a cookie of a site may have any letters in it.
    let lines: Vec<HeaderValue> = headers.get_all(header::COOKIE).iter().cloned().collect();
    let all = lines.iter().flat_map(|line| line.as_bytes().split(|letter| *letter == b';')).map(<[u8]>::trim_ascii);
    let theirs: Vec<&[u8]> = all.filter(|cookie| !cookie.is_empty() && !is_ours(cookie)).collect();
    headers.remove(header::COOKIE);
    if let Ok(theirs) = HeaderValue::from_bytes(&theirs.join(&b"; "[..]))
        && !theirs.is_empty()
    {
        headers.insert(header::COOKIE, theirs);
    }
}

/// A cookie for `localhost` would not be kept under another name, so that part is left out. One of ours is nobody's to give.
fn cookie_outwards(said: &HeaderValue) -> Option<HeaderValue> {
    let said = Some(said.as_bytes()).filter(|said| !is_ours(said))?;
    let is_about_a_name = |part: &&[u8]| part.trim_ascii_start().to_ascii_lowercase().starts_with(b"domain=");
    let kept: Vec<&[u8]> = said.split(|letter| *letter == b';').filter(|part| !is_about_a_name(part)).collect();
    HeaderValue::from_bytes(&kept.join(&b";"[..])).ok()
}

fn from_the_site(headers: &mut HeaderMap, names: &Names) {
    for name in &OF_THE_WHOLE_NAME {
        headers.remove(name);
    }
    if let Some(way) = headers.get(header::LOCATION).and_then(|address| names.outwards(address)) {
        headers.insert(header::LOCATION, way);
    }
    let cookies: Vec<HeaderValue> = headers.get_all(header::SET_COOKIE).iter().filter_map(cookie_outwards).collect();
    headers.remove(header::SET_COOKIE);
    for cookie in cookies {
        headers.append(header::SET_COOKIE, cookie);
    }
    // The face is asked for by a name as well, and a site could ask for the key to our page.
    // In the place of what the site says there: browsers read all of these headers as one, and a mistake in it would make ours void.
    let no_keys = "publickey-credentials-get=(), publickey-credentials-create=()";
    headers.insert("permissions-policy", HeaderValue::from_static(no_keys));
}

async fn reach(places: &[SocketAddr]) -> Result<TcpStream> {
    let mut last = None;
    for place in places {
        match tokio::time::timeout(TO_CONNECT, TcpStream::connect(place)).await {
            Ok(Ok(line)) => return Ok(line),
            Ok(Err(why)) => last = Some(why.into()),
            Err(why) => last = Some(why.into()),
        }
    }
    Err(last.unwrap_or_else(|| anyhow::anyhow!("nowhere to ask")))
}

/// Why nothing has come from a site.
#[derive(Debug)]
pub enum Silence {
    Nobody,
    /// Somebody is there, and it is no site.
    Strange,
}

/// Asks the site and gives its answer, for as long as `until` has not come: whoever was sent away hears nothing more, also not over a line that is open.
pub async fn ask(
    places: &[SocketAddr],
    names: &Names,
    mut request: Request<Body>,
    until: impl Future<Output = ()> + Send + 'static,
) -> Result<Response, Silence> {
    // Live pages speak both ways over one line (WebSocket).
    let is_changing = request.headers().contains_key(header::UPGRADE);
    let browser = hyper::upgrade::on(&mut request);
    to_the_site(&mut request, names, is_changing);
    let line = reach(places).await.map_err(|_| Silence::Nobody)?;
    let (mut sender, line) = http1::handshake(TokioIo::new(line)).await.map_err(|_| Silence::Nobody)?;
    tokio::spawn(line.with_upgrades());
    let mut answer = sender.send_request(request).await.map_err(|_| Silence::Strange)?;

    if answer.status() == StatusCode::SWITCHING_PROTOCOLS && is_changing {
        let site = hyper::upgrade::on(&mut answer);
        tokio::spawn(async move {
            let speaks = async {
                if let Ok((browser, site)) = tokio::try_join!(browser, site) {
                    speak(TokioIo::new(browser), TokioIo::new(site)).await;
                }
            };
            tokio::select! {
                () = speaks => {}
                () = until => {}
            }
        });
        from_the_site(answer.headers_mut(), names);
        return Ok(answer.map(|_| Body::empty()));
    }
    drop_what_is_of_one_line(answer.headers_mut());
    from_the_site(answer.headers_mut(), names);
    let until = Box::pin(until);
    Ok(answer.map(|body| Body::from_stream(body.into_data_stream().take_until(until))))
}

/// Until one of the two has gone. A site that keeps its half open would hold the line of a phone that is not there any more.
async fn speak(browser: impl AsyncRead + AsyncWrite, site: impl AsyncRead + AsyncWrite) {
    let (mut from_browser, mut to_browser) = tokio::io::split(browser);
    let (mut from_site, mut to_site) = tokio::io::split(site);
    tokio::select! {
        _ = tokio::io::copy(&mut from_browser, &mut to_site) => {}
        _ = tokio::io::copy(&mut from_site, &mut to_browser) => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names() -> Names {
        Names { outside: "https://mac.example.ts.net:8443".into(), port: 5173 }
    }

    fn all<'a>(headers: &'a HeaderMap, name: &str) -> Vec<&'a str> {
        headers.get_all(name).iter().map(|value| value.to_str().unwrap()).collect()
    }

    #[test]
    fn a_site_hears_a_browser_of_this_mac_and_never_a_cookie_of_ours() {
        let request = Request::get("https://mac.example.ts.net:8443/shop?page=2")
            .header("host", "mac.example.ts.net:8443")
            .header("origin", "https://mac.example.ts.net:8443")
            .header("referer", "https://mac.example.ts.net:8443/shop")
            .header("cookie", "gorynych=secret; cart=3; __Host-gorynych-site=secret")
            .header("cookie", "fugue=secret; theme=dark; city=Москва; __Host-Gorynych=secret".as_bytes())
            .header("connection", "keep-alive, x-own")
            .header("x-own", "1")
            .header("upgrade", "h2c")
            .header("accept", "text/html");
        let mut request = request.body(Body::empty()).unwrap();
        to_the_site(&mut request, &names(), false);
        assert_eq!(request.uri(), "/shop?page=2");
        let headers = request.headers();
        assert_eq!(all(headers, "host"), ["localhost:5173"]);
        assert_eq!(all(headers, "origin"), ["http://localhost:5173"]);
        assert_eq!(all(headers, "referer"), ["http://localhost:5173/shop"]);
        assert_eq!(headers["cookie"], "cart=3; theme=dark; city=Москва".as_bytes());
        assert_eq!(all(headers, "accept"), ["text/html"]);
        for name in ["connection", "x-own", "upgrade"] {
            assert!(!headers.contains_key(name), "{name}");
        }
    }

    #[test]
    fn a_page_of_somebody_else_does_not_pass_for_the_site() {
        for (said, heard) in [
            ("https://evil.example", "https://evil.example"),
            ("null", "null"),
            ("https://mac.example.ts.net", "https://mac.example.ts.net"),
        ] {
            let mut request = Request::post("/").header("origin", said).body(Body::empty()).unwrap();
            to_the_site(&mut request, &names(), false);
            assert_eq!(all(request.headers(), "origin"), [heard]);
        }
    }

    #[test]
    fn a_live_page_may_change_the_line_and_a_usual_one_may_not() {
        let mut request = Request::get("/")
            .header("connection", "Upgrade")
            .header("upgrade", "websocket")
            .header("sec-websocket-key", "abc")
            .body(Body::empty())
            .unwrap();
        to_the_site(&mut request, &names(), true);
        let headers = request.headers();
        assert_eq!((all(headers, "connection"), all(headers, "upgrade")), (vec!["upgrade"], vec!["websocket"]));
        assert_eq!(all(headers, "sec-websocket-key"), ["abc"]);
    }

    #[test]
    fn a_site_says_nothing_that_counts_for_our_page_as_well() {
        let mut headers = HeaderMap::new();
        for (name, value) in [
            ("set-cookie", "session=1; Path=/; Domain=localhost; HttpOnly"),
            ("set-cookie", "gorynych=stolen; Path=/api"),
            ("set-cookie", " __Host-gorynych-site=stolen; Path=/; Secure"),
            ("set-cookie", "FUGUE=stolen"),
            ("set-cookie", "gorynych_theme=dark"),
            ("clear-site-data", "\"cookies\""),
            ("strict-transport-security", "max-age=0"),
            ("alt-svc", "h3=\":443\""),
            ("content-type", "text/html"),
            // A mistake in it, and browsers would drop the whole of it with ours.
            ("permissions-policy", "camera=("),
        ] {
            headers.append(name.parse::<HeaderName>().unwrap(), value.parse().unwrap());
        }
        from_the_site(&mut headers, &names());
        assert_eq!(all(&headers, "set-cookie"), ["session=1; Path=/; HttpOnly", "gorynych_theme=dark"]);
        assert_eq!(all(&headers, "content-type"), ["text/html"]);
        assert_eq!(
            all(&headers, "permissions-policy"),
            ["publickey-credentials-get=(), publickey-credentials-create=()"]
        );
        for name in ["clear-site-data", "strict-transport-security", "alt-svc"] {
            assert!(!headers.contains_key(name), "{name}");
        }
    }

    #[test]
    fn a_site_may_give_a_cookie_with_any_letters_in_it() {
        let said = HeaderValue::from_bytes("city=Москва; Domain=localhost; Path=/".as_bytes()).unwrap();
        assert_eq!(cookie_outwards(&said).unwrap(), "city=Москва; Path=/".as_bytes());
    }

    #[tokio::test]
    async fn a_live_line_ends_when_the_phone_is_gone_also_if_the_site_keeps_its_half() {
        let ((phone, browser), (ours, _site)) = (tokio::io::duplex(64), tokio::io::duplex(64));
        drop(phone);
        let ends = tokio::time::timeout(Duration::from_secs(5), speak(browser, ours));
        ends.await.expect("it is held for a phone that is not there");
    }

    #[test]
    fn a_site_that_leads_to_itself_does_so_from_far_away_too() {
        let led = |to: &str| {
            let to = HeaderValue::from_bytes(to.as_bytes()).unwrap();
            let mut headers = HeaderMap::from_iter([(header::LOCATION, to)]);
            from_the_site(&mut headers, &names());
            String::from_utf8(headers[header::LOCATION].as_bytes().to_vec()).unwrap()
        };
        for (said, heard) in [
            ("http://localhost:5173/login?next=%2F", "/login?next=%2F"),
            ("http://127.0.0.1:5173", "/"),
            ("https://[::1]:5173?a=1", "/?a=1"),
            ("/shop", "/shop"),
            ("http://localhost:5173/витрина", "/витрина"),
            ("http://localhost:51730/", "http://localhost:51730/"),
            ("http://localhost:3000/", "http://localhost:3000/"),
            ("https://github.com/login", "https://github.com/login"),
            ("http://localhost:5173.evil.example/", "http://localhost:5173.evil.example/"),
        ] {
            assert_eq!(led(said), heard);
        }
    }
}
