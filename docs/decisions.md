# Decisions

What was decided and why. Each of these looks like something that one could simplify, so read the reason first. *Not* names the other way
that comes to mind, tried or only thought through. If you still want to turn one around, say so to the person before you write code.
Mistakes and how they were found are in [traps.md](traps.md).

## What the app is built on

**Subscriptions, and not keys.** The official programs do the work in the modes that they have for other programs: `claude -p` with
`stream-json`, `codex app-server`, `agy acp`. People pay for them already. Keys in the environment are taken away before a start, or a
program would bill them. *Not:* talking to the models ourselves, which costs money again and has no tools.

**The chat is drawn by us.** Not by a terminal in a window: a terminal is of no use on a phone, cannot show three answers side by side, and
nobody could put a question with buttons into it.

**One conversation for each member, and one subscription for good.** A member never changes its subscription. Its program remembers what it
did, and nobody else can. Whoever wants another one adds a member, who is told the chat in words. *Not:* one history that is sent to
whichever model: no program would remember what its own tools have done.

**Members are not kept out of each other's way.** They share the folder, as programs in two terminals do, and are told to read a file again
before they change it. A working copy of git is there for whoever wants them apart. *Not:* locks on files, which no program would honour.

**A protocol only translates.** The three files of the providers know the shapes and nothing else, so each can be tested on recorded
messages alone. What is decided stands in one place for all three (`agent.rs`, `member.rs`, `risk.rs`).

**An account is a folder**, and no login is ever read. The variable of the program moves everything it keeps, its login too. So accounts
cannot mix, and there is no list of them that could be wrong. Further accounts take rules, skills and settings of the main one by links:
whoever has set up guards expects them everywhere.

**Nothing of ours is in between.** No server, no account, no numbers about use. The app goes into the net for a newer version, for the model
of speech, and, if somebody turns that on, for the address of a phone and for its notices, which are sealed.

## The core

**One lock, and what is stored is pushed under it.** See [architecture.md](architecture.md). *Not:* a lock for each part. It would be faster
in theory, and in practice somebody would push before storing, or hold two of them in another order.

**Everything has a number.** Events have `seq`, everything else that changes has `rev`. So a page that was away gets just what it has
missed, and whatever arrives late is known to be old. *Not:* comparing times. Two things happen in one millisecond, and clocks jump.

**A request can be repeated.** The page gives a `key` with everything that must not happen twice, and the core keeps the answer. On a phone
an answer gets lost easily, and nobody can tell that from a question that was lost.

**One way for old and for new data.** The tables of a new installation are made by the same steps that an old one goes through, so there is
only one shape to test. A released step is never edited: there are people with such data.

**Going back in a chat never cuts anything.** What stood after the changed message is put aside, and each program goes on with a copy of its conversation
that ends there. The files stay as they are until the person says otherwise, and every agent hears what the other version has changed.

**Files go back by name, after a list and a yes** (`before.rs`). With three agents in one folder the work of the others would go along. So the folder is
looked at before every message, now and then during an answer and after it, and each change is written down with whoever has made it. A tool names
its file; of a command only the time is known, and the page says so. Offered is what the answers that go aside have changed. What somebody else has
touched since is named with them and left alone, and when the person wants it all the same, only the lines of those answers go wherever they can be
told apart. One more moment is kept right before, so one press takes all of it back. *Not:* the checkpoints of Claude Code, which put back whole
files and know nothing of commands and of others, and a stash or a commit of our own: nothing of ours is ever in the repository of the person.

**What broke off goes on by itself**, after an update always, after a crash or a restart of the Mac once: whatever it did may be what has
brought the app down. Whoever has closed the app has been told what breaks off, and finds a button. Agents begin one after another.

**What an agent says on a full disk is kept in memory, what a person does is refused.** An agent never says the same again, and a person can press again.

**Copies lie apart from the data**, in the home folder: a program that cleans up behind a deleted app takes the data along. No sign-in, no
key and no device is in them. What comes back from one never changes what is here.

**No model is asked where counting is enough.** What somebody often says, which chat belongs to which project, the chronicle: all of it is counted here.
Only overviews and a few quick replies are written by the smallest model, and only once the person has agreed or somebody looks.

## What agents may do

**“Decides on its own” is our own rule, the same for all three** (`risk.rs`). The programs work in the mode in which they ask, and the core
answers. Tried with the real ones: their automatic modes let a push through, or refuse something without a word. It is a list of what people
regret, not a wall. The working copies of a repository count as its project, and something new may be put anywhere in the home folder.

