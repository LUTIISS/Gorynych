import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/**
 * Records what the real `codex app-server` says in the conversations that the tests play back (crates/core/fixtures/codex). Its sign-in, its
 * model and everything else that it asks the net for are only pretended here, and its home is a temporary folder. So nobody has to be signed
 * in, nobody's subscription is touched, and nothing leaves this Mac. After a new version of Codex:
 *
 *     node scripts/record-codex.ts && git diff crates/core/fixtures/codex
 *
 * One scene alone, when it is new: `node scripts/record-codex.ts effort`.
 */

type Json = Record<string, any>;
type Step = { says: string } | { calls: string; with: Json } | { refuses: string };

interface Scene {
  open: Json;
  /** What the person says. */
  asks: string;
  /** More of the request that starts the turn. */
  turn?: Json;
  /** What the model does, one step for every time that Codex asks it. */
  model: Step[];
  /** The answer to whatever Codex asks the person. */
  answer?: Json;
  /** The person presses "Stop" as soon as a command runs. */
  stops?: boolean;
}

const OUT = join(import.meta.dirname, "../crates/core/fixtures/codex");
/** What stands in the recordings instead of the folders and the Mac of whoever makes them. */
const [SHOP, HOME, MAC] = ["/Users/you/shop", "/Users/you/.codex", "a-mac.local"];

const write = (word: string, file: string): Step => ({
  calls: "exec_command",
  with: { cmd: `echo ${word} > ${file}`, sandbox_permissions: "require_escalated", justification: `May ${file} be written? This folder is closed.` },
});
const PORRIDGE = {
  id: "porridge",
  header: "Porridge",
  question: "Which porridge shall the pot cook?",
  options: [
    { label: "Buckwheat", description: "Ready in twenty minutes." },
    { label: "Millet", description: "With pumpkin, and it takes an hour." },
  ],
};

const scenes: Record<string, Scene> = {
  turn: { open: { approvalPolicy: "never", sandbox: "danger-full-access" }, asks: "Say: the pot cooks.", model: [{ says: "The pot cooks." }] },
  "approval-accept": {
    open: { approvalPolicy: "on-request", sandbox: "read-only" },
    asks: "Write yes into approved.txt",
    model: [write("yes", "approved.txt"), { says: "`approved.txt` says yes." }],
    answer: { decision: "accept" },
  },
  "approval-decline": {
    open: { approvalPolicy: "on-request", sandbox: "read-only" },
    asks: "Write no into declined.txt",
    model: [write("no", "declined.txt"), { says: "Nothing was written." }],
    answer: { decision: "decline" },
  },
  question: {
    open: { approvalPolicy: "never", sandbox: "read-only" },
    asks: "Ask me which porridge I want.",
    turn: { collaborationMode: { mode: "plan", settings: { model: "a-model", reasoning_effort: "low", developer_instructions: null } } },
    model: [{ calls: "request_user_input", with: { questions: [PORRIDGE] } }, { says: "Buckwheat it is." }],
    answer: { answers: { porridge: { answers: ["Buckwheat"] } } },
  },
  failed: {
    open: { approvalPolicy: "never", sandbox: "read-only", model: "no-such-model" },
    asks: "Say anything.",
    model: [{ refuses: "The 'no-such-model' model is not supported when using Codex with a ChatGPT account." }],
  },
  effort: {
    open: { approvalPolicy: "never", sandbox: "read-only", config: { model_reasoning_effort: "low" } },
    asks: "Say: the pot cooks.",
    turn: { effort: "high" },
    model: [{ says: "The pot cooks." }],
  },
  interrupt: {
    open: { approvalPolicy: "never", sandbox: "danger-full-access" },
    asks: "Sleep for forty seconds.",
    model: [{ calls: "exec_command", with: { cmd: "sleep 40" } }],
    stops: true,
  },
};

/** What the model does next, by the scene that is being recorded. */
let steps: Step[] = [];
let calls = 0;

const events = (step: Exclude<Step, { refuses: string }>) => {
  calls += 1;
  const item =
    "says" in step
      ? { type: "message", role: "assistant", id: `message-${calls}`, content: [{ type: "output_text", text: step.says }] }
      : { type: "function_call", id: `function-${calls}`, call_id: `call-${calls}`, name: step.calls, arguments: JSON.stringify(step.with) };
  const usage = { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 };
  return [
    { type: "response.created", response: { id: `response-${calls}` } },
    { type: "response.output_item.done", item },
    { type: "response.completed", response: { id: `response-${calls}`, usage } },
  ];
};

