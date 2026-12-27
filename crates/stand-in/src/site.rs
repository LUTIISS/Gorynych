//! Plays a site in the making, for whoever wants to see one of this Mac on a phone (`apps/server/src/sites.rs`). It tells in its answer what it has
//! heard, and says itself what no site may say about our page. `/moved` leads elsewhere, `/forever` has no end, `/socket` changes the line and
//! gives back whatever comes over it. With the file `no-site` in its folder it answers in the way of something that is no site at all, and as long as
//! there is a file `thinks` it says nothing.

use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

use serde_json::{Map, Value, json};

/// Not quite for ever, if a test forgets it.
pub fn serve(door: TcpListener) {
    let port = door.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for line in door.incoming().flatten() {
            std::thread::spawn(move || drop(answer(line, port)));
        }
    });
    std::thread::sleep(Duration::from_secs(120));
}

fn answer(mut line: TcpStream, port: u16) -> std::io::Result<()> {
    let mut heard = BufReader::new(line.try_clone()?);
    let mut first = String::new();
    heard.read_line(&mut first)?;
    if std::path::Path::new("no-site").exists() {
        return line.write_all(b"-ERR unknown command\r\n");
    }
    let mut words = first.split_whitespace().map(str::to_owned);
    let (method, way) = (words.next().unwrap_or_default(), words.next().unwrap_or_default());
    let mut headers = Map::new();
    loop {
        let mut header = String::new();
        heard.read_line(&mut header)?;
        let Some((name, value)) = header.trim_end().split_once(": ") else { break };
        headers.insert(name.to_lowercase(), json!(value));
    }
    while std::path::Path::new("thinks").exists() {
        std::thread::sleep(Duration::from_millis(5));
    }
    let length = headers.get("content-length").and_then(Value::as_str).and_then(|size| size.parse().ok());
    let mut body = vec![0; length.unwrap_or(0)];
    heard.read_exact(&mut body)?;
    match way.as_str() {
        "/moved" => write!(
            line,
            "HTTP/1.1 302 Found\r\nLocation: http://localhost:{port}/there\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        ),
        "/forever" => {
            write!(line, "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")?;
            loop {
                line.write_all(b"4\r\nmore\r\n")?;
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        "/socket" => {
            let speech = headers.get("upgrade").and_then(Value::as_str).unwrap_or("nothing");
            write!(line, "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: {speech}\r\n\r\n")?;
            std::io::copy(&mut heard, &mut line).map(drop)
        }
        _ => {
            let told =
                json!({ "method": method, "way": way, "headers": headers, "body": String::from_utf8_lossy(&body) });
            let told = told.to_string();
            let says = "Content-Type: application/json\r\nSet-Cookie: session=1; Path=/; Domain=localhost\r\n\
                        Set-Cookie: gorynych=stolen; Path=/api\r\nClear-Site-Data: \"cookies\"\r\nConnection: close";
            write!(line, "HTTP/1.1 200 OK\r\n{says}\r\nContent-Length: {}\r\n\r\n{told}", told.len())
        }
    }
}
