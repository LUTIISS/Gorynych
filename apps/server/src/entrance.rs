//! Getting in without the phone in the hand, or without the Mac in reach. There are three ways, and none of them is a password alone:
//!
//! - the password, and then a yes on a device that is connected, with the number that stands on the screen outside (`knocks.rs`);
//! - the password and one of eight codes from the paper of the person, for when the phone is gone and the Mac is far away;
//! - ten letters that a connected device shows beside its link. They are that link, only short enough to be typed. Nobody can take this way from
//!   the person: no count and no line stands before it.
//!
//! What it brings is what a link brings and no more (`guard.rs`): a device that has to make its key. Or an hour as a guest (`visits.rs`).
//! Strangers may knock here as often as they like. They get the same words after the same time, whether the password was wrong, is not
//! set at all, or nobody is listened to at the moment. Everything the person should know about the door is told from here as well.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use anyhow::{Context as _, Result};
use axum::extract::{Extension, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::{say, word};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, oneshot};
use tokio::time::Instant;

use crate::api::{Refused, refuse};
use crate::book::{Book, CODES, Pace};
use crate::guard::{self, Visitor, hash, seconds};
use crate::knocks::{Expected, Knocks, State as Said, Ticket};
use crate::news::{self, Sound};
use crate::visits::day;
use crate::{Door, NAME, News, Server, Wish, mac, password, push};

/// So many wait for their turn, and whoever comes then is told to come back. A look at a password takes 64 MB and a tenth of a second, and
/// a hundred of them at once would take this Mac away from the person.
const MOST_IN_LINE: usize = 4;
/// So long the one outside waits for an answer before it asks again. Relays close a line that is silent for longer.
const LISTENS: Duration = Duration::from_secs(20);
/// macOS shows its question for a finger or a password for so long.
const FOR_THE_OWNER: Duration = Duration::from_secs(120);

type Shared = State<Arc<Server>>;

/// For anybody at the outer door.
pub fn open_routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/entrance/enter", post(enter))
        .route("/entrance/wait", post(wait))
        .route("/entrance/letters", post(by_letters))
}

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/entrance", get(stands))
        .route("/entrance/password", post(set_password))
        .route("/entrance/codes", post(new_codes))
        .route("/entrance/answer", post(answer))
        .route("/entrance/refuse", post(not_me))
        .route("/entrance/open", post(open_again))
}

/// What of it needs a face that was shown just now, when it comes from outside.
pub const NEEDS_A_FACE: [&str; 4] = ["/entrance/password", "/entrance/codes", "/entrance/answer", "/entrance/open"];

#[derive(Default)]
pub struct Entrance {
    pace: OnceLock<Pace>,
    /// Whoever changes the book does so alone.
    pub book: Mutex<()>,
    pub knocks: Knocks,
    letters: Mutex<Option<Letters>>,
    line: Line,
    /// macOS asks for the finger at this moment. One such question is enough.
    asks_the_owner: AtomicBool,
}

struct Line {
    turn: Arc<Semaphore>,
    waiting: AtomicUsize,
}

impl Default for Line {
    fn default() -> Self {
        Self { turn: Arc::new(Semaphore::new(1)), waiting: AtomicUsize::new(0) }
    }
}

/// The question of macOS is over, also when the page that wanted it is gone.
struct Asking<'a>(&'a AtomicBool);

impl Drop for Asking<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Goes out of the line, also when somebody has given up in the middle of it.
struct InLine<'a>(&'a AtomicUsize);

impl Drop for InLine<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

impl Line {
    /// `sure`: somebody with a right code or a connected device. The others must not be able to keep them out by standing there.
    async fn turn(&self, sure: bool) -> Option<OwnedSemaphorePermit> {
        let _in_line = if sure {
            None
        } else {
            let place = InLine(&self.waiting);
            if self.waiting.fetch_add(1, Ordering::SeqCst) >= MOST_IN_LINE {
                return None;
            }
            Some(place)
        };
        self.turn.clone().acquire_owned().await.ok()
    }
}

/// A link with a short name, for a computer that cannot see the code on the phone.
struct Letters {
    letters: String,
    /// The code of the link.
    code: String,
    /// The device that shows them.
    by: String,
    /// They bring an hour. This is said on the device that shows them. The computer where they are typed has no say in it: that one may be
    /// somebody else's.
    guest: bool,
    ends: i64,
}

impl Entrance {
    /// For tests, before anybody has come.
    pub fn hurry(&self, pace: Pace) {
        assert!(self.pace.set(pace).is_ok(), "somebody has come already");
    }

