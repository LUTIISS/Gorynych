//! The page for the moment when the real one does not open: what lives, what went wrong, and every chat in plain words, where one
//! can even go on. The service writes it by itself, and nothing of the built page is in it: whatever has broken that one must
//! not break this one as well.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Extension, Router};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use gorynych_core::health::{Disk, Health};
use gorynych_core::language::{self, Language};
use gorynych_core::log::{self, Entry};
use gorynych_core::{say, word};
use jiff::tz::TimeZone;
use jiff::{SignedDuration, Timestamp, ZonedDateTime};
use serde::Deserialize;
use sha2::{Digest as _, Sha256};

use crate::api::Refused;
use crate::files::attached;
use crate::guard::{Pass, WINDOW, pass};
use crate::{Door, Outside, Server};

const STYLE: &str = include_str!("plain.css");
const SCRIPT: &str = include_str!("plain.js");
/// Whoever holds the core for longer than this is what is wrong, and the page says so instead of waiting along.
const PATIENCE: Duration = Duration::from_secs(4);
const FIRST_MISTAKES: usize = 4;
/// Behind those.
const MOST_MISTAKES: usize = 30;
const FIRST_CHATS: usize = 8;
/// The parts of the page without which a chat is not to be read there at all.
const WHOLE_CHAT: [&str; 4] = ["app", "chat", "w", "thread"];
const MOST_ON_TOP: usize = 3;
const LATELY: SignedDuration = SignedDuration::from_hours(24);
/// In bytes. Below it the disk is worth a word (`room.rs`).
const LITTLE: u64 = 2_000_000_000;
const LIGHT_OF_THE_MAC: &str = "light dark";

type Shared = State<Arc<Server>>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/state", get(state))
        .route("/state/own.js", get(script))
        .route("/state/log", get(whole_log))
        .route("/state/chat/{id}", get(chat))
        .route("/state/chat/{id}/markdown", get(markdown))
}

async fn script() -> Response {
    ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-cache")], SCRIPT)
        .into_response()
}

/// What agents and people have written is never a part of the page.
pub fn safe(words: &str) -> String {
    let mut safe = String::with_capacity(words.len());
    for letter in words.chars() {
        match letter {
            '&' => safe.push_str("&amp;"),
            '<' => safe.push_str("&lt;"),
            '>' => safe.push_str("&gt;"),
            '"' => safe.push_str("&quot;"),
            '\'' => safe.push_str("&#39;"),
            letter => safe.push(letter),
        }
    }
    safe
}

/// The light that the person has chosen. Only to be asked while the core answers.
fn light(server: &Server) -> &'static str {
    match server.core.setting("theme").as_ref().and_then(|theme| theme.as_str()) {
        Some("dark") => "dark",
        Some("light") => "light",
        _ => LIGHT_OF_THE_MAC,
    }
}

fn whole(title: &str, body: &str, light: &str, goes_on: bool) -> Response {
    let lang = if language::now() == Language::Ru { "ru" } else { "en" };
    let goes_on = if goes_on { " data-goes-on" } else { "" };
    let page = format!(
        "<!doctype html><html lang=\"{lang}\" style=\"color-scheme: {light}\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\
         <link rel=\"icon\" href=\"/icons/icon.svg\"><title>{}</title><style>{STYLE}</style></head><body{goes_on}><main>{body}\
         <p id=\"said\" role=\"status\"></p></main><script src=\"/state/own.js\"></script></body></html>",
        safe(title)
    );
    ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], page).into_response()
}

/// A word instead of a site of this Mac (`sites.rs`). It stands at an address where nothing else of ours is. `comes_back`: it asks again after a while.
pub fn sign(status: StatusCode, title: &str, words: &str, comes_back: bool) -> Response {
    let lang = if language::now() == Language::Ru { "ru" } else { "en" };
    let again = if comes_back { "<meta http-equiv=\"refresh\" content=\"4\">" } else { "" };
    let page = format!(
        "<!doctype html><html lang=\"{lang}\"><head><meta charset=\"utf-8\">{again}\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\
         <title>{}</title><style>{STYLE}</style></head><body><main><h1>{}</h1><p>{}</p></main></body></html>",
        safe(title),
        safe(title),
        safe(words)
    );
    let rules = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
    let headers = [
        (header::CONTENT_TYPE, "text/html; charset=utf-8"),
        (header::CACHE_CONTROL, "no-store"),
        (header::CONTENT_SECURITY_POLICY, rules),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ];
    (status, headers, page).into_response()
}

/// A page of ours at an address where nothing else of ours is (`believe.rs`). Its script is a line of its own, and may ask at one other address.
pub fn with_a_script(title: &str, body: &str, script: &str, asks: &str) -> Response {
    let lang = if language::now() == Language::Ru { "ru" } else { "en" };
    let page = format!(
        "<!doctype html><html lang=\"{lang}\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\
         <title>{}</title><style>{STYLE}</style></head><body><main>{body}</main><script>{script}</script></body></html>",
        safe(title)
    );
    let own = STANDARD.encode(Sha256::digest(script));
    let rules = format!(
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-{own}'; connect-src {asks}; frame-ancestors 'none'; base-uri 'none'"
    );
    let headers = [
        (header::CONTENT_TYPE, "text/html; charset=utf-8".to_owned()),
        (header::CACHE_CONTROL, "no-store".to_owned()),
        (header::CONTENT_SECURITY_POLICY, rules),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
        (header::REFERRER_POLICY, "no-referrer".to_owned()),
    ];
    (headers, page).into_response()
}

