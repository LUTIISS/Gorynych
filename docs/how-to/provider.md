# A fourth agent

Another program beside Claude Code, Codex and Antigravity. This is the largest change of this list, and most of it is finding out what the
program really does. Do not write a line of a protocol before you have recorded one.

## First: can it be one?

It has to run without a terminal and speak in messages, on a subscription that people have. Find out, with a temporary folder and its
cheapest model, and write down what came:

| What we need | Without it |
| --- | --- |
| A conversation that is taken up again by its name | It is told the whole story after every start: slow and dear |
| It asks before a command and an edit, and takes a yes or a no | No modes, no boundaries. Then it may only work in `plan` |
| Text in pieces, tools with a beginning and an end | Nobody sees that it works |
| A stop, and an end of its answer | It has to be ended by force every time |
| Who is signed in, the limits, the models with their levels, without asking a model | The page has nothing to say about it |
| Another model and another effort for a conversation that goes on, and a word about what works | It is started anew for every change, and what it has running ends |
| Another folder for its settings and its login | One subscription only, like Antigravity |
| A copy of a conversation up to a place | After going back it is told in words |

## The core

1. **`provider.rs`**: the variant, `ALL`, `key`, `title`, `program`, `folder_variable`, and whether it `takes_mode` while it runs. From here
   the compiler leads through every `match`.
2. **A file of its own** with a `Protocol`: `arguments`, `hello`, `read`, `say`, `stop`, `add`, `answer`, `think`, and `mode` and `refuse`
   where it can. It only translates. `need` says what an ask is about, and what it does not know is `Need::Other`. One line in `protocol` in
   `agent.rs`, one in `lib.rs`. Each recording becomes a test there, with the version and the day.
3. **`tools.rs`** has the names of actions that the person reads. Take those that are there: who has edited a file is known by them.
4. **`accounts.rs`** (`shared`: what further accounts take from the main one), **`checks.rs`** (who is signed in, limits, models and what it takes by itself),
   **`login.rs`** (in and out).
5. **`program.rs`**: what a session of it leaves in the environment (`INHERITED`), and its keys (`KEYS`). **`risk.rs`**: where its login
   lies (`SECRETS`). **`log.rs`**: its hosts (`KNOWN_HOSTS`). **`left.rs`**: how it looks when it runs for us (`is_an_agent`).
6. **Conversations from a terminal**: `sessions.rs`, `elsewhere.rs`, `bring.rs`, `moving.rs`. How they are listed, read, copied, and how one
   sees that a terminal has one open right now. Until that is there it is left out of them in words.
7. **`library.rs`** and **`skills.rs`**: in which folders it looks for skills, and what it does with a `/`.
8. **`digest.rs`** (`who_writes`): its smallest model.

The compiler does not find comparisons (`== Provider::Claude`) and lists. Look at every place that names the third one:
`rg -n -i antigravity crates apps web/src site/src`.

## The stand-in

`crates/stand-in/src/main.rs` plays it by its name, with its real protocol and the same words as the others (`Wire`), `minds.rs` there has its models, and `install` in
`crates/stand-in/src/lib.rs` puts it there. Then the tests in `crates/core/tests` that go through all three have a fourth: `chats.rs`,
`trouble.rs`, `line.rs`, `ways.rs`.

## The page

1. `Provider` in `web/src/api/types.ts`. Every `Record<Provider, …>` stops compiling: names, marks, colours.
2. Its mark and its colour: `web/src/components/provider-mark.tsx`, and `--NAME` and `--ink-NAME` in `web/src/index.css`. It must not be
   taken for one of the others or for a mistake: add it to `marks` in `web/src/themes/themes.test.ts`.
3. The lists that do not fail: `web/src/screens/accounts.tsx`, `web/src/meeting/programs.ts`, `web/src/bounds/editor.tsx`,
   `web/src/library/find.ts`, `web/src/profile/brought.ts`, `web/src/companion/figure.tsx`, `web/src/overview/writer.ts`,
   `web/src/dialogs/add-account.tsx`.
4. What it cannot do is said: `ONLY_SAID` in `web/src/bounds/bounds.ts`, the texts of `sessions` and `accounts`.
5. The pretended Mac: `web/tests/mock/world.ts`.

Three lanes stand beside each other on a wide screen. A fourth has to be looked at: `lanes` in `web/src/index.css`, `threadWidth` in
`web/src/thread/thread-view.tsx`. And the app is a dragon with three heads: ask before you draw a fourth.

## At the end

`docs/api.md`, `README.md`, `THIRD-PARTY.md`, the table in [architecture.md](../architecture.md), and once by hand the whole way with the
real program: a question, an edit, a command that is asked about, a stop, a restart in the middle.

## An example

The three that are there: `git show ':/feat: the core: subscriptions, chats and the three programs'`. What came later for all of them at
once is the better measure: `git show ':/chat: what is sent while somebody works stands in a line'`.
