# Testing

Nothing inside of the app is replaced for a test. What is pretended stands outside of it: a program that plays `claude`, `codex` and `agy`
for the core, and a Mac that is played for the page. So starting, dying, waiting and coming back are tested as they happen, and no test
costs a limit.

## Which tests there are

| What | Where | Run it | It is for |
| --- | --- | --- | --- |
| Units of the core | beside the code, in the same file | `cargo test -p gorynych-core risk::` | protocols, commands, names of files, everything that is a rule |
| The core | `crates/core/tests` | `cargo test -p gorynych-core --test line` | what a person gets, with programs over real pipes and real git |
| The service | `apps/server/tests` | `cargo test -p gorynych --test service` | what a browser, a phone and a stranger get, without a port |
| The app | in `apps/mac/src` | `cargo test -p gorynych-mac dock::` | windows, updates, notices, without showing one |
| Foreign files | `crates/draw` | `cargo test -p gorynych-draw` | broken and hostile files, what the locked program can reach |
| The way from outside | `helpers/tunnel` | `cd helpers/tunnel && go test ./...` | relays, guests, silence, with a small Tailscale on this computer |
| Units of the page | `web/src`, beside the code | `cd web && pnpm exec vitest run src/state` | order, numbers, words, contrast; what can be said without a browser |
| Screens | `web/tests/e2e` | `cd web && pnpm exec playwright test --project=desktop tests/e2e/chat.spec.ts` | what is seen and pressed, with a pretended Mac |
| The whole | `web/tests/whole` | `cd web && pnpm whole` | the page with the real service and the stand-ins: both halves mean the same |
| The landing page | `site/tests` | `cd site && pnpm test` | widths, jokes, light and dark |
| The contract | `scripts/contract.ts` | `node scripts/contract.ts` | shapes that are not the same in Rust and in `types.ts` |
| These documents | `scripts/docs.ts` | `node scripts/docs.ts` | names and links that are gone |

The page has to be built before the screens are tested: `pnpm exec vite build`. The Rust tests do not need it: a service that was built
without one says so in its place. `desktop` is the Chrome of this Mac, `iphone` is WebKit in the shape of an iPhone
(`pnpm exec playwright install webkit` once).

**One test in seconds:** a word of its name behind everything: `cargo test -p gorynych-core --test line stop`,
`pnpm exec vitest run src/lib -t "NAME"`, `pnpm exec playwright test --project=iphone tests/e2e/chat.spec.ts -g "NAME"`,
`go test -run NAME ./...`. The walk through all screens goes in six pieces, each with a page of its own, because WebKit gives back nothing of a
page that it has shown. It takes one place alone with `WALK="the settings"`.

**What nobody has thought of** is done by chance: `web/tests/whole/random.spec.ts` begins chats, says things into running work, goes back to
another version, stops, answers and takes the power away, and a page that only listens (`mirror.ts`) has to hold what a new one would get.
Four ways are walked each time. Others with `RANDOM_SEED=7 RANDOM_STEPS=80 pnpm whole random`, which walks the same way again and again. If you
add something that a person can do to a chat, add it to the steps.

## The programs that pretend

`gorynych_stand_in::install()` builds `crates/stand-in` once, lays it into a temporary folder under all the names, and points
`GORYNYCH_PROGRAMS` there. It speaks the real protocols as they were recorded. git is the real one, and so is the program that draws files.
In `crates/core/tests/common/mod.rs` a `Desk` has a core with data, a project and everything that is pushed:

```rust
let mut desk = Desk::new().await;
let chat = desk.chat(&["claude/own", "codex/own"]);
desk.say(&chat, "медленно 20");                        // twenty pieces, one every 50 ms
let (ask, _) = desk.ask().await;                       // waits for a push, never for a time
desk.restart();                                        // the core dies without a word, and another one takes over
```

What one subject needs beside that stands at the top of its file of tests, like `set` and `refused` in `crates/core/tests/bounds.rs`. Begin
with a copy of the nearest test.

**It does what the last line of a message says**, in Russian: `работай 20`, `команда`, `выполни: git push`, `пиши: PATH TEXT`, `вопрос`, `план`,
`упади`, `лимит кончился`, `глухо`, `упрямо`. The whole list stands at the top of `crates/stand-in/src/main.rs`. Files in its folder give
more orders: `refuse`, `slow`, `deaf`, `starts`. If you need another behaviour, teach it there, as the real program does it.

`gh` is played too: its GitHub is a file (`crates/stand-in/src/github.rs`). The one that plays Whisper understands numbers in a sound
(`crates/stand-in/src/sound.rs`).

