//! The companion that the person has let out of the chats onto the desktop. What he shows is decided in `gorynych_server::companion`,
//! and here he is drawn, stands somewhere, hears the mouse and moves. The app draws him itself: a page for him would cost more memory
//! than all the rest of the app, and he is there all day.

mod balloon;
mod drawings;
mod figure;
mod health;
#[cfg(test)]
mod look;
mod moves;
mod place;
mod shortcut;
mod slate;
mod stage;
mod tide;
mod world;

use std::path::Path;
use std::rc::Rc;
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};
use gorynych_core::provider::Provider;
use gorynych_core::{note, say, word};
use gorynych_server::companion::{Away, Below, Chosen, Doing, Heads, Key, Mood, Of, Shown, Speech, below, keys};
use gorynych_server::news::{Kind, News};
use objc2::MainThreadMarker;
use objc2_foundation::{NSPoint, NSRect};
use tray_icon::menu::ContextMenu as _;

use balloon::{Balloon, Said, Words};
use drawings::Drawn;
use figure::{HALF, Picture, TALL};
use place::{Display, Places};
use slate::Slate;
use stage::Stage;
use tide::{Step, Tide};

use crate::menus::companion_menu;

pub use shortcut::Shortcut;
pub use slate::Left;
pub use stage::Touch;
pub use world::Change;

/// How often he looks whether everything is well, and whether somebody watches the screen.
const LOOK: Duration = Duration::from_secs(5);
/// And while the person has sent him away, whether it is time to come back.
const LOOK_AWAY: Duration = Duration::from_secs(60);
/// The same while something can be read in his balloon, which is nobody else's business.
const LOOK_WELL: Duration = Duration::from_secs(1);
/// As soon as macOS knows where a new window stands.
const LOOK_AT_ONCE: Duration = Duration::from_millis(300);
/// After a sleep or a change of the displays macOS still moves its windows about for a moment.
const SETTLE: Duration = Duration::from_millis(1500);
/// The way from him to his balloon leads through the air.
const ON_THE_WAY: Duration = Duration::from_millis(500);

pub struct Companion {
    main: MainThreadMarker,
    /// Where the page of his slate is, and what lets it in.
    origin: String,
    key: String,
    heard: Rc<dyn Fn(Touch)>,
    places: Places,
    chosen: Chosen,
    palette: String,
    night: bool,
    shown: Shown,
    /// Since when words come.
    busy: Option<Instant>,
    drawn: Option<Drawn>,
    /// Only while he is on the desktop.
    stage: Option<Stage>,
    /// The person has called him while somebody else sees the screen as well, and he stays until nobody does.
    called: bool,
    look: Instant,
    /// He is made anew then.
    anew: Option<Instant>,
    /// A Dock that hides itself, and lifts him when it comes.
    tide: Tide,
    speech: Speech,
    /// What stands in his balloon, and the name of the news that it is. Without one it is only what he shows, in words.
    balloon: Option<(Words, Option<String>, Balloon)>,
    /// The pointer is on him or on his balloon.
    near: bool,
    /// It has left, and that counts from then on.
    left: Option<Instant>,
    /// When what he says may be over by itself.
    silence: Option<Instant>,
    slate: Option<Slate>,
    /// How he comes back, for whoever has just sent him away.
    goodbye: Option<(Balloon, Instant)>,
}

impl Companion {
    /// `heard` is told what the person does with him, and `changed` that the Mac around him is not as it was.
    pub fn new(
        main: MainThreadMarker,
        data: &Path,
        (origin, key): (&str, &str),
        heard: Rc<dyn Fn(Touch)>,
        changed: impl Fn(Change) + 'static,
    ) -> Self {
        world::watch(changed);
        Self {
            main,
            origin: origin.to_owned(),
            key: key.to_owned(),
            heard,
            places: Places::open(data),
            chosen: Chosen::default(),
            palette: String::new(),
            night: false,
            shown: Shown::default(),
            busy: None,
            drawn: None,
            stage: None,
            called: false,
            look: Instant::now(),
            anew: None,
            tide: Tide::default(),
            speech: Speech::default(),
            balloon: None,
            near: false,
            left: None,
            silence: None,
            slate: None,
            goodbye: None,
        }
    }

