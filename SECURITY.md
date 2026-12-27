# When something is not safe

The app runs commands on a Mac and can be reached from a phone, so a hole in it matters. Please do not open an issue about one:
use [Report a vulnerability](https://github.com/LUTIISS/Gorynych/security/advisories/new), which only the maintainers can read.
Say what one has to do and what happens then. The newest version is the one that gets corrected.

What protects it is described in [docs/api.md](docs/api.md), "From outside": no port is open (but for one in the home network, if you open it), a link connects one device once
and for five minutes, from outside a face is needed as well, and pages keep no key. A password never lets anybody in by itself
(`apps/server/src/entrance.rs`), and at a computer of somebody else one is a guest for an hour (`apps/server/src/visits.rs`). What agents write is foreign text and never
becomes a command or a part of the page. On the Mac itself only programs of the same account get in (`apps/server/src/whose.rs`).
Another Gorynych that is let in has a key of its own and a short list of what it may do (`apps/server/src/mac.rs`), and what it says is
foreign text as well. Two of them notice a program that opens the sealed line between them, from 0.15.2 on. A page in a browser cannot notice that, on a
computer or a phone that somebody else looks after. What a folder brings along, hooks and servers, starts only after a yes (`crates/core/src/trust.rs`). A site
that runs on the Mac and is looked at on a phone stands at another port with a cookie of its own, hears of no cookie of the page and cannot speak with
the service (`apps/server/src/sites.rs`); what it can do is put cookies of its own beside ours, ask for the storage that belongs to the whole name, and at worst the phone needs a new link. A tab
that was left open with one site asks the next one after it, so look only at sites whose code you would run on this Mac as well. Questions
before dangerous commands (`crates/core/src/risk.rs`) and boundaries (`crates/core/src/gate.rs`) are a help against mistakes and not a
wall: an agent works with the rights of the person.
