//! Whether it is the person who sits at this Mac: macOS asks for a finger, or for the password of the Mac, in a window of its own, and we
//! hear nothing but a yes or a no. This is asked for before something changes about how one gets in from outside (`entrance.rs` in the
//! service). Nothing here can be tried without that window, so no test and no `--check` comes to this place.

use objc2::runtime::Bool;
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAPolicy};

/// `why` stands behind "Gorynych is trying to". The answer comes on a thread of the system.
pub fn ask(why: &str, then: impl Fn(bool) + Send + 'static) {
    // SAFETY: no arguments.
    let context = unsafe { LAContext::new() };
    // Without it the question would be over before it is answered.
    let kept = context.clone();
    let heard = block2::RcBlock::new(move |yes: Bool, _: *mut NSError| {
        let _ = &kept;
        then(yes.as_bool());
    });
    // SAFETY: the block has the signature of the system, holds what it needs and may be called from any thread.
    unsafe {
        context.evaluatePolicy_localizedReason_reply(
            LAPolicy::DeviceOwnerAuthentication,
            &NSString::from_str(why),
            &heard,
        );
    }
}