    /// The settings are told as a whole, so mostly nothing of this is new.
    pub fn choose(&mut self, chosen: Chosen, palette: &str) {
        if self.chosen == chosen && self.palette == palette {
            return;
        }
        (self.chosen, self.palette) = (chosen, palette.to_owned());
        self.balloon = None;
        // Nobody is there any more who could hold it.
        if self.is_slate_open() && self.chosen.there_now().is_none() {
            self.close_slate();
        }
        self.appear();
        self.speak();
    }

    pub fn dress(&mut self, night: bool) {
        self.night = night;
        self.change(|picture| picture.night = night);
        self.balloon = None;
        self.speak();
    }

    /// Whether he says it so that the person sees it. Otherwise macOS has to.
    pub fn tell(&mut self, news: News) -> bool {
        if !self.is_wanted() {
            return false;
        }
        self.speech.tell(news, Instant::now());
        self.speak();
        self.is_in_sight() && !world::is_read_aloud()
    }

    /// It is over, or somebody has seen it.
    pub fn take(&mut self, name: &str) {
        self.speech.take(name);
        self.speak();
    }

    pub fn knows(&self, name: &str) -> Option<&News> {
        self.speech.knows(name)
    }

    /// What macOS has to tell after all, once it has waited for so long.
    pub fn unheard(&self, name: &str) -> Option<&News> {
        self.speech.unheard(name, Instant::now())
    }

    /// Whoever has pressed him has heard it.
    pub fn hush(&mut self, name: &str) {
        self.speech.heard(name, Instant::now());
        (self.near, self.left) = (false, None);
        self.speak();
        self.wear_the_cross();
    }

    /// The news in his balloon.
    pub fn says(&self) -> Option<&News> {
        self.balloon.as_ref().and_then(|(_, name, _)| self.speech.knows(name.as_deref()?))
    }

    /// The pointer has come to him or to his balloon, or has left them.
    pub fn come_near(&mut self, near: bool) {
        self.left = (!near).then(|| Instant::now() + ON_THE_WAY);
        if near && !self.near {
            self.near = true;
            self.speak();
            self.wear_the_cross();
        }
        if let Some((_, _, balloon)) = &self.balloon {
            balloon.is_near(near);
        }
    }

    /// Out of sight, because the person wants it so. For a moment it stands there how he comes back.
    pub fn say_goodbye(&mut self, until_tomorrow: bool) {
        const READ: Duration = Duration::from_secs(8);
        let Some(feet) = self.stage.as_ref().map(Stage::feet) else { return };
        let words = goodbye(until_tomorrow, self.chosen.keys.as_deref());
        let heard = self.heard.clone();
        let said = Rc::new(move |said| {
            if let Said::Pressed(key @ (Key::Back | Key::Hush)) = said {
                heard(Touch::Key(key, String::new()));
            }
        });
        self.leave();
        self.goodbye = self.balloon_of(&words, said).map(|balloon| {
            balloon.is_near(true);
            (balloon, Instant::now() + READ)
        });
        if let (Some((balloon, _)), Some((_, display))) = (&self.goodbye, self.place()) {
            balloon.stand(feet, 0.0, display.free);
        }
    }

    /// It has been read, or something else is to be seen now.
    pub fn forget_goodbye(&mut self) {
        self.goodbye = None;
    }

    /// Nothing is said while he is on his way: it would stay behind.
    pub fn carried(&mut self) {
        self.balloon = None;
    }

