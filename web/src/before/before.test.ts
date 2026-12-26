import { describe, expect, it } from "vitest";
import type { FileBefore, FilesBefore } from "@/api/types";
import { ALL, type Choice, chosenOf, chosenToo, fateOf, groupsOf, NONE, nothingLeft, wholeOf, wishOf } from "./before";
import { sumUp } from "./undo";

const file = (name: string, more: Partial<FileBefore> = {}): FileBefore => {
  const ours = !more.by && !more.but;
  return { name, path: `/p/${name}`, kind: "code", how: "back", version: `v ${name}`, ours, ...more };
};
const you = [{ who: "you" as const }];
const list = (...files: FileBefore[]): FilesBefore => ({ files });
const names = (from: FilesBefore, choice: Choice) => chosenOf(from, choice).map(({ name }) => name);
const nameOf = (id: string) => (id === "b" ? "Codex" : "?");

describe("which files go back", () => {
  const all = list(file("a.ts"), file("b.ts"), file("shared.ts", { by: you }), file("film.mp4", { but: "large" }));

  it("is none before the person has said so, and then all that nobody else has touched", () => {
    expect([names(all, NONE), wishOf(all, NONE), wholeOf(all, NONE)]).toEqual([[], undefined, false]);
    expect(names(all, ALL)).toEqual(["a.ts", "b.ts"]);
    const files = [
      { name: "a.ts", version: "v a.ts" },
      { name: "b.ts", version: "v b.ts" },
    ];
    expect([wishOf(all, ALL), wholeOf(all, ALL)]).toEqual([{ files, rest: true }, true]);
    expect(wishOf(undefined, ALL), "the list has not come yet").toBeUndefined();
  });

  it("is decided for each of them, and what comes later goes along only while nothing was left out", () => {
    const without = chosenToo(ALL, all.files[0]!, false);
    expect([names(all, without), wishOf(all, without)?.rest, wholeOf(all, without)]).toEqual([["b.ts"], false, "mixed"]);
    const later = list(...all.files, file("later.ts"));
    expect(names(later, ALL)).toContain("later.ts");
    const shared = chosenToo(ALL, all.files[2]!, true);
    expect([names(all, shared), wishOf(all, shared)?.rest]).toEqual([["a.ts", "b.ts", "shared.ts"], true]);
    const only = chosenToo(NONE, all.files[2]!, true);
    expect([names(later, only), wishOf(later, only)?.rest]).toEqual([["shared.ts"], false]);
  });

  it("never holds one that cannot, whatever was said about it", () => {
    expect(names(all, chosenToo(ALL, all.files[3]!, true))).not.toContain("film.mp4");
    // Somebody has touched it meanwhile, and the person had wanted only the others.
    const touched = list(file("a.ts", { by: you }), file("b.ts"));
    expect(names(touched, ALL)).toEqual(["b.ts"]);
  });

  it("does not take the name of a file for something of the language", () => {
    const odd = list(file("constructor", { by: you }), file("__proto__", { by: you }), file("toString"));
    expect(names(odd, ALL)).toEqual(["toString"]);
    expect(names(odd, chosenToo(NONE, odd.files[1]!, true))).toEqual(["__proto__"]);
  });
});

it("a file says what becomes of it, and who else has had it in hand", () => {
  const { own, others, closed } = groupsOf(list(file("a.ts"), file("s.ts", { by: you }), file("f.mp4", { but: "large" })));
  expect([own, others, closed].map((group) => group.map(({ name }) => name))).toEqual([["a.ts"], ["s.ts"], ["f.mp4"]]);
  expect(fateOf(file("a.ts"), nameOf), "that it is as it was says the heading").toBeUndefined();
  expect(fateOf(file("a.ts", { how: "goes" }), nameOf)).toBe("новый, исчезнет");
  expect(fateOf(file("a.ts", { byCommand: true }), nameOf)).toBe("менялся во время команды");
  expect(fateOf(file("a.ts", { how: "returns", byCommand: true }), nameOf)).toBe("появится снова, менялся во время команды");
  expect(fateOf(file("a.ts", { but: "link" }), nameOf)).toBe("это ссылка");
  const lost = [{ who: "chat" as const, chatId: "", title: "" }];
  expect(fateOf(file("a.ts", { by: lost, how: "goes" }), nameOf)).toBe("Ещё меняли: удалённый чат. Исчезнет целиком.");
  const hands = [{ who: "member" as const, memberId: "b" }, { who: "member" as const, memberId: "b" }, { who: "chat" as const, chatId: "x", title: "Рядом" }];
  expect(fateOf(file("a.ts", { by: hands, how: "lines" }), nameOf)).toBe(
    "Ещё меняли: Codex и чат «Рядом». Уйдут только правки этих ответов, остальное сохранится.",
  );
});

it("where nothing is left of the answers nobody hears that all is as it was when others have been there", () => {
  expect(nothingLeft(list())).toBe("Файлы такие же, как были до этого сообщения.");
  expect(nothingLeft({ files: [], others: 2 })).toBe(
    "Возвращать нечего: от этих ответов в файлах ничего не осталось. 2 файла изменились без их участия и останутся как есть.",
  );
});

it("what has come of it is one sentence, or two when something has stayed", () => {
  expect(sumUp(1, 0)).toBe("1 файл вернулся к прежнему виду");
  expect(sumUp(4, 2)).toBe("4 файла вернулись к прежнему виду. Не получилось вернуть 2 файла");
  expect(sumUp(0, 1)).toBe("Не получилось вернуть 1 файл");
  expect(sumUp(5, 0, true)).toBe("Возврат отменён: 5 файлов снова как перед ним");
});
