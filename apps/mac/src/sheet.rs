//! One window with the page in it.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use anyhow::Result;
use gorynych_core::papers::opens_in_its_program;
use gorynych_core::{note, trail, word};
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSAppearance, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSApplication, NSWindow, NSWindowStyleMask,
    NSWorkspace,
};
use objc2_foundation::{NSArray, NSDictionary, NSString, NSURL, NSURLQuarantinePropertiesKey};
use tao::dpi::LogicalSize;
use tao::event_loop::EventLoopWindowTarget;
use tao::platform::macos::{WindowBuilderExtMacOS as _, WindowExtMacOS as _};
use tao::window::{Theme, Window, WindowBuilder, WindowId};
use wry::{
    NewWindowResponse, PermissionKind, PermissionResponse, WebView, WebViewBuilder, WebViewBuilderExtDarwin as _,
};

use crate::microphones;

/// The page reads this to tell a Mac from a phone. The key of the window comes after it.
pub const SAFARI: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/// What a page has to say to the app.
pub enum Said {
    /// The page has asked for a window of its own for a chat.
    Open(String),
    Title(WindowId, String),
    /// macOS has ended the process that draws the page, for its memory or because of a mistake in it.
    Blank(WindowId),
    /// The person wanted to have a file, and it is not there.
    NotSaved(WindowId),
    /// Only with `--check`.
    Report(String),
}

pub struct Kind<'a> {
    /// `/` for the main window, `/w/ID` for a chat, maybe with `?at=12` for a place in it.
    pub path: &'a str,
    pub size: (f64, f64),
    pub check: bool,
}

pub struct Sheet {
    page: WebView,
    window: Window,
    pub path: String,
    size: f64,
}

impl Sheet {
    /// `origin`: the service by number and not by name, at `localhost` somebody else may listen on the other kind of
    /// address. `key`: what tells the service that this is a window of its own app.
    pub fn new<T>(
        events: &EventLoopWindowTarget<T>,
        origin: &str,
        key: &str,
        kind: &Kind,
        say: impl Fn(Said) + Clone + 'static,
    ) -> Result<Self> {
        let window = WindowBuilder::new()
            .with_title(word!("Горыныч", "Gorynych"))
            .with_inner_size(LogicalSize::new(kind.size.0, kind.size.1))
            .with_min_inner_size(LogicalSize::new(380.0, 420.0))
            // The page reaches to the upper edge and leaves room for the three buttons: it has a palette of its own, and
            // a strip that is painted here would be of another color.
            .with_titlebar_transparent(true)
            .with_fullsize_content_view(true)
            // The page has the name at its top already. The title is still there for the list of windows.
            .with_title_hidden(true)
            .with_visible(false)
            .build(events)?;
        window.set_background_color(Some(ground(window.theme())));
        let id = window.id();
        let saving: Rc<RefCell<HashMap<String, PathBuf>>> = Rc::default();
        let mut builder = WebViewBuilder::new()
            // Nothing of the page stays on the disk.
            .with_incognito(true)
            .with_user_agent(format!("{SAFARI}{key}"))
            .with_url(format!("{origin}{}", kind.path))
            .with_background_color(ground(window.theme()))
            .with_devtools(cfg!(debug_assertions))
            // Two fingers on the trackpad lead back and forward all the same, the page does that (`two-fingers.ts`). Whoever asks WebKit for
            // it has a picture of the window kept for every step, 40 to 50 MB each, and it throws the old ones away only after gigabytes.
            // To speak instead of typing. macOS itself asks the person, once.
            .with_permission_handler(|what| match what {
                PermissionKind::Microphone => {
                    trail::step("app", "a page wants the microphone");
                    PermissionResponse::Allow
                }
                _ => PermissionResponse::Deny,
            })
            .with_navigation_handler({
                let origin = origin.to_owned();
                move |url| {
                    let at_home = url == "about:blank" || is_ours(&url, &origin);
                    if !at_home {
                        open_in_browser(&url);
                    }
                    at_home
                }
            })
            .with_new_window_req_handler({
                let (origin, say) = (origin.to_owned(), say.clone());
                move |url, _| {
                    match small_window(&url, &origin) {
                        Some(path) => say(Said::Open(path)),
                        None if !is_ours(&url, &origin) => open_in_browser(&url),
                        None => {}
                    }
                    NewWindowResponse::Deny
                }
            })
            // A file from a chat that the person wants to have. It goes to «Загрузки», like from a browser, under a name
            // that is still free there, and the Finder shows it.
            .with_download_started_handler({
                let (origin, saving, say) = (origin.to_owned(), saving.clone(), say.clone());
                move |url, path| {
                    let is_ours = is_a_file_of_ours(&url, &origin);
                    if is_ours {
                        saving.borrow_mut().insert(url, path.clone());
                    } else {
                        note!("nothing is saved from {}", url.split('?').next().unwrap_or_default());
                        say(Said::NotSaved(id));
                    }
                    is_ours
                }
            })
            .with_download_completed_handler({
                let say = say.clone();
                move |url, _, is_there| {
                    let Some(path) = saving.borrow_mut().remove(&url) else { return };
                    if !is_there {
                        return say(Said::NotSaved(id));
                    }
                    mark_as_foreign(&path);
                    show_in_finder(&path);
                }
            })
            .with_document_title_changed_handler({
                let say = say.clone();
                move |title| say(Said::Title(id, title))
            })
            .with_on_web_content_process_terminate_handler({
                let say = say.clone();
                move || say(Said::Blank(id))
            });
        if kind.check {
            builder = builder.with_ipc_handler(move |said| say(Said::Report(said.body().clone())));
        }
        let page = builder.build(&window)?;
        microphones::name_them(&page);
        Ok(Self { page, window, path: without_place(kind.path).to_owned(), size: 1.0 })
    }

