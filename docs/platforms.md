# Where it runs, what it is made of, what it talks to

For whoever wants to know whether Gorynych fits: onto this computer, into this company, beside these services. How the parts work together
stands in [architecture.md](architecture.md), what comes next in the [roadmap](../ROADMAP.md).

## Where it runs

| | |
| --- | --- |
| **A Mac with Apple silicon, macOS 14 or newer** | Yes. This is what it is made for |
| A Mac with an Intel processor | No |
| A phone, a tablet, another computer | As a second window into your Mac: over a link, in the browser, with nothing to install. Safari 17 and Chrome 120 or newer |
| Several Macs | Yes. Each has a Gorynych of its own, and their chats stand in one list |
| Linux | Not yet. The service runs there and is tested there with every push, see [below](#on-linux-and-on-a-server) |
| A server of your own | Not yet, for the same reasons |
| Windows | Not yet. Some of it does not build there, see [below](#on-windows) |

One Gorynych belongs to one person: it works with the rights, the files and the subscriptions of the account in which it runs. There is no
server for many people in it, and no administration of one.

## What it needs

- **At least one of the three programs,** installed and signed in: `claude` (Claude Code), `codex` (Codex) or `agy` (Antigravity). It
  works on their subscriptions and wants no key for any API. Keep them up to date: this is written against what they say today.
- `git` for branches, working copies and going back, and `gh` for tasks and boards of GitHub. Without them the rest works.
- **Memory:** an agent that works is a program of 200 to 400 MB. It is closed after five quiet minutes, or after one while the Mac is short.
- **Disk:** 60 MB for the app, 574 MB more for the model of speech, if somebody wants to dictate. The chats themselves are small.

## What it is made of

| Part | Written in | With |
| --- | --- | --- |
| The core: chats, agents, files, git, limits | Rust | `tokio`, SQLite (`rusqlite`, built in) |
| The service: requests, the live stream, who may come in | Rust | `axum`, `argon2`, `p256`, the TLS of the system |
| The window, the Dock, the menu, the companion on the desktop | Rust | `tao`, `wry` (the WebKit of macOS), `objc2`. No Electron, no browser inside |
| The page | TypeScript | React 19, Tailwind CSS 4, Radix, Vite |
| The way for a phone | Go | the library of Tailscale (`tsnet`) |
| Speech to text | C++ | whisper.cpp, on this Mac |
| Drawing PDF, documents and pictures | Rust | what macOS draws them with, in a sandbox without files and without a net |
| The landing page | TypeScript | no framework |

Everything is under the MIT license, and what comes from others is named in [THIRD-PARTY.md](../THIRD-PARTY.md).

## What it talks to

There is no server of ours, no account with us and no telemetry. Chats, settings and copies are files on this Mac
([where](how-it-works.md#what-lies-where)).

| Where to | When | What is sent |
| --- | --- | --- |
| The makers of the three programs: Anthropic, OpenAI, Google | While an agent works | Your messages and whatever files the agent reads for them. The programs send it, as they do in a terminal, under your subscription and its terms |
| `api.github.com`, `github.com` | Every six hours, for a newer version. “Settings”, “The app” switches it off | Nothing about you |
| GitHub, by way of `gh` | While you look at tasks or a board | What `gh` asks for, under your sign-in there |
| `huggingface.co` | Once, when you press to get the model of speech | Nothing about you. What you say stays on the Mac |
| Tailscale and Let's Encrypt | Only with “Access from anywhere” | The name of the address, and sealed bytes between the phone and the Mac. Nobody on the way can open them |
| The push service of the phone: Apple, Google, Mozilla, Microsoft | Only with notifications on | A notice that is sealed for that phone |
| Another Mac of yours | Only when you have connected it | Its chats, sealed from Mac to Mac |

In a company with a firewall the first line is what has to be open, the rest is a matter of taste. No port has to be opened towards the Mac:
the service listens to this Mac only, and the way for a phone is a line that the Mac opens from inside.

## What it goes together with

| | Today | How |
| --- | --- | --- |
| Claude Code, Codex, Antigravity | Yes | Their official modes for other programs. Your skills, rules and settings of each count here as well |
| Conversations from a terminal | Yes | Found, continued here, and back again |
| git, wherever the repository lies | Yes | Branches, working copies, commits, what has changed |
| GitHub and GitHub Enterprise | Yes | Tasks, pull requests and boards, through `gh` |
| Notes, calls and plans: a folder of Markdown, a vault of Obsidian | Yes | Connect the folder, and agents look there when a task needs it |
| **Any service that has an MCP server** | Yes, by hand | Connect it to `claude`, `codex` or `agy` in a terminal (`claude mcp add`, `codex mcp add`, `agy mcp add`), and it is there in the chats. A tool that only looks goes on by itself, any other asks first |
| Jira, Confluence, GitLab, Metabase, DataHub | Next | A page that connects them for all three at once, for the cloud and for a server of the company, to read only at first |

An agent that reads a page which anybody could have written, and can write somewhere at the same time, can be talked into something. That is why
tools of foreign servers ask, and why reading alone is the first step for the services above.

## For a company

- **Whose data go where** is decided by the subscriptions that people sign in with. Gorynych adds nobody to that list.
- **What an agent may do** without a question is set for everything, for a project or for one chat, and pushes, publishing, deletions and
  keys ask by themselves. It is a help against mistakes and against a hostile folder, and no wall: an agent works with the rights of the
  person ([SECURITY.md](../SECURITY.md)).
- **What is not there:** a common administration, a sign-in through the directory of a company, a record for an administrator. The app is
  signed, but not by a developer whom Apple knows, so a Mac under strict management may refuse it.
- **Behind a VPN:** every agent can be made to pause as long as the VPN is off. It is a help and no firewall: it holds what was started from Gorynych, a
  fraction of a second after macOS has told of it.
- **It can be checked:** the code is open, every release is built from a commit that is named, and what goes into the net stands above.

## On Linux and on a server

The core, the service and the page have nothing of a Mac in them that would stop them. `gorynych serve` starts on Linux, `gorynych link`
connects a browser, and every push is tested there with the pretended programs. What is missing until one can call it done:

- **Foreign files** are drawn by macOS in its sandbox. Elsewhere a PDF or a document has no preview, and Antigravity does not start in a
  folder whose commands nobody has allowed, for want of the same sandbox.
- **Signing in** to a subscription from the page. On Linux one signs in with the program itself, in a terminal.
- **What lives:** the list of programs that an agent has left running, how much memory each takes, and a program that still writes after a crash.
- **Speech**, the helper for the address of a phone and a package that brings all of it, starts it with the machine and renews it.
- **Folders** are those of a Mac (`Library/Application Support`), unless `GORYNYCH_DATA` names another one.

For a server it helps that nothing has to be opened there: the address for the phone and the browser is a line from inside. Such a server holds
the sign-ins of one person and lets agents run commands, so it belongs to that person alone and to nothing else of value.

## On Windows

The page and most of the core are the same. To be built anew are the window with its menu and its notices (WebView2), updates with a signature,
the closed room for foreign files, the way in which the service recognises programs of the same account, and the rules that decide which command
has to be asked about, for PowerShell. The parts that use what only Unix has do not build there yet.
