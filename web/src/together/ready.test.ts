import { expect, test } from "vitest";
import { en, ru } from "@/together/ready";

/** As the core takes them (crates/core/src/roles.rs), and short enough to be read before it is taken. */
const NAME = 24;
const WORDS = 520;

test("whoever changes the language finds the same parts, each with the same mode", () => {
  expect(en).toHaveLength(ru.length);
  expect(en.map(({ mode }) => mode)).toEqual(ru.map(({ mode }) => mode));
});

test.each([
  ["ru", ru],
  ["en", en],
] as const)("every part to take is short, has a name of its own and asks before it does harm (%s)", (_, all) => {
  expect(new Set(all.map(({ name }) => name)).size).toBe(all.length);
  for (const { name, words, mode } of all) {
    expect(name.length, name).toBeLessThanOrEqual(NAME);
    expect(words.length, name).toBeLessThanOrEqual(WORDS);
    expect(["plan", "ask", "edits", "auto"], name).toContain(mode);
    expect(words, name).not.toMatch(/[←-⇿\p{Extended_Pictographic}]/u);
  }
});
