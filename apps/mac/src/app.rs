//! The app: the service and one window that shows its page. Closing the window leaves the agents at work; the Dock and
//! the icon in the menu bar bring it back. The page is the same one a browser gets, and has no way into the app: what
//! agents write is shown there.

use std::process::{Command, Stdio, exit};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context as _, Result};
use objc2_app_kit::NSWindow;
use objc2_foundation::NSString;
use shtab_core::model::{Chat, MemberState};
use shtab_core::{Core, Paths};
use shtab_server::{Service, USUAL_PORT, listen, new_link};
use tao::dpi::LogicalSize;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy};
use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS as _, WindowBuilderExtMacOS as _, WindowExtMacOS as _};
use tao::window::{Theme, Window, WindowBuilder};
use tokio::runtime::Runtime;
use tray_icon::menu::MenuEvent;
use wry::cookie::{Cookie, SameSite};
use wry::{NewWindowResponse, WebView, WebViewBuilder};

use crate::alert;
use crate::menus::{Pick, icon_in_the_menu_bar, main_menu};

enum Wish {
    Pick(Pick),
    /// Every program has ended, nothing holds the app any more.
    Closed,
    /// Only with `--check`: what the page says about itself.
    Report(String),
    TooLong,
}

/// `check` opens the real page in a window that nobody sees, tells whether it works, and ends. The build runs it.
pub fn run(check: bool) -> ! {
    let ready = Runtime::new().context("no runtime").and_then(|runtime| {
        let service = runtime.block_on(start(check))?;
        Ok((runtime, service))
    });
    let (runtime, service) = match ready {
        Ok(ready) => ready,
        Err(problem) => fail(check, &problem),
    };
    let mut events = EventLoopBuilder::<Wish>::with_user_event().build();
    if check {
        events.set_activation_policy(ActivationPolicy::Prohibited);
        events.set_activate_ignoring_other_apps(false);
    }
    match Desk::new(&events, &service, check) {
        Ok(desk) => desk.run(events, runtime, service),
        Err(problem) => fail(check, &problem),
    }
}

async fn start(check: bool) -> Result<Service> {
    // Another user of this Mac may have an app of their own at the usual port.
    let listener = match listen(if check { 0 } else { USUAL_PORT }).await {
        Ok(listener) => listener,
        Err(_) => listen(0).await?,
    };
    Service::start(&Paths::usual()?, listener, None).await
}

fn fail(check: bool, problem: &anyhow::Error) -> ! {
    eprintln!("{problem:#}");
    if !check {
        alert::tell("Штаб не запустился", &format!("{problem:#}"));
    }
    exit(1)
}

struct Desk {
    page: WebView,
    window: Window,
    origin: String,
    wishes: EventLoopProxy<Wish>,
    size: f64,
    check: bool,
}

impl Desk {
    fn new(events: &EventLoop<Wish>, service: &Service, check: bool) -> Result<Self> {
        let wishes = events.create_proxy();
        // By number and not by name: at `localhost` somebody else may listen on the other kind of address.
        let origin = format!("http://127.0.0.1:{}", service.port);
        let window = WindowBuilder::new()
            .with_title("Штаб")
            .with_inner_size(LogicalSize::new(1240.0, 820.0))
            .with_min_inner_size(LogicalSize::new(380.0, 520.0))
            .with_titlebar_transparent(true)
            // The page has the name at its top already. The title is still there for the list of windows.
            .with_title_hidden(true)
            .with_visible(false)
            .build(events)?;
        window.set_background_color(Some(frame(window.theme())));
        // SAFETY: the pointer is the window made above, it is alive, and this is the main thread.
        let native = unsafe { &*window.ns_window().cast::<NSWindow>() };
        if !check {
            native.setFrameAutosaveName(&NSString::from_str("main"));
        }

        let ours = origin.clone();
        let mut builder = WebViewBuilder::new()
            // Nothing of it stays on the disk: the key of the window is made anew at every start.
            .with_incognito(true)
            .with_background_color(ground(window.theme()))
            .with_devtools(cfg!(debug_assertions))
            .with_navigation_handler(move |url| {
                let at_home = url == "about:blank" || is_ours(&url, &ours);
                if !at_home {
                    open_in_browser(&url);
                }
                at_home
            })
            .with_new_window_req_handler(|url, _| {
                open_in_browser(&url);
                NewWindowResponse::Deny
            });
        if check {
            let wishes = wishes.clone();
            builder = builder.with_ipc_handler(move |said| {
                let _ = wishes.send_event(Wish::Report(said.body().clone()));
            });
        }
        let page = builder.build(&window)?;
        let (name, value) = service.server.window_cookie().context("the window has its key already")?;
        let cookie = Cookie::build((name, value)).domain("127.0.0.1").path("/").http_only(true);
        page.set_cookie(&cookie.same_site(SameSite::Strict).build())?;
        page.load_url(&origin)?;
        Ok(Self { page, window, origin, wishes, size: 1.0, check })
    }

