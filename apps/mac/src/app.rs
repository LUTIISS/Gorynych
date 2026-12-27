//! The app: the service and the windows that show its page. Closing them leaves the agents at work; the Dock and the
//! icon in the menu bar bring the main one back. The page is the same one a browser gets, and has no way into the app:
//! what agents write is shown there. A chat gets a window of its own when the page asks for one the way any page does.

use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::process::exit;
use std::rc::Rc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};
use gorynych_core::ends::Leaving;
use gorynych_core::model::{Chat, Left, MemberState, Push};
use gorynych_core::{Core, Paths, cut, language, log};
use gorynych_core::{note, say, word};
use gorynych_server::companion::{self, Around, Away, Chosen, Key, Shown, Speech, keys};
use gorynych_server::news::{ASK, Can, Kind as Reason, News, Now, Watch, Word};
use gorynych_server::{Facts, Home, Server, Service, SlateWish, Update, Wish as Asked, new_link};
use objc2::MainThreadMarker;
use objc2_foundation::NSString;
use serde_json::{Map, Value};
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS as _};
use tao::window::{Theme, WindowId};
use tokio::runtime::Runtime;
use tokio::sync::broadcast::error::RecvError;
use tray_icon::TrayIcon;
use tray_icon::menu::{Menu, MenuEvent};

use crate::companion::{Change, Companion, Shortcut, Touch};
use crate::grip::{Grip, Question};
use crate::keep::{Keep, Kept};
use crate::menus::{Marks, Pick, icon_in_the_menu_bar, main_menu, show_in_the_menu_bar, who};
use crate::notices::{self, Notices, Reply};
use crate::sheet::{
    Kind, Said, Sheet, dress_all, is_small_window, open_in_browser, open_in_its_program, open_microphone_settings,
    show_in_finder, without_place,
};
use crate::update::{self, Ready, Refused, Updates};
use crate::{alert, beside, dock, login, owner, panel};

const MAIN: Kind = Kind { path: "/", size: (1240.0, 820.0), check: false };
const CHAT_SIZE: (f64, f64) = (560.0, 780.0);
const OVERVIEW_SIZE: (f64, f64) = (420.0, 780.0);
const FILE_SIZE: (f64, f64) = (860.0, 760.0);
/// Where a companion is chosen, and right there how he stands on the desktop.
const COMPANIONS: &str = "/settings/wardrobe#companions";
const ON_THE_DESKTOP: &str = "/settings/wardrobe#desktop";

enum Wish {
    Pick(Pick),
    Said(Said),
    /// Now and then: where the windows are.
    Keep,
    /// The page in one of our windows wants something that only the app can do.
    Asked(Asked),
    News(Vec<Word>),
    /// The person has chosen the look of the page, and with it the one of the windows.
    Dress(Option<Theme>),
    /// The icon in the Dock that the person has chosen, if it is not the usual one.
    Wear(Option<String>),
    /// The person has chosen another language.
    Speak,
    /// The net was cut off, or it is open again.
    Net,
    /// What the person has chosen for the companion, and the palette of the page.
    Choose(Chosen, String),
    /// What the companion has to show, and whether words come at this moment.
    Shows(Shown, bool),
    /// The person has done something with him.
    Touch(Touch),
    /// Another companion, by his name on the page.
    Become(String),
    /// The Mac around the companion is not as it was.
    Around(Change),
    /// Which overviews have windows of their own, by the settings.
    Out(HashSet<String>),
    /// Somebody has pressed in the upper part of a window: what lies there?
    Press(Question),
    /// Whether the window can be taken hold of there, for the press with this number.
    Free(u64, bool),
    /// The person has done something with a notice.
    Reply(Reply),
    /// The companion has told it a while ago. macOS does so now, if nobody has done anything about it.
    Banner(String),
    /// A newer version of the app waits for its moment.
    Ready(Ready),
    /// What was said to a chat of another Mac has not got there.
    Failed(String),
    /// Whether to leave: the person has answered, or there was nothing to ask about.
    Leave(bool),
    /// To leave, and to end what agents have left running as well.
    LeaveNothing(Vec<String>),
    /// Every program has ended, nothing holds the app any more.
    Closed,
    /// Only with `--check`.
    TooLong,
}

type Menus = (Result<(Menu, Marks)>, Result<(TrayIcon, Marks)>);

/// Whatever has a mark in one of the menus shows how it is now.
fn tell_marks(kept: Option<&Menus>, is_out: bool) {
    let Some((menu, icon)) = kept else { return };
    let all = menu.iter().map(|(_, marks)| marks).chain(icon.iter().map(|(_, marks)| marks));
    all.for_each(|marks| marks.tell(login::is_on(), is_out, cut::is_cut()));
}

/// `check` opens the real page in a window that nobody sees, tells whether it works, and ends. The build runs it.
pub fn run(check: bool) -> ! {
    // Before anything can go wrong and has to be told.
    language::learn_from_the_mac();
    let ready = Runtime::new().context("no runtime").and_then(|runtime| {
        let paths = Paths::usual()?;
        log::begin(&paths.logs);
        let service = runtime.block_on(start(&paths, check))?;
        Ok((runtime, paths, service))
    });
    let (runtime, paths, service) = match ready {
        Ok(ready) => ready,
        Err(problem) => fail(check, &problem),
    };
    let mut events = EventLoopBuilder::<Wish>::with_user_event().build();
    if beside::came_back() {
        log::event("app", "opened again after a fall");
        events.set_activate_ignoring_other_apps(false);
    }
    if check {
        events.set_activation_policy(ActivationPolicy::Prohibited);
        events.set_activate_ignoring_other_apps(false);
    }
    match Desk::new(&events, &service, Keep::open(&paths.data), check) {
        Ok(desk) => desk.run(events, runtime, service),
        Err(problem) => fail(check, &problem),
    }
}

async fn start(paths: &Paths, check: bool) -> Result<Service> {
    let home = if check { Home::anywhere().await? } else { Home::usual().await? };
    Service::start(paths, home, true).await
}

fn fail(check: bool, problem: &anyhow::Error) -> ! {
    note!("{problem:#}");
    if !check {
        alert::tell(word!("Горыныч не запустился", "Gorynych did not start"), &format!("{problem:#}"));
    }
    exit(1)
}

