# Something that macOS has to allow

macOS holds the app responsible for every command of an agent. When one reaches for the calendar and the app has no words for that, macOS
does not ask the person: **it ends the command**, and the agent only sees that it is gone.

## Places

1. **`packaging/macos/Info.plist`**: the key of Apple, like `NSCalendarsFullAccessUsageDescription`, and one sentence in Russian that says
   what it is for. The person reads it in the question of macOS, so it says who wants what: "Команда агента просит календарь."
2. **`packaging/macos/names/en.strings`**: the same key in English. `ru.strings` has only the name of the app, because the sentences of the
   plist are Russian already.
3. **`packaging/macos/gorynych.entitlements`** for the microphone, the camera, Bluetooth, contacts, calendars, photos, the place on the map
   and for leading other programs. The app is signed with the hardened runtime, and without the name there macOS says no by itself: nobody
   is asked, and the settings of macOS do not show the app at all. Folders and drives need nothing here.
4. **The page** only when the app itself needs it: what the person sees before they are asked, and what helps after a no. After a no macOS
   never asks again. The way to its settings is a `Wish`, see `Microphone` in `apps/server/src/lib.rs` and `open_microphone_settings` in
   `apps/mac/src/sheet.rs`.
5. **What a page in the window may use** is decided in `apps/mac/src/sheet.rs` (`with_permission_handler`): the microphone, and nothing
   else.

## Tests

- `plutil -lint packaging/macos/Info.plist packaging/macos/names/*.strings`. `packaging/macos/bundle.sh` does it for the strings and shows
  the page of the built app once unseen.
- No test sees the question itself. Try it with a build of your own, with `GORYNYCH_DATA`, and ask the person before a question of macOS
  comes up on their screen.

macOS remembers the answer by the signature of the app. A build that is signed ad hoc is another app every time and asks for everything
again ([releasing.md](../releasing.md)).

## An example

`git show ':/files: what an agent writes about opens right beside the chat'`: the folders are asked for as well when a file from there opens
in a chat, and all sentences about folders say so.