    fn run(mut self, events: EventLoop<Wish>, runtime: Runtime, service: Service) -> ! {
        let wishes = self.wishes.clone();
        MenuEvent::set_event_handler(Some(Arc::new(move |event: MenuEvent| {
            if let Some(pick) = Pick::read(event.id.as_ref()) {
                let _ = wishes.send_event(Wish::Pick(pick));
            }
        })));
        let mut kept = None;
        let mut closed = false;
        events.run(move |event, _, flow| {
            *flow = ControlFlow::Wait;
            match event {
                Event::NewEvents(StartCause::Init) if self.check => self.question(&runtime),
                // Only now is the app running, and macOS takes a menu and an icon.
                Event::NewEvents(StartCause::Init) => {
                    let (menu, icon) = (main_menu(), icon_in_the_menu_bar());
                    for problem in [menu.as_ref().err(), icon.as_ref().err()].into_iter().flatten() {
                        eprintln!("{problem:#}");
                    }
                    kept = Some((menu, icon));
                    self.show();
                }
                Event::Reopen { .. } => self.show(),
                Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => self.window.set_visible(false),
                Event::WindowEvent { event: WindowEvent::ThemeChanged(theme), .. } => {
                    self.window.set_background_color(Some(frame(theme)));
                    let _ = self.page.set_background_color(ground(theme));
                }
                Event::UserEvent(Wish::Pick(Pick::Quit)) => {
                    if may_end(&service.core) {
                        self.window.set_visible(false);
                        let (core, wishes) = (service.core.clone(), self.wishes.clone());
                        runtime.spawn(async move {
                            core.close().await;
                            let _ = wishes.send_event(Wish::Closed);
                        });
                    }
                }
                Event::UserEvent(Wish::Pick(pick)) => self.pick(pick, &service.core),
                Event::UserEvent(Wish::Closed) => {
                    closed = true;
                    *flow = ControlFlow::Exit;
                }
                Event::UserEvent(Wish::Report(said)) => {
                    println!("{said}");
                    runtime.block_on(service.core.close());
                    exit(if said.contains(r#""works":true"#) { 0 } else { 1 });
                }
                Event::UserEvent(Wish::TooLong) => {
                    eprintln!("The page has not answered");
                    exit(1);
                }
                // The Mac is shutting down, or somebody has chosen Quit in the Dock.
                Event::LoopDestroyed if !closed => runtime.block_on(service.core.close()),
                _ => {}
            }
            // Dropping the icon would take it out of the menu bar.
            let _ = &kept;
        })
    }

    fn show(&self) {
        self.window.set_minimized(false);
        self.window.set_visible(true);
        self.window.set_focus();
    }

    fn pick(&mut self, pick: Pick, core: &Arc<Core>) {
        match pick {
            Pick::Show => self.show(),
            Pick::NewChat => self.go("/new"),
            Pick::Devices => self.go("/devices"),
            Pick::Browser => {
                let name = self.origin.replace("127.0.0.1", "localhost");
                match new_link(&name, |code, ends| core.add_link(code, ends)) {
                    Ok((url, _)) => open_in_browser(&url),
                    Err(problem) => eprintln!("{problem:#}"),
                }
            }
            Pick::Reload => _ = self.page.reload(),
            Pick::Bigger => self.resize((self.size + 0.1).min(2.0)),
            Pick::Smaller => self.resize((self.size - 0.1).max(0.6)),
            Pick::UsualSize => self.resize(1.0),
            Pick::Close => self.window.set_visible(false),
            Pick::Quit => {}
        }
    }

    fn resize(&mut self, size: f64) {
        self.size = size;
        let _ = self.page.zoom(size);
    }

    /// Without loading the page again, so nothing that is being written there is lost.
    fn go(&self, path: &str) {
        let _ = self.page.evaluate_script(&format!("history.pushState(null, '', '{path}')"));
        self.show();
    }

    /// Asks the page what it shows, again and again until it shows something or the time is up.
    fn question(&self, runtime: &Runtime) {
        const ASK: &str = r#"
            (async () => {
                const said = { works: false };
                for (let turn = 0; turn < 100 && !said.works; turn++) {
                    await new Promise((next) => setTimeout(next, 100));
                    const hello = await fetch("/api/hello").then((answer) => answer.json()).catch(String);
                    said.connected = hello.connected === true;
                    said.secure = window.isSecureContext;
                    said.shows = document.getElementById("root")?.innerText.replace(/\s+/g, " ").trim().slice(0, 300);
                    said.works = said.connected && said.secure && !!said.shows;
                }
                window.ipc.postMessage(JSON.stringify(said));
            })()"#;
        let wishes = self.wishes.clone();
        runtime.spawn(async move {
            tokio::time::sleep(Duration::from_secs(40)).await;
            let _ = wishes.send_event(Wish::TooLong);
        });
        let _ = self.page.evaluate_script(&format!(
            "if (document.readyState === 'complete' && location.protocol === 'http:') {{ {ASK} }} \
             else addEventListener('load', () => {{ {ASK} }})"
        ));
    }
}

type Color = (u8, u8, u8, u8);

/// The strip with the buttons of the window has the color of the sidebar below it, so both read as one frame.
fn frame(theme: Theme) -> Color {
    if theme == Theme::Dark { (0x13, 0x11, 0x0f, 255) } else { (0xeb, 0xe9, 0xe5, 255) }
}

/// Until the page is there, its own ground is seen and not a white flash.
fn ground(theme: Theme) -> Color {
    if theme == Theme::Dark { (0x1c, 0x1a, 0x19, 255) } else { (0xf5, 0xf4, 0xf1, 255) }
}

fn is_ours(url: &str, origin: &str) -> bool {
    url.strip_prefix(origin).is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '?', '#']))
}

