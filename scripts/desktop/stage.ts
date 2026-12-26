// Directs the film of the companion on a real desktop: somebody looks at their own shop in Safari, and he lives beside it. He asks, is answered,
// takes a task and is put somewhere else, and nobody opens the app for any of it. film.sh has prepared the Mac before this and cuts the film.
//
// node stage.ts FOLDER, with HAND (hand.swift, built), GORYNYCH (the service of this repository, for a link) and SHOP (where the shop lies) in the
// environment. Pictures of every step, what stood where, and when everything has happened go into FOLDER: whoever repairs this cannot look at the
// screen.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createInterface } from "node:readline";

if (!process.env.GITHUB_ACTIONS) throw new Error("Only on a Mac that nobody uses.");
const out = process.argv[2]!;
const { HAND, GORYNYCH, SHOP } = process.env as Record<"HAND" | "GORYNYCH" | "SHOP", string>;
const PAGE = "http://localhost:8080/";
/** Where Safari stands. Over its upper edge is room for him, he is 78 points tall and does not go into the menu bar. */
const WINDOW = { x: 56, y: 124, width: 800, height: 548 };
/** Seconds of the film. */
const LONG = 24;

const began = performance.now();
const seconds = () => (performance.now() - began) / 1000;
const say = (words: string) => {
  const line = `${seconds().toFixed(2)} ${words}`;
  console.log(line);
  appendFileSync(`${out}/stage.txt`, `${line}\n`);
};
const wait = (time: number) => new Promise<void>((done) => setTimeout(done, time * 1000));
const picture = (name: string) => {
  try {
    execFileSync("screencapture", ["-x", "-D", "1", `${out}/${name}.png`], { timeout: 20_000 });
  } catch (problem) {
    say(`no picture ${name}: ${String(problem)}`);
  }
};

// The hand and the eyes

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Seen = Partial<Rect> & { none?: boolean; lines?: string[]; windows?: (Rect & { of: string; layer: number; name: string })[] } & Record<string, unknown>;

const hand: ChildProcess = spawn(HAND, [], { stdio: ["pipe", "pipe", "inherit"] });
const waiting: ((seen: Seen) => void)[] = [];
createInterface({ input: hand.stdout! }).on("line", (line) => waiting.shift()?.(JSON.parse(line)));
/** One order after another, each when the one before is done. */
const order = (what: string, more: object = {}) =>
  new Promise<Seen>((done) => {
    waiting.push(done);
    hand.stdin!.write(`${JSON.stringify({ do: what, ...more })}\n`);
  });

const middle = ({ x, y, width, height }: Rect) => ({ x: x + width / 2, y: y + height / 2 });
/** Looks until it is there. */
async function find(app: string, text: string, patience = 4, role?: string): Promise<Rect | undefined> {
  const until = seconds() + patience;
  do {
    const seen = await order("find", { app, text, role });
    if (!seen.none) return seen as Rect;
    await wait(0.08);
  } while (seconds() < until);
  say(`nowhere in ${app}: ${text}`);
  return undefined;
}
/** The windows of the companion lie over all others, and tell each other apart by their size. */
const his = async (is: (rect: Rect) => boolean) => ((await order("windows")).windows ?? []).filter(({ of, layer }) => of === "Gorynych" && layer > 0).find(is);
const him = () => his(({ width, height }) => Math.abs(width - 151) < 3 && Math.abs(height - 106) < 3);

// The service

let [home, port, cookie] = ["", 0, ""];
function ask<T>(method: string, path: string, body?: object): Promise<T> {
  return new Promise((done, fail) => {
    const headers = { host: home, "x-gorynych": "1", "content-type": "application/json", ...(cookie && { cookie }) };
    const asked = request({ host: "127.0.0.1", port, method, path, headers }, (answer) => {
      const pieces: Buffer[] = [];
      answer.on("data", (piece: Buffer) => pieces.push(piece));
      answer.on("end", () => {
        const text = Buffer.concat(pieces).toString();
        cookie = answer.headers["set-cookie"]?.[0]?.split(";")[0] ?? cookie;
        if (answer.statusCode! >= 300) fail(new Error(`${method} ${path}: ${answer.statusCode} ${text.slice(0, 300)}`));
        else done(text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text);
      });
    });
    asked.on("error", fail);
    asked.end(body && JSON.stringify(body));
  });
}

interface Chat {
  id: string;
  title: string;
  unread: boolean;
  members: { id: string; state: string; queued: number }[];
}
const chats = async () => (await ask<{ chats: Chat[] }>("GET", "/api/state")).chats;
const key = () => randomUUID();