/// For a browser of another account of this Mac (`whose.rs`), and for one that comes to us through a program of somebody else.
pub fn of_another_account() -> Response {
    let title = word!("Горыныч открыт в другой учётной записи", "Gorynych is open in another account");
    let words = word!(
        "Он впускает только программы той учётной записи этого Mac, в которой открыт.",
        "It lets in only the programs of the account of this Mac in which it is open."
    );
    let otherwise = word!(
        "Если это она и есть, между браузером и Горынычем стоит ещё одна программа: VPN, антивирус или фильтр рекламы. Выключи её на минуту или открой Горыныча в его окне.",
        "If this is that account, another program stands between the browser and Gorynych: a VPN, a virus scanner or an ad blocker. Switch it off for a minute, or open Gorynych in its own window."
    );
    let body = format!("<h1>{title}</h1><p>{words}</p><p class=\"quiet\">{otherwise}</p>");
    let mut page = whole(title, &body, LIGHT_OF_THE_MAC, false);
    *page.status_mut() = StatusCode::FORBIDDEN;
    page
}

/// For a browser on this Mac that comes by a name from before, or by the number of the port.
pub fn through_the_menu(server: &Server) -> Response {
    let title = word!("Открой Горыныча из его меню", "Open Gorynych from its menu");
    let (way, why) = if server.app.get().is_some() {
        (
            word!(
                "В меню «Горыныч» наверху экрана выбери «Открыть в браузере». Страница откроется сразу, входить не нужно.",
                "In the menu “Gorynych” at the top of the screen choose “Open in Browser”. The page opens at once, and there is nothing to sign in to."
            ),
            word!(
                "Так после каждого запуска: пока приложение закрыто, на его месте может ждать чужая программа, и по прежнему адресу она бы осталась.",
                "It is so after each start: while the app is closed a program of somebody else may wait in its place, and at the old address it would stay."
            ),
        )
    } else {
        (
            word!(
                "Набери в терминале gorynych link и открой ссылку.",
                "Type gorynych link in a terminal and open the link."
            ),
            word!("Она сработает один раз.", "It works once."),
        )
    };
    let body = format!("<h1>{title}</h1><p>{way}</p><p class=\"quiet\">{why}</p>");
    whole(title, &body, LIGHT_OF_THE_MAC, false)
}

/// Somebody has held the core for long. It knows as well who may come in, so nobody else is told more than this.
fn held() -> &'static str {
    word!(
        "Служба жива, но чаты не отвечают: кто-то занял их надолго. Если это не проходит, перезапусти Горыныча.",
        "The service is alive, but the chats do not answer: somebody has held them for long. If that does not pass, restart Gorynych."
    )
}

/// Only for whoever is let in to the real page.
async fn at_the_door(server: &Arc<Server>, door: Door, headers: &HeaderMap) -> Result<String, Response> {
    let (own, headers) = (server.clone(), headers.clone());
    let asked = tokio::task::spawn_blocking(move || pass(&own, door, &headers, false));
    match tokio::time::timeout(PATIENCE, asked).await {
        Ok(Ok(Pass::Yes(who))) => Ok(who),
        Err(_) => {
            let title = word!("Что сломалось", "What is broken");
            Err(whole(title, &format!("<h1>{title}</h1><p class=\"bad\">{}</p>", held()), LIGHT_OF_THE_MAC, false))
        }
        _ => {
            let title = word!("Сначала войди", "Sign in first");
            let words = word!(
                "Эту страницу видят только подключённые устройства.",
                "Only connected devices can see this page."
            );
            let way = word!("Открыть Горыныча", "Open Gorynych");
            let body =
                format!("<h1>{title}</h1><p>{words}</p><p class=\"row\"><a class=\"button\" href=\"/\">{way}</a></p>");
            Err(whole(title, &body, LIGHT_OF_THE_MAC, false))
        }
    }
}

/// How a part is. Not everything that is off is a mistake.
#[derive(Clone, Copy, PartialEq)]
enum Is {
    Well,
    Quiet,
    Broken,
}

/// A line about one part: how it is, in a word and not only in a color.
fn part(name: &str, is: Is, words: &str) -> String {
    let kind = match is {
        Is::Well => " class=\"good\"",
        Is::Quiet => "",
        Is::Broken => " class=\"bad\"",
    };
    format!("<li>{name}: <span{kind}>{}</span></li>", safe(words))
}

struct Known {
    id: String,
    title: String,
    updated: String,
    members: Vec<String>,
}

impl Known {
    /// Whether the log means this one. It has only the beginning of a name, that of a chat or of somebody in it.
    fn is(&self, name: &str) -> bool {
        self.id.starts_with(name) || self.members.iter().any(|member| member.starts_with(name))
    }

