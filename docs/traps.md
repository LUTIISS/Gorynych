# Traps

Mistakes that were really made here, and are mended. Each says what one saw, what it was, and what holds it *now*. When you see one of them
again, look first whether the app is older than its correction ([how-to/mistake.md](how-to/mistake.md)). If you find another one, write it
down here in three lines, and a test for it first.

## Something fails and nobody says a word

**No notice had ever left a Mac, up to 0.12.0.** `ureq` speaks TLS only when it is told with what. It opened the line to Apple, found that
it could not say anything on it, and closed it. The error went to `eprintln!`, which nobody reads in an app, and the service of the tests
had no TLS, so they were green. Found in the log of macOS: connected, 0 bytes, closed. *Now:* `WAYS` in `push.rs`, a test that waits for the
first bytes of a greeting, and `note!` for what cannot be told to anybody.

**A phone with the app of Tailscale was refused, up to 0.11.0.** Such a phone gets another address for the same name and comes by an inner
door, and `tsnet.FunnelOnly` opens only the outer one. The Mac asked its own address every minute, by the outer door, and found all well.
*Now:* `openBothWays`, a test with a small Tailscale of its own (`helpers/tunnel/ways_test.go`), and “Try the way”, which tries both.

**Behind some VPNs an IPv6 says yes at once and leads nowhere.** Libraries call over both and keep what answers first, so the address never
had a relay. *Now:* `dialRelay` and `WAYS` take IPv4 first. Whoever opens a line of a new kind does the same.

**When a VPN changes its server, open lines are dead and look alive.** *Now:* the helper cuts the lines to the relays after twenty silent
seconds (`cut` in `relays.go`), a push never takes a line that was used before, and the page believes only in a stream that speaks.

**A keep-alive that nobody hears.** A comment in a stream of events, or an event without data, keeps the line open, and the browser tells
the page nothing of it. *Now:* `alive` in `stream.rs` sends an event with one letter in it.

**`open` says yes and opens nothing.** For a moment macOS takes an app that has just ended for one that still runs. *Now:* `open_after` in
`update.rs` looks whether the app is there and asks again.

**A command of an agent is gone without a word.** It has asked for something that macOS has to allow, and the app has no words for that in
its `Info.plist`. *Now:* they are there, see [how-to/macos-permission.md](how-to/macos-permission.md).

**After a full disk everything was gone with the end of the app, up to 0.15.0.** When a larger write finds no room, SQLite takes all of it
back by itself, forgets the savepoint and may leave a transaction open. Nobody looked whether going back had worked, and whatever was said
later went into that transaction: every page showed it, and no file had it. A trigger that says no leaves the savepoint alone, so the tests
were green. *Now:* `go_back_to` in `store.rs`, and units that fill a database up with `max_page_count`.

**Somebody was at work for ever.** A program had ended with an address right behind an arrow. `clean` in `log.rs` cut that letter in two and
fell over, and with it went the task that had to say that the program was gone. *Now:* that is said before anything is written down, and
whoever hears nothing more of a program takes it for gone (`member.rs`).

**In the app "Save" did nothing in three places, up to 0.15.1.** The window asks the app before it writes anything to the disk, and the app
knew the addresses one by one. The codes to come back with, which are shown only once, the file for another Mac and a file from the tree of a
project were not among them. The tests press the same in a browser, and that asks nobody. *Now:* a unit in `sheet.rs` knows every place of
the page that saves something, and when nothing was saved the app says so.

**git had not answered, and that passed for "there is nothing".** With its working copy went a `.env` that was nowhere else. *Now:* `unsure` in
`worktrees.rs`. An `unwrap_or_default` behind a question about what may be deleted is a mistake. Up to 0.15.1 it stood in two more places: an overview
that could not be read was replaced by an empty one, with the lines of the person in it, and on a drive that was away all skills had been deleted.

**What was read counted as read before it was kept.** On a full disk the deeds of a chat were gone until the next start of the app: it was not
read again, and what was found in it had only been in the hands of whoever had failed. *Now:* what is found has its place first
(`chronicle.rs`), or a chat counts as read only when all of it was (`listen` in `replies.rs`).

