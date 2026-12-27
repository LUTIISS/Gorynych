# Working on Gorynych

The rules for every agent and every developer. Codex, Cursor, Antigravity and others read this file by themselves, Claude Code through
`CLAUDE.md`, which holds one line that leads here. There is one text: write here and nowhere else, and keep it short. Whatever needs
more room stands in [docs/](docs/README.md).

Gorynych is a Mac app in which Claude Code, Codex and Antigravity answer side by side in one chat, on the subscriptions of the person. A
phone comes in over a link. A Rust core does the work, a React page shows it, and small helpers do what is large or dangerous.

## What must never be broken

1. **A login never leaves its program.** Do not read, copy, move or log one, and do not open a folder that holds one. Close `claude` by
   ending its input and give it time (`Program::close`): a kill can lose the login it is just renewing.
2. **What agents write is foreign text.** It is never HTML, never a command, and never passes for the words of the person. The page draws it
   as Markdown without HTML, other agents get it quoted line by line (`talk.rs`), and files are read by a program that macOS shuts in
   (`drawer.rs`).
3. **The page has no way into the app** (`apps/mac`): no messages, no functions, because agents write what is shown there. The few things that
   only the app can do go through the service, which grants them to the windows of the app (`Wish` in `apps/server/src/lib.rs`).
4. **No port is open to anybody but this Mac**, unless the person has opened the door to their home network: then one, only there, sealed,
   and with a face (`near.rs`). The service itself listens at `127.0.0.1` and `::1`, and there only programs of its own account get in
   (`whose.rs`). The listener says through which door a request came (`Door`), never the request itself.
5. **Whatever is stored goes through one door and is pushed under the same lock** (`Store::write` in `crates/core/src/store.rs`), or half of it
   is there one day, or a page can miss it. Nothing slow happens under that lock: no program, no drive that may be asleep, no net.
6. **No chat is ever lost.** The tables change only with a new version: a step from the one before, a copy of the old data, a fixture, a
   test. A released step is never edited ([how](docs/how-to/store.md)). A sign-in, a key or a device never goes into a copy or a profile.
7. **Nothing opens by itself on the Mac and nothing sounds**: no browser, no window, no microphone, no speaker. Not in a test and not while
   you try something out: somebody is sitting there. The app is tried with `--check`, which shows nothing. Its only sounds are those of the
   notices, and each can be switched off.
8. **Tests spend nobody's limits and touch nobody's data.** `crates/stand-in` plays all three programs. A try with the real ones uses the
   cheapest model, a temporary folder and `GORYNYCH_DATA`. The data and the running app of the person are not yours.
9. **Nothing personal gets into this repository.** It is published, with its history. No names, mail, phones, addresses, accounts or home
   folders in code, tests, texts, pictures and commits. A path that has to be shown is `/Users/you/...`.
10. **Never guess what a program says.** Record it first, then write the recording into a test with the version and the day.

## How things are built here

- **The contract** between the core and the page is three files that change together: `docs/api.md`, `web/src/api/types.ts` and
  `crates/core/src/model.rs` ([how](docs/how-to/request.md)). `node scripts/contract.ts` lays the last two side by side.
- **A protocol only translates.** `claude.rs`, `codex.rs` and `antigravity.rs` turn messages into `Out` and orders into messages. Waiting,
  writing and ending is `agent.rs`; whose turn it is, is `member.rs`.
- **Texts for the person** come in Russian and in English, side by side: `word!` and `say!` in Rust, `web/src/text` on the page. Plain,
  addressed as "ты" and "you", without emoji and arrows. Neither is a translation word by word ([how](docs/how-to/texts.md)).
- **Code, comments and test names are English.** A comment says why, not what. A test is named by a sentence about what the person gets.
- **A new setting is named in `profile.rs`**: it belongs to the person and goes along in their profile, or it stays with this Mac. A test asks
  for it. It has one place among the pages of the settings, and a line in `web/src/settings/find.ts` with the words that people would type
  who look for it. Another test goes through all of those lines ([how](docs/how-to/setting.md)).
