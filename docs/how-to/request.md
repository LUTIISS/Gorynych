# A request, or something that is pushed

The contract is three files that change together. Everything else follows from them. Begin in `docs/api.md`: if it is hard to describe
there, it will be hard to use.

## Is a request needed?

What every page has to know all the time belongs into `State` and comes by a push. What only one screen needs is asked for when it opens.
What changes while it is looked at has a push that says "ask again", like `Push::Library`.

## Places

1. **`docs/api.md`**: a row in the table, or a paragraph where the thing is explained. What a refusal means has a code only when the page
   does something else for it; otherwise words for the person are enough.
2. **`web/src/api/types.ts`** and **`crates/core/src/model.rs`** (or the module that it belongs to): the same shape twice, `camelCase` on
   the wire. What may be missing is `skip_serializing_if` here and `?` there. `node scripts/contract.ts` compares them field by field. Its
   lists get a line when a shape has another name in Rust, or when only one side can have it.
3. **The core**: a function of `impl Core` in the module of the thing. Under the lock only what is quick, and what is stored is pushed
   there. A refusal is `bail!(word!(…))` in both languages.
4. **The service**: a handler and a line in `routes` of `apps/server/src/api.rs`, or in the `routes` of a file of its own when there are
   several.
   - It reads files, starts a program or takes longer than a moment: `at_leisure`, `spawn_blocking`, or `async`.
   - It changes something: then it goes on to its end by itself, also when the page is gone (`to_its_end`). A `GET` ends with its line, so
     it only looks.
   - It must not happen twice: `key` in the body and `Core::once`, or `Core::once_done` when it has to wait.
   - The body is large: `DefaultBodyLimit`.
5. **Who may ask.** Everybody who is connected, unless you say otherwise:
   - only on the Mac itself: `on_this_mac`;
   - only in a window of the app: `app(&server, &visitor)` and a `Wish`;
   - it lets somebody or something new in: `opens_wider` in `apps/server/src/guard.rs`, then a face is asked for from outside;
   - another Mac of the person may not, until it stands on the list `MAY` in `apps/server/src/mac.rs`.
6. **The page**: a function in `web/src/api/calls.ts`. Nothing else calls `request`.
7. **The pretended Mac**: a case in `serve` of `web/tests/mock/core.ts`, or in the file there that plays this part.

For **something that is pushed** also: what the core knows is a variant of `Push` in `model.rs`, with the snapshot, because whoever comes
later must know it as well. What only the service knows (the way from outside, a newer app, what is heard) is one of `News` in
`apps/server/src/lib.rs`. For the page both are a `Push` in `types.ts`: what belongs to `State` has a case in `applyPush`
(`web/src/state/reduce.ts`), anything else is heard in `web/src/state/session.ts`.

## Tests

- The core with the stand-in: `crates/core/tests`.
- The service as a browser sees it: `apps/server/tests/service.rs`, also what a stranger gets.
- The page with the pretended Mac: `core.sent("POST /api/…")` tells what the page has asked, `core.failures` lets a request fail.
- `web/tests/whole` when it matters that both halves mean the same.
- `scripts/docs.ts` compares the routes of the service with `docs/api.md`: one that is missing there is red.

## An example

`git show ':/chronicle: what was done together lies on a shelf'`: `GET /api/chronicle`, a small one, through all of these places. With a
push and a program that has to be asked: `git show ':/outside: the phone says where the way ends'`, `POST /api/outside/try`.
