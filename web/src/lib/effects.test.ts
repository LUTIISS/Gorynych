import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const src = new URL("../", import.meta.url);

/** React calls what an effect gives back when the effect ends. TypeScript takes a scroll for nothing, and newer browsers give a promise. */
it("no effect gives back what a scroll returns, or the page breaks when somebody leaves it", () => {
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((path) => /(?<!\.test)\.tsx?$/.test(path));
  expect(files.length).toBeGreaterThan(300);
  const wrong = files.filter((path) => /use(?:Layout)?Effect\(\s*\(\) =>\s*(?!\s*(?:\{|void\b))[^;{]*\.scroll\w*\(/.test(readFileSync(new URL(path, src), "utf8")));
  expect(wrong).toEqual([]);
});