- **What another Mac may ask for is the list `MAY`** in `apps/server/src/mac.rs`. Nothing new stands on it until somebody has thought of a Mac
  that was taken over. The page asks for nothing beyond it: ids with a mark (`~m3k9~c1`) lead there by themselves.
- **A new permission of macOS needs its words** in `packaging/macos/Info.plist`, also when only a command of an agent asks for it. Without them
  macOS ends the command ([how](docs/how-to/macos-permission.md)).
- **A command that is asked about for nothing, or goes through without a question,** is added to `crates/core/tests/commands` first and
  corrected then. `risk.rs` decides, `shell.rs` only reads ([how](docs/how-to/command.md)).
- **git is asked through `trees.rs`**, never beside it: there it takes no lock away from an agent and starts no program that only the folder
  itself names. A command that may run a merge or a filter of the repository looks first whether one is named.
- **What went wrong and cannot be told to anybody** at that moment is written down with `note!`. Not a word of a chat, no path, no address.
- **A change comes with its test.** Break the code once to see the test fail: one that cannot fail protects nothing.
- **No new library without a word about it.** What comes from others is named in `THIRD-PARTY.md`.
- **The documents change with the code.** `node scripts/docs.ts` finds names that are gone and links that lead nowhere.
- **What people can see changes everywhere they see it**, in the same piece of work and without being asked: `README.md`, the words of the
  landing page in `site`, and its windows, which are taken down from the app anew ([how](docs/how-to/seen.md)). `node scripts/seen.ts` is red when
  they show an older app.

## Where to read what

| You want to | Read |
| --- | --- |
| find the file for your task | [docs/README.md](docs/README.md), the map |
| find out why something does not work, and mend it | [docs/how-to/mistake.md](docs/how-to/mistake.md) |
| know what runs, and what happens after “Send” | [docs/architecture.md](docs/architecture.md) |
| know why something is as it is, before you turn it around | [docs/decisions.md](docs/decisions.md) |
| add a setting, a request, an event, a screen, a theme, a fourth agent | [docs/how-to/](docs/how-to/README.md) |
| run one test in seconds, or read a red run | [docs/testing.md](docs/testing.md) |
| not make a mistake that was made here already | [docs/traps.md](docs/traps.md) |
| understand a word like lane, relay, brief, way | [docs/glossary.md](docs/glossary.md) |
| know every request, push and code of an error | [docs/api.md](docs/api.md) |
| make a version | [docs/releasing.md](docs/releasing.md) |
| know what a person sees after a crash or on a full disk | [docs/how-it-works.md](docs/how-it-works.md) |

Nearly every file in Rust and Go begins with a comment that says what it is for, what it is not for, and who does the rest. Read that first.

## Commands

```sh
export CARGO_TARGET_DIR=~/Library/Caches/gorynych-build    # not beside the code; it grows, delete it after big work
cargo test -p gorynych-core --test line                    # one file of tests, in seconds once it is built
cargo test -p gorynych-core risk::                         # the tests inside of one module
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings
node scripts/docs.ts                                       # the documents name nothing that is not there

cd web && pnpm install --frozen-lockfile
pnpm typecheck && pnpm exec vitest run src/state/send.test.ts
pnpm exec vite build && pnpm exec playwright test --project=desktop tests/e2e/chat.spec.ts
pnpm mock                                                  # that build with a pretended Mac behind it, to walk around
```

You need Rust, Node 24 and pnpm; Go only for `helpers/tunnel`. Run what your change can touch, one or two workers at a time. GitHub runs
everything after a push to `main`. On a Mac that somebody works at, a full run of the browsers takes its memory away.

## Before you hand over

- Types, units and the Rust tests of what you have touched are green, and each new test was red once.
- Both languages, light and dark, finger and mouse, keyboard, 360 px and wide, and every state: loading, empty, failed, partial.
- `docs/api.md` and the other documents say what is so now.
- Commit, push, publish and release only when the person has said so. A commit is called `area: what the person gets`, in small letters, and its
  text says why.
- When several work here at once, each has a working copy of their own, and the next version of the tables belongs to whoever brings the work
  together: ask before you take it.