    /// Brings the balloon in line with what he has to say at this moment.
    fn speak(&mut self) {
        let now = Instant::now();
        self.silence = self.speech.changes(now);
        let is_gone = self.stage.as_ref().is_none_or(|stage| stage.is_held() || stage.is_away());
        let is_quiet = is_gone || self.is_slate_open() || self.is_watched();
        let news = self.speech.says(now, self.near).map(|news| (words(news), Some(news.name.clone())));
        // Whoever comes to him while he holds a letter hears whose it is, also when that was told long ago.
        let found =
            news.or_else(|| Some((in_short(self.shown.chat.as_ref().filter(|_| self.near)?, self.shown.mood)?, None)));
        let Some((words, name)) = found.filter(|_| !is_quiet) else {
            self.balloon = None;
            return;
        };
        if let Some(name) = name.as_ref().filter(|_| self.near) {
            self.speech.heard(name, now);
        }
        if self.balloon.as_ref().is_some_and(|(before, of, _)| *before == words && *of == name) {
            return;
        }
        let Some((feet, display)) = self.place() else { return };
        let (heard, of) = (self.heard.clone(), name.clone());
        let said = Rc::new(move |said| {
            heard(match (said, &of) {
                (Said::Pressed(key), Some(name)) => Touch::Key(key, name.clone()),
                (Said::Pressed(Key::Hush), None) => Touch::Near(false),
                (Said::Pressed(_), None) => Touch::Letter,
                (Said::Near(near), _) => Touch::Near(near),
            });
        });
        let Some(balloon) = self.balloon_of(&words, said) else { return };
        balloon.is_near(self.near);
        balloon.stand(feet, self.stage.as_ref().map_or(TALL, Stage::tall), display.free);
        self.balloon = Some((words, name, balloon));
        self.look = self.look.min(now + LOOK_WELL);
    }

    fn balloon_of(&self, words: &Words, said: Rc<dyn Fn(Said)>) -> Option<Balloon> {
        let drawn = self.drawn.as_ref()?;
        Some(Balloon::new(self.main, words, &|name| drawn.token(&self.palette, name, self.night), said))
    }

    /// With the pointer near there is a little cross that sends him away.
    fn wear_the_cross(&mut self) {
        let cross = self.drawn.as_ref().filter(|_| self.near).map(|drawn| {
            let heard = self.heard.clone();
            let said = Rc::new(move |said| {
                if let Said::Pressed(_) = said {
                    heard(Touch::Hide);
                }
            });
            balloon::cross(
                self.main,
                word!("Скрыть", "Hide"),
                &|name| drawn.token(&self.palette, name, self.night),
                said,
            )
        });
        if let Some(stage) = &mut self.stage {
            stage.wear(cross);
        }
    }

    /// The person has let him out, and maybe sent him away for a while.
    fn is_wanted(&self) -> bool {
        self.chosen.is_out && self.chosen.who.is_some()
    }

    /// Somebody else sees the screen, and the person does not want him there then.
    fn is_watched(&self) -> bool {
        !self.chosen.stays && !self.called && world::is_watched()
    }

    /// He is out and nobody sees him, because somebody else sees the screen. The page says so, or the person looks for him in vain.
    pub fn is_aside(&self) -> bool {
        self.chosen.there_now().is_some() && self.is_watched()
    }

    /// Whoever calls him wants to see him, whoever else does.
    pub fn come(&mut self) {
        self.called = world::is_watched();
        self.appear();
    }

    fn leave(&mut self) {
        (self.stage, self.balloon, self.tide) = (None, None, Tide::default());
    }

    /// `speaks`: words come at this moment.
    pub fn show(&mut self, shown: Shown, speaks: bool) {
        let before = std::mem::replace(&mut self.shown, shown);
        self.busy = speaks.then(|| self.busy.unwrap_or_else(Instant::now));
        if before.mood == self.shown.mood {
            let busy = self.busy;
            self.change(|picture| picture.busy = busy);
        } else {
            self.pose();
        }
    }

    fn pose(&mut self) {
        if self.stage.is_some() {
            let next = self.picture();
            self.change(|picture| *picture = Picture { looks_left: picture.looks_left, ..next });
        }
        if let Some(stage) = &self.stage {
            stage.says(self.in_words());
        }
    }

    /// A new task, or with a chat what comes next in it. He sits down and listens.
    pub fn open_slate(&mut self, chat: Option<&str>) -> Result<()> {
        let (feet, display) = self.place().context("there is no display")?;
        if self.slate.is_none() {
            let heard = self.heard.clone();
            let left = Rc::new(move |left| heard(Touch::Left(left)));
            self.slate = Some(Slate::new(self.main, &self.origin, &self.key, chat, left)?);
        }
        if let Some(slate) = &mut self.slate {
            slate.open(chat, feet, self.stage.as_ref().map_or(TALL, Stage::tall), display.free);
        }
        self.balloon = None;
        self.pose();
        Ok(())
    }

    pub fn close_slate(&mut self) {
        if let Some(slate) = &mut self.slate {
            slate.close(Instant::now());
        }
        self.pose();
        self.speak();
    }

