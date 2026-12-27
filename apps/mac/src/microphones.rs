//! Our page may know the microphones by their names before one of them was switched on.
//!
//! WebKit names them only after that. So the first dictation after every start had to begin with the one of the system, whichever the person had
//! chosen. With headphones over Bluetooth that is no small thing: for their microphone they turn to the sound of a call, the music breaks off, and a
//! moment later the right one was switched on instead.
//!
//! Nothing is opened by this, and who may listen is asked as before (`with_permission_handler` of the windows). Three things of WebKit are used that it has
//! promised to nobody, tried with macOS 27.2 on 2026-12-27. Where one of them is gone the names come after the first use, as they did.

use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, NSObjectProtocol as _, Sel};
use objc2::{class, ffi, msg_send, sel};
use objc2_foundation::{NSArray, NSObject, NSString};
use wry::{WebView, WebViewExtMacOS as _};

/// The page may know them only once one was used. WebKit has this on, so that a site on the net learns nothing about whoever comes by.
const ONLY_AFTER_USE: &str = "ExposeCaptureDevicesAfterCaptureEnabled";

/// `WKPermissionDecision`
const ASK: isize = 0;
const YES: isize = 1;

/// The page shows nothing but ourselves: whatever leads elsewhere opens in the browser, and what agents have made lies in a frame that may not listen.
extern "C-unwind" fn is_allowed(
    _: &AnyObject,
    _: Sel,
    _: *mut AnyObject,
    what: &NSString,
    _: *mut AnyObject,
    answer: &DynBlock<dyn Fn(isize)>,
) {
    answer.call((if what.to_string() == "microphone" { YES } else { ASK },));
}

/// The same question up to macOS 26. The salt goes into the numbers that a page has for its devices, and an empty one leaves it to WebKit.
extern "C-unwind" fn is_known(
    _: &AnyObject,
    _: Sel,
    _: *mut AnyObject,
    _: *mut AnyObject,
    _: *mut AnyObject,
    _: usize,
    answer: &DynBlock<dyn Fn(*const NSString, Bool)>,
) {
    let salt = NSString::from_str("");
    answer.call((&raw const *salt, Bool::YES));
}

pub fn name_them(page: &WebView) {
    let page = page.webview();
    let page: &AnyObject = page.as_ref();
    // SAFETY: both are properties of every web view, and it is asked on the main thread, where it was made.
    let (listener, likes): (Option<Retained<AnyObject>>, Retained<NSObject>) = unsafe {
        let how: Retained<AnyObject> = msg_send![page, configuration];
        (msg_send![page, UIDelegate], msg_send![&how, preferences])
    };
    if let Some(listener) = listener {
        teach(listener.class());
        // The older question is looked for only at this moment.
        // SAFETY: it is the one that it has.
        let () = unsafe { msg_send![page, setUIDelegate: &*listener] };
    }
    tell_before_use(&likes);
}

/// Adds the two answers to the class of wry. A second time nothing happens.
fn teach(class: &AnyClass) {
    type Allowed =
        extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject, &NSString, *mut AnyObject, &DynBlock<dyn Fn(isize)>);
    type Known = extern "C-unwind" fn(
        &AnyObject,
        Sel,
        *mut AnyObject,
        *mut AnyObject,
        *mut AnyObject,
        usize,
        &DynBlock<dyn Fn(*const NSString, Bool)>,
    );
    let class = std::ptr::from_ref(class).cast_mut();
    // SAFETY: the functions take what WebKit hands over for these names, as the types behind them say, and the class is never thrown away.
    unsafe {
        let allowed: Imp = std::mem::transmute::<Allowed, Imp>(is_allowed);
        let name = sel!(_webView:queryPermission:forOrigin:completionHandler:);
        ffi::class_addMethod(class, name, allowed, c"v48@0:8@16@24@32@?40".as_ptr());
        let known: Imp = std::mem::transmute::<Known, Imp>(is_known);
        let name = sel!(_webView:checkUserMediaPermissionForURL:mainFrameURL:frameIdentifier:decisionHandler:);
        ffi::class_addMethod(class, name, known, c"v56@0:8@16@24@32Q40@?48".as_ptr());
    }
}

fn tell_before_use(likes: &NSObject) {
    let class = class!(WKPreferences);
    let (all, set) = (sel!(_features), sel!(_setEnabled:forFeature:));
    let has_all = class.metaclass().instance_method(all).is_some();
    if !has_all || !likes.respondsToSelector(set) {
        return;
    }
    // SAFETY: both are there, and they are what the header of WebKit says: a list of features with a name each, and a switch for one of them.
    unsafe {
        let features: Retained<NSArray<NSObject>> = msg_send![class, _features];
        for feature in features {
            let name: Retained<NSString> = msg_send![&feature, key];
            if name.to_string() == ONLY_AFTER_USE {
                let () = msg_send![likes, _setEnabled: false, forFeature: &*feature];
            }
        }
    }
}
