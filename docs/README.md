# The map

For whoever opens this repository for the first time. The rules stand in [AGENTS.md](../AGENTS.md). Here stands where everything is.

## The documents

| | |
| --- | --- |
| [architecture.md](architecture.md) | What runs, who starts whom, and the way of a message from “Send” to the screen |
| [decisions.md](decisions.md) | What was decided and why, and what one could do instead and should not |
| [how-to/](how-to/README.md) | The changes that come most often, each as a list of places to touch |
| [testing.md](testing.md) | The pretended programs, which tests there are, how to run one, how to read a red run |
| [traps.md](traps.md) | Mistakes that were really made here, and how they were found |
| [glossary.md](glossary.md) | The words of the code, and what a person sees for them in both languages |
| [api.md](api.md) | The contract between the core and the page: every request, every push, every code of an error |
| [how-it-works.md](how-it-works.md) | The same app for whoever uses it: what lies where, and what happens after a crash |
| [platforms.md](platforms.md) | Where it runs and where not yet, what it is made of, what it talks to, which services it goes together with |
| [releasing.md](releasing.md) | Number, build, signature, checks, updates, GitHub |

## The folders

| Where | What | Language |
| --- | --- | --- |
| `crates/core` | Everything that is known and decided: chats, members, the three programs, the store, risk, files, git, GitHub, speech | Rust |
| `apps/server` | The service: requests, the live stream, the guard, news for a phone, the way from outside. The page is built into it | Rust, axum |
| `apps/mac` | The app: the service in its own process, windows, Dock, menu bar, notices, updates | Rust, tao and wry |
| `web` | The page. The window of the app, a browser and a phone show the same one | TypeScript, React 19 |
| `crates/draw` | `gorynych-draw` and `gorynych-lay`: read and draw foreign files, shut in by macOS | Rust |
| `crates/stay` | `gorynych-stay`: opens the app again when it has crashed | Rust |
| `helpers/tunnel` | `gorynych-tunnel`: keeps the public address for a phone | Go |
| `helpers/ear` | `gorynych-ear`: turns speech into text | C++, whisper.cpp |
| `crates/stand-in` | One program that plays `claude`, `codex`, `agy`, `gh` and our helpers in tests | Rust |
| `packaging` | The bundle, the signature, the icons, the sounds, the words of macOS for permissions | zsh, Node |
| `scripts` | The service without a window, the test of these documents, the film on a real desktop (`scripts/desktop`), and the trial of the lock with a real firewall (`scripts/lock`) | sh, Node, Python, Swift |
| `site` | The page at gorynych.dev. It borrows `web/src` and its pretended Mac for the pictures of the app | TypeScript without a framework |

## You want to change something

A `.rs` without a folder lies in `crates/core/src`, a `.ts` or `.tsx` somewhere in `web/src`. `--test line` is
`cargo test -p gorynych-core --test line`, and a `.spec.ts` lies in `web/tests/e2e`. How to run each of them stands in
[testing.md](testing.md). Besides the files here nearly every change touches `docs/api.md`, `web/src/api/types.ts`, `web/src/api/calls.ts`
and `web/src/text`.