    fn pace(&self) -> Pace {
        *self.pace.get_or_init(Pace::default)
    }

    fn letters(&self) -> MutexGuard<'_, Option<Letters>> {
        self.letters.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Letters for this link of a device, and until when they lead there. Those of the link before are over.
    pub fn letters_for(&self, code: &str, by: &str, guest: bool) -> (String, String) {
        let (letters, ends) = (password::short_letters(), seconds() + self.pace().letters);
        let shown = password::in_groups(&letters);
        *self.letters() = Some(Letters { letters, code: code.to_owned(), by: by.to_owned(), guest, ends });
        (shown, day(ends))
    }

    /// Whether the letters that this device shows bring an hour, or somebody who stays. `false`: they are over.
    pub fn letters_bring(&self, by: &str, guest: bool) -> bool {
        let mut kept = self.letters();
        let shown = kept.as_mut().filter(|letters| letters.by == by && letters.ends > seconds());
        shown.map(|letters| letters.guest = guest).is_some()
    }

    /// What these letters stand for, once.
    fn take_letters(&self, typed: &str) -> Option<Letters> {
        self.letters().take_if(|letters| letters.ends > seconds() && letters.letters == password::read(typed))
    }
}

/// What comes of a password.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Verdict {
    Right,
    /// With the seconds until anybody is listened to again.
    Wrong(Option<i64>),
    /// Too many at once.
    Later,
}

/// The same whatever was wrong. `wait` is there while the door rests.
fn no(wait: Option<i64>) -> Response {
    let mut said = json!({ "code": "no_entry", "problem": word!("Не подошло", "That was not right") });
    if let Some(wait) = wait {
        said["wait"] = json!(wait);
    }
    (StatusCode::FORBIDDEN, Json(said)).into_response()
}

fn later() -> Response {
    let words = word!(
        "Сейчас слишком много попыток войти. Повтори через минуту",
        "Too many are trying to get in at the moment. Try again in a minute"
    );
    refuse(StatusCode::TOO_MANY_REQUESTS, "too_many", words)
}