**Boundaries are held where they can be, and only said where they cannot** (`bounds.rs`, `risk/acts.rs`). What goes too far is refused in the mode that
never asks, with the reason, and the agent goes on; in “Decides on its own” the person is asked. Claude Code and Codex tell of everything first, also of
what their own settings allow (`gate.rs`), and every silence there is a no. What a program does without telling is only said to it, and the page says which
of both it is. *Not:* calling it a guarantee, writing into the settings of the person, and waiting at night for somebody who sleeps.

**What a folder brings runs only after a yes** (`trust.rs`, `trust/brings.rs`). In a terminal the programs ask once whether a folder can be trusted, and in
the way they are started here they ask nobody: the hooks and servers of a cloned repository ran with the first message. So the core looks before every
message, and the agent begins at once without whatever nobody has allowed. A yes is for the commands as they are, with the scripts that they name, and not
for the folder: a pull request in a working copy brings others. What is not known to be harmless is named. Who has written it is no matter, so an agent
that writes a hook for itself has gained nothing. Where somebody had worked before, and what a terminal trusts, counts as allowed once. *Not:* a question
before the first word, trust by the path, and writing into the settings of the person.

**What an agent hears of the others is quoted line by line**, so nobody's words can pass for those of the person (`talk.rs`).

**What agents leave running is told, and ended only by the person.** Somebody may be looking at that very server. It is known by a mark in its
environment (`left.rs`), also after a restart. macOS hides the environment of its own programs: a bare `ruby` of the system is not seen.

**From the page only that is started which has run here before** (`servers.rs`). macOS tells its program, its words and its folder, and the person sees
all of it once: the yes is for exactly that, because a program can call itself as it likes. *Not:* a field for a command, which would make a shell out of every phone, or a command out of a chat or out of the scripts of a
project. Docker is asked, and never started or stopped: databases of other projects stand on it (`containers.rs`).

**Agents give way.** What they start runs a class below the rest (`program::worker`). macOS has a VPN in that very class, and beside builds
in the usual one a ping through it took 160 ms instead of 40. `nice` made no difference.

**What is in a file is foreign.** A program of its own reads it, one for each drawing, with the open file and nothing else, twelve seconds
and a gigabyte at most (`drawer.rs`). When it breaks, one page is missing. The chat gets pictures and plain words, never a file as it would
like to be. Office is read by macOS itself, Quick Look and a WebKit without a window (`office.rs`), once for every version of a file. *Not:*
libraries for each format inside of the core, and asking for Office.

**The kill switch holds the agents and closes the way for everybody else.** Whoever is held goes on later, and whoever is cut off loses the work. A
browser is not ours to hold, so there macOS closes the way (`lock.rs` says why like this).

## The page

**The window of the app is a browser window.** It shows the same page that a phone gets, so there is one interface to build and to test. The
page has no way into the app, because agents write what stands on it. *Not:* a native interface, and a bridge between page and app.

**A phone needs no app and no VPN.** A link, Face ID, and the page on the Home Screen. An app of our own would have to go through a shop, and a VPN on the
phone is one more thing that can be off.

**Settings and drafts live on the Mac, not in a browser.** So every device has the same ones, and what was begun on the phone waits on the Mac. The
core keeps the settings and does not understand them, but for the language and a few that it needs.

**A chat follows its end until the person scrolls up** (`web/src/thread/follow.ts`), also behind another window. One rule in one place:
several of them had stopped it for reasons that nobody could see.

**Nothing runs from under the hand.** What is read, pressed or selected stays where it is while others write. Whatever changes the height of
something above has to hold the line that is read (`web/src/thread/use-thread-scroll.ts`).

**The first screen comes alone.** The frame, the list of chats, the field of the search and the connection are one script, with only the words that it
says (`web/words-apart.ts`). The chat, the files and the other places are three more (`web/src/later`), fetched as soon as it stands. The build limits
the first screen and the first chat (`web/vite.config.ts`). *Not:* a file for each place, a wait at every press, or for each language, mostly unsaid.

**Dialogs live in the address** (`web/src/lib/overlay.ts`). A reload in the middle of a sign-in comes back to the same place, and the back key closes one.

**The interface has no colour of its own.** Colour means something: a program, a warning, a mistake, a success. Themes are to be played with and
still have to be readable, and a test measures that.

