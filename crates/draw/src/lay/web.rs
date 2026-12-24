//! The page of the web that nobody sees: it is loaded from one folder, asked where its pages are, and printed piece by piece.

use std::cell::{Cell, RefCell};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{
    AnyThread as _, DefinedClass as _, MainThreadMarker, MainThreadOnly, Message as _, define_class, msg_send,
};
use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_foundation::{NSData, NSDictionary, NSError, NSHTTPURLResponse, NSNumber, NSString, NSURL, NSURLRequest};
use objc2_web_kit::{
    WKContentWorld, WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate,
    WKPDFConfiguration, WKURLSchemeHandler, WKURLSchemeTask, WKWebView, WKWebViewConfiguration, WKWebsiteDataStore,
};

use crate::paper::{Paper, Sheet};
use crate::{fonts, tidy};

/// The numbers of `No` in crates/draw/src/main.rs.
const BROKEN: i32 = 2;

const PAGE: &str = "Preview.html";
const ADDRESS: &str = "page://file/Preview.html";
/// Nothing but the folder. No script is allowed to begin with, and a frame has nowhere to go.
const RULES: &str = "default-src 'none'; img-src page: data:; style-src page: 'unsafe-inline'";

struct Folder {
    place: PathBuf,
    page: String,
}

define_class!(
    /// Gives the page what lies in its folder.
    // SAFETY: NSObject asks for nothing, and nothing is done when it goes.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Folder]
    struct Files;

    unsafe impl NSObjectProtocol for Files {}

    unsafe impl WKURLSchemeHandler for Files {
        #[unsafe(method(webView:startURLSchemeTask:))]
        fn start(&self, _view: &WKWebView, task: &ProtocolObject<dyn WKURLSchemeTask>) {
            self.answer(task);
        }

        #[unsafe(method(webView:stopURLSchemeTask:))]
        fn stop(&self, _view: &WKWebView, _task: &ProtocolObject<dyn WKURLSchemeTask>) {}
    }
);

impl Files {
    fn new(main: MainThreadMarker, folder: Folder) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(folder);
        // SAFETY: the way in which every NSObject begins.
        unsafe { msg_send![super(this), init] }
    }

    fn answer(&self, task: &ProtocolObject<dyn WKURLSchemeTask>) {
        // SAFETY: the task is alive as long as nobody has said that it stops, and it is answered at once.
        unsafe {
            let Some(url) = task.request().URL() else { return };
            // Only the last piece: nothing leads out of the folder.
            let name = url.lastPathComponent().map(|name| name.to_string()).unwrap_or_default();
            let Folder { place, page } = self.ivars();
            let is_plain = !name.is_empty() && !name.starts_with('.') && !name.contains('/');
            let bytes =
                if name == PAGE { Some(page.clone().into_bytes()) } else { std::fs::read(place.join(&name)).ok() };
            let bytes = bytes.filter(|_| is_plain).unwrap_or_default();
            let kind = match name.rsplit('.').next().unwrap_or_default() {
                "html" => "text/html; charset=utf-8",
                "css" => "text/css; charset=utf-8",
                "pdf" => "application/pdf",
                "png" => "image/png",
                "jpg" | "jpeg" => "image/jpeg",
                "gif" => "image/gif",
                "tiff" | "tif" => "image/tiff",
                "svg" => "image/svg+xml",
                _ => "application/octet-stream",
            };
            let headers = NSDictionary::from_retained_objects(
                &[&*NSString::from_str("Content-Type"), &*NSString::from_str("Content-Security-Policy")],
                &[NSString::from_str(kind), NSString::from_str(RULES)],
            );
            let version = NSString::from_str("HTTP/1.1");
            let answer = NSHTTPURLResponse::initWithURL_statusCode_HTTPVersion_headerFields(
                NSHTTPURLResponse::alloc(),
                &url,
                if bytes.is_empty() { 404 } else { 200 },
                Some(&version),
                Some(&headers),
            );
            let Some(answer) = answer else { return };
            task.didReceiveResponse(&answer);
            task.didReceiveData(&NSData::with_bytes(&bytes));
            task.didFinish();
        }
    }
}

struct Work {
    tall: f64,
    sheets: RefCell<Vec<Sheet>>,
    paper: RefCell<Option<Paper>>,
    has_begun: Cell<bool>,
}