    pub fn is_slate_open(&self) -> bool {
        self.slate.as_ref().is_some_and(Slate::is_open)
    }

    /// The slate is no longer in front, or its page is gone. `sheets`: the windows of the app.
    pub fn left(&mut self, left: Left, sheets: &[isize]) {
        let is_over = match left {
            Left::Behind => self.slate.as_ref().is_some_and(|slate| slate.is_left(self.main, sheets)),
            Left::Gone => true,
        };
        if is_over {
            self.close_slate();
        }
        if left == Left::Gone {
            self.slate = None;
        }
    }

    fn change(&mut self, change: impl FnOnce(&mut Picture)) {
        if let Some(stage) = &mut self.stage {
            stage.change(change);
        }
    }

    pub fn chosen(&self) -> &Chosen {
        &self.chosen
    }

    /// The chat that he speaks of, when there is one.
    pub fn chat(&self) -> Option<&str> {
        self.shown.chat.as_ref().map(|chat| chat.id.as_str())
    }

    /// With another display, or after a sleep, he is made anew where he belongs now, whatever has become of his window.
    pub fn hear_of(&mut self, change: Change) {
        match change {
            Change::Displays => self.anew = Some(Instant::now() + SETTLE),
            Change::Space => self.give_way(),
        }
    }

    /// Where one program fills the screen neither he nor what he says is in the way.
    fn give_way(&mut self) {
        if self.stage.as_mut().is_some_and(Stage::gives_way) {
            self.speak();
        }
    }

    /// Whether the person can see him at this moment.
    pub fn is_in_sight(&self) -> bool {
        self.stage.as_ref().is_some_and(Stage::is_in_sight)
    }

    /// Under the right button. Comes back when the menu has closed.
    pub fn open_menu(&self) -> Result<()> {
        let (Some(stage), Some(drawn)) = (&self.stage, &self.drawn) else { return Ok(()) };
        let menu = companion_menu(drawn.everybody(), &drawn.who, self.chosen.keys.as_deref())?;
        // SAFETY: the view stands in its window for as long as this takes: he is changed only by whoever calls this.
        unsafe { menu.show_context_menu_for_nsview(stage.view(), None) };
        Ok(())
    }

    pub fn put_down(&mut self) {
        let Some(stage) = &self.stage else { return };
        let (all, feet) = (world::displays(self.main), stage.feet());
        let top =
            all.iter().find(|display| place::has(display.whole, feet)).and_then(|on| self.feel_for_the_dock(feet, on));
        self.places.put_down(feet, &all, world::dock(&all), top);
        // The hand has carried only what is seen of him.
        stage.stand(feet);
        self.give_way();
        if self.stand() {
            self.balloon = None;
        }
        self.speak();
        // He may be where a Dock comes out now.
        self.look = Instant::now();
    }

    /// Where he belongs at this moment, and on which display.
    fn place(&self) -> Option<(NSPoint, Display)> {
        let all = world::displays(self.main);
        let (feet, display) = self.places.feet(&all, world::dock(&all))?;
        Some((place::over(feet, self.tide.top()), display.clone()))
    }

    /// On his feet where he belongs now, and with his face to the middle of the display. The Dock may have grown or have gone to
    /// another display, and macOS does not always tell of that. Gives whether he has moved.
    fn stand(&mut self) -> bool {
        let (Some(stage), Some((feet, display))) = (&self.stage, self.place()) else { return false };
        let (before, looks_left) = (stage.feet(), place::is_right_of_the_middle(feet, &display));
        let has_moved = (feet.x - before.x).hypot(feet.y - before.y) >= 1.0;
        if has_moved {
            stage.stand(feet);
        }
        if stage.looks_left() != looks_left {
            self.change(|picture| picture.looks_left = looks_left);
        }
        has_moved
    }

    /// The pointer is where a Dock that hides itself comes out.
    pub fn expect_the_dock(&mut self) {
        self.tide.touched(Instant::now());
    }

    /// The display at whose lower edge he stands, when a Dock that hides itself may come out there.
    fn shore(&self) -> Option<NSRect> {
        const HIGHEST: f64 = 200.0;
        self.stage.as_ref().filter(|stage| !stage.is_away() && world::dock_hides())?;
        let (feet, display) = self.place()?;
        (feet.y - display.whole.origin.y < HIGHEST).then_some(display.whole)
    }

