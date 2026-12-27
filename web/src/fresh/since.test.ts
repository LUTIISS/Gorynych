import { describe, expect, it } from "vitest";
import { places } from "@/settings/find";
import { isNewer, since } from "./since";
import { versions } from "./versions";

describe("what is new", () => {
  it("knows which version is the newer one, by numbers and not by letters", () => {
    expect([isNewer("0.10.0", "0.9.2"), isNewer("0.9.2", "0.10.0"), isNewer("1.0.0", "1.0.0"), isNewer("0.16.1", "0.16")]).toEqual([true, false, false, true]);
  });

  it("shows whoever jumps over a few versions all of them, and nobody one that they do not have yet", () => {
    const all = ["0.17.0", "0.16.1", "0.16.0", "0.15.2"].map((version) => ({ version, pieces: [] }));
    const names = (seen: string | undefined, now: string) => since(all, seen, now).map(({ version }) => version);
    expect(names("0.15.2", "0.16.1")).toEqual(["0.16.1", "0.16.0"]);
    expect(names("0.17.0", "0.17.0")).toEqual([]);
    expect(names(undefined, "0.16.1")).toEqual(["0.16.1"]);
    expect(names("0.16.1", "0.18.0")).toEqual(["0.17.0"]);
  });

  it("has every version in its order, each with something in it, in two languages and as short as a glance", () => {
    for (const [at, { version, pieces, also = [] }] of versions.entries()) {
      const next = versions[at + 1];
      if (next) expect(isNewer(version, next.version), `${version} before ${next.version}`).toBe(true);
      expect(pieces.length, version).toBeGreaterThan(0);
      expect(pieces.length, version).toBeLessThanOrEqual(6);
      for (const { title, text } of pieces) {
        for (const words of [...title, ...text]) expect(words.trim(), version).not.toBe("");
        expect(Math.max(...title.map((words) => words.length)), title[0]).toBeLessThanOrEqual(56);
        expect(Math.max(...text.map((words) => words.length)), title[0]).toBeLessThanOrEqual(230);
      }
      for (const [ru, en] of [...pieces.flatMap(({ title, text }) => [title, text]), ...also]) {
        expect(ru, version).toMatch(/[а-яё]/i);
        expect(en, version).not.toMatch(/[а-яё]/i);
      }
    }
  });

  it("leads nowhere that is not there", () => {
    const own = new Set(["/new", "/board", "/files", "/chronicle", "/sessions", ...places.map(({ section, line }) => `/settings/${section}${line ? `#${line}` : ""}`)]);
    const ways = versions.flatMap(({ pieces }) => pieces.flatMap(({ to }) => (to ? [to] : [])));
    expect(ways.filter((way) => !own.has(way))).toEqual([]);
  });
});