**A working copy of a large project never came, up to 0.15.1.** git had twenty seconds for everything, also for laying down a hundred
thousand files, and was ended in the middle. *Now:* `patience` in `trees.rs`, and the page waits as long.

**One drive that slept hid the home folder.** All of them were gone through in one row, and the time was over before another had its turn.
*Now:* each is asked by itself, and nobody waits twice for the same one (`ask` in `apps/server/src/folders.rs`).

## Two things in the wrong order

**A question of somebody who was not waiting.** The ask was pushed before the state of its member. A Mac was always quick enough; the first
run on Linux was not. *Now:* first the state, then the ask, both under the lock.

**The page asked how things are, and opened its ears afterwards.** What changed in between was lost until the next change. *Now:* the stream
begins with everything that is not an event of a chat, also with the way from outside.

**"It is done" was told while the lock was still held.** Whoever pressed at once was refused, on a busy Mac only. *Now:* `copies.rs` tells
it after the lock is gone. And a press that finds somebody at work waits instead of being refused.

**A late word about a mode took the next choice back.** Claude Code says which mode it has, a moment after it was changed. When the person
changed it twice, the first answer came after the second press. *Now:* `changing` in `claude.rs` counts what is still under way.

**Why a program has ended comes later than that it has ended.** They are two pipes. Half a second was enough on a quiet Mac, and under load
the page said "failed" without a reason. *Now:* `last_words` in `program.rs` waits up to three seconds.

**Somebody who is about to leave was asked once more.** The one who heard that the helper for speech is gone still found its door open.
*Now:* `asked.close()` comes first in `ear.rs`.

**Moments are sorted as words.** `.1Z` comes after `.105Z`, so one event in ten stood in the wrong place. *Now:* `now` in `store.rs` always
writes three digits. Order is `seq` and `rev`, never a time.

**On a slow line the button still meant the folder before.** The person had gone into a folder and pressed “Add”, and the whole home folder became a
project. *Now:* `ahead` in `web/src/folders/walk.ts`. Look at every button once with a Mac that is slow to answer: `core.hold` does that in a test.

**A stop that came as the answer ended hit the next one.** The press was on its way, and the program held it for the answer after that, or was
ended for not hearing. *Now:* `is_answering` in `agent.rs`.

**A question stood in the middle of a sentence.** The words of a program come over its output and its question over its gate, and on a busy
Mac the question was here first. *Now:* it waits until all is read that was said before it (`Knocks` in `agent.rs`).

**A phone lost its line, and half of the files were back.** The work of a request ends where it is as soon as nobody waits for the answer.
Mended where it was found, and up to 0.15.1 it was so in five other places: a member was asked once more and nobody told it to begin, lines
stood in a file and in no chat, half of a working copy kept its name. *Now:* every request that changes something goes on to its end
(`to_its_end` in `apps/server/src/api.rs`), and `GET` changes nothing.

**It was in the file, and nobody was told.** The step after it had found no room, and the page sent the message once more. *Now:* nobody writes
without saying what belongs together (`Store::write`), and what is only noted does not keep the news from anybody.

## The programs of the agents

**They number their questions from zero after every start.** A new question passed for an old one that had been answered, and nobody could
answer it any more. *Now:* every ask has a name of its own (`member.rs`).

**A command like `/model` has no answer.** Counting messages and answers one by one moved all answers behind it to the message before.
*Now:* one rule for the core and for the page: `unanswered.rs` and `web/src/thread/unanswered.ts`.

**Our own agent was taken for a terminal, in 0.5.0.** Claude Code leaves a note about each of its processes, also about those that we start,
and the chat went on with a copy at nearly every message. *Now:* the `entrypoint` of ours begins with `sdk`.

**Their automatic modes are not ours.** That of Claude Code let a push through and refused other things, both without a word to the person.
*Now:* all work in the mode in which they ask, and `risk.rs` answers.

**A core that was started from an agent hands its environment on.** The new conversation then takes itself for a part of the old one and
keeps no history. The same with a key: the program bills it. *Now:* `INHERITED` and `KEYS` in `program.rs`. Tests set both on purpose.

