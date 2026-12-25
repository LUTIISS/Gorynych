import { describe, expect, it } from "vitest";
import { look, type Repository, repository } from "../../scripts/docs.ts";

/** A repository as small as one can be: the rules, the map, one of everything that a document may name, and what is given on top. */
function small(more: Record<string, string>, commits?: string[]): Repository {
  const files: Record<string, string> = {
    "AGENTS.md": "# Rules\n",
    "CLAUDE.md": "@AGENTS.md\n\n<!-- Write there. -->\n",
    "docs/README.md": "# The map\n\nA [document](one.md), and the [contract](api.md).\n",
    "docs/api.md": "| `GET /api/chats/:id` | one |\n",
    "crates/core/Cargo.toml": '[package]\nname = "gorynych-core"\n',
    "crates/core/src/core.rs": "impl Core {\n    pub fn finish_well(&self) {}\n}\n// It writes marks.json.\n",
    "crates/core/tests/line.rs": "",
    "apps/server/src/api.rs": 'router\n        .route("/chats/{id}", get(chat))\n',
    "web/package.json": '{ "scripts": { "mock": "node tests/mock/run.ts" } }',
    "web/tests/mock/run.ts": "",
    "web/playwright.config.ts": 'export default { projects: [{ name: "iphone" }] };',
    "web/src/text/en.ts": 'export const en = { send: "Send it now" };',
    "web/src/state/send.test.ts": 'click("Send it soon");',
    ...more,
  };
  return { files: Object.keys(files), read: (path) => files[path]!, commits };
}

/** What is said about a document with this text. */
const about = (text: string, commits?: string[]) =>
  look(small({ "docs/one.md": text }, commits))
    .filter(({ where }) => where.startsWith("docs/one.md"))
    .map(({ what }) => what);

describe("the documents", () => {
  it("name nothing that is not there", () => {
    expect(look(repository()).map(({ where, what }) => `${where}  ${what}`)).toEqual([]);
  });
});

