# The map

For whoever opens this repository for the first time. The rules stand in [AGENTS.md](../AGENTS.md). Here stands where everything is.

## The documents

| | |
| --- | --- |
| [architecture.md](architecture.md) | What runs, who starts whom, and the way of a message from "Send" to the screen |
| [api.md](api.md) | The contract between the core and the page: every request, every push, every code of an error |
| [how-it-works.md](how-it-works.md) | The same app for whoever uses it: what lies where, and what happens after a crash |

## The folders

| Where | What | Language |
| --- | --- | --- |
| `crates/core` | Everything that is known and decided: chats, members, the three programs, the store, risk, files, git, GitHub, speech | Rust |
| `apps/server` | The service: requests, the live stream, the guard, news for a phone, the way from outside. The page is built into it | Rust, axum |
| `apps/mac` | The app: the service in its own process, windows, Dock, menu bar, notices, updates | Rust, tao and wry |
| `web` | The page. The window of the app, a browser and a phone show the same one | TypeScript, React 19 |
| `crates/draw` | `gorynych-draw` and `gorynych-lay`: read and draw foreign files, shut in by macOS | Rust |
| `helpers/tunnel` | `gorynych-tunnel`: keeps the public address for a phone | Go |
| `helpers/ear` | `gorynych-ear`: turns speech into text | C++, whisper.cpp |
| `crates/stand-in` | One program that plays `claude`, `codex`, `agy`, `gh` and our helpers in tests | Rust |
| `packaging` | The bundle, the signature, the icons, the words of macOS for permissions | zsh, Node |
| `scripts` | The service without a window, and the test of these documents | sh, Node |
| `site` | The page at gorynych.dev. It borrows `web/src` and its pretended Mac for the pictures of the app | TypeScript without a framework |

## You want to change something

A name without a folder lies in `crates/core/src`. `--test line` is `cargo test -p gorynych-core --test line`, and a `.spec.ts` lies in
`web/tests/e2e`. Besides the files here nearly every change touches
`docs/api.md`, `web/src/api/types.ts`, `web/src/api/calls.ts` and `web/src/text`.