    /// The upper edge of one that has come out where he is. He is wider than one point, and not as wide as he can reach.
    fn feel_for_the_dock(&self, feet: NSPoint, display: &Display) -> Option<f64> {
        let at = |part: f64| world::top_of_the_dock(feet.x + part * HALF, display.whole.origin.y, self.main);
        world::dock_hides().then(|| [0.0, -0.7, 0.7].into_iter().filter_map(at).reduce(f64::max))?
    }

    /// Up and down on it.
    fn ride(&mut self, now: Instant) {
        let top = self.place().and_then(|(feet, display)| self.feel_for_the_dock(feet, &display));
        match self.tide.feels(top, now) {
            // What he says goes with him, as soon as he stands still.
            Step::Moves => {
                if self.stand() {
                    self.balloon = None;
                }
            }
            Step::Rests => self.speak(),
            Step::Nothing => {}
        }
    }

    /// Does what has come due. Called after everything that happens in the app, so mostly there is nothing.
    pub fn turn(&mut self, now: Instant) {
        // Nobody takes him out of the hand of the person.
        if self.stage.as_ref().is_some_and(Stage::is_held) {
            return;
        }
        if self.anew.take_if(|due| *due <= now).is_some() {
            self.leave();
            self.appear();
        }
        if self.look <= now {
            let is_away = self.chosen.there_now().is_none();
            self.look = now
                + match self.balloon {
                    Some(_) => LOOK_WELL,
                    None if is_away => LOOK_AWAY,
                    None => LOOK,
                };
            self.appear();
            if self.stand() {
                // What he says goes with him.
                self.balloon = None;
                self.speak();
            }
            self.give_way();
            self.tide.watch(self.shore(), &self.heard);
            self.look_for_the_pointer(now);
            // Where a program fills the screen he is not there, and then macOS says nothing about him.
            if self.stage.as_mut().is_some_and(|stage| stage.is_in_sight() && stage.is_deaf(self.main, now)) {
                note!("the companion did not hear the mouse any more and was made anew");
                self.leave();
                self.appear();
            }
        }
        if self.tide.next().is_some_and(|due| due <= now) {
            self.ride(now);
        }
        if let Some(stage) = &mut self.stage {
            stage.turn(now);
        }
        if self.left.take_if(|due| *due <= now).is_some() {
            self.near = false;
            self.speak();
            self.wear_the_cross();
        }
        if let Some((balloon, end)) = self.goodbye.as_mut().filter(|(_, end)| *end <= now) {
            // Whoever has the pointer on it still reads.
            match balloon.is_under_the_pointer() {
                true => *end = now + LOOK_WELL,
                false => self.goodbye = None,
            }
        }
        if self.silence.is_some_and(|due| due <= now) {
            self.speak();
        }
        if let Some(slate) = self.slate.as_mut().filter(|slate| slate.ends().is_some_and(|due| due <= now)) {
            slate.end(now);
        }
    }

    /// A menu that was open over him may have kept to itself that the pointer has gone.
    fn look_for_the_pointer(&mut self, now: Instant) {
        let is_there = self.stage.as_ref().is_some_and(Stage::is_under_the_pointer)
            || self.balloon.as_ref().is_some_and(|(_, _, balloon)| balloon.is_under_the_pointer());
        if self.near && self.left.is_none() && !is_there {
            self.left = Some(now);
        }
    }

    /// When `turn` has something to do. Never while he stands in the chats.
    pub fn next(&self) -> Option<Instant> {
        // The end of a press wakes the app by itself. This is for one that never comes.
        if self.stage.as_ref().is_some_and(Stage::is_held) {
            return Some(Instant::now() + LOOK_WELL);
        }
        // Whoever waits to be called has nothing to look for.
        let looks = (self.is_wanted() && self.chosen.away != Away::UntilCalled).then_some(self.look);
        let stage = self.stage.as_ref().and_then(Stage::next);
        let slate = self.slate.as_ref().and_then(Slate::ends);
        let goodbye = self.goodbye.as_ref().map(|(_, end)| *end);
        [looks, self.anew, self.tide.next(), stage, self.left, self.silence, slate, goodbye].into_iter().flatten().min()
    }