struct Desk {
    main: Sheet,
    /// Chats and overviews in windows of their own.
    chats: HashMap<WindowId, Sheet>,
    /// The settings that say so of overviews (`out_of`), as they were heard last.
    out: HashSet<String>,
    keep: Keep,
    origin: String,
    key: String,
    wishes: EventLoopProxy<Wish>,
    /// Only while the app is running for the person.
    notices: Option<Notices>,
    /// What the icon in the menu bar shows.
    now: Now,
    /// The one in the Dock, as soon as it is known: without a name it is the usual one.
    icon: Option<Option<String>>,
    /// The question about leaving is on the screen, or the app is leaving already.
    asking: bool,
    /// By the head of a window it can be moved.
    grip: Grip,
    /// Only while the app is running for the person.
    companion: Option<Companion>,
    /// What opens his slate from anywhere.
    shortcut: Option<Shortcut>,
    /// The version that takes the place of this one when the app is closed.
    ready: Option<Ready>,
    /// It is closed only to be opened again as the newer one.
    renews: bool,
    /// What agents have left running and what is to end together with the app: the person has said so.
    ends: Vec<String>,
    check: bool,
}

impl Desk {
    fn new(events: &EventLoop<Wish>, service: &Service, keep: Keep, check: bool) -> Result<Self> {
        let origin = format!("http://127.0.0.1:{}", service.port);
        let key = service.server.window_key().context("the window has its key already")?;
        let wishes = events.create_proxy();
        let main = Sheet::new(events, &origin, &key, &Kind { check, ..MAIN }, passed_on(&wishes))?;
        if !check {
            // Where the person has put the window, it opens the next time.
            main.native().setFrameAutosaveName(&NSString::from_str("main"));
        }
        let page = wishes.clone();
        service.server.belongs_to(Box::new(move |asked| {
            let _ = page.send_event(Wish::Asked(asked));
        }));
        Ok(Self {
            main,
            chats: HashMap::new(),
            out: HashSet::new(),
            keep,
            origin,
            key,
            wishes,
            notices: None,
            now: Now::default(),
            icon: None,
            asking: false,
            grip: Grip::default(),
            companion: None,
            shortcut: None,
            ready: None,
            renews: false,
            ends: Vec::new(),
            check,
        })
    }