    fn plain(&self) -> String {
        format!("/state/chat/{}", safe(&self.id))
    }
}

struct Look {
    health: Health,
    disk: Disk,
    chats: Result<Vec<Known>, String>,
    light: &'static str,
}

fn look(server: &Server) -> Look {
    let chats = server.core.state().map(|state| state.chats).map_err(|problem| format!("{problem:#}"));
    let chats = chats.map(|chats| {
        let mut chats: Vec<_> = chats.into_iter().filter(|chat| chat.deleted_at.is_none()).collect();
        chats.sort_by(|one, other| other.updated_at.cmp(&one.updated_at));
        let known = chats.into_iter().map(|chat| Known {
            id: chat.id,
            title: Some(chat.title)
                .filter(|title| !title.trim().is_empty())
                .unwrap_or_else(|| word!("Без названия", "Untitled").into()),
            updated: chat.updated_at,
            members: chat.members.into_iter().map(|member| member.id).collect(),
        });
        known.collect()
    });
    Look { health: server.core.health(), disk: server.core.disk(), chats, light: light(server) }
}

async fn state(State(server): Shared, Extension(door): Extension<Door>, headers: HeaderMap) -> Response {
    let who = match at_the_door(&server, door, &headers).await {
        Ok(who) => who,
        Err(answer) => return answer,
    };
    let own = server.clone();
    let looked = tokio::task::spawn_blocking(move || look(&own));
    let looked = tokio::time::timeout(PATIENCE, looked).await.ok().and_then(Result::ok);
    let title = word!("Что сломалось", "What is broken");
    let mut body = format!("<h1>{title}</h1>");
    let version = env!("CARGO_PKG_VERSION");
    let since = looked.as_ref().map(|look| when(&look.health.since, word!(" в ", " at "))).unwrap_or_default();
    let mut words = say!("Горыныч {version}", "Gorynych {version}");
    if !since.is_empty() {
        words += &say!(", запущен {since}", ", started {since}");
    }
    let _ = write!(body, "<p class=\"quiet\">{words}</p>");
    if looked.is_none() {
        let _ = write!(body, "<p class=\"bad\">{}</p>", held());
    }
    let chats = looked.as_ref().and_then(|look| look.chats.as_deref().ok()).unwrap_or_default();
    let mistakes = once_each(log::last(1_000).into_iter().filter(|entry| entry.mistake));
    // Whoever comes because of one chat sees that chat first, and then why. How everything else is comes after that.
    body.extend([
        not_opened(&mistakes, chats),
        ways(who == WINDOW),
        last_mistakes(&mistakes, chats),
        for_a_developer(&server, looked.as_ref(), who == WINDOW),
    ]);
    if let Some(Look { health, disk, chats: kept, .. }) = &looked {
        body.push_str(&parts(health, disk, kept, &server.outside()));
    }
    body.push_str(&list(chats));
    whole(title, &body, looked.map_or(LIGHT_OF_THE_MAC, |look| look.light), false)
}

/// "сегодня, 16:17", as somebody says it who looks back. With another word between the day and the hour it stands in a sentence.
fn when(at: &str, between: &str) -> String {
    let here = |at: Timestamp| at.to_zoned_datetime(TimeZone::system());
    at.parse().map(|at| seen_from(&here(Timestamp::now()), &here(at), between)).unwrap_or_default()
}

fn seen_from(now: &ZonedDateTime, at: &ZonedDateTime, between: &str) -> String {
    let (today, day) = (now.date(), at.date());
    let name = if day == today {
        word!("сегодня", "today").to_owned()
    } else if today.yesterday().is_ok_and(|yesterday| yesterday == day) {
        word!("вчера", "yesterday").to_owned()
    } else {
        let year = if day.year() == today.year() { String::new() } else { format!(" {}", day.year()) };
        format!("{} {}{year}", day.day(), month(day.month()))
    };
    format!("{name}{between}{}", at.strftime("%H:%M"))
}

fn month(number: i8) -> &'static str {
    match number {
        1 => word!("января", "January"),
        2 => word!("февраля", "February"),
        3 => word!("марта", "March"),
        4 => word!("апреля", "April"),
        5 => word!("мая", "May"),
        6 => word!("июня", "June"),
        7 => word!("июля", "July"),
        8 => word!("августа", "August"),
        9 => word!("сентября", "September"),
        10 => word!("октября", "October"),
        11 => word!("ноября", "November"),
        _ => word!("декабря", "December"),
    }
}

fn gigabytes(bytes: u64) -> String {
    let size = format!("{:.1}", bytes as f64 / 1e9);
    let size = if language::now() == Language::Ru { size.replace('.', ",") } else { size };
    say!("{size} ГБ", "{size} GB")
}

