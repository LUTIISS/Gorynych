import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { test as base, expect } from "@playwright/test";
import { BUILT, type Built } from "./build.ts";

/** The real service with programs that only pretend. Here the page and the core meet, and nobody's limits are spent. */
export class Desk {
  readonly url: string;
  readonly #byNumber: string;
  readonly #dir = realpathSync(mkdtempSync(join(tmpdir(), "shtab-whole-")));
  readonly #built = JSON.parse(process.env[BUILT]!) as Built;
  readonly #environment: Record<string, string>;
  #service?: ChildProcess;

  constructor(port: number) {
    // The name that the service gives to browsers. Node asks by number, it may not know such names.
    this.url = `http://shtab.localhost:${port}`;
    this.#byNumber = `http://127.0.0.1:${port}`;
    const place = (...names: string[]) => join(this.#dir, ...names);
    mkdirSync(place("home", "Мой проект", ".git"), { recursive: true });
    mkdirSync(place("programs"));
    for (const name of ["claude", "codex", "agy"]) copyFileSync(this.#built.standIn, place("programs", name));
    this.#environment = {
      PATH: process.env.PATH ?? "",
      HOME: place("home"),
      SHTAB_PORT: String(port),
      SHTAB_DATA: place("data"),
      SHTAB_PROGRAMS: place("programs"),
      STAND_IN_HOME: place("stand-in-home"),
    };
  }

  async start() {
    this.#service = spawn(this.#built.shtab, ["serve"], { env: this.#environment, stdio: "ignore" });
    for (let turn = 0; turn < 100; turn++) {
      if (await fetch(`${this.#byNumber}/api/hello`).then(({ ok }) => ok, () => false)) return;
      await pause(100);
    }
    throw new Error("the service has not started");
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
    return execFileSync(this.#built.shtab, ["link"], { env: this.#environment, encoding: "utf8" }).split("\n")[0]!;
  }

  clear() {
    rmSync(this.#dir, { recursive: true, force: true });
  }
}

export const test = base.extend<{ desk: Desk }>({
  desk: async ({}, use, info) => {
    const desk = new Desk(5296 + info.parallelIndex);
    await desk.start();
    await use(desk);
    await desk.stop();
    desk.clear();
  },
});

export { expect };