define_class!(
    /// Prints the page as soon as it is there.
    // SAFETY: as above.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Work]
    struct Desk;

    unsafe impl NSObjectProtocol for Desk {}

    unsafe impl WKNavigationDelegate for Desk {
        /// WebKit goes to the net in a process of its own, outside of the box of this one, so nothing may lead there.
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide(
            &self,
            _view: &WKWebView,
            action: &WKNavigationAction,
            decide: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            // SAFETY: what is asked for is there as long as the question.
            let wanted = unsafe { action.request() }.URL().and_then(|url| url.absoluteString());
            let is_own = wanted.is_some_and(|wanted| wanted.to_string() == ADDRESS);
            decide.call((if is_own { WKNavigationActionPolicy::Allow } else { WKNavigationActionPolicy::Cancel },));
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, view: &WKWebView, _navigation: Option<&WKNavigation>) {
            if !self.ivars().has_begun.replace(true) {
                self.look(view);
            }
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed(&self, _view: &WKWebView, _navigation: Option<&WKNavigation>, _error: &NSError) {
            std::process::exit(BROKEN);
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn never_began(&self, _view: &WKWebView, _navigation: Option<&WKNavigation>, _error: &NSError) {
            std::process::exit(BROKEN);
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn died(&self, _view: &WKWebView) {
            std::process::exit(BROKEN);
        }
    }
);

impl Desk {
    fn new(main: MainThreadMarker, tall: f64) -> Retained<Self> {
        let work =
            Work { tall, sheets: RefCell::default(), paper: RefCell::new(Paper::new()), has_begun: Cell::new(false) };
        let this = Self::alloc(main).set_ivars(work);
        // SAFETY: the way in which every NSObject begins.
        unsafe { msg_send![super(this), init] }
    }

    /// Asks the page where its pages are.
    fn look(&self, view: &WKWebView) {
        let main = MainThreadMarker::from(self);
        let fonts = serde_json::to_string(&fonts::rules(main)).unwrap_or_default();
        let script =
            format!("const FONTS = {fonts};\nconst TALL = {};\n{}", self.ivars().tall, include_str!("pages.js"));
        let (desk, own) = (self.retain(), view.retain());
        let done = RcBlock::new(move |said: *mut AnyObject, _problem: *mut NSError| {
            // SAFETY: WebKit gives an object that lives as long as this call, or nothing.
            let said = unsafe { said.as_ref() }.and_then(|said| said.downcast_ref::<NSString>());
            let sheets = said.and_then(|said| serde_json::from_str::<Vec<Sheet>>(&said.to_string()).ok());
            match sheets.filter(|sheets| !sheets.is_empty()) {
                Some(sheets) => {
                    desk.ivars().sheets.replace(sheets);
                    desk.print(&own, 0);
                }
                None => std::process::exit(BROKEN),
            }
        });
        // SAFETY: the script takes no arguments. It runs in a world of its own, beside the page.
        unsafe {
            view.callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler(
                &NSString::from_str(&script),
                None,
                None,
                &WKContentWorld::defaultClientWorld(main),
                Some(&done),
            );
        }
    }

    /// One sheet after another.
    fn print(&self, view: &WKWebView, at: usize) {
        let work = self.ivars();
        let Some(sheet) = work.sheets.borrow().get(at).copied() else {
            let paper = work.paper.take().map(Paper::finish).unwrap_or_default();
            let mut out = std::io::stdout();
            let is_written = !paper.is_empty() && out.write_all(&paper).and_then(|()| out.flush()).is_ok();
            std::process::exit(if is_written { 0 } else { BROKEN });
        };
        let (desk, own) = (self.retain(), view.retain());
        let done = RcBlock::new(move |piece: *mut NSData, _problem: *mut NSError| {
            // SAFETY: as above.
            let piece = unsafe { piece.as_ref() };
            let added = piece.and_then(|piece| desk.ivars().paper.borrow().as_ref()?.add(&sheet, &piece.to_vec()));
            if added.is_none() {
                std::process::exit(BROKEN);
            }
            desk.print(&own, at + 1);
        });
        // SAFETY: a rectangle in the points of the page.
        unsafe {
            let piece = WKPDFConfiguration::new(MainThreadMarker::from(self));
            piece.setRect(CGRect::new(CGPoint::new(sheet.x, sheet.y), CGSize::new(sheet.width, sheet.height)));
            view.createPDFWithConfiguration_completionHandler(Some(&piece), &done);
        }
    }
}

/// How high a sheet of paper is: Quick Look writes it down beside the page. In points, and A4 if it says nothing.
fn tall(folder: &Path) -> f64 {
    let file = NSString::from_str(&folder.join("PreviewProperties.plist").to_string_lossy());
    // SAFETY: a list of properties has words for its keys, and what stands behind them is looked at before it is used.
    let known = unsafe {
        NSDictionary::<NSString, AnyObject>::dictionaryWithContentsOfURL_error(&NSURL::fileURLWithPath(&file)).ok()
    };
    let tall = known.and_then(|known| known.objectForKey(&NSString::from_str("Height")));
    let tall = tall.and_then(|tall| tall.downcast_ref::<NSNumber>().map(NSNumber::doubleValue));
    tall.filter(|tall| (200.0..10_000.0).contains(tall)).unwrap_or(842.0)
}

pub fn lay(folder: &Path) -> ExitCode {
    let Some(main) = MainThreadMarker::new() else { return ExitCode::FAILURE };
    let Ok(html) = std::fs::read(folder.join(PAGE)) else { return ExitCode::from(BROKEN as u8) };
    let page = tidy::without_twins(&tidy::without_ways_out(&String::from_utf8_lossy(&html)), folder);
    let app = NSApplication::sharedApplication(main);
    // No sign of it in the Dock, no menu, and no window can come of it.
    app.setActivationPolicy(NSApplicationActivationPolicy::Prohibited);
    let files = Files::new(main, Folder { place: folder.to_owned(), page });
    let desk = Desk::new(main, tall(folder));
    // SAFETY: everything is called on the main thread and with objects that live until this program ends.
    unsafe {
        let setup = WKWebViewConfiguration::new(main);
        setup.setWebsiteDataStore(&WKWebsiteDataStore::nonPersistentDataStore(main));
        setup.setURLSchemeHandler_forURLScheme(Some(ProtocolObject::from_ref(&*files)), &NSString::from_str("page"));
        setup.defaultWebpagePreferences().setAllowsContentJavaScript(false);
        let frame = CGRect::new(CGPoint::ZERO, CGSize::new(1000.0, 1000.0));
        let view = WKWebView::initWithFrame_configuration(WKWebView::alloc(main), frame, &setup);
        view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*desk)));
        let Some(url) = NSURL::URLWithString(&NSString::from_str(ADDRESS)) else { return ExitCode::FAILURE };
        view.loadRequest(&NSURLRequest::requestWithURL(&url));
        // It ends itself as soon as everything is printed.
        app.run();
    }
    ExitCode::FAILURE
}