fn parts(health: &Health, disk: &Disk, chats: &Result<Vec<Known>, String>, way: &Outside) -> String {
    let mut lines = vec![part(word!("Служба", "The service"), Is::Well, word!("работает", "works"))];
    let kept = word!("Чаты", "The chats");
    lines.push(match chats {
        Ok(chats) => part(kept, Is::Well, &say!("на месте, всего {}", "all there, {} of them", chats.len())),
        Err(problem) => part(kept, Is::Broken, problem),
    });
    let silent = health.programs.iter().filter(|program| program.silent_since.is_some()).count();
    let agents = health.programs.iter().filter(|program| program.rests_until.is_none()).count();
    let (is, words) = match (agents, silent) {
        (0, _) => (Is::Quiet, word!("сейчас никто не работает", "nobody is at work").to_owned()),
        (agents, 0) => (Is::Well, say!("за работой {agents}", "{agents} at work")),
        (agents, silent) => (
            Is::Broken,
            say!(
                "за работой {agents}, из них давно молчат {silent}",
                "{agents} at work, {silent} of them silent for long"
            ),
        ),
    };
    lines.push(part(word!("Агенты", "The agents"), is, &words));
    let left = gigabytes(disk.left);
    let is = if disk.left >= LITTLE { Is::Well } else { Is::Broken };
    lines.push(part(word!("Диск", "The disk"), is, &say!("свободно {left}", "{left} free")));
    let (is, words) = if health.is_tight {
        (Is::Broken, word!("этому Mac её не хватает", "this Mac is short of it"))
    } else {
        (Is::Well, word!("хватает", "enough"))
    };
    lines.push(part(word!("Память", "The memory"), is, words));
    let (is, words) = match way {
        Outside::Open { .. } => (Is::Well, word!("адрес работает", "the address works").to_owned()),
        Outside::Off | Outside::Missing => {
            (Is::Quiet, word!("доступ снаружи выключен", "access from anywhere is off").to_owned())
        }
        Outside::Broken { problem } => (Is::Broken, problem.clone()),
        _ => (Is::Quiet, word!("адрес ещё открывается", "the address is still being opened").to_owned()),
    };
    lines.push(part(word!("Дорога к телефону", "The way to the phone"), is, &words));
    format!("<h2>{}</h2><ul>{}</ul>", word!("Что живо", "What lives"), lines.concat())
}

/// Where it was, in words. The exact place stands beside the trace.
fn called(place: &str) -> &'static str {
    match place.split(' ').next().unwrap_or_default() {
        "store" => word!("Хранилище чатов", "The store of the chats"),
        "claude" => "Claude",
        "codex" => "Codex",
        "agy" => "Antigravity",
        "tunnel" => word!("Адрес для телефона", "The address for the phone"),
        "push" => word!("Уведомления на телефон", "Notices on the phone"),
        "ear" => word!("Диктовка", "Dictation"),
        "draw" => word!("Просмотр файлов", "The preview of files"),
        "app" => word!("Приложение", "The app"),
        _ => word!("Служба", "The service"),
    }
}

/// What was missing on the page, by our short words for its parts (`Broken` in `web/src/components/broken.tsx`). What the browser
/// says about it is for whoever repairs it.
fn of_the_page(part: &str) -> &'static str {
    match part {
        "app" => word!("Страница не открылась", "The page did not open"),
        "chat" | "w" | "thread" => word!("Страница не показала чат", "The page did not show the chat"),
        "lane" | "live" | "question" | "relay" | "ask" => {
            word!("Страница не показала одно сообщение", "The page did not show one message")
        }
        "composer" => {
            word!("На странице сломалось поле для сообщения", "The field for a message broke on the page")
        }
        "sidebar" => word!("Страница не показала список чатов", "The page did not show the list of chats"),
        // Nothing of what is drawn was missing.
        "page" | "promise" => word!("На странице что-то не сработало", "Something did not work on the page"),
        _ => word!("Страница не показала одну из своих частей", "The page did not show one of its parts"),
    }
}

/// What our own code says about others, for somebody who does not repair it. What a program has said stays as it is.
fn in_words(Entry { place, what, .. }: &Entry) -> String {
    if let Some(part) = place.strip_prefix("page ") {
        return of_the_page(part.split(' ').next().unwrap_or_default()).into();
    }
    let begins: [(&str, &str); 9] = [
        ("has ended by itself", word!("программа закрылась сама", "the program has ended by itself")),
        ("did not start", word!("программа не запустилась", "the program did not start")),
        (
            "the last run has ended all of a sudden",
            word!("Горыныч неожиданно закрылся", "Gorynych ended all of a sudden"),
        ),
        ("waited ", word!("чаты долго не отвечали", "the chats did not answer for long")),
        ("took ", word!("диск долго не отвечал", "the disk did not answer for long")),
        ("was refused", word!("служба уведомлений отказала", "the service for notices said no")),
        ("was not handed over", word!("не дошло до службы уведомлений", "one did not reach the service for notices")),
        ("a page was not drawn", word!("страница файла не нарисовалась", "a page of a file was not drawn")),
        (
            "macOS has ended the page",
            word!(
                "macOS закрыла страницу окна, она открыта заново",
                "macOS ended the page of a window, and it was opened anew"
            ),
        ),
    ];
    let words = begins.into_iter().find(|(begins, _)| what.starts_with(begins));
    format!("{}: {}", called(place), words.map_or_else(|| safe(what), |(_, words)| words.into()))
}

