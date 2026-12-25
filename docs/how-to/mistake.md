# Something is wrong

Somebody says that something does not work. Most work here begins like this.

1. **Which version do they have?** “Settings”, “The app” says it, and `git show ':/Version 0.12.0'` is its commit. It may be corrected
   already: `git log -i --oneline --grep=WORD` with a word of theirs.
2. **How should it be?** `docs/api.md` says it, and [traps.md](../traps.md) whether it was made before.
3. **What has the app written down?** “Help”, “What Is Broken…” shows it in plain words and has a report to copy. The log lies in
   `~/Library/Logs/Gorynych`, and each line that was written by `note!` names its place in the code. Ask the person for the report: their
   log and their chats are not yours to open.
4. **Make it happen.** With the pretended Mac or the stand-in, never with the data of the person. Seldom is it the straight way that is
   broken. Try a Mac that is slow to answer (`core.hold`), an answer that gets lost (`how: "lose"`), a restart in the middle
   (`Desk::restart`), a second message that waits already, a second device, a finger, a narrow window, the other language. If it does not
   happen, say what must have been so, and ask the person one question about it.
5. **A test that is red**, named by what the person has said.
6. **The cause, and not the place where it was seen.** A guard around the place comes on top of that, never instead.
7. **Its brothers.** Whoever makes a mistake makes it twice: look for the same thing elsewhere before you are done.
8. **Say it.** The commit says what one saw and why. If somebody could make it again, it gets three lines in [traps.md](../traps.md).

## An example

A small one: `git show ':/what is allowed once belongs to the answer'`. One with everything that came of it:
`git show ':/an address with a question mark in an answer'` closed the chat. The hole was mended first, then every piece of the page got a
guard (`git show ':/one broken piece does not take the page'`), and then a test drew everything that a chat can hold
(`git show ':/whatever a chat holds, its page can be drawn'`).