    fn run(mut self, events: EventLoop<Wish>, runtime: Runtime, service: Service) -> ! {
        let wishes = self.wishes.clone();
        MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |event: MenuEvent| {
            let id = event.id.as_ref();
            let wish = Pick::read(id).map(Wish::Pick).or_else(|| Some(Wish::Become(who(id)?.to_owned())));
            if let Some(wish) = wish {
                let _ = wishes.send_event(wish);
            }
        })));
        let mut kept = None;
        let mut closed = false;
        events.run(move |event, target, flow| {
            // Mostly there is no companion, or he stands still.
            *flow = self.companion.as_ref().and_then(Companion::next).map_or(ControlFlow::Wait, ControlFlow::WaitUntil);
            let core = &service.server.core;
            match event {
                Event::NewEvents(StartCause::Init) if self.check => {
                    self.main.question();
                    self.later(&runtime, Duration::from_secs(40), || Wish::TooLong);
                }
                // Only now is the app running, and macOS takes a menu and an icon.
                Event::NewEvents(StartCause::Init) => {
                    // The app before this one was opened at the sign-in, under another id.
                    if update::takes_the_note(core.data()) {
                        let _ = login::set(true);
                    }
                    let is_cut = cut::is_cut();
                    let menu = main_menu(login::is_on(), false, is_cut);
                    let icon = icon_in_the_menu_bar(self.now, false, is_cut);
                    for problem in [menu.as_ref().err(), icon.as_ref().err()].into_iter().flatten() {
                        note!("{problem:#}");
                    }
                    kept = Some((menu, icon));
                    let presses = self.wishes.clone();
                    self.grip = Grip::new(move |question| {
                        let _ = presses.send_event(Wish::Press(question));
                    });
                    self.companion = self.a_companion(core.data());
                    let calls = self.wishes.clone();
                    self.shortcut = Some(Shortcut::new(move || {
                        let _ = calls.send_event(Wish::Touch(Touch::Call));
                    }));
                    self.open_again(target, core);
                    self.show_at_first();
                    beside::stay(core.data());
                    self.later(&runtime, KEEP_EVERY, || Wish::Keep);
                    self.watch(&runtime, &service.server);
                    self.watch_for_the_companion(&runtime, &service.server);
                    self.look_for_updates(&runtime, &service.server);
                }
                // The companion is a window as well, and nobody presses the icon in the Dock for him.
                Event::Reopen { .. } if !self.has_a_window() => self.main.show(),
                Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. } => self.close(window_id, core),
                Event::WindowEvent { window_id, event: WindowEvent::ThemeChanged(theme), .. } => {
                    self.sheet(window_id).dress(theme);
                    // Every window tells of it, and he needs to hear it once.
                    if let Some(companion) = self.companion.as_mut().filter(|_| window_id == self.main.id()) {
                        companion.dress(theme == Theme::Dark);
                    }
                }
                Event::MainEventsCleared => {
                    if let Some(companion) = &mut self.companion {
                        companion.turn(Instant::now());
                    }
                }
                Event::UserEvent(Wish::Said(Said::Open(path))) => self.open(target, &path),
                Event::UserEvent(Wish::Said(Said::Title(id, title))) => self.sheet(id).name(&title),
                Event::UserEvent(Wish::Said(Said::Blank(id))) => {
                    note!("macOS has ended the page of a window, and it is loaded anew");
                    self.sheet(id).reload();
                }
                Event::UserEvent(Wish::Said(Said::NotSaved(id))) => alert::tell_over(
                    self.sheet(id).native(),
                    word!("Файл не сохранился", "The file was not saved"),
                    word!(
                        "Проверь, есть ли место на диске, и попробуй ещё раз",
                        "See whether the disk has room, and try again"
                    ),
                ),
                Event::UserEvent(Wish::Said(Said::Report(said))) => {
                    println!("{said}");
                    runtime.block_on(core.close());
                    exit(if said.contains(r#""works":true"#) { 0 } else { 1 });
                }
                Event::UserEvent(Wish::Ready(ready)) => {
                    log::event("update", &format!("{} is ready", ready.version));
                    self.ready = Some(ready);
                }
                Event::UserEvent(Wish::Asked(Asked::Restart)) => self.restart(&runtime),
                Event::UserEvent(Wish::Asked(asked)) => {
                    self.asked(asked, core);
                    tell_marks(kept.as_ref(), self.is_companion_out());
                }
                Event::UserEvent(Wish::News(words)) => {
                    let before = self.now;
                    self.news(words, &runtime);
                    if self.now != before
                        && let Some((_, Ok((icon, _)))) = &kept
                        && let Err(problem) = show_in_the_menu_bar(icon, self.now)
                    {
                        note!("{problem:#}");
                    }
                }
                Event::UserEvent(Wish::Net) => tell_marks(kept.as_ref(), self.is_companion_out()),
                Event::UserEvent(Wish::Dress(theme)) => self.dress(theme),
                Event::UserEvent(Wish::Wear(icon)) => self.wear(icon, core.data()),
                Event::UserEvent(Wish::Speak) => {
                    let is_out = self.is_companion_out();
                    let is_cut = cut::is_cut();
                    let menu = main_menu(login::is_on(), is_out, is_cut);
                    kept = Some((menu, icon_in_the_menu_bar(self.now, is_out, is_cut)));
                    if let Some(notices) = &self.notices {
                        notices.name_the_buttons();
                    }
                }
                Event::UserEvent(Wish::Choose(chosen, palette)) => {
                    // Without him on the desktop there is nothing to open, and the keys belong to whoever wants them.
                    let keys = chosen.keys.clone().filter(|_| chosen.is_out && chosen.who.is_some());
                    if let Some(shortcut) = &mut self.shortcut {
                        shortcut.take(keys.as_deref());
                    }
                    if let Some(companion) = &mut self.companion {
                        companion.choose(chosen, &palette);
                    }
                    tell_marks(kept.as_ref(), self.is_companion_out());
                }
                Event::UserEvent(Wish::Shows(shown, speaks)) => {
                    if let Some(companion) = &mut self.companion {
                        companion.show(shown, speaks);
                    }
                }
                Event::UserEvent(Wish::Touch(touch)) => self.touched(touch, core),
                Event::UserEvent(Wish::Become(who)) => set(core, [(Chosen::WHO, who.into())]),
                Event::UserEvent(Wish::Around(change)) => {
                    if let Some(companion) = &mut self.companion {
                        companion.hear_of(change);
                    }
                }
                Event::UserEvent(Wish::Out(out)) => self.call_back(out, core),
                Event::UserEvent(Wish::Press(question)) => self.look_under(&question),
                Event::UserEvent(Wish::Free(turn, is_free)) => self.grip.hear(turn, is_free),
                Event::UserEvent(Wish::Reply(reply)) if reply.goes_there() => {
                    let (server, wishes) = (service.server.clone(), self.wishes.clone());
                    runtime.spawn(async move {
                        let done = match reply {
                            Reply::Allow { ask, yes } => server.answer_there(&ask, yes).await,
                            Reply::Say { chat, text } => server.say_there(&chat, &text).await,
                            Reply::Open(_) | Reply::Page(_) => Ok(()),
                        };
                        if let Err(problem) = done {
                            let _ = wishes.send_event(Wish::Failed(format!("{problem:#}")));
                        }
                    });
                }
                Event::UserEvent(Wish::Reply(reply)) => self.reply(reply, core),
                Event::UserEvent(Wish::Failed(problem)) => self.did_not_work(&problem),
                Event::UserEvent(Wish::Banner(name)) => {
                    let news = self.companion.as_ref().and_then(|companion| companion.unheard(&name));
                    if let (Some(news), Some(notices)) = (news.filter(|news| !self.is_seen(&news.chat)), &self.notices)
                    {
                        notices.tell(news);
                    }
                }
                Event::UserEvent(Wish::Keep) => {
                    self.keep_windows();
                    self.later(&runtime, KEEP_EVERY, || Wish::Keep);
                }
                Event::UserEvent(Wish::Pick(Pick::Quit)) => self.ask_to_leave(core),
                Event::UserEvent(Wish::Leave(false)) => (self.asking, self.renews) = (false, false),
                Event::UserEvent(Wish::LeaveNothing(left)) => {
                    self.ends = left;
                    let _ = self.wishes.send_event(Wish::Leave(true));
                }
                Event::UserEvent(Wish::Leave(true)) if self.renews && !self.takes_over() => {}
                Event::UserEvent(Wish::Leave(true)) => {
                    self.keep_windows();
                    self.main.hide();
                    self.chats.values().for_each(Sheet::hide);
                    self.companion = None;
                    core.leaves(if self.renews { Leaving::Renewed } else { Leaving::Closed });
                    let (server, wishes) = (service.server.clone(), self.wishes.clone());
                    let (left, of) = (std::mem::take(&mut self.ends), core.clone());
                    runtime.spawn(async move {
                        let end = tokio::task::spawn_blocking(move || {
                            for id in left {
                                // It may have ended by itself since the question.
                                let _ = of.end_left(&id);
                            }
                        });
                        let _ = tokio::join!(server.close(), end);
                        let _ = wishes.send_event(Wish::Closed);
                    });
                }
                Event::UserEvent(Wish::Pick(pick)) => {
                    self.pick(pick, &service.server, target);
                    // macOS changes a mark with the press itself, also when nothing has come of it.
                    tell_marks(kept.as_ref(), self.is_companion_out());
                }
                Event::UserEvent(Wish::Closed) => {
                    self.make_room(core.data());
                    closed = true;
                    *flow = ControlFlow::Exit;
                }
                Event::UserEvent(Wish::TooLong) => {
                    note!("The page has not answered");
                    exit(1);
                }
                // The Mac is shutting down, or somebody has chosen Quit in the Dock.
                Event::LoopDestroyed if !closed => {
                    self.keep_windows();
                    runtime.block_on(service.server.close());
                    self.make_room(core.data());
                }
                _ => {}
            }
            // Dropping the icon would take it out of the menu bar.
            let _ = &kept;
        })
    }

    fn later(&self, runtime: &Runtime, wait: Duration, wish: impl FnOnce() -> Wish + Send + 'static) {
        let wishes = self.wishes.clone();
        runtime.spawn(async move {
            tokio::time::sleep(wait).await;
            let _ = wishes.send_event(wish());
        });
    }

    /// Follows everything that happens, for the notices.
    fn watch(&mut self, runtime: &Runtime, server: &Arc<Server>) {
        let core = &server.core;
        let replies = self.wishes.clone();
        self.notices = Notices::new(move |reply| {
            let _ = replies.send_event(Wish::Reply(reply));
        });
        self.dress(theme_of(core.setting("theme").as_ref()));
        self.wear(name_of(core.setting("icon").as_ref()), core.data());
        let Ok((first, mut pushes)) = server.everything() else { return };
        let (wishes, mut watch) = (self.wishes.clone(), Watch::default());
        let mut spoken = language::now();
        runtime.spawn(async move {
            for push in first {
                let _ = wishes.send_event(Wish::News(watch.hear(&push)));
            }
            loop {
                match pushes.recv().await {
                    Ok(push) => {
                        if let Push::Settings { settings, language } = &*push {
                            if std::mem::replace(&mut spoken, *language) != *language {
                                let _ = wishes.send_event(Wish::Speak);
                            }
                            let _ = wishes.send_event(Wish::Dress(theme_of(settings.get("theme"))));
                            let _ = wishes.send_event(Wish::Wear(name_of(settings.get("icon"))));
                            let _ = wishes.send_event(Wish::Out(all_out(settings)));
                        }
                        if matches!(&*push, Push::Net { .. }) {
                            let _ = wishes.send_event(Wish::Net);
                        }
                        let words = watch.hear(&push);
                        if !words.is_empty() && wishes.send_event(Wish::News(words)).is_err() {
                            return;
                        }
                    }
                    Err(RecvError::Lagged(_)) => {}
                    Err(RecvError::Closed) => return,
                }
            }
        });
    }

    /// Follows it once more, for the companion.
    fn watch_for_the_companion(&self, runtime: &Runtime, server: &Arc<Server>) {
        /// So often he looks at the clock: for the night, and for a limit that has begun anew.
        const CLOCK: Duration = Duration::from_secs(60);
        let (server, wishes) = (server.clone(), self.wishes.clone());
        runtime.spawn(async move {
            // Whoever has missed something begins anew: he must not show what is not so.
            'anew: while let Ok((first, mut pushes)) = server.everything() {
                let (mut around, mut told) = (Around::default(), None);
                for push in first {
                    if let Push::Snapshot { state, .. } = &push {
                        let _ = wishes.send_event(chosen(&state.settings));
                    }
                    around.hear(&push, Instant::now());
                }
                let mut is_new = true;
                loop {
                    let silence = around.silence(Instant::now());
                    let speaks = silence.is_some();
                    if is_new || told.as_ref().is_some_and(|(_, spoke)| *spoke != speaks) {
                        let next = Some((around.shown_now(), speaks));
                        if let Some((shown, speaks)) = next.clone().filter(|_| told != next) {
                            let _ = wishes.send_event(Wish::Shows(shown, speaks));
                        }
                        told = next;
                    }
                    is_new = match tokio::time::timeout(silence.unwrap_or(CLOCK), pushes.recv()).await {
                        Ok(Ok(push)) => {
                            if let Push::Settings { settings, .. } = &*push {
                                let _ = wishes.send_event(chosen(settings));
                            }
                            around.hear(&push, Instant::now())
                        }
                        Ok(Err(RecvError::Lagged(_))) => continue 'anew,
                        Ok(Err(RecvError::Closed)) => return,
                        // He falls silent after the last word, or a minute has passed.
                        Err(_) => true,
                    };
                }
            }
        });
    }

    /// Now, and then again and again for as long as the app is open.
    fn look_for_updates(&self, runtime: &Runtime, server: &Arc<Server>) {
        const AT_FIRST: Duration = Duration::from_secs(20);
        const EVERY: Duration = Duration::from_secs(10 * 60);
        let Some(mut updates) = Updates::of_this_app(server.core.data()) else { return };
        let (server, wishes) = (server.clone(), self.wishes.clone());
        runtime.spawn(async move {
            tokio::time::sleep(AT_FIRST).await;
            updates.clean_up();
            loop {
                // Whoever does not want the app to ask in the net can say so.
                let may_ask = server.core.setting("updates") != Some(false.into()) && !cut::is_cut();
                let look = tokio::task::spawn_blocking(move || (updates.look(may_ask), updates));
                let Ok((found, back)) = look.await else { return };
                updates = back;
                match found {
                    Some(Ok(ready)) => {
                        server.tell_update(Update { version: ready.version.clone(), problem: None });
                        let _ = wishes.send_event(Wish::Ready(ready));
                    }
                    Some(Err(Refused { version, problem })) => {
                        note!("{version} is not good enough: {problem:#}");
                        server.tell_update(Update { version, problem: Some(format!("{problem:#}")) });
                    }
                    None => {}
                }
                tokio::time::sleep(EVERY).await;
            }
        });
    }

    fn renew(&mut self, core: &Core) {
        if self.ready.is_some() && !self.asking {
            self.renews = true;
            self.ask_to_leave(core);
        }
    }

    /// For whoever hopes that a new beginning helps. Nobody is asked and nothing is waited for: what makes one press here may be
    /// a core that does not answer any more.
    fn restart(&mut self, runtime: &Runtime) {
        const LONGEST: Duration = Duration::from_secs(12);
        if std::mem::replace(&mut self.asking, true) {
            return;
        }
        log::event("app", "is to be opened again");
        // A newer one takes its turn when nothing is wrong.
        (self.ready, self.renews) = (None, true);
        let _ = self.wishes.send_event(Wish::Leave(true));
        self.later(runtime, LONGEST, || Wish::Closed);
    }

    /// Puts the new version in the place of this one, which goes on until it is closed. When macOS does not let it, nothing
    /// is closed.
    fn takes_over(&mut self) -> bool {
        let Some(problem) = self.ready.as_ref().and_then(|ready| ready.take_over().err()) else { return true };
        (self.asking, self.renews) = (false, false);
        note!("the new version was not put in place: {problem:#}");
        alert::tell_over(
            self.main.native(),
            word!("Не получилось обновить", "The update did not work"),
            &format!("{problem:#}"),
        );
        false
    }

    /// The last thing before the end. A version that has waited all the time is there the next time the app is opened.
    fn make_room(&self, data: &Path) {
        let done = match &self.ready {
            Some(ready) if self.renews => ready.open_after_us(),
            Some(ready) => ready.take_over(),
            None if self.renews => update::open_again(),
            None => return,
        };
        let has_new_id = self.ready.as_ref().is_some_and(|ready| ready.has_new_id);
        match done {
            // Under a new id it is another app for macOS, and this one will never be opened again.
            Ok(()) if has_new_id && login::is_on() => {
                update::leave_a_note(data);
                let _ = login::set(false);
            }
            Ok(()) => {}
            Err(problem) => note!("the app was not opened again, or not as the new one: {problem:#}"),
        }
    }

    /// macOS tells only about a theme that was changed in its own settings.
    fn dress(&mut self, theme: Option<Theme>) {
        if let Some(now) = dress_all(theme) {
            self.chats.values().chain([&self.main]).for_each(|sheet| sheet.dress(now));
            if let Some(companion) = &mut self.companion {
                companion.dress(now == Theme::Dark);
            }
        }
    }

    /// The settings are told as a whole, so mostly this is the icon that is there already.
    fn wear(&mut self, icon: Option<String>, data: &Path) {
        if self.icon.as_ref() == Some(&icon) {
            return;
        }
        match dock::wear(icon.as_deref(), data) {
            Ok(()) => self.icon = Some(icon),
            Err(problem) => note!("the icon stays as it was: {problem:#}"),
        }
    }

    fn news(&mut self, words: Vec<Word>, runtime: &Runtime) {
        for word in words {
            match word {
                Word::Count(chats) => notices::count(chats),
                Word::Now(now) => self.now = now,
                Word::Tell(news) if !self.is_seen(&news.chat) => self.tell(news, runtime),
                Word::Tell(_) => {}
                Word::Take(name) => {
                    self.companion.iter_mut().for_each(|companion| companion.take(&name));
                    self.notices.iter().for_each(|notices| notices.take(&name));
                }
                Word::Begins => self.notices.iter().for_each(Notices::may_we),
            }
        }
    }

    /// While the companion is in sight only he speaks, and macOS after a minute in which nobody has done anything about it.
    fn tell(&mut self, news: News, runtime: &Runtime) {
        if let Some(companion) = &mut self.companion
            && companion.tell(news.clone())
        {
            // What only says more is told together with what it belongs to.
            if !news.quiet {
                self.later(runtime, Speech::PATIENCE, move || Wish::Banner(news.name));
            }
            return;
        }
        if let Some(notices) = &self.notices {
            notices.tell(&news);
        }
    }

    /// The main window tells everything itself, and a window with a chat tells what happens in it.
    fn is_seen(&self, chat: &str) -> bool {
        let of_chat = window_of(chat);
        self.main.is_in_front() || self.chats.values().any(|sheet| sheet.path == of_chat && sheet.is_in_front())
    }

    fn reply(&mut self, reply: Reply, core: &Arc<Core>) {
        let done = match reply {
            Reply::Open(chat) => {
                let of_chat = window_of(&chat);
                match self.chats.values().find(|sheet| sheet.path == of_chat) {
                    Some(sheet) => sheet.show(),
                    None => self.main.go(&format!("/chat/{chat}")),
                }
                Ok(())
            }
            Reply::Page(path) => {
                self.main.go(&path);
                Ok(())
            }
            Reply::Allow { ask, yes } => core.answer(&ask, yes, None, Default::default()),
            Reply::Say { chat, text } => core.say_again(&chat, &text).map(drop),
        };
        if let Err(problem) = done {
            self.did_not_work(&format!("{problem:#}"));
        }
    }

    fn did_not_work(&self, problem: &str) {
        alert::tell_over(self.main.native(), word!("Не получилось", "That did not work"), problem);
        self.main.show();
    }

    fn a_companion(&self, data: &Path) -> Option<Companion> {
        let (touches, changes) = (self.wishes.clone(), self.wishes.clone());
        let heard = Rc::new(move |touch| {
            let _ = touches.send_event(Wish::Touch(touch));
        });
        Some(Companion::new(MainThreadMarker::new()?, data, (&self.origin, &self.key), heard, move |change| {
            let _ = changes.send_event(Wish::Around(change));
        }))
    }

    fn is_companion_out(&self) -> bool {
        self.companion.as_ref().is_some_and(|companion| companion.chosen().there_now().is_some())
    }

    /// He comes out onto the desktop, or goes back to the chats. Without anybody chosen it leads to where one chooses.
    fn let_out(&self, core: &Core) {
        let Some(companion) = &self.companion else { return };
        match (companion.chosen().who.is_some(), self.is_companion_out()) {
            (false, _) => self.main.go(COMPANIONS),
            (_, true) => forget(core, Chosen::OUT),
            (_, false) => {
                let yes = Value::Bool(true);
                set(core, [(Chosen::OUT, yes.clone()), (Chosen::AWAY, Value::Null), (Chosen::OFFERED, yes)]);
            }
        }
    }

    fn touched(&mut self, touch: Touch, core: &Arc<Core>) {
        let Some(companion) = &mut self.companion else { return };
        match touch {
            Touch::Menu => {
                if let Err(problem) = companion.open_menu() {
                    note!("no menu for the companion: {problem:#}");
                }
            }
            Touch::Near(near) => companion.come_near(near),
            Touch::Carried => companion.carried(),
            Touch::PutDown => companion.put_down(),
            Touch::Hide => self.hide_the_companion(false, core),
            // Under what he has said when he went.
            Touch::Key(key, name) if name.is_empty() => {
                companion.forget_goodbye();
                if key == Key::Back {
                    forget(core, Chosen::AWAY);
                }
            }
            Touch::Key(key, name) => {
                let Some(news) = companion.knows(&name).cloned() else { return };
                self.answered(key, news, core);
            }
            // What he holds and what he says is the same thing.
            Touch::Letter => match companion.says().cloned() {
                Some(news) => self.answered(Key::Open, news, core),
                None => self.open_what_he_speaks_of(core),
            },
            Touch::Press if companion.is_slate_open() => companion.close_slate(),
            Touch::Press => self.open_slate(None),
            Touch::Call if companion.is_slate_open() => companion.close_slate(),
            Touch::Call => {
                if companion.chosen().away != Away::No {
                    forget(core, Chosen::AWAY);
                }
                companion.come();
                self.open_slate(None);
            }
            Touch::Left(left) => {
                let sheets: Vec<isize> =
                    self.chats.values().chain([&self.main]).map(|sheet| sheet.native().windowNumber()).collect();
                companion.left(left, &sheets);
            }
            Touch::Edge => companion.expect_the_dock(),
        }
    }

    /// He goes out of sight and says how he comes back.
    fn hide_the_companion(&mut self, until_tomorrow: bool, core: &Core) {
        if let Some(companion) = &mut self.companion {
            companion.close_slate();
            companion.say_goodbye(until_tomorrow);
        }
        set(core, [(Chosen::AWAY, if until_tomorrow { companion::until_tomorrow() } else { true.into() })]);
    }

    fn open_what_he_speaks_of(&mut self, core: &Arc<Core>) {
        match self.companion.as_ref().and_then(Companion::chat).map(str::to_owned) {
            Some(chat) => self.reply(Reply::Open(chat), core),
            None => self.main.show(),
        }
    }

    /// Without his slate the window of the app has the same.
    fn open_slate(&mut self, chat: Option<&str>) {
        let Some(companion) = &mut self.companion else { return };
        if let Err(problem) = companion.open_slate(chat) {
            note!("no slate beside the companion: {problem:#}");
            self.main.go(&chat.map_or_else(|| "/new".to_owned(), |chat| format!("/chat/{chat}")));
        }
    }

    fn wanted_on_the_slate(&mut self, wish: SlateWish, core: &Arc<Core>) {
        if let Some(companion) = &mut self.companion {
            companion.close_slate();
        }
        match wish {
            // He takes up his hammer, and that is answer enough.
            SlateWish::Close | SlateWish::Begun(_) => {}
            SlateWish::App => self.main.show(),
            SlateWish::Chat(chat) => self.reply(Reply::Open(chat), core),
        }
    }

    /// A key of what the companion says.
    fn answered(&mut self, key: Key, news: News, core: &Arc<Core>) {
        let Some(companion) = &mut self.companion else { return };
        match key {
            // Nobody has offered it, so nobody can have pressed it.
            Key::Allow | Key::Deny if !keys(&news).contains(&key) => {}
            Key::Allow | Key::Deny => {
                companion.take(&news.name);
                let ask = news.name.strip_prefix(ASK).unwrap_or_default();
                let reply = Reply::Allow { ask: ask.to_owned(), yes: key == Key::Allow };
                if reply.goes_there() {
                    let _ = self.wishes.send_event(Wish::Reply(reply));
                } else if let Err(problem) = core.answer(ask, key == Key::Allow, None, Default::default()) {
                    let who = word!("Не получилось", "That did not work").to_owned();
                    companion.tell(News {
                        who,
                        text: format!("{problem:#}"),
                        can: Can::Open,
                        kind: Reason::Failed,
                        ..news
                    });
                }
            }
            Key::Open => {
                companion.hush(&news.name);
                self.reply(Reply::Open(news.chat), core);
            }
            Key::GoOn => {
                companion.hush(&news.name);
                self.open_slate(Some(&news.chat));
            }
            Key::Hush => companion.hush(&news.name),
            Key::Back => {}
        }
    }

    fn has_a_window(&self) -> bool {
        self.chats.values().chain([&self.main]).any(|sheet| sheet.native().isVisible())
    }

    fn asked(&mut self, asked: Asked, core: &Arc<Core>) {
        match asked {
            Asked::Slate(wish) => self.wanted_on_the_slate(wish, core),
            Asked::Renew => self.renew(core),
            Asked::Restart => {}
            Asked::Microphone => open_microphone_settings(),
            Asked::Print => self.in_front().print(),
            Asked::AirDrop(file) => panel::hand_over(&file),
            Asked::Owner { why, tell } => {
                let tell = Mutex::new(Some(tell));
                owner::ask(&why, move |yes| {
                    if let Some(tell) = tell.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take() {
                        let _ = tell.send(yes);
                    }
                });
            }
            // Also while the window is in front: nothing on the page tells of it by itself.
            Asked::Tell(news) => self.notices.iter().for_each(|notices| notices.tell(&news)),
            Asked::TakeBack(name) => self.notices.iter().for_each(|notices| notices.take(&name)),
            Asked::Folder(chosen) => panel::choose_folder(self.in_front().native(), move |path| {
                let _ = chosen.send(path);
            }),
            Asked::Reveal(place) => show_in_finder(&place),
            Asked::Open(file) => open_in_its_program(&file),
            Asked::Facts { at_login, tell } => {
                if let Some(Err(problem)) = at_login.map(login::set) {
                    let _ = tell.send(Err(anyhow::anyhow!(problem)));
                    return;
                }
                let at_login = login::is_on();
                let keys = self.shortcut.as_ref().and_then(Shortcut::works);
                let aside = self.companion.as_ref().is_some_and(Companion::is_aside).then_some(true);
                let tell = Cell::new(Some(tell));
                let then = move |notices| {
                    if let Some(tell) = tell.take() {
                        let _ = tell.send(Ok(Facts { at_login, notices, keys, aside }));
                    }
                };
                match &self.notices {
                    Some(notices) => notices.are_shown(then),
                    None => then(None),
                }
            }
        }
    }

    fn sheet(&self, id: WindowId) -> &Sheet {
        self.chats.get(&id).unwrap_or(&self.main)
    }

    fn look_under(&self, question: &Question) {
        let all = std::iter::once(&self.main).chain(self.chats.values());
        let Some(sheet) = all.into_iter().find(|sheet| sheet.native().windowNumber() == question.window) else {
            return;
        };
        let (turn, wishes) = (question.turn, self.wishes.clone());
        sheet.is_free_at(question.x, question.y, move |is_free| {
            let _ = wishes.send_event(Wish::Free(turn, is_free));
        });
    }

    /// The window that the person works in.
    fn in_front(&mut self) -> &mut Sheet {
        self.chats.values_mut().find(|sheet| sheet.is_in_front()).unwrap_or(&mut self.main)
    }

    /// A chat that has a window already comes to the front.
    fn open(&mut self, target: &EventLoopWindowTarget<Wish>, path: &str) {
        let is_open = |sheet: &&Sheet| sheet.path == without_place(path);
        if let Some(sheet) = self.chats.values().find(is_open) {
            return if sheet.path == path { sheet.show() } else { sheet.go(path) };
        }
        if let Some(sheet) = self.add(target, path) {
            let beside = self.chats.values().find(|other| other.is_in_front()).unwrap_or(&self.main);
            self.chats[&sheet].put_beside(beside);
            self.chats[&sheet].show();
            self.keep_windows();
        }
    }

    /// As they were left the last time.
    fn open_again(&mut self, target: &EventLoopWindowTarget<Wish>, core: &Core) {
        for Kept { path, frame } in self.keep.last() {
            if let Some(sheet) = self.add(target, &path) {
                self.chats[&sheet].put(&frame);
                self.chats[&sheet].show();
            }
        }
        // An overview whose window did not come back is beside its chat again.
        let there: HashSet<String> = self.chats.values().filter_map(|sheet| out_of(&sheet.path)).collect();
        self.out = core.state().map(|state| all_out(&state.settings)).unwrap_or_default();
        self.out.difference(&there).for_each(|name| forget(core, name));
    }

    /// The person wants an overview beside the chat again. A page cannot close a window of the app.
    fn call_back(&mut self, out: HashSet<String>, core: &Core) {
        let gone: HashSet<String> = self.out.difference(&out).cloned().collect();
        self.out = out;
        let is_back = |sheet: &Sheet| out_of(&sheet.path).is_some_and(|name| gone.contains(&name));
        let back: Vec<WindowId> = self.chats.iter().filter(|(_, sheet)| is_back(sheet)).map(|(id, _)| *id).collect();
        back.into_iter().for_each(|id| self.close(id, core));
    }

    fn add(&mut self, target: &EventLoopWindowTarget<Wish>, path: &str) -> Option<WindowId> {
        let size = match path.get(..3) {
            Some("/o/") => OVERVIEW_SIZE,
            Some("/f/" | "/st") => FILE_SIZE,
            _ => CHAT_SIZE,
        };
        let kind = Kind { path, size, check: false };
        match Sheet::new(target, &self.origin, &self.key, &kind, passed_on(&self.wishes)) {
            Ok(sheet) => {
                let id = sheet.id();
                self.chats.insert(id, sheet);
                Some(id)
            }
            Err(problem) => {
                note!("no window for {path}: {problem:#}");
                None
            }
        }
    }

    /// The main window only hides: the agents are at work, and it comes back at once.
    fn close(&mut self, id: WindowId, core: &Core) {
        let Some(sheet) = self.chats.remove(&id) else { return self.main.hide() };
        // The page may not have had the time to say so itself.
        if let Some(name) = out_of(&sheet.path).filter(|name| self.out.contains(name)) {
            forget(core, &name);
        }
        self.keep_windows();
    }

    /// Whoever opens the app wants to see it. After a fall nobody has opened it: then its window is as it was, and takes the keyboard from nobody.
    fn show_at_first(&self) {
        match (beside::came_back(), self.keep.was_shown()) {
            (false, _) => self.main.show(),
            (true, true) => self.main.show_behind(),
            (true, false) => {}
        }
    }

    fn keep_windows(&mut self) {
        self.keep.save_whether_shown(self.main.is_shown());
        let mut windows: Vec<Kept> =
            self.chats.values().map(|sheet| Kept { path: sheet.path.clone(), frame: sheet.frame() }).collect();
        windows.sort_by(|a, b| a.path.cmp(&b.path));
        self.keep.save(windows);
    }

    fn pick(&mut self, pick: Pick, server: &Server, target: &EventLoopWindowTarget<Wish>) {
        let core = &server.core;
        match pick {
            Pick::Show => self.main.show(),
            Pick::NewChat => self.main.go("/new"),
            Pick::Devices => self.main.go("/settings/devices"),
            Pick::Settings => self.main.go("/settings"),
            Pick::Broken => self.open(target, "/state"),
            Pick::Detach => {
                let place = self.main.place().replacen("/chat/", "/w/", 1);
                let path = place.split(['?', '#']).next().unwrap_or_default();
                if is_small_window(path) {
                    self.open(target, path);
                } else {
                    // The keys and the menu are there everywhere, and a press that does nothing looks broken.
                    self.main.show();
                    self.main.tell("no-chat-to-detach");
                }
            }
            Pick::Browser => match new_link(&server.home(), |code, ends| core.add_link(code, ends, None)) {
                Ok((url, _)) => open_in_browser(&url),
                Err(problem) => note!("{problem:#}"),
            },
            Pick::AtLogin => {
                if let Err(problem) = login::set(!login::is_on()) {
                    alert::tell_over(self.main.native(), word!("Не получилось", "That did not work"), &problem);
                }
            }
            Pick::Back => self.in_front().step(-1),
            Pick::Forward => self.in_front().step(1),
            Pick::Reload => self.in_front().reload(),
            Pick::Bigger => {
                let sheet = self.in_front();
                sheet.resize(sheet.size() + 0.1);
            }
            Pick::Smaller => {
                let sheet = self.in_front();
                sheet.resize(sheet.size() - 0.1);
            }
            Pick::UsualSize => self.in_front().resize(1.0),
            Pick::Close => {
                let id = self.in_front().id();
                self.close(id, core);
            }
            Pick::Companion => self.let_out(core),
            Pick::Task => self.open_slate(None),
            Pick::BackToChats => forget(core, Chosen::OUT),
            Pick::TillTomorrow => self.hide_the_companion(true, core),
            Pick::Hidden => self.hide_the_companion(false, core),
            Pick::Wardrobe => self.main.go(ON_THE_DESKTOP),
            Pick::Cut => {
                if let Err(problem) = core.switch_net(!cut::is_cut()) {
                    note!("the net is as it was: {problem:#}");
                }
            }
            Pick::Quit => {}
        }
    }

    /// Asks before it takes somebody away from work.
    fn ask_to_leave(&mut self, core: &Core) {
        if std::mem::replace(&mut self.asking, true) {
            return;
        }
        let wishes = self.wishes.clone();
        let chats = core.state().map(|state| state.chats).unwrap_or_default();
        let who = at_work(&chats);
        // An update is over in a moment, and whatever runs beside the app goes on.
        let left = if self.renews { Vec::new() } else { core.goes_on_without_us() };
        if !left.is_empty() {
            return self.ask_about_left(who.as_deref(), &chats, &left);
        }
        let Some(who) = who else {
            let _ = wishes.send_event(Wish::Leave(true));
            return;
        };
        let (words, yes, no) = if self.renews {
            (
                if core.may_go_on() {
                    word!(
                        "Если обновить сейчас, начатые ответы прервутся на минуту и продолжатся сами.",
                        "If you update now, answers that have begun will pause for a minute and go on by themselves."
                    )
                } else {
                    word!(
                        "Если обновить сейчас, начатые ответы оборвутся.",
                        "If you update now, answers that have begun will break off."
                    )
                },
                word!("Обновить", "Update"),
                word!("Позже", "Later"),
            )
        } else {
            (it_breaks_off(), word!("Выйти", "Quit"), word!("Остаться", "Stay"))
        };
        self.main.show();
        alert::ask(
            self.main.native(),
            word!("Агенты ещё работают", "Agents are still working"),
            &format!("{who} {words}"),
            yes,
            no,
            move |leave| {
                let _ = wishes.send_event(Wish::Leave(leave));
            },
        );
    }
}