/// What the person can do about it now, where there is something. In general it is the report below.
fn advice(Entry { place, what, .. }: &Entry, chat: Option<&Known>) -> Option<String> {
    let to = |path: &str, words: &str| format!("<a href=\"{path}\">{}</a>", safe(words));
    let accounts = || to("/accounts", word!("Подписки", "Subscriptions"));
    let devices = || to("/settings/devices", word!("Устройства", "Devices"));
    Some(match (place.split(' ').next().unwrap_or_default(), chat) {
        ("page", Some(chat)) => {
            say!(
                "Чат откроется простым текстом: {}",
                "The chat opens as plain text: {}",
                to(&chat.plain(), &chat.title)
            )
        }
        ("page", None) => word!("Обнови страницу.", "Reload the page.").into(),
        ("claude" | "codex" | "agy", _) if what.starts_with("did not start") => say!(
            "Есть ли программа на этом Mac и вошла ли она, видно в «{}».",
            "Whether the program is on this Mac and signed in stands in {}.",
            accounts()
        ),
        ("claude" | "codex" | "agy", Some(chat)) => say!(
            "Ответ можно продолжить в чате {}",
            "The answer can go on in the chat {}",
            to(&format!("/chat/{}", safe(&chat.id)), &chat.title)
        ),
        ("tunnel", _) => say!("Что с адресом сейчас, видно в «{}».", "How the address is now stands in {}.", devices()),
        ("push", _) => word!("Проверь интернет и VPN на Mac.", "Look at the internet and the VPN of the Mac.").into(),
        ("app", _) if what.contains("all of a sudden") => word!("Чаты целы.", "The chats are all there.").into(),
        ("core" | "store", _) if what.starts_with("waited ") || what.starts_with("took ") => word!(
            "Если так часто, перезапусти Горыныча и посмотри, есть ли место на диске.",
            "If it happens often, restart Gorynych and see whether there is room on the disk."
        )
        .into(),
        ("ear", _) => word!("Продиктуй ещё раз.", "Dictate it once more.").into(),
        ("draw", _) => word!("С самим файлом всё в порядке.", "Nothing is wrong with the file itself.").into(),
        _ => return None,
    })
}

/// The same mistake, however often it came within the week that the log goes back.
struct Often {
    last: Entry,
    times: u32,
}

fn once_each(newest_first: impl Iterator<Item = Entry>) -> Vec<Often> {
    let mut found: Vec<(Often, u32)> = Vec::new();
    for entry in newest_first {
        let same = |(one, _): &&mut (Often, u32)| one.last.place == entry.place && one.last.what == entry.what;
        match found.iter_mut().find(same) {
            Some((one, before)) => {
                // Each entry has counted those before it, and with a day or a start of the app that begins anew.
                if entry.times >= *before {
                    one.times += entry.times;
                }
                *before = entry.times;
            }
            None => found.push((Often { times: entry.times, last: entry.clone() }, entry.times)),
        }
    }
    found.into_iter().map(|(one, _)| one).collect()
}

fn chat_of<'a>(entry: &Entry, chats: &'a [Known]) -> Option<&'a Known> {
    let name = entry.name()?;
    chats.iter().find(|chat| chat.is(name))
}

/// The chats that a page could not show at all, lately and with this version: a newer one may have put it right.
fn not_opened(mistakes: &[Often], chats: &[Known]) -> String {
    let since = Timestamp::now().checked_sub(LATELY).unwrap_or(Timestamp::MIN);
    let is_whole = |place: &str| WHOLE_CHAT.contains(&place.split(' ').nth(1).unwrap_or_default());
    let mut shown: Vec<&str> = Vec::new();
    let mut body = String::new();
    for Often { last, .. } in mistakes {
        let is_new =
            last.version == env!("CARGO_PKG_VERSION") && last.at.parse().is_ok_and(|at: Timestamp| at >= since);
        let Some(chat) = chat_of(last, chats).filter(|chat| !shown.contains(&chat.id.as_str())) else { continue };
        if !is_new || !last.place.starts_with("page ") || !is_whole(&last.place) || shown.len() == MOST_ON_TOP {
            continue;
        }
        shown.push(&chat.id);
        let title = safe(&chat.title);
        let heading = say!("Этот чат не открылся: {title}", "This chat did not open: {title}");
        let words = word!(
            "Простым текстом он откроется: его можно прочитать и писать дальше.",
            "It opens as plain text: one can read it and write on."
        );
        let (at, plain) = (when(&last.at, ", "), chat.plain());
        let _ = write!(
            body,
            "<section><h2>{heading}</h2><p class=\"quiet\">{at}</p><p>{words}</p><p class=\"row\">\
             <a class=\"button main\" href=\"{plain}\">{}</a>\
             <a class=\"button\" href=\"{plain}/markdown\" download>{}</a></p></section>",
            word!("Открыть простым текстом", "Open as plain text"),
            word!("Скачать как Markdown", "Download as Markdown")
        );
    }
    body
}

fn how_often(times: u32) -> String {
    let is_few = matches!(times % 10, 2..=4) && !matches!(times % 100, 12..=14);
    match times {
        0 | 1 => String::new(),
        _ if is_few => say!(", за неделю {times} раза", ", {times} times this week"),
        _ => say!(", за неделю {times} раз", ", {times} times this week"),
    }
}