    pub fn id(&self) -> WindowId {
        self.window.id()
    }

    pub fn native(&self) -> &NSWindow {
        // SAFETY: tao gives the window it holds, which is alive as long as `self.window` is. All of this runs on the
        // main thread: neither the window nor the page can be sent to another.
        unsafe { &*self.window.ns_window().cast::<NSWindow>() }
    }

    pub fn show(&self) {
        trail::step("app", "a window comes to the front");
        self.window.set_minimized(false);
        self.window.set_visible(true);
        self.window.set_focus();
    }

    /// In its place, and behind the program that the person is in.
    pub fn show_behind(&self) {
        self.native().orderFront(None);
    }

    /// Not closed. One that lies in the Dock counts as shown: that is where it is looked for.
    pub fn is_shown(&self) -> bool {
        self.native().isVisible() || self.native().isMiniaturized()
    }

    /// The page stays as it is. A window that fills the screen has a desk of its own there: only taken off it, it would leave that one behind, black and
    /// empty. When it closes, macOS clears the desk away and goes back to the one before, and next time the window opens in its usual size.
    pub fn hide(&self) {
        let window = self.native();
        let fills = window.styleMask().contains(NSWindowStyleMask::FullScreen);
        trail::step("app", if fills { "a window that fills the screen is closed" } else { "a window is closed" });
        if !fills {
            return self.window.set_visible(false);
        }
        // For tao a window that closes is gone, and it would not listen to it any more. It never throws one away by itself.
        let listener = window.delegate();
        window.setDelegate(None);
        window.close();
        window.setDelegate(listener.as_deref());
    }

    pub fn is_in_front(&self) -> bool {
        self.native().isKeyWindow()
    }

    pub fn name(&self, title: &str) {
        self.window.set_title(title);
    }

    pub fn dress(&self, theme: Theme) {
        self.window.set_background_color(Some(ground(theme)));
        let _ = self.page.set_background_color(ground(theme));
    }

    pub fn reload(&self) {
        let _ = self.page.reload();
    }

    pub fn resize(&mut self, size: f64) {
        self.size = size.clamp(0.6, 2.0);
        let _ = self.page.zoom(self.size);
    }

    pub fn size(&self) -> f64 {
        self.size
    }

    /// Without loading the page again, so nothing that is being written there is lost.
    pub fn go(&self, path: &str) {
        let _ = self.page.evaluate_script(&format!("history.pushState(null, '', '{path}')"));
        self.show();
    }

