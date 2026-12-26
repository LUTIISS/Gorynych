# Another table or column

There are people whose only copy of their chats goes through this change, so it is done the same way every time. A released step is never
edited.

## Do you need one?

A new version of the tables cannot be opened by the app before it, so nobody goes back after an update. Look first whether it fits into what
is there:

- one value that the core keeps for itself: `Store::own` and `Writing::keep_own`, under a name (`chronicle`, `bounds/everywhere`);
- something that the person chooses: a [setting](setting.md);
- a field of an event: `body` is JSON, a new field needs a `default` and no step.

## Places

1. **Ask for the number.** Several changes may be on their way at once, and two with the same number would write different tables under it.
   Whoever brings the work together gives it out.
2. **The fixture of the version that is out now**: `crates/core/fixtures/version-N.sql`, the very words of its step, `PRAGMA user_version`
   at the end, and one sentence about what it brought. From then on nobody edits it. The step that you add gets its fixture with the next
   one.
3. **The step** in `crates/core/src/store.rs`: a constant after `SIXTH`, a line `if from < N` in `Store::renew`, and `VERSION`. Everything
   runs in one transaction, new data go the same way as old ones, and a copy `before-version-N.db` is made first. A column has a `DEFAULT`
   or may be missing: old rows have nothing to say about it. What has to be filled in from them is filled in there, as the index of the
   search is in the second step.
4. **Reading and writing it**: the file of its subject in `crates/core/src/store`. There are the lists of columns (`CHAT`, `MEMBER`, `LINE`), the functions
   that read a row, the struct. What only looks goes into `impl Store`, and what changes something into `impl Writing`: whoever calls that has come through
   `store.write(|to| ...)`, where several things are written together or not at all.
5. **Erasing**: `Writing::erase_chat` names every table that has something of a chat.
6. **Copies**: `COPIED` in `crates/core/src/store/copy.rs`. A table that is not named stays out, so decide it: what opens a door never goes
   in. Then `PATHS` when there is a path in it, `take_chat` for the columns, and the numbers of events, which are other ones after a chat
   came back.
7. **Going back and branches**: `copy_events` and `ways.rs`, when it belongs to an event.

## Tests

- In `store.rs`, by the example of `chats_of_the_fifth_version_have_one_way_only_and_can_get_more`: lay the fixtures one upon another, put
  something in, open it with `Store::open`, and look at both, the old and the new. `first_version` begins it.
- `data_that_could_not_be_renewed_stays_as_it_was` has to stay green: all or nothing.
- `cargo test -p gorynych-core --test copies`: a copy with it, and back. Copies of older apps are opened as well.
- Once by hand: `GORYNYCH_DATA=/tmp/try dist/gorynych serve` with data that the last release has made in that folder. Never with those of a
  person.

## An example

`git show ':/context: folders with calls, plans and notes'` made the fourth version, a small step with its fixture. The fifth is in
`git show ':/chat: what is sent while somebody works stands in a line'`, the sixth, with everything that a copy has to know about it, in
`git show ':/messages: change, send again, ask others'`.