async function connect() {
  for (let n = 0; ; n++) {
    try {
      const link = new URL(execFileSync(GORYNYCH, ["link"], { encoding: "utf8" }).split("\n")[0]!);
      [home, port] = [link.host, Number(link.port)];
      await ask("POST", "/api/pair", { code: link.hash.slice(1), name: "stage" });
      return say(`connected to ${home.replace(/^[^.]+/, "…")}`);
    } catch (problem) {
      if (n > 40) throw problem;
      await wait(0.5);
    }
  }
}

/** The person has looked at it, and he says nothing about it any more. */
async function look(id: string) {
  const { events } = await ask<{ events: { seq: number }[] }>("GET", `/api/chats/${id}/events?limit=100`);
  await ask("POST", `/api/chats/${id}/look`, { seq: events.at(-1)!.seq });
}
/** The same, once everybody has finished. */
async function isRead(id: string) {
  for (let n = 0; n < 200; n++) {
    const chat = (await chats()).find((one) => one.id === id)!;
    if (chat.members.every(({ state, queued }) => state === "idle" && queued === 0)) break;
    await wait(0.1);
  }
  await look(id);
}

async function lay() {
  await connect();
  await ask("PATCH", "/api/settings", {
    ...{ companion: "gorynych", companionOut: true, companionOffered: true, meeting: "done" },
    // He would go as soon as somebody films the screen.
    companionStays: true,
    ...{ soundAsks: false, soundReady: false, soundWrong: false, updates: false, suggest: false, briefs: false, digest: false },
  });
  const project = await ask<{ id: string }>("POST", "/api/projects", { path: SHOP });
  const members = [{ accountId: "claude/own", mode: "auto" }];
  const begin = async (title: string, text: string) => {
    const { id } = await ask<Chat>("POST", "/api/chats", { key: key(), projectId: project.id, members, text });
    await ask("PATCH", `/api/chats/${id}`, { title });
    await isRead(id);
    return id;
  };
  await begin("Home page takes 4 seconds", "The home page takes 4 seconds. Where do they go?");
  await begin("Paying from a phone", "Paying from a phone ends in an empty page.");
  const email = await begin("Order email", "The email about an order has no prices in it.");
  const cart = await begin("The cart loses items", "The cart loses items after a reload. Find out why.");
  say(`chats: ${(await chats()).map(({ title }) => title).join(", ")}`);
  return { cart, email };
}

const tell = async (id: string, text: string) => {
  const { members } = (await chats()).find((one) => one.id === id)!;
  await ask("POST", `/api/chats/${id}/messages`, { key: key(), text, to: members.map((member) => member.id) });
};

const tree = async (app: string, name: string) => writeFileSync(`${out}/tree-${name}.txt`, ((await order("tree", { app, most: 500 })).lines ?? []).join("\n"));

/** Everything that he can hold out once, before it counts: whoever repairs the film sees here what stands where. */
async function rehearse(email: string) {
  await tell(email, "Write the prices in, and push the branch.");
  const allow = await find("Gorynych", "Allow", 10, "AXButton");
  await wait(0.6);
  picture("a-he-asks");
  await tree("Gorynych", "he-asks");
  say(`he asks: ${JSON.stringify({ allow, him: await him(), windows: (await order("windows")).windows })}`);
  for (let n = 0, open: { id: string } | undefined; !open && n < 80; n++) {
    const { events } = await ask<{ events: { body: { kind: string; id: string } }[] }>("GET", `/api/chats/${email}/events?limit=100`);
    open = events.findLast(({ body }) => body.kind === "ask")?.body;
    if (open) await ask("POST", `/api/asks/${open.id}`, { allow: false });
    else await wait(0.1);
  }
  await isRead(email);
  await wait(0.5);
  const stands = await him();
  if (stands) {
    await order("move", { x: stands.x + 72, y: stands.y + 66, for: 0.8 });
    await wait(0.5);
    await order("press");
  }
  await wait(2.5);
  picture("b-his-card");
  await tree("Gorynych", "his-card");
  say(`his card: ${JSON.stringify((await order("windows")).windows)}`);
  await order("key", { code: 53 });
  await order("move", { x: 640, y: 420, for: 0.6 });
}

// The film

