# A screen, a dialog, a sheet, a window

| It is | When | It lives |
| --- | --- | --- |
| a screen | one goes there and works there | under an address of its own in `web/src/app.tsx` |
| a dialog or a sheet | a step on the way, and one comes back to the same place | in the address as `?open=NAME`, over any screen |
| a panel | it stands beside a chat, and over it on a phone | in the address too, see `web/src/papers/panel.tsx` and `web/src/task/panel.tsx` |
| a window of its own | it stays open beside other work | under `/w/`, `/o/` or `/f/` |

## Places for a screen

1. **The component**, in a folder that is called like the thing. `Screen` from `web/src/shell/screen.tsx` gives it the head, the way back,
   the title of the tab and the place to which it was scrolled.
2. **The address**: a `Route` in `web/src/app.tsx`. What hardly anybody needs every day comes with whoever goes
   there: `later(…, OnItsWay, "rare")` from `web/src/lib/later.tsx`.
3. **The ways to it**: `places` in `web/src/search/use-commands.ts` (Command K), the sidebar (`web/src/shell/sidebar.tsx`), `paths` in
   `web/src/shell/tab-bar.tsx` for a phone, or `web/src/settings/map.ts`.
4. **Its data**: asked for when it opens and kept in a small store beside it, see `web/src/chronicle/known.ts`. What was there stays on the
   screen until the new has come.
5. **All states**: it loads (`useSlow`: nothing flashes when the answer is quick), there is nothing (a `Message` with what to do), it failed
   (`Failure` with "again"), the connection is gone, a part is missing. `web/src/components/states.tsx` has them.
6. **Its words** in both languages ([texts.md](texts.md)).

## Places for a dialog or a sheet

1. Its name in `OverlayName` in `web/src/lib/overlay.ts`, and the component in `web/src/dialogs/overlays.tsx`.
2. `Dialog` or `Confirm` from `web/src/components/ui/dialog.tsx`: from below on a phone, pulled down with a finger, in the middle elsewhere,
   the focus goes back to where it came from. A question that wants a yes or a no is a `Confirm`, and that one is not pulled away.
3. Opened with `useOverlay().open("NAME", SUBJECT)`. Words that are typed in it have to outlive a reload: hold them outside of the component
   and hand them to `takesAlong` (`web/src/state/luggage.ts`).

## Places for a window of its own

1. The address and its size in `web/src/lib/windows.ts` (`openWindow`), and `isAlone`.
2. The same address in `is_small_window` and the size in `add`, `apps/mac/src/sheet.rs` and `apps/mac/src/app.rs`: the app opens nothing
   else. It comes back after a restart by itself (`apps/mac/src/keep.rs`).
3. In a window of the app the upper 28 px belong to macOS: `STRIP`, and `top-app-top` in the styles.

## What holds for all of them

- A line that may stand over every page (`web/src/net/net-line.tsx`, `web/src/falls/fall-line.tsx`) is marked with `data-top-line`. The first
  one that is there leaves the room for the clock of a phone and for the three buttons of a window, and what follows does not leave it again.
- Colours, sizes and spaces only from the tokens in `web/src/index.css`. A finger needs 44 px, and `web/tests/e2e/checks.ts` measures it.
- `hover` never holds the only way to something: a phone has none. A long press opens the menu of a row (`web/src/components/ui/menu.tsx`).
- The focus is always seen, Escape closes one thing at a time, and nothing moves for whoever has asked for that (`CALM` in
  `web/src/lib/hooks.ts`).
- `Broken` or `Extra` around whatever may fail without taking the rest along.

## Tests

- A list of places like `web/tests/e2e/chronicle-places.ts`, taken in by `a11y.spec.ts` (names, contrast, roles, nothing Russian in English)
  and by `layout.spec.ts` (nothing past the edge, nothing too small for a finger). One place alone:
  `WALK="the chronicle" pnpm exec playwright test --project=iphone tests/e2e/layout.spec.ts`.
- A spec of its own with what the person does there, in both browsers.
- `pnpm shots` draws pictures of the screens in `web/shots`, by day and by night. Look at them.

## An example

`git show ':/chronicle: what was done together lies on a shelf'` for a screen with a dialog in it,
`git show ':/board: a task is read, taken and moved'` for a panel beside a screen.
