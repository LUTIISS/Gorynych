//! News in the corner of the screen, with buttons, and a number on the icon in the Dock.

use std::cell::RefCell;
use std::time::Instant;

use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, DefinedClass, MainThreadMarker, define_class, msg_send};
use objc2_app_kit::NSApplication;
use objc2_foundation::{NSArray, NSBundle, NSError, NSSet, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification, UNNotificationAction,
    UNNotificationActionOptions, UNNotificationCategory, UNNotificationCategoryOptions,
    UNNotificationDefaultActionIdentifier, UNNotificationInterruptionLevel, UNNotificationPresentationOptions,
    UNNotificationRequest, UNNotificationResponse, UNNotificationSettings, UNNotificationSound,
    UNTextInputNotificationAction, UNTextInputNotificationResponse, UNUserNotificationCenter,
    UNUserNotificationCenterDelegate,
};

use gorynych_core::word;
use gorynych_server::is_there;
use gorynych_server::news::{ASK, Bell, Can, News, Sound};

/// What the person has done with the news.
#[derive(PartialEq, Debug)]
pub enum Reply {
    Open(String),
    /// A page that is not a chat.
    Page(String),
    Allow {
        ask: String,
        yes: bool,
    },
    Say {
        chat: String,
        text: String,
    },
}

impl Reply {
    /// What is said to a chat of another Mac goes there. To open one is done here.
    pub fn goes_there(&self) -> bool {
        match self {
            Self::Open(_) | Self::Page(_) => false,
            Self::Allow { ask: id, .. } | Self::Say { chat: id, .. } => is_there(id),
        }
    }
}

const YES: &str = "yes";
const NO: &str = "no";
const SAY: &str = "say";

struct Ears {
    heard: Box<dyn Fn(Reply)>,
}