**With the real ones** four files run every Monday on GitHub, with the newest `claude` and `codex` that there are, and by hand after a change in
how a program is spoken to: `cargo test -p gorynych-core --test real -- --ignored`, `--test real_line`, `--test real_bounds` and
`--test real_minds`, each test alone.
They have a home of their own and talk to a small server that plays the model, so there is no login and no limit in them. `GORYNYCH_REAL` names a
folder with others than those of this Mac, and `GORYNYCH_REAL_ONLY` one of the two.

## The Mac that pretends

`MockCore` in `web/tests/mock/core.ts` answers every request and pushes. Four of them run at once at most, on ports from 5290.
`GORYNYCH_TEST_PORT` moves them when somebody else is testing on this Mac.

```ts
test("a message whose answer was lost is said once", async ({ page, core }) => {
  core.onTurn = (member) => member.write("…");                             // what a member does with a message
  core.failures.push({ request: "POST /api/chats/safari/messages", how: "lose" });   // or "drop", or "refuse" with a problem
  const go = core.hold("GET /api/chats");                                  // a Mac that is slow to answer, until go()
  await page.goto(`${core.url}/chat/safari`);
  // …
  expect(core.sent("POST /api/chats/safari/messages")).toHaveLength(2);     // what the page has asked
});
```

- `complaints` is always on: a mistake or a warning in the console of the browser fails the test.
- `test.use({ language: "en" })` has the Mac and the browser in English. The words come from `word` in `web/tests/mock/language.ts`.
- `web/tests/e2e/checks.ts` measures: what goes past the edge, what is too small for a finger, words that are cut, Russian in an English
  page, axe.
- A wait is a wait for something: `expect(…).toBeVisible()`, `core.sent`. A fixed pause is only right where one shows that nothing comes.

## What a test must never do

| Never | How it is kept |
| --- | --- |
| Spend a limit or touch a login | The stand-ins, and `HOME` and `GORYNYCH_DATA` of their own |
| Touch the data of the person | Every test has a temporary folder. By hand: `GORYNYCH_DATA` |
| Make a sound or listen | `web/tests/mock/unplugged.ts`, and Chrome with a file for a microphone. WebKit opens the speakers with every `AudioContext`, so no page gets a real one. Whoever wants to hear a sound asks the person before |
| Show a window or a browser | Headless, and `--check` for the app |
| Go into the net | No real address. Where the code would look for a newer app, give `GORYNYCH_RELEASES` a server of your own |
| Leave something running | `Desk` ends with its core. What you have started by hand you also end |

## How much of it here

One or two workers at a time. `pnpm e2e` on a Mac that somebody works at is a bad idea: the WebKit of Playwright gives no memory back, about
100 MB for every page that is opened anew, and one worker grows to several gigabytes. Run the files that your change can touch, and let
GitHub run all. A build in the usual class makes a VPN on the same Mac slow: `taskpolicy -c utility cargo test …`.

## On GitHub

`.github/workflows/tests.yml` runs after every push to `main` and for every pull request: `core` on Linux, `tunnel`, `page` (types, units, the
whole), `screens` in both browsers, and `walks`, which go through every screen in every look. **All tests** at the end is the one answer for all
of them, and a pull request has to show it. The machines of the screens have no graphics card, so they get four times as long and one more
try. What passes only then is called flaky, and is worth a look: often two things could happen in either order, and one of them was wrong. A
change of nothing but documents runs only `.github/workflows/docs.yml`.

`.github/workflows/mac.yml` compiles the app, tests everything that exists only on a Mac, and builds the app as for a release, without our
signature: `gh run download NUMBER --name Gorynych-macOS-unsigned`. When GitHub has no Mac to give, the run ends without having begun, and
`.github/workflows/again.yml` asks for it once more ten minutes later. `.github/workflows/codeql.yml` reads the code for known kinds of holes every
night. `.github/workflows/windows.yml` tries the core on Microsoft Windows, by hand or with the label `windows`, and may be red. All of them can
be started by hand for any branch: `gh workflow run Tests --ref BRANCH`, with `--repo LUTIISS/Gorynych` when the clone comes from somewhere else.

**The firewall of a real Mac.** `.github/workflows/lock.yml` runs `scripts/lock/try.sh` whenever the lock changes, and every Monday: a tunnel that falls
(`scripts/lock/tunnel.py`), then curl, Safari, Chrome, ping and the network of macOS itself (`scripts/lock/visit.swift`) that want to go to Anthropic
and OpenAI, and `tcpdump` at the interface, which may not see one packet. Then somebody else empties the firewall, switches it off or writes its file
anew. After that `crates/core/tests/fall.rs` lets the VPN fall a dozen times while two agents talk without a break, and says how many milliseconds
the pause has needed. None of it ever runs on a Mac that somebody has. To look at something there, send a script along: `gh workflow run Lock -f instead="$(base64 < look.sh)"`.

