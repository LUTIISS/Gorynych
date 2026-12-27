# Releasing

A release is one zip with one app in it. Every Gorynych finds it by itself, tries it unseen, and offers it. So a bad one reaches everybody,
and nobody can take it back from there: releases are made only when the person has said so, one at a time, and only by whoever leads.

## The number

`version` in `Cargo.toml`, and the same in `web/package.json`. Any `cargo` command writes it into `Cargo.lock`. A commit of its own is
called `Version X.Y.Z`. Compared are the three numbers as numbers: 0.10 is newer than 0.9.

The second number goes up when there is something new, the third when only mistakes are corrected.

## A correction that cannot wait

While `main` is in the middle of something the correction is made beside it, and `main` stays where it is:

1. A branch from the last tag, with nothing but these commits, each with its test. The tables stay as they are: a correction never has a new
   version of the store.
2. The third number goes up, `Version X.Y.Z`, and the branch gets a tag of its own.
3. Only this branch is published, and nothing of `main`. The tests run for it when somebody starts them:
   `gh workflow run Tests --repo LUTIISS/Gorynych --ref BRANCH`.
4. From here on it is a release like any other, with the last commit of the branch as `COMMIT`. One hour of real work with it is enough.
5. The same commits go into `main`, which keeps its number until its own release.

A Mac on which somebody has put a build of `main` with a higher number does not take the correction. It gets it with the next release.

## Before

- The run of the tests for this very commit is green on GitHub ([testing.md](testing.md)). It begins by itself for `main`, and by hand for a
  branch.
- The last run of `Weekly` is green, or it is known why not. The programs of the agents may be newer than on Monday, so start it by hand:
  `gh workflow run Weekly --repo LUTIISS/Gorynych`.
- Words for the person, in English: what they get, and what was wrong before. They are the text of the release, with how to install at the
  end.
- `README.md`, `docs/api.md` and the landing page speak of what is new, and `THIRD-PARTY.md` of what was taken from others.
  `node scripts/seen.ts` lists what has come and is red when the windows on the landing page are older than the page of the app
  ([how-to/seen.md](how-to/seen.md)).
- When the tables have changed: a copy of data that the last release has made opens with this one, and nothing is missing.
- The first version in `web/src/fresh/versions.ts` is this one, with its day, and `node scripts/changelog.ts --check` is green.

## The build

From a clean checkout, never from the folder in which somebody works:

```sh
packaging/macos/bundle.sh        # dist/Gorynych.app and dist/Gorynych-macOS.zip
```

It needs an Apple silicon Mac with the command line tools of Xcode, Rust, Node 24 with pnpm, Go and cmake. The app runs from macOS 14 on.

1. The page is built, then the app with the page and the service in it, and `gorynych-draw`, `gorynych-lay` and `gorynych-stay`.
2. `packaging/macos/ear.sh` builds `gorynych-ear` with one pinned commit of whisper.cpp, and `packaging/macos/tunnel.sh` builds
   `gorynych-tunnel` without the parts of Tailscale that nobody needs here. Both are kept until something in them changes.
3. `packaging/licenses.ts` collects the licences of everything that is built in.
4. Everything is signed, the helpers first and the app around them last, with the hardened runtime of macOS: without it `DYLD_INSERT_LIBRARIES`
   puts code of anybody into the app, and that code would have the signature and all permissions of the app. What it needs from macOS
   stands in `packaging/macos/gorynych.entitlements`.
5. **It stops when the home folder of whoever builds stands anywhere in the bundle.** Rust writes paths into a program, so they are mapped
   away before.
6. **It runs the app with `--check`**: the app opens its page in a window that nobody sees, with data of its own, and says whether something
   was drawn.
7. It packs the zip without the marks of the Finder, unpacks it with another program and looks at the signature again.

`GORYNYCH_REPLACES` names the id of an older app whose place this one takes. It is only there for a new name of the app.

**Something new in the bundle** is laid there by `bundle.sh`: a program into `Helpers`, signed under an id of its own, everything else into
`Resources`. `helper` in `crates/core/src/program.rs` finds both, and beside the service when there is no app around it. Its licence goes to
`THIRD-PARTY.md`.

## The signature

macOS remembers by the signature what the person has allowed. An ad hoc one is new in every build, so every update would ask for all of it
again. Hence a certificate of our own, made once with `packaging/macos/certificate.sh`. Apple does not know it, so a new installation needs
`xattr -cr /Applications/Gorynych.app` once.

