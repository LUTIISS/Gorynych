import type { Element, Root } from "hast";
import { describe, expect, it } from "vitest";
import type { Paper } from "@/api/types";
import { MARK, markPapers, piecesOf } from "./said";

const paper = (said: string): Paper => ({ said, path: `/p/${said}`, name: said.split("/").at(-1)!, kind: "other" });
const shown = (text: string, ...said: string[]) =>
  piecesOf(text, said.map(paper)).map((piece) => (typeof piece === "string" ? piece : `[${piece.said}]`));

describe("files between words", () => {
  it("are found wherever they stand, and the words around them stay", () => {
    expect(shown("Правил a.md и docs/b.md.", "a.md", "docs/b.md")).toEqual(["Правил ", "[a.md]", " и ", "[docs/b.md]", "."]);
    expect(shown("a.md, a.md", "a.md")).toEqual(["[a.md]", ", ", "[a.md]"]);
    expect(shown("ничего", "a.md")).toEqual(["ничего"]);
    expect(shown("", "a.md")).toEqual([]);
  });

  it("are not a part of a longer name", () => {
    expect(shown("data.md, a.md.bak, x/a.md, a.mdx и a.md", "a.md")).toEqual(["data.md, a.md.bak, x/a.md, a.mdx и ", "[a.md]"]);
    expect(shown("src/app.ts:42 и src/app.ts", "src/app.ts", "src/app.ts:42")).toEqual(["[src/app.ts:42]", " и ", "[src/app.ts]"]);
  });
});

const tree = (children: Root["children"]): Root => ({ type: "root", children });
const element = (tagName: string, properties: Record<string, string>, text: string): Element => ({
  type: "element",
  tagName,
  properties,
  children: [{ type: "text", value: text }],
});

describe("files in an answer", () => {
  const papers = [paper("/Users/me/Мой отчёт.pdf"), paper("src/app.ts"), paper("file:///Users/me/a%20b.png")];
  const marks = (root: Root) => {
    markPapers(papers)()(root);
    return JSON.stringify(root).match(new RegExp(`"${MARK}":\\d`, "g"))?.map((mark) => Number(mark.at(-1)));
  };

  it("are known in backticks, behind links and in pictures", () => {
    expect(marks(tree([element("p", {}, "см. src/app.ts")]))).toEqual([1]);
    expect(marks(tree([{ ...element("p", {}, ""), children: [element("code", {}, " src/app.ts ")] }]))).toEqual([1]);
    // As the reader of Markdown writes an address.
    const address = encodeURI("/Users/me/Мой отчёт.pdf");
    const link = tree([element("a", { href: address }, "Отчёт")]);
    expect(marks(link)).toEqual([0]);
    expect(JSON.stringify(link)).toContain("Отчёт");
    expect(marks(tree([element("img", { src: "file:///Users/me/a%20b.png" }, "")]))).toEqual([2]);
  });

  it("stay as they are in a block of code, and in code that only has one in it", () => {
    const block = tree([{ ...element("pre", {}, ""), children: [element("code", {}, "src/app.ts")] }]);
    expect(marks(block)).toBeUndefined();
    expect(marks(tree([element("code", {}, "cat src/app.ts")]))).toBeUndefined();
  });
});
