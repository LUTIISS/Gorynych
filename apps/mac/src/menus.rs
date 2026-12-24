//! The menu of the app and the one behind the icon in the menu bar. Every item of ours is a `Pick`; the rest belongs
//! to macOS, which needs an Edit menu to be there for Cmd+C and Cmd+V to work at all.

use anyhow::Result;
use gorynych_core::word;
use tray_icon::menu::accelerator::{Accelerator, CMD_OR_CTRL, Code, Modifiers};
use tray_icon::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem as Mac, Submenu};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pick {
    Show,
    NewChat,
    Detach,
    Devices,
    Browser,
    Settings,
    AtLogin,
    Reload,
    Bigger,
    Smaller,
    UsualSize,
    Close,
    Quit,
}

const ALL: [(Pick, &str); 13] = [
    (Pick::Show, "show"),
    (Pick::NewChat, "new-chat"),
    (Pick::Detach, "detach"),
    (Pick::Devices, "devices"),
    (Pick::Browser, "browser"),
    (Pick::Settings, "settings"),
    (Pick::AtLogin, "at-login"),
    (Pick::Reload, "reload"),
    (Pick::Bigger, "bigger"),
    (Pick::Smaller, "smaller"),
    (Pick::UsualSize, "usual-size"),
    (Pick::Close, "close"),
    (Pick::Quit, "quit"),
];

impl Pick {
    pub fn read(id: &str) -> Option<Self> {
        ALL.iter().find(|(_, name)| *name == id).map(|(pick, _)| *pick)
    }

    fn id(self) -> &'static str {
        ALL.iter().find(|(pick, _)| *pick == self).map(|(_, id)| *id).unwrap_or_default()
    }

    fn item(self, text: &str, key: Option<Code>) -> MenuItem {
        MenuItem::with_id(self.id(), text, true, key.map(|key| Accelerator::new(CMD_OR_CTRL, key)))
    }

    fn with_shift(self, text: &str, key: Code) -> MenuItem {
        MenuItem::with_id(self.id(), text, true, Some(Accelerator::new(CMD_OR_CTRL | Modifiers::SHIFT, key)))
    }
}

/// The menu, and the item with a mark that has to tell the truth.
pub fn main_menu(at_login: bool) -> Result<(Menu, CheckMenuItem)> {
    let at_login = CheckMenuItem::with_id(
        Pick::AtLogin.id(),
        word!("Открывать при входе в систему", "Open at Login"),
        true,
        at_login,
        None,
    );
    let about = AboutMetadata {
        name: Some(word!("Горыныч", "Gorynych").into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        ..Default::default()
    };
    let app = Submenu::with_items(
        word!("Горыныч", "Gorynych"),
        true,
        &[
            &Mac::about(Some(word!("О приложении Горыныч", "About Gorynych")), Some(about)),
            &Mac::separator(),
            &Pick::Settings.item(word!("Настройки…", "Settings…"), Some(Code::Comma)),
            &at_login,
            &Mac::separator(),
            &Pick::Devices.item(word!("Устройства", "Devices"), None),
            &Pick::Browser.item(word!("Открыть в браузере", "Open in Browser"), None),
            &Mac::separator(),
            &Mac::hide(Some(word!("Скрыть Горыныча", "Hide Gorynych"))),
            &Mac::hide_others(Some(word!("Скрыть остальные", "Hide Others"))),
            &Mac::show_all(Some(word!("Показать все", "Show All"))),
            &Mac::separator(),
            &Pick::Quit.item(word!("Выйти из Горыныча", "Quit Gorynych"), Some(Code::KeyQ)),
        ],
    )?;
    let chat = Submenu::with_items(
        word!("Чат", "Chat"),
        true,
        &[
            &Pick::NewChat.item(word!("Новый чат", "New Chat"), Some(Code::KeyN)),
            &Pick::Detach.with_shift(word!("Открыть чат в отдельном окне", "Open Chat in New Window"), Code::KeyN),
            &Mac::separator(),
            &Pick::Close.item(word!("Закрыть окно", "Close Window"), Some(Code::KeyW)),
        ],
    )?;
    let edit = Submenu::with_items(
        word!("Правка", "Edit"),
        true,
        &[
            &Mac::undo(Some(word!("Отменить", "Undo"))),
            &Mac::redo(Some(word!("Повторить", "Redo"))),
            &Mac::separator(),
            &Mac::cut(Some(word!("Вырезать", "Cut"))),
            &Mac::copy(Some(word!("Скопировать", "Copy"))),
            &Mac::paste(Some(word!("Вставить", "Paste"))),
            &Mac::select_all(Some(word!("Выбрать все", "Select All"))),
        ],
    )?;
    let view = Submenu::with_items(
        word!("Вид", "View"),
        true,
        &[
            &Pick::Bigger.item(word!("Крупнее", "Zoom In"), Some(Code::Equal)),
            &Pick::Smaller.item(word!("Мельче", "Zoom Out"), Some(Code::Minus)),
            &Pick::UsualSize.item(word!("Обычный размер", "Actual Size"), Some(Code::Digit0)),
            &Mac::separator(),
            &Pick::Reload.item(word!("Обновить страницу", "Reload Page"), Some(Code::KeyR)),
            &Mac::fullscreen(Some(word!("На весь экран", "Enter Full Screen"))),
        ],
    )?;
    let window = Submenu::with_items(
        word!("Окно", "Window"),
        true,
        &[
            &Mac::minimize(Some(word!("Свернуть", "Minimize"))),
            &Mac::zoom(Some(word!("Изменить масштаб", "Zoom"))),
            &Mac::separator(),
            &Pick::Show.item(word!("Показать Горыныча", "Show Gorynych"), None),
        ],
    )?;
    let menu = Menu::with_items(&[&app, &chat, &edit, &view, &window])?;
    menu.init_for_nsapp();
    window.set_as_windows_menu_for_nsapp();
    Ok((menu, at_login))
}

/// Has to be made while the app is already running, and lives as long as the icon should be seen.
pub fn icon_in_the_menu_bar() -> Result<TrayIcon> {
    let menu = Menu::with_items(&[
        &Pick::Show.item(word!("Открыть Горыныча", "Open Gorynych"), None),
        &Pick::NewChat.item(word!("Новый чат", "New Chat"), None),
        &Mac::separator(),
        &Pick::Devices.item(word!("Устройства", "Devices"), None),
        &Pick::Browser.item(word!("Открыть в браузере", "Open in Browser"), None),
        &Mac::separator(),
        &Pick::Quit.item(word!("Выйти из Горыныча", "Quit Gorynych"), None),
    ])?;
    let icon = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_icon_templated(picture()?)
        .with_tooltip(word!("Горыныч", "Gorynych"));
    Ok(icon.build()?)
}

fn picture() -> Result<Icon> {
    let mut reader = png::Decoder::new(std::io::Cursor::new(include_bytes!("../icons/menu-bar.png"))).read_info()?;
    let mut pixels = vec![0; reader.output_buffer_size().unwrap_or_default()];
    let info = reader.next_frame(&mut pixels)?;
    anyhow::ensure!(info.color_type == png::ColorType::Rgba && info.bit_depth == png::BitDepth::Eight, "not RGBA");
    Ok(Icon::from_rgba(pixels, info.width, info.height)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_item_is_understood() {
        for (pick, id) in ALL {
            assert_eq!(Pick::read(id), Some(pick));
        }
        assert_eq!(Pick::read("something of macOS"), None);
    }

    #[test]
    fn the_picture_for_the_menu_bar_can_be_shown() {
        assert!(picture().is_ok());
    }
}