    /// The window of macOS for printing opens over this one.
    pub fn print(&self) {
        if let Err(problem) = self.page.print() {
            note!("the page was not printed: {problem}");
        }
    }

    /// Back or forward among the pages that were seen in this window. Where there is none, nothing happens.
    pub fn step(&self, by: i32) {
        let _ = self.page.evaluate_script(&format!("history.go({by})"));
    }

    /// Tells the page of something that only the app has seen. The page has no way back.
    pub fn tell(&self, what: &'static str) {
        let _ = self.page.evaluate_script(&format!("dispatchEvent(new Event('gorynych:{what}'))"));
    }

    /// Where the page is now, without the address of the service.
    pub fn place(&self) -> String {
        let url = self.page.url().unwrap_or_default();
        url.splitn(4, '/').nth(3).map(|path| format!("/{path}")).unwrap_or_default()
    }

    /// Whether the window can be taken hold of there, in points from its upper left corner.
    pub fn is_free_at(&self, x: f64, y: f64, say: impl Fn(bool) + Send + 'static) {
        let ask = format!("{}({}, {})", include_str!("grip.js").trim_end(), x / self.size, y / self.size);
        let _ = self.page.evaluate_script_with_callback(&ask, move |said| say(said == "true"));
    }

    /// In the words of macOS, which also know the screen.
    pub fn frame(&self) -> String {
        self.native().stringWithSavedFrame().to_string()
    }

    pub fn put(&self, frame: &str) {
        self.native().setFrameFromString(&NSString::from_str(frame));
    }

    /// A new window beside another one, a little lower, as macOS does it.
    pub fn put_beside(&self, other: &Self) {
        let theirs = other.native().frame();
        let mut corner = theirs.origin;
        corner.x += 28.0;
        corner.y += theirs.size.height - 28.0;
        self.native().setFrameTopLeftPoint(corner);
    }

    /// Asks the page what it shows, again and again until it shows something or the time is up.
    pub fn question(&self) {
        let _ = self.page.evaluate_script(&format!(
            "if (document.readyState === 'complete' && location.protocol === 'http:') {{ {ASK} }} \
             else addEventListener('load', () => {{ {ASK} }})"
        ));
    }
}

/// The words for whoever waits stand in the page itself (web/index.html) and are there also when its script is broken.
const ASK: &str = r#"
    (async () => {
        const said = { works: false };
        for (let turn = 0; turn < 100 && !said.works; turn++) {
            await new Promise((next) => setTimeout(next, 100));
            const hello = await fetch("/api/hello").then((answer) => answer.json()).catch(String);
            said.connected = hello.connected === true;
            said.secure = window.isSecureContext;
            said.waits = document.querySelector(".wait") !== null;
            said.shows = document.getElementById("root")?.innerText.replace(/\s+/g, " ").trim().slice(0, 300);
            said.works = said.connected && said.secure && !said.waits && !!said.shows;
        }
        // Only a list: nothing is switched on by it (`microphones.rs`).
        const devices = await Promise.resolve(navigator.mediaDevices?.enumerateDevices()).catch(() => []);
        const heard = (devices ?? []).filter(({ kind }) => kind === "audioinput");
        said.microphones = heard.length === 0 ? "none" : heard.every(({ label }) => label !== "") ? "named" : "not named";
        window.ipc.postMessage(JSON.stringify(said));
    })()"#;

/// The address of a chat alone, of the overview of a project or of a file. Nothing else of ours opens a window.
fn small_window(url: &str, origin: &str) -> Option<String> {
    let path = url.strip_prefix(origin)?;
    is_small_window(path).then(|| path.to_owned())
}

/// Also asked about what was read from the disk.
pub fn is_small_window(path: &str) -> bool {
    let is_place = |rest: &str| rest.strip_prefix("at=").is_some_and(|at| at.parse::<u32>().is_ok());
    let (path, place) = path.split_once('?').map_or((path, None), |(path, rest)| (path, Some(rest)));
    let is_id = |id: &str| !id.is_empty() && id.chars().all(|letter| letter.is_ascii_alphanumeric() || letter == '-');
    // The path of a file is written in the letters of base64url (web/src/lib/windows.ts).
    let is_file = |(chat, file): (&str, &str)| is_id(chat) && is_id(&file.replace('_', "-"));
    let id = path.strip_prefix("/w/").or_else(|| path.strip_prefix("/o/"));
    let file = path.strip_prefix("/f/").and_then(|rest| rest.split_once('/'));
    place.is_none_or(is_place) && (id.is_some_and(is_id) || file.is_some_and(is_file))
}

