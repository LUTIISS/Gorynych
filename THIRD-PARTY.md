# What comes from others

The app is built from many crates and packages. Their names and licenses lie in it as `LICENSES.txt`
(`packaging/licenses.ts`). Here is what is more than that.

## Luna

https://github.com/nrubinmosin/luna, version 0.31.0, used under the MIT license.

- The idea that an account is a folder, the rules for its name, and the list of variables that must not reach a new
  session: `crates/core/src/accounts.rs`, `crates/core/src/program.rs`.
- Recorded conversations with Codex for tests: `crates/core/fixtures/codex/`.

```
MIT License

Copyright (c) 2026 Nikita Rubin-Mosin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Speech

- whisper.cpp, https://github.com/ggml-org/whisper.cpp, version 1.9.6 with a small change (`helpers/ear/whisper.patch`): what
  turns speech into text, in the program `gorynych-ear` inside the app. MIT license, Copyright (c) 2023-2026 The ggml authors.
- JSON for Modern C++, https://github.com/nlohmann/json, version 3.11.2, in the same program. MIT license, Copyright (c)
  2013-2022 Niels Lohmann.
- Silero VAD, https://github.com/snakers4/silero-vad, as converted in https://huggingface.co/ggml-org/whisper-vad: the small
  model that finds where somebody speaks. MIT license, Copyright (c) 2020-present Silero Team.
- Whisper large-v3-turbo by OpenAI, fetched on demand from https://huggingface.co/ggerganov/whisper.cpp. MIT license,
  Copyright (c) 2022 OpenAI.

The text of the MIT license is the one above.

## Passwords that everybody tries first

`apps/server/src/common-passwords.bin` is made by `scripts/common-passwords.ts` from the hundred thousand most used passwords of the National Cyber
Security Centre of the United Kingdom, drawn from “Have I Been Pwned”, in the copy of SecLists, https://github.com/danielmiessler/SecLists.
MIT license, Copyright (c) 2018 Daniel Miessler. Only the first five bytes of a hash are kept of each. The app never asks the net about a
password.

A password is looked at with Argon2id from the crate `argon2` of RustCrypto, https://github.com/RustCrypto/password-hashes, and macOS is asked for
a finger by way of the crate `objc2-local-authentication`, https://github.com/madsmtm/objc2. Their licenses lie in `LICENSES.txt`.

The text of the MIT license is the one above.

## Letters

Under the SIL Open Font License 1.1, whose text lies beside the files where they are published (`site`) and in the packages
that they come from (`web`):

- Geist and Geist Mono, https://github.com/vercel/geist-font, Copyright 2024 The Geist Project Authors: the page and the site.
- Commissioner, https://github.com/kosbarts/Commissioner, Copyright 2019 The Commissioner Project Authors: the site.
- Podkova, https://github.com/cyrealtype/Podkova, Copyright 2011 The Podkova Project Authors: what is pressed into the backs of the
  gingerbreads in the chronicle (`web/src/chronicle/thing/photos`), only the letters that are needed there.

## Signs

Lucide, https://github.com/lucide-icons/lucide: the signs of the app, in its windows on the site, and on the Dock around the companion there.
Some of them come from Feather, MIT license, Copyright (c) 2013-present Cole Bemis.

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

## Photographs

The gingerbreads of the chronicle are lit by a room and lie on a table that exist: "Church Museum Table" and "Wood Table Worn" from
https://polyhaven.com, CC0. The pictures in `web/src/chronicle/thing/photos` and in `site/things/room` were
computed from them.

## The way from outside

`helpers/tunnel` is built on Tailscale, https://github.com/tailscale/tailscale, BSD 3-Clause, Copyright (c) 2020 Tailscale
Inc & contributors. The licenses of everything in that program lie in the app as `TUNNEL-LICENSES.txt`.
