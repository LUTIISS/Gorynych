import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatted } from "@/messages/written";
import { Written } from "@/task/written";
import { Markdown } from "@/thread/markdown";
import { legible } from "./legible";

const DEEP = { dashes: "- ".repeat(40_000), quotes: ">".repeat(40_000), numbers: "1. ".repeat(40_000), mixed: "> - ".repeat(20_000) };

describe("Markdown that goes deeper than anybody means it", () => {
  for (const [name, line] of Object.entries(DEEP)) {
    it(`holds the page for no longer than usual, and its words are there: ${name}`, () => {
      const source = `**Готово.**\n\n${line}слово\n\n- один\n- два`;
      const began = performance.now();
      const drawn = renderToString(createElement(Markdown, { source }));
      const inTask = renderToString(createElement(Written, { source, repository: "example/gorynych" }));
      expect(performance.now() - began, "it was many minutes, or the stack was over").toBeLessThan(3000);
      for (const html of [drawn, inTask, formatted(source)]) {
        expect(html).toContain("<strong>Готово.</strong>");
        expect(html).toContain("слово");
        expect(html).toMatch(/<li>\s*один/);
        expect(html).not.toContain("<blockquote>");
      }
    });
  }

  it("is left alone as long as somebody may mean it", () => {
    const usual = ["> > > ответ на ответ", "- - - - - - - - - -", `${"- ".repeat(60)}`, "1. раз\n   - два\n     > три", ">".repeat(120), "- a\n".repeat(500)];
    expect(usual.map(legible)).toEqual(usual);
  });
});