/// A link may come from an agent. Only what a browser is for is handed on, never a file or a program.
fn may_leave(url: &str) -> bool {
    ["https://", "http://", "mailto:"].iter().any(|kind| url.starts_with(kind))
}

fn open_in_browser(url: &str) {
    if may_leave(url) {
        let mut open = Command::new("/usr/bin/open");
        let _ = open.arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
    }
}

/// Asks before it takes somebody away from work.
fn may_end(core: &Core) -> bool {
    let words = core.state().ok().and_then(|state| at_work(&state.chats));
    words.is_none_or(|words| alert::ask("Агенты ещё работают", &words, "Выйти", "Остаться"))
}

fn at_work(chats: &[Chat]) -> Option<String> {
    let busy = |chat: &&Chat| chat.members.iter().any(|member| member.state != MemberState::Idle || member.queued > 0);
    let titles: Vec<String> = chats.iter().filter(busy).map(|chat| format!("«{}»", chat.title)).collect();
    let more = titles.len().saturating_sub(3);
    let named = titles.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
    let rest = if more > 0 { format!(" и ещё {more}") } else { String::new() };
    (!titles.is_empty()).then(|| {
        format!("Не закончили: {named}{rest}. Если выйти, начатые ответы оборвутся. Чтобы они продолжали, просто закрой окно.")
    })
}

#[cfg(test)]
mod tests {
    use shtab_core::model::{Member, Mode};
    use shtab_core::provider::Provider;

    use super::*;

    #[test]
    fn the_window_has_the_colors_of_the_page() {
        let css = include_str!("../../../web/src/index.css");
        let (light, dark) = css.split_once("prefers-color-scheme: dark").unwrap();
        for (theme, css) in [(Theme::Light, light), (Theme::Dark, dark)] {
            for (name, (red, green, blue, _)) in [("sidebar", frame(theme)), ("background", ground(theme))] {
                let token = format!("--{name}: #{red:02x}{green:02x}{blue:02x};");
                assert!(css.contains(&token), "{token} is not in the {theme:?} theme of the page");
            }
        }
    }

    #[test]
    fn a_link_from_an_agent_opens_a_browser_and_never_a_file_or_a_program() {
        for url in ["https://example.com/a", "http://localhost:3000", "mailto:somebody@example.com"] {
            assert!(may_leave(url), "{url}");
        }
        for url in
            ["file:///Applications/Calculator.app", "/etc/passwd", "ssh://host", "x-apple.systempreferences:", "-a"]
        {
            assert!(!may_leave(url), "{url}");
        }
    }

    #[test]
    fn only_the_page_of_the_service_opens_in_the_window() {
        let origin = "http://127.0.0.1:8800";
        for url in [origin, "http://127.0.0.1:8800/", "http://127.0.0.1:8800/chat/1", "http://127.0.0.1:8800#a"] {
            assert!(is_ours(url, origin), "{url}");
        }
        for url in
            ["http://127.0.0.1:88001/", "http://127.0.0.1:8800.example.com/", "http://127.0.0.1:8800@example.com"]
        {
            assert!(!is_ours(url, origin), "{url}");
        }
    }

    fn chat(title: &str, state: MemberState, queued: usize) -> Chat {
        let member = Member {
            id: "m".into(),
            chat_id: "c".into(),
            account_id: "claude/own".into(),
            provider: Provider::Claude,
            account_name: String::new(),
            model: None,
            mode: Mode::Program,
            state,
            queued,
        };
        Chat {
            id: "c".into(),
            project_id: "p".into(),
            title: title.into(),
            created_at: String::new(),
            updated_at: String::new(),
            archived: false,
            members: vec![member],
            rev: 0,
        }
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
    fn many_busy_chats_are_counted_instead_of_listed() {
        let chats: Vec<Chat> = (1..=5).map(|n| chat(&format!("Чат {n}"), MemberState::Working, 0)).collect();
        let words = at_work(&chats).unwrap();
        assert!(words.contains("«Чат 3» и ещё 2") && !words.contains("Чат 4"), "{words}");
    }
}
