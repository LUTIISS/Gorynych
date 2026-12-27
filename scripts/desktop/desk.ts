// What everybody needs who directs something on a real desktop: a clock, the hand that presses there (hand.swift), pictures, and a way to the service of
// the app. For stage.ts and behaves.ts, with the folder for everything that is written down as the first argument, and HAND and GORYNYCH in the
// environment.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { request } from "node:http";
import { createInterface } from "node:readline";

if (!process.env.GITHUB_ACTIONS) throw new Error("Only on a Mac that nobody uses.");
export const out = process.argv[2]!;
const { HAND, GORYNYCH } = process.env as Record<"HAND" | "GORYNYCH", string>;

const began = performance.now();
export const seconds = () => (performance.now() - began) / 1000;
export const say = (words: string) => {
  const line = `${seconds().toFixed(2)} ${words}`;
  console.log(line);
  appendFileSync(`${out}/stage.txt`, `${line}\n`);
};
export const wait = (time: number) => new Promise<void>((done) => setTimeout(done, time * 1000));
/** Whoever waits here for somebody waits for ever: nobody sits at this Mac who could press "Allow". */
export const within = (time: number, what: Promise<unknown>) => Promise.race([what, wait(time)]);
export const picture = (name: string) => {
  try {
    execFileSync("screencapture", ["-x", "-D", "1", `${out}/${name}.png`], { timeout: 20_000 });
  } catch (problem) {
    say(`no picture ${name}: ${String(problem)}`);
  }
};

// The hand and the eyes

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Seen = Partial<Rect> & { none?: boolean; lines?: string[]; windows?: (Rect & { of: string; layer: number; name: string })[] } & Record<string, unknown>;

export const hand: ChildProcess = spawn(HAND, [], { stdio: ["pipe", "pipe", "inherit"] });
const waiting: ((seen: Seen) => void)[] = [];
createInterface({ input: hand.stdout! }).on("line", (line) => waiting.shift()?.(JSON.parse(line)));
/** One order after another, each when the one before is done. */
export const order = (what: string, more: object = {}) =>
  new Promise<Seen>((done) => {
    waiting.push(done);
    hand.stdin!.write(`${JSON.stringify({ do: what, ...more })}\n`);
  });

export const middle = ({ x, y, width, height }: Rect) => ({ x: x + width / 2, y: y + height / 2 });

// The companion

/** The windows of the companion lie over all others, and tell each other apart by their size. */
export const his = async (is: (rect: Rect) => boolean) => ((await order("windows")).windows ?? []).filter(({ of, layer }) => of === "Gorynych" && layer > 0).find(is);
/** On the green neck, from the corner of his square: whatever he does, there he is and not the air around him. */
export const NECK = { x: 81, y: 64 };
export const him = () => his(({ width, height }) => Math.abs(width - 151) < 3 && Math.abs(height - 106) < 3);

// The service

let [home, port, cookie] = ["", 0, ""];
export function ask<T>(method: string, path: string, body?: object): Promise<T> {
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

export async function connect() {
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