fn last_mistakes(mistakes: &[Often], chats: &[Known]) -> String {
    let title = word!("Последние ошибки", "The last mistakes");
    if mistakes.is_empty() {
        let none = word!("За неделю ни одной.", "None within a week.");
        return format!("<h2>{title}</h2><p class=\"quiet\">{none}</p>");
    }
    let line = |Often { last, times }: &Often| {
        let Entry { at, version, place, what, trace, .. } = last;
        let advice = advice(last, chat_of(last, chats)).map(|words| format!("<p>{words}</p>")).unwrap_or_default();
        format!(
            "<li><p>{}</p><p class=\"quiet\">{}{}</p>{advice}<details><summary class=\"quiet\">{}</summary>\
             <pre>{}</pre></details></li>",
            in_words(last),
            when(at, ", "),
            how_often(*times),
            word!("Подробности", "The details"),
            safe(&format!("{at}\n{place}, {version}\n{what}\n{trace}"))
        )
    };
    let lines = |some: &[Often]| some.iter().map(line).collect::<String>();
    let (first, others) = mistakes.split_at(mistakes.len().min(FIRST_MISTAKES));
    let others = &others[..others.len().min(MOST_MISTAKES)];
    let mut body = format!("<h2>{title}</h2><ul>{}</ul>", lines(first));
    if !others.is_empty() {
        let more = say!("Ещё {}", "{} more", others.len());
        let _ = write!(body, "<details><summary>{more}</summary><ul>{}</ul></details>", lines(others));
    }
    body
}

fn link(to: &str, words: &str) -> String {
    format!("<a class=\"button\" href=\"{to}\">{words}</a>")
}

fn ways(is_the_window: bool) -> String {
    let mut ways = vec![link("/", word!("Открыть как обычно", "Open as usual"))];
    if is_the_window {
        ways.push(format!(
            "<button data-ask=\"/api/app/restart\" data-done=\"{}\">{}</button>",
            word!(
                "Перезапускаю. Начатые ответы продолжатся сами.",
                "Restarting. Answers that have begun go on by themselves."
            ),
            word!("Перезапустить Горыныча", "Restart Gorynych")
        ));
    }
    ways.push(link("/api/chats.zip", word!("Скачать все чаты", "Download all chats")));
    format!("<p class=\"row\">{}</p>", ways.concat())
}

fn for_a_developer(server: &Server, looked: Option<&Look>, is_the_window: bool) -> String {
    let report = server.core.report(looked.map(|look| (&look.health, &look.disk)), step(&server.outside()));
    let mut ways = format!(
        "<button data-copy=\"#report\" data-done=\"{}\">{}</button>{}",
        word!("Скопировано", "Copied"),
        word!("Скопировать отчёт", "Copy the report"),
        link("/state/log", word!("Открыть журнал", "Open the log"))
    );
    if is_the_window {
        let words = word!("Журнал в Finder", "The log in the Finder");
        let _ = write!(ways, "<button data-ask=\"/api/log/reveal\" data-done=\"\">{words}</button>");
    }
    format!(
        "<p class=\"behind\">{}</p><p class=\"row\">{ways}</p><details><summary>{}</summary><pre id=\"report\">{}</pre></details>",
        word!(
            "Если ошибка повторяется, отправь отчёт разработчику. Имён, путей, адресов и слов из чатов в нём нет.",
            "If a mistake comes back, send the report to a developer. There are no names, paths, addresses or words of chats in it."
        ),
        word!("Что в отчёте", "What is in the report"),
        safe(&report)
    )
}

/// Only how far it is: the address and what a program says about it stay here.
pub fn step(way: &Outside) -> &'static str {
    match way {
        Outside::Missing => "missing",
        Outside::Off => "off",
        Outside::Open { .. } => "open",
        Outside::Broken { .. } => "broken",
        _ => "opening",
    }
}

fn list(chats: &[Known]) -> String {
    let line = |chat: &Known| {
        let (title, updated) = (safe(&chat.title), when(&chat.updated, ", "));
        format!(
            "<li><a class=\"whole\" href=\"{}\"><u>{title}</u> <time class=\"quiet\">{updated}</time></a></li>",
            chat.plain()
        )
    };
    let lines = |chats: &[Known]| chats.iter().map(line).collect::<String>();
    let (first, others) = chats.split_at(chats.len().min(FIRST_CHATS));
    if first.is_empty() {
        return String::new();
    }
    let mut body = format!(
        "<h2>{}</h2><p>{}</p><ul>{}</ul>",
        word!("Чаты простым текстом", "The chats as plain text"),
        word!(
            "Так откроется и тот чат, у которого сломалась страница. Его можно прочитать и писать дальше.",
            "This way a chat opens whose page is broken as well. One can read it and write on."
        ),
        lines(first)
    );
    if !others.is_empty() {
        let more = say!("Остальные, {}", "The others, {}", others.len());
        let _ = write!(body, "<details><summary>{more}</summary><ul>{}</ul></details>", lines(others));
    }
    body
}