    /// Brings what is seen in line with what should be: he comes, goes, or is somebody else.
    fn appear(&mut self) {
        self.called &= world::is_watched();
        let who = self.chosen.there_now().filter(|_| !self.is_watched()).map(str::to_owned);
        if self.drawn.as_ref().map(|drawn| &drawn.who) != who.as_ref() {
            self.leave();
            self.drawn = who.as_deref().and_then(Drawn::read);
        }
        if self.drawn.is_none() || self.stage.is_some() {
            return;
        }
        let Some((feet, display)) = self.place() else { return };
        let picture = Picture { looks_left: place::is_right_of_the_middle(feet, &display), ..self.picture() };
        let heard = self.heard.clone();
        let mut stage = Stage::new(self.main, picture, feet, Box::new(move |touch| heard(touch)));
        stage.says(self.in_words());
        stage.show();
        stage.gives_way();
        self.stage = Some(stage);
        // A program may fill the screen already.
        self.look = self.look.min(Instant::now() + LOOK_AT_ONCE);
        self.goodbye = None;
        self.speak();
    }

    fn picture(&self) -> Picture {
        let names = pictures(self.shown.mood, self.is_slate_open());
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        Picture {
            pieces: self.drawn.as_ref().map(|drawn| drawn.pose(&names)).unwrap_or_default(),
            night: self.night,
            looks_left: false,
            since: Instant::now(),
            busy: self.busy,
            still: world::wants_no_movement(),
            needed: matches!(self.shown.mood, Mood::Needed(_)),
        }
    }

    /// For those who listen to the screen.
    fn in_words(&self) -> String {
        let name = self.drawn.as_ref().map_or("", Drawn::name);
        let how = match self.shown.mood {
            Mood::Needed(_) => word!("нужен ты", "you are needed"),
            Mood::Ended => word!("готово, ты ещё не смотрел", "finished, and you have not looked yet"),
            Mood::Works(_) => word!("идёт работа", "work is going on"),
            Mood::Spent => word!("кончился лимит", "a limit is used up"),
            Mood::Sleeps => word!("ночь", "night"),
            Mood::Rests => word!("тихо", "quiet"),
        };
        format!("{name}: {how}")
    }
}

/// What he shows, for whoever comes to him and wants to know.
fn in_short(chat: &Of, mood: Mood) -> Option<Words> {
    let who = match mood {
        Mood::Needed(_) => word!("ждёт тебя", "waits for you"),
        Mood::Ended => word!("готово", "finished"),
        _ => return None,
    };
    let keys = vec![(Key::Open, word!("Открыть", "Open"))];
    let calls = matches!(mood, Mood::Needed(_));
    Some(Words { title: chat.title.clone(), who: who.into(), below: None, keys, calls })
}

/// What stands in the balloon for it.
fn words(news: &News) -> Words {
    let keys = keys(news).iter().filter_map(|key| {
        let name = match key {
            Key::Allow => word!("Разрешить", "Allow"),
            Key::Deny => word!("Отказать", "Deny"),
            Key::Open => word!("Открыть", "Open"),
            Key::GoOn => word!("Дальше", "Go on"),
            Key::Hush | Key::Back => return None,
        };
        Some((*key, name))
    });
    // After a colon it goes on in small letters, unless somebody's name comes first.
    let is_name = Provider::ALL.iter().any(|provider| news.who.starts_with(provider.title()));
    let mut letters = news.who.chars();
    let first = letters.next().filter(|_| !is_name).map(|first| first.to_lowercase().collect::<String>());
    Words {
        title: news.title.clone(),
        who: first.map_or_else(|| news.who.clone(), |first| first + letters.as_str()),
        below: below(news),
        keys: keys.collect(),
        calls: news.kind != Kind::Ended,
    }
}

/// He has gone, and this is where he is found. `keys`: what calls him from anywhere.
fn goodbye(until_tomorrow: bool, keys: Option<&str>) -> Words {
    let below = match keys.map(shortcut::in_signs) {
        Some(keys) => {
            say!("Позвать его можно клавишами {keys} или в строке меню.", "{keys} or the menu bar brings him back.")
        }
        None => word!("Позвать его можно в строке меню.", "The menu bar brings him back.").to_owned(),
    };
    let who = if until_tomorrow { word!("до завтра", "until tomorrow") } else { "" };
    Words {
        title: word!("Спутник скрыт", "The companion is hidden").into(),
        who: who.into(),
        below: Some(Below::Words(below)),
        keys: vec![(Key::Back, word!("Вернуть", "Bring back"))],
        calls: false,
    }
}