**An app from the Finder has nearly nothing.** Its PATH is bare, it may open 256 files, and nobody has said which letters are shown, so
programs were not found and Russian became question marks. *Now:* `SEARCH_PATH`, `allow_more_files` and `letters` in `program.rs`.

**What others have said could pass for the person's words.** An agent only had to write the line that begins them. *Now:* every line of
others is quoted (`talk.rs`).

## Boundaries

**"Once" outlived its answer.** It was forgotten when nothing was left to answer. With the next message already waiting that never came, and
a second command of that kind went through without a word. *Now:* it is kept with the message of that press (`allow_once` in `bounds.rs`)
and ends with the answer to it (`has_answered`): `what_is_allowed_once_does_not_reach_a_message_that_waits_already`.

**A refusal was copied into a branch and still belonged to the first chat.** “Allow” there would have changed the other chat and spoken into
it. *Now:* `copy_events` gives it a new name. Whatever has an id inside of an event needs that, see [how-to/event.md](how-to/event.md).

**`make ship` pushed, and no boundary had seen it, up to 0.15.1.** Its `Makefile` had a comment in the letters of Windows, and what is no UTF-8 counted
as an empty file. *Now:* `words_in` in `risk.rs` reads what it can, and never opens a pipe.

## The page

**An address with a question mark in an answer closed the chat.** `split` with a group gives `undefined` where the group took no part. The quick
replies took it for a sentence, and one mistake in a small thing beside the chat took everything down. *Now:* TypeScript calls it `string[]`, so say
`(string | undefined)[]` yourself. `Broken` and `Extra` guard every piece, and `odd-chats.test.ts` draws chats with everything that can be odd.

**The strict rules for a foreign file were written over by our own.** One layer set the header for every answer, so a script in a file of an
agent could have run as ours. *Now:* `or_insert_with` in `guard.rs`, and a test on the real answer.

**The chat did not follow its end any more, for reasons that nobody could see.** A menu, another width, a press while the text got shorter:
each looked like a person who scrolls. *Now:* one rule in `follow.ts`, and only a hand counts as a person.

**Another width threw one out of the answer.** Everything gets another height, the browser moves the view, and the page took that for a
person. *Now:* what begins in sight is held (`use-thread-scroll.ts`).

**In WebKit Backspace outside of a field leads a page back, and a pressed button does not get the focus.** *Now:*
`web/src/thread/stray-keys.ts` brings letters to the field. Never rely on `document.activeElement` after a press.

**A long press opened an empty menu.** The menu had learned about its row from a right click, and a finger makes none. *Now:* try everything
that hangs on `contextmenu` with a finger: `iphone` in the tests.

**A piece that comes with its first use undid that use.** The preview of a file is mounted by the first name that somebody points at, and an
effect of its own, "another page: close it", ran at once. So the first preview after every start was gone before it was seen, and the second
one came. *Now:* it compares with the place before (`web/src/papers/preview.tsx`). Whatever stands in `Once` begins in the middle of something.

**What comes later may lose the first letters.** Command K in the first second opened nothing yet, and the words went into the message. *Now:* the
field of the search belongs to the first screen (`web/src/search/search-frame.tsx`), and `later` hands its props to what stands there meanwhile.

**No motion, and everything came a frame late.** `transition-duration: 0.01ms` for every element gives every element a transition of
everything, so each change was painted with its old values first, and the start showed a frame without styles. *Now:* `0s` in
`web/src/index.css`. Nothing here waits for the end of a transition.

**The window could not be moved.** The page reaches to its upper edge and got every press there. *Now:* `grip.rs` asks the page what lies
under the pointer.

## The phone

**"This connection is not secure."** iOS says so for every first request that is cut off, and stays there. *Now:* the helper waits longer
than a phone does and turns nobody away (`guests.go`), and nothing loads itself anew before all of the page is there.

**Every restart cost fifteen seconds.** The entrances of Tailscale held on to a session that nobody knew any more. *Now:* `entrances.go`
remembers and greets them, and a helper that ends says goodbye to every line (`sayGoodbye`).