/// The file of today as it is, or the last one there is.
async fn whole_log(State(server): Shared, Extension(door): Extension<Door>, headers: HeaderMap) -> Response {
    if let Err(answer) = at_the_door(&server, door, &headers).await {
        return answer;
    }
    let words = log::last_file().and_then(|file| std::fs::read(file).ok()).unwrap_or_default();
    ([(header::CONTENT_TYPE, "text/plain; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], words).into_response()
}

#[derive(Deserialize)]
struct Before {
    before: Option<i64>,
}

async fn chat(
    State(server): Shared,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(Before { before }): Query<Before>,
) -> Response {
    if let Err(answer) = at_the_door(&server, door, &headers).await {
        return answer;
    }
    let plain = match server.core.plain(&id, before) {
        Ok(plain) => plain,
        Err(problem) => {
            let title = word!("Этот чат не открылся", "This chat did not open");
            let back = word!("Что сломалось", "What is broken");
            let body = format!(
                "<h1>{title}</h1><p>{}</p><p class=\"row\"><a class=\"button\" href=\"/state\">{back}</a></p>",
                safe(&format!("{problem:#}"))
            );
            return whole(title, &body, light(&server), false);
        }
    };
    let id = safe(&id);
    let mut body =
        format!("<p><a href=\"/state\">{}</a></p><h1>{}</h1>", word!("Все чаты", "All chats"), safe(&plain.title));
    if let Some(first) = plain.before {
        let words = word!("Что было раньше", "What was before");
        let _ = write!(
            body,
            "<p class=\"row\"><a class=\"button\" href=\"/state/chat/{id}?before={first}\">{words}</a></p>"
        );
    }
    for said in &plain.said {
        let (at, words) = (when(&said.at, ", "), safe(&said.words));
        if said.is_small {
            let _ = write!(body, "<p class=\"quiet words\">{words}</p>");
            continue;
        }
        let (kind, who) = match &said.who {
            None => (" class=\"mine\"", word!("Ты", "You").to_owned()),
            Some(who) => ("", safe(who)),
        };
        let _ = write!(
            body,
            "<article{kind}><b>{who}</b> <span class=\"quiet\">{at}</span><div class=\"words\">{words}</div>"
        );
        if let Some(ask) = &said.ask {
            let answers = [(true, word!("Разрешить", "Allow")), (false, word!("Отказать", "Deny"))];
            let buttons = answers.map(|(allow, name)| {
                let ask = safe(ask);
                format!("<button data-ask=\"/api/asks/{ask}\" data-body='{{\"allow\":{allow}}}'>{name}</button>")
            });
            let _ = write!(body, "<p class=\"row\">{}</p>", buttons.concat());
        }
        body.push_str("</article>");
    }
    for (member, name) in &plain.at_work {
        let _ = write!(
            body,
            "<p class=\"row\"><span class=\"quiet\">{}</span> <button data-ask=\"/api/members/{}/stop\">{}</button></p>",
            safe(&say!("{name} работает", "{name} is at work")),
            safe(member),
            word!("Остановить", "Stop")
        );
    }
    if before.is_none() {
        let to = safe(&serde_json::json!(plain.to).to_string());
        let _ = write!(
            body,
            "<form data-path=\"/api/chats/{id}/messages\" data-to=\"{to}\"><h2><label for=\"words\">{}</label></h2>\
             <textarea id=\"words\"></textarea><p class=\"row\"><button class=\"main\">{}</button></p></form>",
            word!("Сообщение", "Message"),
            word!("Отправить", "Send")
        );
    }
    let _ = write!(
        body,
        "<p class=\"row\"><a class=\"button\" href=\"/chat/{id}\">{}</a><a class=\"button\" href=\"/state/chat/{id}/markdown\" download>{}</a></p>",
        word!("Открыть как обычно", "Open as usual"),
        word!("Скачать как Markdown", "Download as Markdown")
    );
    whole(&plain.title, &body, light(&server), before.is_none() && !plain.at_work.is_empty())
}

async fn markdown(
    State(server): Shared,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, Refused> {
    if let Err(answer) = at_the_door(&server, door, &headers).await {
        return Ok(answer);
    }
    let (name, text) = tokio::task::spawn_blocking(move || server.core.export_chat(&id)).await??;
    let mut answer = ([(header::CONTENT_TYPE, "text/markdown; charset=utf-8")], text).into_response();
    answer.headers_mut().insert(header::CONTENT_DISPOSITION, attached(&name)?);
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(place: &str, what: &str, times: u32) -> Entry {
        Entry {
            at: Timestamp::now().to_string(),
            version: env!("CARGO_PKG_VERSION").into(),
            mistake: true,
            times,
            place: place.into(),
            what: what.into(),
            trace: String::new(),
        }
    }

    fn known(id: &str, member: &str) -> Known {
        Known { id: id.into(), title: format!("<{id}>"), updated: String::new(), members: vec![member.into()] }
    }

    #[test]
    fn what_an_agent_writes_is_never_a_part_of_the_page() {
        let said = r#"<script>alert("x")</script> & 'y'"#;
        assert_eq!(safe(said), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;");
    }

    #[test]
    fn every_place_of_the_log_has_a_name_in_words() {
        let said = |place: &str, what: &str| in_words(&entry(place, what, 1));
        assert_eq!(said("claude 3f2a9c1e", "has ended by itself, signal: 9"), "Claude: программа закрылась сама");
        assert_eq!(said("push", "was refused, 403 BadJwtToken"), "Уведомления на телефон: служба уведомлений отказала");
        // What nobody has words for is told as it is, and safely.
        assert_eq!(said("core line:3", "no <b>"), "Служба: no &lt;b&gt;");
        // What the browser says is for whoever repairs it.
        assert_eq!(said("page thread 3f2a9c1e", "TypeError: no"), "Страница не показала чат");
        assert_eq!(said("page companion", "TypeError: no"), "Страница не показала одну из своих частей");
    }

    #[test]
    fn a_moment_is_told_as_somebody_says_it_who_looks_back() {
        let at = |time: &str| format!("{time}[Europe/Moscow]").parse::<ZonedDateTime>().unwrap();
        let now = at("2026-12-25T16:20:00+03:00");
        for (time, said) in [
            ("2026-12-25T16:17:27+03:00", "сегодня, 16:17"),
            ("2026-12-24T23:59:00+03:00", "вчера, 23:59"),
            ("2026-12-23T09:05:00+03:00", "23 декабря, 09:05"),
            ("2025-03-01T00:00:00+03:00", "1 марта 2025, 00:00"),
        ] {
            assert_eq!(seen_from(&now, &at(time), ", "), said);
        }
        // Both the store and the log can be read, and what cannot be read is not guessed.
        for at in ["2026-12-25T13:17:27.116Z", "2026-12-25 16:17:27.116+03:00"] {
            assert!(!when(at, ", ").is_empty(), "{at}");
        }
        assert_eq!(when("some day", ", "), "");
    }

    #[test]
    fn a_mistake_stands_there_once_for_all_the_times_that_it_came() {
        // The newest first: twice after a start of the app, three times before it, and once on another day.
        let counts = [2, 1, 3, 2, 1, 1];
        let found = once_each(counts.into_iter().map(|times| entry("page thread", "no", times)));
        assert_eq!(found.iter().map(|one| one.times).collect::<Vec<_>>(), [6]);
        let others = [entry("page thread", "no", 1), entry("page lane", "no", 1), entry("page thread", "yes", 1)];
        assert_eq!(once_each(others.into_iter()).len(), 3);
        let said = [1, 2, 5, 11, 21, 22].map(how_often);
        assert_eq!(
            said,
            [
                "",
                ", за неделю 2 раза",
                ", за неделю 5 раз",
                ", за неделю 11 раз",
                ", за неделю 21 раз",
                ", за неделю 22 раза"
            ]
        );
    }

    #[test]
    fn a_chat_that_did_not_open_stands_first_by_its_name_and_only_while_it_may_still_be_so() {
        let chats = [known("3f2a9c1e-1", "aaaaaaaa-1"), known("77777777-1", "bbbbbbbb-1")];
        let top = |entry: Entry| not_opened(&once_each([entry].into_iter()), &chats);
        let shown = top(entry("page thread 3f2a9c1e", "no", 1));
        assert!(shown.contains("Этот чат не открылся: &lt;3f2a9c1e-1&gt;"), "{shown}");
        assert!(shown.contains("href=\"/state/chat/3f2a9c1e-1\""), "{shown}");
        // Only a piece of it, or another part of the app, or a chat that is gone.
        for place in ["page lane 3f2a9c1e", "claude aaaaaaaa", "page thread 12345678", "page thread"] {
            assert_eq!(top(entry(place, "no", 1)), "", "{place}");
        }
        assert_eq!(top(Entry { version: "0.1.0".into(), ..entry("page thread 3f2a9c1e", "no", 1) }), "");
        assert_eq!(top(Entry { at: "2026-01-01 10:00:00+03:00".into(), ..entry("page thread 3f2a9c1e", "no", 1) }), "");
        // Twice for two reasons it is still one chat.
        let twice = [entry("page thread 3f2a9c1e", "no", 1), entry("page chat 3f2a9c1e", "never", 1)];
        assert_eq!(not_opened(&once_each(twice.into_iter()), &chats).matches("<section>").count(), 1);
    }

    #[test]
    fn beside_a_mistake_stands_what_to_do_and_where() {
        let chats = [known("3f2a9c1e-1", "aaaaaaaa-1")];
        let says = |place: &str, what: &str| {
            let entry = entry(place, what, 1);
            advice(&entry, chat_of(&entry, &chats)).unwrap_or_default()
        };
        assert!(says("page lane 3f2a9c1e", "no").contains("href=\"/state/chat/3f2a9c1e-1\">&lt;3f2a9c1e-1&gt;</a>"));
        // Known by the member that the program was for.
        assert!(says("claude aaaaaaaa", "has ended by itself").contains("href=\"/chat/3f2a9c1e-1\""));
        assert!(says("codex", "did not start: no").contains("/accounts"));
        assert_eq!(says("page", "no"), "Обнови страницу.");
        assert_eq!(says("service api:7", "no"), "");
    }
}
