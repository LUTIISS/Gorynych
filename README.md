# Gorynych

**Three heads are better than one.** Claude Code, Codex and Antigravity answer side by side in one chat on your Mac, on the
subscriptions you already pay for.

![Three agents answer one question in one window](site/scenes/kept/en/stills/answers-wide.webp)

Zmey Gorynych is the three-headed dragon of Russian tales. Its heads talk at the same time and share one body, which is all
this app is about.

- **All at once.** Ask once, get an answer from each. They work in the same project folder and are told what the others said.
- **One works, another checks.** The checker reads the change and sends it back until it is right, for as many rounds as you
  allow.
- **Say it differently, and lose nothing.** Change a message that was answered long ago, have one answer given anew, or put the
  same question to another agent. “2 of 2” leads back to every version, with everything that was said after it.
- **It decides by itself, and asks when it matters.** Everyday commands and edits go on. A question comes before what cannot be
  undone or leaves your Mac: a push, a publish, a deletion outside of the project, anything that reads a key.
- **From the terminal and back.** Conversations that you have begun with `claude`, `codex` or `agy` are found and go on here, with
  everything that was said.
- **On your iPhone, without an app and without a VPN there.** A link, your face, and you can answer from anywhere.
- **What they make opens in the chat.** Point at the name of a deck, a PDF, a picture, a table or a text in an answer and leaf
  through it, press it and it opens beside the conversation, on the phone as well. When an agent writes it anew, you see it anew.
- **What is done, what is next.** An overview of each chat and each project, a board of all chats, issues and pull requests,
  working copies.
- **They know your calls, plans and notes.** Connect a folder once, for one project or for all of them, and every agent looks there
  when a task needs it. Nothing is copied, and nothing in it changes without your permission.
- **A library of skills.** Every skill of all three programs in one place, with every version it has had.
- **The limits of all subscriptions** in sight, and how they were used over time.
- **Speaking instead of typing.** Whisper writes it down on your Mac.

The interface speaks English and Russian, and follows the language of your Mac.

## Install

