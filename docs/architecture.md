# Architecture

What runs, what happens after a press on “Send”, and which rules hold all of it together. A name without a folder lies in
`crates/core/src`. For whoever only uses the app the same is told in [how-it-works.md](how-it-works.md).

## Who runs, and who starts whom

```mermaid
flowchart LR
  subgraph app["Gorynych.app, one process"]
    windows["windows, Dock, menus<br/>apps/mac"] --- service["service<br/>apps/server"] --- core["core<br/>crates/core"]
  end
  webkit["the page in WKWebView<br/>web"] -- "http and a stream,<br/>127.0.0.1:8800" --> service
  phone["the page on a phone"] -- "TLS" --> tunnel["gorynych-tunnel<br/>helpers/tunnel"]
  tunnel -- "socket outside/door" --> service
  core -- "stdin, stdout" --> agents["claude, codex, agy<br/>one for each member at work"]
  core --> ear["gorynych-ear"]
  core --> draw["gorynych-draw, gorynych-lay"]
  core --> others["git, gh, curl, caffeinate"]
  agents --> theirs["their commands, servers, helpers"]
```

- **The app** is the event loop of macOS on the main thread and a `tokio` runtime beside it. The service and the core live in the same
  process: `Service::start` opens the core and begins everything that runs by the clock. `apps/server/src/main.rs` is the same service
  without windows. The main window only hides when it is closed, so the agents go on.
- **One core per data folder.** `Paths::hold` locks the file `in-use`: a second core would take the work of the first for broken off.
- **An agent is a program of its own for each member**, 200 to 400 MB. It begins with the first message and ends after five quiet minutes
  (`PATIENCE` in `member.rs`), or after one while the Mac is short of memory; its conversation stays and is taken up again. It starts through
  `taskpolicy -c utility`, a class below the rest of the Mac (`program::worker`), and with a clean environment (`program::command`).
- **The helpers** end when their input closes, so none outlives the app. `gorynych-draw` lives for one drawing and `gorynych-ear` until
  nobody has spoken for five minutes.
- **`gorynych-stay`** (`crates/stay`, started by `apps/mac/src/beside.rs`) is the one that does outlive the app, for a second: it waits for its end and
  opens it again after a crash. A signal from outside, like a forced end, is somebody's wish and no crash.
- **What agents leave running** is known by `GORYNYCH_MEMBER` in its environment (`left.rs`, `processes.rs`), also after a restart.
- **Servers of a project** (`servers.rs`) are those, and whatever listens at a port with its folder inside of the project. One that is started from
  the page goes on when the app ends, and writes into `servers` of the data folder. Containers are asked of the program `docker` (`containers.rs`).

## From “Send” to the words on the screen

```mermaid
sequenceDiagram
  participant P as Page
  participant S as Service
  participant C as Core, one lock
  participant W as Work of a member
  participant A as claude, codex or agy
  P->>S: POST /api/chats/:id/messages with a key
  S->>C: say_once
  C->>C: store the event, push it, both under the lock
  C-->>P: event, by the stream
  C->>W: Order::Wake
  W->>C: next_message, begin
  W->>A: In::Say as a line of JSON
  A-->>W: lines of JSON
  W->>C: Out::Text becomes write
  C-->>P: live pieces, by the stream
  W->>C: Out::TextEnd, then Out::Turn
  C-->>P: the stored answer, then the end of it
```

1. **The field** (`web/src/thread/composer.tsx`) calls `sendMessage` (`web/src/state/send.ts`). The message stands on the page at once, in
   `outbox`, under a random `key`. `deliver` waits for its files and for a mode that was chosen a moment ago, and tries again when the Mac cannot
   be reached. The same key twice does the thing once (`Core::once`), so a lost answer costs nothing. What was done and its key
   are written in one step, so this holds also when the power goes in the middle.
2. **The guard** (`apps/server/src/guard.rs`) looks whether the request comes from our page (`from_our_page`) and from a device that is
   connected (`connected`). From here on whatever changes something goes on to its end, also when the page is gone (`to_its_end`). Then `say` in
   `apps/server/src/api.rs` calls `Core::say_once`.