define_class!(
    // SAFETY: NSObject has no demands on its subclasses, and there is no `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "GorynychEars"]
    #[ivars = Ears]
    struct Delegate;

    // SAFETY: NSObjectProtocol has no demands.
    unsafe impl NSObjectProtocol for Delegate {}

    // SAFETY: the signatures are those of the protocol.
    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        /// Without this nothing is shown while a window of the app is in front, and that may be another chat.
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn before(
            &self,
            _: &UNUserNotificationCenter,
            _: &UNNotification,
            show: &block2::DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            show.call((UNNotificationPresentationOptions::Banner
                | UNNotificationPresentationOptions::List
                | UNNotificationPresentationOptions::Sound,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn after(
            &self,
            _: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &block2::DynBlock<dyn Fn()>,
        ) {
            let request = response.notification().request();
            let said =
                response.downcast_ref::<UNTextInputNotificationResponse>().map(|said| said.userText().to_string());
            let reply = reply(
                &response.actionIdentifier().to_string(),
                &request.identifier().to_string(),
                &request.content().threadIdentifier().to_string(),
                said,
            );
            if let Some(reply) = reply {
                (self.ivars().heard)(reply);
            }
            done.call(());
        }
    }
);

fn reply(pressed: &str, name: &str, chat: &str, said: Option<String>) -> Option<Reply> {
    // SAFETY: a constant of the system.
    let open = unsafe { UNNotificationDefaultActionIdentifier }.to_string();
    match (pressed, said) {
        (YES | NO, _) => {
            let ask = name.strip_prefix(ASK)?.to_owned();
            Some(Reply::Allow { ask, yes: pressed == YES })
        }
        (SAY, Some(text)) if !text.trim().is_empty() => Some(Reply::Say { chat: chat.to_owned(), text }),
        (pressed, _) if pressed == open && chat.is_empty() => Some(Reply::Page(News::page(name, chat))),
        (pressed, _) if pressed == open => Some(Reply::Open(chat.to_owned())),
        // Thrown away.
        _ => None,
    }
}

pub struct Notices {
    center: Retained<UNUserNotificationCenter>,
    /// The center does not hold it.
    _delegate: Retained<Delegate>,
    bell: RefCell<Bell>,
}

impl Notices {
    /// `None` without a bundle, like in a build for work on the app: macOS would end the process.
    pub fn new(heard: impl Fn(Reply) + 'static) -> Option<Self> {
        NSBundle::mainBundle().bundleIdentifier()?;
        let center = UNUserNotificationCenter::currentNotificationCenter();
        let delegate = Delegate::alloc().set_ivars(Ears { heard: Box::new(heard) });
        // SAFETY: `init` of NSObject.
        let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        let notices = Self { center, _delegate: delegate, bell: RefCell::default() };
        notices.name_the_buttons();
        Some(notices)
    }

    /// Once more when the language changes. Notices that hang on the screen already get the new words, too.
    pub fn name_the_buttons(&self) {
        let text = NSString::from_str;
        let button = |id: &str, name: &str, options| {
            UNNotificationAction::actionWithIdentifier_title_options(&text(id), &text(name), options)
        };
        let allow = button(YES, word!("Разрешить", "Allow"), UNNotificationActionOptions::AuthenticationRequired);
        let deny = button(NO, word!("Запретить", "Deny"), UNNotificationActionOptions::Destructive);
        let reply =
            UNTextInputNotificationAction::actionWithIdentifier_title_options_textInputButtonTitle_textInputPlaceholder(
                &text(SAY),
                &text(word!("Ответить", "Reply")),
                UNNotificationActionOptions::AuthenticationRequired,
                &text(word!("Отправить", "Send")),
                &text(word!("Что дальше?", "What next?")),
            );
        let kind = |can: Can, actions: &NSArray<UNNotificationAction>| {
            UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
                &text(category(can)),
                actions,
                &NSArray::new(),
                UNNotificationCategoryOptions::empty(),
            )
        };
        self.center.setNotificationCategories(&NSSet::from_retained_slice(&[
            kind(Can::Allow, &NSArray::from_retained_slice(&[allow, deny])),
            kind(Can::Reply, &NSArray::from_retained_slice(&[Retained::into_super(reply)])),
        ]));
    }

    /// macOS asks the person once and remembers the answer.
    pub fn may_we(&self) {
        let options = UNAuthorizationOptions::Alert | UNAuthorizationOptions::Badge | UNAuthorizationOptions::Sound;
        let answered = block2::RcBlock::new(|_: objc2::runtime::Bool, _: *mut NSError| {});
        self.center.requestAuthorizationWithOptions_completionHandler(options, &answered);
    }

    pub fn tell(&self, news: &News) {
        let sound = news.sound.filter(|sound| !news.quiet && self.bell.borrow_mut().rings(*sound, Instant::now()));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&news.name),
            &content(news, sound),
            None,
        );
        self.center.addNotificationRequest_withCompletionHandler(&request, None);
    }

    pub fn take(&self, name: &str) {
        self.center
            .removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&[NSString::from_str(name)]));
    }

    /// Whether macOS shows them. `None` while the person has not been asked. The answer comes on a thread of macOS.
    pub fn are_shown(&self, then: impl Fn(Option<bool>) + Send + 'static) {
        let read = block2::RcBlock::new(move |settings: std::ptr::NonNull<UNNotificationSettings>| {
            // SAFETY: the system gives a live object for the time of the call.
            then(match unsafe { settings.as_ref() }.authorizationStatus() {
                UNAuthorizationStatus::NotDetermined => None,
                status => Some(status != UNAuthorizationStatus::Denied),
            });
        });
        self.center.getNotificationSettingsWithCompletionHandler(&read);
    }
}

