# How Gorynych works, and what becomes of it after a restart

For whoever uses it, and for whoever wants to know where to look when something is wrong.

## In short

- **No chat gets lost.** Every message and every finished piece of an answer is written to the disk of this Mac at once, and what is being written every
  other second. A restart, a power cut and a crash leave all of it there.
- **Gorynych opens by itself only when it may.** That is “Open at login” in the settings, off until somebody switches it on. Its windows come
  back to where they were.
- **Agents neither start by themselves nor stay for nothing.** The program of an agent is started when somebody writes to it, and closed after 5
  quiet minutes. Its memory is free then, and the conversation stays.
- **Files go back only when you say so.** Whoever changes an earlier message can put the files back to how they were before it. First there is a
  list, what others have changed stays, and one press takes it back.
- **An answer that breaks off with the app goes on by itself.** After an update always. After a crash when that was less than an hour ago. After a
  restart of the Mac when the app is opened within an hour of the sign-in, also when the Mac has waited for its password all night. The agents
  begin one after another, and then comes what was waiting in the line. Whoever has closed the app finds a button at the answer instead.
  There is a switch for it in the settings.

## Who is at work while it is open

| Who | What for | When it comes and goes |
| --- | --- | --- |
| The app | Keeps the chats, gives the agents their work, shows the window | As long as nobody quits it. A closed window does not stop it |
| `claude`, `codex`, `agy` | The agents. Every member of every chat has a program of its own, 200 to 400 MB | From the first message until 5 minutes after the last answer, and one minute while the Mac is short of memory |
| The same for a few seconds | To ask for the limits, one after another | Every five minutes while a window can be seen |
| `gorynych-tunnel` | Keeps the address for a phone | While access from anywhere is on |
| `gorynych-ear` | Turns speech into text | While somebody dictates, and up to five minutes longer |
| `gorynych-draw` | Draws pages of files, without a way to anything else on the disk | For a part of a second |
| The companion on the desktop | Shows how things are in all chats, and speaks when something has changed | Only when somebody has let him out. The card for a task is a page of its own as long as it is open, and three minutes longer |

All of them end with the app. A server or a build that an agent has started may go on: it stands above the composer of its chat, with its address
and a button to stop it, and the app asks about it when it is closed. It never ends one by itself, somebody may be looking at that very server.

## The kill switch

You work behind a VPN, and it drops. An agent does not notice and goes on, from another address. With “Pause the agents when the VPN is off” in
“Boundaries and permissions” it stops at once instead, in the middle of a word, together with the commands and servers that it has started. When the VPN is on
again it goes on with the same answer. What you write meanwhile is sent then.

The same pause can be pressed by hand: there, in both menus of the app, in the search, and with ⌥⇧⌘K. It outlives the app: opened again, everybody
is still paused.

It does not matter whose VPN it is, and nobody touches it: macOS is asked whether everything goes out through a tunnel. Not paused are the way to
your phone, the containers of Docker, and whatever you have started yourself in a terminal. A VPN with a kill switch of its own cuts off the whole
Mac, and the two get along.

## What lies where

One folder: `~/Library/Application Support/Gorynych`, or `Shtab` for whoever has had it since then.

| What | Where |
| --- | --- |
| Chats, what was begun and not sent, settings, roles, devices, which other Macs are connected and the names of their chats | `gorynych.db` or `shtab.db` |
| Files that were sent along | `files` |
| All versions of the skills | `library.db` |
| Files of your projects as they were before each message, so that they can go back with it: 30 days, 500 MB at most, never a key and nothing that git leaves out | `before.db` |
| Further subscriptions: their sign-ins and conversations | `accounts` |
| The address for a phone | `outside` |
| Where agents ask before they do something, while there are boundaries for them | `gates` |
| When nobody could come in, and what became of the notifications: a week of each, without a word of any chat | `pauses.json`, `misses.json`, `pushes.json` |
| Where the windows and the companion stand | `windows.json`, `companion.json` |
| Comes back by itself when it is deleted | `drawn`, `models`, `updates`, and `spare`: thirty-two megabytes that are kept free, so that the trash can be emptied on a full disk |

When the usual page does not open, “Help”, “What Is Broken…” in the menu opens a plain one, which the app writes itself. The chat that did not
open is the first thing there, then what went wrong and what to do about it, what lives, and every chat as plain text. One can read it, write
on, answer an agent that waits, and restart the app from there.

What went wrong stands in `~/Library/Logs/Gorynych`, one file for each day and a week of them. The app Console of macOS shows it. There are no
words of chats, names, paths or addresses in it, so it can be sent to whoever repairs this.

Copies of the chats lie apart from it, in `~/Gorynych Backups`, unless somebody has chosen another folder: one of each of the last seven days and
four weeks, made while nobody works. No sign-in and no device is in them, and a chat out of a copy never goes on by itself.

The agents keep their own memory of a conversation, each in its folder: `~/.claude`, `~/.codex`, `~/.gemini`. Claude Code deletes what is older than 30
days. The chat goes on all the same: the agent is told what stands in it.

## What happens when

| | The chats | The agents |
| --- | --- | --- |
| The window is closed | All there | Go on |
| Somebody quits the app | All there, a half-written answer to its last word | It asks first when somebody is at work. The answer breaks off, with a button to go on. What waits in the line goes on after it |
| It is updated | All there | Pause for a moment and go on by themselves |
| The Mac restarts or loses its power | All there, but for the words of the last two seconds | Go on by themselves when the app is opened within an hour of the sign-in |
| The app crashes | The same. It does not come back by itself | A program that is still writing for nobody is ended before its conversation goes on |
| The Mac sleeps | All there | While one writes, the Mac does not fall asleep by itself. A closed lid wins |
| There is no net | Can be read as always | Fail with a reason, and a button to try again |
| A virus scanner or a program of an employer opens the line to another Mac | They stay in the list, and what was read last can be read | Nothing goes over that line until the address is excluded there. Two Macs notice it when both have 0.15.2 or newer. A page in a browser cannot: there the one who looks after that computer can read along |
| Another Mac whose chats stand here falls asleep | They stay in the list, and what was read last can be read | They are on that Mac. What is written to them meanwhile waits |
| The disk is full | What is written is safe, and there is a word before it comes to that. A new message is refused in plain words. From then on files are not remembered before messages | Their words wait in memory and are written down as soon as there is room |
| The app is deleted | Stay in the folder, and a new installation finds them. When a cleaner has taken the folder along, there are the copies | |

**When the phone is lost**: on the Mac, or on any other connected device, take it off under “Phone and access”, and it is out at once. Far from the
Mac and without another device, open the address of the Mac on any computer and come in with your password and one of the recovery codes. The
first thing it asks then is what you have lost. Without a password, or without the codes, only the Mac itself can let you in: somebody else
would come in just as you would.

After a restart the Mac waits for the password. Until somebody has typed it nothing runs, and no phone gets in. That is how a Mac protects itself.

All of this can be looked up: Settings, Status. There it says who works at the moment and for which chat, how much each holds, what lies on the
disk, and what went wrong in the last week. A report can be copied from there, without names, places and addresses.