impl Desk {
    /// A server or a build outlives the app. Somebody may be looking at that very server, so it is only ended when the person
    /// says so.
    fn ask_about_left(&self, who: Option<&str>, chats: &[Chat], left: &[Left]) {
        let wishes = self.wishes.clone();
        let ids = left.iter().map(|one| one.id.clone()).collect();
        let runs = say!("Останется работать: {}.", "This will go on running: {}.", listed(chats, left));
        let (title, words) = match who {
            Some(who) => {
                let title = word!("Агенты ещё работают", "Agents are still working");
                (title, format!("{who} {}\n\n{runs}", it_breaks_off()))
            }
            None => (word!("Агенты кое-что запустили", "Agents have started something"), runs),
        };
        let buttons = [
            word!("Остановить и выйти", "Stop and Quit"),
            word!("Пусть работает, выйти", "Quit, Let It Run"),
            word!("Остаться", "Stay"),
        ];
        self.main.show();
        alert::choose(self.main.native(), title, &words, &buttons, move |pressed| {
            let wish = match pressed {
                0 => Wish::LeaveNothing(ids),
                pressed => Wish::Leave(pressed == 1),
            };
            let _ = wishes.send_event(wish);
        });
    }
}

fn it_breaks_off() -> &'static str {
    word!(
        "Если выйти, начатые ответы оборвутся. Чтобы они продолжали, просто закрой окно.",
        "If you quit, answers that have begun will break off. To let them go on, just close the window."
    )
}

