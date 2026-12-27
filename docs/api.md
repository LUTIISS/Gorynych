# The contract between the core and the page

The core is a Rust service on the Mac. The page is a React app that the core serves. Types live in
`web/src/api/types.ts`; this file says how they are used.

[How a chat works](#how-a-chat-works), then every request: [reading](#reading), [live](#live), [changing](#changing). Then one thing after
another: [working together](#working-together), [conversations from a terminal](#conversations-from-a-terminal), [copies](#copies),
[the profile](#the-profile), [the library of skills](#the-library-of-skills), [pictures and files](#pictures-and-files),
[files that a chat speaks of](#files-that-a-chat-speaks-of), [what has changed](#what-has-changed),
[files that go back](#files-that-go-back), [the folder of a project](#the-folder-of-a-project), [overviews](#a-project-from-above-and-a-chat), [speech](#speech), [notices](#notices),
[windows](#windows), [from outside](#from-outside).

- Times are ISO 8601 strings in UTC. Ids are opaque strings.
- Every request except `GET /api/hello`, `POST /api/pair`, those under `/api/face`, three with which two Macs meet ("Other Macs") and three
  for whoever wants to come in ("The entrance") needs the cookie of a connected device. Without it the answer is
  `401 {"code":"not_connected"}` and the page shows how to connect.
- Browsers on the Mac open `http://<street>.gorynych.localhost:<port>`, and the street is another one after each start of the app
  (`Server::home`). A cookie goes to every port of a name, so under plain `localhost` any other local server would be given the key. And while
  the app is closed a program of somebody else may take its port: what that leaves behind in the browser stays with the old name. Under
  every other name there is one page in plain words that says how to get in, no cookie counts, and a link is refused. Without an app
  (`gorynych serve`) the name stays the same.
- At this door only programs of the account are let in under which the service runs, also with a right cookie: `other_account` (403), and
  a page in plain words (`whose.rs`). Only a Gorynych of another account may knock, see "Other Macs". It is found out once for each connection, and one that is refused is closed.
- The window of the app shows its key in `User-Agent`. It is not a device and is not in the list, and nobody asks it whose it is.
- A request that changes something carries `Content-Type: application/json` and `X-Gorynych: 1`.
- A refusal is `{ "code": string, "problem": string }`. `problem` is text for the person, in the language of the app. With the
  code `bad_key` it is not: what a browser has sent for a face does not fit, and the page has words of its own for that.
  `no_room` (507) is a disk that is full. Most have the code `refused` (422), and their words are enough. The others: `foreign_page` (403)
  for a change that comes from a page of somebody else or without `X-Gorynych`, `wrong_address` (421) under a name that is not ours and for a
  link that is opened under `localhost`, `bad_link` (410) for a link that was used or is too old, `not_found` (404) for no such request.

## How a chat works

A chat belongs to a project (a folder) and has one or more **members**. A member is one subscription with a
conversation of its own, and it stays on that subscription for good. All members work in the same folder, at the
same time. A message names who should answer it (`to`), one member or several. Before a member answers, the core
tells it what the others said since its last turn, so everybody knows the whole chat.

What is said while everybody it is for is at work waits in the line of the chat (`Chat.line`, see "Working together"). When one of them
is free, it is an event of the chat at once, and whoever is still busy has it in a queue of their own (`Member.queued`).

### What an agent may do without asking

The person chooses a mode for each member. The programs have modes of their own, and what they still ask about comes to
the core, which answers for the person as far as the mode goes (`crates/core/src/risk.rs`):

- `ask`: every edit and command is asked about.
- `edits`: edits inside the project are made at once, commands are asked about.
- `auto`: also commands, except those that could do harm that is hard to undo or that leave this Mac: `sudo`, deleting
  outside the project, `git push`, publishing, keys, scripts that come from the net and go right into a shell. Whatever has a name in
  `beyond` below is asked about, also when a script of the project does it, but for a commit, a package, a page and a key that stays here.
- `full`: nothing is asked but questions and the approval of a plan. No mode answers those. What is beyond the boundaries of the
  person is refused, see "How far an agent goes".
- `plan`: only looks and writes a plan. When it is approved, the mode from before it comes back; a chat that has begun
  with a plan goes on with `auto`.
- `program`: as the program itself is set up.

A tool of a connected server (MCP) says only by its name what it does, and the first word decides: `get_file` looks, `delete_list`
does not. One that looks is allowed from `auto` on, any other is asked about, and then `always` of the `ask` is its name, `server/tool`. A
yes with `always: true` allows it for good, in every mode but `plan`: the name goes into the setting `allowed`, a list that the person can
shorten in the settings.

`light: true` of an `ask` says that one may say yes to it from far away, with nothing of the chat before one's eyes: a commit, a push of a
branch of its own, a draft, a package, an edit inside the project (`is_light` in `crates/core/src/risk.rs`). It can be taken back and
wants nothing of anybody else. What is beyond the boundaries never is, nor what could not be read. Only the companion on the desktop goes
by it.

What the core answers at once is not told, only the action itself is. An `ask` that was open already when the mode was
changed ends with an `ask_done` with `auto: true`. A
change to a wider mode also answers what has been asked before.

### Which model, and how hard it thinks

The programs name both, and nothing here goes by a list of our own. `Account.models` says for each `Model` which `levels` it has, from the least
on, which one it takes by itself (`usual`) and, with Claude Code, how it is called in answers (`full`). `Account.usual` is the model that the
program takes by itself. Both are as the program is set up on this Mac: whoever has `xhigh` in the settings of Claude Code sees that here.

Three things decide, and the first that says something counts, for the model and for the effort each by itself:

1. what was chosen for a member: `Member.model` and `Member.effort`;
2. what the person usually wants: the setting `minds`, `{ "claude": { "model", "effort" }, "codex": …, "antigravity": … }`. The effort holds from
   the next message on, in every chat that has none of its own. The model is for new chats;
3. what the program does by itself.

**A conversation that has begun keeps its model** until the person names another one there. That one reads all of it again, which counts against the
limits, and Codex may make a summary of it first. So no setting, no update and no other chat changes the model of an old conversation.
`Member.keeps` is what it goes on with by itself: the model that it has, and its effort as long as nobody has ever said which to take. For a
conversation from a terminal, or from before 0.17, it is read from the end of its file when somebody opens the chat, so it may come a moment later
with a `chat`.

A model that does not have the level that is wanted takes the next one below it. The core tells the program and the page says it beforehand,
by one rule (`crates/core/src/mind.rs`, `web/src/mind/mind.ts`).

A change counts from the next message. No program is started anew for it, so whatever it has going in the background goes on. `later` says that
an answer is still being written with what was there before.

What has really worked is said by the program. `Member.works` is that while it writes. When an answer is over its `turn` has `works`,
`{ model, effort? }` in words for people: they stand there long after the model has gone. Where the program took something else than it was
told, a `note` says so, once for each choice. Answers that come from a terminal with Claude Code have `works` as well.

Up to 0.16 there was no effort, and a new chat took the model of the last one. With the update that model has become the usual one, once, and
the setting `mindsAreNew` is `true` until the page has said that there is something to choose from.

### How far an agent goes

The mode says whether an agent asks. `Bounds` say where its work ends and what it leaves alone (`crates/core/src/bounds.rs`):
`{ finish?, never?, words? }`.

- `finish` is the line: `files` (changed files, nothing is committed), `commit` (on a branch of its own), `branch` (that branch on
  GitHub), `draft` (a draft pull request) or `ready` (one that is ready for review). `task` means that there is none and the task
  says it, as without anything. Merging is beyond every line.
- `never` is what it leaves alone, by name, `true` or `false`: `main` (no commit and no push on the main branch), `lose` (whatever
  cannot be brought back), `keys` (files like `.env`), `comments` (words in the name of the person), `publish`, `money`, `packages`
  (the dependencies) and `web`. The first six come along with a line, and the last two are off until somebody wants them.
- `words` is what is fine and what is not, as the person has written it, up to 4000 characters.

They are set for everything, for a project and for one chat: `State.bounds` is `{ everywhere, projects, chats }`, the last two by
id, with only those in it that have any. The `finish` of a chat goes before the one of its project, and that before the one of
everything, and so does each name of `never`. The `words` of all three are told, the nearest last. Every change comes as
`{ type: "bounds", bounds }`, all of them.

A member is told with its next message, once in its conversation and again when something has changed. It hears that this is the
go-ahead of the person for these steps, because many people have a rule for their agents that nothing is committed without one, and
that the last line of an answer says where the work stands. Whoever checks the others (`Chat.check`) has nothing to finish.

The core also compares what an agent wants to do with them (`crates/core/src/risk/acts.rs` says what a command does):

| Mode | Within the boundaries | Beyond them |
| --- | --- | --- |
| `full` | goes on | is refused: an event `refused`, the agent hears why and goes on with the rest |
| `auto` | goes on, also the steps up to the line that this mode asks about otherwise | is asked about; `beyond` of the `ask` says what of it is too much |
| `ask`, `edits`, `plan` | as without them | is asked about, unless the settings of the program itself allow it |
| `program` | as the program is configured | only what the program asks about by itself is asked about |

`beyond` is a list of `commit`, `commit_main`, `push`, `push_main`, `draft`, `ready`, `merge`, `write`, `publish`, `lose`, `packages`,
`keys`, `web` and `unclear` (a command that could not be read), the furthest at the end. For `auto` and `full` Claude Code and Codex
are started with a hook that tells of everything they are about to do (`crates/core/src/gate.rs`), whatever their own settings allow.
It comes with the start and stands in no settings, the hooks of the person go on beside it, and without an answer nothing is done.
Codex has it in every mode but `full` and `program`, also without boundaries: it opens any file without asking, so there it is asked about
before it opens a key or a login of the person.
Beside that:

- Claude Code has rules that ask, for whoever has switched off all hooks. These also reach one that is at work when boundaries are set.
- Codex has a sandbox in which files with keys are closed and searches are switched off. One that does not take the hook says so with
  a `note` in the chat: then only what it asks about by itself is held.
- Antigravity knows no such hook. What the person has allowed for good in it, it does without a word, and it does not ask before it
  reads a file or a page, so there `keys` and `web` are only told.

`money` is only told everywhere. A script of the project is looked into, one of `package.json`, a `Makefile` or a `justfile` too. An alias of git,
a shell that waits for what is typed into it and another agent that is started to ask nobody count as `unclear`. What a program does
inside nobody can see.

What was refused can be allowed after all: `POST /api/refusals/:id`. The agent hears it as a message of the person, in which the
command stands in quotes, and there is an `ask_done` with the same id. Once: until that message is answered, and each step one time.
With `always` the boundaries of the chat are moved so far that it fits, which is not possible for `merge` and `unclear`.

### The switch that cuts the net off

`State.net` is there when there is something to say about it (`crates/core/src/cut.rs`, `tunnel.rs`):

- `cut` is `{ since, by }`: every program of the agents is held where it is, with all that it has started, and none begins. `by` is `person` or
  `vpn`. What is said meanwhile stands in the chat, and its member is `idle` with the message in its queue. When the net is open again
  everybody goes on with the same answer. A request that would start a program, like `again`, is refused with the words for it.
- `vpn` is `{ kind, isThere }`: nobody goes out without that VPN. It is known again by its tunnel: `whole`, everything goes through it, or
  `beside`, it leads into one network. When it is gone the net is cut by itself, and opened when it is back. What the person has cut stays so.

- `lock` is `{ closes, holds }`: macOS itself lets nobody on this Mac past the VPN (`lock.rs`, `lock.sh`). `closes` is `agents`, which are Anthropic and
  OpenAI, or `all`. `holds` is false when nobody has tried it for minutes, or somebody got past. The core only sees it: it belongs to the whole
  Mac, and may have been put up from another account.

Every change comes as `{ type: "net", net }`. The way to a phone, the containers of Docker and whatever was not started from here are not held by
a cut. The lock is in the way of everybody.

### What a folder brings

A project can bring things that a program starts by itself, or that let it do something without a question: hooks, commands that fetch
a key, servers, variables, rights. In a terminal the programs ask once whether the folder can be trusted, and in the way they are
started here they ask nobody. So the core looks into the folder before every message (`crates/core/src/trust.rs`), and what nobody has
allowed stays away: the program begins at once and works without it. `GET /api/chats/:id/trust` says what there is for the programs in
this chat, `Brought`: `{ state, version, things }`.

- `state` is `open` (there is nothing, or all of it is allowed), `asks` (the programs work without it and the person has not said
  anything yet) or `without` (the person wants it so).
- Each of the `things` is `{ of, kind, name, what, file, isNew, isGrave }`: `of` names the program, `file` is where it stands, `what` is
  the command, the address or the names of the variables, as they are written there. `kind` is one of `hook` (`name` is the moment),
  `helper` (`name` is the setting), `variables`, `rights`, `server`, `plugin`, `skill` (one that runs something as soon as it is called, or
  an agent with rights of its own), `settings` (everything else that is not known to be harmless) and `unreadable`. `isNew`: nobody has
  allowed it. `isGrave`: it takes the conversation somewhere else, or it is a hook that answers for the person. New ones stand first, and
  of these the grave ones.

`POST /api/chats/:id/trust` with `{ version, allow }` is the answer, and it says how it is now. It is only good for what was seen: with
another `version` nothing is kept, and the person has to look again. A yes is for these very commands, with the scripts of the project
that they name, and it is kept for the project: another working copy with the same ones asks nothing, a branch with another one does, and
less than before never does. A no is for what is new there. Both count from the next message on.

What was there when the first version that asks was started is allowed where somebody had worked before, and also what lies in a folder
that the person trusts in a terminal, when it is seen for the first time. The home folder brings nothing, its settings are the person's.
`GET /api/trust` lists the projects about which something was answered: `{ projectId, state, version, things, how?, at?, elsewhere }`,
with what lies in the folder of the project now, `how` a yes has come (`person`, `earlier` or `terminal`), and how much more is allowed for
its other branches and working copies. `POST /api/projects/:id/trust` with the same words answers for all three programs, and there a no
takes back everything that was allowed in this project. After an answer, and when a message finds something else in the folder than
before, comes `{ type: "trust", projectId }`. None of this goes into a copy of the chats.

### What the person has not seen

`Chat.unread` is true when an answer has ended or something was asked after the last event the person has looked at.
The page sends `POST /api/chats/:id/look` with the greatest `seq` on the screen, while the chat is really in front of the
person. Whoever writes has read. `Chat.outcome` is how the last answer has ended.

### Going back

The person can change a message that was answered long ago, or have it answered once more. What came after it is never lost: it is
put aside as another version, and leaves the events of the chat. `Chat.versions` says where there are several:
`{ seq, memberId?, ways: (string | null)[] }[]`, `ways` from the oldest to the newest, and `null` is the one that stands there.

- Without `memberId` these are versions of the message `seq` itself, and with each comes everything after it: `instead` in
  `POST /api/chats/:id/messages` makes a new one.
- With it these are the answers of one member to the message `seq`: `POST /api/members/:id/answer` makes a new one. The answers of the
  others stay. What was said after them belongs to the answers that stood there then, and comes back with them.

`GET /api/chats/:id/ways/:way` shows the chat as it is in another version, `{ from, events, versions }`: the events with a `seq` from
`from` on, in place of those that the chat has from there. In these `versions` an empty name leads back to the chat as it is. Nobody is
stopped by looking, and no other device sees it. The version counts from the moment when something is done in it: `way` goes along with
the request, or stands alone in `POST /api/chats/:id/ways/:way`. Whoever is in the middle of an answer that is put aside by
that is stopped first, and the page says so before. A message that is said there waits in no line. The line of the chat stays
where it is and goes on after it.

Where a chat works, and what has become of its files, is so in every version of it, so `moved` and `returned` are never put aside. An answer
that has broken off with the app goes on
by itself only in the version that counts.

A message that was read in the middle of an answer can be put aside too. Then the `read` stays in the chat, there is no message
under its `of`, and the answer has ended at this place.

`Chat.turned` changes whenever something before the end of the chat has become another one. Then the page reads the events
anew, and until they have come it shows what it had.

Every program goes on with a copy of its conversation that ends where the chat does now, and the conversation itself stays for
whoever comes back. A chat that is older than this, or a conversation that was compacted since, has no such place: then the program is
told in words what was said.

A new chat can begin with a part of this one, and both go their own ways from there. Its agents remember what they knew then, an
answer that is still being written stays in the first chat, and nothing in the new one begins by itself. Nobody goes further by
themselves there than in the first one: its boundaries are the same. `Chat.branch` is
`{ chatId, seq, end }`: the chat it comes from, the last message there that both have (0 for none), and the last event here that comes
from there. The first message in it gives it its name.

**The files stay as they are**, unless the message says which of them go back: `returns`, see "Files that go back". Every member hears once
which of them were changed on the way that was left and have stayed, that commands were run there, and which ones the person has put back. So
"What has changed" still says whose the lines are that were written there. The overview of the chat loses the lines that came from there,
and is written anew from what stands there now.

## Reading

| Request | Answer |
| --- | --- |
| `GET /api/hello` | `{ connected: boolean, needs: null \| "make_key" \| "show_face" \| "link_or_face", guest? }`, see "From outside" and "The entrance" |
| `GET /api/state` | `State` |
| `GET /api/chats/:id/events?limit=100` | `Passage`: the last events of a chat. With `before=SEQ` those before an event, with `after=SEQ` those after it, and with `around=SEQ` one half before it and the other from there on, see "A place far up in a chat" |
| `GET /api/chats/:id/ways/:way` | `View`, see "Going back"; changes nothing |
| `GET /api/folders?path=PATH` | `FolderList`; without `path`, the home folder, with the drives of the Mac at the end. `path` may be written as in a terminal: `~/site`, `Мои\ проекты`, or relative to the home folder |
| `GET /api/folders/find?q=WORDS` | `FolderList` with up to 40 folders whose names have all the words, projects with git first. `path` is the home folder. Takes up to 1.5 seconds |
| `GET /api/context?project=ID` | `ContextFolder[]`, see "Folders with context"; without `project`, all there are. Waits up to 8 seconds for a drive that sleeps |
| `GET /api/projects/:id/skills` | `Skill[]`, see "Working together" |
| `GET /api/projects/:id/digest` | `Digest`, see "A project from above, and a chat" |
| `GET /api/chats/:id/brief` | `Brief`, see "A project from above, and a chat" |
| `GET /api/chats/:id/traces` | `Traces`, see there |
| `GET /api/chats/:id/trust` | `Brought`, see "What a folder brings". A drive that sleeps takes seconds |
| `GET /api/trust` | `Trusted[]`, see there |
| `GET /api/projects/:id/trees` | `Tree[]`, empty without git |
| `GET /api/sorting` | `Sorting[]`: chats that stand in a folder full of different things and are about one of them, see "Sorting chats into projects" |
| `GET /api/projects/:id/worktrees` | `Worktrees`: the same with everything that has to be known before one of them may go, see "Working copies" |
| `GET /api/projects/:id/history?most=100&everybody=true` | `History`, see there |
| `GET /api/projects/:id/history/:hash` | `HistoryChanges`: what this commit has changed, file by file |
| `GET /api/projects/:id/history/:hash/change?path=PATH` | `{ change }`: what it has changed in one file, as git writes it, up to 200,000 letters |
| `GET /api/projects/:id/tasks?anew=true` | `Tasks`: all that are open in its repository |
| `GET /api/tasks?anew=true` | `Tasks`: those that are on the person, from every repository |
| `GET /api/tasks/text?url=ADDRESS&anew=true` | `TaskText`: one task with everything that is written in it |
| `GET /api/tasks/picture?url=ADDRESS` | a picture out of such a text, as it is |
| `PUT /api/tasks/mine` | `{ url, mine }`: puts the person on a task on GitHub, or takes them off it. The whole team sees it |
| `GET /api/boards/:id?view=ID&all=true&anew=true` | `TeamBoard`: the cards of the person, with `all` everybody's. Without a `view` it is the first one of the team. With `none` as the id what stands on no board |
| `GET /api/projects/:id/notes?q=WORDS` | `Note[]`, up to 40 |
| `GET /api/limits?days=7` | `Spent[]` |
| `GET /api/devices` | `Device[]`, guests first. `endsAt` is there for a guest, see "The entrance". `by`: the device whose link or yes has let it in, also when that one is gone from the list. `brought`: whoever has come by its links, and by theirs (`crates/core/src/let_in.rs`). A lost phone may have let in somebody else, so the page asks about them |
| `GET /api/outside` | `Outside`, see "From outside" |
| `GET /api/outside/pauses` | `Pauses`, see "From outside" |
| `GET /api/push` | `{ key, on, refused, last? }`: what `applicationServerKey` has to be, whether news come to this device, whether the person has said no there, and what has become of the last one, a `Sent`: see "Notices" |
| `GET /api/push/phones` | `{ id, name, on, last? }[]`: the devices that get news, or have got some |
| `GET /api/app` | `{ version, window?: { atLogin, notices?, keys?, aside? }, update?: Update }`; `window` only in a window of the app. `notices` is whether macOS shows them, missing while the person has not been asked. `keys` is whether the ones that call the companion on the desktop work: `false` when another program has them, missing while nobody wants them. `aside`: that companion has stepped aside, because somebody else sees the screen as well |
| `GET /api/files/:id?small=true` | the bytes of a file, see "Pictures and files" |
| `GET /api/chats/:id/papers` | see "Files that a chat speaks of", as all that follow with `papers` |
| `GET /api/chats/:id/changes?path=PATH` | `Changes`, see "What has changed" |
| `GET /api/chats/:id/before?seq=SEQ&way=WAY` | `FilesBefore`, see "Files that go back"; changes nothing |
| `GET /api/before` | `{ bytes }`: how much room it takes to remember files before messages |
| `GET /api/sessions?project=ID` | see "Conversations from a terminal" |
| `GET /api/copies` | see "Copies" |
| `GET /api/library` | see "The library of skills" |
| `GET /api/search?q=WORDS` | `Found`: titles and messages, those in the trash last. Letters may be large or small, "ё" is "е" |
| `GET /api/search?q=WORDS&chat=ID` | `Found`: every message of this chat with these words, the newest first, up to 500, and no title |

### What an agent has done

A `tool` event is `{ id, name, title, about?, whole?, detail?, failed }`, and what is going on right now (`Live.tool`) has the first
five of them:

- `name` is what the action is called, in the language in which it was written down. `title` is the fact about it in one line: the
  command, the file, the address, up to 300 letters.
- `whole` is all of it where the title says less: a command that is longer or has several lines, what a helper was told, the text of
  a message. Only of more than 60,000 letters the middle is left out.
- `about` is what the agent says that it is for. Claude Code has such a sentence for nearly every command, and the person reads it
  in place of the command, which lies under it. It is only the word of an agent. So the boundaries, the modes and everything else
  that decides look at the command, and an `ask` and a `refused` have no such sentence.
- `detail` is what came of it: what a command has printed, or what was changed in a file.

Up to 0.13 neither `about` nor `whole` was kept, and of a picture from a terminal only the word that there was one. Such a chat gets
all of that from the file of its conversation when it is opened for the first time, as long as Claude Code still has that file.

### A place far up in a chat

`Passage` is `{ events, more, later? }`, the oldest event first and at most 500 of them: `more` says that there are older ones, and `later`
that there are newer ones, which is said only with `around` and `after`. What the search has found may be tens of thousands of events above
the end. The page then asks for what is `around` that one, shows it apart from the end that it holds, and reads on with `before` and `after`
until both have met. An event that has gone from the chat still has its surroundings.

A chat on another Mac is asked for in the same way. When the Gorynych there is older than this, it does not know these two words and gives
the end of the chat, without `later`. Then the page goes up step by step with `before`, as it did up to 0.15.

## Live

`GET /api/stream?after=SEQ` is Server-Sent Events. Each `data:` is one `Push`. The first is always `snapshot`: the
whole `State`, the answers being written right now, and `lastSeq`. With `after`, every stored event with a greater
`seq` follows, then live ones. Stored events have the SSE `id` equal to `seq`, so nothing is lost or doubled after
a break: merge by `seq`. When more than five hundred were missed, as after an hour of work or after adding everything from a terminal, or more than four megabytes, none of them
follows and the `snapshot` has `anew: true`: the page forgets the events it holds and reads the open chat again.

`live` is a piece of the answer being written. `at` is its place in the text of that `block`, counted in UTF-16
units (JavaScript string length). A piece that starts before the end of what the page has is cut to the new part;
one that starts after the end means something was missed, and the page asks for a fresh `snapshot` by reconnecting.
When the block is finished it arrives as a stored `answer` event and its live text goes. `live_tool` says in the same way what a
member does at this moment, or `null`.

Everything else that changes comes whole and takes the place of what the page has: `event` one that was stored, `chat` a chat with its
members, `account` a subscription, `settings`, `roles` and others all of their kind. `chat_gone` and `account_gone` have only the `id`. The
others stand where their thing is explained, and `Push` in `web/src/api/types.ts` has all of them.

When nothing has happened for 15 seconds, an event with the name `alive` comes, with nothing in it to read. So a page that has heard
nothing for 25 seconds knows that something is wrong. It leaves the stream open and asks `GET /api/hello` over and over, without
calling off the question before: when the stream speaks first, the line was only slow, and when a question is answered first, the
stream is dead, and the page opens another.

iOS closes the connection in the background. On `visibilitychange` to visible and on `online` the page reconnects
with the last `seq` it has. On the Mac itself nobody cuts the line, so a page there goes on with a stream that has spoken
within the last 20 seconds: a `snapshot` is long, and all that is seen would be drawn anew each time a window comes to the front.

`update` tells of a newer version of the app that lies on this Mac: `Update` is `{ version, problem? }`. Without a problem
it is ready, and `POST /api/app/update` changes to it. It comes when it is found, and right after every `snapshot`. With the setting
`updates: false` the app does not ask in the net for one.

### Who looks

The page of a window that was closed stays open and goes on listening, for days. So a page gives itself a name and says whether
it can be seen: `GET /api/stream?page=NAME&seen=true`, and `POST /api/page` whenever that changes. While no page can be seen, no
program is started to ask for limits, and nobody looks into the terminals. A page that says nothing is taken for one that is seen.

### What agents leave running

`State.left` is `Left[]`: what an agent has started and what goes on although nobody of ours is above it any more, a server or a
build that watches the files. `{ type: "left", left }` tells of every change. Each program of an agent has `GORYNYCH_MEMBER` in
its environment and hands it down, and by that such a program is known, also after a restart of the app. One is told of when it
listens at a port or holds more than 50 MB. Nothing ends it but `DELETE /api/left/:id`, or the person at the quit of the app.
There the app also asks about the servers that are still under an agent which has finished: they would go on without it.

### Servers and containers of a project

`GET /api/projects/:id/servers` is `Servers`: `{ runs, rests, agents }`. It is looked up anew each time, in some hundredths of a second, so a page
asks every few seconds while somebody reads it.

- `runs` are `{ id, name, command, folder, ports?, since, memory, processor?, chatId?, kept?, isKnown, hasLog }`: what agents of this project have
  started, and what the person has started in a terminal in its folder or in one of its working copies and what listens at a port. The latter has
  no `chatId`. `memory` counts everything it has started, `processor` is percent of one core since the last question.
- `rests` are `{ kept, name, command, folder, chatId?, at, isKnown, hasLog }`: up to twelve that have run here and can be started again, the
  latest first; whatever runs does not count. How is read out of what macOS keeps of a process: the program, its words, its folder and a few names
  around it like `PORT`. One with a key or a password among its words is not kept, and the page shows `...` there. npm writes a title over its words, so
  its command is that title, and which npm it was tell the programs under it. Nothing that stands in a chat ever becomes such a command.
- `agents` are `{ chatId, memberId, memory, processor? }`: the programs of the agents themselves, without their servers.

`isKnown` says that the person has started exactly this from here once: the program, every word, the folder and what stands around it. Before that the
page shows the whole `command` and the folder, and sends `agreed`. A restart ends nothing that could not begin again. What is started from here goes on
when the app ends, and what it says is kept, up to 4 MB: `GET /api/projects/:id/servers/:kept/log` is `{ said }`, the end of it without colours and as the
server has written it, keys included. It goes when the server is forgotten or its project removed, and has ended. Docker, OrbStack and their like are never among them, because every project stands on them.

`GET /api/projects/:id/containers` is `Containers`: `{ docker, hasCompose, all }`. It asks the program `docker` and takes a second or two. `docker`
is `missing`, `off` or `on`: one that does not run is not asked and never started. `all` are `{ id, name, image, group?, ports?, runs, isIll,
memory?, processor? }`: those that `docker compose` has made in a folder of the project, and those that have a part of one inside.
`GET /api/projects/:id/containers/:container/log` is `{ said }`, the last thousand lines of what one has written.

### A site of this Mac on another device

On a phone `localhost` is the phone. So the page asks with `POST /api/sites` `{ project, port, way? }`, and `{ url }` is an address at which this device sees
what a server or a container of that project shows at that port. Everything else that listens on this Mac is refused, and so are a guest, another Mac
and a browser on the Mac itself, which opens the site at its own address. It takes a second or two when the way has to be opened first.

The address is that of the page with the port 8443, which is open only while somebody looks and an hour longer. It holds a ticket, good once and for
a minute, that becomes the cookie `__Host-gorynych-site`, good for a day at most and only as long as the device may be here. Neither opens anything of
`/api`, and the cookie of the page opens no site. A browser sees one of them at a time, because each wants to begin at the root of its address. The next one
clears what the last one has stored there, and a tab that was left open with the last one asks the next one from then on.

The site hears a browser of this Mac: `Host`, `Origin` and `Referer` say `localhost`, as servers for work in progress want it, live pages
(WebSocket) included. It hears of no cookie of ours, and what it says about cookies of our name, about certificates or about the storage of the
whole name does not reach the browser (`apps/server/src/passing.rs`). A server that speaks HTTPS itself is not reached. A worker of a site
(`navigator.serviceWorker`) is answered with 404, so a site cannot be tried without a net on the phone: it would stay and answer in place of the next one.

### Room on the disk

`State.room` is there only while less than 2 GB are left or something waits: `{ left, waiting }`, in bytes and in events. Then
`{ type: "room", room }` tells of every change, with `null` when all is well again. What an agent says while the disk is full
comes to the pages as always and waits in the memory of the Mac, with the `seq` that it will have. Until it is written down every
request that writes something is refused with `no_room`.

### When an answer breaks off with the app

What is being written is noted down every other second, so after a sudden end the chat has it as well. The answer ends with a
`turn` that has failed, and goes on by itself: after an update of the app always, after a sudden end within an hour, and after a
restart of the Mac within an hour of the sign-in and a day of the end. After those two only once for the same message. One member
begins after another, and until its turn has come its state is `starting`, so the line of the chat waits for it. It does not go on
when the person has closed the app, nor with the setting `goOn: false`: then there is `POST /api/members/:id/again`.

### How the app itself is

Nobody keeps an eye on it. The page asks every five seconds while the person looks at that place, and not at all otherwise.

- `GET /api/health` is `Health`: `{ since, programs, parts, isTight }`. `programs` are those of the agents, each
  `{ memberId, chatId, since, memory, processor?, silentSince?, restsUntil? }` with everything that it has started. `memory` is in bytes,
  `processor` in percent of one core since the last question, so the first answer has none. `silentSince` is there when somebody at work
  has not said or done anything for ten minutes and no processor is busy with it either. `restsUntil` is there when it has finished: it is
  closed then. `parts` are ours: `{ what: "app" | "window" | "tunnel" | "ear", memory, processor? }`. `isTight`: macOS is short of memory.
- `GET /api/health/disk` is `Disk`: `{ left, places: { what, size }[], spare }`, the largest first. `spare` comes back by itself when it is
  needed again.
- `GET /api/health/troubles` is `Mishap[]`: `{ at, times, problem?, chatId?, memberId? }`, what has gone wrong in the last seven days, once
  for all the times that it was the same. Without `problem` the app itself has ended all of a sudden. Then the log has what macOS says about
  it as soon as there is a report: the signal, the thread, and the places of the code (`crates/core/src/fallen.rs`).
- `GET /api/health/report` is `{ report }`: all of it and the last lines of the log in words, for whoever repairs this. In English, and
  without anything that says whose Mac it is. With `?fall=AT` what is known of that fall stands before it, and with `&whole=true` also the
  command at which it was. That one is a word of a chat, so only the person puts it in. At its end stand the last steps of the app
  (`crates/core/src/trail.rs`): which request came, who was told to do what, which program began and ended, and nothing of what stands in it.
- `POST /api/health/explain` lets the lightest model of the person read that report and gives `{ explained }`.

### When the app itself falls

`State.fall` is the last `Fall` as long as nobody has looked at it: `{ at, version, kind, times, trace?, steps?, hand?, explained?, seen }`. Every
change comes as `{ type: "fall", fall }`, with `null` once it was looked at. An end of which nothing is known is not told: the person may have
ended the app by force themselves.

- `kind` is `endless` (it went in circles until its stack was full), `memory`, `mistake` or `unknown`. `times`: the how-manieth within an hour.
- `trace` is what macOS has written down of it, names of functions and nothing that the person has. It comes some seconds after the start, or
  minutes.
- `steps` is what had gone on until then, the last at the end.
- `hand` is the command that was being looked through: `{ words, memberId, chatId? }`. It is written down before that begins (`in-hand` in the
  folder of the data) and taken away afterwards. A command at which this version has fallen is not looked through again: it is asked about, in
  the mode "Decides on its own" as well, so the same thing does not bring the app down twice.
- `GET /api/falls` is `{ falls }`, the last twenty with the newest at the end. `POST /api/falls/seen` marks all of them.
- `POST /api/falls/explain` with `{ at }` asks the lightest model of the person once and gives `{ explained }`. It gets what is known of the
  fall, the command as well, and nothing else.

### What was done on GitHub

`GET /api/github/days` is `GithubDays`: `{ me?, days: { day, many }[], total, at, problem?, lacks?, repair? }`, the squares of the last year on the
person's own page there, the oldest first. `gh` is asked for them at most every five minutes, or at once with `?anew=true`, and only while somebody
looks. Without a connection the last ones stay with a `problem`; `lacks` and `repair` are as with the tasks.

### When the page does not open

`/state` is a page that the service writes itself (`apps/server/src/plain.rs`), with nothing of the built one in it: first the chat that a
page could not show within the last day, by its name, then the last mistakes with what to do about them and their traces, the report, the
log (`/state/log`), what lives, and every chat as plain words at `/state/chat/:id`, where one can go on writing, answer who waits with a
yes or a no, and stop who works. `/state/chat/:id/markdown` is one chat to take along. Whoever may not see the usual page sees nothing
here either. When the core does not answer within four seconds the page comes without the chats and says so. In the app it is behind
“Help”, “What Is Broken…”.

## Changing

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/chats` | `{ key, projectId, members: NewMember[], text?, files?, folder?, bounds?, begun? }` | `Chat`; `text` and `files` go to all members |
| `PATCH /api/chats/:id` | `{ title?, archived?, deleted?, check?, stage? }` | `Chat`; `null` for `check` and `stage` ends them; `deleted: true` puts it into the trash, stops everybody in it and drops what waits; `false` takes it back |
| `POST /api/chats/move` | `{ moves: Move[] }` | `Moves`; chats go on in other projects, or in working copies of them, see "Moving chats" |
| `DELETE /api/chats/:id` | | `{}`; for good, and only out of the trash. Everybody hears `chat_gone` |
| `DELETE /api/trash` | | `{}`; all of it, for good |
| `POST /api/chats/:id/messages` | `{ key, text?, files?: string[], to: string[], offered?, now?, begun?, instead?, way?, returns? }` | `{ seq }` when it is said, `{ waits, chat }` when it stands in the line, under the key it was sent with; words, files or both. `offered: true` for a quick reply that is sent as it stood there, `now: true` for what is to go into the running work. `instead` is the `seq` of a message whose place this one takes, and `way` the version of the chat that it is said in: then it is always said, see "Going back". `returns` are files that go back before anybody hears it, see "Files that go back" |
| `PUT /api/begun/:id` | `{ chatId?, words, files?: string[], choice?, version, seen? }` | `Begun`, see "What was begun and not sent" |
| `DELETE /api/begun/:id` | | `{}`; it is not wanted any more |
| `POST /api/chats/:id/line` | `{ then? }` | `Chat`; a line that stands still goes on, with `then: true` as soon as the limit is back, and the same again takes that back |
| `PATCH /api/line/:id` | `{ text?, to?, before?, editing?, back? }` | `Chat`; `before` is the one it stands before from now on, an empty one is the end, `back: true` brings back what was taken away |
| `DELETE /api/line/:id` | | `Chat`; it is not said, and for a day it can be brought back |
| `POST /api/line/:id/now` | | `Chat`; into the running work, without stopping anybody |
| `POST /api/line/:id/first` | | `Chat`; the work is stopped, and this is what follows |
| `POST /api/chats/:id/ways/:way` | | `{}`; this version is the one that counts from now on |
| `POST /api/chats/:id/branch` | `{ key, seq, answers?, only?, way? }` | `Chat`, a new one that begins with what stands before the message `seq`, with `answers: true` also with this message and the answers to it. `only`: with this member alone |
| `POST /api/chats/:id/papers` | `{ seqs: number[] }` | which files are named in these events; changes nothing |
| `POST /api/chats/:id/papers/open` | `{ path, show? }` | `{}`; opens the file in its program, with `show` it is selected in the Finder. Only for a window of the app |
| `PATCH /api/chats/:id/changes` | `{ path, version, from, to, lines }` | `{ version, was }`; other lines in the place of some, by the hand of the person, see "What has changed" |
| `POST /api/chats/:id/before` | `{ key, seq?, way?, files, rest }` | `{ files, stayed?, moment }`; files alone go back, without a message, see "Files that go back" |
| `POST /api/chats/:id/before/undo` | `{ key, moment }` | the same; everything is again as it was right before they went back |
| `DELETE /api/before` | | `{}`; nothing of it is kept any more. What is changed from now on can go back again |
| `POST /api/files?name=NAME&width=W&height=H` | bytes, up to 30 MB | `Attachment`, see "Pictures and files" |
| `POST /api/files/:id/copy?width=W&height=H` | bytes of a picture, up to 3 MB | `Attachment` |
| `DELETE /api/files/:id` | | `{}`; only before it was sent |
| `POST /api/chats/:id/members` | `NewMember` | `Member` |
| `PATCH /api/members/:id` | `{ model?, effort?, mode?, role? }` | `Member`; an empty model or effort takes the choice back, see "Which model, and how hard it thinks". A mode counts at once where the program allows it (Claude Code, Antigravity), otherwise from the next answer, and `later` says so |
| `GET /api/minds/others?provider=claude` | | `HadMind[]`; who does something else than usual, and what. `anew`: as usual would be another model for a conversation that has begun |
| `POST /api/minds/everywhere` | `{ provider }` | `HadMind[]`; everybody of this program does as usual from now on, and this is what they had |
| `POST /api/minds/back` | `HadMind[]` | `{}`; they get it back, but for whoever was given something else since |
| `DELETE /api/members/:id` | | `{}`; what it said stays in the chat, and its name in `Chat.former` |
| `POST /api/members/:id/stop` | | `{}` |
| `POST /api/members/:id/again` | | `{}`; takes up its last answer, when that has broken off or was stopped. No new message appears: what comes goes on in the same place |
| `POST /api/members/:id/answer` | `{ key, seq, way? }` | `{}`; this member answers the message with this `seq`: once more, or beside the others when it was not asked. See "Going back" |
| `POST /api/asks/:id` | `{ allow, note?, answers?, always? }` | `{}`; `answers` maps a question's id to the chosen labels or own words. `always` only where the `ask` has it |
| `POST /api/refusals/:id` | `{ always? }` | `{}`; allows what was refused, once or in this chat from now on |
| `POST /api/chats/:id/look` | `{ seq }` | `{}`; the person has seen everything up to it |
| `POST /api/here` | `{}` | `{ since?, until? }`; the person is here, see "A project from above, and a chat" |
| `POST /api/page` | `{ page, seen }` | `{}`; see "Who looks" |
| `POST /api/health/free` | `{ what: "memory" \| "disk" }` | `{}`; closes the programs that only wait, or throws away what comes back by itself. Only on the Mac itself |
| `DELETE /api/left/:id` | | `{}`; ends it with everything it has started, after three seconds by force |
| `POST /api/projects/:id/servers/:kept` | `{ agreed? }` | `{}`; starts one that has run before. One that ends within a second and a half is refused with its last words. With `again` the name is the `id` of one that runs, and that is ended first |
| `DELETE /api/projects/:id/servers/:id` | | `{}`; ends it with everything it has started. With `?forget=true` the name is a `kept` one, and it is not offered any more |
| `POST /api/projects/:id/containers` | `{ ids, on, again? }` | `{}`; starts or stops these, up to forty seconds. Only those of the project. With `again` those that run are stopped first |
| `GET /api/near` | | `Near`, see "The network at home" |
| `POST /api/near` | `{ on }` | `Near`; opens the door in the network of this moment, or closes it. Only on the Mac |
| `DELETE /api/near` | | `Near`; also throws the certificate away, so every device has to learn anew to believe this Mac. Only on the Mac |
| `POST /api/near/here` | | `Near`; the network of this moment is a home as well. Only on the Mac |
| `POST /api/near/airdrop` | | `{}`; macOS asks which device nearby gets the profile. Only in the window of the app |
| `POST /api/sites` | `{ project, port, way? }` | `{ url }`; good once and for a minute, see "A site of this Mac on another device". Only from outside |
| `PUT /api/projects/:id/sources` | `{ paths?, unwanted? }` | `{}`; all folders with context of this project, up to 12, and those of the folders for all projects that it does not want |
| `PUT /api/sources` | `{ paths }` | `{}`; all folders with context for all projects, up to 12 |
| `PUT /api/bounds` | `Bounds` | `{}`; how far agents go in every project, see "How far an agent goes". What is left out is not set any more |
| `POST /api/net` | `{ cut }` | `{}`; cuts the net off or opens it, see "The switch that cuts the net off". Opened while the VPN is gone it stays open until that has been back. Refused while the VPN is gone and there is a lock |
| `GET /api/net/vpn` | | `{ sees? }`: the kind of the VPN that is there at this moment |
| `PUT /api/net/vpn` | `{ stops }` | `{ done }`; what stands still from now on while the VPN is gone: `nobody`, `agents`, `sites` (also those of Anthropic and OpenAI, for everybody on this Mac) or `everything`. The last two are a lock. To put it up or take it away macOS asks for the password in a window of its own, so that is only possible on the Mac itself, and the answer waits for it. `done` is false when nobody has given it. Refused when there is no VPN, with the reason |
| `PUT /api/projects/:id/bounds` | `Bounds` | `{}`; the same for one project |
| `PUT /api/chats/:id/bounds` | `Bounds` | `{}`; the same for one chat |
| `POST /api/chats/:id/trust` | `{ version, allow }` | `Brought` as it is now, see "What a folder brings" |
| `POST /api/projects/:id/trust` | the same | `Trusted`, or `null` when there is nothing left to be said about it |
| `POST /api/projects/:id/notes/open` | `{ path }` | `{}`; opens a note in its program. Only for a window of the app |
| `POST /api/projects/:id/trees` | `{ branch }` | `Tree`; an old branch is taken as it is |
| `DELETE /api/projects/:id/trees?path=PATH` | `{ lose? }` | `{}`; `lose` names the files that git leaves out and that go with the copy. A folder with packages takes minutes |
| `POST /api/projects/:id/digest` | `{ ifOld? }` | `Digest` |
| `POST /api/briefs` | `{ chats: string[], ifOld? }` | `{}`; begins to write about these chats, see "A project from above, and a chat" |
| `PATCH /api/chats/:id/brief` | as below for a project, with `list: "check" \| "decide" \| "left" \| "done" \| "decided"`, or `{ do: "about", text }` | `Brief`; without words the model says again what the chat is about |
| `PATCH /api/boards/:id/cards/:card` | `{ column, view? }` | `{}`; puts a card into another column on GitHub, `null` into none. `view` is the one that the column belongs to. The whole team sees it |
| `POST /api/tasks/login?moves=true` | | `Login` with the `accountId` `tasks`: signs `gh` in, or gets it the right to read boards, with `moves` the one to change them |
| `PATCH /api/projects/:id/digest` | `{ do: "add", list: "next" \| "remember", text }`, `{ do: "change", id, text?, done? }` or `{ do: "drop", id }` | `Digest` |
| `PATCH /api/replies` | `{ do: "never", words }`, `{ do: "forget" }` or `{ do: "back" }` | `Reply[]`, as they are now. `back` takes the last of the other two back |
| `POST /api/roles` | `{ name, words, mode? }` | `Role` |
| `PUT /api/roles/:id` | the same | `Role` |
| `DELETE /api/roles/:id` | | `{}`; whoever plays it plays no part any more |
| `POST /api/roles/sketch` | `{ wish, now? }` | `Sketch`: a part that a model has written out of a sentence, or changed as it says. Nothing is kept |
| `POST /api/roles/ideas` | | up to three `Sketch`, for what the person has been doing |
| `POST /api/repeats` | `{ chatId, text, to, rule, on? }` | `Repeat` |
| `PUT /api/repeats/:id` | the same | `Repeat` |
| `POST /api/repeats/:id/now` | `{ key }` | as with a message: `{ seq }`, or `{ waits, chat }`; says it at once, also one that is switched off, and the time of the next one stays |
| `DELETE /api/repeats/:id` | | `{}` |
| `POST /api/projects` | `{ path }` | `Project`; any folder but the whole disk and the app's own data, the home folder too |
| `POST /api/folders/which` | `{ name, inside: string[] }` | `{ paths }`: where the folder is that was let go over the page, by its name and what is in it. Several when they cannot be told apart, none after 4 seconds |
| `POST /api/folders/choose` | | `{ path: string \| null }`; opens the window of macOS for choosing a folder and waits for it. Only for a window of the app |
| `POST /api/projects/:id/reveal?path=PATH` | | `{}`; shows the folder in the Finder, with `path` one of its working copies. Only for a window of the app |
| `PATCH /api/app` | `{ atLogin? }` | `{ atLogin, notices?, keys?, aside? }`; whether the app opens at the sign-in to the Mac. Only for a window of the app |
| `POST /api/app/restart` | | `{}`; closes the app and opens it again. Answers that have begun go on by themselves, and nobody is asked: it is there for when the core does not answer. Only for a window of the app |
| `POST /api/log/reveal` | | `{}`; shows the file of the log in the Finder. Only for a window of the app |
| `POST /api/app/update` | | `{}`; closes the app and opens the newer version of it. While somebody works the app asks in a window of macOS first. Only for a window of the app |
| `POST /api/app/print` | | `{}`; the window of macOS for printing, with the page in it as `@media print` shows it. A browser does that by itself. Only for a window of the app |
| `POST /api/app/microphone` | | `{}`; opens the settings of macOS where the microphone is allowed. Only for a window of the app |
| `POST /api/app/slate` | `{ wish }`: `"close"`, `"app"`, `{ chat }` or `{ begun }`, both with the id of a chat | `{}`; what the slate of the companion on the desktop wants: to be closed, the window of the app, a chat in that window, or to be closed because something was said in that chat. Only for a window of the app |
| `DELETE /api/projects/:id` | | `{}`; the folder itself is never touched |
| `POST /api/accounts` | `{ provider, name }` | `Account`, signed out |
| `DELETE /api/accounts/:id` | | `{}`; never the Mac's own one |
| `POST /api/accounts/:id/refresh` | | `{}`; the news comes as a push |
| `POST /api/accounts/:id/login` | | `Login` |
| `POST /api/logins/:id/code` | `{ code }` | `Login` |
| `DELETE /api/logins/:id` | | `{}`; everybody hears `login_gone` |
| `POST /api/trouble` | `{ where, what, trace, chat? }` | `{}`; something of a page has broken, and it is written into the log (`crates/core/src/log.rs`). `where` is a short word of ours for the part, and `chat` the id of the one that was open, of which the log keeps only the beginning. Whatever looks like something of the person is taken out here once more |
| `PATCH /api/settings` | `{ name: value }` | `{}`; changes what is named, `null` forgets it. Everybody hears `settings` |
| `POST /api/voice/model` | | `Voice`; begins to fetch the model, 574 MB. How far it is comes as `voice` |
| `POST /api/voice/ready` | | `{}`, once the model is in memory: a second or two, the very first time up to 15. Sent when the person begins to speak, so that the words come soon after the last one |
| `POST /api/voice/:id?at=SAMPLE` | sound | `{ have, text?, version, done?, loading? }`; a piece of what somebody is saying, see "Speech" |
| `DELETE /api/voice/:id` | | `{}`; nobody wants to have it written down any more |
| `POST /api/voice?language=ru&words=NAMES` | a WAV file | `{ text }`; a recording as a whole, up to half an hour. A page that was opened before the app was renewed still sends that |
| `POST /api/devices/link?here=true` | | `{ url, expiresAt, letters?, lettersUntil?, guest? }`: a link that works once. It leads to the public address if there is one, with `here` always to this Mac, and with `near` to the one in the network at home. `letters` stand for a link to the public address, see "The entrance". `guest`: they bring an hour, as long as nobody says otherwise. So it is from afar, and on the Mac they bring somebody who stays |
| `PATCH /api/devices/link` | `{ guest }` | `{}`; what the letters beside the last link of this device bring. `410 {"code":"over"}` when they are over or somebody else has made a link since |
| `POST /api/push` | what `PushSubscription.toJSON()` gives | `{}`; news come to this device from now on |
| `DELETE /api/push` | | `{}`; no more of them, and the page does not ask for another address by itself |
| `POST /api/push/try` | `{ device? }` | `Sent`; one to look at, once the service has answered. To the device itself it goes after 5 seconds, so that Gorynych can be put away. Another device only from the Mac |
| `POST /api/outside` | `{ on }` | `Outside`; opens or closes the way from outside. Only on the Mac itself |
| `DELETE /api/outside` | | `Outside`; closes it and gives the address back: no phone will find the next one. Only on the Mac itself |
| `POST /api/outside/try` | | `Trial`: the Mac goes through both doors as a phone would, see "From outside". It takes 12 seconds at most. Only on the Mac itself |
| `POST /api/outside/misses` | `{ now, misses }` | `{}`; what a phone has written down while it did not get through, see "From outside". On the Mac itself it is not kept |
| `DELETE /api/devices/:id` | | `{}`; the device is cut off at once |
| `POST /api/pair` | `{ code, name }` | `{}` and the cookie |

A chat, an account and a sign-in reach the page by two ways: as the answer to its request and through the stream. The
answer may come last and still be the older one, so each carries `rev`, which grows with every change. The page keeps
the one with the greater `rev`; a snapshot replaces everything.

`key` is a random string the page makes per action. The same key twice does the thing once, so the page may repeat
a request after a broken connection.

### What was begun and not sent

A page may go away at any moment, so what stands in its fields lies on the Mac: a second after the last key, and at once when the
page is put away. `State.begun` has all of it, `begun` and `begun_gone` tell of every change. So it is there again after a
reload, and what was begun on a phone waits in the field on the Mac. Without `chatId` it belongs to a chat that has not begun yet.
`choice` is what was chosen beside the words, up to 50 000 characters. The core does not understand it.

- `version` is `{ page, change }`: a name that the page has made for itself, and a number that grows with each of its changes.
  `seen` is the version that this page has heard of last. Whoever has seen the newest one goes on with it. Otherwise
  somebody else has gone on with it too, and the answer is `409 elsewhere`: the page keeps its words under another `id`, and
  nobody's words are written over. An older change of the same page comes too late and changes nothing.
- `begun` in a message or a new chat is what it was until then: it is over in the same moment. What still comes under a name that is
  over gets `409 over`.
- A message that did not reach the Mac waits in the same way, under the `key` it was sent with. When a message with this key
  is said, by whatever page, it is over as well.
- It goes with its chat, when that is erased, and comes back with it from a copy. No agent hears of it, the search does not find
  it, and it stands in no log.

A connection link looks like `<address>/connect#<code>`. The code is in the hash, so it reaches no log. A link that a
device has made dies with the device.

A chat in the trash is in `State.chats` like any other, with `deletedAt`. Messages to it are refused. What the programs
keep of it on their side is theirs and stays.

`State.settings` belongs to the page: the core keeps the values, up to 20 000 characters each, and does not look into
them, but for a few that it needs itself. They are the same on every device. Nothing about the app is kept in a browser. Two of them have to be there before
the page can ask: the service writes `palette` and `theme` (`light` or `dark`, without it the one of the system) as
`data-palette` and `data-theme` into `<html>`, if they are words of small latin letters. A window of the app also gets
`data-app`.

**The language** is one of those that the core needs. `language` is `"system"`, `"ru"` or `"en"`, for all devices at once.
`"system"` is the first of the preferred languages of the Mac that the app has, otherwise English, and new data begin with it.
Without the setting they are from before there was a choice, and the app goes on in Russian. `State.language` is `"ru"` or `"en"`: what the
core speaks at this moment. A change comes as `{ type: "settings", settings, language }`. From then on problems, notices and the names of
actions are in that language, and parts that the person has never touched change into it. What was written down stays as it
was: an old chat may say «Команда» where a new one says `Command`, so whoever compares such words has to know both.

The service writes the language into `<html lang>`, for everybody, connected or not, and gives the title, the description and the
manifest in it. The page reads it there before its first word, and loads itself anew when `State.language` is another one.
`GORYNYCH_LANGUAGE` takes the place of the language of the Mac, for a try.

## Working together

**Parts.** `State.roles` are `{ id, name, words, mode? }`: what a member is told about its part, once in its conversation and
again when the words change. Four are there from the beginning, the person changes and adds. `Member.role` is the id of
one; `role` in `NewMember` gives it, `PATCH /api/members/:id { role }` changes it, `""` ends it. `mode` of a role is only a
proposal of the page for a new member. Every change comes as `{ type: "roles", roles }`.

A `Sketch` is `{ name, words, mode?, why? }`: one that nobody has kept yet (`casting.rs`). The smallest model of the person writes it, the same that
writes the overviews: out of a sentence, or out of the titles of the last chats, and then `why` says what it would be good for. It never has the mode
`full`. Its words become orders for agents, so the page lays them into the form, and only the person keeps them.

**A check.** `Chat.check` is `{ by, rounds }`: the member who looks at what the others have done. When everybody who was
given a task has ended, the core gives the word to the one who checks. If its verdict is `Changes requested` («Доработать»), the word goes back,
and the new work is checked again, at most `rounds` times. The person's next message ends this. Each such word is an event
`{ kind: "relay", what: "check" | "fix", text, to, of, round, rounds }`: `memberId` is who has given it, `of` whose work it is about,
`rounds` how many there could be when it was said,
`text` what was said to the program. A member with a relay in its queue is not free, so a chat between two rounds is not
quiet.

**A slash.** `GET /api/projects/:id/skills` is `Skill[]`, `{ name, description, hint?, from: "project" | "yours" | "program",
only: Provider[] }`: skills and commands from the folders of the programs, the nearest first, and what Claude Code brings
itself. A message that begins with `/name` calls one. Claude gets it as it is, the others are told where to read it. `only`
names those who know it, empty means everybody; to others the page does not send it. `/compact` shortens the conversation
of any member. The list takes up to 8 seconds the first time and is kept for ten minutes.

**The line.** What is said while everybody it is for is at work is no event yet. It waits in `Chat.line`, a list of
`{ id, text, to, files?, repeated?, at, editing?, first?, now? }` in its order, and until its turn comes it can be changed, moved and taken away.
Then it becomes a `user` event and leaves the line, under one lock, so that nobody ever sees a quiet chat in which something waits.
Whoever is free does not wait for somebody who is busy, and nothing goes past an earlier message for the same member. With a check on,
the line waits for the end of all rounds. The setting `line: "together"` makes one message of all that wait for the same members; one
that begins with a slash goes alone.

`Chat.held` is there when nobody is at work and the line stands still all the same: `{ by: "stopped" | "failed", members, until?, goesOn? }`,
because the last answer of these members was stopped, has failed or broke off with a restart. `until` is when the limit comes back that
has run out, and with `goesOn` the line goes on by itself then. What the person sends now goes at once, before the line, and after an
answer that has ended well the line goes on.

Whoever changes a message says `editing: true` first and again every half a minute. Nothing goes past it meanwhile. After a minute
without a word it goes as it was.

**Into the running work.** A message can also be read in the middle of an answer, and nothing is stopped for it. Claude Code reads what
comes on its open input at the next pause and tells when (`command_lifecycle`), Codex has `turn/steer` and says it with the item of
the message, `agy` answers the request before it at once and goes on under the new one. Until it is read the message stays in the line
with `now: "given"` and cannot be changed any more. Then it becomes a `user` event, and a `read` event of the member (`{ of, during? }`: the number of
the message, and of the one whose answer this was) stands at the place where it was read: what the member says from there on belongs to that message. Whoever is free begins
with it as with any other. What was given a moment too late begins the next answer of Claude, and with a stop it is back in the line. So is one
of which the program has said nothing a minute after its answer. A program that takes nothing in the middle leaves it there with `now: "refused"`,
before all others.

**What could be said next.** `Member.suggestion` is a short message in the words of the person that its program proposes,
until the next one is sent. Only Claude Code does this. It costs a little, and the setting `suggest: false` ends it.

**What the person often says** is offered as well. `GET /api/chats/:id/replies` is `Reply[]`, up to three, the best first:
`{ words, by: "said" | "meant" | "own" | "brought", times?, sign?, concept? }`. It goes by what has just happened in the chat, so it is asked for when an
answer has ended. `GET /api/projects/:id/replies` is the same for the first message of a new chat, and `GET /api/replies` all of them,
for the settings.

`said` was found by counting, on this Mac alone: a message of up to twelve words that was said three times on two days, however it was
typed or dictated. One of three weeks ago counts half as much, and one of four months ago not at all. What was sent with `offered` makes
no habit, and keeps one alive. `sign` is when it is said more often than not: `start`, `plan`, `push`, `commit`, `error`, `question`,
`tests` or `changes`. `concept` is what it means when the page has words of its own for the same: `yes`, `continue`, `left`, `check`,
`test`, `show`. `meant` was written by a model: at most once a day, when nobody is at work and there are twenty new short messages, the
one that writes the overviews reads up to 150 of them, with the replies that are there already. Messages with a name, an address, a
path, a longer number or a key in them are neither counted nor given to a model, as far as that can be seen.

The messages are read in the chats and nothing is noted about them, so what is archived, thrown away or erased does not count any more.
Three things are kept: what the person does not want to see again, what a model has written with the messages it comes from, and how often
an offer was pressed or passed over. The last two go with the chats they come from. Whatever was offered for two weeks and never
pressed is not offered any more, until it is said again.

The setting `bubbles`, the person's own set, is looked into. What is in it, also in other words, is `own` when this is its moment, and
it is not in `GET /api/replies`. Whoever has such a set gets at most two others, so that some of it is seen in every moment. A
`suggestion` that means the same as something the person says comes in their words, and what they do not want to see again does not
come from a program either. `suggest: false` ends all of this.

**The chronicle.** `GET /api/chronicle` is `{ done, near }`: what the person and the agents have done together. `done` is
`{ id, at, chatId, who? }[]`, the newest first; `who` are the programs it is about, in the order in which the story tells of them. `near` is
`{ id, have, of }[]`, those on their way that can be counted. It is found by reading what has happened in the chats, on this Mac alone and without
a model, from the first message on, so the first answer after a start takes a moment. Every one happens once and stays, also when its chat is
gone: then `chatId` leads nowhere. A page leaves out an `id` that it does not know. The setting `chronicle: "off"` ends all of it.

**The clock.** `State.repeats` are `{ id, chatId, text, to, rule, on, next? }`, `rule` is `{ kind: "every", minutes }` from 5 on or
`{ kind: "at", time: "09:30", days: [1, 2, 3, 4, 5] }` with 1 for Monday, in the time of the Mac. What the clock says is a
`user` event with `repeated: true`. Who is still busy with the last one is left out; what was missed while the Mac slept is
said once; in a chat that is archived or in the trash a repeat switches itself off. The person can have it said right now, which is refused
while everybody is still busy with the last time. Every change comes as `{ type: "repeats", repeats }`.

**The board.** `Chat.stage` is where the person has put the chat, in words of the page, up to 40 characters.

## Conversations from a terminal

What the person has begun with `claude`, `codex` or `agy` in a terminal, or in another app of these programs, can be opened
here and goes on here.

`GET /api/sessions?project=ID` is `{ sessions: Session[], problems: { provider, accountId, problem }[], offer }`, the newest first, up to
100 of each subscription, without `project` from everywhere. It takes some seconds the first time: Codex and Antigravity are
asked.
A `Session` is `{ provider, accountId, id, title, folder, projectId?, at, live?, chatId? }`:

- `projectId`: the project that its folder belongs to, also as a working copy. Missing when there is none yet.
- `live`: it is open in a terminal at this moment, `"working"` or `"idle"`. Only Claude Code tells this.
- `chatId`: it has been opened here already, and goes on in that chat.

`State.terminal` is `Session[]` with those that are live, and every change comes as `{ type: "terminal", sessions }` while a page is
open. What Gorynych itself has begun is in neither list.

`POST /api/sessions/open` with `{ provider, accountId, id, members?: NewMember[], mode?, key? }` is the `Chat`. Everything that was
said is in it with its old times, a very long one from its last two thousand events on. Each message has a `turn` of its own, as in
every chat, also one that nobody has answered, like `/model`. An older Gorynych has brought chats in which some have none, and
the page finds out which (`web/src/thread/unanswered.ts`). From Claude Code the pictures of a message come as its `files`, and a
question with buttons as an `ask` with its `ask_done`. The folder of the conversation becomes a project if it belongs to none. Without `members` the same subscription goes on, in this `mode`, and a conversation that has a
`chatId` is not opened a second time: the answer is that chat. With `members` there is always a new chat, one for each `key`.
Those that are named go on like this:

- the same subscription, and another one of Claude Code, with the whole memory;
- the others are told in words what was said, as everybody new in a chat is. Another subscription of Codex too: it does not know
  the conversations of the first one.

Two never write into one conversation. What is live in a terminal is left to it, what goes on in a chat is left to that chat,
and beside them a copy goes on. Otherwise it is the same conversation in both places, so the person can go back to the terminal
with it.

What is said in a terminal afterwards comes into the chat as well, as events with their old times. With Claude Code at once while a
page is open, and otherwise when somebody opens the chat or goes on in it. Codex and Antigravity are asked at those two moments,
and only when the file of the conversation has changed since. A `note`, "Continued in the terminal", stands before it when
something was said here in between. Antigravity does not tell who has said what: when our own last words are not found in what
it tells, a `note` says that the conversation went on and cannot be shown. A copy is made only with the first message here, so
until then its chat shows what goes on in the terminal, answer by answer.

Codex lets only one write, and holds on to a conversation for about a minute after its terminal was closed. Until then a copy goes on
here as well, and a `note` says so.

`GET /api/members/:id/terminal` is `{ command? }`: how to go on with the conversation of this member in a terminal. Missing while
it has none. The program that waits with the conversation here lets go of it. An error with words for the person when the member is
just answering, and when Claude Code has erased the conversation on its side, which it does after a month by itself: here it goes on
from what the chat has, and a `note` says so.

**All at once.** `offer` in the answer above is what there is to add, whatever part of it is in the list: `{ total, month, since?, here,
places: { folder, projectId?, total }[] }`. `month` are those that were touched in the last month, `since` is the oldest one, `here` are those
that are chats already.

`POST /api/sessions/bring` with `{ month?, folder?, mode? }` begins to add them and answers at once with `Bringing`: `{ id, stage: "looking" |
"working" | "done" | "stopped", wish: { month?, folder? }, total, added, archived, failed, problem?, at, seen }`. `folder` is one of
`places`. How far it is stands in `State.bringing` and comes as `{ type: "bringing", bringing? }`. In the terminal nothing changes:

- Each one becomes a chat with its old times and everything that was said, however long, and the same subscription goes on with it.
  Nothing is unread, and nobody hears a notice.
- What was touched in the last two weeks lies among the chats, everything else in the archive, also when the folder is gone. A folder
  becomes a project only with one of the first kind, or when one of the others is taken out of the archive. `Chat.place` is the folder
  of a chat whose project is not in the list.
- What is here already is not added again, and neither is what was thrown away here.

`DELETE /api/sessions/bring` stops it. The same wish again goes on from there, also after the app was closed in the middle. `POST
/api/sessions/bring/undo` is `{ gone, kept }`: the last batch goes to the trash for the usual 30 days, with the projects that came along,
and `kept` are the chats in which something was said since. `POST /api/sessions/bring/seen` marks how it has ended as read, and it can still be
taken back.

With the setting `bringNew`, the moment since when, new conversations come by themselves once nobody has said anything in them for ten
minutes: those of Claude Code within ten minutes more, the others within the hour. What was said in a terminal in one that is a chat already comes with them.

## Copies

What only Gorynych has is copied once a day by itself, while nobody works and only when something has changed: the chats with their
projects, parts and settings, what was begun and not sent, the history of the skills, and the files from the chats. No sign-in, no key and
no connected device is in a copy. Copies lie apart from the data, in `~/Gorynych Backups` until the person chooses another folder: a program
that cleans up behind a deleted app takes the data along. The last one of seven days and of four weeks stays, and everything of today and
yesterday.

`GET /api/copies` is `Copies`: `{ data, folder, isUsual, list: { name, at, size }[], files, doing?, problem?, returned? }`, the newest first.
`data` is where the chats themselves are, `files` how many bytes the files from chats take beside the copies, where each lies once. `doing` is
`{ kind: "copying" }` or `{ kind: "returning", done, total }`, `problem` why the last one was not made, `returned` is `{ at, chats, ended, asksAgain? }`: what
has come back since the app was started, from when that copy was, and when that was over. With `asksAgain` a new chat that never asks, or tools
that were allowed for good, were left out of it. Every change comes as `{ type: "copies", copies }`.

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/copies` | | `{}`; begins to make one, after whatever is being done with the copies at this moment. One that waits is enough for all who ask meanwhile |
| `GET /api/copies/:name` | | `{ at, chats, missing }`: how many chats it has, and how many of them are not here |
| `POST /api/copies/:name/return` | | `{}`; begins to bring back what is not here, after a copy that is being made at this moment. Refused while chats come back already. Only on the Mac itself |
| `PUT /api/copies/folder` | `{ path }` | `Copies`; `null` is the usual folder. Any folder but the app's own data; it gets a folder of its own in there. The copies that are somewhere else stay there. Only on the Mac itself |
| `POST /api/copies/reveal` | `{ name? }` | `{}`; shows one or all of them in the Finder. Only for a window of the app |
| `GET /api/chats.zip` | | every chat but those in the trash as a Markdown file, in folders by project, with the files beside them |

What comes back joins what is here, and nothing that is here changes: chats that are missing, with all their events, versions and files,
and with the projects and parts that they need. Before that, what is here is copied as well. Where there is no chat yet, as on a new Mac, everything
comes: the settings, all parts and folders with context, what is not to be offered again, and what was begun for a chat that is not there
yet. Only what lets agents go further in every chat is said anew: `mode: full` and `allowed`. Anybody can make a copy, and a profile asks about
the same two. How far agents go comes along with the chat or the project it is set for, or an agent would go further here than it was let there.
Paths into the home folder follow it when it has another name here. A repeat comes back switched off, and a subscription that is not on
this Mac appears signed out. The conversations of the programs are not in a copy: an agent whose program has lost its own is told in words
what was said.

## The profile

How the person works, and everything that makes the app theirs, in a file that they take along (`crates/core/src/profile.rs`).

`GET /api/profile` is `Profile`: `{ mirror, parts, taken? }`. The `mirror` is counted from the chats of the last three months, on this Mac and
without a model: `phrases` that are said most often, `asks` that one program hears in two of three cases or more, `skills` that were called. Below
three times nothing is a habit. The setting `mirrorWithout` has what the person does not want to see there: `"skill NAME"`, `"asks WORDS"`.
`parts` is what a file would have and how much of it, `held?` the names of what stays out of any file because there seems to be a key in it
(`deploy/.env`, or a whole skill or role), `taken` the last one that was taken over.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/profile/file?without=PART,PART` | | the file, `NAME.gorynych` |
| `POST /api/profile/look` | bytes, up to 64 MB | `ProfileInside`: what is in it, beside what is here. Nothing changes |
| `POST /api/profile/take` | `{ id, items: [part, id][] }` | `{ at, parts, problems? }`; takes what is named. Within half an hour, and once |
| `POST /api/profile/back` | | `{ back, kept }`; everything as it was, except what the person has changed since |

An item is `{ part, id, how, careful?, there, here? }`. `how` is `"new"`, `"same"` or `"differs"`. `careful` is something that gives commands to
agents or opens a door: a skill, a role, a tool that is always allowed, a mode that asks less than the one here. Nobody says yes to these in
passing. Not in a file that is `own`: this very Gorynych has signed it with a key that stays in its data, and nobody has changed it since.
`there.unseen` of a skill or a role: it has letters that no person sees and an agent reads. Phrases with such letters do not come at all.

The file is a zip that can be read without us: `profile.json`, the skills under `skills/`, and their history under `history/`. It has a number
of its own, `gorynych`, and an app that is older than that says so. Never in it: sign-ins, keys, chats, files, devices, the address outside, and
where folders are; of the folders with context it has the names. Settings go along when `OF_THE_PERSON` names them, and a test asks about
every new one. The same file lies beside the copies as `Profile.gorynych`.

What comes joins what is here: phrases are offered with `by: "brought"` until enough is said here, a role of the same name gets the other words
only when the person says so, and the history of a skill joins ours. Three settings wait for their moment: `usual`, with whom the
first chat begins, `clockIdeas` for the schedule, and `folderHints`.

## The library of skills

Every skill of the person and of the projects, and every version it has had. The core keeps the versions by itself, whoever
changes a skill: the person here, an agent, an editor. It looks when a page asks and every few minutes.

`GET /api/library` is `{ skills: Kept[], keptSince? }`. A `Kept` is `{ id, name, description, projectId?, places, apart, changedAt, versions,
files, command?, gone? }`; the `id` says nothing and may have any letters:

- `places` are `{ path, programs: Provider[], same }`, the first one is the main one. The same skill often lies in several folders,
  one for each program. `same`: its files are those of the main one. `apart` is true when some are not.
- `command`: a skill in one file, as the commands of Claude Code are. It has no other files, and only its own program reads it.
- `gone`: it was deleted, here or elsewhere. Its versions are still there, and it can be brought back.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/library/:id?place=PATH` | | `{ skill: Kept, text, files: { path, size, sum }[], version, versions: Version[] }`; `sum` is the same for the same content, `text` is `SKILL.md`, `version` the newest one. `place` is one of its places when they are apart, otherwise it is the main one |
| `GET /api/library/:id/versions/:version` | | `{ version: Version, text, changes }`; `changes` is the difference to the one before, as `git diff` shows it |
| `GET /api/library/:id/file?path=PATH&place=PATH` | | `{ text?, cut? }`: one of these files. Without `text` it is no text, `cut` says that there is more of it than the 256 KB that are given |
| `POST /api/library` | `{ name, description, text?, programs }` | the skill, new, in the folders of these programs |
| `PUT /api/library/:id` | `{ text, was, note?, place? }` | the skill; `was` is the `version` that the page has shown. If the skill has changed since, the answer is `409 {"code":"changed"}` and nothing is written. Written to all places that are the same, or to the one named |
| `POST /api/library/:id/restore` | `{ version }` | the skill, with all files as they were. What was there becomes a version as well |
| `POST /api/library/:id/join` | `{ place }` | the skill; all places get the files of this one |
| `PUT /api/library/:id/programs` | `{ programs }` | the skill; it is put into the folders of these programs and taken out of the others. Refused in words for one of a project, for a command, while its places are apart, and where two programs read one folder |
| `DELETE /api/library/:id` | | `{}`; taken out of all places, the versions stay. Refused when there is something in its folder that is not kept, a large file or a git repository |
| `GET /api/library/backup` | | a zip with all skills as they are and their history |

A `Version` is `{ id, at, by, note?, place?, added, removed }`, the newest first; `by` is `"you"` (here), `"outside"` (an agent, an
editor, a terminal), `"restore"` (then `note` is the `at` of the version that has come back) or `"first"` (how it was when the
library saw it for the first time). `place` is there when it is the version of a copy that has gone its own way, and not of the
main place. `added` and `removed` count lines. `Push`: `{ type: "library" }` says that something has changed: ask again.

Files over 2 MB, what was only built (`node_modules`, `.venv`) and what a link leads to outside of the skill are not kept, and
no change here touches them: where something like that is in the way, `restore` and `join` are refused in words. A skill that
keeps data in its folder gets one version an hour at most as long as its words stay the same, and when the history of a skill
has grown over 64 MB, the oldest changes from outside go.

What a plugin or a program brings with it is not in the library: it is not the person's, and an update would write over it.

## Pictures and files

A message may have up to 10 files beside its words, also without any words. The page sends each file as it is chosen, and
the ids of all of them go with the message. A `user` event then has `files: Attachment[]`, `{ id, name, size, picture?: { width,
height } }`. `name` is made safe and may differ a little from what was sent.

- A file with `picture` can be drawn: `GET /api/files/:id?small=true`. The agents see it together with the message, in the
  order of the files. `width` and `height` are there before the picture is, so that nothing jumps.
- The page says how large a picture is when the browser could draw it. When the answer has no `picture` all the same, the
  file is too large for the programs or of a kind that they cannot read (HEIC, TIFF). Then the page draws a copy of at most
  2000 pixels on the longer side as JPEG or PNG and sends it to `/copy`. The file itself stays as it came.
- Without `small` the file comes as it was sent. What is not PNG, JPEG, GIF or WebP by its first bytes comes as
  `Content-Disposition: attachment`: a page or an SVG that somebody has sent to the person would run as one of ours.
- Every agent is told where the files lie, also those that were not asked. They are copies in the data of the app: an agent
  that needs one in the project copies it there.
- Files are erased with their chat, and after a day when they were never sent and lie beside nothing that was begun. One file
  belongs to one chat.

## Files that a chat speaks of

Agents write where they have put something: `src/app.tsx:42`, `~/Desktop/Мой отчёт.pdf`. Such a file can be looked at from any
device.

**Which files these are** is known to the core alone (`crates/core/src/names.rs` reads paths out of words). The page asks
`POST /api/chats/:id/papers` with the numbers of up to 200 events, all that are in sight at once, and marks what it is told. The
answer is `{ papers: { [seq]: Paper[] } }` with `Paper = { said, path, name, kind, line?, size?, changed?, but? }`:

- `said` is the piece of the text that names the file, letter by letter, in the text as it was written (Markdown in an answer).
  A block of code names nothing. What is not there names nothing either, and stays a word.
  Once a file was named with its folder, its name alone is enough. A folder is named only with a `/` in it: any word can be the
  name of some folder.
- `path` is the whole path. Every other request takes it.
- `kind` is `"pdf"`, `"picture"`, `"markdown"`, `"code"`, `"text"`, `"table"`, `"document"`, `"slides"`, `"sound"`, `"film"`, `"page"` (HTML),
  `"archive"`, `"folder"` or `"other"`, by the name. `look` knows it better.
- `but` says why it cannot be opened, with a code from the table below: `gone` (an agent has made or changed it in this chat, and
  now it is not there), `secret`, `closed` or `asks`.

**What may be looked at.** A file that was named in this very chat, by an agent, by the person or in what a command has printed;
one that lies in the folder of the project, in the working copy of the chat or in a folder with context that the project knows
(`crates/core/src/ground.rs` knows these folders); one that lies in a folder that was named; and one that was sent in this chat. A folder that holds a whole
life or a whole Mac, like the home folder, the desktop or a drive, opens nothing by being named (`crates/core/src/inside.rs`). It is
decided anew for every request, on the file that was opened: no link leads out of such a folder, keys and logins are never given
out (`is_secret` in `papers.rs`), nor is anything of the data of the app.

| Request | Answer |
| --- | --- |
| `GET /api/chats/:id/papers` | `{ papers: PaperOfChat[] }`: what was made, changed or given in this chat, up to 500, and up to 300 that agents have only looked into (`used`), the newest first. `usedBy` are all who have looked into one |
| `GET /api/chats/:id/papers/look?path=PATH` | `Sight` |
| `GET /api/chats/:id/papers/page?path=PATH&page=1&width=1400&v=VERSION` | a page of a PDF or of a file of Office, or a picture, as PNG or JPEG, at least so wide if it is not smaller itself. There are five widths, up to 3000 |
| `GET /api/chats/:id/papers/text?path=PATH` | `{ text, cut? }`: up to 1.5 MB of what is written in it, `cut` when there is more |
| `GET /api/chats/:id/papers/table?path=PATH&sheet=0` | `{ sheets, rows, more? }`: one sheet of a table. `sheets` are the names of all, and a file of plain text has none. A cell is a string, or `{ text, bold?, fill?, ink?, end? }` with the colours of its ground and of its letters; `end` stands at the right. Up to 5000 rows, and `more` counts the others |
| `GET /api/chats/:id/papers/inside?path=PATH` | `{ entries: { name, kind, size?, path? }[], more? }`: what lies in a folder or in an archive, up to 500. With `path` an entry can be opened, what is in an archive has none |
| `GET /api/chats/:id/papers/locked?path=PATH` | a page in HTML, only for `<iframe sandbox="">`: without scripts, frames and addresses, with the styles and pictures that lie beside it, if this chat may look at them |
| `GET /api/chats/:id/papers/file?path=PATH&save=true` | the file as it is, also in parts (`Range`). Without `save` a PNG, JPEG, GIF, WebP, SVG, a sound and a film are shown, everything else is only handed over |

`Sight` is `{ path, name, kind, size, changed, version, by?, sizes?, picture?, onlyFirst?, but? }`. `sizes` are the pages,
`[width, height][]` in points. `picture` is `{ width, height, plain }`, and `plain` means that a browser can show the file itself and
need not have it drawn. `onlyFirst`: there are more pages, and only the program that has made the file knows them (Pages, Numbers and
Keynote put a picture of the first one into their files, the older ones a PDF of all). `by` is the member who has made the file or
changed it last: the first one who has spoken of it since it was written.
`version` is another one as soon as the file is another one: the page asks again and again while a file is open, and puts the
version into the addresses of drawings, which it may keep for an hour.

`PaperOfChat` is `{ path, name, kind, size, changed, how, at, memberId? }` with `how: "made" | "changed" | "given"`. Programs say which
file they have edited. Of all others that an agent speaks of, those are meant that have changed since somebody asked for
something (`crates/core/src/made.rs`). Without `memberId` the person has named the file or sent it.

A file that cannot be shown is refused with one of these codes. Where `Sight` has it as `but`, the file is there and can be saved.

| Code | |
| --- | --- |
| `not_named` | It was not named in this chat and does not belong to its project. Whether it is there is not told |
| `gone` | It is not there, or a link leads out of what this chat may look at |
| `secret` | Keys and logins |
| `closed` | macOS does not let the app into this folder |
| `wide` | A folder like the desktop. It is not shown as a whole |
| `asks` | macOS asks at this moment, on the screen of the Mac. The page says so and asks again |
| `locked`, `broken`, `too_much`, `too_long`, `not_drawn` | It needs a password; it cannot be read; it is too large; it took too long; nobody can draw such a file |

**Nothing of a file runs, and nothing of it reaches the net.** Pages and pictures are drawn by a program of their own
(`crates/draw`), one process for each drawing, which is handed the open file and has no other files, no net, 12 seconds and
1 GB (`crates/core/src/drawer.rs`). What was drawn lies in `drawn` in the data of the app for three days, up to 200 MB. Every answer
with something foreign in it has a `Content-Security-Policy` that allows nothing. Files of Word and PowerPoint become a PDF first
(`crates/core/src/office.rs`): Quick Look of macOS makes a page of the web of them, and a second program of ours lays it out in a
WebKit without a window, without scripts and without a net. What a table or an archive has in it is read in the same box.

## What has changed

`GET /api/chats/:id/changes` is what stands in the folder of the chat (its working copy, if it has one) beside what stood there
when the chat began: the last commit from before it. So a commit in the middle takes nothing out of sight. `crates/core/src/changes.rs`
puts it together anew for every request, nothing of it is stored.

`Changes` is `{ noGit?, files: Change[], more? }`. `noGit`: without git nobody knows how the files were. A `Change` is `{ path, name,
kind, state?, from?, added, removed, version?, steps, places, said, but? }`. Those that agents of this chat have written come first, in
the order in which they did it. All others follow: a command has changed them, a helper of an agent, another chat, somebody by hand.

- `places` are the lines, `{ old, now, lines: [sign, text, by][] }`, with up to three around what has changed. `sign` is `" "`, `"+"` or
  `"-"`, `by` the place in `steps` of whoever has brought the line or taken it away.
- `steps` are `{ seq, memberId?, at, why? }`: the events of the chat in which it was done. `why` is `{ seq, text }`, the last words of the
  agent before that, in the same answer, or its first ones after it. Without `memberId` it was the person.
- **Whose a line is** goes by what the programs say of their edits (`detail` of a `tool` event): the last edit that has brought such a
  line. What cannot be found there, like lines that a formatter has broken anew, belongs to the neighbours, and at last to the last edit.
- `said` are remarks about a line, `{ seq, memberId?, at, line, to?, text }`: whoever writes `src/app.tsx:42` or `src/app.tsx:42-50` in this
  chat says something about it. The numbers are those that the lines had then.
- `but`: `secret` (keys and logins are never shown, see "Files that a chat speaks of"), `binary`, `large`: six thousand lines are
  told at once, and one file with more comes when it is asked for with `path`. Three hundred files at most, `more` says that there are others.

No program that a repository names (`diff.external`, `textconv`, `core.fsmonitor`) is started for this: agents can write there.

`PATCH` puts `lines` in the place of the lines `from` to `to`, which are counted from 1 and as they are now. Everything else stays byte by
byte. It is written only while the file has this `version`, otherwise the answer is `409 {"code":"changed"}`; only into the folder of the chat, never
through a link that leads out of it, never into keys and never into what programs take for orders (`.git`, `.husky`, `.claude`, `.codex`,
`.gemini`, `.mcp.json`), also behind a link. `was` are the lines from before, so the same request undoes it. It becomes a `tool` event without
`memberId`, and the agents are told of it with their next message, so that nobody puts their own lines back.

## Files that go back

The folder of a chat is looked at before a message is begun, now and then during an answer, and after it. What is another than at the last look is
kept with whoever has changed it (`crates/core/src/before.rs`), so the files that the answers to a message have changed can stand again as they did
before it. Nothing does so by itself.

`GET /api/chats/:id/before?seq=SEQ` is `FilesBefore`: `{ no?, files: FileBefore[], others?, commits? }`, what would have to happen for the files to be
as before the message `seq`. With `way` it is about that version of the chat, and with a `way` alone about how the files were when it was left.

- A `FileBefore` is `{ name, path, kind, how, ours, byCommand?, by?, but?, version }`. `how`: `back` (it becomes what it was), `goes` (it was not
  there), `returns` (it was, and is not now), `lines` (only the lines of these answers go, and what others have written stays).
- `ours` is true when nobody else has had it in hand since then. All others are only offered: `by` says who it was, `{ who: "you" }` for the
  person and their programs, `{ who: "member", memberId }` for an answer that stays, `{ who: "chat", chatId, title }`.
- `byCommand`: no agent has named it. It was touched while a command of one ran, and that may have been somebody else all the same.
- `but` is why it cannot go back: `large` (over 5 MB), `link`, `filter` (Git LFS and the like), `order` (it tells programs what to do), `key`
  (there is a key in it, and such a file is kept nowhere), `lost` (nobody knows what stood in it).
- `others` counts the files that are not as they were either, and not because of these answers. `commits` were made since then, and stay.
- `no` is why there is no list: `off` (the setting `filesBack: false`), `never` (nobody has looked then: an older chat, no room on the disk, more
  than 30 days ago), `late` (the agent was quicker than the look), `moved`, `gone` (the folder is not there), `branch` (another one is there now),
  `too_much` (the home folder, a drive, thousands of files), `broken` (too much has changed at once).

What git leaves out, keys and logins, everything outside of the folder and git itself are not among them, and never touched.

`FilesWish` is what the person says to that, `{ files: { name, version }[], rest }`: in `returns` of a message, or alone in
`POST /api/chats/:id/before`. With `rest: true` goes also what the same answers have changed since the list was read. When somebody else has
changed one of them since then nothing is done, and nothing is said: `409 {"code":"changed"}`. Whoever is at work on what goes aside is stopped before.
Files alone wait until nobody in the chat is at work.

The answer is `{ files, stayed?, moment }`. `stayed` could not be written; with a message among them it is not sent. In the chat it becomes a
`returned` event, `{ files, more?, stayed?, moment?, undoes? }`, right before the message, and the agents are told of it with that one. With its
`moment` `POST /api/chats/:id/before/undo` makes everything again as it was, as far as nobody has changed it since; that is a `returned` event as
well, with the first `moment` in `undoes`. A branch and a chat out of a copy have no `moment`: only the first chat can undo it.

## The folder of a project

`POST /api/projects/:id/files` with `{ at?, open, known? }` tells what lies in the folders that somebody has open in the tree, all in
one question. `at` is the uppermost folder: that of the project, which is meant without it, or a working copy. `open` are the ways to
the others from there, like `src/shell`; nothing leads out of the uppermost one. It changes nothing. The answer is `Folders`:
`{ at, version, folders?, changed?, waits? }`.

- `folders` is `{ [way]: { items, more? } }`, the uppermost one under `""`. An item is `{ name, kind, size?, state?, holds?, quiet?,
  secret?, by? }`, folders first. Up to 1000 are told of one folder, `more` counts the others. One that is not there is only missing.
- `state` is what git says: `"changed"`, `"new"`, `"gone"` (since the last commit; it is told all the same) or `"moved"`. `holds` is how many
  such files lie in a folder. `quiet`: git was told to leave it out. `secret`: keys and logins, which are never opened.
- `by` is `{ chatId, memberId, at }`: the agent that has edited it last, in whatever chat of the project, as far as programs say so.
- `version` names all of this. With it as `known` the answer has no `folders` when nothing is another one, so asking every few seconds
  costs little.
- `changed` is how many files are not as they were in the last commit, missing without git. `waits`: git has not answered within a
  third of a second, so the colours are from before, or missing. It is worth asking again soon.

| Request | Answer |
| --- | --- |
| `GET /api/projects/:id/files/changed?at=PATH` | `{ files: { way, kind, state, from?, secret?, by? }[], more? }`: what nobody has committed, the latest work of agents first |
| `GET /api/projects/:id/files/find?at=PATH&q=WORDS` | the same for files by their names, up to 100, the ones that fit best first. What git leaves out is not found |
| `/api/projects/:id/papers/...` | `look`, `page`, `text`, `table`, `inside`, `locked`, `file` and `open` as in "Files that a chat speaks of", for whatever lies in the folder of the project, in its working copies or in a folder with context. No chat has to have named it, and everything else is the same |

The files are read by `crates/core/src/folder.rs`, and `crates/core/src/ground.rs` knows which folders belong to a project.

### Working copies

`Tree` is what `git worktree` says of one: `{ path, branch?, main, changed, ahead?, behind?, head?, subject, at?, gone? }`. `Worktrees` is
`{ main?, server, copies: Worktree[], branches: FreeBranch[], counting? }` (`crates/core/src/worktrees.rs`). `main` is the branch in which
everything comes together, `server` whether there is another place for commits at all. A `Worktree` is a `Tree` and what would go with it:

- `files`: a few of those that are in no commit, by name; `changed` counts all of them, file by file.
- `alone` and `commits`: how many commits are neither on a server nor in the main branch, and the first lines of a few. Without a
  server these are the ones that the main branch does not have. `adrift`: no branch has them either.
- `unknown`: what git leaves out, no program makes again by itself, and does not lie in the folder of the project just the same. A `.env`
  of its own, a folder with uploads (it ends with a slash). The bytes are only compared.
- `fromMain`: `[ahead, behind]`. `merged`: something was committed there, and merging it would change nothing in the main branch, here
  or on the server; so also when its commits have become a single other one.
- `size` on the disk, without files that lie elsewhere under another name. It is counted in the background and kept for ten minutes;
  while `counting` it is worth asking again. `touched`: when somebody has changed or committed something there last.

`FreeBranch` is `{ name, at, subject, merged?, alone? }`, a branch that lies in no folder, up to 200 and the newest first.

Removing a copy never loses work. It is refused while an agent answers there, for a folder that is a project of its own, when files are in
no commit, when commits are in no branch, and when `lose` does not name everything in `unknown`. The branch stays. Chats that work there go
on in the folder of their project, as if somebody had moved them.

### History

`History` is `{ commits: HistoryStep[], more, trunk?, tip?, others }` (`crates/core/src/history.rs`): the newest `most` commits, up to 2000,
and never one before what came out of it. They are those of the branches that this Mac has, of their other sides on the server, and of
folders without a branch. `everybody` adds the branches that are only on a server; without it `others` says how many there are. `trunk` is
the branch in which everything comes together, and `tip` the commit at which it stands, here or on the server, whichever is further. Without
git, or before the first commit, it is empty.

A `HistoryStep` is `{ hash, parents, subject, who, mine?, at, alone?, names?, chatId?, memberId? }`:

- `parents`: of a merge the first one is the branch that it went into.
- `names`: what leads right to it, `{ kind: "branch" | "remote" | "tag", name }`. A `remote` is as old as the last time that git has asked.
- `chatId` and `memberId`: the chat in which it was made, and who did it. They are found in what `git commit` has printed there, so a commit
  that was rewritten later has none.
- `alone`: no server has it, as far as git knows. Never said where there is no server at all.

`HistoryChanges` is `{ body?, files: { path, added?, removed? }[], url? }`. `body` is the message below its first line, without the lines at
its end that are for programs. A file without lines has no numbers. A merge is compared with the branch that it went into. `url` is the
commit on GitHub, when it is there.

### Moving chats

A chat that has begun in the wrong folder goes on in another one, with everything that was said (`crates/core/src/moving.rs`).
`POST /api/chats/move` takes one of them or many, each a `Move = { chatId, projectId?, path?, folder? }`. `folder` is a working copy of that
project. Without `projectId` it is a `path` inside of the project that the chat is in, and a folder that is no project yet becomes one, with
the boundaries and the folders with context of the project that it was a part of. Each goes by itself, and one that cannot go holds up no
other.

The answer is `Moves`: `{ back: Move[], waits, stayed: { chatId, problem }[], made }`. The same request with `back` takes everything back, `made` are
the projects that were made for it. Where somebody answers the chat `waits`: it goes as soon as they are done. Another request for it, also
to where it is, takes that back, and so does a new start of the app. The page sends five at a time.

An event of the kind `moved`, `{ from: Spot, to: Spot }` with `Spot = { projectId, name, folder }`, stands in the chat from then on, and with
the next message everybody in it hears once in which folder they work now.

Claude Code keeps a conversation beside the folder in which it has begun, so a copy of its file goes along and the first one stays as
it was. Codex and Antigravity are told the new folder when they take up theirs. A program that does not find its conversation there
is told the whole story anew. When the chat goes back, the longer of the two files goes on. Names of files that were said
before still mean the folder in which they were said; everything else there is no matter of this chat any more.

### Sorting chats into projects

A project can be a whole home folder, or any other folder full of different things. `GET /api/sorting` tells of each such project which of its
chats are about one of these things (`crates/core/src/sorting.rs`). No model is asked: files that agents have written count most, then paths
that the person has named, then files that were read and commands. A thing is a project that the person has made, else the outermost
repository, else the outermost folder with a `package.json`, a `README.md` or the like. A folder in which repositories lie is none, and neither
are `Documents`, `Desktop` and the others that every home has.

- `Sorting` is `{ projectId, places: Nook[], stays: { chatId, among }[] }`. A project that git looks after, or that is built as a whole, is one
  thing and not in the list. Chats in the archive, in the trash and in a working copy are left out.
- `Nook` is `{ path, name, projectId?, chats: Reason[] }`; without `projectId` it is no project yet.
- `Reason` is `{ chatId, written, read, folder? }`: how many files, and the working copy when all of it was in one.
- `stays`: less than 60 percent of the work were in one of them, or there was too little of it. `among` are up to three names, or none at all.

What was found out about a chat is kept until something is said there, so asking again costs nothing and wakes no drive. The settings
`unsorted` (projects) and `settled` (chats) hold those for which the person does not want to hear of it.

## A project from above, and a chat

**The overview** is `Digest`: `{ at?, lately: { text, chat? }[], plan?: { title, percent, steps: { text, done }[] }, next: Item[],
remember: Item[], making?, problem? }` with `Item = { id, text, done, byHand?, chat? }`. A small model of a subscription that is
signed in writes it from the chats of the last day, git, a file with a plan, new notes. `POST` begins to write a new one:
`making` is true until it is there, and every change comes as `{ type: "digest", projectId, digest }`. With `ifOld: true` it does
so only when something has happened since and the last one is older than ten minutes; the page sends that when the overview
comes into view and every five minutes while it is seen. What the person has written or ticked stays. The setting `digest`
`{ account, model }` chooses who writes; without it Claude Haiku, a small Gemini or a small GPT.

**A chat from above** is `Brief`: `{ at?, about, byHand?, stands, outcome?, check?: Item[], decide?: Item[], left: Item[], done: Item[],
decided: Item[], making?, problem?, seq }`. Here a finished piece of work is taken over, also hours later. `about` is what the person
wants there in one sentence, `stands` where it is now in one line, and `outcome` what the last piece of work has brought. `check` is what
the person has to look at before they rely on it (done: it is fine), `decide` what the agents have left open for them, `left` the work
ahead of the agents: with a plan its steps, also the ones that are done.

`Item.from` is the `seq` of the message that a line has come from, `Item.by` the member who has said it, and `Item.open` with what it can
be checked: an address, a path or a command that stands in that very message letter by letter. The model that writes the overviews of
projects reads the last one and what was said since, without the words between the steps of an answer. What the person has written or
ticked stays, here too. The same line is in `Chat.stands`, so every list of chats has it at hand, unless the last try has failed.
`Chat.yours` is `{ check, decide }`, how many of these lines are open, until an agent says more.

`POST /api/briefs` begins to write, and every change comes as `{ type: "brief", chatId, brief }`. With `ifOld: true` a page only says
which chats are in sight. Then the Mac picks up to eight of them, for one question about all: those in which an answer has
ended since the last time, where nobody is at work, and where nobody has tried for ten minutes, or for half an hour when there are
several. Of several, those without an overview in which nothing has happened for a week are left alone. At the end of a piece of work
that has taken two minutes or has changed files the Mac begins by itself. It does both only with the setting `briefs: true`, which the
page gives when the person presses the button for the first one.

**Coming back.** A page says with `POST /api/here`, at most every five minutes, that somebody does something on it: moves a pointer,
presses a key, takes the phone in the hand. A page that is only open says nothing. When nobody had been here for four hours or more,
the answer says from when until when, for the next four hours and on every device: one looks at the phone first and sits down at the
Mac then. Unread chats that have ended in that time stand on top of the lists until they were looked at.

`Traces` are counted and not written by a model: `{ branch?, commits: { hash, subject, at, seq }[], loose, pull?: { number, url },
worked }`. Several chats work in one folder, so commits and the pull request are read from what the commands of this chat have
printed. `loose` is how many files that were changed here are in no commit, `worked` for how many seconds somebody was at work,
without the time in which an agent waited for the person.

**Working copies** are `Tree[]`, what `git worktree` says of them. A chat can work in one: `folder` in `POST /api/chats`, `Chat.folder`
afterwards. A new one is made beside the project, in `<project>-trees`. What goes with one that is removed: see "The folder of a project".

**Tasks** are `{ at, me?, boards: Board[], tasks: Task[], problem?, lacks?, repair?, quiet? }` from the program `gh` of the Mac, which keeps the
login (`crates/core/src/github.rs`): open issues and pull requests with `kind: "issue" | "pull"`, `number`, `title`, `url`, `repository`
(`owner/name`), `projectId?` (the project here whose folder is a copy of it), `labels`, `assignees`, `updatedAt`, `draft?`, `review?`,
`checks?: "good" | "bad" | "going"`, `branch?`, `with` (pull requests of an issue and the other way round), and what lies on the Mac
about them: `trees` (paths), `chats` (ids), `notes` (`{ path, name }`). A branch belongs by its number or name, a note by `#12`, the
address or rare words of the title, a chat by `#12` within its project, by the address anywhere and by the branch of the copy it works
in, so that is a proposal. Nothing is changed on GitHub.

- `mine`: assigned to the person, or a pull request that they have opened. `asked`: their review is asked for. `me` is who they are
  there. `GET /api/tasks` has just these, wherever they lie, with one question for all of them.
- `stands` is where a task stands on the boards of the team, `{ board, card, column?, color? }[]`: the ids of the board and of the
  card, the name of the column in the words of the team (the field "Status" of a project on GitHub) and its colour, `gray`,
  `blue`, `green`, `yellow`, `orange`, `red`, `pink` or `purple`. `boards` are `{ id, title, url }`.
- `problem` says why there are none, or none that are newer: the last ones stay, `at` is when they came. `lacks` is what the person
  can do something about: `"program"` (there is no `gh`), `"login"`, or `"boards"`: `gh` may not read boards, so the tasks have come
  without `stands`. `repair` is the command that helps. With `quiet` no project here is from GitHub, so the page speaks of the
  problem only where the person has asked for the tasks themselves.

GitHub is not asked more often than once a minute about the tasks of the person and once in three minutes about a project, `anew=true`
asks at once. When little is left of the limit that the agents of the person live on as well, it is once in a quarter of an hour.

**A task that is read** is `TaskText`, `{ at, me, task, author?, createdAt, body, comments, earlier, changes? }`: the same `Task` with
everything that is written in it, by its address on the web. `body` is Markdown as it was written, with the HTML that GitHub lets in,
and the page makes nothing of that but pictures and words. `comments` are `{ id, author?, bot?, at, body, verdict? }`, the oldest first
and the last fifty of them, together with the reviews of a pull request: `verdict` is `"approved"` or `"changes"`. `earlier` is how many
have not come, `changes` are `{ files, added, removed, remarks }`. It is kept for a minute. Only GitHub itself is asked, or another one
that a project here comes from: an address may have been written by anybody. A picture in the text is given out only to whoever is signed
in there, so it comes through the Mac, and only from the places where GitHub keeps them.

**A board of the team** is `TeamBoard`, `{ at, id, title, url?, views, view, columns, cards, more }`, as it is on GitHub. `views` are
the ways of the team to look at it, `{ id, name }`, as far as they show columns, and `view` is the id of this one. `columns` are `{ id,
name, color? }` from left to right, by the field that makes the columns of that view, also the empty ones. `cards` are `{ id,
column?, task?, note? }` in the order of the team, as far as the filter of that view lets them through; `note` are words without a
task. There are 300 at most, and `more` says how many are missing. A task that is over has `over`, `"merged"` or `"closed"`. Under the
id `none` are the tasks that stand on no board, in columns that follow from what GitHub knows: open, in review, merged and closed
in the last two weeks. The frame of a board is kept for ten minutes, its cards for one. When something goes wrong the answer is a
refusal, and the page keeps what it had.

Two things are changed on GitHub, and only by a press of the person: whose a task is, and the column of a card, which needs a right of
its own (`project`). Without it the refusal has the code `may_not_move`, and the page offers to get it with a code. Before the first
card moves the page asks, and keeps the yes as `movesCards`. `gh` is signed in as a program of a subscription is: `Login` shows a code
(`show_code`) for the page of GitHub, which can be opened on any device. Nothing of it comes into the clipboard of the Mac.

Whose tasks the person wants to see is kept in the settings: `tasksOf` is `"mine"` or `"all"`, without it their own ones wherever there
are any. `boardTasks: false` keeps all of them off the board of the chats. `boardView` is what the board shows, `"chats"` or `"team"`,
`teamBoard` the id of the board of the team that was looked at last, and `teamViews` the views that were chosen, by board. With `movesOnBegin` the card of a task goes into the column of
what is being done when a chat about it begins.

**Folders with context** lie beside a project: calls, plans, notes, for example a vault of Obsidian. `Project.sources` belong to one
project, `State.sources` to all of them, except for those in its `Project.unwanted`. An agent is told once where they are, how many notes
each has and the three newest, and with a later message only the names of what has come since. It reads there without a question. Before
anything in there changes the person is asked, also about a new file, unless the mode is `full` or the settings of the program say
otherwise in `program`. A folder inside of the project is a part of it. A
`ContextFolder` is `{ path, access: "there" | "gone" | "refused", notes, most?, changed?, read?: { at, chatId, provider } }`: `gone` when it
has been moved or its drive is away, `refused` when macOS does not let the app in, `most` when only so many of the newest notes are looked
through, `read` for the agent whose action has led there last. A change of either list is pushed (`projects`, `sources`).

**Notes** are `{ path, name, changed, text, marks }` of the text files (`.md`, `.txt`, and `.vtt` and `.srt` of a recorded call) in the
folders that a project knows. The newest come first, with `q` those that have all the words. A note called "Plan" in a folder of the
project itself is the plan of its overview when the project has none of its own.

**Limits over time**: `GET /api/limits?days=7` is `{ accountId, key, points: [seconds, percent][] }[]`, up to 90 days.

## Speech

The page records, and Whisper on the Mac writes down what was said. The sound does not leave the Mac, is not kept and is never
written into a file.

**While one speaks**, the sound comes in pieces, so after the last word little is left to do. Every dictation has a random `id`
of its own. `at` is the sample that a piece begins with, `last=true` says that nothing more comes. Sound is 16 000 samples a
second of 16 bits, one channel, as they are, or with `small=true` in a quarter of the size for the way from a phone
(`crates/core/src/small.rs`). The first piece brings `language`, two letters or `auto`, and `words`, names that are likely to
be said, up to 600 characters. Half an hour is the most.

`have` is how many samples have arrived without a gap: the next piece begins there. What comes twice is not taken twice, and
behind a gap nothing is. A dictation that is not known, because the app was started anew or nothing came for three minutes, has
`have: 0`, and the page sends all of it once more, so it keeps everything until it has the text. `text` is what was understood so
far, of a long one the last 2000 letters, and its end may still change. It has a `version`, and with `seen=VERSION` on the next piece it
only comes when it is another one. The last piece waits up to 8 seconds for the whole text, which comes with `done`; if it is not there
by then the page asks again with an empty piece. Silence gives an empty text. `loading` says that the model is still being read.

The page shows that text in the field while somebody speaks, at the place where it will be written (`web/src/thread/message-box.tsx`). It
becomes a part of the message only with `done`.

`Voice` is `{ ready, borrowed?, fetched?, problem?, size }`. `ready` says whether that works. Without it the model has to be
fetched first. When Echo, another app, has one, that is used where it lies, and `borrowed` says so: ours needs a third of the
memory, takes its place as soon as it is there, and is fetched in the same way. `fetched` is how much of it has come, from 0 to 100.
A browser gives the microphone only to `https` and to `localhost`, which `gorynych.localhost` belongs to.

A program inside the app (`helpers/ear`) keeps the model in memory, because reading it took longer than writing down a
sentence. It begins with the first word that somebody says, serves everybody who dictates at that moment, and ends when nobody
has spoken for five minutes. For whoever dictates again within forty minutes it stays forty: an agent works for a quarter of an hour, and
the next words must not wait for the model each time. It holds 750 MB until then, with the model of Echo two gigabytes. A model that takes
more than a twelfth of the memory of this Mac goes five times sooner, and so does any when macOS says that memory is short. The program has no port and no file, and ends with the app. When it
ends too early, the core starts another one and asks once more.

In every pause Whisper reads what was said since the last finished sentence, together with the end of the text before it. A
sentence is written down for good when it was read twice with the same words and others follow. A long silence is left out
before Whisper hears it, and a quiet voice is raised (`crates/core/src/dictation.rs`). While somebody goes on without a pause it has a
glance at what has come since the last one, about once a second. That is only shown, and counts for nothing.

The page asks for the microphone without echo cancellation: with it WebKit ties the microphone and all speakers of the Mac
together, which takes seconds. Which microphone the person wants is kept by its name, an id lives as long as a page:
`voiceMicrophone`, and `voiceMicrophoneIphone` or `voiceMicrophoneIpad` for what is connected to a phone or a tablet. Without
the setting, and when there is no such microphone, it is the one of the system. In the app the page knows the names before any microphone was
on (`apps/mac/src/microphones.rs`), so nothing but the chosen one is ever opened.

## Notices

The app tells the person in the corner of the screen that an agent asks for something or that everybody in a chat has
finished, unless the main window or the window of that chat is in front. The setting `notices` says about what: `all`
(also without the setting), `asks`, `none`. `apps/server/src/news.rs` decides, and not the page.

On a phone a push comes. Its body, once opened, is a Declarative Web Push: `{ web_push: 8030, app_badge, notification: { title,
body, tag, lang, navigate, data: { chat } } }`. iOS shows it by itself from 18.4 on, an earlier one and other browsers wake up
the worker of the page (`web/public/sw.js`), which shows the same. A later one with the same `tag` takes the place of the
earlier, `app_badge` is how many chats have something for the person. It is sent when nobody has looked at the chat for 8
seconds, about the same things and under the same setting. When the overview of the finished work is there (`Brief`), the same
notice says in its place and without a sound what the work leaves to the person. An iPhone would show both side by side (WebKit bug 319860),
so it gets only the first. It knows pushes from iOS 16.4 on and only for a page on its Home Screen, and asks for permission only after a
touch.

**Somebody has looked** means somebody who is there. A window on the Mac lies in front also with the lid closed, the screen locked or nobody
in the room. So `POST /api/chats/:id/look` from the Mac itself counts at once only when the screen is open and awake and somebody has
touched the keyboard, the mouse or the trackpad in the last three minutes. Otherwise it counts as soon as somebody is back
(`apps/server/src/somebody.rs`).

A push that the service of the browser has not taken, because nobody has answered or it has too much to do, goes again after 10 seconds, a
minute and five minutes, as long as it is news: what was answered, read or taken back meanwhile does not go out, and neither does
anything to a device that was disconnected. What the service refuses is not sent again. An address that it does not know any more is
forgotten, and the page asks its browser for another one at the next opening. It does the same when iOS has taken the address back without
a word, unless the person has said no there: `refused`, kept in the setting `noNewsOn`.

What has become of a push is kept for a week, without a word of any chat: `Sent` is `{ at, what, status?, why? }`. `what` is `ask`, `done`
or `try`, `status` the answer of the service in the numbers of HTTP (missing when there was none), `why` its reason, English. Whether the
phone has shown it nobody can know but the person.

**What is heard.** News have one of three sounds: `asks` when somebody waits for the person, `ready` when everybody in a chat has
finished, `wrong` when an answer has failed. `soundAsks`, `soundReady` and `soundWrong` are on unless they are `false`. After a sound
it is quiet for five seconds, however many agents end. Only a question breaks that, and not when another question has just been heard.
What the person is not told of is not heard either.

A notice of the app takes its sound from the bundle, and macOS plays it as loud as its own alerts. An open page is told with
`{ type: "rings", chatId, sound }` and makes the same sound, once it was touched and unless this chat is in front of the person. In
the app only the main window does that, and only while it is in front: otherwise there is a notice. A browser on this Mac is not told
while the app is there. A push cannot bring a sound of its own, so a phone makes that of its system, or none (`silent`) when this one
is switched off or another was heard a moment ago. `packaging/sounds/make.ts` makes the files.

While the companion is on the desktop and in sight he says it in place of the app, and the notice comes after a minute in which
nobody has done anything about it (`Speech` in `apps/server/src/companion.rs`). A phone hears of it as always.

## The companion on the desktop

The page keeps all of it in the settings, and the app follows them:

| Setting | |
| --- | --- |
| `companion` | Who he is. Without it there is nobody |
| `companionOut` | `true`: he stands on the desktop and not over the field in the windows of the app. In browsers nothing changes |
| `companionAway` | Until when he is not seen there: a moment, or `true` until he is called |
| `companionStays` | `true`: he stays also while somebody else sees the screen |
| `companionKeys` | `false`: no keys open his slate. Which ones is `keys.slate`, without it `alt+shift+Space` |
| `companionOffered` | `true`: the wardrobe has offered it once, or he was let out already |

`apps/server/src/companion.rs` decides what he shows over all chats, what he says and what may be answered there: a yes only to what is
`light`, and only while every letter of it is seen. Where he was put is kept for every display in `companion.json` beside the data. Who he is
and the keys go along in the profile. The rest belongs to one Mac: on another one there are other programs, and others who see it.

He holds out a slate, the small card on which one gives him a task. It is a page of its own, `/slate`, or `/slate?chat=ID` to go on with a
chat. The app opens it in a window, changes its address when it is opened once more, and tells it with the event `gorynych:opened`. What
it wants of the app goes through the service, `POST /api/app/slate`.

## Other Macs

One Gorynych in another: the Mac at work, or another account of this Mac. A page only speaks with its own service. That one comes in over
there like a device does, holds a picture of the chats, and passes on what the person does with them (`apps/server/src/there.rs`; the
other side is `mac.rs`). Agents, subscriptions and files stay where they are.

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/macs` | `{ link }` | `OtherMac`. The link is one for a new device, made on that Mac |
| `PATCH /api/macs/:id` | `{ name }` | `OtherMac` |
| `DELETE /api/macs/:id` | | `{}`; everything of it goes here, and it takes this Mac off its list, now or when it is back |

`{ type: "mac", mac }` comes right after every snapshot and whenever something about the whole has changed: `{ id, name, address, state,
since?, opened?, rev, projects, roles, chats, live }`. `state` is `looking`, `here`, `away` with `since` (when it has last said something, if it
ever has), or `strange`: it does not let this Mac in any more, and nothing of it is left here. `away` with `opened: true` means that it does
answer and somebody opens the sealed line on the way ("Who is on the line"). A single change is `{ type: "there", mac, push }`,
where `push` is `chat`, `chat_gone`, `event`, `live`, `live_tool`, `projects` or `roles` as for this Mac, and `{ type: "mac_gone", id }`
ends it. Every id of its things begins with a mark, `~m3k9~`, and a request with such an id is passed on: the events of a chat, messages
with files, `look`, `line`, answers to questions, `stop`, `again`, files, and everything under `/papers` but `open`. Anything else is
`403 {"code":"stays_there"}`, and what that Mac says no to is `refused_there`, in its words and with its name. It counts its events by
itself, so their `seq` are only good within its chats and never for `after`; when `rev` has grown it has begun anew, and what was read of it
is asked for once more. `look` without a `seq` means everything there is, since a page may not have read that chat at all. While it is away
a request is `503 {"code":"away"}`: the page takes that like a lost connection, so a message waits and goes by itself when that Mac is back
soon. The end of the chats that were read last can still be read meanwhile, until this app is closed. The list of its chats is written down
here, so they stand in it also after a restart while that Mac sleeps; what was said in them is not. What was begun for one of its chats
waits on this Mac, where it was written, and is over when the message has gone there. Notices and the companion on the desktop speak of its
chats as well, with the name of that Mac behind the title. A yes, a no or a few words that are said right there go to that Mac, and an alert
says so when they have not got there.

**How they know each other.** The page of the link is never opened, and its code is never said. Both Macs have it, so with
`POST /api/mac/meet` (`{ name, key, nonce, proof }`) each shows the other that it has the code, by a sum over it and everything that has to
come through as it is (HMAC-SHA-256), and each keeps the public key (P-256) of the other. Every connection after that begins with
`POST /api/mac/hello` (`{ id, nonce }`): the one that is asked signs first, so another program at its port learns nothing but a number, and
whoever is not on the list gets no signature at all. Then `POST /api/mac/enter` with a signature over its question brings a token, which only
lives in the memory of both. Signatures and proofs name the address where the asked one is reached, so somebody in between who hands
everything on gets no further.

**Who is on the line.** A virus scanner or an employer can have a certificate of its own that this Mac believes, and then stands in between under
the right name. So behind its nonce, after a dot, each side writes the SHA-256 of the certificate that it has on this line (`with_seals` in
`mac.rs`): the calling one what it was shown, the called one what `helpers/tunnel/seal.go` has shown, the last two while one is renewed. The
nonces are signed or proven anyway, so nobody can take that out. When both say something and it is not the same, nothing goes over that
line: `409 {"code":"opened_on_the_way"}`, a link is not used up, and the page is told `away` with `opened`. One from before 0.15.2 says
nothing, and with it nothing is compared. Between two accounts of one Mac nothing is sealed.

The three requests above are open to anybody, and to a Gorynych of another account of this Mac also at the home
door: its lines pass there with these three and with such a token, and with nothing else, whatever cookie they bring (`whose.rs`).

A device that is a Mac (`Device.mac`) has no passkey and never passes for a face. It may do what `MAY` in `mac.rs` names, everything else is
`403 {"code":"not_for_a_mac"}`. It hears `GET /api/mac/stream` instead of `/api/stream`, and that tells of chats that are not put away, of
names of projects and roles, of the names that the person has given to the subscriptions in them, and of nothing else: no mail, no limits. Of
a chat it hears no other versions ("Going back"): one goes back where the chat lives, and here its events are read anew when `turned`
changes. `POST /api/mac/leave` takes it off the list.

What comes from there may be the words of somebody who has taken that Mac over. It is read into our own shapes, within limits, and what does
not fit is dropped: names, numbers, days that there are not (`marks.rs`, `way.rs`). One that talks without end has to wait, and rings no more
than twenty times a minute. A picture is what begins like one, any other file is only handed over to be saved, and no redirect is followed.
What a chat over there may look at is decided there; a page or a drawing gets the same lock here as one of our own ("Files that a chat speaks
of"), whatever its headers say.

## Windows

`/w/:id` is a chat alone, without the list and the sections, `/o/:id` the overview of a project, `/f/:chat/:file?at=PAGE` a
file that a chat speaks of, with its whole path in base64url. The page opens them with `window.open`: a browser makes a
window of it, and so does the app, which opens the same windows again after a restart. For everything else that only the
app can do the page asks the service, and only a window of the app gets an answer.

In a window of the app the page reaches to the upper edge. The strip of 28 px there belongs to macOS: the three buttons
lie on it at the left, and it moves the window, so nothing of the page may stand there.

## From outside

The service has two doors (`Door` in `apps/server/src/lib.rs`), and the listener decides which one a request has come
through, never the request. Through the outer one a link is not enough: the person also shows a face (WebAuthn, ES256,
the person always verified). On the Mac itself none of this is asked, and `needs` is always `null`.

Before the first link the page says what a connected phone can do, what protects that and what to do when it is lost. There is no link until
the person has read it, which the setting `knowsPhones` remembers. A device that is disconnected (`DELETE /api/devices/:id`) is out at once:
its streams end, every later request gets 401, its keys are forgotten, and no push goes there any more, not even one on its way.

While the way is open the Mac does not fall asleep on the charger, because nothing from outside could wake it up. The
setting `awake: false` ends that. On the battery it sleeps as usual.

### The address

A program inside the app (`helpers/tunnel`) is a node of its own in the network of Tailscale and keeps a public address
there (Funnel). Nothing is installed on the phone, the Mac opens no port, and the VPN of the Mac stays as it is. A phone that
has the app of Tailscale and is signed in to the same account comes to the same address by a shorter way. The name of the
address becomes public, so the link and the face are what protects, on both ways.

`Outside` is `{ step, url?, address?, until?, why?, problem? }`, and every change comes as `{ type: "outside", outside }`. How it is comes with every
stream as well, right after the `snapshot`, so nothing that has changed while nobody listened is missed:

| `step` | What it means |
| --- | --- |
| `missing` | This build cannot do it |
| `off` | |
| `starting` | |
| `sign_in` | The person signs in to Tailscale at `url`, once in half a year |
| `approve` | The Mac waits to be let into the network of a company, at `url` |
| `allow` | Signed in, and has to allow a public address at `url`, once |
| `opening` | `address` is known and does not answer yet, as far as this Mac can see: a minute, the first time up to ten. `why` is what is missing: `certificate`, `relay` (this Mac cannot connect to a relay of Tailscale), `name`, `silence` or `refused`, `problem` the same in the words of the program. Links lead to the address already, because a phone may see it before the Mac does, unless a certificate or a relay is missing: then nobody gets through; the first guest who gets through makes it `open` |
| `open` | A phone gets in at `address`. `until` is when the sign-in to Tailscale ends, and is missing when it does not. The page speaks of it two weeks before |
| `broken` | `problem` in the words of the program, English, unless it has decided to begin anew itself. It is tried again by itself |

**Pauses** are the times in which nobody could have come in: `{ since?, pauses: { from, to, why, load }[], misses }`, the last week,
the oldest first. While the way is open the Mac asks its own address as a phone does, once a minute and more often while somebody is
inside, and feels whether it stands still itself. What took ten seconds or longer is kept, with the reason behind it:

| `why` | What it means |
| --- | --- |
| `closed` | Gorynych itself was closed, for an update as well. After a sudden end it is known to the minute since when |
| `asleep` | The Mac slept |
| `memory` | It was on and stood still, because it was short of memory |
| `busy` | It was on and stood still for another reason |
| `service` | The way was good and the Mac awake, and only the service has not answered |
| `line` | Nothing else on the net has answered the Mac either, often because of a VPN |
| `way` | Only the address was silent |

`load` is how many programs wanted to work at once, 0 when nobody knows. `since` is when somebody has begun to look. A new pause
comes with the same `{ type: "outside", outside }` as before: ask again then. There is no address and no name in the pauses, so they can
be shown to others.

When only the address is silent, the program that keeps it does what may help: new lines to the relays after 20 seconds, and after
three minutes it begins anew. When it is the service that is silent, the program answers `GET /api/hello` in its place, after 8
seconds, with `503 {"code":"busy"}`: the way is good and the Mac awake, and only Gorynych itself has too much to do. This is so for
the first request of a connection. A later one waits for the service.

A `Trial` is the way tried from this end, because somebody at the Mac wants to know whether a phone gets in: `{ net, relay?, outer, inner }`.
`net` says whether others on the net answer the Mac, `relay` is the city of the relay that it is connected to: without one nobody comes in
from the internet. `outer` is the door for everybody, reached by way of the names and the relays of the world, `inner` the one for a phone
with the app of Tailscale. Each is `{ took }`, in milliseconds until Gorynych has answered behind it, or `{ why }`: `name` (the address is
not to be found from the Mac, a VPN may hide it), `certificate` (somebody else has answered there), `refused`, `busy` (the way is good, and
Gorynych itself has not answered) or `silence`.

`{ type: "power", battery }` comes only to whoever is outside, at the beginning of a stream and with every change. On its battery and
with the lid closed the Mac falls asleep, so a phone that has lost it can say what has most likely happened.

**A phone that does not get through** says at which step the way ends (`web/src/way`). A browser tells a page only that a question has
failed, so the page goes by the time that took, by `busy`, and by two others whom it asks whether there is a net at all:
`https://www.apple.com/library/test/success.html` and `https://derp1.tailscale.com/generate_204`. It asks them only while the Mac
cannot be reached, twice a minute at most, without cookies and without saying where it comes from, and nobody reads the answer.
`connect-src` lets the page speak to these two and to nobody else.

It writes down when that was, `{ from, to, why, how? }`, and hands it over with the next connection. The Mac keeps it for a week beside
its own pauses, puts it into its own time by `now`, adds the name of the device, and tells it nobody else. `how` is how the last
question to the Mac has ended: `refused` at once, `silent` for as long as the page waits, `broken` off, `wrong` (an answer, and not of
this Mac), `busy` or `answered`. `why` is the step that follows from it:

| `why` | What the phone has seen |
| --- | --- |
| `offline` | It was on no net |
| `no_internet` | It was on a net, and nobody has answered |
| `no_tailscale` | Others have answered, and Tailscale has not |
| `stranger` | Somebody else has answered in place of the Mac, as in the network of a hotel |
| `refused` | Everybody has answered, and the address of the Mac was refused at once |
| `silent` | Everybody has answered, and the address of the Mac was silent |
| `busy` | The Mac was awake, and Gorynych itself has not answered |
| `slow` | The Mac has answered, and nothing larger got through |
| `asleep` | The Mac was last heard on its battery, so it has most likely fallen asleep |

Where a miss and a pause overlap, both sides say the same. Where the Mac was well all the time, the fault was on the side of the phone,
and "Phone and access" says so.

`{ type: "devices" }` says that a device came or went: ask for `GET /api/devices` again.

### The network at home

For whoever cannot use Tailscale. A second program (`helpers/tunnel/home.go`) listens at one port of this Mac, at its address in the network at home and nowhere
else, and hands over to `Door::Near`. Everything behind that is as from outside: a link once, then the face, under a name of its own (`the-mac.local`), so
a device has a key for home and another one for the address on the internet.

It is open only in networks that the person has called a home, the one of the first press being the first. They are known by their router, of which only a hash
is kept. In every other network nothing listens. Whoever has an address outside of that network gets no answer.

Nobody public signs a name that ends with `.local`, so the Mac signs for itself (`helpers/tunnel/near/trust.go`). A device has to learn once to believe its root. That
root is good for this one name: its limits are critical, so nobody can pass for anybody else with it. It comes by AirDrop, or from the same port:
who speaks without a seal there gets the three steps and the root (`believe.rs`), and nothing else.

`Near` is `{ near, address?, problem?, steps?, mark?, came? }`. Every change comes as `{ type: "near", near }`, and how it is with every stream as well.
`near` is `missing`, `off`, `starting`, `open`, `elsewhere` (another network), `offline` (none) or `broken`. `steps` is where a device begins that does not
believe the Mac yet, `mark` the beginning of the fingerprint of the root, and `came` when somebody has last spoken through the sealed door: only
a device that believes the Mac does. `POST /api/devices/link?near=true` makes a link to that address. Other Macs and sites of this Mac do not go that way.

### The face

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/face/new` | | `{ challenge, host, user }`: a question for a new key, right after `POST /api/pair` |
| `POST /api/face/new/done` | `{ client, attestation }` | `{}`; the device is connected now |
| `POST /api/face` | | `{ challenge, host }`: a question for a key the person already has |
| `POST /api/face/done` | `{ id, client, data, signature, name }` | `{}`; a browser that was not known gets a cookie |

Bytes travel as base64url without padding: `client` is `clientDataJSON`, `data` is `authenticatorData`, `host` is the name
that the key belongs to. Every face brings a new cookie, so a copy of the old one is worth nothing after it.

- `make_key`: the link was good, and the key has to be made within 10 minutes.
- `show_face`: nobody has used the page for an hour, or a day has passed since the face was last shown. It also comes as
  `403 {"code":"show_face"}` before a new link, a new project, conversations from a terminal, one or all of them or new ones by
  themselves (they may bring new projects along), what opens a door in a profile, another Mac, a new or removed subscription, whatever changes
  how one gets in, and before agents may do more: `mode: "full"` for a member, a new one, a new chat or as the usual one, unless it is the
  usual one already; `Bounds` that take away a line; a tool that is allowed for good. All of this when the face was shown more than 5 minutes
  ago. What was refused can be allowed for one chat without one: `POST /api/refusals/:id`.
  The page asks for the face and repeats the request.
- `link_or_face`: nothing is known about this browser. A page installed on an iPhone does not share cookies with Safari,
  but the key is there for both.

Disconnecting a device also disconnects everything that came in with the same key, and the key is forgotten: a face shown
with it is refused with the code `forgotten_key`.

### The entrance

How one gets in without the phone in the hand, or without the Mac in reach (`apps/server/src/entrance.rs`). A password alone lets nobody in.
Beside it is needed a device that says yes, or one of eight codes that the person has on paper. What comes of it is what a link gives, a device
that has to make its key; or, with `guest: true`, an hour.

For anybody at the outer door:

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/entrance/enter` | `{ password, code?, guest? }` | Without `code`: `{ asks: { ticket, number, endsAt } }`, and the connected devices are asked. With both right: as after a yes |
| `POST /api/entrance/wait` | `{ ticket }` | After at most 20 seconds `{ state }`: `waits`, `not_me`, `wrong_number`, `late` or `replaced`. After a yes `{ code }`, that of a link for `POST /api/pair`, or for a guest `{}` with a cookie. It can be asked again when the answer got lost, and is the same one then |
| `POST /api/entrance/letters` | `{ letters, guest? }` | As after a yes. The ten letters stand beside the link on a connected device, for three minutes. Whether they bring an hour is said there. `guest: true` is for a browser that cannot make a key and so cannot stay in any case |

Every no is `403 {"code":"no_entry"}` in the same words, after the same second, also when no password is set at all: a stranger must not learn
which it was. After five wrong passwords in a row, from all addresses together, the door rests for 15 minutes, then for 30, then for an hour, over a
restart as well, and `wait` says for how many seconds. A question that nobody has answered and a wrong number count as well. Whoever brings a right
code is listened to meanwhile, or a stranger could lock the person out; a code is worn out after five wrong passwords beside it. Wrong letters are not
counted for the same reason, there are too many of them to be guessed in three minutes. A look at a
password takes 64 MB and a tenth of a second (Argon2id), so there is one at a time and four wait in line. Everybody else gets
`429 {"code":"too_many"}`.

For a connected device:

| Request | Body | Answer |
| --- | --- | --- |
| `GET /api/entrance` | | `{ setAt?, codes?, shut, restsUntil? }`: without `setAt` there is no password. `codes` is `{ left, of, madeAt, usedAt? }`. `shut`: somebody has said "This is not me" |
| `POST /api/entrance/password` | `{ new, old?, code? }` | `{ codes? }`; with the first password the eight codes, once and never again. `new: null` takes the password away, and the codes with it. `422 {"code":"too_easy"}` with the reason |
| `POST /api/entrance/codes` | `{ old?, code? }` | `{ codes }`; those from before are worth nothing any more. `422 {"code":"no_password"}` while there is no password |
| `POST /api/entrance/answer` | `{ id, number }` | `{ in }`: whether that was the number. `410 {"code":"over"}` when somebody was quicker or the time is over |
| `POST /api/entrance/refuse` | `{ id }` | `{}`; "This is not me". The password with a yes opens nothing until there is another password or somebody opens the door again. With a code it still does |
| `POST /api/entrance/open` | | `{}`; opens it again after that |

`{ type: "knock", knock }` comes to every page of the person when somebody waits for a yes, and right after a `snapshot` to one that comes
later: `{ id, name, guest, choices, endsAt, again }`. `choices` are three numbers, and only the screen outside shows the right one. `name` is the
browser and the system that it says it has, in our words and never in its own. `again`: it has taken the place of another question. Without a
`knock` nobody waits any more. `{ type: "entrance" }` says that something about the password, the codes or the rest has changed: ask again.

To change the password or the codes, a window of the app makes macOS ask for a finger or the password of the Mac (`not_the_owner` when that
is called off, `asks_already` while it is asking), and nobody types an old one. A browser on the Mac gets `403 {"code":"in_the_window"}`. A phone needs a face of a moment ago and
`old`, or `code` when it is forgotten: a thief may know the passcode of the phone. It counts its wrong ones apart from strangers. The first
password can only be set on the Mac (`on_the_mac`), so that a stolen phone cannot make a way in that is still there when it is disconnected.
With another password, or without one, all guests go, and whoever still waits for a yes to the old one gets none, also when it was said already. A device
that is disconnected takes along every guest that it has let in, with a yes or with its letters.

**A guest** (`visits.rs`) lives in the memory of the service, for an hour or until the app is closed, and its cookie is gone with the browser. Every
answer to it is `no-store`, and once it is over `GET /api/hello` tells that browser with `Clear-Site-Data` to throw away the page as well.
`hello.guest` is `{ id, endsAt, takesOffUntil }`. It never makes a key, so whatever needs a face is `403 {"code":"not_for_a_guest"}`. What it may
change is a list (`FOR_A_GUEST`): what is said and done in the chats, and of the settings only how the page looks (`LOOKS`). Everything else gets the
same no, also what is new, because it would still be so when the hour is over: repeats, skills, roles, a yes to what a folder brings, a sign-in,
what is gone for good. It may read everything but the entrance, the phones that take notices, and what would take all chats along in one
file. It goes with `DELETE /api/devices/:id` of its own `id`. Other devices it takes off only in the ten minutes after a code has let it in, until
`takesOffUntil`: then the phone is gone, and that is what it has come for.

**Whatever comes in is told**, by a link, by a key that was known, by a password, as a guest or as another Mac: on the Mac and on every phone
that takes notices, also when the person wants to hear nothing of agents. The same goes for a password or codes that have changed, for five
failures in a row, once for each run of them, and for a code that is worn out.
