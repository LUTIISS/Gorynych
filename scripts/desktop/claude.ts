// Plays Claude Code before the camera of film.sh. The one that plays it in the tests (crates/stand-in) says what a test has to hear; this one
// speaks English, takes as long as a picture needs, and asks for what people are really asked for. The protocol is the same, and as over there
// nobody is signed in anywhere and nothing is run.
//
// Which words begin which scene stands in `scenes`, and the same in Russian below them. Whatever else it is told takes it two seconds.
import { createInterface } from "node:readline";

type Step =
  /** Words that come one after another for so many seconds. While they come, somebody is seen at work. */
  | { says: string; for: number }
  | { runs: string; about: string; for: number; gives: string }
  /** Waits until the person has said yes or no. After a no the scene is over. */
  | { asks: string; about: string };

const scenes: Record<string, Step[]> = {
  "The cart loses items after a reload. Find out why.": [
    { runs: "grep -n loads index.html", about: "Find where the cart is kept", for: 0.4, gives: "17: const loads = Number(sessionStorage.loads ?? 0)" },
    { says: "The page writes the cart down before it has read it, so an empty one takes its place. The fix is one line in `index.html`.", for: 0.8 },
  ],
  "Fix it, and push the branch.": [
    { says: "The page reads the cart first now, and writes it down only when the person has changed it. Two mugs, a reload, and both are still there. The change is a commit on `guest-cart`, and nothing else was touched.", for: 4.1 },
    { asks: "git push -u origin guest-cart", about: "Push the branch with the fix" },
    { says: "The branch `guest-cart` is on GitHub now. Reload the page: the cart keeps both mugs. Merging it is up to you.", for: 2.2 },
  ],
  "Write the prices in, and push the branch.": [
    { says: "Every line of the email has its price now, and the sum stands below them.", for: 1.6 },
    { asks: "git push -u origin order-email", about: "Push the branch" },
    { says: "The branch is on GitHub.", for: 1 },
  ],
  "Put the delivery page together": [
    { says: "The page has a head and nothing below it. I take the look of the catalog and write down where we send, how long it takes and what it costs.", for: 3 },
    { runs: "npm test", about: "Check the pages", for: 0.7, gives: "3 pages, all well" },
    { says: "The delivery page is there: three countries, three prices, and a line about what happens when a mug breaks on its way.", for: 3 },
  ],
};
const inRussian: Record<string, Step[]> = {
  "Корзина теряет товары после перезагрузки. Найди, почему.": [
    { runs: "grep -n loads index.html", about: "Найти, где хранится корзина", for: 0.4, gives: "17: const loads = Number(sessionStorage.loads ?? 0)" },
    { says: "Страница записывает корзину раньше, чем прочитает, и пустая ложится поверх настоящей. Чинится одной строкой в `index.html`.", for: 0.8 },
  ],
  "Почини и запушь ветку.": [
    { says: "Теперь страница сначала читает корзину, а записывает, только когда её изменил человек. Две кружки, перезагрузка, и обе на месте. Правка лежит коммитом в `guest-cart`, больше ничего не тронуто.", for: 4.1 },
    { asks: "git push -u origin guest-cart", about: "Отправить ветку с правкой" },
    { says: "Ветка `guest-cart` на GitHub. Перезагрузи страницу: в корзине обе кружки. Вливать или нет, решаешь ты.", for: 2.2 },
  ],
  "Добавь цены и запушь ветку.": [
    { says: "В каждой строке письма теперь есть цена, а под ними сумма.", for: 1.6 },
    { asks: "git push -u origin order-email", about: "Отправить ветку" },
    { says: "Ветка на GitHub.", for: 1 },
  ],
  "Собери страницу доставки": [
    { says: "У страницы есть шапка, а под ней пусто. Беру вид каталога и пишу, куда возим, сколько идёт и сколько стоит.", for: 3 },
    { runs: "npm test", about: "Проверить страницы", for: 0.7, gives: "3 страницы, всё хорошо" },
    { says: "Страница доставки готова: три страны, три цены и строка о том, что будет, если кружка разобьётся в дороге.", for: 3 },
  ],
};
const usual = (said: string): Step[] => [{ says: /[а-я]/i.test(said) ? "Готово, больше ничего не тронул." : "Done, and nothing else was touched.", for: 2 }];

const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

const words = process.argv.slice(2);
const after = (name: string) => words[words.indexOf(name) + 1];

if (words[0] === "auth") {
  write({ loggedIn: true, email: "you@example.com", planTier: "max_20x", loginExpiresAt: "2027-06-01T00:00:00Z" });
} else if (words[0] === "--help") {
  console.log("  --prompt-suggestions [value]  Turn on prompt suggestions.");
} else {
  talk(words.includes("--resume") ? after("--resume") : words.includes("--session-id") ? after("--session-id") : "quiet");
}