/// What agents have left, each with its chat.
fn listed(chats: &[Chat], left: &[Left]) -> String {
    let one = |left: &Left| match chats.iter().find(|chat| chat.id == left.chat_id) {
        Some(chat) => format!("{} («{}»)", left.name, chat.title),
        None => left.name.clone(),
    };
    let more = left.len().saturating_sub(3);
    let named = left.iter().take(3).map(one).collect::<Vec<_>>().join(", ");
    if more > 0 { say!("{named} и ещё {more}", "{named} and {more} more") } else { named }
}

const KEEP_EVERY: Duration = Duration::from_secs(5);

fn passed_on(wishes: &EventLoopProxy<Wish>) -> impl Fn(Said) + Clone + 'static {
    let wishes = wishes.clone();
    move |said| {
        let _ = wishes.send_event(Wish::Said(said));
    }
}

fn theme_of(setting: Option<&Value>) -> Option<Theme> {
    match setting?.as_str()? {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    }
}

fn name_of(setting: Option<&Value>) -> Option<String> {
    Some(setting?.as_str()?.to_owned())
}

/// With this setting the page keeps that the overview of a project has a window of its own (web/src/overview/own-window.ts).
const OUT: &str = "overviewOut:";

fn out_of(path: &str) -> Option<String> {
    path.strip_prefix("/o/").map(|project| format!("{OUT}{project}"))
}

