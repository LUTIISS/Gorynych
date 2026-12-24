import { describe, expect, it } from "vitest";
import { compare, filesOf, type Hunk } from "./difference";

/** As it is seen, with the changed words in brackets. */
const shown = (hunk: Hunk) =>
  hunk.map(({ kind, text, marks = [] }) => {
    const sign = { same: " ", added: "+", removed: "-" }[kind];
    return sign + marks.toReversed().reduce((words, [from, to]) => `${words.slice(0, from)}[${words.slice(from, to)}]${words.slice(to)}`, text);
  });

const lines = (count: number) => Array.from({ length: count }, (_, place) => `строка ${place + 1}`);

describe("what git diff prints", () => {
  it("is taken apart into files, and each says whether it is new or gone", () => {
    const files = filesOf(
      [
        "diff --git a/SKILL.md b/SKILL.md",
        "--- a/SKILL.md",
        "+++ b/SKILL.md",
        "@@ -1,3 +1,3 @@",
        " # Тексты",
        "-Пиши коротко и ясно",
        "+Пиши коротко и понятно",
        "@@ -20,2 +20,3 @@",
        " конец",
        "+--- a/не заголовок",
        "\\ No newline at end of file",
        "diff --git a/more/notes.md b/more/notes.md",
        "--- a/more/notes.md",
        "+++ /dev/null",
        "@@ -1 +0,0 @@",
        "-Заметки",
        "diff --git a/run b/x.sh b/run b/x.sh",
        "--- /dev/null",
        "+++ b/run b/x.sh",
        "@@ -0,0 +1 @@",
        "+#!/bin/sh",
        "diff --git a/logo.png b/logo.png",
        "Binary files a/logo.png and b/logo.png differ",
        "diff --git a/old.png b/old.png",
        "Binary files a/old.png and /dev/null differ",
        "",
      ].join("\n"),
    );
    expect(files.map(({ path, state, isBinary }) => [path, state, isBinary])).toEqual([
      ["SKILL.md", undefined, false],
      ["more/notes.md", "gone", false],
      ["run b/x.sh", "new", false],
      ["logo.png", undefined, true],
      ["old.png", "gone", true],
    ]);
    expect(files[0]!.hunks.map(shown)).toEqual([
      [" # Тексты", "-Пиши коротко и [ясно]", "+Пиши коротко и [понятно]"],
      [" конец", "+--- a/не заголовок"],
    ]);
  });

  it("is nothing when nothing has changed", () => {
    expect(filesOf("")).toEqual([]);
  });
});

describe("two texts", () => {
  it("show what is not the same, with three lines around", () => {
    const old = lines(30);
    const now = old.with(9, "строка десять").toSpliced(20, 0, "новая");
    const hunks = compare(old.join("\n"), now.join("\n")).map(shown);
    expect(hunks).toEqual([
      [" строка 7", " строка 8", " строка 9", "-строка [10]", "+строка [десять]", " строка 11", " строка 12", " строка 13"],
      [" строка 18", " строка 19", " строка 20", "+новая", " строка 21", " строка 22", " строка 23"],
    ]);
  });

  it("join two places that are near each other, and do not run over the ends", () => {
    const old = lines(8);
    const now = old.with(0, "другое начало").with(6, "другой конец");
    expect(compare(old.join("\n"), now.join("\n"))).toHaveLength(1);
    expect(compare("а\nб", "а\nв").map(shown)).toEqual([[" а", "-б", "+в"]]);
    expect(compare("", "а").map(shown)).toEqual([["-", "+а"]]);
    expect(compare("а\nб\n", "а\nб\n")).toEqual([]);
  });

  it("find the lines that stayed, however many came between them", () => {
    const hunk = compare("а\nб\nв\nг", "а\nx\nб\ny\nг")[0]!;
    expect(hunk.filter(({ kind }) => kind === "same").map(({ text }) => text)).toEqual(["а", "б", "г"]);
  });

  it("are told apart also when they are too long to be compared line by line", () => {
    const far = (name: string) => Array.from({ length: 2500 }, (_, place) => `${name} ${place}`).join("\n");
    const started = performance.now();
    const [hunk] = compare(far("а"), far("б"));
    expect(hunk).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("a long line", () => {
  const long = "Используй этот скилл, когда просят проверить тексты: кнопки, ошибки, пустые состояния и подсказки";

  it("shows the words that have changed in it, not the whole of it", () => {
    const now = long.replace("ошибки", "сообщения об ошибках").replace("подсказки", "письма");
    expect(compare(long, now).map(shown)).toEqual([
      [
        "-Используй этот скилл, когда просят проверить тексты: кнопки, [ошибки], пустые состояния и [подсказки]",
        "+Используй этот скилл, когда просят проверить тексты: кнопки, [сообщения об ошибках], пустые состояния и [письма]",
      ],
    ]);
  });

  it("has one mark for words that have changed side by side, with the space between them", () => {
    const hunks = compare("Потом назови пять мест, где человек запнётся", "Потом назови три главных места, где человек запнётся");
    expect(hunks.map(shown)).toEqual([
      ["-Потом назови [пять мест], где человек запнётся", "+Потом назови [три главных места], где человек запнётся"],
    ]);
  });

  it("is simply another one when it has little in common with the one before", () => {
    const [hunk] = compare(long, "Открой каждый экран и сделай снимок");
    expect(hunk!.every(({ marks }) => marks === undefined)).toBe(true);
  });

  it("has marks for the lines that stand for each other, and the rest is new", () => {
    const [hunk] = compare("Пиши коротко\nконец", "Пиши очень коротко\nИ ясно, без канцелярита\nконец");
    expect(shown(hunk!)).toEqual(["-Пиши коротко", "+Пиши [очень ]коротко", "+И ясно, без канцелярита", " конец"]);
  });
});
