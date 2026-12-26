# A companion

A small figure on the edge of the field. It shows what is so: somebody works, the person is needed, a limit has run out, it is night. It
never speaks there, never covers a word, and costs nothing while nothing goes on. Nobody is there until somebody was chosen. In the app it
can be let out onto the desktop, where the same drawings speak for all chats.

## Places

1. **`web/src/companion/heroes/NAME.ts`** with `hero`: a function for each pose, `rests`, `walks`, `sits`, `works`, `needed`, `done`,
   `spent`, `sleeps`. Begin with `web/src/companion/heroes/frog.ts`, a small one. A pose gives pieces, and a piece is an outline with an
   ink.
2. **The hand they are all drawn with** is in `web/src/companion/kit.ts`: a square of 64 with the ground at its lower edge, looking to the
   right, an eye as a hole with a flat lid, flat shapes, no outlines, no shades, never blue beside yellow. `box`, `disc`, `eye`, `put` and
   `moving` help. Things that several use lie in `web/src/companion/props.ts`: the letter, the moon, the fire.
3. **What moves** is a `part` of a piece (`Part`): it moves only in the poses that say so in `web/src/companion/figure.tsx`, and not at all
   for whoever has asked macOS for calm.
4. **An ink that is not there yet**: `Ink` in `kit.ts`, and `--ink-NAME` with a colour for day and one for night in `web/src/index.css`.
5. **The two lists**: `heroes` in `web/src/companion/heroes/index.ts` and `companions` in `web/src/companion/mood.ts`.
6. **Its name** in `companion.names` in both languages, and in `setup.find` under `wardrobe/companions` what people may type who look for
   it.
7. **For the desktop**: `pnpm exec vitest run src/companion/flat.test.ts -u` takes the outlines out of the page into
   `apps/mac/src/companion/drawings.json`, after every change of a figure, a colour or a name. Without that the test is red.

The wardrobe, the menu under the right button and the profile take it by themselves. When it is chosen it is loaded with all others, apart
from the rest of the page.

## Tests

`pnpm exec vitest run src/companion/figure.test.ts`: every pose has another picture, every ink a colour, nobody moves while no words come,
whoever is needed brings a letter. Then look at all poses in the mirror of the wardrobe.

`cargo test -p gorynych-mac companion`: the figure fits into its window on the desktop, and the mouse finds it there. With
`GORYNYCH_PICTURES=/tmp/look cargo test -p gorynych-mac as_pictures -- --ignored` you see everybody as they stand there, and what is said
there, without a window.

## An example

`git show ':/looks: a wardrobe with a mirror'`: seven of them at once. The first ones, and why they are there, are in
`git show ':/app: a companion that lives on the edge'`.
