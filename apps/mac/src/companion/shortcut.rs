//! The keys that open his slate from anywhere on the Mac, whatever program is in front. macOS asks for no permission for that: it tells
//! the app of these keys alone and of nothing else that is typed.

use global_hotkey::hotkey::HotKey;
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};
use gorynych_core::note;

pub struct Shortcut {
    /// Only once somebody wants keys. Until then macOS hears nothing of it.
    manager: Option<GlobalHotKeyManager>,
    wanted: Option<HotKey>,
    /// They are ours. Another program may have them already.
    is_ours: bool,
}

impl Shortcut {
    /// `pressed` may be called from anywhere.
    pub fn new(pressed: impl Fn() + Send + Sync + 'static) -> Self {
        GlobalHotKeyEvent::set_event_handler(Some(move |event: GlobalHotKeyEvent| {
            if event.state == HotKeyState::Pressed {
                pressed();
            }
        }));
        Self { manager: None, wanted: None, is_ours: false }
    }

    /// As the page writes them down, like `alt+shift+Space`, or none.
    pub fn take(&mut self, keys: Option<&str>) {
        let wanted = keys.and_then(read);
        if self.wanted == wanted {
            return;
        }
        if self.manager.is_none() && wanted.is_some() {
            let manager = GlobalHotKeyManager::new();
            self.manager = manager.inspect_err(|problem| note!("no keys for the companion: {problem}")).ok();
        }
        if let (Some(manager), Some(before)) = (&self.manager, self.wanted.filter(|_| self.is_ours)) {
            let _ = manager.unregister(before);
        }
        let both = self.manager.as_ref().zip(wanted);
        self.is_ours = both.is_some_and(|(manager, keys)| manager.register(keys).is_ok());
        self.wanted = wanted;
    }

    /// Whether they do anything, when they should.
    pub fn works(&self) -> Option<bool> {
        self.wanted.map(|_| self.is_ours)
    }
}

/// As macOS writes them in its menus, and the page as well (`showCombo`).
pub fn in_signs(keys: &str) -> String {
    let mut held: Vec<&str> = keys.split('+').collect();
    let key = held.pop().unwrap_or_default();
    let signs = [("ctrl", "\u{2303}"), ("alt", "\u{2325}"), ("shift", "\u{21e7}"), ("mod", "\u{2318}")];
    let signs = signs.iter().filter(|(name, _)| held.contains(name)).map(|(_, sign)| *sign);
    let key = ["Key", "Digit", "Numpad"].iter().find_map(|kind| key.strip_prefix(kind)).unwrap_or(key);
    let key = match key {
        "Period" => ".",
        "Comma" => ",",
        "Slash" => "/",
        "Escape" => "Esc",
        key => key,
    };
    signs.chain([key]).collect()
}

/// On the page Command is called `mod`, because it is another key elsewhere.
fn read(keys: &str) -> Option<HotKey> {
    let named: Vec<&str> = keys.split('+').map(|key| if key == "mod" { "cmd" } else { key }).collect();
    named.join("+").parse().ok()
}

#[cfg(test)]
mod tests {
    use global_hotkey::hotkey::{Code, Modifiers};

    use super::*;

    #[test]
    fn keys_are_understood_as_the_page_writes_them_down() {
        let keys = |held, key| Some(HotKey::new(Some(held), key));
        assert_eq!(read("alt+shift+Space"), keys(Modifiers::ALT | Modifiers::SHIFT, Code::Space));
        assert_eq!(read("mod+ctrl+KeyG"), keys(Modifiers::META | Modifiers::CONTROL, Code::KeyG));
        assert_eq!(read("mod+Period"), keys(Modifiers::META, Code::Period));
        assert_eq!(read("alt+ArrowUp"), keys(Modifiers::ALT, Code::ArrowUp));
        assert!(["", "alt+", "alt+Dance"].iter().all(|keys| read(keys).is_none()));
    }

    #[test]
    fn keys_are_named_as_in_a_menu() {
        let named = ["alt+shift+Space", "mod+shift+alt+ctrl+KeyG", "shift+mod+Digit1", "mod+Period", "F5"];
        assert_eq!(named.map(in_signs), ["⌥⇧Space", "⌃⌥⇧⌘G", "⇧⌘1", "⌘.", "F5"]);
    }
}