const backend = createServer((request, response) => {
  const path = (request.url ?? "").split("?")[0]!;
  const say = (status: number, body: string, type = "application/json") => {
    response.writeHead(status, { "content-type": type });
    response.end(body);
  };
  request.resume().on("end", () => {
    if (path.endsWith("/accounts/check")) {
      const account = { id: "pretended", workspace_backend_origin: "https://chatgpt.com", account_routing_override: "NO_CONSTRAINT" };
      return say(200, JSON.stringify({ accounts: [account], default_account_id: "pretended" }));
    }
    if (path.endsWith("/models")) return say(200, '{"models":[]}');
    // It tries a WebSocket first, by a GET at the same place, and goes on without one when there is none.
    if (request.method !== "POST") return say(path.endsWith("/config/bundle") ? 200 : 404, "{}");
    if (!path.endsWith("/responses")) return say(200, "{}");
    const step = steps.shift();
    if (!step) return say(500, '{"detail":"nobody has written what comes now"}');
    if ("refuses" in step) return say(400, JSON.stringify({ detail: step.refuses }));
    say(200, events(step).map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), "text/event-stream");
  });
});
// Whoever wants to go further than this Mac is told no.
backend.on("connect", (_, socket) => socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"));
await new Promise<void>((done) => backend.listen(0, "127.0.0.1", done));
const { port } = backend.address() as AddressInfo;

/** A sign-in that opens nothing anywhere. */
function pretendSignIn(home: string) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const who = { chatgpt_plan_type: "pro", chatgpt_user_id: "pretended", chatgpt_account_id: "pretended" };
  const claims = { email: "you@example.com", exp: Math.floor(Date.now() / 1000) + 864_000, "https://api.openai.com/auth": who };
  const token = [{ alg: "none", typ: "JWT" }, claims, "signature"].map(part).join(".");
  const tokens = { id_token: token, access_token: token, refresh_token: "pretended", account_id: "pretended" };
  writeFileSync(join(home, "auth.json"), JSON.stringify({ auth_mode: "chatgpt", OPENAI_API_KEY: null, tokens, last_refresh: new Date().toISOString() }));
  const settings = [
    'model = "a-model"',
    `chatgpt_base_url = "http://127.0.0.1:${port}/backend-api/"`,
    `openai_base_url = "http://localhost:${port}/backend-api/codex"`,
    'cli_auth_credentials_store = "file"',
    "check_for_update_on_startup = false",
    "[analytics]",
    "enabled = false",
  ];
  writeFileSync(join(home, "config.toml"), `${settings.join("\n")}\n`);
}

/** Everything that is said, in both directions, until the turn is over. */
async function record(scene: Scene): Promise<string> {
  const all = realpathSync(mkdtempSync(join(tmpdir(), "record-codex-")));
  const [home, shop] = [join(all, "home"), join(all, "shop")];
  for (const one of [home, shop]) mkdirSync(one);
  pretendSignIn(home);
  steps = [...scene.model];
  calls = 0;
  const away = `http://127.0.0.1:${port}`;
  const env = { PATH: process.env.PATH, HOME: all, TMPDIR: all, CODEX_HOME: home, HTTPS_PROXY: away, HTTP_PROXY: away, NO_PROXY: "127.0.0.1,localhost" };
  const codex: ChildProcessWithoutNullStreams = spawn("codex", ["app-server"], { cwd: shop, env });
  codex.stderr.resume();
  const lines: string[] = [];
  const keep = (dir: "<" | ">", msg: Json) => {
    const line = JSON.stringify({ dir, msg }).replaceAll(shop, SHOP).replaceAll(home, HOME).replaceAll(all, "/Users/you");
    lines.push(line.replaceAll(hostname(), MAC));
  };
  const send = (msg: Json) => {
    keep(">", msg);
    codex.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  };
  try {
    await new Promise<void>((done, fail) => {
      const patience = setTimeout(() => fail(new Error(`it takes too long:\n${lines.join("\n")}`)), 60_000);
      let thread = "";
      let turn = "";
      createInterface({ input: codex.stdout }).on("line", (line) => {
        const msg = JSON.parse(line) as Json;
        keep("<", msg);
        if (msg.error && msg.id !== undefined) fail(new Error(msg.error.message));
        // The same numbers as those of codex.rs, so that the tests can read a recording as it is.
        if (msg.id === 1 && !msg.method) {
          send({ method: "initialized" });
          send({ id: 2, method: "thread/start", params: { cwd: shop, ...scene.open } });
        } else if (msg.id === 2 && !msg.method) {
          thread = msg.result.thread.id;
          send({ id: 3, method: "turn/start", params: { threadId: thread, input: [{ type: "text", text: scene.asks }], ...scene.turn } });
        } else if (msg.id === 3 && !msg.method) turn = msg.result.turn.id;
        else if (msg.method && msg.id !== undefined) send({ id: msg.id, result: scene.answer });
        else if (scene.stops && msg.method === "item/started" && msg.params.item.type === "commandExecution") {
          send({ id: 4, method: "turn/interrupt", params: { threadId: thread, turnId: turn } });
        } else if (msg.method === "turn/completed") {
          clearTimeout(patience);
          done();
        }
      });
      codex.on("error", fail);
      send({ id: 1, method: "initialize", params: { clientInfo: { name: "gorynych", title: "Gorynych", version: "0" }, capabilities: { experimentalApi: true } } });
    });
  } finally {
    codex.stdin.end();
    await Promise.race([new Promise((ended) => codex.once("exit", ended)), new Promise((late) => setTimeout(late, 6000))]);
    codex.kill("SIGKILL");
    rmSync(all, { recursive: true, force: true });
  }
  return `${lines.join("\n")}\n`;
}

const wanted = process.argv.slice(2);
for (const [name, scene] of Object.entries(scenes).filter(([name]) => wanted.length === 0 || wanted.includes(name))) {
  const said = await record(scene);
  writeFileSync(join(OUT, `${name}.jsonl`), said);
  console.log(`${name}: ${said.trim().split("\n").length} messages`);
}
backend.close();
backend.closeAllConnections();
