# How to

The changes that come most often. Each is a list of places to touch, in an order in which the compiler and the tests help, and ends with a
commit that has done the same. Look at it with the command that stands there: it finds a commit by its first line, because the public
history has other numbers than the private one.

| You want | Read |
| --- | --- |
| to find out why something does not work, and mend it | [mistake.md](mistake.md) |
| something that the person can choose | [setting.md](setting.md) |
| a new request, or something new that is pushed | [request.md](request.md) |
| something new that can happen in a chat | [event.md](event.md) |
| another table or column | [store.md](store.md) |
| a new screen, a dialog, a sheet, a window of its own | [screen.md](screen.md) |
| other words, or more of them | [texts.md](texts.md) |
| a command that is asked about for nothing, or goes through and should not | [command.md](command.md) |
| something that macOS has to allow | [macos-permission.md](macos-permission.md) |
| a theme | [theme.md](theme.md) |
| a companion | [companion.md](companion.md) |
| an icon to choose | [icon.md](icon.md) |
| a fourth agent beside Claude Code, Codex and Antigravity | [provider.md](provider.md) |
| what you have made to be seen on the landing page as well | [seen.md](seen.md) |

## The order that works for all of them

1. **Say what the person gets**, in one sentence. If you cannot, the change is not clear yet. If a choice changes the result, ask before the
   code.
2. **Look for the nearest thing that exists** and do it the same way. [The map](../README.md) leads there. The same word for the same thing:
   see the [glossary](../glossary.md).
3. **The contract first**, when core and page both change: `docs/api.md`, then `types.ts` and `model.rs`.
4. **The core with its test**, played by the stand-in. Then the service, then the pretended Mac of the page, then the page with its test.
5. **Both languages, light and dark, a finger and a mouse, the keyboard, 360 px**, and what is seen while it loads, when there is nothing,
   and when it fails.
6. `node scripts/docs.ts`, and the documents that speak of what you have changed.

## What is easily forgotten

- The page is built into the service. After a change of the page `pnpm exec vite build` comes before `cargo build --release`.
- A page may be older than the core, or newer: a tab stays open for days. So a field that is missing means what it meant before, and a push
  that nobody knows is passed over (`applyPush`).
- `tests/mock` is a second core. When it does not know the request, every test of the screens that touches it fails.
- Whatever has an id with a slash in it, like `claude/own`, goes through `encodeURIComponent` in `web/src/api/calls.ts`.
- `README.md` and the landing page tell people what the app can do. When that changes, they change too: [seen.md](seen.md).