fn all_out(settings: &Map<String, Value>) -> HashSet<String> {
    settings
        .iter()
        .filter(|(name, value)| name.starts_with(OUT) && **value == true)
        .map(|(name, _)| name.clone())
        .collect()
}

fn forget(core: &Core, setting: &str) {
    set(core, [(setting, Value::Null)]);
}

fn set<const N: usize>(core: &Core, settings: [(&str, Value); N]) {
    let names = settings.each_ref().map(|(name, _)| *name).join(", ");
    let changes = settings.map(|(name, value)| (name.to_owned(), value)).into_iter().collect();
    if let Err(problem) = core.set(&changes) {
        note!("{names} was not kept: {problem:#}");
    }
}

/// What the settings of the page say about the companion.
fn chosen(settings: &Map<String, Value>) -> Wish {
    Wish::Choose(Chosen::of(settings), name_of(settings.get("palette")).unwrap_or_default())
}

fn window_of(chat: &str) -> String {
    format!("/w/{chat}")
}

/// Who has not finished, in words.
fn at_work(chats: &[Chat]) -> Option<String> {
    let busy = |chat: &&Chat| chat.members.iter().any(|member| member.state != MemberState::Idle || member.queued > 0);
    let titles: Vec<String> = chats.iter().filter(busy).map(|chat| format!("«{}»", chat.title)).collect();
    let more = titles.len().saturating_sub(3);
    let named = titles.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
    let rest = if more > 0 { say!(" и ещё {more}", " and {more} more") } else { String::new() };
    (!titles.is_empty()).then(|| say!("Не закончили: {named}{rest}.", "Not finished: {named}{rest}."))
}

