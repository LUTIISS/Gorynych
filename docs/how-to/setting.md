# A setting

Something that the person chooses, the same on every device. It counts at once, there is no button to save. If you can do without one, do
without: every setting is a question that the app has not answered by itself.

The core keeps settings as they come (`Core::set`) and reads only the few that it needs itself. They lie in the table `setting`, come with
every snapshot, and every change is pushed to all pages.

## Places

1. **The name**, one word or two as `voiceWords`. Without a value everything has to be right as well: that is how it is for everybody at
   first, and `null` forgets a setting.
2. **Read and written on the page** with `useSetting("NAME", read)` and `setSettings({ NAME: value })` from `web/src/state/settings.ts`. The
   second argument makes sense of what is stored, because another version may have written it: `yes`, `unlessNo` (on until somebody says
   no), `oneOf`, `words`, `list`. What `setSettings` is given counts at once, and goes back with a notice when the Mac refuses.
3. **Whose it is**: `OF_THE_PERSON` or `OF_THIS_MAC` in `crates/core/src/profile.rs`. The first goes along in the profile to another Mac.
   What belongs to one Mac (its microphones, subscriptions, projects) does not. What gives an agent more room, like a tool that is always
   allowed, goes along and is `careful`: nobody says yes to it in passing. `every_setting_belongs_to_the_person_or_to_the_mac` reads all
   sources and is red until the name stands there.
4. **Its place in the settings**: a `Line` or `Setting` with an `id` in the component of its section (`web/src/settings/pages.tsx` says
   which one that is; many live beside what they are about, like `web/src/board/tasks-settings.tsx`). Another section goes into `groups` and
   `icons` of `web/src/settings/map.ts`, and into `web/src/settings/values.tsx`, where each says in a word how things are.
5. **Found by the search**: a line in `places` of `web/src/settings/find.ts`, and under `text.setup.find` in both languages the words that
   people type who look for it, also what they complain about.
6. **Its words** in `web/src/text/ru.ts` and `web/src/text/en.ts` ([texts.md](texts.md)). A hint says what follows from it, not what it is.
7. **Where it counts outside of the page.** In the core `self.setting("NAME")`. The app hears `Push::Settings` (`watch` in
   `apps/mac/src/app.rs`). When something has to follow at once, see how `set` in `apps/server/src/api.rs` treats `awake`. What has to be
   seen before the first frame is written into the page by `dressed` in `apps/server/src/page.rs`: only words of small letters.
8. **The contract**: the name and its values where `docs/api.md` speaks of the thing.

## Tests

- `cargo test -p gorynych-core profile::` for the profile.
- `web/src/settings/find.test.ts`: one line with a sentence as somebody would type it.
- `web/tests/e2e/settings.spec.ts`, or the spec of the thing: it is chosen, it counts at once, it is there after a reload.

## An example

`git show ':/a question, the end of the work and a mistake have sounds'`: `soundAsks`, `soundReady` and `soundWrong`, through all of these
places and with what each of them changes in the service and in the app. A small one is `movesCards` in `web/src/board/tasks-settings.tsx`.
