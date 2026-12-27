# An icon to choose

While the app is open the Dock shows the icon that the person has chosen (`apps/mac/src/dock.rs`). For the time when it is closed the picture
lies on the app as if somebody had put it there in the Finder. The bundle keeps its own and its signature holds: only `codesign --strict`
minds, and that looks at a build and never at the app that runs. After an update it is laid there anew. A phone takes the icon at the moment in which the page is put on the Home
Screen.

## Places

1. **The drawing**: `packaging/icons/choice/NAME.svg`, 1024 by 1024 with the margin and the round corners that macOS wants. Begin with one
   that is there.
2. **Everything that is made of it**: `packaging/icons/make.sh` (`brew install librsvg` once). It writes the picture for the Dock, the
   drawing for the settings and one without corners for a phone. All of them are kept in the repository, nobody has to run it to build.
3. **The app knows it by name**: a line in `drawn` in `apps/mac/src/dock.rs`, and the name in `ALL` of its test.
4. **The page**: `icons` in `web/src/state/look.ts`.
5. **Its name and a sentence about it** in `icons.all` in both languages. It does not compile without them.
6. **If it comes with a deed** of the chronicle: `rewards` in `web/src/chronicle/rewards.ts`, as with a [theme](theme.md).

The usual one, `heads`, is `packaging/icons/mark.svg` and lies in the bundle as `packaging/macos/icon.icns`. The signs in the menu bar are
drawn beside it.

## Tests

- `pnpm exec vitest run src/state/icons.test.ts`: every icon is there in all shapes, and no other files lie beside them.
- `cargo test -p gorynych-mac dock::`: each is a picture of the right size with free corners.

## An example

`git show ':/app: ten icons to choose from'`.