fn content(news: &News, sound: Option<Sound>) -> Retained<UNMutableNotificationContent> {
    let text = NSString::from_str;
    let content = UNMutableNotificationContent::new();
    content.setTitle(&text(&news.title));
    content.setSubtitle(&text(&news.who));
    content.setBody(&text(&news.text));
    content.setThreadIdentifier(&text(&news.chat));
    content.setCategoryIdentifier(&text(category(news.can)));
    if news.quiet {
        // It takes the place of the one that is there, without a banner.
        content.setInterruptionLevel(UNNotificationInterruptionLevel::Passive);
    }
    // macOS finds it in the bundle, where packaging/macos/bundle.sh has put it, and plays it as loud as its own alerts.
    let sound = sound.map(|sound| UNNotificationSound::soundNamed(&text(sound.file())));
    content.setSound(sound.as_deref());
    content
}

fn category(can: Can) -> &'static str {
    match can {
        Can::Open => "open",
        Can::Allow => "allow",
        Can::Reply => "reply",
    }
}

/// How many chats have something for the person.
pub fn count(chats: usize) {
    let Some(main) = MainThreadMarker::new() else { return };
    let words = (chats > 0).then(|| NSString::from_str(&chats.to_string()));
    NSApplication::sharedApplication(main).dockTile().setBadgeLabel(words.as_deref());
}

#[cfg(test)]
mod tests {
    use gorynych_server::news::Kind;

    use super::*;

    #[test]
    fn a_notice_has_our_sound_or_none_and_the_words_in_either_case() {
        let (title, who, text) = ("Сайт".to_owned(), "Claude закончил".to_owned(), "Готово".to_owned());
        let news = News {
            name: "done:c".into(),
            chat: "c".into(),
            title,
            who,
            text,
            can: Can::Reply,
            kind: Kind::Ended,
            quiet: false,
            sound: None,
        };
        let (silent, loud) = (content(&news, None), content(&news, Some(Sound::Ready)));
        assert_eq!(silent.sound(), None);
        assert_eq!(loud.sound(), Some(UNNotificationSound::soundNamed(&NSString::from_str("bell.wav"))));
        assert_ne!(loud.sound(), Some(UNNotificationSound::soundNamed(&NSString::from_str("pot.wav"))));
        for content in [silent, loud] {
            let said = [content.title(), content.subtitle(), content.body()].map(|words| words.to_string());
            assert_eq!(said, ["Сайт", "Claude закончил", "Готово"]);
        }
    }

    #[test]
    fn a_button_answers_the_ask_it_stands_under() {
        let pressed = |button: &str, name: &str, said: Option<&str>| reply(button, name, "c", said.map(str::to_owned));
        let allow = |yes| Some(Reply::Allow { ask: "m:1".into(), yes });
        assert_eq!(pressed(YES, "ask:m:1", None), allow(true));
        assert_eq!(pressed(NO, "ask:m:1", None), allow(false));
        assert_eq!(pressed(YES, "done:c", None), None);
        let say = Reply::Say { chat: "c".into(), text: "дальше".into() };
        assert_eq!(pressed(SAY, "done:c", Some("дальше")), Some(say));
        assert_eq!(pressed(SAY, "done:c", Some(" ")), None);
        assert_eq!(
            pressed("com.apple.UNNotificationDefaultActionIdentifier", "done:c", None),
            Some(Reply::Open("c".into()))
        );
        assert_eq!(
            reply("com.apple.UNNotificationDefaultActionIdentifier", "door:in:d", "", None),
            Some(Reply::Page("/settings/devices".into()))
        );
        assert_eq!(pressed("com.apple.UNNotificationDismissActionIdentifier", "done:c", None), None);
    }

    #[test]
    fn what_is_said_to_a_chat_of_another_mac_goes_there_and_to_open_it_is_done_here() {
        let there = |chat: &str| {
            let [open, say] = [Reply::Open(chat.into()), Reply::Say { chat: chat.into(), text: "дальше".into() }];
            let allow = reply(YES, &format!("{ASK}{chat}:1"), chat, None).unwrap();
            [open, say, allow].map(|reply| reply.goes_there())
        };
        assert_eq!((there("c"), there("~m3k9~c")), ([false; 3], [false, true, true]));
    }
}