#[cfg(test)]
mod tests {
    use gorynych_core::model::{Member, Mode};
    use gorynych_core::provider::Provider;

    use super::*;

    fn chat(title: &str, state: MemberState, queued: usize) -> Chat {
        let member = Member {
            id: "m".into(),
            chat_id: "c".into(),
            account_id: "claude/own".into(),
            provider: Provider::Claude,
            account_name: String::new(),
            model: None,
            effort: None,
            works: None,
            keeps: None,
            mode: Mode::Program,
            state,
            queued,
            later: false,
            role: None,
            suggestion: None,
        };
        Chat {
            id: "c".into(),
            project_id: "p".into(),
            title: title.into(),
            created_at: String::new(),
            updated_at: String::new(),
            archived: false,
            deleted_at: None,
            members: vec![member],
            former: Vec::new(),
            unread: false,
            outcome: None,
            check: None,
            line: Vec::new(),
            held: None,
            stage: None,
            stands: None,
            yours: None,
            folder: None,
            place: None,
            branch: None,
            versions: Vec::new(),
            turned: 0,
            rev: 0,
        }
    }

    #[test]
    fn an_overview_in_its_own_window_is_known_by_its_setting() {
        assert_eq!(out_of("/o/site-1").as_deref(), Some("overviewOut:site-1"));
        assert_eq!(out_of("/w/site-1"), None);
        let settings = serde_json::json!({ "overviewOut:a": true, "overviewOut:b": false, "theme": true });
        assert_eq!(all_out(settings.as_object().unwrap()), HashSet::from(["overviewOut:a".to_owned()]));
    }

