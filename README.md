# Gorynych

[![Tests](https://github.com/LUTIISS/Gorynych/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/LUTIISS/Gorynych/actions/workflows/tests.yml)
[![Mac](https://github.com/LUTIISS/Gorynych/actions/workflows/mac.yml/badge.svg?branch=main)](https://github.com/LUTIISS/Gorynych/actions/workflows/mac.yml)

**Three heads are better than one.** Claude Code, Codex and Antigravity answer side by side in one chat on your Mac, on the
subscriptions you already pay for.

![Three agents answer one question in one window](site/scenes/kept/en/stills/answers-wide.webp)

Zmey Gorynych is the three-headed dragon of Russian tales. Its heads talk at the same time and share one body, which is all
this app is about.

- **All at once.** Ask once, get an answer from each. They work in the same project folder and are told what the others said.
- **One works, another checks.** The checker reads the change and sends it back until it is right, for as many rounds as you
  allow.
- **Say it differently, and lose nothing.** Change a message that was answered long ago, have one answer given anew, or put the
  same question to another agent. "2 of 2" leads back to every version, with everything that was said after it. The files can go
  back as well: first there is a list, what others have changed stays, and one press takes it back.
- **It decides by itself, and asks when it matters.** Everyday commands and edits go on. A question comes before what cannot be
  undone or leaves your Mac: a push, a publish, a deletion outside of the project, anything that reads a key.
- **You see how hard they think.** The model and its effort stand at the field, one press changes both, in the middle of a chat as well, and at
  every answer stands what has really worked. "Max" can be your usual one: Claude Code itself keeps it only until the session ends.
- **You draw the line.** Changed files, a commit, a branch, a draft, a pull request for review: beyond it an agent is stopped before
  anything happens, and you are shown what it wanted. Merging stays with you.
- **A foreign project starts nothing by itself.** The hooks, servers and helper commands that a folder brings along run after you have seen
  them and said yes. Until then the agents work without them.
- **A kill switch.** Your VPN drops, and every agent pauses in the middle of a word instead of going on without it. When it is back, they go on
  from the same place. If you want, macOS also keeps claude.ai and chatgpt.com closed until then, or the whole internet.
- **From the terminal and back.** Conversations that you have begun with `claude`, `codex` or `agy` are found and go on here, with
  everything that was said.
- **On your iPhone, without an app and without a VPN there.** A link, your face, and you can answer from anywhere. At home it works without Tailscale as well,
  and then nothing leaves your network.
- **Your other Macs in the same list.** The chats of a Mac mini in the cupboard or of another account are read, written in and allowed from
  here. Its agents, sign-ins and files stay there.
- **A companion on your desktop.** He stands on the Dock, shows how all chats are doing, takes a task from any program and lets you say yes
  to an agent without opening the window. He is off until you let him out.
- **What they make opens in the chat.** Point at the name of a deck, a PDF, a picture, a table or a text in an answer and leaf
  through it, press it and it opens beside the conversation, on the phone as well. When an agent writes it anew, you see it anew.
- **The servers of a project beside the chat.** Their addresses, their memory, the Docker containers, and which chat each is from. Stop one
  and start it again with a press. On your phone an address like `localhost:5173` opens the site itself, straight from your Mac.
- **What is done, what is next.** An overview of each chat and each project, a board of all chats, issues and pull requests,
  working copies. An issue begins a chat of its own: the project, a copy with a branch and the first words come along.
- **The history of a project, with its branches.** All commits in one picture: which branch is where, which working copy stands at what, what
  is not committed yet, and in which chat which agent has made it.
- **A role for everybody in the chat.** Builder, reviewer, planner, designer, and thirteen more that are ready to take. A model writes a new one out of one
  sentence of yours, and you read it before anybody works by it.
- **They know your calls, plans and notes.** Connect a folder once, for one project or for all of them, and every agent looks there
  when a task needs it. Nothing is copied, and nothing in it changes without your permission.
- **A library of skills.** Every skill of all three programs in one place, with every version it has had.
- **On a schedule, or right now.** A message can go out every morning or every three hours by itself. Scheduled chats have a group of
  their own, and a button runs one without waiting for the clock.
- **The limits of all subscriptions** in sight, and how they were used over time.
- **Speaking instead of typing.** Whisper writes it down on your Mac, and the words appear in the field while you are still speaking.
- **A chronicle of what you have done together**, as gingerbreads that you can take into your hand and turn. An icon or a theme comes with
  each of them.

The interface speaks English and Russian, and follows the language of your Mac.

## Install

Take `Gorynych-macOS.zip` from [Releases](https://github.com/LUTIISS/Gorynych/releases) (Apple silicon, macOS 14 or newer),
unpack it and move `Gorynych` to Applications. Apple does not know the signature, so run this once in Terminal:

```sh
xattr -cr /Applications/Gorynych.app
```

The app uses the programs that are installed, `claude`, `codex` and `agy`, and the subscriptions they are signed in to. One of
them is enough. Closing the window leaves the agents at work: the icon in the menu bar brings it back. New versions come by
themselves and wait for a press, and say once what they have brought. All of that is in [CHANGELOG.md](CHANGELOG.md) as well.

## What leaves your Mac

Nothing by way of us: there is no server of ours and no telemetry. The three programs talk to their makers as they do in a
terminal. The app itself goes into the net for a newer version of itself, once in six hours unless you switch that off, and for
what you turn on: the model for speech, the address for your phone through Tailscale Funnel, and notifications on it. In your home network the phone
comes straight to the Mac, and nothing leaves that network. What goes
through that address is sealed on the phone and opened on the Mac. A notification is sealed on the Mac and opened on the phone: the service of Apple that brings
it sees when it comes and for which phone, and not what it says. A phone that cannot reach your Mac asks Apple and Tailscale
whether there is a net at all, so that it can say where the way ends. That request says nothing about you.

Every address it can go to, what it is built with, and where it runs and does not: [docs/platforms.md](docs/platforms.md).

It never reads, copies or keeps a login. Signing in is done by the programs, and limits are asked from them.

The chats are in `~/Library/Application Support/Gorynych`, together with a folder for every further subscription that you add.

## What an agent may do without you

Every chat has a mode. In “Decides on its own” everyday edits and commands go on, and a question comes before a push, before publishing, before
deleting what is not its own, and before a key or a sign-in is opened. “Never asks” goes as far as your boundaries.

**Boundaries** say where an agent stops when it works on its own, and what it leaves alone: the main branch, what cannot be undone, keys, words in
your name, publishing, dependencies, the internet. They are set for everything, for a project or for one chat. In these two modes the app itself
holds to them: Claude Code and Codex ask it before every command, whatever their own settings allow, and without an answer nothing is done. What was
stopped stands in the chat, and can be allowed once or for this chat. Your own words, and that nothing should cost money, an agent is only asked
for. Antigravity is the exception: what you have allowed for good in it, it does beyond the boundaries too, and it reads any file without asking.

**What a project brings along.** A folder can hold hooks, servers, helper commands, variables and rights that the programs would start or follow
without a question. Gorynych lets them work without all of that and shows you what is there. A yes counts for these very commands together with
the scripts that they name. When a branch or an update brings something else, it asks again and marks what is new.

All of this helps against mistakes and against strangers. It is no wall: an agent works with your rights, and what a program does inside of itself
nobody can see.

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

## Several Macs

A Mac mini in the cupboard, the Mac at work, another account of this one: “Phone and access”, “Other Macs” in the settings takes the link that a
phone gets as well, and its chats stand in the same list, with the name of the Mac. You read and write there, answer questions and stop
agents; the agents, subscriptions and files stay on their Mac. When it sleeps, its chats stay and say so. Either side ends it with one press.
To reach another computer, turn on “Access from anywhere” there.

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

A new chat can begin with a task: the list has yours on top and finds all others of the project. What is chosen brings its project, its
working copy and the first words along. A new copy with a branch of its own is made together with the chat, for every task if you like.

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
under “Can go”, and one press removes all of it. What is nowhere else is named, file by file and commit by commit, and one press asks
the agent who has worked there to save it. A copy never goes with something that nobody has seen by name, and its chats go on in the folder
of the project.

**A chat in the wrong folder** goes to the right project: drag it there, or choose “Move to a project” in its menu. What was said stays, and
the agents work in the other folder from the next message on. Where somebody is answering it follows as soon as they are done. One press
takes it back.

**One folder with a dozen different things in it**, like a whole home folder, sorts itself. Gorynych looks at which folders the agents of
each chat have really worked in, without asking any model, and proposes what goes where: "Sort into projects: 23" stands under its name.
One page shows all of it, one press moves everything that is ticked, makes the projects that are missing, and one more press takes
all of it back. A chat about several things stays until you say where it belongs.

**Many chats at once.** “Select several” in the menu of any chat, or Shift and a click, and all of them go to a project, into the archive or into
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

**At home it goes without Tailscale.** “Phone and access”, “In your home network”: the Mac opens one door, only in networks that you call a home, and the phone
gets to know the Mac once. AirDrop hands it a profile with a certificate that this Mac has made for itself, or it fetches that with its camera; then come
“Install” and “Certificate Trust Settings” in iOS. The certificate is good for the name of this Mac and for nothing else, so not even a thief could pass for your
bank with it. After that it is as from outside: a link that works once, and your face.

An iPhone gets news from iOS 16.4 on, and they lead to the right chat reliably from 18.4 on. In the settings one can send a
test, see what the service of Apple has answered to the last one, and read what to look at in iOS when nothing comes. When the phone does not
get through, the page says where the way ends, at the internet, at Tailscale, at the address or at the Mac itself, and what helps.
It goes on by itself as soon as the Mac answers, and hands over what it has written down meanwhile. “Phone and access” lays
that beside what the Mac has noticed itself and says on which side the fault was. All of it stays on your Mac, for a week.
“Try the way” there does the same from the other end: the Mac goes to its own address as a phone would, with the app of
Tailscale and without it. Closing the access leaves the address to this Mac, giving it up makes the next one another.

The page keeps a copy of itself on the phone, so from the second time on it opens at once, also while the Mac is busy or away.
The very first opening from the Home Screen has none yet and needs an answer. If the iPhone says "This Connection Is Not
Secure" then, nothing is wrong with the address: it says that whenever a page has not come at all. Swipe Gorynych away in the
app switcher and open it again. “Phone and access” tells when a phone could not get in during the last day, for how long and why.

## Without your phone, or at a computer that is not yours

While the phone is with you any computer will do. “Connect a device” on the phone shows ten letters, and they are typed over there at the
address of your Mac. In an hour that computer has forgotten you, unless you say on the phone that it stays.

For the day on which the phone is gone, set a password in the app, “Settings”, “Phone and access”, “Getting in without your phone”, and put
the eight recovery codes on paper. The password alone lets nobody in. With a phone at hand that one asks whether it is you, and which
number stands on the other screen; without it one of the codes does. Whoever comes in with a code is asked first what was lost, and it is
disconnected on the spot. If a phone has let in other devices, they are named before you take it off the list. And every new device is told of, on the Mac and on
your phones, however it has come in.

## How it is built

A Rust core that knows and decides everything, a service around it that listens on the Mac only, and one page in React that the window of the app, a
browser and a phone show alike. Whatever is foreign, large or far away is done by a small program of its own. `docs` explains all of it, for people
and for agents:

| You want to | Read |
| --- | --- |
| know what runs, and what happens after “Send” | [docs/architecture.md](docs/architecture.md) |
| know why it is like that, and not simpler | [docs/decisions.md](docs/decisions.md) |
| know what becomes of your chats after a restart, a crash or on a full disk | [docs/how-it-works.md](docs/how-it-works.md) |
| change something | [docs/README.md](docs/README.md), the map, and [docs/how-to/](docs/how-to/README.md) |
| test it | [docs/testing.md](docs/testing.md) |
| make a version | [docs/releasing.md](docs/releasing.md) |

Whoever works on it, a person or an agent, begins with [AGENTS.md](AGENTS.md). You need Rust, Node 24 and pnpm, for the whole app also Go and cmake:

```sh
scripts/build.sh            # dist/gorynych, the service without a window
dist/gorynych serve         # reachable from this Mac only. It prints its address
dist/gorynych link          # a link that connects one browser, once, for 5 minutes
packaging/macos/bundle.sh   # dist/Gorynych.app and dist/Gorynych-macOS.zip
```

## Not there yet

What comes next stands in [ROADMAP.md](ROADMAP.md). Known gaps:

- Antigravity does not tell who has said what. When it has shortened a conversation, what was said in a terminal cannot be shown
  here. The chat says so, and the agent knows it all the same.
- The sign-in to Tailscale ends after half a year. The settings say so two weeks before, and nothing else does.

Anthropic, OpenAI and Google have nothing to do with this project. What comes from others is named in
[THIRD-PARTY.md](THIRD-PARTY.md). The code is under the [MIT license](LICENSE).