describe("whoever reads the documents", () => {
  it("lets everything pass that is so", () => {
    const text = `# One

See [the rules](../AGENTS.md), [there](#one-more) and [elsewhere](https://example.com/x.html).

\`crates/core/src/core.rs\`, \`core.rs\`, \`core.rs:2\`, \`web/src\`, \`src/state\`, \`crates/*/src\`, \`.test.ts\`, \`crates/NAME/Cargo.toml\`.
\`Core::finish_well\`, \`finish_well\` in \`core.rs\`, \`marks.json\` of the app, \`--test line\`, \`cargo test -p gorynych-core core::\`.
\`/Users/you/site\`, \`GET /api/chats/:id\`, \`git show ':/line: it waits'\`, any \`word\`. Press “Send
it now”, or "whatever you like".

## One more

\`\`\`sh
cd web && pnpm install && pnpm mock      # and pnpm nothing in a comment
pnpm exec playwright test --project=iphone
node tests/mock/run.ts
\`\`\`
`;
    expect(about(text, ["line: it waits for the person"])).toEqual([]);
  });

  it.each([
    ["a link", "[x](two.md)", "the link to two.md leads nowhere"],
    ["a heading", "[x](api.md#gone)", "there is no heading #gone in docs/api.md"],
    ["a file", "`crates/core/src/gone.rs`", "there is no crates/core/src/gone.rs"],
    ["a file without its folder", "`gone.rs`", "there is no gone.rs"],
    ["a folder", "`web/gone`", "there is no web/gone"],
    ["files of a kind", "`web/src/*.gone.ts`", "nothing is called web/src/*.gone.ts"],
    ["a function of somebody", "`Core::begin`", "there is no Core::begin"],
    ["a function in a file", "`gone` in `core.rs`", "there is no gone in core.rs"],
    ["a name", "`finish_badly`", "nothing is called finish_badly"],
    ["another name", "`finishBadly`", "nothing is called finishBadly"],
    ["a file of tests", "`--test gone`", "there is no file of tests called gone"],
    ["a crate", "`cargo test -p gone`", "there is no crate gone"],
    ["a module", "`cargo test -p gorynych-core gone::`", "there is no module gone"],
    ["a script", "```sh\ncd web && pnpm gone\n```", "pnpm has no script gone"],
    ["a folder to go to", "```sh\ncd gone\n```", "there is no folder gone"],
    ["a file for a command", "```sh\nnode scripts/gone.ts\n```", "there is no scripts/gone.ts"],
    ["a kind of browser", "```sh\npnpm exec playwright test --project=gone\n```", "there is no project gone"],
    ["a variable", "```sh\nGORYNYCH_GONE=1 pnpm mock\n```", "nothing is called GORYNYCH_GONE"],
    ["a place in a diagram", "```mermaid\nflowchart\n  a[web/src/gone.ts]\n```", "there is no web/src/gone.ts"],
    ["a button", "Press “Send it later”.", "nobody reads “Send it later” anywhere"],
    ["a button that only a test speaks of", "Press “Send it soon”.", "nobody reads “Send it soon” anywhere"],
    ["a commit", "`git show ':/line: gone'`", 'no commit is called "line: gone"'],
    ["somebody's folder", "/Users/somebody/site", "/Users/somebody belongs to somebody"],
    ["somebody's mail", "somebody@example.com", "somebody@example.com belongs to somebody"],
    ["more than one reads", "line\n".repeat(251), "has 251 lines, and 250 are the most"],
  ])("notices %s", (_, text, what) => {
    expect(about(text, ["line: it waits"])).toEqual([what]);
  });

  it("knows no commits where the history was not taken along", () => {
    expect(about("`git show ':/line: gone'`")).toEqual([]);
  });

  it("wants one text of the rules, short enough for every agent", () => {
    const said = (more: Record<string, string>) => look(small({ "docs/one.md": "", ...more })).map(({ where }) => where);
    expect(said({})).toEqual([]);
    expect(said({ "CLAUDE.md": "@AGENTS.md\n\nAnd one more rule.\n" })).toEqual(["CLAUDE.md"]);
    expect(said({ "AGENTS.md": "rule\n".repeat(201) })).toEqual(["AGENTS.md"]);
    expect(said({ "AGENTS.md": "x".repeat(24_001) })).toEqual(["AGENTS.md"]);
  });

  it("wants every document on the map", () => {
    expect(look(small({ "docs/one.md": "", "docs/how-to/two.md": "" }))).toEqual([
      { where: "docs/how-to/two.md", what: "is not on the map, docs/README.md" },
    ]);
  });

  it("wants every push and every code of a refusal in the contract", () => {
    const types = 'export type Push =\n  | { type: "chat"; chat: Chat }\n  /** Erased. */\n  | { type: "chat_gone"; id: string };\n';
    const guard = 'refuse(StatusCode::GONE, "bad_link", words);\nrefuse(\n    StatusCode::CONFLICT,\n    "changed",\n    words);\n';
    const contract = "| `GET /api/chats/:id` | one |\n\n`chat`, or `409 {\"code\":\"changed\"}`, and no chat_gone or bad_link.\n";
    const more = { "docs/one.md": "", "web/src/api/types.ts": types, "apps/server/src/guard.rs": guard, "docs/api.md": contract };
    expect(look(small(more)).map(({ what }) => what)).toEqual(["says nothing of the push chat_gone", "says nothing of the code bad_link"]);
  });

  it("compares the requests of the service with the contract", () => {
    const routes = 'router\n        .route("/chats/{id}", get(chat).delete(erase))\n        .route("/new", post(begin))\n';
    const contract = "`GET /api/chats/:id`, `PATCH\n/api/chats/:id`, all of `/api/new/...`\n";
    expect(look(small({ "docs/one.md": "", "apps/server/src/api.rs": routes, "docs/api.md": contract })).map(({ what }) => what)).toEqual([
      "says nothing of DELETE /api/chats/:id",
      "says nothing of POST /api/new",
      "speaks of PATCH /api/chats/:id, and the service has no such request",
    ]);
  });
});
