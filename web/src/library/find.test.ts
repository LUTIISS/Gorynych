import { describe, expect, it } from "vitest";
import type { Kept, Provider } from "@/api/types";
import { findKept, programsOf, YOURS } from "./find";

const kept = (name: string, more: Partial<Kept> = {}): Kept => ({
  id: `yours:${name}`,
  name,
  description: "",
  places: [{ path: `/${name}`, programs: ["claude"], same: true }],
  apart: false,
  changedAt: "2026-12-01T10:00:00Z",
  versions: 1,
  files: 1,
  ...more,
});
const place = (programs: Provider[]) => ({ path: programs.join(), programs, same: true });

const skills = [
  kept("ux-copy", { description: "Тексты кнопок и ошибок", changedAt: "2026-12-20T10:00:00Z", apart: true }),
  kept("Ёлка", { description: "Нарядить", projectId: "site", places: [place(["codex", "antigravity"])] }),
  kept("copy-editing", { description: "Правка текста", changedAt: "2026-12-24T10:00:00Z" }),
  kept("старое", { gone: true, places: [] }),
  kept("abc", { description: "Проверить copy" }),
];
const names = (wanted: Parameters<typeof findKept>[1]) => findKept(skills, wanted).map(({ name }) => name);

describe("finding a skill", () => {
  it("has the names first, those that begin like that before the others, and then the descriptions", () => {
    expect(names({ words: "copy" })).toEqual(["copy-editing", "ux-copy", "abc"]);
    expect(names({ words: "/ux" })).toEqual(["ux-copy"]);
    expect(names({ words: "елка" })).toEqual(["Ёлка"]);
    expect(names({ words: "ошибок тексты" })).toEqual(["ux-copy"]);
    expect(names({ words: "ракета" })).toEqual([]);
  });

  it("goes by the name, or by the last change", () => {
    expect(names({})).toEqual(["Ёлка", "abc", "copy-editing", "ux-copy"]);
    expect(names({ order: "change" })).toEqual(["copy-editing", "ux-copy", "Ёлка", "abc"]);
  });

  it("is narrowed by the program, the project, and by what has gone apart", () => {
    expect(names({ program: "codex" })).toEqual(["Ёлка"]);
    expect(names({ of: "site" })).toEqual(["Ёлка"]);
    expect(names({ of: YOURS })).toEqual(["abc", "copy-editing", "ux-copy"]);
    expect(names({ kind: "apart" })).toEqual(["ux-copy"]);
  });

  it("shows what was deleted only when it is asked for", () => {
    expect(names({ words: "старое" })).toEqual([]);
    expect(names({ kind: "gone" })).toEqual(["старое"]);
  });

  it("knows who reads a skill, wherever it lies, in one order", () => {
    expect(programsOf(kept("a", { places: [place(["antigravity", "codex"]), place(["claude", "codex"])] }))).toEqual([
      "claude",
      "codex",
      "antigravity",
    ]);
  });
});
