# A companion

A small figure on the edge of the field. It shows what is so: somebody works, the person is needed, a limit has run out, it is night. It
never speaks, never covers a word, and costs nothing while nothing goes on. Nobody is there until somebody was chosen.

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

The wardrobe, the menu under the right button and the profile take it by themselves. When it is chosen it is loaded with all others, apart
from the rest of the page.

## Tests

`pnpm exec vitest run src/companion/figure.test.ts`: every pose has another picture, every ink a colour, nobody moves while no words come,
whoever is needed brings a letter. Then look at all poses in the mirror of the wardrobe.

## An example

`git show ':/looks: a wardrobe with a mirror'`: seven of them at once. The first ones, and why they are there, are in
`git show ':/app: a companion that lives on the edge'`.