**Russian and English stand beside each other**, and neither is the translation of the other (`word!`, `say!`, `ru.ts` with `en.ts`). Whoever changes
one sees the other. A sentence that is missing in one of them does not compile. *Not:* files of a translator, which rot in silence.

**Nothing is animated for its own sake**, and what moves stands still for whoever has asked macOS for that.

**What is news is decided once** (`apps/server/src/news.rs`), for the corner of the screen, for the phone and for the ear. Several that end
at once are heard once, and then it is quiet for five seconds: with three agents in five chats it would ring all day. Only a question breaks
that, because somebody waits. *Not:* a sound for each agent, and sounds that a page decides on by itself.

**A chat that lies open counts as read only when somebody is there** (`apps/server/src/somebody.rs`): the screen is open, this account in use, and
something was touched in the last three minutes. The window lies before an empty chair as well, and the phone would hear nothing of that chat.
Whoever has read for longer gets one notice too many; with ten minutes, whoever has left would hear of it too late.

**A notice that nobody has taken goes again, one that was refused does not** (`Pace` in `apps/server/src/push.rs`): after 10 seconds, a minute and five
minutes, as long as it is news. *Not:* for hours. A notice about something that was answered long ago is worse than none.

## On the desktop

**The companion is drawn by the app, and his slate is a page** (`apps/mac/src/companion`, `web/src/slate`). He stands there all day, so he may cost next to
nothing: his outlines are taken from the page once (`web/src/companion/flat.ts`), macOS draws them, and while nothing goes on he only looks every
five seconds whether all is well. The slate has fields, lists and a microphone, so it is a page, begun when it is wanted and gone three minutes
later. *Not:* a page for him as well. It needs some seventy megabytes instead of four.

**He takes nothing away from the person**: no focus, no sound, no press that is meant for what lies behind him, no place on a screen that one
program fills. He speaks when something has changed, once, and one press sends him away. Creatures like him in other apps stop hearing the
mouse after some hours and want a restart, so he asks macOS now and then who would get a press on him, and is made anew (`health.rs` there).

**From the desktop one allows only what can be taken back and wants nothing of others** (`is_light` in `risk.rs`), and only while all of it is seen. Everything
else leads into the chat, where one reads what came before. *Not:* a yes to whatever fits: in passing people read the first words.

**While he is in sight macOS waits a minute with a notice** (`Speech` in `apps/server/src/companion.rs`). One of the two is enough, and whoever
was not there still gets it, with its sound. A phone hears of it at once, as always.

**He steps aside while others see the screen**, as far as macOS tells it. The function for that is not public, so it is looked for when it is needed,
and without it he stays. The setting says that it is not always noticed. *Not:* calling it hidden from recordings.

## From outside

**No port is open.** The Mac calls out, and Tailscale Funnel hands over what comes. TLS ends on the Mac, so whoever is in between sees sealed bytes. Nothing
is installed on the phone, the VPN of the Mac stays as it is, and it is free. *Not:* Cloudflare and ngrok, who take the seal off on their side; iroh, which
cannot go straight from a browser; a relay of our own, because then there would be a server that we answer for.

**The address has two doors.** A phone with the app of Tailscale comes straight to the Mac, everybody else through relays (`openBothWays`).

**A silent address repairs itself**, and says whose fault it was (`helpers/tunnel/watch.go`). The helper asks its own address once a minute, as a phone does.
When only that is silent it opens new lines to the relays after 20 seconds and joins the network anew after three minutes, never while somebody is inside, and
not when it is our own service that does not answer.

**Nobody is cut off, however slow they are.** iOS shows a first request that ends too early as a page that is "not secure", and stays there. So the helper
waits longer than an iPhone does, and a full house lets go of whoever was silent for longest (`helpers/tunnel/guests.go`). The first words, and the script
that asks again, stand in `web/index.html` itself.

**Nobody in the house can knock** unless the person has opened that door. The library of Tailscale would open a port for the whole network, and is kept from
it (`ports.go`).

**At home the Mac signs for itself, for one name** (`helpers/tunnel/near/trust.go`), because a face and notices exist only under a seal. *Not:* an address of
ours with a real certificate for every Mac: a server that we answer for. *Not:* a root without limits: whoever steals that passes for any bank.

**A link connects once, and from outside a face is needed too.** The name of the address is public, so it protects nothing. What a connected phone can do is
said before the first link and agreed to (`web/src/components/full-access.tsx`). *Not:* in a line under the code, which nobody reads then.