/// The names of the pictures in `drawings.json` that show it, the most exact one first: the heads of Gorynych are the programs, and
/// everybody else has one picture for all of them. `listens`: his slate is open.
fn pictures(mood: Mood, listens: bool) -> Vec<String> {
    let with_heads = |pose: &str, heads: Heads| {
        let heads = heads.map(|head| match head {
            None => "-",
            Some(Doing::Waits) => "waits",
            Some(Doing::Works) => "works",
            Some(Doing::Checks) => "checks",
            Some(Doing::Thinks) => "thinks",
        });
        vec![format!("{pose} {}", heads.join(" ")), pose.to_owned()]
    };
    match mood {
        Mood::Needed(heads) => with_heads("needed", heads),
        // The person writes something to him.
        _ if listens => vec!["sits".into()],
        Mood::Works(heads) => with_heads("works", heads),
        Mood::Ended => vec!["done".into()],
        Mood::Spent => vec!["spent".into()],
        Mood::Sleeps => vec!["sleeps".into()],
        Mood::Rests => vec!["rests".into()],
    }
}

#[cfg(test)]
mod tests {
    use gorynych_server::news::Can;

    use super::*;

    #[test]
    fn what_he_says_begins_with_the_chat_and_goes_on_after_a_colon() {
        let news = |who: &str, kind| News {
            name: "done:c".into(),
            chat: "c".into(),
            title: "Сайт".into(),
            who: who.into(),
            text: "git push".into(),
            can: Can::Open,
            kind,
            quiet: false,
            sound: None,
        };
        let wants = |light| Kind::Wants { tool: "Команда".into(), whole: "git push".into(), light };
        assert_eq!(words(&news("Все закончили", Kind::Ended)).who, "все закончили");
        assert_eq!(words(&news("Codex (рабочий) закончил", Kind::Ended)).who, "Codex (рабочий) закончил");
        let keys = |light| {
            let words = words(&news("Codex просит разрешения", wants(light)));
            assert_eq!(words.below, Some(Below::Whole("git push".into())));
            words.keys.iter().map(|(key, _)| *key).collect::<Vec<_>>()
        };
        assert_eq!((keys(true), keys(false)), (vec![Key::Allow, Key::Deny, Key::Open], vec![Key::Open, Key::Deny]));
    }

    #[test]
    fn whoever_has_sent_him_away_reads_how_he_comes_back() {
        let said = |until_tomorrow, keys| match goodbye(until_tomorrow, keys) {
            Words { who, below: Some(Below::Words(below)), .. } => (who, below),
            other => panic!("{other:?}"),
        };
        let (who, below) = said(true, Some("alt+shift+Space"));
        assert_eq!((who.as_str(), below.contains("⌥⇧Space")), ("до завтра", true));
        assert_eq!(said(false, None), (String::new(), "Позвать его можно в строке меню.".to_owned()));
    }

    #[test]
    fn everybody_has_a_picture_for_everything_that_can_go_on_and_gorynych_one_for_every_head() {
        let doings = [None, Some(Doing::Checks), Some(Doing::Thinks), Some(Doing::Works), Some(Doing::Waits)];
        // Five kinds of doing for each of the three heads.
        let heads = (0..125).map(|number| [number / 25, number / 5 % 5, number % 5].map(|kind: usize| doings[kind]));
        let mut moods = vec![Mood::Ended, Mood::Spent, Mood::Sleeps, Mood::Rests];
        for heads in heads.filter(|heads| heads.iter().any(Option::is_some)) {
            moods.push(if heads.contains(&Some(Doing::Waits)) { Mood::Needed(heads) } else { Mood::Works(heads) });
        }
        assert_eq!(moods.len(), 128);
        for who in drawings::tests::everybody() {
            let has = who.poses();
            for mood in &moods {
                let names = pictures(*mood, false);
                let found = names.iter().position(|name| has.contains(name));
                assert!(found.is_some(), "{}: {mood:?}", who.who);
                assert!(who.who != "gorynych" || found == Some(0), "{mood:?}");
            }
        }
    }
}