3. **The core** (`Core::say_as` in `core.rs`) first takes in what was said in a terminal meanwhile (`catch_up`). Then, under the lock: whoever
   it is for is busy, and it waits in the line (`line.rs`), or it becomes an event (`Writing::add_event`), is pushed, and the members are woken.
4. **The work of a member** (`Work` in `member.rs`) is a task of its own, so nobody waits for a slow one. `Core::next_message` gives the oldest
   message that this member has not heard, with everything its conversation does not know yet: its part, the folders with context, how far it
   may go, what the others have said (`words_for`, `talk.rs`, `roles.rs`, `bounds.rs`). `Core::begin` marks it as taken before it is said.
5. **The program** is started if none runs (`Core::launch`, `agent::start`). The `Protocol` of the provider turns `In::Say` into lines for its
   input and its lines into `Out`. The loop in `agent.rs` does the waiting, the writing and the ending for all three.
6. **Words** come as `Out::Text`. `Core::write` adds them to what the member is saying right now, pushes a `live` piece with its place in the
   text, and notes the whole down every two seconds in case of a sudden end (`Draft`). At `Out::TextEnd` they become an `answer` event.
7. **An ask** comes as `Out::Ask`. Where the mode allows it the core answers for the person: yes (`risk::allows`, `Work::may`), or in the mode that
   never asks a no for what is beyond the boundaries (`Work::beyond`), which stands in the chat as `refused` and can be allowed after all
   (`Core::let_through`). Otherwise it becomes an event and the member waits.
8. **The stream** (`apps/server/src/stream.rs`) hands every `Push` to every open page as Server-Sent Events.
9. **The page** puts each into one store by pure functions (`applyPush` in `web/src/state/reduce.ts`). `buildThread`
   (`web/src/thread/rounds.ts`) makes rounds and lanes of the events, `LaneView` draws an answer, and `Now` in the same file what is being
   written, ten times a second at most. A round in which nothing has changed stays the same object (`createThreads`), and is not drawn again
   (`Part` in `thread-view.tsx`): so an event costs the same in a long chat as in a short one.
10. **The end** is `Out::Turn`, and `Core::finish` does what follows from it under one lock: the event, where the conversation stands now, the
    word to whoever checks the others (`relay.rs`), and the next of the line (`Inner::advance`).

Stopping goes the same way: `Order::Stop`, `In::Stop`, and after 8 seconds of silence the program is ended with everything it has started.

## One lock

`Core` has one `Mutex<Inner>`: the store, the accounts, what everybody does right now, who is at work. **What is stored and what is pushed
happens under it together.** So a page that connects gets a state and every later change of it, with nothing between
(`Core::subscribe`): no order of two locks to get wrong, and nobody ever sees a chat that is quiet for a moment between two rounds.

- Nothing slow under it. Programs, git, GitHub, a drive that may be asleep: before it or after it. Whoever waits longer than a second for it
  finds that in the log, with the place in the code (`log::waited`).
- Everything that is written goes through `store.write(|to| ...)`. What is said to `to` is in the file whole or not at all, also when the power goes in the
  middle, and `to.tell(push)` is heard when it is there and not before. So whoever changes two things says there that they belong together. What an
  agent has said is the exception (`keep_event`): it may not come to nothing.
- `lock()` cannot be taken twice in one thread. A function of `Inner` works under the lock of its caller, one of `Core` takes it itself.
- Of the other locks some are held for a moment, for what no page is told of. Others let one long piece of work wait for another (`once`,
  `turning`, `copying`, `opening`): those are taken before this one, never under it.

## Events, numbers, reconnecting

A chat is a list of **events** (`Body` in `model.rs`: `user`, `answer`, `tool`, `ask`, `turn` and others). Each gets a number, `seq`, one row of
numbers for all chats, never given out twice. What is not finished yet has no number and is only **live**.

