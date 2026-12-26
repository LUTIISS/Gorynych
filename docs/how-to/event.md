# Something new that can happen in a chat

An event is stored for good, has a number, and every page draws it. So first ask whether it is one: what is only true at this moment is
`live` or a field of `Chat`, and what the person has to read once is a `note`.

## Places

1. **The shape**: a variant of `Body` in `crates/core/src/model.rs` and of `EventBody` in `web/src/api/types.ts`. The tag is its `kind`, a
   word in small letters. What may be missing has a `default`: old events are read with the same shape for ever. Then the events in
   `docs/api.md`.
2. **Who writes it down.** What an agent does: `Core::emit`, which waits in memory on a full disk. What the person asks for: `Writing::add_event`,
   which is refused then. What they have done already, like lines in a file: `keep_done`, which waits as well. Always under the lock, and in the order in which a page has to hear it: first the state of the
   member, then the ask.
3. **Who reads the kinds.** The compiler finds the places that match all of them. These do not fail and are easily forgotten:
   - `store.rs`: `words_of` for the search, and the lists `SAID`, `TOLD` and `NEWS`. A test there asks what the new one counts for;
   - `store/chats.rs`: the lists of kinds in its questions (`said_after`, `marks`, `is_unread`, `outline`, `story`);
   - `copy_events` in `store/ways.rs` and `store/copy.rs` (`PATHS_INSIDE`, `PROJECTS_INSIDE`, `NUMBERS`): an id, a path or the number of another
     event inside of the body is another one in a branch and after it came back from a copy;
   - `talk.rs`: whether the other agents hear of it;
   - `ways.rs`: whether it is put aside when the person goes back, or stays like `moved` and `returned`;
   - `apps/server/src/news.rs`: whether somebody who is not looking is told;
   - `digest.rs`, `brief.rs`, `traces.rs`, `chronicle.rs`: whether it counts.
4. **How it is drawn.** In an answer: a `LaneItem` in `laneItems` of `web/src/thread/rounds.ts` and its case in `contentOf` of
   `web/src/thread/lane.tsx`. About the chat as a whole: a remark, `remarkOf` in `web/src/thread/thread-view.tsx`.
5. **How it is read without a picture**: `plainWords` in `web/src/thread/plain.tsx` (when drawing breaks), `crates/core/src/export.rs`
   (chats as files, and the plain page `/state`), the copy of an answer in `web/src/messages/written.ts`.
6. **The pretended Mac**: the `Scribe` in `web/tests/mock/world.ts` writes histories, the `Actor` in `web/tests/mock/core.ts` lets a member
   do it now.

## Tests

- The core: it is stored once, a page that connects later gets it, and it is right after a restart (`Desk::restart`).
- `web/src/thread/rounds.test.ts`: where it stands among the others.
- `web/src/screens/odd-chats.test.ts`: `everyKind` has one of each, with every odd thing that words can have. A chat that cannot be drawn is
  the worst that can happen here.
- A chat with it goes to a copy and back: `--test copies`.

## An example

`git show ':/boundaries: what goes further is refused'`: `refused`, from the refusal of a command to a line in the chat with a way to allow
it. Soon after it turned out that a refusal copied into a branch still belonged to the first chat
(`git show ':/a refusal that was copied into another chat'`): the second point of the list above.
