# A theme

A theme is a set of colours for day and night, and mostly a light and a small drawing beside the field. One more is a folder and a line in
two lists. Tests measure whether it can be read, so be bold and let them say no.

## Places

1. **`web/src/themes/NAME/NAME.css`**: one block `[data-palette="NAME"]`. Begin with a copy of `web/src/themes/aurora/aurora.css`. Every
   token is `light-dark(DAY, NIGHT)`, and all of them have to be there: a small picture of the theme lies in the settings inside of a page
   with another one.
2. **The light**, if it has one: `--sky`, `--wall`, `--sheen`, and with `--lit` and `--lit-side` how bright it gets. What each is for stands
   at the top of `web/src/themes/light.css`.
3. **The drawing**, if it has one: `day.svg` and `night.svg` beside it, named in `--shore-day` and `--shore-night`. Below 10 000 letters
   each, no scripts, filters, pictures or addresses in it. Nothing moves and nothing is blurred, so the browser paints it once.
4. **The two lists**: `web/src/themes/index.css`, and `experiments` in `web/src/state/look.ts`. The name is one word in small Latin letters:
   the service writes it into the page before the first frame (`dressed` in `apps/server/src/page.rs`) and lets nothing else through.
5. **Its name** in `setup.palettes` in both languages. It does not compile without it.
6. **If it comes with a deed** of the chronicle: `rewards` in `web/src/chronicle/rewards.ts`, one thing for each deed. Until then the wardrobe shows a
   parcel. What was open to everybody stays so, and `web/src/chronicle/rewards.test.ts` holds the list of that.
7. **The companion on the desktop** has its colours as well: `pnpm exec vitest run src/companion/flat.test.ts -u`.

The wardrobe, the search in the settings and the profile take it by themselves.

## What to keep in mind

- The colours of the programs, of a mistake and of what waits for the person mean something and are the same in every theme. A theme that
  sets them is red.
- No yellow beside the blue of Antigravity: whatever waits is apricot.
- Text on the brightest and on the darkest place of the light has to be readable, 4.5 to 1, marks 3 to 1.

## Tests

`pnpm exec vitest run src/themes/themes.test.ts` says which colour is too weak on which ground. Then look at it: `pnpm mock`, “Settings”,
“Wardrobe”, by day and by night, on a phone as well.

## An example

`git show ':/themes: a library of seven'` built the library, `git show ':/looks: New Year'` added one to it.