- **A page that was away** opens `GET /api/stream?after=SEQ`. It gets a `snapshot` (the whole `State`, what is being written, the last number),
  then every event it has missed, then the live ones. It merges by `seq`, so nothing is lost or doubled. After more than five hundred missed
  ones the snapshot says `anew`, and the open chat is read again.
- **A piece of live text** says where it begins. If the page has less than that, it has missed something and connects again.
- **Two ways, one truth.** The answer to a request may come after the news in the stream. Chats, accounts and sign-ins carry `rev`, and the page
  keeps the greater one (`upsert`).
- **Silence.** The service says `alive` every 15 seconds. After 25 without a word the page asks `GET /api/hello` beside the open stream: whoever
  answers first says whether the line was slow or dead (`web/src/state/connection.ts`).
- **A page that is too slow** falls out of the channel, its stream ends, and it comes back with its last number.

## The store

One SQLite file, `gorynych.db`, or `shtab.db` for whoever has the app since that name. `store.rs` has its tables and its one door (`Store::write`), `store/` a file
for each subject: what only reads belongs to `Store`, what writes to `Writing`, which nobody has who has not come through the door. The programs keep their own side of every
conversation in their folders; the events here are what the person sees.

- **The version** is `user_version` and `VERSION`. New data and old data go the same way: each step from the one before (`FIRST`, `SECOND` and so on),
  all in one transaction, after a copy `before-version-N.db`. Data of a newer app is refused. How a step is written: [how-to/store.md](how-to/store.md).
- **What a person does** is refused when it cannot be written (`add_event`, code `no_room`). **What an agent says** nobody can say again:
  on a full disk it waits in memory with the number it will have, everybody sees it already, and it is written first when there is room
  (`keep_event`, `write_owed`).
- **A member** (`MemberRow`) knows its conversation (`session`), the last message it was given (`seen`) and how far its conversation knows the chat
  (`told`). Everything after `seen` that names it is its queue.
- **What is erased makes the file smaller** (`store/smaller.rs`), in steps of a megabyte that need no room of their own. A file from before 0.15.2 cannot
  do so until it was made anew once: after the copy of the day, while nobody works, and with enough room on the disk. On a full disk even
  erasing needs room, and `spare` holds thirty-two megabytes for that (`room.rs`).
- **Going back never deletes.** Events of a part that was put aside get the name of a `way` in place of that of the chat, so whoever reads a chat
  never meets them (`ways.rs`). `turn` keeps where the conversation of a program stood at each end, so a copy of it can end there.
- **Small things** of the service lie in `own` under names (`draft:`, `bounds/`, `trust/`, `push`), settings of the page in `setting`.
- **The skills** have a file of their own, `library.db` (`library.rs`).
- **Files before messages** have one too, `before.db` (`before/kept.rs`): what each look at a folder has found to be another, and by whom. A look
  is one `git status` beside the start of the agent (`look_before`), and nobody waits for it. No chat needs this file, so it is in no copy. It holds a
  month and 500 MB at most.

## Accounts and logins

An account is a folder: `accounts/claude/NAME` is a `CLAUDE_CONFIG_DIR`, `accounts/codex/NAME` a `CODEX_HOME` (`accounts.rs`). The list of accounts is the
list of folders. `own` is the login that the program has on this Mac anyway. Antigravity has one: its login goes with the home folder.

- **Signing in** is done by the program itself. A link and a short code pass through the page (`login.rs`), the login never does.
- **Limits, plans and models** are asked from the programs in a quiet folder, every five minutes while a page can be seen (`checks.rs`). No model
  is asked, so it costs nothing.
- **Rules, skills and settings** of further accounts are links to those of the main one (`Accounts::share`). Login and history are not.
- **Keys in the environment** are taken away before a program starts (`KEYS` in `program.rs`), or it would bill them in place of the subscription.

## How a program is spoken to

| | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| File | `claude.rs` | `codex.rs` | `antigravity.rs` |
| Started as | `claude -p` with `stream-json` both ways | `codex app-server` | `agy acp` |
| Language | A line of JSON for each message | JSON-RPC, a line each | Agent Client Protocol, JSON-RPC |
| It asks | `can_use_tool`, over `--permission-prompt-tool stdio` | `requestApproval` | `session/request_permission` |
| With boundaries it first tells of everything | A hook in `--settings`, `gate.rs` | A hook in `-c`, vouched for by its hash, `gate.rs` | No |
| Kept from what the folder brings (`trust.rs`) | `--setting-sources user` | `trust_level` with every conversation | A box of macOS closes these files to it |
| Goes on later with | `--resume` | `thread/resume` | `session/resume` |
| With a copy | `--fork-session` | `thread/fork` | `session/fork` |
| In the middle of an answer | On the open input, told by `command_lifecycle` | `turn/steer` | Another `session/prompt` |
| Another mode while it runs | Yes | No, the core answers in the new mode | Yes |

Except for a plan all three are started in the mode in which they ask, and `risk.rs` answers by the mode that the person has chosen. Only
`Mode::Program` leaves it to the settings of the program. What the person has allowed there for good they do not ask about at all. So where
there are boundaries (`bounds.rs`) a hook of ours comes with the start: a line for the shell that brings every question to a socket of this one
program and waits for the answer. Its place in the loop of `agent.rs` is beside the output of the program, where it waits until the words
before it are read (`Knocks`), and to the core it is one more question (`Out::Before`). Without an answer nothing is done. When a conversation is lost, the member is told the whole story of the chat in words
(`Out::SessionLost`, `Core::whole_story`), so a chat always goes on. What a fourth program would need stands in
[how-to/provider.md](how-to/provider.md).

## The way from outside, and what is sealed where

```mermaid
flowchart LR
  phone["Safari on the phone"] -- "sealed" --> funnel["Tailscale Funnel,<br/>sees only sealed bytes"] -- "sealed" --> tunnel["gorynych-tunnel:<br/>TLS ends here, on the Mac"]
  phone -. "with the app of Tailscale" .-> tunnel
  tunnel -- "socket, only for this user" --> door["Door::Outside"]
  window["window or browser on this Mac"] -- "127.0.0.1" --> home["Door::Home"]
  door --> guard["guard: cookie and face"]
  tunnel -- "a second port, while somebody looks" --> sites["sites: a cookie of its own"] --> site["a server of a project"]
  home --> whose["whose: only programs of this account"] --> pass["guard: key of the window, or cookie"]
```

- **No port is opened**, but for one in the network at home, if the person wants it (`near.rs`, `Door::Near`). The helper calls out to the relays and is a
  node of its own in the network of Tailscale (`helpers/tunnel/main.go`). It watches its own address as a phone sees it and repairs a silent one
  (`helpers/tunnel/watch.go`).
- **Who may come in**: a link works once and for five minutes; from outside the phone also makes a key behind Face ID (`apps/server/src/face.rs`). The
  face is asked for again after an hour without use, once a day, and right before anything that opens the door wider or lets an agent do
  everything without a question.
- **Without the phone, or without the Mac in reach** (`entrance.rs`): a password, and beside it a yes on a connected device with the number from
  the screen outside (`knocks.rs`), or a code from the paper of the person. Both lead to what a link leads to. The password is kept as an Argon2id
  string and the codes as hashes (`password.rs`), with the count of failures (`book.rs`), among what the service keeps for itself. Somebody at
  a computer that is not his own is a guest for an hour (`visits.rs`), who is on no disk and never shows a face.
- **A site that runs on this Mac** is seen on a phone at a second port of the address (`sites.rs`, `helpers/tunnel/sites.go`), which is open only while
  somebody looks. What was written by somebody else never stands where our page does. It has the same name, though, and for cookies and the like a
  browser looks at nothing else: so `passing.rs` lets nothing of ours through to it, and nothing back that would count for the whole name.