const moments: { at: number; what: string }[] = [];
async function play(cart: string) {
  let start = 0;
  const now = () => seconds() - start;
  const until = (time: number) => wait(Math.max(0, time - now()));
  const mark = (what: string) => {
    moments.push({ at: now(), what });
    say(`   ${now().toFixed(2)} ${what}`);
  };
  const go = (place: { x: number; y: number }, time: number, bow = 0.05) => order("move", { ...place, for: time, bow });
  const press = async (place: { x: number; y: number } | undefined, what: string, time = 1, bow = 0.05) => {
    if (!place) return mark(`nothing to press: ${what}`);
    await go(place, time, bow);
    await wait(0.28);
    await order("press");
    mark(what);
  };

  const at = async (text: string, role?: string) => {
    const rect = await find("Safari", text, 3, role);
    return rect && middle(rect);
  };
  const [first, delivery, catalog] = [await at("Choose a mug"), await at("Delivery", "AXLink"), await at("Catalog", "AXLink")];
  // The sign for loading a page anew stands at the right end of the address, and has a name only in some versions of Safari.
  const address = await find("Safari", "WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD", 1);
  const reload = (await at("Reload this page")) ?? (address && { x: address.x + address.width - 15, y: address.y + address.height / 2 });
  say(`in Safari: ${JSON.stringify({ first, reload, delivery, catalog })}`);
  const rests = first ? { x: first.x + 34, y: first.y + 30 } : { x: 300, y: 480 };
  await go(rests, 0.6);
  picture("5-before");

  // The clock in the menu bar must not jump to another minute while it is filmed.
  execFileSync("sudo", ["date", "122414392026.04"], { stdio: "ignore" });
  const film = spawn("screencapture", ["-v", "-x", "-D", "1", "-V", String(LONG + 12), `${out}/film.mov`], { stdio: "inherit" });
  const isFilmed = new Promise((done) => film.on("exit", done));
  await wait(3);
  await tell(cart, "Fix it, and push the branch.");
  // He is at work already when the film begins. It is cut there (film.sh).
  await wait(2.4);
  start = seconds();
  mark("begins");

  // He asks, and it is answered over the page.
  const allow = await find("Gorynych", "Allow", 8, "AXButton");
  mark("asks");
  await wait(0.75);
  await press(allow && middle(allow), "Allow", 1.05, -0.06);
  if (reload) await go({ x: reload.x + 6, y: reload.y + 16 }, 1.15, 0.07);
  await until(7.2);
  await press(reload, "reload", 0.35);
  await wait(0.9);
  await press(delivery, "Delivery", 0.85, -0.08);
  await wait(0.7);

  // One presses him, and gives him the page that is missing.
  const stands = await him();
  const body = stands && { x: stands.x + 72, y: stands.y + 66 };
  await press(body, "him", 1.05, 0.08);
  await wait(0.55);
  await order("type", { text: "Put the delivery page together", for: 2.1 });
  await wait(0.35);
  await order("key", { code: 36 });
  mark("Return");
  // Whoever has seen both mugs in the cart has read what he has said about it. As long as nobody has, he goes on holding it out, also over work
  // that has begun since.
  await look(cart);
  await until(15.2);

  // He is taken by the scruff and stands on the window.
  const there = await him();
  if (there) {
    const grip = { x: there.x + 74, y: there.y + 58 };
    await go(grip, 0.45);
    await order("down");
    await wait(0.18);
    // His feet stand 75.5 points from the left and 99 from the top of his square.
    const feet = { x: WINDOW.x + WINDOW.width - 88, y: WINDOW.y };
    await go({ x: feet.x + 74 - 75.5, y: feet.y + 58 - 99 }, 1.35, 0.16);
    await wait(0.14);
    await order("up");
    mark("stands on the window");
  }
  await wait(0.3);
  await press(catalog, "Catalog", 0.9, -0.05);
  await go({ x: WINDOW.x + 400, y: WINDOW.y + 330 }, 0.7, 0.05);
  await order("scroll", { by: 330, for: 1.1 });
  mark("the shelf");
  await wait(0.5);
  await order("scroll", { by: -330, for: 0.9 });
  await until(22.6);
  await go(rests, 1.0, -0.05);
  await until(LONG + 0.6);
  mark("ends");
  picture("6-after");
  await isFilmed;
  say("the film is there");
}

// All of it

try {
  say(`may: ${JSON.stringify(await order("may"))}`);
  say(`displays: ${JSON.stringify(await order("displays"))}`);
  await order("wallpaper", { file: `${import.meta.dirname}/wallpaper.png` });
  const { cart, email } = await lay();
  await wait(4);
  picture("2-app");
  // macOS asks whether the app may send notices, and that stands in the picture until somebody has answered.
  spawn("killall", ["NotificationCenter"], { stdio: "ignore" });
  say(`closed: ${JSON.stringify(await order("close", { app: "Gorynych" }))}`);
  execFileSync("open", ["-a", "Safari", PAGE]);
  await wait(5);
  picture("3-safari");
  say(`Safari: ${JSON.stringify(await order("place", { app: "Safari", ...WINDOW }))}`);
  await order("front", { app: "Safari" });
  await wait(1.5);
  await tree("Safari", "safari");
  say(`windows: ${JSON.stringify((await order("windows")).windows)}`);
  picture("4-ready");
  await rehearse(email);
  await order("front", { app: "Safari" });
  await wait(1);
  await play(cart);
} catch (problem) {
  say(`it broke: ${problem instanceof Error ? problem.stack : String(problem)}`);
  picture("0-broken");
  process.exitCode = 1;
} finally {
  writeFileSync(`${out}/moments.json`, JSON.stringify(moments, undefined, 1));
  hand.kill();
}
