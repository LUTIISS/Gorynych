//! Opening the app when the person signs in to the Mac. Off until somebody switches it on, and macOS shows it in its own
//! settings too, where it can be taken back.

use objc2_service_management::{SMAppService, SMAppServiceStatus};

pub fn is_on() -> bool {
    // SAFETY: no arguments, and the class is there since macOS 13.
    unsafe { SMAppService::mainAppService().status() == SMAppServiceStatus::Enabled }
}

/// What macOS says when it does not want to.
pub fn set(yes: bool) -> Result<(), String> {
    // SAFETY: as above. Both calls only talk to the system.
    let done = unsafe {
        let service = SMAppService::mainAppService();
        if yes { service.registerAndReturnError() } else { service.unregisterAndReturnError() }
    };
    done.map_err(|problem| problem.localizedDescription().to_string())
}