/// One window for a chat or a file, wherever in it somebody looks.
pub fn without_place(path: &str) -> &str {
    path.split('?').next().unwrap_or(path)
}

type Color = (u8, u8, u8, u8);

/// Until the page is there, the ground of its usual palette is seen and not a white flash.
fn ground(theme: Theme) -> Color {
    if theme == Theme::Dark { (0x17, 0x17, 0x1a, 255) } else { (0xfb, 0xfb, 0xfc, 255) }
}

/// Light or dark, whatever macOS is. `None` follows it. The page in the windows follows them. Tells what it is now.
pub fn dress_all(theme: Option<Theme>) -> Option<Theme> {
    let app = NSApplication::sharedApplication(MainThreadMarker::new()?);
    // SAFETY: names that the system gives.
    let [light, dark] = unsafe { [NSAppearanceNameAqua, NSAppearanceNameDarkAqua] };
    let name = theme.map(|theme| if theme == Theme::Dark { dark } else { light });
    app.setAppearance(name.and_then(NSAppearance::appearanceNamed).as_deref());
    let now = app.effectiveAppearance().bestMatchFromAppearancesWithNames(&NSArray::from_slice(&[light, dark]))?;
    Some(if &*now == dark { Theme::Dark } else { Theme::Light })
}

pub fn is_ours(url: &str, origin: &str) -> bool {
    url.strip_prefix(origin).is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '?', '#']))
}

/// Nothing else that a page names is written to the disk. The unit `whatever_the_page_saves_may_come_onto_the_disk` knows every place of the
/// page that saves something: what is missing here does not get there.
fn is_a_file_of_ours(url: &str, origin: &str) -> bool {
    // What the page has put together itself, like the codes to come back with. Nobody but a page of ours can name one of these.
    if let Some(made_there) = url.strip_prefix("blob:") {
        return is_ours(made_there, origin);
    }
    if !is_ours(url, origin) {
        return false;
    }
    let path = &url[origin.len()..];
    // A file that a chat speaks of, or one of the tree of a project.
    let is_paper = ["/api/chats/", "/api/projects/"]
        .iter()
        .filter_map(|whose| path.strip_prefix(whose)?.split_once('/'))
        .any(|(_, rest)| rest.starts_with("papers/file?"));
    let is_a_chat = path.starts_with("/state/chat/") && path.ends_with("/markdown");
    let whole = ["/api/files/", "/api/library/backup", "/api/chats.zip", "/api/profile/file"];
    is_paper || is_a_chat || whole.iter().any(|start| path.starts_with(start))
}

/// A link may come from an agent. Only what a browser is for is handed on, never a file or a program.
fn may_leave(url: &str) -> bool {
    ["https://", "http://", "mailto:"].iter().any(|kind| url.starts_with(kind))
}

/// By the system itself and not by the program `open`: what a program is started with can be read by everybody on this
/// Mac, and a link that connects a browser is as good as a key.
pub fn open_in_browser(url: &str) {
    if may_leave(url)
        && let Some(url) = NSURL::URLWithString(&NSString::from_str(url))
    {
        NSWorkspace::sharedWorkspace().openURL(&url);
    }
}

/// Which programs may use the microphone. The page only asks for it and never names the address (`may_leave`).
pub fn open_microphone_settings() {
    const PLACE: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";
    if let Some(url) = NSURL::URLWithString(&NSString::from_str(PLACE)) {
        NSWorkspace::sharedWorkspace().openURL(&url);
    }
}

/// In the program that such files belong to. Only what is read or looked at gets here: a program would be started by this.
pub fn open_in_its_program(file: &Path) {
    if opens_in_its_program(file) {
        NSWorkspace::sharedWorkspace().openURL(&NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy())));
    }
}

