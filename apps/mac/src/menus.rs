//! The menu of the app and the one behind the icon in the menu bar. Every item of ours is a `Pick`; the rest belongs
//! to macOS, which needs an Edit menu to be there for Cmd+C and Cmd+V to work at all.

use anyhow::Result;
use gorynych_core::word;
use gorynych_server::news::Now;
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
    Back,
    Forward,
    Reload,
    Bigger,
    Smaller,
    UsualSize,
    Close,
    /// The page that also opens when the others do not.
    Broken,
    Quit,
    /// The companion comes out of the chats onto the desktop, or goes back.
    Companion,
    /// His slate opens, for something new.
    Task,
    BackToChats,
    /// He is not seen until tomorrow, or until he is called.
    TillTomorrow,
    Hidden,
    Wardrobe,
}

const ALL: [(Pick, &str); 22] = [
    (Pick::Show, "show"),
    (Pick::NewChat, "new-chat"),
    (Pick::Detach, "detach"),
    (Pick::Devices, "devices"),
    (Pick::Browser, "browser"),
    (Pick::Settings, "settings"),
    (Pick::AtLogin, "at-login"),
    (Pick::Back, "back"),
    (Pick::Forward, "forward"),
    (Pick::Reload, "reload"),
    (Pick::Bigger, "bigger"),
    (Pick::Smaller, "smaller"),
    (Pick::UsualSize, "usual-size"),
    (Pick::Close, "close"),
    (Pick::Broken, "broken"),
    (Pick::Quit, "quit"),
    (Pick::Companion, "companion"),
    (Pick::Task, "task"),
    (Pick::BackToChats, "back-to-chats"),
    (Pick::TillTomorrow, "till-tomorrow"),
    (Pick::Hidden, "hidden"),
    (Pick::Wardrobe, "wardrobe"),
];
/// Another companion, by his name on the page.
const WHO: &str = "who:";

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

/// Which companion was pressed in the menu that opens on him.
pub fn who(id: &str) -> Option<&str> {
    id.strip_prefix(WHO)
}

fn companion_item(is_out: bool) -> CheckMenuItem {
    let name = word!("Спутник на рабочем столе", "Companion on the Desktop");
    CheckMenuItem::with_id(Pick::Companion.id(), name, true, is_out, None)
}

/// The items with a mark that has to tell the truth.
pub struct Marks {
    pub at_login: CheckMenuItem,
    pub companion: CheckMenuItem,
}

pub fn main_menu(at_login: bool, is_out: bool) -> Result<(Menu, Marks)> {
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
            &Pick::Devices.item(word!("Телефон и доступ", "Phone and Access"), None),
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
            &Pick::Back.item(word!("Назад", "Back"), Some(Code::BracketLeft)),
            &Pick::Forward.item(word!("Вперёд", "Forward"), Some(Code::BracketRight)),
            &Mac::separator(),
            &Pick::Bigger.item(word!("Крупнее", "Zoom In"), Some(Code::Equal)),
            &Pick::Smaller.item(word!("Мельче", "Zoom Out"), Some(Code::Minus)),
            &Pick::UsualSize.item(word!("Обычный размер", "Actual Size"), Some(Code::Digit0)),
            &Mac::separator(),
            &Pick::Reload.item(word!("Обновить страницу", "Reload Page"), Some(Code::KeyR)),
            &Mac::fullscreen(Some(word!("На весь экран", "Enter Full Screen"))),
        ],
    )?;
    let companion = companion_item(is_out);
    let window = Submenu::with_items(
        word!("Окно", "Window"),
        true,
        &[
            &Mac::minimize(Some(word!("Свернуть", "Minimize"))),
            &Mac::zoom(Some(word!("Изменить масштаб", "Zoom"))),
            &Mac::separator(),
            &companion,
            &Mac::separator(),
            &Pick::Show.item(word!("Показать Горыныча", "Show Gorynych"), None),
        ],
    )?;
    let help = Submenu::with_items(
        word!("Справка", "Help"),
        true,
        &[&Pick::Broken.item(word!("Что сломалось…", "What Is Broken…"), None)],
    )?;
    let menu = Menu::with_items(&[&app, &chat, &edit, &view, &window, &help])?;
    menu.init_for_nsapp();
    window.set_as_windows_menu_for_nsapp();
    Ok((menu, Marks { at_login, companion }))
}