| You want to change | Core and service | Page | Test with |
| --- | --- | --- | --- |
| how a program is started, spoken to or stopped | `program.rs`, `agent.rs`, `claude.rs`, `codex.rs`, `antigravity.rs`, `provider.rs` | | the tests in those files, `--test chats`, `--test trouble` |
| what a member does next, and in which order | `member.rs`, `line.rs`, `core.rs` | `web/src/waiting` | `--test line`, `waiting.spec.ts` |
| what an agent is told besides the message | `talk.rs`, `roles.rs`, `context.rs`, `bounds.rs`, `words_for` in `core.rs` | | `--test together`, `--test context`, `--test bounds` |
| what an agent may do without asking, what is refused, and for how long a yes holds | `risk.rs`, `risk/acts.rs`, `risk/out.rs`, `orders.rs`, `shell.rs`, `bounds.rs`, `gate.rs` | `web/src/bounds`, `web/src/lib/modes.ts` | `risk::`, `gate::`, `crates/core/tests/commands`, `--test bounds`, `--test real_bounds` by hand, `bounds.spec.ts` |
| what a folder brings that runs by itself, and the question about it | `trust.rs`, `trust/brings.rs`, `strange.rs` in `crates/stand-in/src` | `web/src/trust` | `trust::`, `--test trust`, `brought.test.ts`, `trust.spec.ts` |
| how a chat looks, and that it follows its end | `model.rs` (`Body`) | `web/src/thread`, `web/src/heads` | `rounds.test.ts`, `follow.test.ts`, `odd-chats.test.ts`, `chat.spec.ts`, `scroll.spec.ts` |
| what an action is called, and what lies under its line | `tools.rs` | `action.ts`, `actions.tsx` in `web/src/thread` | the tests in `tools.rs`, `action.test.ts`, `chat.spec.ts` |
| the field of the message, files in it, `/` | `files.rs`, `skills.rs` | `composer.tsx`, `web/src/files`, `web/src/slash` | `--test files`, `files.spec.ts`, `slash.spec.ts` |
| drafts, and what waits for the connection | `begun.rs` | `web/src/begun`, `keeper.ts`, `send.ts` | `--test begun`, `drafts.spec.ts` |
| going back, versions, branches | `ways.rs` | `web/src/messages` | `--test ways`, `messages.spec.ts` |
| files that go back with a message or alone, and whose a change is | `before.rs`, `crates/core/src/before` | `web/src/before` | `before::`, `--test before`, `before.test.ts`, `before.spec.ts` |
| one who checks the others, roles and who writes them, the schedule | `relay.rs`, `roles.rs`, `casting.rs`, `repeats.rs` | `web/src/together`, `web/src/clock` | `--test together`, `--test casting`, `roles.spec.ts`, `clock.spec.ts` |
| what goes on after a crash, a stop or an update | `ends.rs`, `recover` in `core.rs` | `web/src/thread/again.tsx` | `--test again` |
| the tables, and everything that is written into them | `store.rs`, `crates/core/src/store` | | the tests in `store.rs`, `--test copies` |
| the way in through the network at home, and how a device learns to believe this Mac | `near.rs`, `believe.rs` in `apps/server/src`, `helpers/tunnel/near` | `web/src/near` | `go test ./near`, `--test near`, `near.spec.ts` |
| subscriptions, signing in, limits | `accounts.rs`, `login.rs`, `checks.rs` | `accounts.tsx`, `web/src/limits` | `--test accounts`, `accounts.spec.ts` |
| folders with calls, plans and notes | `context.rs`, `notes.rs` | `web/src/context` | `--test context`, `context.spec.ts` |
| the lists of chats, and many of them at once | `store/chats.rs`, `tidy` in `core.rs` | `sidebar.tsx`, `web/src/screens/chats.tsx`, `web/src/choosing` | `sidebar.spec.ts`, `all-chats.spec.ts`, `choosing.spec.ts` |
| conversations from a terminal | `sessions.rs`, `transcript.rs`, `elsewhere.rs`, `bring.rs`, `unanswered.rs` | `web/src/sessions` | `--test sessions`, `--test elsewhere`, `--test bring`, `--test edges`, `sessions.spec.ts` |
| files that a chat speaks of | `names.rs`, `papers.rs`, `ground.rs`, `made.rs`, `drawer.rs`, `office.rs`, `crates/draw` | `web/src/papers` | `--test papers`, `cargo test -p gorynych-draw`, `papers.spec.ts` |
| the tree of files, working copies, what has changed | `folder.rs`, `trees.rs`, `worktrees.rs`, `changes.rs` | `web/src/tree`, `web/src/worktrees` | `--test folder`, `--test worktrees`, `--test changes` |
| choosing a folder of the Mac | `apps/server/src/folders.rs`, `apps/mac/src/panel.rs` | `web/src/folders` | `folders.spec.ts` |
| moving chats, sorting them into projects | `moving.rs`, `sorting.rs` | `web/src/sorting` | `--test moving`, `--test sorting` |
| tasks and boards of GitHub | `github.rs`, `tasks.rs`, `boards.rs`, `reading.rs` | `web/src/board`, `web/src/task` | `--test tasks`, `--test boards`, `--test reading`, `team.spec.ts` |
| a new chat, and one about a task | `Core::new_chat` in `core.rs` | `web/src/screens/new-chat.tsx`, `new-chat-place.tsx`, `web/src/task/where.ts` | `new-chat.spec.ts`, `new-chat-task.spec.ts` |
| overviews of a chat and of a project | `brief.rs`, `digest.rs`, `traces.rs`, `here.rs`, `notes.rs` | `web/src/overview` | `--test briefs`, `--test overview`, `overview.spec.ts` |
| what was done on GitHub, day by day | `days.rs`, `days` in `github.rs` | `web/src/profile/github-days.tsx`, `calendar.ts` | `--test tasks`, `profile.spec.ts` |
| the history of a project, with branches | `history.rs`, `traces.rs` | `web/src/history` | `--test history`, `history.spec.ts` |
| the page of a project | `digest.rs`, `tasks.rs`, `trees.rs` | `web/src/project` | `project.spec.ts` |
| quick replies | `habits.rs`, `replies.rs` | `web/src/bubbles` | `--test replies`, `bubbles.spec.ts` |
| the library of skills | `library.rs` | `web/src/library` | `--test library`, `library.spec.ts` |
| speech | `voice.rs`, `speaking.rs`, `dictation.rs`, `ear.rs`, `small.rs`, `helpers/ear` | `web/src/voice` | `--test voice`, `voice.spec.ts` |
| copies, the profile, chats as files | `copies.rs`, `store/copy.rs`, `profile.rs`, `export.rs` | `web/src/copies`, `web/src/profile` | `--test copies`, `--test profile` |
| the search | `search.rs`, `find` in `store/chats.rs` | `web/src/search`, `find-bar.tsx` | `search.spec.ts` |
| who may come in, and the way from outside | `guard.rs`, `whose.rs`, `face.rs`, `outside.rs` in `apps/server/src`; `helpers/tunnel` | `web/src/face`, `web/src/way`, `web/src/outside` | `cargo test -p gorynych`, `go test ./...`, `pnpm whole` |
| the password, the codes, guests, and a word about whoever comes in | `entrance.rs`, `book.rs`, `knocks.rs`, `password.rs`, `visits.rs` in `apps/server/src`; `apps/mac/src/owner.rs` | `web/src/entrance` | `cargo test -p gorynych --test entrance`, `entrance.spec.ts` |
| news on a phone and in the corner of the screen, and what they sound like | `news.rs`, `push.rs`, `sent.rs`, `somebody.rs` in `apps/server/src`; `apps/mac/src/notices.rs`; `packaging/sounds` | `web/src/news`, `web/public/sw.js` | `cargo test -p gorynych --test push`, `news.spec.ts`, `sounds.spec.ts` |
| chats of another Mac, and what a pasted link means | `mac.rs`, `there.rs`, `way.rs`, `marks.rs` in `apps/server/src` | `web/src/macs`, `web/src/pasted` | `cargo test -p gorynych --test macs`, `macs.spec.ts`, `pasted.spec.ts` |
| the connection, and what the page keeps | `stream.rs` in `apps/server/src`, `subscribe` in `core.rs` | `connection.ts`, `reduce.ts`, `history.ts` in `web/src/state` | the units beside them, `connection.spec.ts`, `far-up.spec.ts` |
| the companion on the desktop, what he says, and what one may allow there | `apps/mac/src/companion`; `companion.rs`, `news.rs` in `apps/server/src`; `is_light` in `risk.rs` | `web/src/slate`, `web/src/companion/flat.ts`, `web/src/wardrobe/where-he-stands.tsx` | `cargo test -p gorynych-mac companion`, `cargo test -p gorynych companion`, `flat.test.ts`, `slate.spec.ts`, `companion.spec.ts` |
| windows, menus, the Dock | `apps/mac/src` | `web/src/lib/windows.ts` | `cargo test -p gorynych-mac`, `--check` |
| the keys of the keyboard | `apps/mac/src/menus.rs` | `web/src/lib/keys.ts`, `web/src/state/shortcuts.ts` | `keys.spec.ts` |
| the two languages | `language.rs` | `web/src/text`, `web/words-apart.ts`, `web/src/lib/language.ts` | `--test english`, `text.test.ts`, `language.spec.ts` |
| the first day, and the present for the New Year | | `web/src/meeting`, `web/src/present` | `meeting.spec.ts`, `present.spec.ts` |
| what keeps the Mac awake | `awake.rs`, `apps/server/src/power.rs` | | by hand: `pmset -g assertions` |
| updates of the app | `apps/mac/src/update.rs` | `web/src/state/update.ts` | the tests in `update.rs` |
| the look: colours, sizes, companions, the wardrobe | `apps/mac/src/dock.rs` | `web/src/index.css`, `web/src/themes`, `web/src/companion`, `web/src/wardrobe` | `themes.test.ts`, `look.spec.ts`, `companion.spec.ts` |
| which model works, and how hard it thinks | `mind.rs`; `checks.rs` asks the programs what there is; `think` and `works_with` in the three protocols | `web/src/mind`, `web/src/state/minds.ts` | `--test minds`, `mind::`, `mind.test.ts`, `minds.spec.ts` |
| a setting, its page, and how it is found | `set` in `core.rs`, `OF_THE_PERSON` in `profile.rs` | `web/src/state/settings.ts`, `web/src/settings`: `map.ts` has the sections, `pages.tsx` what stands on each, `find.ts` the words | `find.test.ts`, `settings.spec.ts` |
| the chronicle, and what comes with a deed to wear | `chronicle.rs` | `web/src/chronicle`, `web/src/wardrobe` | `--test chronicle`, `chronicle.spec.ts`, `wardrobe.spec.ts`, `rewards.test.ts` |
| what is written down when something breaks | `log.rs`, `apps/server/src/journal.rs` | `web/src/state/trouble.ts`, `web/src/components/broken.tsx` | `cargo test -p gorynych --test log`, `broken.spec.ts` |
| what every version has brought | | `web/src/fresh`, and `scripts/changelog.ts` | `fresh.spec.ts`, `since.test.ts` |
| what is known of a fall of the app itself, and how it comes back | `falls.rs`, `fallen.rs`, `crates/stay`, `apps/mac/src/beside.rs` | `web/src/falls` | `--test falls`, `cargo test -p gorynych-stay`, `falls.spec.ts` |
| how Gorynych itself is, and the page for when the page does not open | `health.rs`, `processes.rs`, `room.rs`, `apps/server/src/plain.rs` | `web/src/health` | `--test health`, the tests in `plain.rs`, `health.spec.ts` |
| the kill switch: the pause of all agents, and the VPN that presses it | `cut.rs`, `tunnel.rs`, `apps/mac/src/menus.rs` | `web/src/net` | `--test cut`, the tests in `tunnel.rs`, `net.spec.ts` |
| the lock: past the VPN nobody on this Mac gets to Anthropic and OpenAI, or anywhere | `lock.rs`, `lock.sh` | `web/src/net` | `--test cut`, and `scripts/lock/try.sh` on a Mac of GitHub |
| what runs for a project: servers and containers | `servers.rs`, `containers.rs`, `left.rs`, `processes.rs` | `web/src/servers`, `web/src/thread/left-running.tsx` | `--test servers`, `servers.spec.ts`, `left.spec.ts` |
| a site of this Mac on a phone | `sites.rs`, `passing.rs` in `apps/server/src`; `places_of_site` in `servers.rs`; `helpers/tunnel/sites.go` | `web/src/servers/site.ts` | `cargo test -p gorynych --test sites`, `site.spec.ts`, `outside.spec.ts` of `pnpm whole` |
| the landing page | | `site/src`, `site/scenes` | `pnpm test` in `site` |

