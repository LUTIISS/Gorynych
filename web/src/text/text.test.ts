import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ru } from "./ru";

type Said = string | ((...values: unknown[]) => string);

/** Every word by its way: "text.search.found". */
function allOf(words: object, way = ""): Map<string, Said> {
  return new Map(
    Object.entries(words).flatMap(([name, one]): [string, Said][] => {
      const here = way ? `${way}.${name}` : name;
      return typeof one === "object" ? [...allOf(one, here)] : [[here, one as Said]];
    }),
  );
}

const russian = allOf(ru);
const english = allOf(en);

const NUMBERS = [0, 1, 2, 5, 21, 99];
const NAMES = [["Claude"], ["Claude", "Codex"], ["Claude", "Codex", "Antigravity"]];
const NAME = ["safari.pdf"];
/** What a place in a sentence may be for. A number does as a name too, and as a yes or a no. */
const kinds: unknown[][] = [NUMBERS, NAMES, NAME];

/** Nothing is left of a value that did not fit. */
const isWhole = (said: unknown) => typeof said === "string" && !/undefined|NaN|\[object|Claude,Codex|C, l/.test(said);

function fits(word: (...values: unknown[]) => string, values: unknown[]): boolean {
  try {
    return isWhole(word(...values));
  } catch {
    return false;
  }
}

/** Likely values for every place: one after another goes through all of its own, while the others stand still. */
function valuesFor(way: string): unknown[][] {
  const word = russian.get(way) as (...values: unknown[]) => string;
  let ways: unknown[][][] = [[]];
  for (let place = 0; place < word.length; place += 1) ways = ways.flatMap((before) => kinds.map((kind) => [...before, kind]));
  const kind = ways.find((kinds) => fits(word, kinds.map((values) => values[1] ?? values[0])));
  if (!kind) throw new Error(`nothing fits into ${way}`);
  const usual = kind.map((values) => values[1] ?? values[0]);
  return [usual, ...kind.flatMap((values, place) => values.map((value) => usual.with(place, value)))];
}

/** Everything that this word can say, with what was put into it. */
function sentences(words: Map<string, Said>, way: string): { said: string; values: unknown[] }[] {
  const word = words.get(way)!;
  if (typeof word === "string") return [{ said: word, values: [] }];
  return valuesFor(way).map((values) => ({ said: word(...values), values }));
}

const wrong = (words: Map<string, Said>, isWrong: (said: string, values: unknown[]) => boolean) =>
  [...words.keys()].flatMap((way) =>
    sentences(words, way)
      .filter(({ said, values }) => isWrong(said, values))
      .map(({ said }) => `${way}: ${said}`),
  );

/** Names and numbers as they stand in a sentence, however it begins. */
const has = (said: string, value: unknown) =>
  typeof value === "number"
    ? new RegExp(`(?<!\\d)${value}(?!\\d)`).test(said)
    : said.toLowerCase().includes(String(value).toLowerCase());

describe("the words of the page", () => {
  it("are all there in both languages, and none of them is empty or broken", () => {
    expect([...english.keys()]).toEqual([...russian.keys()]);
    expect(russian.size).toBeGreaterThan(1000);
    for (const words of [russian, english]) expect(wrong(words, (said) => !isWhole(said) || said.trim() !== said || said === "")).toEqual([]);
  });

  it("have the same names and numbers in them, whatever the language", () => {
    const missing = [...russian.keys()].flatMap((way) => {
      const said = sentences(english, way);
      return sentences(russian, way).flatMap(({ said: words, values }, place) => {
        const all = values.flatMap((value) => value as string | number | string[]);
        const lost = all.filter((value) => has(words, value) !== has(said[place]!.said, value));
        return lost.length > 0 ? [`${way}: ${words} | ${said[place]!.said}`] : [];
      });
    });
    expect(missing).toEqual([]);
  });

  it("have nothing Russian left in English, but for the name of the language itself", () => {
    const names = ["text.setup.languages.ru: Русский"];
    expect(wrong(english, (said) => /[Ѐ-ӿ]/.test(said))).toEqual(names);
  });

  it("have no Latin letter in a Russian word that only looks like a Russian one", () => {
    const isMixed = /[Ѐ-ӿ][a-z]|[a-z][Ѐ-ӿ]/i;
    // "c", "o" and "y" are words of their own in Russian, and nobody sees the difference but a search.
    const isAlike = /(^|\s)[aceopxykABCEHKMOPTX]{1,2}(?=[\s.,:;]|$)/;
    expect(wrong(russian, (said) => isMixed.test(said) || isAlike.test(said))).toEqual([]);
  });

  it("are calm in both languages, and quoted as each of them does it", () => {
    for (const words of [russian, english]) expect(wrong(words, (said) => /[!←-⇿\u{1f300}-\u{1faff}]/u.test(said))).toEqual([]);
    expect(wrong(english, (said) => /[«»„"']|\b(please|successfully|oops)\b/i.test(said))).toEqual([]);
    expect(wrong(russian, (said) => /[“”"](?!»)/.test(said) && !/„[^“]*“/.test(said))).toEqual([]);
  });
});

describe("a number in a sentence", () => {
  it("has the form that goes with it", () => {
    expect([1, 2, 5, 21].map(ru.text.projects.chats)).toEqual(["1 чат", "2 чата", "5 чатов", "21 чат"]);
    expect([0, 1, 2, 21].map(en.text.projects.chats)).toEqual(["0 chats", "1 chat", "2 chats", "21 chats"]);
    expect(en.text.search.found(1)).toBe("1 match");
    expect(en.text.search.found(3)).toBe("3 matches");
  });

  it("does not leave the verb behind", () => {
    expect(en.text.chats.working(["Claude"])).toBe("Claude is working");
    expect(en.text.chats.working(["Claude", "Codex"])).toBe("Claude and Codex are working");
    expect(en.text.chats.working(["Claude", "Codex", "Antigravity"])).toBe("Claude, Codex and Antigravity are working");
  });
});