**A password never lets anybody in by itself** (`apps/server/src/entrance.rs`): it can be read over a shoulder or typed into a copy of our page. So a device
says yes, with the number from the other screen and with a look at its address, because a copy shows that number too; or a code from paper is right as well.
Every no is the same after the same time. *Not:* mail, messages, a yes without a number.

**No stranger can lock the person out.** A right code goes through while the door rests, and nobody counts wrong letters. What they bring is said on the
device that shows them. *Not:* where they are typed: any program on that computer could make itself a device of the person.

**The first password is set on the Mac, and a phone needs the old one beside the face.** Whoever has stolen a phone with its passcode has the face, and could
make himself a way in that outlives the phone. What lets agents do more needs a face too, but for one chat in the middle of an answer.

**Another Mac is a guest with a short list, and no second home.** The service comes in there with a key of its own and hands on what the person does in its
chats; the page speaks with its own service only (`apps/server/src/there.rs`). What it may do there is written down in one place, `MAY` in `mac.rs`: talk,
answer, stop, look at files of a chat. Nothing on that list lets anybody new in, because the Mac at the other end may have been taken over, and what comes
from there is read as foreign. Whoever says yes for the agents can do what they can, and the person reads that beside it. *Not:* a frame with the page of the
other Mac, which would be a foreign page inside of ours; the cookie of a phone, which could do everything; one history for all Macs, which needs a server.

**A site of this Mac has a port of its own on the phone, and no name of its own** (`apps/server/src/sites.rs`). A second name would keep the cookies apart by
itself, and cost one more sign-in to Tailscale and one more certificate. *Not:* a way below our address or a frame in our page, where a script of the site
could speak with the service; a door that is always open; a worker of a site, which would answer for the next one, so nothing is tried without a net there.

## Speech

**It is written down on this Mac**, by Whisper, in a program of its own that keeps the model in memory while somebody dictates: reading it for every
sentence took longer than the sentence. It writes in every pause, each time from the last finished sentence on, so no word is cut in two and little is
left to wait for at the end. No sound is written into a file. *Not:* Parakeet, seven times faster: it breaks English words in Russian speech.

**What somebody writes tips the scales of what is heard** (`likely` in `voice.rs`). Whisper guesses the language of every passage, and words that it
takes for another one come back translated: short Russian with an English word came out in English. So the language of the last messages needs fifty
times less to be believed than English, which was measured, and still every English phrase was heard as one. *Not:* a language that has to be chosen
first. Many people mix two of them within an hour.

**A sentence is believed when it was read twice with the same words** (`dictation.rs`). Whisper puts a full stop where there was only a breath.

**Words are seen a second after they were said, in the field itself.** Many people speak for ten seconds without a pause, and whoever sees nothing
thinks that nothing is heard. So there is a glance in between: one guess instead of five, 0.3 seconds. It is often wrong in the last word. *Not:* its
words in the message, and a smaller model for it, one more to fetch and to keep.

## The project

**Programs that pretend, and no mocks inside.** `crates/stand-in` speaks the real protocols over real pipes, so starting, stopping, dying and waiting
are tested too. The page has a pretended Mac for the same reason.

**The signature is our own.** macOS remembers permissions by it, so they stay from version to version. Apple does not know it, and that is why a new
installation needs one command in the terminal. An update is believed only with the same certificate, a newer number, and a page that shows
(`apps/mac/src/update.rs`).

**What went wrong is written down so that it can be given to a stranger** (`log.rs`): everything goes through a sieve that knows paths, addresses,
keys and whatever stands in quotes, and rather takes too much. Of a chat only the beginning of its id is there.

**There is a page for when the page does not open.** `/state` is written by the service itself (`apps/server/src/plain.rs`), without React and without
a file of the build: the chat that did not open first, then what went wrong, what lives, and every chat as plain text that one can go on with. A
mistake in one answer once took a whole chat away, and nothing said why. *Not:* parts of the usual page, which may be what is broken.

**Nothing personal is in the public repository.** The work goes on in a private one, and the same history is published without it. So a commit has
another number there: name it by its first line.

**One lead brings the work together.** Several agents work at once, each in a clone, and hand over patches. The lead is the one whom the person has
given all of it, and nobody else commits, numbers the versions of the tables, or releases: two could take the same number within an hour.