/// As every browser does it with what it has saved: macOS then asks before it starts a program, or a script, that an agent has written.
fn mark_as_foreign(file: &Path) {
    // The values of kLSQuarantineAgentNameKey, kLSQuarantineTypeKey and kLSQuarantineTypeOtherDownload in LaunchServices.
    let [who, kind] = ["LSQuarantineAgentName", "LSQuarantineType"].map(NSString::from_str);
    let [us, download] = ["Gorynych", "LSQuarantineTypeOtherDownload"].map(NSString::from_str);
    let mark = NSDictionary::from_slices(&[&*who, &*kind], &[&*us, &*download]);
    let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
    // SAFETY: the key wants a dictionary of strings, and this is one.
    if let Err(problem) = unsafe { url.setResourceValue_forKey_error(Some(&mark), NSURLQuarantinePropertiesKey) } {
        gorynych_core::note!("a saved file was not marked: {}", problem.localizedDescription());
    }
}

/// Selected in the folder around it. Opening it would start it, if it is an app.
pub fn show_in_finder(place: &Path) {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&place.to_string_lossy()));
    NSWorkspace::sharedWorkspace().activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&[url]));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_asks_before_it_starts_what_was_saved_from_a_chat() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Починить всё.command");
        std::fs::write(&file, "#!/bin/sh\n").unwrap();
        mark_as_foreign(&file);
        let mark =
            std::process::Command::new("/usr/bin/xattr").args(["-p", "com.apple.quarantine"]).arg(&file).output();
        let mark = String::from_utf8(mark.unwrap().stdout).unwrap();
        // What it is, when it came, who has brought it, and a number. Only an app that macOS knows gets its name in there.
        assert_eq!(mark.split(';').count(), 4, "{mark:?}");
    }

    #[test]
    fn the_words_for_whoever_waits_do_not_pass_for_a_page_that_works() {
        assert!(include_str!("../../../web/index.html").contains("<p class=\"wait\">"));
        assert!(ASK.contains("querySelector(\".wait\")") && ASK.contains("&& !said.waits &&"));
    }

    #[test]
    fn the_page_listens_to_what_the_app_tells_it() {
        let (app, page) = (include_str!("app.rs"), include_str!("../../../web/src/shell/shell.tsx"));
        assert!(app.contains("tell(\"no-chat-to-detach\")") && page.contains("(\"gorynych:no-chat-to-detach\""));
    }

    #[test]
    fn the_window_has_the_colors_of_the_page() {
        let css = include_str!("../../../web/src/themes/usual.css");
        let [light, dark] = [Theme::Light, Theme::Dark].map(|theme| {
            let (red, green, blue, _) = ground(theme);
            format!("#{red:02x}{green:02x}{blue:02x}")
        });
        let token = format!("--background: light-dark({light}, {dark});");
        assert!(css.contains(&token), "{token} is not in the page");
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
        assert!(is_a_file_of_ours("http://127.0.0.1:8800/api/files/1", origin));
        assert!(is_a_file_of_ours("http://127.0.0.1:8800/api/library/backup", origin));
        assert!(is_a_file_of_ours("http://127.0.0.1:8800/api/chats.zip", origin));
        assert!(is_a_file_of_ours("http://127.0.0.1:8800/state/chat/a-1/markdown", origin));
        assert!(is_a_file_of_ours("http://127.0.0.1:8800/api/chats/a-1/papers/file?path=%2Fa.pdf&save=true", origin));
        for url in [
            "http://127.0.0.1:8800/api/state",
            "http://127.0.0.1:8800/files",
            "https://example.com/api/files/1",
            "http://127.0.0.1:8800/api/chats/a-1/events?papers/file?",
            "https://example.com/api/chats/a-1/papers/file?path=a",
            "blob:https://example.com/0a1b",
            "blob:null/0a1b",
        ] {
            assert!(!is_a_file_of_ours(url, origin), "{url}");
        }
    }

    /// The person presses "save", the app does not know the address, and nothing happens. So it was with the codes to come back with, which
    /// are shown only once, and with the file for another Mac.
    #[test]
    fn whatever_the_page_saves_may_come_onto_the_disk() {
        const SAVES: &[(&str, &[&str])] = &[
            ("chronicle/show-others.ts", &["blob:http://127.0.0.1:8800/0a1b"]),
            ("copies/copies-settings.tsx", &["http://127.0.0.1:8800/api/chats.zip"]),
            ("entrance/paper.tsx", &["blob:http://127.0.0.1:8800/0a1b"]),
            ("files/message-files.tsx", &["http://127.0.0.1:8800/api/files/1"]),
            ("files/viewer.tsx", &["http://127.0.0.1:8800/api/files/1"]),
            ("library/actions.ts", &["http://127.0.0.1:8800/api/library/backup"]),
            (
                "papers/share.ts",
                &[
                    "http://127.0.0.1:8800/api/chats/a-1/papers/file?path=%2Fa.pdf&save=true",
                    "http://127.0.0.1:8800/api/projects/b-2/papers/file?path=%2Fa.pdf&save=true",
                ],
            ),
            ("profile/profile.ts", &["http://127.0.0.1:8800/api/profile/file?without=roles"]),
        ];
        let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../web/src");
        let mut folders = vec![page.clone()];
        let mut found = Vec::new();
        while let Some(folder) = folders.pop() {
            for path in std::fs::read_dir(folder).unwrap().map(|file| file.unwrap().path()) {
                let name = path.strip_prefix(&page).unwrap().to_str().unwrap().to_owned();
                if path.is_dir() {
                    folders.push(path);
                } else if name.contains(".ts") && !name.contains(".test.") {
                    let words = std::fs::read_to_string(&path).unwrap();
                    let is_saving =
                        [".download = ", " download={", " download=\""].iter().any(|link| words.contains(link));
                    found.extend(is_saving.then_some(name));
                }
            }
        }
        found.sort();
        let known: Vec<&str> = SAVES.iter().map(|(name, _)| *name).collect();
        assert_eq!(found, known, "something is saved in another place now: write down here from which address");
        for (name, urls) in SAVES {
            for url in *urls {
                assert!(
                    is_a_file_of_ours(url, "http://127.0.0.1:8800"),
                    "{name}: {url} is not saved, and nobody says so"
                );
            }
        }
    }

    #[test]
    fn only_a_chat_an_overview_and_a_file_get_a_window_of_their_own() {
        let origin = "http://127.0.0.1:8800";
        let chat = "http://127.0.0.1:8800/w/0cb70297-10b2-436e-a73f-6b7032b51a1d";
        assert_eq!(small_window(chat, origin).as_deref(), Some("/w/0cb70297-10b2-436e-a73f-6b7032b51a1d"));
        assert_eq!(small_window("http://127.0.0.1:8800/o/site-1", origin).as_deref(), Some("/o/site-1"));
        // A message that was found, in a window of its own.
        assert_eq!(small_window("http://127.0.0.1:8800/w/a-1?at=12", origin).as_deref(), Some("/w/a-1?at=12"));
        assert_eq!(without_place("/w/a-1?at=12"), "/w/a-1");
        // The ninth page of a file.
        let file = "/f/a-1/L1VzZXJzL21lL9Ce0YLRh9GR0YIucGRm_-?at=9";
        assert_eq!(small_window(&format!("{origin}{file}"), origin).as_deref(), Some(file));
        for url in [
            "http://127.0.0.1:8800/devices",
            "http://127.0.0.1:8800/w/",
            "http://127.0.0.1:8800/w/a'b",
            "http://127.0.0.1:8800/w/../devices",
            "http://127.0.0.1:8800/w/a-1?at=1'",
            "http://127.0.0.1:8800/w/a-1?to=1",
            "http://127.0.0.1:8800/w/a_1",
            "http://127.0.0.1:8800/f/a-1",
            "http://127.0.0.1:8800/f/a-1/",
            "http://127.0.0.1:8800/f/a-1/L1/Vz",
            "http://127.0.0.1:8800/f/a-1/%2Fetc",
            "https://example.com/w/abc",
        ] {
            assert_eq!(small_window(url, origin), None, "{url}");
        }
    }
}