/// Out of our own list and never in the words of whoever comes: these stand in a question on the phone of the person.
pub fn calls_itself(headers: &HeaderMap) -> String {
    let said = headers.get(header::USER_AGENT).and_then(|said| said.to_str().ok()).unwrap_or_default();
    let first =
        |known: &[(&str, &'static str)]| known.iter().find(|(sign, _)| said.contains(sign)).map(|(_, name)| *name);
    // Many of them name the others too, so the order counts.
    let browser = first(&[
        ("Edg", "Edge"),
        ("OPR/", "Opera"),
        ("YaBrowser/", word!("Яндекс Браузер", "Yandex Browser")),
        ("Vivaldi/", "Vivaldi"),
        ("SamsungBrowser/", "Samsung Internet"),
        ("Firefox/", "Firefox"),
        ("FxiOS/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"),
        ("Safari/", "Safari"),
    ]);
    let browser = browser.unwrap_or(word!("Браузер", "A browser"));
    let system = first(&[
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("CrOS", "ChromeOS"),
        ("Macintosh", "Mac"),
        ("Linux", "Linux"),
    ]);
    match system {
        Some(system) => say!("{browser} на {system}", "{browser} on {system}"),
        None => browser.to_owned(),
    }
}

#[derive(Deserialize)]
struct Enter {
    password: String,
    /// One of the codes to come back with. Without one the devices are asked.
    #[serde(default)]
    code: String,
    /// To be forgotten after an hour.
    #[serde(default)]
    guest: bool,
}

async fn enter(
    State(server): Shared,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Json(Enter { password, code, guest }): Json<Enter>,
) -> Result<Response, Refused> {
    guard::only_outside(&server, door)?;
    let (began, name) = (Instant::now(), calls_itself(&headers));
    let code = password::read(&code);
    let own = server.clone();
    // It goes on when the one outside hangs up, or he could guess without being counted.
    let work = tokio::spawn(async move {
        let has_code = !code.is_empty();
        let verdict = own.look_at(password, code).await?;
        if verdict != Verdict::Right {
            return Ok(if verdict == Verdict::Later { later() } else { own.no_in_time(began, verdict).await });
        }
        if has_code {
            return own.let_in(somebody(name, guest), true);
        }
        let (ticket, again) = own.knock(&name, guest, own.entrance.pace().asks);
        if again {
            own.count_a_failure()?;
        }
        own.ring_for(&name);
        Ok(Json(json!({ "asks": ticket as Ticket })).into_response())
    });
    work.await.context("the look at a password has ended early")?.map_err(|problem: anyhow::Error| problem.into())
}

#[derive(Deserialize)]
struct Waits {
    ticket: String,
}

/// How the question to the devices has gone. It is asked again and again until there is an answer.
async fn wait(
    State(server): Shared,
    Extension(door): Extension<Door>,
    Json(Waits { ticket }): Json<Waits>,
) -> Result<Response, Refused> {
    guard::only_outside(&server, door)?;
    let began = Instant::now();
    let Some(mut state) = server.entrance.knocks.heard(&ticket) else {
        return Ok(server.no_in_time(began, Verdict::Wrong(None)).await);
    };
    let _ = tokio::time::timeout(LISTENS, state.wait_for(|state| *state != Said::Waits)).await;
    if let Some(expected) = server.entrance.knocks.expected(&ticket) {
        return Ok(server.let_in(expected, false)?);
    }
    // A yes that is worth nothing any more is a no.
    let state = Some(*state.borrow()).filter(|state| *state != Said::Yes).unwrap_or(Said::NotMe);
    Ok(Json(json!({ "state": state })).into_response())
}

/// Without a question on a device: it had a code, or the letters.
fn somebody(name: String, guest: bool) -> Expected {
    Expected { id: guard::secret(), name, guest, by: None, link: guard::secret(), is_first: true }
}

#[derive(Deserialize)]
struct Typed {
    letters: String,
    /// This browser cannot make a key, so it cannot stay in any case.
    #[serde(default)]
    guest: bool,
}

/// The letters from a connected device. Whoever has read them there needs no password.
async fn by_letters(
    State(server): Shared,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Json(Typed { letters, guest }): Json<Typed>,
) -> Result<Response, Refused> {
    guard::only_outside(&server, door)?;
    let began = Instant::now();
    let link = server.entrance.take_letters(&letters);
    // It may have been used from the other side meanwhile, or taken away together with the device that has made it.
    let is_open = |link: &Letters| server.core.open_links().is_ok_and(|open| open.contains(&hash(&link.code)));
    let Some(Letters { code, by, guest: for_an_hour, .. }) = link.filter(is_open) else {
        return Ok(server.no_in_time(began, Verdict::Wrong(None)).await);
    };
    if !guest && !for_an_hour {
        return Ok(Json(json!({ "code": code })).into_response());
    }
    if !server.core.use_link(&hash(&code))? {
        return Ok(server.no_in_time(began, Verdict::Wrong(None)).await);
    }
    Ok(server.let_in(Expected { by: Some(by), ..somebody(calls_itself(&headers), true) }, false)?)
}

/// How the entrance is set up, for the settings.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stands {
    #[serde(skip_serializing_if = "Option::is_none")]
    set_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    codes: Option<CodesLeft>,
    /// Somebody has said "This is not me".
    shut: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    rests_until: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CodesLeft {
    left: usize,
    of: usize,
    made_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    used_at: Option<String>,
}

impl From<&Book> for Stands {
    fn from(book: &Book) -> Self {
        let is_set = book.password.is_some();
        let made = book.made.filter(|_| is_set);
        let rests = book.strangers.rests(seconds()).filter(|_| is_set);
        Self {
            set_at: book.set.filter(|_| is_set).map(|at| at.to_string()),
            codes: made.map(|made| CodesLeft {
                left: book.left(),
                of: CODES,
                made_at: made.to_string(),
                used_at: book.last_used().map(|at| at.to_string()),
            }),
            shut: book.shut,
            rests_until: rests.map(|left| day(seconds() + left)),
        }
    }
}

async fn stands(State(server): Shared) -> Result<Json<Stands>, Refused> {
    Ok(Json(Stands::from(&server.book()?)))
}

/// Beside the face: a thief may know the passcode of the phone, and that is as good as a face.
#[derive(Default, Deserialize)]
struct Proof {
    #[serde(default)]
    old: String,
    #[serde(default)]
    code: String,
}

#[derive(Deserialize)]
struct Change {
    /// `null`: there shall be none. It has to be said, or a page that forgets something would open a door or close one.
    #[serde(deserialize_with = "Option::deserialize")]
    new: Option<String>,
    #[serde(flatten)]
    proof: Proof,
}

async fn set_password(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(Change { new, proof }): Json<Change>,
) -> Result<Response, Refused> {
    if let Some(new) = &new {
        // Before anybody is asked for a finger.
        let mut names = vec![mac::name_of_this_mac(true).await, NAME.to_owned()];
        names.extend([Door::Outside, Door::Near].iter().filter_map(|door| Some(server.place_at(*door)?.name.clone())));
        let first_part = |name: &String| name.split('.').next().unwrap_or_default().to_owned();
        names.extend(names.iter().map(first_part).collect::<Vec<_>>());
        if let Some(why) = password::too_easy(new, &names) {
            return Ok(refuse(StatusCode::UNPROCESSABLE_ENTITY, "too_easy", why));
        }
    }
    let why = match &new {
        Some(_) => word!(
            "задать пароль, по которому можно войти с другого устройства",
            "set the password that lets another device in"
        ),
        None => word!(
            "убрать пароль, по которому можно войти с другого устройства",
            "remove the password that lets another device in"
        ),
    };
    if let Err(no) = server.is_the_person(&visitor, proof, why).await? {
        return Ok(no);
    }
    let Some(new) = new else {
        server.in_the_book(|book| *book = Book::default())?;
        server.nobody_comes_with_the_old_one();
        server.has_changed(&visitor.device, word!("Пароль для входа убран", "The password to come in is gone"));
        return Ok(Json(json!({})).into_response());
    };
    let cost = server.entrance.pace().cost;
    let turn = server.entrance.line.turn(true).await;
    let kept = tokio::task::spawn_blocking(move || {
        let _turn = turn;
        password::keep(&new, cost)
    });
    let kept = kept.await??;
    let codes = server.in_the_book(|book| {
        // The first one comes with its codes. Later on they stay: they are on some paper, and nobody wants to print them again.
        let codes = book.password.is_none().then(|| book.new_codes());
        book.password = Some(kept);
        book.set = Some(jiff::Timestamp::now());
        (book.shut, book.strangers, book.devices) = Default::default();
        codes
    })?;
    server.nobody_comes_with_the_old_one();
    let what = if codes.is_some() {
        word!("Пароль для входа задан", "There is a password to come in now")
    } else {
        word!("Пароль для входа изменён", "The password to come in has changed")
    };
    server.has_changed(&visitor.device, what);
    Ok(Json(shown(codes)).into_response())
}

/// As they are written down, once and never again.
fn shown(codes: Option<Vec<String>>) -> Value {
    match codes {
        Some(codes) => json!({ "codes": codes.iter().map(|code| password::in_groups(code)).collect::<Vec<_>>() }),
        None => json!({}),
    }
}

async fn new_codes(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(proof): Json<Proof>,
) -> Result<Response, Refused> {
    let why = word!("сделать новые коды восстановления", "make new recovery codes");
    if server.book()?.password.is_none() {
        let words = word!(
            "Сначала задай пароль: код действует только с ним",
            "Set a password first: a code only works with it"
        );
        return Ok(refuse(StatusCode::UNPROCESSABLE_ENTITY, "no_password", words));
    }
    if let Err(no) = server.is_the_person(&visitor, proof, why).await? {
        return Ok(no);
    }
    let codes = server.in_the_book(Book::new_codes)?;
    server.has_changed(&visitor.device, word!("Коды восстановления новые", "The recovery codes are new"));
    Ok(Json(shown(Some(codes))).into_response())
}

#[derive(Deserialize)]
struct Answer {
    id: String,
    number: u8,
}

fn too_late() -> Response {
    let words = word!(
        "На этот вопрос уже ответили, или время вышло",
        "Somebody has answered that question already, or its time is over"
    );
    refuse(StatusCode::GONE, "over", words)
}

/// From outside only with a face that was shown just now (`guard.rs`). The number was chosen before that, so nobody is let in by mistake.
async fn answer(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(Answer { id, number }): Json<Answer>,
) -> Result<Response, Refused> {
    let Some(state) = server.entrance.knocks.answer(&id, Some(number), &visitor.device) else {
        return Ok(too_late());
    };
    server.stop_ringing();
    if state == Said::Yes {
        server.in_the_book(|book| book.strangers = Default::default())?;
        server.tell(News::Entrance);
    } else {
        server.count_a_failure()?;
    }
    Ok(Json(json!({ "in": state == Said::Yes })).into_response())
}

#[derive(Deserialize)]
struct NotMe {
    id: String,
}

/// Somebody else has the password. Nobody comes in with it and a yes from now on, until it is another one or the person opens the door again. With
/// a code it still works: that one nobody else has, and the person may be far from the Mac without a phone tomorrow.
async fn not_me(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(NotMe { id }): Json<NotMe>,
) -> Result<Response, Refused> {
    if server.entrance.knocks.answer(&id, None, &visitor.device).is_none() {
        return Ok(too_late());
    }
    server.stop_ringing();
    server.in_the_book(|book| book.shut = true)?;
    server.tell(News::Entrance);
    let title = word!("Кто-то знает пароль для входа", "Somebody knows the password to come in");
    let where_ = server.name_of(&visitor.device);
    let text = say!(
        "{where_}: «Это не я». По этому паролю больше никто не войдёт, смени его.",
        "{where_}: “This is not me”. Nobody comes in with that password any more, change it."
    );
    server.tell_the_person(news::News::of_the_door("shut", title, text, Some(Sound::Wrong)), Some(&visitor.device));
    Ok(Json(json!({})).into_response())
}

async fn open_again(State(server): Shared) -> Result<Json<Value>, Refused> {
    server.in_the_book(|book| (book.shut, book.strangers) = Default::default())?;
    server.tell(News::Entrance);
    Ok(Json(json!({})))
}

/// Now, as the person reads it on a clock.
fn on_the_clock() -> String {
    jiff::ZonedDateTime::now().strftime("%H:%M").to_string()
}

/// How something has come in.
pub enum Came<'a> {
    /// With a link and, from outside, with a key of its own.
    Device {
        is_here: bool,
    },
    /// With a key that was known already: another browser of a phone, or another device of the same Apple account.
    Key,
    Mac,
    /// `by`: which device has let it in.
    Guest {
        by: Option<&'a str>,
    },
}

impl Server {
    /// Whether this password, alone or with a code, is good. Both are looked at before anything is said, so nobody learns which of them was
    /// wrong.
    async fn look_at(self: &Arc<Self>, password: String, code: String) -> Result<Verdict> {
        let pace = self.entrance.pace();
        let has_code = self.book()?.has_good(&code);
        // Whoever has a right code does not guess, so he is listened to also while the door rests. Otherwise a stranger could lock the person out.
        let rests = || Ok::<_, anyhow::Error>(self.book()?.strangers.rests(seconds()).filter(|_| !has_code));
        if let Some(left) = rests()? {
            return Ok(Verdict::Wrong(Some(left)));
        }
        let Some(turn) = self.entrance.line.turn(has_code).await else { return Ok(Verdict::Later) };
        // The one before may have been one too many.
        if let Some(left) = rests()? {
            return Ok(Verdict::Wrong(Some(left)));
        }
        let kept = self.book()?.password;
        let (against, cost) = (kept.clone(), pace.cost);
        // The turn is over when this is written down, and not before.
        let look = move || (password::fits(&password, against.as_deref(), cost), turn);
        let (fits, _turn) = tokio::task::spawn_blocking(look).await?;
        let mut worn = None;
        let mut first_rest = false;
        let verdict = self.in_the_book(|book| {
            let now = seconds();
            // The person may have changed it in this very moment.
            let fits = fits && book.password == kept;
            if fits && if code.is_empty() { !book.shut } else { book.use_up(&code) } {
                if !code.is_empty() {
                    book.strangers = Default::default();
                }
                return Verdict::Right;
            }
            if has_code {
                worn = book.wear(&code).then(|| book.left());
                // As anybody else hears it at this moment, or the difference would say that the code is right.
                return Verdict::Wrong(book.strangers.rests(now));
            }
            first_rest = book.strangers.was_wrong(now, &pace) && book.password.is_some();
            Verdict::Wrong(book.strangers.rests(now))
        })?;
        if let Some(left) = worn {
            self.a_code_is_worn(left);
        }
        if first_rest {
            self.the_door_rests();
        }
        if verdict == Verdict::Right && !code.is_empty() {
            self.tell(News::Entrance);
        }
        Ok(verdict)
    }

    /// A no, not before its time.
    async fn no_in_time(&self, began: Instant, verdict: Verdict) -> Response {
        tokio::time::sleep_until(began + Duration::from_millis(self.entrance.pace().no)).await;
        no(if let Verdict::Wrong(wait) = verdict { wait } else { None })
    }

    /// Something else than a wrong password that must not go on for ever: a wrong number, or a question that nobody has answered. Whoever
    /// knows the password could ring all night otherwise.
    fn count_a_failure(self: &Arc<Self>) -> Result<()> {
        let pace = self.entrance.pace();
        if self.in_the_book(|book| book.strangers.was_wrong(seconds(), &pace) && book.password.is_some())? {
            self.the_door_rests();
        }
        self.tell(News::Entrance);
        Ok(())
    }

    pub fn nobody_has_answered(self: &Arc<Self>) {
        self.stop_ringing();
        if let Err(problem) = self.count_a_failure() {
            gorynych_core::note!("a failure at the entrance was not counted: {problem:#}");
        }
    }

    /// What a link gives, or an hour. For the same `expected` it can be asked for again: the answer may get lost on the way.
    fn let_in(self: &Arc<Self>, expected: Expected, by_code: bool) -> Result<Response> {
        let Expected { id, name, guest, by, link, is_first } = &expected;
        if by_code {
            let left = self.book()?.left();
            let text = say!(
                "{name}, {time}. Осталось кодов: {left}. Если это не ты, отключи его в разделе «Телефон и доступ» и смени пароль.",
                "{name}, {time}. Codes left: {left}. If this is not you, disconnect it under “Phone and access” and change the password.",
                time = on_the_clock()
            );
            let title = word!("Вошли по паролю и коду восстановления", "Somebody came in with the password and a code");
            self.tell_the_person(news::News::of_the_door("code", title, text, Some(Sound::Asks)), None);
        }
        if *guest {
            let token = self.let_a_guest_in(id, name, by_code, by.as_deref(), self.entrance.pace().stays);
            if *is_first && !by_code {
                self.somebody_is_in(&Came::Guest { by: by.as_deref() }, name, id);
            }
            return guard::with_cookie(Door::Outside, &token, None);
        }
        if *is_first {
            self.core.add_link(&hash(link), seconds() + guard::LINK_LIVES, by.as_deref())?;
        }
        Ok(Json(json!({ "code": link })).into_response())
    }

    /// Whoever wants to change how one gets in shows who he is. `Err` is the answer to give instead.
    async fn is_the_person(
        self: &Arc<Self>,
        visitor: &Visitor,
        proof: Proof,
        why: &str,
    ) -> Result<Result<(), Response>> {
        if visitor.is_the_window() {
            return self.is_the_owner(why).await;
        }
        if visitor.is_on_this_mac() {
            let words = word!(
                "Открой это в окне Горыныча: там Mac спросит палец или пароль",
                "Open this in the window of Gorynych: there the Mac asks for a finger or the password"
            );
            return Ok(Err(refuse(StatusCode::FORBIDDEN, "in_the_window", words)));
        }
        if self.book()?.password.is_none() {
            // A phone in the hands of a thief could make itself a way in that is still there when the phone is disconnected.
            let words = word!("Первый пароль задают на самом Mac", "The first password is set on the Mac itself");
            return Ok(Err(refuse(StatusCode::FORBIDDEN, "on_the_mac", words)));
        }
        let own = self.clone();
        // As with strangers: it is counted also when nobody waits for the answer any more.
        let look = tokio::spawn(async move { own.look_at_a_proof(proof).await });
        Ok(match look.await.context("the look at a password has ended early")?? {
            Verdict::Right => Ok(()),
            Verdict::Wrong(wait) => Err(no(wait)),
            Verdict::Later => Err(later()),
        })
    }

    /// The old password, or a code if it is forgotten. Counted apart from strangers, who must not keep the person from it.
    async fn look_at_a_proof(self: &Arc<Self>, Proof { old, code }: Proof) -> Result<Verdict> {
        let (pace, code) = (self.entrance.pace(), password::read(&code));
        // One after another, and each looks at the count of the one before. Many at once would all be let through otherwise.
        let turn = self.entrance.line.turn(true).await;
        let book = self.book()?;
        if let Some(left) = book.devices.rests(seconds()) {
            return Ok(Verdict::Wrong(Some(left)));
        }
        let (fits, _turn) = if code.is_empty() {
            let look = move || (password::fits(&old, book.password.as_deref(), pace.cost), turn);
            tokio::task::spawn_blocking(look).await?
        } else {
            (self.in_the_book(|book| book.use_up(&code))?, turn)
        };
        self.in_the_book(|book| {
            if fits {
                book.devices = Default::default();
                return Verdict::Right;
            }
            book.devices.was_wrong(seconds(), &pace);
            Verdict::Wrong(book.devices.rests(seconds()))
        })
    }

    /// macOS asks for a finger or the password of this Mac, and only the app can make it do that.
    async fn is_the_owner(&self, why: &str) -> Result<Result<(), Response>> {
        if self.entrance.asks_the_owner.swap(true, Ordering::SeqCst) {
            let words = word!("Mac уже спрашивает, ты ли это", "The Mac is already asking whether it is you");
            return Ok(Err(refuse(StatusCode::CONFLICT, "asks_already", words)));
        }
        let _asking = Asking(&self.entrance.asks_the_owner);
        if self.ask_the_owner(why).await? {
            return Ok(Ok(()));
        }
        let words = word!(
            "Mac не узнал тебя, поэтому всё осталось как было",
            "The Mac did not recognize you, so nothing has changed"
        );
        Ok(Err(refuse(StatusCode::FORBIDDEN, "not_the_owner", words)))
    }

    async fn ask_the_owner(&self, why: &str) -> Result<bool> {
        let app = self.app.get().context(word!("Это можно только в приложении", "This can only be done in the app"))?;
        let (tell, said) = oneshot::channel();
        app(Wish::Owner { why: why.to_owned(), tell });
        Ok(tokio::time::timeout(FOR_THE_OWNER, said).await.is_ok_and(|said| said.unwrap_or(false)))
    }

    /// How the person knows this device.
    fn name_of(&self, device: &str) -> String {
        if device == guard::WINDOW {
            return word!("Этот Mac", "This Mac").to_owned();
        }
        let all = self.core.devices(device).unwrap_or_default();
        let named = all.into_iter().find(|one| one.id == device).map(|one| one.name);
        named.unwrap_or_else(|| word!("Одно из устройств", "One of the devices").to_owned())
    }

    /// Whatever comes in is told, wherever it has come from: a link that somebody has photographed looks like any other.
    pub fn somebody_is_in(self: &Arc<Self>, came: &Came, name: &str, id: &str) {
        let title = match came {
            Came::Device { is_here: true } => {
                word!("Подключился браузер на этом Mac", "A browser on this Mac is connected")
            }
            Came::Device { is_here: false } => word!("Подключилось новое устройство", "A new device is connected"),
            Came::Key => word!("Ещё один браузер вошёл с твоим ключом", "Another browser came in with your key"),
            Came::Mac => word!("Подключился другой Mac", "Another Mac is connected"),
            Came::Guest { .. } => word!("Вошёл гость, на час", "A guest is in, for an hour"),
        };
        let through = match came {
            Came::Guest { by: Some(by) } => {
                let by = self.name_of(by);
                say!(", впустили с {by}", ", let in on {by}")
            }
            _ => String::new(),
        };
        let time = on_the_clock();
        let text = say!(
            "{name}, {time}{through}. Если это не ты, отключи его в разделе «Телефон и доступ».",
            "{name}, {time}{through}. If this is not you, disconnect it under “Phone and access”."
        );
        let mut news = news::News::of_the_door(&format!("in:{id}"), title, text, Some(Sound::Asks));
        // A browser on this Mac was opened by whoever sits there, a moment ago.
        news.quiet = matches!(came, Came::Device { is_here: true });
        self.tell_the_person(news, Some(id));
    }

    fn ring_for(self: &Arc<Self>, name: &str) {
        let title = word!("Впустить новое устройство?", "Let in a new device?");
        let text = say!(
            "{name}, пароль верный. Открой Горыныча и нажми число с его экрана.",
            "{name}, the password is right. Open Gorynych and press the number on its screen."
        );
        self.tell_the_person(news::News::of_the_door(ASKS, title, text, Some(Sound::Asks)), None);
    }

    /// Whoever has come in with the old password goes, and whoever waits for a yes to it waits for nothing. A device with a key stays, and
    /// stands in the list.
    fn nobody_comes_with_the_old_one(&self) {
        self.put_out_the_guests();
        self.entrance.knocks.forget_all();
        self.stop_ringing();
    }

    fn stop_ringing(&self) {
        self.tell_of_the_knock();
        if let Some(app) = self.app.get() {
            app(Wish::TakeBack(news::News::name_of_the_door(ASKS)));
        }
    }

    fn the_door_rests(self: &Arc<Self>) {
        let minutes = self.entrance.pace().rests[0] / 60;
        let title = word!("Пять неудачных попыток войти подряд", "Five failed attempts to come in");
        let text = say!(
            "По паролю никто не войдёт {minutes} минут. Подключённые устройства работают как раньше.",
            "Nobody comes in with a password for {minutes} minutes. Connected devices work as before."
        );
        self.tell_the_person(news::News::of_the_door("rests", title, text, Some(Sound::Wrong)), None);
        self.tell(News::Entrance);
    }

    fn a_code_is_worn(self: &Arc<Self>, left: usize) {
        let title = word!("Кто-то знает один из твоих кодов", "Somebody knows one of your codes");
        let text = say!(
            "С ним пять раз ошиблись в пароле, и он больше не действует. Осталось кодов: {left}. Лучше сделать новые.",
            "The password was wrong five times beside it, and it works no more. Codes left: {left}. Better make new ones."
        );
        self.tell_the_person(news::News::of_the_door("worn", title, text, Some(Sound::Wrong)), None);
        self.tell(News::Entrance);
    }

    /// The way in is another one now. If somebody else has done that, the person has to know before he needs it.
    fn has_changed(self: &Arc<Self>, device: &str, what: &str) {
        let (time, device_name) = (on_the_clock(), self.name_of(device));
        let text = say!(
            "{device_name}, {time}. Если это не ты, задай новый на Mac.",
            "{device_name}, {time}. If this was not you, set a new one on the Mac."
        );
        self.tell_the_person(news::News::of_the_door("changed", what, text, None), Some(device));
        self.tell(News::Entrance);
    }

    /// On the Mac and on every phone that takes notices, but not on the device that has done it. It does not matter whether the person wants
    /// to hear of agents: nobody means the lock of the door with that.
    fn tell_the_person(self: &Arc<Self>, mut news: news::News, except: Option<&str>) {
        news.sound = news.sound.filter(|sound| sound.is_wanted(|name| self.core.setting(name)));
        if except != Some(guard::WINDOW)
            && let Some(app) = self.app.get()
        {
            app(Wish::Tell(news.clone()));
        }
        push::tell_at_once(self, news, except);
    }
}

/// The question whether to let somebody in. There is only one at a time.
const ASKS: &str = "asks";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stranger_is_named_in_our_words_and_never_in_his() {
        let named = |said: &str| calls_itself(&HeaderMap::from_iter([(header::USER_AGENT, said.parse().unwrap())]));
        let mozilla = "Mozilla/5.0";
        let webkit = "AppleWebKit/537.36 (KHTML, like Gecko)";
        for (said, wanted) in [
            (
                format!("{mozilla} (Windows NT 10.0; Win64; x64) {webkit} Chrome/143.0.0.0 Safari/537.36"),
                "Chrome на Windows",
            ),
            (
                format!("{mozilla} (Windows NT 10.0) {webkit} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"),
                "Edge на Windows",
            ),
            (
                format!("{mozilla} (Macintosh; Intel Mac OS X 10_15_7) {webkit} Version/27.0 Safari/605.1.15"),
                "Safari на Mac",
            ),
            (
                format!("{mozilla} (iPhone; CPU iPhone OS 18_7 like Mac OS X) {webkit} CriOS/143.0 Safari/604.1"),
                "Chrome на iPhone",
            ),
            (format!("{mozilla} (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0"), "Firefox на Linux"),
            (
                format!("{mozilla} (X11; CrOS x86_64 14541.0.0) {webkit} Chrome/143.0.0.0 Safari/537.36"),
                "Chrome на ChromeOS",
            ),
            ("Твой Mac обновился, нажми 47".replace(|one: char| !one.is_ascii(), "x"), "Браузер"),
            (String::new(), "Браузер"),
        ] {
            assert_eq!(named(&said), wanted, "{said}");
        }
    }

    #[test]
    fn letters_lead_to_a_link_once_and_no_stranger_can_use_them_up() {
        let entrance = Entrance::default();
        let of = |typed: &str| entrance.take_letters(typed).map(|letters| (letters.code, letters.by, letters.guest));
        let (shown, _) = entrance.letters_for("the link", "phone", true);
        assert_eq!((shown.len(), shown.find(' ')), (11, Some(5)));
        for _ in 0..1000 {
            assert_eq!(of("22222 22222"), None);
        }
        assert_eq!(of(&shown.to_lowercase()), Some(("the link".into(), "phone".into(), true)));
        assert_eq!(of(&shown), None, "they were good for one time");
        entrance.letters_for("first", "phone", true);
        let (shown, _) = entrance.letters_for("second", "tablet", true);
        assert!(
            !entrance.letters_bring("phone", false),
            "its own are over, and those of the tablet are not its business"
        );
        assert!(entrance.letters_bring("tablet", false));
        assert_eq!(of(&shown), Some(("second".into(), "tablet".into(), false)));
        assert!(!entrance.letters_bring("tablet", true));
    }

    #[tokio::test]
    async fn a_hundred_at_once_are_not_all_let_into_the_line() {
        let line = Arc::new(Line::default());
        let first = line.turn(false).await.unwrap();
        let others: Vec<_> = (0..100)
            .map(|_| {
                let line = line.clone();
                tokio::spawn(async move { line.turn(false).await.is_some() })
            })
            .collect();
        // Whoever has a right code gets in line behind the four, however many were sent away.
        let sure = {
            let line = line.clone();
            tokio::spawn(async move { line.turn(true).await.is_some() })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(line.waiting.load(Ordering::SeqCst), MOST_IN_LINE);
        drop(first);
        let mut had_a_turn = 0;
        for other in others {
            had_a_turn += usize::from(other.await.unwrap());
        }
        assert_eq!((had_a_turn, sure.await.unwrap()), (MOST_IN_LINE, true));
        assert_eq!(line.waiting.load(Ordering::SeqCst), 0);
    }
}
