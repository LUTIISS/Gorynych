//! The menu of the app and the one behind the icon in the menu bar. Every item of ours is a `Pick`; the rest belongs
//! to macOS, which needs an Edit menu to be there for Cmd+C and Cmd+V to work at all.

use anyhow::Result;
use tray_icon::menu::accelerator::{Accelerator, CMD_OR_CTRL, Code};
use tray_icon::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem as Mac, Submenu};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pick {
    Show,
    NewChat,
    Devices,
    Browser,
    Reload,
    Bigger,
    Smaller,
    UsualSize,
    Close,
    Quit,
}

const ALL: [(Pick, &str); 10] = [
    (Pick::Show, "show"),
    (Pick::NewChat, "new-chat"),
    (Pick::Devices, "devices"),
    (Pick::Browser, "browser"),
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

    fn item(self, text: &str, key: Option<Code>) -> MenuItem {
        let id = ALL.iter().find(|(pick, _)| *pick == self).map(|(_, id)| *id).unwrap_or_default();
        MenuItem::with_id(id, text, true, key.map(|key| Accelerator::new(CMD_OR_CTRL, key)))
    }
}

pub fn main_menu() -> Result<Menu> {
    let about = AboutMetadata {
        name: Some("Штаб".into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        ..Default::default()
    };
    let app = Submenu::with_items(
        "Штаб",
        true,
        &[
            &Mac::about(Some("О приложении Штаб"), Some(about)),
            &Mac::separator(),
            &Pick::Devices.item("Устройства", None),
            &Pick::Browser.item("Открыть в браузере", None),
            &Mac::separator(),
            &Mac::hide(Some("Скрыть Штаб")),
            &Mac::hide_others(Some("Скрыть остальные")),
            &Mac::show_all(Some("Показать все")),
            &Mac::separator(),
            &Pick::Quit.item("Выйти из Штаба", Some(Code::KeyQ)),
        ],
    )?;
    let chat = Submenu::with_items(
        "Чат",
        true,
        &[
            &Pick::NewChat.item("Новый чат", Some(Code::KeyN)),
            &Mac::separator(),
            &Pick::Close.item("Закрыть окно", Some(Code::KeyW)),
        ],
    )?;
    let edit = Submenu::with_items(
        "Правка",
        true,
        &[
            &Mac::undo(Some("Отменить")),
            &Mac::redo(Some("Повторить")),
            &Mac::separator(),
            &Mac::cut(Some("Вырезать")),
            &Mac::copy(Some("Скопировать")),
            &Mac::paste(Some("Вставить")),
            &Mac::select_all(Some("Выбрать все")),
        ],
    )?;
    let view = Submenu::with_items(
        "Вид",
        true,
        &[
            &Pick::Bigger.item("Крупнее", Some(Code::Equal)),
            &Pick::Smaller.item("Мельче", Some(Code::Minus)),
            &Pick::UsualSize.item("Обычный размер", Some(Code::Digit0)),
            &Mac::separator(),
            &Pick::Reload.item("Обновить страницу", Some(Code::KeyR)),
            &Mac::fullscreen(Some("На весь экран")),
        ],
    )?;
    let window = Submenu::with_items(
        "Окно",
        true,
        &[
            &Mac::minimize(Some("Свернуть")),
            &Mac::zoom(Some("Изменить масштаб")),
            &Mac::separator(),
            &Pick::Show.item("Показать Штаб", None),
        ],
    )?;
    let menu = Menu::with_items(&[&app, &chat, &edit, &view, &window])?;
    menu.init_for_nsapp();
    window.set_as_windows_menu_for_nsapp();
    Ok(menu)
}

/// Has to be made while the app is already running, and lives as long as the icon should be seen.
pub fn icon_in_the_menu_bar() -> Result<TrayIcon> {
    let menu = Menu::with_items(&[
        &Pick::Show.item("Открыть Штаб", None),
        &Pick::NewChat.item("Новый чат", None),
        &Mac::separator(),
        &Pick::Devices.item("Устройства", None),
        &Pick::Browser.item("Открыть в браузере", None),
        &Mac::separator(),
        &Pick::Quit.item("Выйти из Штаба", None),
    ])?;
    let icon = TrayIconBuilder::new().with_menu(Box::new(menu)).with_icon_templated(picture()?).with_tooltip("Штаб");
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
