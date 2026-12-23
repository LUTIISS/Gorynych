import { describe, expect, it } from "vitest";
import { type Mark, marksOf, matches, piecesOf, withoutSigns } from "./words";

describe("looking for words", () => {
  it("does not tell large letters from small ones, nor «ё» from «е»", () => {
    expect(matches("Ёлка на САЙТЕ", "елка сайте")).toBe(true);
    expect(matches("елка", "ЁЛКА")).toBe(true);
  });

  it("wants every word, in any order", () => {
    expect(matches("Порядок лимитов в панели", "панели  порядок")).toBe(true);
    expect(matches("Порядок лимитов в панели", "порядок чатов")).toBe(false);
  });

  it("finds everything when there is nothing to look for", () => {
    expect(matches("Любое название", "  ")).toBe(true);
  });
});

describe("marking what was found", () => {
  const show = (text: string, words: string) =>
    piecesOf(text, marksOf(text, words))
      .map(({ text: piece, marked }) => (marked ? `[${piece}]` : piece))
      .join("");

  it("marks every place", () => {
    expect(show("Лимит и ещё лимиты", "лимит")).toBe("[Лимит] и ещё [лимит]ы");
    expect(show("Ёлка", "елк")).toBe("[Ёлк]а");
  });

  it("joins marks that touch or overlap", () => {
    expect(show("перепроверка", "пере провер ерепр")).toBe("[перепровер]ка");
  });

  it("leaves the text as it is when there is nothing to mark", () => {
    expect(show("Лимиты", "чаты")).toBe("Лимиты");
    expect(show("", "чаты")).toBe("");
    // The small form of this letter is longer, and all places after it would be wrong.
    expect(show("İstanbul план", "план")).toBe("İstanbul план");
  });

  it("puts up with marks that make no sense", () => {
    // Empty, past the end, and over what is marked already.
    expect(piecesOf("абвг", [[1, 1], [2, 3], [2, 9]])).toEqual([
      { text: "аб", marked: false },
      { text: "в", marked: true },
      { text: "г", marked: true },
    ]);
  });
});

describe("a piece of an answer as one plain line", () => {
  const show = (text: string, marks: Mark[]) => {
    const plain = withoutSigns(text, marks);
    return piecesOf(plain.text, plain.marks)
      .map((piece) => (piece.marked ? `[${piece.text}]` : piece.text))
      .join("");
  };

  it("loses the signs of Markdown, and the marks stay on their words", () => {
    const text = "## Итог Считает `byFullness`, это **важно** и ~~старо~~";
    const mark = (word: string): Mark => [text.indexOf(word), text.indexOf(word) + word.length];
    expect(show(text, [mark("byFullness"), mark("важно")])).toBe("Итог Считает [byFullness], это [важно] и старо");
    // The mark itself has a sign inside.
    expect(show("код **fo**und тут", [[4, 13]])).toBe("код [found] тут");
  });

  it("keeps signs that mean something else", () => {
    expect(show("2 * 3 = 6, цвет #1c1a19, C# и a_b", [])).toBe("2 * 3 = 6, цвет #1c1a19, C# и a_b");
  });
});