**A cookie of `localhost` goes to every port of the Mac**, and so to every other server that somebody develops there. *Now:* the page lives
below `gorynych.localhost`, and a page that asks by number is refused. Such a cookie can have any letters in it, and all come in one line: read it as
bytes (`cookies` in `guard.rs`), or a word that is not Latin makes a stranger of the person.

**What a stranger leaves in a browser outlives the stranger.** While the app is closed any program may listen at its port. If the person opens
the bookmark then, that program can leave a worker behind which later answers for us, with the cookie of the person. *Now:* the name for
browsers of this Mac is another one after each start of the app, and the menu leads there (`Server::home`).

**A chat that was left open on the Mac was never told to the phone, up to 0.12.1.** The window still lay in front, before nobody, so every
answer counted as read at once. *Now:* `lies_open` in `somebody.rs` asks macOS whether somebody is there.

**iOS takes the address for notices back without a word.** The page then said that they are off, for ever, because the person had been asked
already. *Now:* whoever has said yes and never no gets another one at the next opening (`web/src/news/here.ts`), and one that Apple does not know
any more is forgotten.

**An iPhone shows two notices of one name side by side** (WebKit bug 319860), where everybody else puts the second in the place of the first.
*Now:* one that only adds to the first does not go there (`takes_the_place` in `push.rs`).

**Builds made the phone wait.** macOS runs a VPN in the class "utility", and beside a build in the usual class it waits at every packet. `nice` does
not change the class. *Now:* `worker` in `program.rs` puts agents and all they start behind the rest. Your own builds want `taskpolicy -c utility`.

## Speech

**The first words were lost, for three to eight seconds.** With echo cancellation WebKit ties the microphone to all speakers first, and gives zeros
meanwhile. The page took them for sound. *Now:* `echoCancellation: false`, and a recording begins with the first real sound (`recorder.ts`).

**The music in the headphones broke off for a second** at the first dictation after each start. WebKit names the microphones only after one was used,
so the page opened the one of the system first, and for the microphone of Bluetooth headphones macOS turns them to the sound of a call. *Now:* the app
tells its page the names beforehand (`apps/mac/src/microphones.rs`), and `--check` says whether it does.

**Every dictation began with seconds of nothing.** A large model went after one minute, and an agent needs longer for its answer. *Now:* `Habit` in
`ear.rs`.

**A sentence across half a minute was gone.** Without times Whisper goes on by exactly thirty seconds. *Now:* it writes the times, and they are taken
off afterwards.

**No capitals and no full stops.** Whisper goes on in the style of what it is told, and the list of names that it was given had no end. *Now:* the
list ends with a full stop.

**Silence became words**, often the credits of some subtitles. *Now:* Silero finds where somebody speaks, and only that is read.

## The build and the update

**The signature did not hold after another unpacker.** The zip had the marks of the Finder as files. *Now:* `ditto` without them, and `bundle.sh`
unpacks it with `unzip` and looks again.

**The program said on whose Mac it was built.** Rust writes paths into it for its last words. *Now:* they are mapped away, and `bundle.sh` stops when
the home folder stands anywhere in the bundle.

**A running program ended when it was built anew.** macOS ends it when its file changes under it. *Now:* take the old file away and lay the new one
there (`scripts/build.sh`).

**The window was suddenly not connected.** macOS ends the network process of WebKit when it likes, and a cookie of the session goes with it. *Now:*
the key of the window is in its User-Agent, new at every start (`guard.rs`).

## Tests

**They found the real release in the net** as soon as there was one, and tried it. *Now:* a test says where to look, and no test knows a real address.

**Four hundred folders were left in the temporary folder.** Tests cannot tell which of them is the last. *Now:* the next ones sweep behind those
before (`sweep` in the stand-in).



**A run over all screens took the whole Mac down**, with 67 GB in the end: the WebKit of Playwright never gives memory back. The window of the app
does not grow. *Now:* all of them run on GitHub, see [testing.md](testing.md).

**Every `AudioContext` in WebKit opens the speakers.** Somebody sat beside them. *Now:* no page of a test gets a real one (`unplugged.ts`).

**`pnpm dev` could change nothing.** Vite rewrites Host and leaves Origin, and the service took it for a page from elsewhere. *Now:* `vite.config.ts`
sets both.