**It is the one secret of this project.** Whoever has it can make an app that is taken for this one, with all its permissions, and every
Gorynych would install it by itself. It lies in a folder outside of the repository, and `GORYNYCH_SIGNING` names that folder. Nobody opens
it, copies it or prints it; the script takes it into a keychain that lives for a few seconds. It is not on GitHub either: what is built there
(`.github/workflows/mac.yml`) is signed by nobody, and no Gorynych would take it for an update. The person whose key it is can take the
password away from it with `packaging/macos/keep-key.sh`: then macOS asks them once before every release, and a copy of the certificate lies on
another drive. If it is lost, there is no way back: nobody gets an update any more, and everybody has to install the app by hand. Without it
the script says "signing ad hoc", which is fine for trying something out. `codesign -dr - dist/Gorynych.app` tells afterwards: a build of
ours names a `certificate leaf`.

## How an app gets it

`apps/mac/src/update.rs`. It believes nothing: anybody may write to the shelf, and what comes from the net may come from anybody.

| | The shelf | GitHub |
| --- | --- | --- |
| For | this Mac, all users of it | everybody |
| Where | `/Users/Shared/Gorynych`, or `GORYNYCH_UPDATES` | the latest release, or `GORYNYCH_RELEASES` |
| Looked at | every ten minutes | every six hours, unless the setting `updates` is off |
| Name | `Gorynych-X.Y.Z.zip` | tag `vX.Y.Z`, a file that ends with `-macOS.zip`, compared with the checksum that GitHub tells |

Then: a copy that nobody else can change, one app in it and nothing beside it, the same certificate, a newer number, and its page has to
show once with data of its own. What is refused is refused once, with a sentence in the settings. What is good waits at the lower edge of
the sidebar. The person presses, or the app is closed anyway: both change places in one step, so there is never a moment without an app, and
the new one opens by itself. Answers that were cut off go on (`ends.rs`).

A draft and a pre-release are not the latest release: that is how a build can lie on GitHub without reaching anybody.

## A rehearsal

An update is made by the app that is there already, and not by the new one. So take the last release, here as `/tmp/try/Gorynych.app`, and
not a build of today:

```sh
mkdir -p /tmp/try/shelf && cp dist/Gorynych-macOS.zip /tmp/try/shelf/Gorynych-X.Y.Z.zip
GORYNYCH_DATA=/tmp/try/data GORYNYCH_UPDATES=/tmp/try/shelf GORYNYCH_RELEASES= /tmp/try/Gorynych.app/Contents/MacOS/Gorynych
```

This shows a window, so ask before. An empty `GORYNYCH_RELEASES` asks nobody in the net. Look at: the offer, the press, the new number in
the settings, a chat from before, and that macOS asks for no permission again. The app takes another free port when 8800 is taken, so it
stands beside the one of the person and does not touch it. An app that is signed ad hoc never takes a newer one: there is nothing to compare
it with.

## Handing it over

```sh
packaging/macos/hand-over.sh                                                            # the shelf: this Mac first
gh release create vX.Y.Z dist/Gorynych-macOS.zip --repo LUTIISS/Gorynych --title "Gorynych X.Y.Z" --notes-file NOTES --target COMMIT
```

`hand-over.sh` lays the zip of `dist` on the shelf under its number and takes the older ones away. One Mac first, some hours of real work
with it, then everybody. The release starts `.github/workflows/first-day.yml` by itself: is it green, and do its pictures show an app that one
would like to use?

**There are two repositories.** The work goes on in a private one, and its history is published at https://github.com/LUTIISS/Gorynych,
written anew without anything personal: the same commits under other numbers. The lead publishes it, mostly right after the commits, and
nobody else pushes there. The runs of the tests, the tags and the releases that count are in the public one, and `COMMIT` is its last commit
of this version. Whoever has only that one needs nothing else, a pull request goes there. `git remote -v` says which one you have.

Afterwards: does the link on the landing page lead to the new zip, and does an older app offer it?

## The landing page

`site` is published by `.github/workflows/site.yml` as soon as something in it has changed on the public `main`. So a page that speaks of
something new is pushed together with the release, and not before. The windows of the app on it are frozen pictures: `pnpm scenes` in `site`
draws them from the page and its pretended Mac, after a build in `web`. Name and links stand in `site/src/product.ts`.

## What must never change

- **The certificate**, and the id of the app without `GORYNYCH_REPLACES`: macOS would take it for another app.
- **The way an older app looks for a newer one**: the name of the zip, the tag, the address, the shape of the archive. The app that looks is
  the one from last month.
- **A step of the store that was released** ([how-to/store.md](how-to/store.md)).

macOS and phones keep pictures and sounds by their name for a while. Another one gets another name.
