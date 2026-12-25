import { describe, expect, it } from "vitest";
import type { Deed } from "@/api/types";
import { backOf, broken } from "./back";
import { type DeedId, deedIds, isDeed } from "./deeds";
import { type KnownDeed, newOf, readHow, readNames, shelvesOf } from "./known";
import { sideInWords, tell } from "./words";

const at = "2026-12-03T10:00:00Z";
const bun: Pick<Deed, "at" | "who"> = { at, who: ["codex", "claude", "antigravity"] };

describe("what a deed says", () => {
  it("follows those who have really done it", () => {
    expect(tell("bun", bun).word).toBe("«Я от Codex ушёл, я от Claude ушёл, к Antigravity пришёл»");
    expect(tell("check", { at, who: ["codex", "claude"] }).fact.join(" ")).toBe("Codex нашёл ошибку у Claude.");
    expect(tell("check", { at, who: ["claude", "claude"] }).fact.join(" ")).toBe("Один нашёл ошибку у другого.");
    expect(tell("three", { at, who: ["claude", "codex"] }).line).toContain("двое");
    expect(tell("three", { at, who: ["claude", "codex"] }).fact.join(" ")).toBe("Первый вопрос сразу двоим.");
    expect(tell("three", { at, who: ["claude", "codex", "antigravity"] }).line).toContain("все трое");
  });

  it("says on the back when it was and where, and before it has happened neither", () => {
    expect(sideInWords(tell("bun", bun, "Письмо"), 1)).toBe(
      "На обороте: 3 декабря 2026. Двое не поймали ошибку, третий поймал. «Я от Codex ушёл, я от Claude ушёл, к Antigravity пришёл» Чат «Письмо»",
    );
    expect(tell("bun", bun).chat).toBeUndefined();
    expect(tell("wolf")).toMatchObject({ when: "Ещё впереди", word: "Место для даты" });
    expect(tell("wolf").chat).toBeUndefined();
  });
});

describe("what is pressed into the back", () => {
  const measure = (letters: string, size: number) => [...letters].length * size * 0.52;
  const press = (chat: string) => backOf(tell("bun", bun, chat), measure, (size, weight) => `${weight} ${size}px x`);
  const lettersOf = (back: ReturnType<typeof press>) => back.flatMap((one) => ("letters" in one ? [one] : []));

  it("stays inside of the ring, however long the name of the chat is", () => {
    for (const chat of ["Письмо", "Письмо о заказе приходит дважды", "и ".repeat(300), "Очень".repeat(40)]) {
      const all = lettersOf(press(chat));
      expect(all.length).toBeGreaterThan(40);
      for (const { matrix, letters } of all) expect(Math.hypot(matrix[4], matrix[5]), `${letters} in ${chat.slice(0, 20)}`).toBeLessThan(417);
    }
  });

  it("is the same every time, and hardly a letter stands quite straight", () => {
    expect(press("Чат")).toEqual(press("Чат"));
    expect(new Set(lettersOf(press("Чат")).map(({ matrix }) => matrix[1])).size).toBeGreaterThan(20);
  });

  it("takes letters that flow into each other as a whole, and leaves out what has a colour of its own", () => {
    const words = lettersOf(press("مرحبا \u{1f41f} يا")).map(({ letters }) => letters);
    expect(words.some((one) => one.includes("مرحبا"))).toBe(true);
    expect(words.join("")).not.toContain("\u{1f41f}");
  });

  it("breaks a row where it is about as wide as the next one, and never in a word", () => {
    const wide = (line: string) => line.length * 10;
    expect(broken("Обложка для главной", 200, 2, wide)).toEqual(["Обложка для главной"]);
    expect(broken("Главная грузится 4 секунды", 200, 2, wide)).toEqual(["Главная грузится", "4 секунды"]);
    expect(broken("а".repeat(60), 200, 2, wide)).toEqual([`${"а".repeat(26)}…`]);
  });
});

describe("the shelves of the chronicle", () => {
  const deed = (id: DeedId): KnownDeed => ({ id, at, chatId: "a" });

  it("hold every deed once: done, in the oven, or in a box", () => {
    const allButTheWeek = deedIds.filter((id) => id !== "wolf");
    for (const done of [[], ["three"], ["three", "check", "night", "thirty"], allButTheWeek, [...deedIds]] as DeedId[][]) {
      const { baking, riddle, boxes } = shelvesOf({ done: done.map(deed), near: done.includes("thirty") ? [] : [{ id: "thirty", have: 21, of: 33 }] });
      const all = [...done, ...baking.map(({ id }) => id), ...(riddle ? [riddle] : []), ...boxes];
      expect(all.toSorted(), `${done}`).toEqual([...deedIds].toSorted());
      // Whoever is told to rest for a week does it for the gingerbread, and that is no rest.
      expect(riddle).not.toBe("wolf");
    }
  });

  it("tell of each only once, also when nobody has told anything yet", () => {
    const done = [deed("bun"), deed("three")];
    expect(newOf(done, undefined).map(({ id }) => id)).toEqual(["bun", "three"]);
    expect(newOf(done, ["three"]).map(({ id }) => id)).toEqual(["bun"]);
    expect([readNames(undefined), readNames(null), readNames(["a"]), readNames("rubbish")]).toEqual([undefined, undefined, ["a"], []]);
    expect([readHow("off"), readHow("all"), readHow(undefined), readHow(7)]).toEqual(["off", "all", "on", "on"]);
  });

  it("leave out what only a newer version knows", () => {
    expect([isDeed("fish"), isDeed("dragon"), isDeed("toString")]).toEqual([true, false, false]);
  });
});