- **Whatever comes in is told** on the Mac and on the phones, by whatever way it has come (`somebody_is_in` in `entrance.rs`).
- **What is kept**: only hashes of cookies and codes. The window of the app has a key in its `User-Agent`, new at every start and written nowhere.
- **News** to a closed page are sealed for the phone and handed to its push service, which sees whom to wake and not what for (`push.rs`).
  What has become of each is kept for a week (`sent.rs`). A chat that lies open on the Mac counts as read only when somebody is there
  (`somebody.rs`), or the phone would hear nothing of the very chat that was left open.
- **Another Mac** of the person, or another account of this one, comes in with a pair of keys instead of a face (`mac.rs`), and may only do what
  stands on the list `MAY`. The service that comes in (`there.rs`) holds a picture of the chats over there. Their ids carry a mark (`marks.rs`),
  and a request with such an id is passed on. The page never speaks with that Mac itself.

## Around it

- **Updates** (`apps/mac/src/update.rs`). A build is found on a shelf of this Mac or among the releases. It is copied, its signature is compared
  with that of the running app, it shows its page once unseen (`--check`), and only then it is offered. The two apps change places in one
  step. See [releasing.md](releasing.md).
- **After an end** (`ends.rs`). The file `last-sign` says when somebody was last at work and how the app has ended. `Core::recover` closes what was
  open and decides who goes on.
- **Copies** (`copies.rs`, `store/copy.rs`). Once a day, while nobody works and only when something has changed, a zip in `~/Gorynych Backups`. `COPIED` names
  the tables that go in; a new one stays out until somebody has thought about it.
- **The log** (`log.rs`), in `~/Library/Logs/Gorynych`, a file a day. `note!` writes what could not be told to anybody, with its place in the code.
  Everything goes through `clean`, which takes out paths, names, addresses and keys.
- **How it is** (`health.rs`): who works, how much each holds, what lies on the disk. Nobody keeps an eye on that. It is looked at while somebody
  reads it, in “Settings”, “Status”.
- **Foreign files** (`papers.rs`, `drawer.rs`). Whether a chat may look at a file is decided anew for every request, on the file that was opened. It is
  read by `gorynych-draw` in a sandbox without files and without a net.
- **By the clock**: `follow_the_clock` every 15 seconds (repeats, limits that are back, room on the disk, what was left running), `watch_accounts`,
  `watch_terminals`, `watch_skills`, `keep_copies`, `keep_tidy`. Each ends with the core.

## The page

React without a framework around it, `wouter` for the address, Tailwind for the styles, one script and a few that are fetched only when somebody needs
them. `web/src/app.tsx` has all addresses. The page is built into the service (`apps/server/src/page.rs`), which writes the language, the palette and the
theme into it before the first frame.

- **The first screen comes alone.** The frame, the list of chats and the connection are one script; the chat, the files and the other places
  follow at once (`web/src/later`, `web/src/lib/later.tsx`). The build ends when the first one or the first chat is over its limit
  (`web/vite.config.ts`). Each of them has only the words that it says (`web/words-apart.ts`). Over a slow line nothing may come beside the first
  script: what comes later is only named in the page, and the worker of a phone waits until the page has what it needs (`atRest` in `web/public/sw.js`).
- **State** lies in small stores made by `createStore`. What the Mac knows is one of them, `data`, and only `applyPush` and the answers to
  requests change it.
- **No storage of the browser** has anything of the app in it: settings and drafts lie on the Mac, the same for every device. What a page leaves
  to the next one in the same tab lies in its step of the history (`web/src/state/luggage.ts`). Only the worker keeps something, the page itself
  (`web/public/sw.js`), and a phone remembers when it did not get through (`web/src/way/kept.ts`).
- **Every request** is a function in `web/src/api/calls.ts` and goes through `request`, which waits for a face where one is asked for.
- **One broken piece does not take the page along**: `Broken` and `Extra` stand around the parts (`web/src/components/broken.tsx`), and what broke
  goes into the log of the Mac. Below all of it lies `/state`, which the service writes itself without any script of the page
  (`apps/server/src/plain.rs`): what went wrong, and every chat as plain text.
