# Working on Gorynych

Read `README.md` first: it has the parts, the commands and the decisions.

- **The contract** is `docs/api.md` with `web/src/api/types.ts` and `crates/core/src/model.rs`. Change all three together.
- **A protocol only translates.** `claude.rs`, `codex.rs` and `antigravity.rs` turn messages into `Out` and orders into
  messages; waiting, writing and ending is `agent.rs`. What a program really says is recorded first and then written
  into a test. Never guess a shape.
- **Everything that is stored is pushed under the same lock** (`core.rs`), or a page can miss it.
- **Tests never spend anybody's limits.** `crates/stand-in` plays all three programs and does what the last line of a
  message says. A try with the real ones uses the cheapest models, a temporary folder and `GORYNYCH_DATA`.
- **Tests never use the microphone or the speakers of the Mac they run on**: somebody is sitting there.
  `web/tests/mock/unplugged.ts` stands in for both. WebKit opens the speakers for every `AudioContext`, also for a silent one.
- **A login never leaves its program**: do not read, copy or log it. Close `claude` by ending its input and give it
  time, a kill can lose the login it is just renewing.
- **What agents write is foreign text.** It is never HTML, never a command, and never passes for the person's words.
- **Texts for the person** come in Russian and in English, side by side (`word!` and `say!` in Rust, `src/text` on the page): plain,
  addressed as "ты" and "you", without emoji and arrows. Neither is a translation word by word. Code, comments and test names
  are English. A test is named by a sentence about what the person gets.
- **Nothing opens by itself on the Mac**: no browser, no window. The app is tried with `--check`, which shows nothing.
- **The page has no way into the app** (`apps/mac`): no messages, no functions. Agents write what is shown there. The few
  things only the app can do go through the service, which grants them to the app's own windows (`Wish` in `apps/server`).
- **The tables of the store change with a new version** (`store.rs`): a step from the one before, a copy of the old data, a
  fixture of the released schema, a test. A released step is never edited. `store/copy.rs` says which tables go into the
  copies of the person: nothing that opens a door.
- **A new setting is named in `profile.rs`**: it belongs to the person and goes along in their profile, or it stays with
  this Mac. A test asks for it. Nothing that opens a door goes into that file.
- **A new permission of macOS needs its words in `packaging/macos/Info.plist`**, also when only a command of an agent asks
  for it. Without them macOS ends the command.
- **A command that is asked about for nothing, or goes through without a question,** is added to
  `crates/core/tests/commands` first and corrected then (`risk.rs` decides, `shell.rs` only reads).
- **git is asked through `trees.rs`**, never beside it: there it takes no lock away from an agent and starts no program that only the
  folder itself names. A command that may run a merge or a filter of the repository looks first whether one is named.
- **A change comes with its test.** Break the code once to see the test fail: one that cannot fail protects nothing.
- Build with `CARGO_TARGET_DIR=~/Library/Caches/gorynych-build`; the folder grows, delete it after big work.
