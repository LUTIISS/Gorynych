# Words that the person reads

Russian and English stand beside each other. Neither is the translation of the other: write each as somebody would say it who speaks that
language.

## Where they stand

| What | Where |
| --- | --- |
| Everything on the page | `web/src/text/ru.ts`, and `web/src/text/en.ts` with exactly the same shape. What is missing in one of them does not compile |
| What the core, the service and the app say | in the place itself: `word!("по-русски", "in English")`, and `say!` with something to fill in, as `format!` |
| Before the first script runs | `web/index.html` and `web/public/manifest.webmanifest`, turned into English by `spoken` in `apps/server/src/page.rs` |
| What macOS says about the app | `packaging/macos/Info.plist` and `packaging/macos/names` ([macos-permission.md](macos-permission.md)) |
| A push while the page is closed | `apps/server/src/news.rs`; `WORDS` in `web/public/sw.js` when nothing could be read |
| The landing page | `site/src/text.ts` |
| Parts that everybody begins with, and those that are ready to be taken | `crates/core/src/roles.rs`, `web/src/together/ready.ts` |

What an agent is told (`talk.rs`, `roles.rs`, `relay.rs`, `bounds.rs`) is English for everybody, but for the words of the person and the
verdict of a check, which the person reads.

**The page says single lines**: `text.setup.title`, or `const words = text.setup` and then `words.title`. The build takes both files apart and gives
every script the lines that it says (`web/words-apart.ts`). Something like `const { hint } = text.setup` brings the whole part along, and all words at
once, `const { setup } = text`, end the build.

## How they sound

- "Ты" and "you", short, plain. What happens, and what one can do about it. No exclamation marks, no "please", "successfully" or "oops", no
  emoji, no arrows.
- Russian is quoted «so», English “so”, and an apostrophe is ’. In English no capitals in the middle of a title or a button.
- A button says what it does: “Add to the chat”, not "OK". A mistake says what was not done and what helps, not whose fault it is.
- Numbers and names go through functions: `plural` in Russian, `count` in English, `Intl` for lists and dates. "Claude is", "Claude and
  Codex are".
- One thing has one name everywhere, the one in the [glossary](../glossary.md).

## Tests that listen

- `web/src/text/text.test.ts`: every sentence with likely values in it, nothing Russian in English, no Latin letter in a Russian word, no
  emoji, the right quotes, and what stands in one language stands in the other. The built page says all of it as it stands in the files.
- `crates/core/tests/english.rs`: `no_sentence_has_only_one_language` reads all sources. A Russian word that is only compared with, and
  never shown, goes into `APART` there.
- `apps/server/tests/english.rs` for the page and the refusals of the service.
- Tests are written with the Russian words, and the ones of a screen take them by `word` from `web/tests/mock/language.ts` when they run in
  both languages.

## Afterwards

- The tests that look for the old words: `rg -n 'OLD WORDS' web/tests crates apps`.
- `docs/glossary.md`, when a thing has got another name.
- `site/src/text.ts` and `README.md`, when they quote the button.
- What was stored stays as it was: an old chat may say «Команда» where a new one says `Command`. Whoever compares such words knows both
  (`PLAN` in `apps/server/src/news.rs`).

## An example

`git show ':/words: an icon speaks better English'`.
