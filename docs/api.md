# The contract between the core and the page

The core is a Rust service on the Mac. The page is a React app that the core serves. Types live in
`web/src/api/types.ts`; this file says how they are used.

- Times are ISO 8601 strings in UTC. Ids are opaque strings.
- Every request except `GET /api/hello`, `POST /api/pair` and those under `/api/face` needs the cookie of a connected
  device. Without it the answer is `401 {"code":"not_connected"}` and the page shows how to connect.
- Browsers on the Mac open `http://shtab.localhost:<port>`. A cookie goes to every port of a name, so under plain
  `localhost` any other local server would be given the key: there a page is sent on to the right name, and a link is
  refused.
- The window of the app shows its key in `User-Agent`. It is not a device and is not in the list.
- A request that changes something carries `Content-Type: application/json` and `X-Shtab: 1`.
- A refusal is `{ "code": string, "problem": string }`. `problem` is Russian text for the person.

## How a chat works

A chat belongs to a project (a folder) and has one or more **members**. A member is one subscription with a
conversation of its own, and it stays on that subscription for good. All members work in the same folder, at the
same time. A message names who should answer it (`to`), one member or several. Before a member answers, the core
tells it what the others said since its last turn, so everybody knows the whole chat.

A message to a member that is still busy waits in its queue (`Member.queued`).

## Reading

| Request | Answer |
| --- | --- |
| `GET /api/hello` | `{ connected: boolean, needs: null \| "make_key" \| "show_face" \| "link_or_face" }`, see "From outside" |
| `GET /api/state` | `State` |
| `GET /api/chats/:id/events?before=SEQ&limit=100` | `{ events: ChatEvent[], more: boolean }`, oldest first |
| `GET /api/folders?path=PATH` | `FolderList`; without `path`, the home folder, with the drives of the Mac at the end |
| `GET /api/devices` | `Device[]` |

## Live

`GET /api/stream?after=SEQ` is Server-Sent Events. Each `data:` is one `Push`. The first is always `snapshot`: the
whole `State`, the answers being written right now, and `lastSeq`. With `after`, every stored event with a greater
`seq` follows, then live ones. Stored events have the SSE `id` equal to `seq`, so nothing is lost or doubled after
a break: merge by `seq`.

`live` is a piece of the answer being written. `at` is its place in the text of that `block`, counted in UTF-16
units (JavaScript string length). A piece that starts before the end of what the page has is cut to the new part;
one that starts after the end means something was missed, and the page asks for a fresh `snapshot` by reconnecting.
When the block is finished it arrives as a stored `answer` event and its live text goes.

iOS closes the connection in the background. On `visibilitychange` to visible and on `online` the page reconnects
with the last `seq` it has.

## Changing

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/chats` | `{ key, projectId, members: NewMember[], text? }` | `Chat`; `text` goes to all members |
| `PATCH /api/chats/:id` | `{ title?, archived? }` | `Chat` |
| `POST /api/chats/:id/messages` | `{ key, text, to: string[] }` | `{ seq }` |
| `POST /api/chats/:id/members` | `NewMember` | `Member` |
| `PATCH /api/members/:id` | `{ model?, mode? }` | `Member`; counts from the next answer |
| `DELETE /api/members/:id` | | `{}`; what it said stays in the chat |
| `POST /api/members/:id/stop` | | `{}` |
| `POST /api/asks/:id` | `{ allow, note?, answers? }` | `{}`; `answers` maps a question's id to the chosen labels or own words |
| `POST /api/projects` | `{ path }` | `Project` |
| `DELETE /api/projects/:id` | | `{}`; the folder itself is never touched |
| `POST /api/accounts` | `{ provider, name }` | `Account`, signed out |
| `DELETE /api/accounts/:id` | | `{}`; never the Mac's own one |
| `POST /api/accounts/:id/refresh` | | `{}`; the news comes as a push |
| `POST /api/accounts/:id/login` | | `Login` |
| `POST /api/logins/:id/code` | `{ code }` | `Login` |
| `DELETE /api/logins/:id` | | `{}` |
| `POST /api/devices/link` | | `{ url, expiresAt }`: a link that works once |
| `DELETE /api/devices/:id` | | `{}`; the device is cut off at once |
| `POST /api/pair` | `{ code, name }` | `{}` and the cookie |

A chat, an account and a sign-in reach the page by two ways: as the answer to its request and through the stream. The
answer may come last and still be the older one, so each carries `rev`, which grows with every change. The page keeps
the one with the greater `rev`; a snapshot replaces everything.

`key` is a random string the page makes per action. The same key twice does the thing once, so the page may repeat
a request after a broken connection.

A connection link looks like `<address>/connect#<code>`. The code is in the hash, so it reaches no log. A link that a
device has made dies with the device.

## From outside

The service has two doors (`Door` in `apps/server/src/lib.rs`), and the listener decides which one a request has come
through, never the request. Through the outer one a link is not enough: the person also shows a face (WebAuthn, ES256,
the person always verified). On the Mac itself none of this is asked, and `needs` is always `null`. **The outer door is
not opened yet, and the page does not have this part.**

| Request | Body | Answer |
| --- | --- | --- |
| `POST /api/face/new` | | `{ challenge, host, user }`: a question for a new key, right after `POST /api/pair` |
| `POST /api/face/new/done` | `{ client, attestation }` | `{}`; the device is connected now |
| `POST /api/face` | | `{ challenge, host }`: a question for a key the person already has |
| `POST /api/face/done` | `{ id, client, data, signature, name }` | `{}`; a browser that was not known gets a cookie |

Bytes travel as base64url without padding: `client` is `clientDataJSON`, `data` is `authenticatorData`, `host` is the name
that the key belongs to. Every face brings a new cookie, so a copy of the old one is worth nothing after it.

- `make_key`: the link was good, and the key has to be made within 10 minutes.
- `show_face`: nobody has used the page for an hour, or a day has passed since the face was last shown. It also comes as
  `403 {"code":"show_face"}` before a new link, a new project, and a new or removed subscription, when the face was shown
  more than 5 minutes ago. The page asks for the face and repeats the request.
- `link_or_face`: nothing is known about this browser. A page installed on an iPhone does not share cookies with Safari,
  but the key is there for both.

Disconnecting a device also disconnects everything that came in with the same key.