    #[test]
    fn leaving_asks_only_while_somebody_works() {
        assert_eq!(at_work(&[]), None);
        assert_eq!(at_work(&[chat("Тихий", MemberState::Idle, 0)]), None);
        let words = at_work(&[chat("Сайт", MemberState::Working, 0), chat("Тихий", MemberState::Idle, 0)]).unwrap();
        assert!(words.contains("«Сайт»") && !words.contains("Тихий"), "{words}");
        assert!(at_work(&[chat("Ждёт", MemberState::Waiting, 0)]).is_some());
        assert!(at_work(&[chat("Очередь", MemberState::Idle, 1)]).is_some());
    }

    #[test]
    fn what_goes_on_without_the_app_is_named_with_its_chat() {
        let left = |name: &str, chat: &str| Left {
            id: name.into(),
            chat_id: chat.into(),
            name: name.into(),
            ports: Vec::new(),
            since: String::new(),
        };
        let chats = [chat("Сайт", MemberState::Idle, 0)];
        let all = [left("npm run dev", "c"), left("vite", "gone"), left("a", "c"), left("b", "c")];
        assert_eq!(listed(&chats, &all[..2]), "npm run dev («Сайт»), vite");
        assert_eq!(listed(&chats, &all), "npm run dev («Сайт»), vite, a («Сайт») и ещё 1");
    }

    #[test]
    fn many_busy_chats_are_counted_instead_of_listed() {
        let chats: Vec<Chat> = (1..=5).map(|n| chat(&format!("Чат {n}"), MemberState::Working, 0)).collect();
        let words = at_work(&chats).unwrap();
        assert!(words.contains("«Чат 3» и ещё 2") && !words.contains("Чат 4"), "{words}");
    }
}