/// Has to be made while the app is already running, and lives as long as the icon should be seen. With it the item for the companion.
pub fn icon_in_the_menu_bar(now: Now, is_out: bool) -> Result<(TrayIcon, CheckMenuItem)> {
    let companion = companion_item(is_out);
    let menu = Menu::with_items(&[
        &Pick::Show.item(word!("Открыть Горыныча", "Open Gorynych"), None),
        &Pick::NewChat.item(word!("Новый чат", "New Chat"), None),
        &Mac::separator(),
        &companion,
        &Mac::separator(),
        &Pick::Devices.item(word!("Телефон и доступ", "Phone and Access"), None),
        &Pick::Browser.item(word!("Открыть в браузере", "Open in Browser"), None),
        &Mac::separator(),
        &Pick::Quit.item(word!("Выйти из Горыныча", "Quit Gorynych"), None),
    ])?;
    let icon =
        TrayIconBuilder::new().with_menu(Box::new(menu)).with_icon_templated(picture(now)?).with_tooltip(in_words(now));
    Ok((icon.build()?, companion))
}

/// Under the right button on the companion. `all`: whom there is, by the names of the page and of the person, `now`: who he is, and
/// `keys`: what opens his slate from anywhere.
pub fn companion_menu<'a>(
    all: impl Iterator<Item = (&'a str, &'a str)>,
    now: &str,
    keys: Option<&str>,
) -> Result<Menu> {
    let keys = keys.and_then(|keys| keys.replace("mod", "cmd").parse::<Accelerator>().ok());
    let task = MenuItem::with_id(Pick::Task.id(), word!("Дать задачу", "Give a Task"), true, keys);
    let others = Submenu::new(word!("Другой спутник", "Another Companion"), true);
    for (who, name) in all {
        others.append(&CheckMenuItem::with_id(format!("{WHO}{who}"), name, true, who == now, None))?;
    }
    Ok(Menu::with_items(&[
        &task,
        &Mac::separator(),
        &others,
        &Pick::BackToChats.item(word!("Вернуть в чат", "Back to the Chats"), None),
        &Mac::separator(),
        &Pick::TillTomorrow.item(word!("Скрыть до завтра", "Hide Until Tomorrow"), None),
        &Pick::Hidden.item(word!("Скрыть", "Hide"), None),
        &Mac::separator(),
        &Pick::Wardrobe.item(word!("Настройки…", "Settings…"), None),
    ])?)
}

/// Another picture in the same place. None of them moves: a menu bar is always in sight.
pub fn show_in_the_menu_bar(icon: &TrayIcon, now: Now) -> Result<()> {
    icon.set_icon_templated(Some(picture(now)?))?;
    icon.set_tooltip(Some(in_words(now)))?;
    Ok(())
}

fn in_words(now: Now) -> &'static str {
    match now {
        Now::Quiet => word!("Горыныч", "Gorynych"),
        Now::Busy => word!("Горыныч работает", "Gorynych is at work"),
        Now::Needed => word!("Горынычу нужен ты", "Gorynych needs you"),
    }
}

/// Drawn in packaging/icons.
fn picture(now: Now) -> Result<Icon> {
    let png: &[u8] = match now {
        Now::Quiet => include_bytes!("../icons/menu-bar.png"),
        Now::Busy => include_bytes!("../icons/menu-bar-busy.png"),
        Now::Needed => include_bytes!("../icons/menu-bar-needed.png"),
    };
    let mut reader = png::Decoder::new(std::io::Cursor::new(png)).read_info()?;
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
        assert_eq!((who("who:cat"), who("quit")), (Some("cat"), None));
        assert!(ALL.iter().all(|(_, id)| who(id).is_none()));
    }

    #[test]
    fn the_menu_bar_has_a_picture_and_words_of_its_own_for_everything_that_goes_on() {
        let all = [Now::Quiet, Now::Busy, Now::Needed];
        for now in all {
            assert!(picture(now).is_ok(), "{now:?}");
        }
        let words: std::collections::HashSet<_> = all.map(in_words).into();
        assert_eq!(words.len(), all.len());
    }
}
