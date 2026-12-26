import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { test as base, expect, type TestInfo } from "@playwright/test";
import { type Language, speak } from "../mock/language.ts";
import { withoutSpeakers } from "../mock/unplugged.ts";
import { BUILT, type Built } from "./build.ts";

/** The real service with programs that only pretend. Here the page and the core meet, and nobody's limits are spent. */
export class Desk {
  /** The name that the service gives to browsers. Without an app it stays the same after another start, but not on a new Mac. */
  url = "";
  /** The folder of the only project there is. */
  readonly project: string;
  readonly #byNumber: string;
  readonly #dir = realpathSync(mkdtempSync(join(tmpdir(), "gorynych-whole-")));
  readonly #built = JSON.parse(process.env[BUILT]!) as Built;
  readonly #environment: Record<string, string>;
  #service?: ChildProcess;

  constructor(port: number, language: Language) {
    // Node may not know such names.
    this.#byNumber = `http://127.0.0.1:${port}`;
    const place = (...names: string[]) => join(this.#dir, ...names);
    this.project = place("home", "Мой проект");
    mkdirSync(join(this.project, ".git"), { recursive: true });
    const skill = join(this.project, ".claude", "skills", "walk");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), "---\nname: walk\ndescription: Пройти по всем экранам\n---\nОткрой каждый.\n");
    mkdirSync(place("programs"));
    for (const name of ["claude", "codex", "agy", "gorynych-ear"]) copyFileSync(this.#built.standIn, place("programs", name));
    copyFileSync(this.#built.draw, place("programs", "gorynych-draw"));
    // The real one, as in the tests of the core: it changes nothing outside of this desk.
    symlinkSync("/usr/bin/git", place("programs", "git"));
    // The models for speech. Nobody looks into them.
    writeFileSync(place("programs", "ggml-silero-v5.1.2.bin"), "");
    mkdirSync(place("data", "models"), { recursive: true });
    writeFileSync(place("data", "models", "ggml-large-v3-turbo-q5_0.bin"), "");
    copyFileSync(this.#built.lay, place("programs", "gorynych-lay"));
    const tunnel = fileURLToPath(new URL("tunnel.mjs", import.meta.url));
    writeFileSync(place("programs", "gorynych-tunnel"), `#!/bin/sh\nexec "${process.execPath}" "${tunnel}" "$@"\n`);
    chmodSync(place("programs", "gorynych-tunnel"), 0o755);
    this.#environment = {
      PATH: process.env.PATH ?? "",
      HOME: place("home"),
      GORYNYCH_PORT: String(port),
      // New data follow the Mac, and nobody knows what this one speaks.
      GORYNYCH_LANGUAGE: language,
      GORYNYCH_DATA: place("data"),
      GORYNYCH_PROGRAMS: place("programs"),
      STAND_IN_HOME: place("stand-in-home"),
      OUTSIDE_PORT: String(port + 10),
      OUTSIDE_KEY: this.#built.key,
      OUTSIDE_CERTIFICATE: this.#built.certificate,
    };
  }

  async start() {
    this.#service = spawn(this.#built.gorynych, ["serve"], { env: this.#environment, stdio: "ignore" });
    for (let turn = 0; turn < 100; turn++) {
      if (await this.answers()) return void (this.url = new URL(this.link()).origin);
      await pause(100);
    }
    throw new Error("the service has not started");
  }

  async answers(): Promise<boolean> {
    const hello = fetch(`${this.#byNumber}/api/hello`, { signal: AbortSignal.timeout(2000) });
    return hello.then(({ ok }) => ok, () => false);
  }

  /** SIGKILL is a Mac that has lost its power. */
  async stop(signal: "SIGTERM" | "SIGKILL" = "SIGTERM") {
    const service = this.#service;
    if (!service || service.exitCode !== null) return;
    const ended = new Promise((resolve) => service.once("exit", resolve));
    service.kill(signal);
    await ended;
  }

  link(): string {
    return execFileSync(this.#built.gorynych, ["link"], { env: this.#environment, encoding: "utf8" }).split("\n")[0]!;
  }

  /** Puts a file into the home folder and says where it lies. */
  put(name: string, content: string | Buffer): string {
    const path = join(this.#dir, "home", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return path;
  }

  /** A conversation as Claude Code writes it down. `words`: by turns the person and Claude. */
  talk(id: string, title: string, words: string[]) {
    const lines = words.map((text, turn) => {
      const isClaude = turn % 2 === 1;
      const type = isClaude ? "assistant" : "user";
      return {
        type,
        uuid: `${id}-${turn}`,
        parentUuid: turn > 0 ? `${id}-${turn - 1}` : null,
        isSidechain: false,
        timestamp: new Date(Date.UTC(2026, 11, 20, 10, turn)).toISOString(),
        cwd: this.project,
        entrypoint: "cli",
        sessionId: id,
        message: { role: type, content: isClaude ? [{ type: "text", text }] : text },
      };
    });
    const drawer = join(this.#dir, "home", ".claude", "projects", "-project");
    mkdirSync(drawer, { recursive: true });
    const all = [...lines, { type: "ai-title", aiTitle: title }];
    writeFileSync(join(drawer, `${id}.jsonl`), all.map((line) => `${JSON.stringify(line)}\n`).join(""));
    // The stand-in counts what it has heard in a file of its own.
    const known = join(this.#dir, "stand-in-home", "claude");
    mkdirSync(known, { recursive: true });
    writeFileSync(join(known, `talk-${id}`), "x\n".repeat(words.length / 2));
  }

  /** The note that a running Claude Code leaves about itself. The process of this test stands for it. */
  openInTerminal(id: string, status: "busy" | "idle") {
    const notes = join(this.#dir, "home", ".claude", "sessions");
    mkdirSync(notes, { recursive: true });
    const note = { pid: process.pid, sessionId: id, kind: "interactive", entrypoint: "cli", status };
    writeFileSync(join(notes, "1.json"), JSON.stringify(note));
  }

  /** One of the person's own skills. It lies twice, for Claude Code and for the other two. */
  skill(name: string, text: string) {
    for (const file of this.#skillFiles(name)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }

  skillTexts(name: string): string[] {
    return this.#skillFiles(name).map((file) => readFileSync(file, "utf8"));
  }

  #skillFiles(name: string): string[] {
    return [".claude", ".agents"].map((owner) => join(this.#dir, "home", owner, "skills", name, "SKILL.md"));
  }

  /** As if so many minutes had gone by since the phones were here and showed a face. */
  later(minutes: number) {
    const store = new DatabaseSync(join(this.#dir, "data", "gorynych.db"), { timeout: 5000 });
    const since = minutes * 60;
    store.prepare("UPDATE device SET used = used - ?, proven = proven - ? WHERE passkey IS NOT NULL").run(since, since);
    store.close();
  }

  /** How many chats lie in the data, and how many titles they have. */
  chats(): { all: number; titles: number } {
    const store = new DatabaseSync(join(this.#dir, "data", "gorynych.db"), { timeout: 5000 });
    const { all, titles } = store.prepare("SELECT count(*) AS 'all', count(DISTINCT title) AS titles FROM chat").get()!;
    store.close();
    return { all: Number(all), titles: Number(titles) };
  }

  /** What a program does that cleans up behind a deleted app. The copies are what it does not find. */
  cleanAway() {
    const data = join(this.#dir, "data");
    for (const name of readdirSync(data)) if (name !== "Gorynych Backups") rmSync(join(data, name), { recursive: true });
  }

  clear() {
    rmSync(this.#dir, { recursive: true, force: true });
  }
}

/** Another one for whoever works on this Mac at the same time. */
const PORT = Number(process.env.GORYNYCH_TEST_PORT ?? 5296);

async function lend(port: number, language: Language, use: (desk: Desk) => Promise<void>, info: TestInfo) {
  speak(language);
  const desk = new Desk(port, language);
  await desk.start();
  await use(desk);
  // A page can wait for ever, and so can a service: say which of them it was.
  if (info.status !== info.expectedStatus) await info.attach("the service answers", { body: String(await desk.answers()) });
  await desk.stop();
  desk.clear();
}

export const test = base.extend<{ desk: Desk; cupboard: Desk; language: Language }>({
  browser: [({ browser }, use) => use(withoutSpeakers(browser)), { scope: "worker" }],
  /** What the Mac speaks, and the steps in ../e2e with it. */
  language: ["ru", { option: true }],
  desk: ({ language }, use, info) => lend(PORT + info.parallelIndex, language, use, info),
  /** The Mac in the cupboard, with data of its own. It is only there for whoever asks for it. */
  cupboard: ({ language }, use, info) => lend(PORT + 20 + info.parallelIndex, language, use, info),
});

export { expect };