| You want to change | Core and service | Page | Test with |
| --- | --- | --- | --- |
| how a program is started, spoken to or stopped | `program.rs`, `agent.rs`, `claude.rs`, `codex.rs`, `antigravity.rs`, `provider.rs` | | the tests in those files, `--test chats`, `--test trouble` |
| what a member does next, and in which order | `member.rs`, `line.rs`, `core.rs` | `web/src/waiting` | `--test line`, `waiting.spec.ts` |
| what an agent is told besides the message | `talk.rs`, `roles.rs`, `context.rs`, `bounds.rs`, `words_for` in `core.rs` | | `--test together`, `--test context`, `--test bounds` |
| what an agent may do without asking | `risk.rs`, `risk/acts.rs`, `shell.rs`, `bounds.rs`, `gate.rs` | `web/src/bounds`, `web/src/lib/modes.ts` | `risk::`, `gate::`, `crates/core/tests/commands`, `--test bounds`, `--test real_bounds` by hand, `bounds.spec.ts` |
| how a chat looks | `model.rs` (`Body`) | `web/src/thread` | `rounds.test.ts`, `chat.spec.ts`, `scroll.spec.ts` |
| what an action is called, and what lies under its line | `tools.rs` | `action.ts`, `actions.tsx` in `web/src/thread` | the tests in `tools.rs`, `action.test.ts`, `chat.spec.ts` |
| the field of the message, files in it, `/` | `files.rs`, `skills.rs` | `composer.tsx`, `web/src/files`, `web/src/slash` | `files.spec.ts`, `slash.spec.ts` |
| drafts, and what waits for the connection | `begun.rs` | `web/src/begun`, `keeper.ts`, `send.ts` | `--test begun`, `drafts.spec.ts` |
| going back, versions, branches | `ways.rs` | `web/src/messages` | `--test ways`, `messages.spec.ts` |
| one who checks the others, parts, the clock | `relay.rs`, `roles.rs`, `repeats.rs` | `web/src/together`, `web/src/clock` | `--test together`, `roles.spec.ts`, `clock.spec.ts` |
| what goes on after a crash or an update | `ends.rs`, `recover` in `core.rs` | `web/src/thread/again.tsx` | `--test again` |
| the tables | `store.rs`, `store/copy.rs` | | the tests in `store.rs`, `--test copies` |
| subscriptions, signing in, limits | `accounts.rs`, `login.rs`, `checks.rs` | `accounts.tsx`, `web/src/limits` | `--test accounts`, `accounts.spec.ts` |
| conversations from a terminal | `sessions.rs`, `transcript.rs`, `elsewhere.rs`, `bring.rs`, `unanswered.rs` | `web/src/sessions` | `--test sessions`, `--test elsewhere`, `--test bring` |
| files that a chat speaks of | `names.rs`, `papers.rs`, `ground.rs`, `made.rs`, `drawer.rs`, `office.rs`, `crates/draw` | `web/src/papers` | `--test papers`, `cargo test -p gorynych-draw`, `papers.spec.ts` |
| the tree of files, working copies, what has changed | `folder.rs`, `trees.rs`, `worktrees.rs`, `changes.rs` | `web/src/tree`, `web/src/worktrees` | `--test folder`, `--test worktrees`, `--test changes` |
| moving chats, sorting them into projects | `moving.rs`, `sorting.rs` | `web/src/sorting` | `--test moving`, `--test sorting` |
| tasks and boards of GitHub | `github.rs`, `tasks.rs`, `boards.rs`, `reading.rs` | `web/src/board`, `web/src/task` | `--test tasks`, `--test boards`, `--test reading`, `team.spec.ts` |
| overviews of a chat and of a project | `brief.rs`, `digest.rs`, `traces.rs`, `here.rs`, `notes.rs` | `web/src/overview` | `--test briefs`, `--test overview`, `overview.spec.ts` |
| quick replies | `habits.rs`, `replies.rs` | `web/src/bubbles` | `--test replies`, `bubbles.spec.ts` |
| the library of skills | `library.rs` | `web/src/library` | `--test library`, `library.spec.ts` |
| speech | `voice.rs`, `speaking.rs`, `dictation.rs`, `ear.rs`, `small.rs`, `helpers/ear` | `web/src/voice` | `--test voice`, `voice.spec.ts` |
| copies, the profile, chats as files | `copies.rs`, `store/copy.rs`, `profile.rs`, `export.rs` | `web/src/copies`, `web/src/profile` | `--test copies`, `--test profile` |
| the search | `search.rs`, `find` in `store.rs` | `web/src/search`, `find-bar.tsx` | `search.spec.ts` |
| who may come in, and the way from outside | `guard.rs`, `face.rs`, `outside.rs` in `apps/server/src`; `helpers/tunnel` | `web/src/face`, `web/src/way`, `web/src/outside` | `cargo test -p gorynych`, `go test ./...`, `pnpm whole` |
| news on a phone and in the corner of the screen | `news.rs`, `push.rs` in `apps/server/src`; `apps/mac/src/notices.rs` | `web/src/news`, `web/public/sw.js` | `cargo test -p gorynych --test push`, `news.spec.ts` |
| the connection, and what the page keeps | `stream.rs` in `apps/server/src`, `subscribe` in `core.rs` | `connection.ts`, `reduce.ts`, `history.ts` in `web/src/state` | the units beside them, `connection.spec.ts` |
| windows, menus, the Dock | `apps/mac/src` | `web/src/lib/windows.ts` | `cargo test -p gorynych-mac`, `--check` |
| updates of the app | `apps/mac/src/update.rs` | `web/src/state/update.ts` | the tests in `update.rs` |
| the look: colours, sizes, companions, the wardrobe | `apps/mac/src/dock.rs` | `web/src/index.css`, `web/src/themes`, `web/src/companion`, `web/src/wardrobe` | `themes.test.ts`, `look.spec.ts`, `companion.spec.ts` |
| a setting, its page, and how it is found | `OF_THE_PERSON` in `profile.rs` | `web/src/settings`: `map.ts` has the sections, `pages.tsx` what stands on each, `find.ts` the words | `find.test.ts`, `settings.spec.ts` |
| the chronicle | `chronicle.rs` | `web/src/chronicle` | `--test chronicle`, `chronicle.spec.ts` |
| what is written down when something breaks | `log.rs`, `apps/server/src/journal.rs` | `web/src/state/trouble.ts`, `web/src/components/broken.tsx` | `cargo test -p gorynych --test log`, `broken.spec.ts` |
| how Gorynych itself is, and the page for when the page does not open | `health.rs`, `processes.rs`, `room.rs`, `apps/server/src/plain.rs` | `web/src/health` | `--test health`, the tests in `plain.rs`, `health.spec.ts` |
| the landing page | | `site/src`, `site/scenes` | `pnpm test` in `site` |

## You want to see it

```sh
cd web && pnpm exec vite build && pnpm mock     # the page with a pretended Mac. It prints a link; `pnpm mock en` is in English
pnpm exec vite build --watch                    # in web, beside it: what you change is there when you load the page anew

scripts/build.sh                                # dist/gorynych, the real service without a window
GORYNYCH_DATA=$(mktemp -d) dist/gorynych serve  # with data of its own, at http://gorynych.localhost:8800
GORYNYCH_DATA=... dist/gorynych link            # with the same folder: a link that connects one browser
```

`pnpm dev` shows the page, but both the service and the pretended Mac refuse every change from there (`foreign_page`): Vite puts its own
name into `Host` and not into `Origin`.

| Variable | What for |
| --- | --- |
| `GORYNYCH_DATA` | Another folder for the data. Copies and the log go there too |
| `GORYNYCH_PORT` | Another port than 8800 |
| `GORYNYCH_LANGUAGE` | `ru` or `en` instead of the language of the Mac |
| `GORYNYCH_PROGRAMS` | The folder that all programs come from. Tests put the stand-ins there |
| `GORYNYCH_UPDATES`, `GORYNYCH_RELEASES` | Another shelf and other releases to look for a newer app |
| `GORYNYCH_TEST_PORT` | Two copies of the page can be tested at once, each from ports of its own |

## Writing here

Plain English, short sentences, no emoji, nothing personal. A file has at most 250 lines: the reader has ten minutes. The reason for one
place in the code belongs into a comment there, and only what spans several places belongs here. A commit is named by its first line and
never by its number, because the public history is written anew from the private one and has other numbers.