## You want to see it

```sh
cd web && pnpm exec vite build && pnpm mock     # the page with a pretended Mac. It prints a link; `pnpm mock en` is in English
scripts/build.sh                                # dist/gorynych, the real service without a window
GORYNYCH_DATA=/tmp/try dist/gorynych serve      # with data of its own. It prints its address
GORYNYCH_DATA=/tmp/try dist/gorynych link       # a link that connects one browser, once
```

To see what you write at once, put `pnpm dev` in front of one of them: `PORT=5291 pnpm mock` and
`GORYNYCH_CORE=http://localhost:5291 pnpm dev`, or with the address that the real service prints (by its name, a number is refused). Then open the
link at `http://localhost:5290/connect#CODE`, with the code out of the link.

| Variable | What for |
| --- | --- |
| `GORYNYCH_DATA` | Another folder for the data. Copies and the log go there too |
| `GORYNYCH_PORT` | Another port than 8800 for `gorynych serve`. The app takes any free one when 8800 is taken |
| `GORYNYCH_LANGUAGE` | `ru` or `en` instead of the language of the Mac |
| `GORYNYCH_PROGRAMS` | The folder that all programs come from. Tests put the stand-ins there |
| `GORYNYCH_REAL`, `GORYNYCH_REAL_ONLY` | For the tests that start the real programs, see [testing.md](testing.md) |
| `GORYNYCH_UPDATES`, `GORYNYCH_RELEASES` | Another shelf and other releases to look for a newer app |
| `GORYNYCH_SIGNING`, `GORYNYCH_REPLACES` | For the build, see [releasing.md](releasing.md) |
| `GORYNYCH_PICTURES` | Where a test by hand puts pictures of the companion on the desktop, see [how-to/companion.md](how-to/companion.md) |
| `GORYNYCH_TEST_PORT` | Two copies of the page can be tested at once, each from ports of its own |

## Writing here

Plain English, short sentences, no emoji, nothing personal. A file has at most 250 lines, because the reader has ten minutes; only `api.md`
is longer, one looks things up there. The reason for one place in the code belongs into a comment there, and only what spans several places
belongs here. Write into the text what somebody had to search for, and take out what is not so any more.

`node scripts/docs.ts` reads all documents and says what is not there any more. It knows names and not whether a sentence is true, so it
wants names to be written like this:

- `like this`: a file, a function, a setting, a command, a request. It has to be there. One that is made up is written in capitals: `NAME`.
- “like this” or «так»: what a person reads in the app, letter by letter. Anything else is quoted with "straight" marks.
- A commit by its first line, `git show ':/words: an icon speaks'`, never by its number: the public history has other numbers.

It runs with the units of the page (`web/src/docs.test.ts`), so a change that takes a name away is red until the documents know it, and
alone after a change of nothing but documents (`.github/workflows/docs.yml`).
