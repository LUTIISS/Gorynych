import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { describe, expect, it } from "vitest";
import type { Language } from "@/lib/language";
import { idOf, places } from "@/settings/find";
import { wordsApart, writtenOut } from "../../words-apart.ts";
import { en } from "./en";
import { ru, type Words } from "./ru";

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

const src = fileURLToPath(new URL("..", import.meta.url));

/** What a script says in the built page, in either language. */
async function built(script: string) {
  const file = `${src}only-here.ts`;
  const { output } = (await build({
    configFile: false,
    logLevel: "silent",
    resolve: { alias: { "@": src } },
    plugins: [wordsApart(), { name: "only-here", resolveId: (id) => (id === file ? id : undefined), load: (id) => (id === file ? script : undefined) }],
    build: { write: false, minify: false, rolldownOptions: { input: file, preserveEntrySignatures: "strict", output: { format: "iife", name: "said" } } },
  })) as Rolldown.RolldownOutput;
  return (language: Language) => new Function("document", `${output[0].code}; return said;`)({ documentElement: { lang: language } });
}

describe("the words of the built page", () => {
  it("are those of the two files, although the build has taken them apart", async () => {
    const beside = Object.keys(ru).filter((name) => name !== "text").join(", ");
    const parts = Object.entries(ru.text).map(([part, lines]) => `${part}: { ${Object.keys(lines).map((line) => `${line}: text.${part}.${line}`).join(", ")} }`);
    const said = await built(`import { text, ${beside} } from "@/text"; export const words = { ${beside}, text: { ${parts.join(", ")} } };`);
    for (const [language, whole] of Object.entries({ ru: russian, en: english })) {
      const words = allOf(said(language as Language).words);
      expect([...words.keys()].toSorted()).toEqual([...whole.keys()].toSorted());
      for (const way of whole.keys()) expect(sentences(words, way), way).toEqual(sentences(whole, way));
    }
  });

  it("are still there in both languages for the search in the settings", async () => {
    const { allWords } = (await built('export { allWords } from "@/text/both";'))("ru") as { allWords: Record<Language, Pick<Words, "text">> };
    for (const [language, whole] of Object.entries({ ru, en })) {
      const of = ({ text }: Pick<Words, "text">) => places.map((place) => [place.name(text), place.says?.(text), place.find?.(text), text.setup.find[idOf(place)]]);
      expect(of(allWords[language as Language])).toEqual(of(whole));
    }
  });

  it("cannot be taken all at once, because then all of them would come with the first screen", async () => {
    await expect(built('import { text } from "@/text"; const { setup } = text; export const words = setup;')).rejects.toThrow(/Somebody takes all words of the page at once/);
  });
});

describe("a part of the words under a name of its own", () => {
  const inside = (body: string) => writtenOut(`const Say = ({ draft }) => { ${body} };`);

  it("is written out, so that only its lines come along that are said", () => {
    expect(inside("const words = text.setup; return [words.title, words.names[draft.name], { words: draft.words }];")).toBe(
      "const Say = ({ draft }) => {  return [text.setup.title, text.setup.names[draft.name], { words: draft.words }]; };",
    );
  });

  it("stays as it is where it is handed on, chosen from, or where a name stands for something else as well", () => {
    for (const body of [
      "const words = text.setup; return say(words);",
      "const words = text.setup; return words[draft.name];",
      "const words = text.setup; return { words };",
      "const words = text.setup; return draft.all.map((words) => words.length);",
      "const words = text.setup; return draft.all.map((text) => text.trim() || words.title);",
    ])
      expect(inside(body)).toBe(`const Say = ({ draft }) => { ${body} };`);
  });
});
