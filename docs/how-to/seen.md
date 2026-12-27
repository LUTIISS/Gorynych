# What people see of a change

A change that people can see is not done when the app has it. It is done when every place that shows the app shows it too, in the same piece
of work and without being asked for it. Otherwise the landing page speaks of an app from last month, and nobody notices for weeks.

## Places

1. **The app**, in both languages, with its test, and the documents that speak of it.
2. **What is new**, `web/src/fresh/versions.ts`: the first version there is the one that is being made. The app shows it once after the update and
   keeps all of them in the settings, and `node scripts/changelog.ts` makes `CHANGELOG.md` out of it.
3. **`README.md`**: one line for what the person gets, if there is something new to get.
4. **The windows on the landing page.** They are the real page of the app, taken down, so they grow old with every change of it:

   ```sh
   cd web && pnpm exec vite build                      # what the windows are taken from
   cd site && pnpm scenes && pnpm build && pnpm serve
   ```

   The film is taken by `site/scenes/freeze.ts` from the moments in `site/scenes/world.ts`, the rooms after it by `site/scenes/freeze-rooms.ts` and
   `site/scenes/later.ts`. A scene that does not look like the page stops it, and both pictures lie in `site/shots`.
5. **The words of the landing page**, `site/src/text.ts`, in both languages. Numbers stand in them too: how many themes, how many icons.
6. **“Fresh from the oven”** shows the last five things with a window for each: `news` in `site/src/looks.ts`, its words in `news.items`, its
   scene in `freeze-rooms.ts` for a wide window and for a phone. The window stands on the desktop of a Mac (`mac` in `site/src/desk-page.ts`),
   whose every measure is that of a real one: `scripts/desktop/film.sh` takes a picture of it when macOS has changed. The thing that makes
   room for it gets one line in `tea.items`, and what is out of the oven leaves `oven`. Where one press explains more than all words, the
   window lives: it gets a class of its own like `site/src/vpn.ts` or `site/src/mind.ts`, `enliven` in `site/src/rooms.ts` puts it there, and
   whatever does nothing in it stays sealed. What a press makes of it is taken down as well (`steps` of its scene), so nothing is shown there
   that the app would not show.
7. **The pictures of the first look**, for those without scripts, for the README and for whoever gets a link: `pnpm stills` in `site`.
8. **The notes of the release**: what the person gets, and what was wrong before.

## What helps

`node scripts/seen.ts` prints what has come since the last version, one line for each commit, and says whether the windows on the landing page
were taken down from the page as it is now. It is red when they are older. Look through that list: does each line have its place above, or is
it nothing that anybody sees?

Then look at the page itself, wide and at 390 px, by day and by night. The tests of `site` say whether it is quick, readable and whole
(`pnpm exec playwright test --project=chrome`), and not whether it is any good.

## What to keep in mind

- The landing page is published as soon as something in `site` changes on the public `main`. So it goes out together with the release that it
  speaks of ([releasing.md](../releasing.md)).
- Nothing is promised there that cannot be downloaded today, except in the oven.
- Whoever shows the app elsewhere, in a post or a case, does the same there.

## An example

`git show ':/site: themes, gingerbreads and what is new'` put the last things of that week on the page.