Take `Gorynych-macOS.zip` from [Releases](https://github.com/LUTIISS/Gorynych/releases) (Apple silicon, macOS 14 or newer),
unpack it and move `Gorynych` to Applications. Apple does not know the signature, so run this once in Terminal:

```sh
xattr -cr /Applications/Gorynych.app
```

The app uses the programs that are installed, `claude`, `codex` and `agy`, and the subscriptions they are signed in to. One of
them is enough. Closing the window leaves the agents at work: the icon in the menu bar brings it back. New versions come by
themselves and wait for a press.

## What leaves your Mac

Nothing by way of us: there is no server of ours and no telemetry. The three programs talk to their makers as they do in a
terminal. The app itself goes into the net for three things: a newer version of itself, once in six hours; the model for speech,
if you want to speak; and the address for your phone through Tailscale Funnel, if you turn that on. What goes through that
address is sealed on the phone and opened on the Mac. A phone that cannot reach your Mac asks Apple and Tailscale whether there is
a net at all, so that it can say where the way ends. That request says nothing about you.

It never reads, copies or keeps a login. Signing in is done by the programs, and limits are asked from them.

The chats are in `~/Library/Application Support/Gorynych`, together with a folder for every further subscription that you add.

## Conversations from a terminal

What was begun with `claude`, `codex` or `agy` in a terminal is found and goes on here, with everything that was said: what is
open at this moment stands among the chats of its project, all the rest under “From the terminal”. The same agent goes on with its
memory, another subscription of Claude Code too, any other agent is told in words. While it is open in a terminal, the terminal
keeps it and a copy goes on here with the first message; until then the chat shows what goes on there. The menu of a chat has
the way back: the command that opens it in a terminal. What is said there then comes into the chat as well.

“Add all” brings everything at once: each conversation becomes a chat with its words and dates, what is older than two weeks goes to
the archive, and nothing changes in the terminal. It goes on in the background, can be stopped, asked again without a second copy of
anything, and taken back as a whole. New ones can come by themselves from then on. Claude Code erases its conversations after a
month. Here they stay, and one that is gone there goes on here from what the chat has.

**Nothing is lost on the way.** The programs keep their conversations as they were. While nobody has one open in a terminal, it is the same
conversation in both places, so going back to the terminal finds everything that was said here, and what is said there comes into the chat.
Two never write into one conversation: whoever comes second goes on with a copy. More questions are answered at the end of
[gorynych.dev](https://gorynych.dev/en/).

## What makes it yours

“Settings”, “Profile” shows how you work: what you say most often, whom you ask for what, which skills you really use. It is counted on this
Mac, no model is asked. “Save my profile” puts all that makes the app yours into one file: phrases, roles, your skills with their history, look,
keys, your own words for dictation. Never a sign-in, a key, a chat or a file. On another Mac drop it onto the window: you see first what comes and
what differs, skills and permissions are shown one by one, and one press takes all of it back.

Every setting has one place, on a page that is named after what one wants to do. On a phone they are a list that says how things are, on a Mac
the list stands beside the page. The search over it knows both languages and the words people use when something annoys them: "no sound", "too
small", "the Mac falls asleep". It leads to the very line, and Command K finds the same ones.

## If you delete the app

The chats stay in the folder above, and a new installation finds them there. A cleaner deletes that folder as well, so there are copies:
once a day, while nobody works and only when something has changed, Gorynych writes a zip into `~/Gorynych Backups`, or into a folder
that you choose, for example in iCloud Drive. The last ones of seven days and of four weeks stay, and files from chats lie beside them
once. “Settings”, “Copies” says when the last copy was made, makes one at once and brings chats back: those that are
missing return, and nothing that is there changes. A new installation that finds copies offers them at its first start.

Sign-ins, keys and connected devices are never in a copy. On a new Mac you sign in to your subscriptions and connect your phone once
more. The conversations that the programs keep for themselves are not in it either: an agent that has lost its own reads what the
chat has and goes on from there.

“Chats as files” in the same place is a zip with every chat as Markdown, one file each, in folders by project. It can be read without us.

## A chat and its project from above

Whoever works in ten chats comes back to each of them after hours. The panel beside a chat is where finished work is taken over: what
has come of it, what you have to check, what you have to decide, and what comes next. Every line leads to the message it comes from, and
to check something is one press: it opens the page or the file, or copies the command. What is fine gets a tick. Everything else you
write under its line, and it goes back to the agents in one message. Commits, a pull request, files that are in no commit and the time of
the agents are counted and not written.

Where a chat stands is said in one line wherever there are many: in the list, on the board, in the search, beside the sidebar, and on a
phone in the head of the chat. Whoever comes back after a night finds on top what has ended meanwhile. All of it can be copied as
Markdown, or taken into a new chat for the next agent. The lightest model writes it, at the end of a longer piece of work and when you
come back and something is new.

The other face of the panel, and a window of its own, speaks of the project: what has happened, how far the plan is, what comes next
and what must not be forgotten. The lightest model of the person writes it from the chats, git, a plan (`PLAN.md`, `ROADMAP.md`,
`TODO.md`) and folders with context: calls, plans and notes, for example a vault of Obsidian. The board shows every chat
in the column where it is by itself, with its task and how far its pull request is, and in the queue the tasks of GitHub that
are on you, from all repositories, with the status they have on the board of your team. The page of a project has the issues
and pull requests of its repository, the working copies and the notes, brought together by numbers and names.

The other side of the board is the one of your team, as it is on GitHub: its views, its columns, its names and colours, its order. A
chat stands on the card of its task, and a card that you put into another column moves for the whole team, after you have said yes
once. A press on a card opens the task beside the board, on a phone over it: what it is about, what was said, pictures as well, and the
way to begin a chat about it. When the work begins, the card can go into the column of what is being done by itself.

The tasks come through `gh`, the program of GitHub, and it keeps the sign-in: `brew install gh`, then “Sign in to GitHub” on the
board shows a code for the page of GitHub.

## The folder of a project

The sidebar has two faces, the chats and the files. The files follow the chat that is open: if its agents work in a working copy, that is
the folder that is shown, and one press leads to any other copy or project, with what is going on in each. What was changed, is new or is
gone since the last commit has its colour, and beside it stands the mark of the agent that has touched it last. One press leaves only
these files, which is what one wants to see after an evening of three agents. A name is found in the whole folder, a file opens beside the
chat one after another, and it goes into a message from its menu or by dragging it there. On a phone the same is a screen beside the chats.

**The working copies** have a page of their own, from the sidebar, the head of a chat or the page of the project: every folder in which
the project lies, its branch, who works there, how far it is from the main branch and how much room it takes. What is finished stands
under "Can go", and one press removes all of it. What is nowhere else is named, file by file and commit by commit, and one press asks
the agent who has worked there to save it. A copy never goes with something that nobody has seen by name, and its chats go on in the folder
of the project.

**A chat in the wrong folder** goes to the right project: drag it there, or choose "Move to a project" in its menu. What was said stays, and
the agents work in the other folder from the next message on. Where somebody is answering it follows as soon as they are done. One press
takes it back.

**One folder with a dozen different things in it**, like a whole home folder, sorts itself. Gorynych looks at which folders the agents of
each chat have really worked in, without asking any model, and proposes what goes where: "Sort into projects: 23" stands under its name.
One page shows all of it, one press moves everything that is ticked, makes the projects that are missing, and one more press takes
all of it back. A chat about several things stays until you say where it belongs.

**Many chats at once.** "Select several" in the menu of any chat, or Shift and a click, and all of them go to a project, into the archive or into
the trash together, and come back together.

## Files that agents write about

A path in a chat becomes something to press as soon as the Mac has said that the file is there. Pointing at it shows the first page,
and one can leaf right there; with the keyboard it is a space, as in the Finder. Pressed, it opens beside the chat, on a phone over it,
or in a window of its own for another screen. A button puts the page that you are at into the field of the message, and the remark
goes to the agent that has made the file. All files of a chat stand in one list, one press from its head.

| What | How it is seen |
| --- | --- |
| PDF, pictures (HEIC, TIFF, PSD and AVIF too) | All pages, as sharp as one looks close |
| Word, PowerPoint, RTF, OpenDocument texts | All pages, drawn by macOS without Office. Fonts that the Mac does not have are replaced, so lines may fall differently |
| Excel, OpenDocument tables, CSV, TSV | As a table with its sheets, formats and colours. Charts are not drawn |
| Pages, Numbers, Keynote | The first page. The programs keep the rest to themselves; files of old versions have all pages |
| Markdown, texts, programs, JSON | As they are read, with colours, at the line that was meant |
| Pages in HTML | As they look without scripts and without the net, and their code |
| Sound and film | What the browser can play, from any place |
| Folders and archives | As a list. A file of a folder opens from there |

Only what was named in this chat, or lies in its project, in a folder connected to it or in a folder that was named, can be asked
for. Where a file really lies is looked at with every request, and keys and logins are never shown. Nothing of a file runs, and
nothing of it reaches the net: small programs without a net and without any other files read it on the Mac, and the page gets
pictures and words.

## The library of skills

“Skills” shows every skill of the three programs and of the projects once, however many copies and links of it there are. It can
be read, changed, given to another program and called in a chat. Every version is kept, whoever has made it, the person here, an
agent or an editor, and any of them comes back with a press, also of a skill that was deleted. When copies have gone apart, the
difference is shown and one of them is chosen for all. The history lies beside the chats (`library.db`), and a zip has all of it
as plain folders. No link that leads out of a skill is followed, and what the library has not kept is never written over.

## On an iPhone

In the app, “Settings”, “Phone and access”, “Access from anywhere”, “Turn on”. It takes three steps, once: signing in to
Tailscale with a free account, a yes to a public address for this Mac, and up to ten minutes until the address is known. Then
“Connect an iPhone” shows a code for the camera. The phone needs no app and no VPN: it opens the page in Safari, makes a key
behind its Face ID and puts Gorynych on the Home Screen, from where it opens over the whole screen and gets news. If it has the
app of Tailscale anyway, the same address works through that as well. All of this is a beta.

An iPhone gets news from iOS 16.4 on, and they lead to the right chat reliably from 18.4 on. When the phone does not get
through, the page says where the way ends, at the internet, at Tailscale, at the address or at the Mac itself, and what helps.
It goes on by itself as soon as the Mac answers, and hands over what it has written down meanwhile. “Phone and access” lays
that beside what the Mac has noticed itself and says on which side the fault was. All of it stays on your Mac, for a week.
“Try the way” there does the same from the other end: the Mac goes to its own address as a phone would, with the app of
Tailscale and without it. Closing the access leaves the address to this Mac, giving it up makes the next one another.

The page keeps a copy of itself on the phone, so from the second time on it opens at once, also while the Mac is busy or away.
The very first opening from the Home Screen has none yet and needs an answer. If the iPhone says “This Connection Is Not
Secure” then, nothing is wrong with the address: it says that whenever a page has not come at all. Swipe Gorynych away in the
app switcher and open it again. “Phone and access” tells when a phone could not get in during the last day, for how long and why.

## Parts of the code

| Where | What |
| --- | --- |
| `crates/core` | Subscriptions, chats, the three programs behind them, the store |
| `crates/draw` | Two programs that macOS shuts in: one draws the pages and the pictures of foreign files, the other lays out those of Office |
| `crates/stand-in` | One program that plays `claude`, `codex` and `agy` in tests |
| `apps/server` | The service: requests, live stream, the guard, the page inside the program |
| `apps/mac` | The app: the service, a window for its page, an icon in the menu bar |
| `web` | The page: React, built into the service |
| `helpers/tunnel` | The program that keeps a public address for a phone, in Go |
| `helpers/ear` | The program that turns speech into text and keeps the model for it in memory, in C++ with whisper.cpp |
| `packaging` | The bundle, the icons, the sounds, the signature |
| `docs/api.md` | The contract between the service and the page |
| `docs/how-it-works.md` | What runs, what lies where, and what happens after a restart, a crash or on a full disk |
| `site` | The page that tells what the app is. Its windows are drawn from `web` (`pnpm scenes`), its name and links stand in `src/product.ts` |

## Build

```sh
packaging/macos/bundle.sh   # dist/Gorynych.app and dist/Gorynych-macOS.zip
scripts/build.sh            # dist/gorynych, the service without a window, for work on the page
dist/gorynych serve            # http://gorynych.localhost:8800, reachable from this Mac only
dist/gorynych link             # a link that connects one browser, once, for 5 minutes
```

A release is a tag `vX.Y.Z` of the version in `Cargo.toml` with `Gorynych-macOS.zip` attached. The zip is made on a Mac that
has the certificate (`packaging/macos/certificate.sh`), so that macOS keeps the permissions from version to version.

After `packaging/macos/hand-over.sh` every Gorynych on that Mac, whoever uses it, finds the new version by itself: it copies
the build from `/Users/Shared/Gorynych`, compares the signature with its own, lets the new app show its page once unseen, and
offers it. The two change places when the person says so or closes the app (`apps/mac/src/update.rs`). Another Mac can take
new versions from the releases on GitHub in the same way (`RELEASES` in the same file), once in six hours.

## Test

```sh
cargo test --workspace      # the core, the service and the app, with programs that only pretend
cd web && pnpm test && pnpm e2e   # the page with a pretend core, in Chrome and on the engine of an iPhone
pnpm whole                  # the real page with the real service
cd helpers/tunnel && go test ./...   # the way from outside
cargo test -p gorynych-core --test real -- --ignored   # there and back with the real claude and codex, by hand
cargo test -p gorynych-core --test real_bounds -- --ignored   # and that they stay within the boundaries
```

The last two start the programs that are installed in folders of their own, with a model that only pretends. No login is touched and
no limits are spent, so they can be run after every new version of them.

`tests/whole` also lets a real browser come in from outside, with keys it has made. Nobody's limits are spent. All of it is
run on the Mac before every version. GitHub runs it after every push.
`bundle.sh` opens the page of the built app in a window that nobody sees, and stops when it does not work.

Build with `CARGO_TARGET_DIR=~/Library/Caches/gorynych-build`.

## Decisions

- **The programs are the official ones, in their modes for other programs.** `claude -p` with stream-json,
  `codex app-server`, `agy acp`. The chat is drawn by us, not by a terminal: a terminal is no use on a phone.
- **An account is a folder** (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`). Signing in is done by the program itself;
  a link and a code pass through the page. Antigravity has one account: its login goes with the home folder.
- **No login is ever read.** Limits, plans and models come from the programs on request and cost nothing.
- **Members are not kept out of each other's way.** They share the folder, as programs in two terminals do. They are
  told to read a file again before they change it.
- **"Decides by itself" is our own rule, the same for all three.** The programs work in the mode in which they ask, and the
  core answers for the person. Their own automatic modes let a push through, or refuse something without a word. So it is
  yes to everyday commands and edits inside the project, a question to the person about what cannot be undone or leaves
  the Mac (`crates/core/src/risk.rs`). It is a list of what people regret, not a wall. The working copies of the same
  repository count as the project, and something new may be put anywhere in the home folder.
- **Boundaries are held where they can be, and only said where they cannot.** An agent that asks about nothing goes as far as a line:
  changed files, a commit, a branch, a draft or a ready pull request. It leaves alone what the person wants it to. The core
  names what a command does (`crates/core/src/risk/acts.rs`), refuses what goes further, and the agent hears why and goes on.
  Claude Code and Codex tell of everything first, also of what their own settings allow (`crates/core/src/gate.rs`), and without an
  answer they do nothing. What a program does without telling is only said to it, and the page says which of both it is.
- **Further accounts work by the rules of the main one.** `CLAUDE.md`, settings with their guards, skills and commands are
  links to the ones in the home folder. The login and the conversations are not.
- **Speech is written down on this Mac** by Whisper. The model is fetched on demand and checked, the sound is not kept. A program
  of its own holds the model in memory while somebody dictates and a few minutes longer: to read it for every sentence took
  longer than the sentence itself. It writes in every pause, each time from the last finished sentence on: so no word is cut in
  two, and after the last one there is little left to wait for. Parakeet, another model, is seven times faster and breaks the
  English words in Russian speech, without which nobody talks to an agent.
- **Settings live on the Mac, not in a browser**, so every device has the same ones.
- **The window is a browser window.** The app shows the same page a phone will get, so there is one interface. The page has
  no way into the app, because agents write what is shown on it.
- **The core listens on the Mac itself only.** Other devices come through a connection that the Mac opens: a small program
  keeps a public address in the network of Tailscale (Funnel) and hands over what comes to it. No port is opened, nothing
  is installed on the phone, the VPN of the Mac stays as it is, and TLS ends on the Mac, so nobody on the way can read
  anything. The helper opens its connections to the relays itself, IPv4 first: some VPNs hand out an IPv6 that leads nowhere,
  and the library would take it (`helpers/tunnel/relays.go`). Browsers here use `gorynych.localhost` and not `localhost`, whose cookies go to every other local server as well.
- **The address has two doors.** Most phones come through the relays. One with the app of Tailscale, signed in to the same account,
  is told an address inside that network for the same name and comes straight to the Mac. With the public door alone it is refused
  there at once, and nothing on the phone says why (`openBothWays` in `helpers/tunnel/main.go`).
- **A silent address repairs itself.** The helper asks its own address as a phone does, once a minute. When only the address is
  silent, and nothing else on the net, it opens new lines to the relays after 20 seconds: behind a VPN that has got another server
  the old ones are dead, and nobody says so. After three minutes it joins the network anew, because an entrance can lose a node that
  looks well from here. When it is our own service that does not answer, the helper says so in its place, and nobody has to look for
  the fault on the way (`helpers/tunnel/watch.go`, `guests.go`).
- **Nobody in the house can knock.** The library of Tailscale would open a port for everybody in the network of the house, and it
  does not need one, so it gets none (`helpers/tunnel/ports.go`). A socket for UDP stays, as every browser has one: through it a
  phone is reached without a relay, and it does not answer strangers.
- **What went wrong is written down** in `~/Library/Logs/Gorynych`, one file for each day and a week of them (`crates/core/src/log.rs`):
  mistakes of the page, panics, programs and helpers that ended, pushes that did not get there, a store that is slow, starts and ends.
  Whatever cannot be told to anybody at that moment goes there with `note!`. The person may send it to a stranger, so everything goes
  through a sieve that knows paths, addresses, keys and whatever stands in quotes, and rather takes too much. Of the chat it was in only
  the beginning of the id is there, which means something on this Mac alone.
- **There is a page for when the page does not open.** `/state` is written by the service itself, without React and without a file of the
  build (`apps/server/src/plain.rs`): the chat that did not open first, then what went wrong and what to do about it, what lives, and every
  chat as plain text that one can go on with. A mistake in one answer once took a whole chat away from the person, and nothing said why.
- **Nobody is cut off at the public address, however slow they are.** iOS shows any connection that ends too early as one that is
  “not secure” and stays there, so the helper waits longer than an iPhone does, and a full house makes room for whoever comes
  (`helpers/tunnel/guests.go`). The first words of the page and the script that asks again stand in the page itself.
- **After a restart the first word is ours.** The entrances of Tailscale keep a sealed session with the last run of the helper and
  find out only after 15 seconds of silence that it is gone. The helper remembers them and greets them (`entrances.go`), and
  before it ends it closes every line, so an open page asks again at once. Without that every update cost a phone 17 seconds.
- **What agents leave running is told, and ended only by the person.** A server is known by a mark in its environment
  (`crates/core/src/left.rs`), so also after a restart. macOS hides the environment of its own programs, a bare `ruby` of the
  system for example: such a one is not seen.
- **An answer that breaks off with the app goes on by itself** (`crates/core/src/ends.rs`): after an update always, after a crash or a
  restart of the Mac once, because what it does may be what has brought the app down. A night in which the Mac waits for its
  password does not count: nobody could go on there. Agents begin one after another. Whoever has closed the app has been told
  what breaks off, and finds a button.
- **Agents give way.** What they start runs a class below the rest (`program::worker`). macOS has a VPN in that very class, and
  beside builds in the usual one a ping through it took 160 ms instead of 40. `nice` made no difference.
- **What is in a file is foreign.** PDF, pictures, tables and archives are read by a program of their own (`crates/draw`), that
  macOS shuts in (`sandbox-exec`): no net, no files but the one it was handed, no other programs, twelve seconds and a gigabyte at
  most. When it breaks, only a page is missing. The page of the chat gets pictures and plain words, never a file as it would like to be.
- **Files of Office are read by macOS.** Quick Look turns them into a page of the web (`qlmanage`, shut in by Apple itself), and a
  WebKit without a window makes a PDF of that (`crates/core/src/office.rs`). Nothing has to be installed, and it takes a second or
  two, once for every version of a file.
- **Going back in a chat never cuts anything.** What stood after the changed message is put aside as another version, and each
  program goes on with a copy of its conversation that ends at that place, so whoever comes back finds an agent that remembers it
  (`crates/core/src/ways.rs`). The files stay as they are, and every agent is told which of them the other version has changed.
  Claude Code could take back its own edits, but it puts files back as a whole, and with three agents in one folder that would
  take the work of the others along.
- **What an agent hears of the others is quoted line by line**, so nobody's words can pass for the person's.
- **A device is connected with a one-time link**, the data keeps only hashes, and a disconnected device is cut at once.
  From outside the person shows a face as well (`apps/server/src/face.rs`).

## Not there yet

What comes next stands in [ROADMAP.md](ROADMAP.md). Known gaps:

- Antigravity does not tell who has said what. When it has shortened a conversation, what was said in a terminal cannot be shown
  here. The chat says so, and the agent knows it all the same.
- The sign-in to Tailscale ends after half a year. Only the settings say so then.

Anthropic, OpenAI and Google have nothing to do with this project. What comes from others is named in
[THIRD-PARTY.md](THIRD-PARTY.md). The code is under the [MIT license](LICENSE).