**What changes elsewhere** is looked at every Monday, because nobody here pushes anything when it does: `.github/workflows/weekly.yml` with
`scripts/weekly.ts`. It fetches the newest programs of the agents for the tests that start them, and asks what is known by now against our
crates, the packages of the page, the helper for the way from outside and whisper.cpp. What is red stands over the page of the run, with its
version and the test. It says nothing about the last push. A hole that does not reach us gets a line with the reason into `KNOWN`. By hand it
is `gh workflow run Weekly`, or `node scripts/weekly.ts packages` here. GitHub stops it when nobody has pushed for sixty days.

**The first day on a new Mac.** After each release `.github/workflows/first-day.yml` takes a Mac that has never seen Gorynych for each macOS that
GitHub has, and `scripts/first-day.sh` installs it there word for word as `README.md` says: first without any of the three programs, then with
two of them. It looks whether the app opens, listens to this Mac alone and draws its page, and leaves pictures of the screen in the run. They
are worth a look, and nobody has to sign in for them. GitHub has nothing older than macOS 15, so whether the app still opens on 14 has to be
seen elsewhere.

**On a real desktop.** What becomes of a window that is closed in the full screen, how the companion stands on a Dock that hides itself, and whether
the app is back after a crash, no test of the parts can see. `scripts/desktop/behaves.sh` opens the app that was just built on a Mac of GitHub, presses
and looks there (`scripts/desktop/behaves.ts`), with every push that touches the app (`.github/workflows/mac.yml`).

**An iPhone in the home network.** Whether iOS believes the certificate of a Mac, and whether its Settings say what the three steps say, only iOS knows.
`.github/workflows/iphone.yml`, started by hand in either language, lets an iPhone of the simulator go the whole way on a Mac of GitHub: a hand
(`scripts/iphone`) reads the steps in Safari, installs the profile, switches the trust on and comes in with a link and a face. Every screen of it lies in
the run. Do it after a change of the certificate or the steps, and with a new iOS.

**A film of the real desktop.** Nobody can film the companion on a Mac that somebody works at. So `.github/workflows/desktop.yml`, started by hand,
does it on a Mac of GitHub: `scripts/desktop/film.sh` makes a display as sharp as that of a MacBook, installs the released app, opens an invented
shop in Safari, and `scripts/desktop/stage.ts` directs what the hand and the agents do. The hand really moves the pointer and types, so
none of it starts anywhere else. Pictures of every step lie beside the film, with what stood where, because whoever mends this cannot look at the
screen. It is no test: it passes also when he looks the wrong way.

**Reading a red run.** They are at https://github.com/LUTIISS/Gorynych/actions. In a clone that comes from somewhere else every line wants
`--repo LUTIISS/Gorynych`:

```sh
gh run list --workflow Tests --limit 5
gh run view NUMBER                                     # which part is red
gh run view NUMBER --log-failed | tail -60             # the names at the end, the reasons above them
gh run download NUMBER --pattern 'failed-*' --dir /tmp/red
cd web && pnpm exec playwright show-trace /tmp/red/FOLDER/trace.zip
```

The trace has every step with the page as it was, and opens a window, so ask before. The text file beside it, called error-context, has the
page in words. A cancelled run says nothing.

Red there and green here has mostly been one of these: a disk that tells `File` from `file`, midnight in a made-up "yesterday", no time zone
and no Russian on the machine, an order that a faster disk hides, a limit of time in the test and not in the app, a browser on Linux that
knows no passkeys, and something that only macOS has. For the last kind there is `#[cfg(target_os = "macos")]`. Make the test wait for the
right thing. A longer time is the last answer, and "run it again" is none.

## A good test

- **Its name is a sentence about what the person gets**: `until_it_is_read_it_belongs_to_the_agent_and_a_stop_gives_it_back`. If you cannot
  find one, there may be nothing to test.
- **Break the code once and see it red.** A test that was green from the beginning has often looked at the wrong thing.
- **A mistake gets its test first.** It stays, with a sentence about how it came.
- **One place for one question.** What a unit can say needs no browser; what two halves have to agree on belongs to the whole.
- **What came from a real program is recorded and not invented**, with its version and the day. `node scripts/record-codex.ts` records the
  conversations in `crates/core/fixtures/codex` anew: the real Codex, with a sign-in and a model that only pretend.