function talk(session: string | undefined) {
  let [messages, calls, isStopped] = [0, 0, false];
  /** What was said and not answered yet. */
  const line: { text: string; uuid: string }[] = [];
  let answered: ((yes: boolean) => void) | undefined;
  let isAtWork = false;

  const event = (event: object) => write({ type: "stream_event", event, parent_tool_use_id: null });
  const tells = (uuid: string, state: string) => write({ type: "command_lifecycle", command_uuid: uuid, state, session_id: session });

  const say = async (text: string, seconds: number) => {
    const id = `m${++messages}`;
    event({ type: "message_start", message: { id } });
    const pieces = text.match(/\S+\s*/g) ?? [];
    const began = performance.now();
    for (const [n, piece] of pieces.entries()) {
      if (isStopped) break;
      event({ type: "content_block_delta", delta: { type: "text_delta", text: piece } });
      // By the clock: agents run behind the programs of the person, and there a pause is longer than it was meant.
      await wait(Math.max(0, seconds * ((n + 1) / pieces.length) - (performance.now() - began) / 1000));
    }
    event({ type: "content_block_stop" });
    write({ type: "assistant", uuid: `${session}-${messages}`, message: { id, content: [{ type: "text", text }] }, parent_tool_use_id: null });
  };
  const uses = (command: string, description: string) => {
    const id = `call-${++calls}`;
    write({ type: "assistant", uuid: `${session}-${messages}`, message: { id: `t${calls}`, content: [{ type: "tool_use", id, name: "Bash", input: { command, description } }] }, parent_tool_use_id: null });
    return (content: string, is_error = false) =>
      write({ type: "user", uuid: `${session}-${messages}`, message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] }, parent_tool_use_id: null });
  };
  const ask = (command: string, description: string) => {
    write({ type: "control_request", request_id: `ask-${calls}`, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command, description }, tool_use_id: `call-${calls}` } });
    return new Promise<boolean>((done) => (answered = done));
  };

  const play = async (steps: Step[]) => {
    for (const step of steps) {
      if (isStopped) return;
      if ("says" in step) await say(step.says, step.for);
      else if ("runs" in step) {
        const done = uses(step.runs, step.about);
        await wait(step.for);
        done(step.gives);
      } else {
        const done = uses(step.asks, step.about);
        const isYes = await ask(step.asks, step.about);
        done(isYes ? "branch 'guest-cart' set up to track 'origin/guest-cart'." : "The person has said no.", !isYes);
        if (!isYes) return;
      }
    }
  };
  const answer = async () => {
    if (isAtWork) return;
    isAtWork = true;
    for (let next = line.shift(); next; next = line.shift()) {
      isStopped = false;
      tells(next.uuid, "started");
      // The words of the person stand at the end, behind what the app tells beside them.
      const said = next.text.trim();
      await play(Object.entries({ ...scenes, ...inRussian }).find(([begins]) => said.endsWith(begins))?.[1] ?? usual(said));
      write(isStopped ? { type: "result", subtype: "error_during_execution", is_error: true, errors: ["aborted"] } : { type: "result", subtype: "success", is_error: false, result: "ok" });
    }
    isAtWork = false;
  };

  const requests: Record<string, () => object | null> = {
    initialize: () => ({ models: [{ value: "opus", displayName: "Opus", description: "The strongest" }], commands: [] }),
    get_usage: () => ({ rate_limits: { five_hour: { utilization: 34, resets_at: "2026-12-24T17:00:00Z" }, seven_day: { utilization: 41, resets_at: "2026-12-28T09:00:00Z" } } }),
    apply_flag_settings: () => null,
  };

  createInterface({ input: process.stdin })
    .on("line", (text) => {
      const message = JSON.parse(text);
      if (message.type === "user") {
        write({ type: "system", subtype: "init", session_id: session, capabilities: ["msg_lifecycle_v1"] });
        tells(message.uuid, "queued");
        line.push({ text: message.message.content.at(-1).text, uuid: message.uuid });
        void answer();
      } else if (message.type === "control_response") {
        answered?.(message.response.response.behavior === "allow");
      } else if (message.type === "control_request") {
        const { subtype, mode } = message.request;
        if (subtype === "interrupt") {
          isStopped = true;
          answered?.(false);
          return;
        }
        const response = subtype === "set_permission_mode" ? { mode } : (requests[subtype]?.() ?? null);
        write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response } });
        if (mode) write({ type: "system", subtype: "status", status: null, permissionMode: mode });
      }
    })
    .on("close", () => process.exit(0));
}
