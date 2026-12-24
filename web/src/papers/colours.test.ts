import { describe, expect, it } from "vitest";
import { languageOf, linesOf } from "./colours";

const piece = (name: string, value: string, className = `hljs-${name}`) =>
  ({ type: "element", tagName: "span", properties: { className: [className] }, children: [{ type: "text", value }] }) as const;

describe("a program in colours", () => {
  it("comes line by line, and what goes over several lines keeps its colour in each", () => {
    const lines = linesOf([
      piece("keyword", "const"),
      { type: "text", value: " a = 1;\n\n" },
      piece("comment", "/* one\n two */"),
      { type: "text", value: "\n" },
    ] as Parameters<typeof linesOf>[0]);
    expect(lines).toEqual([[["word", "const"], " a = 1;"], [], [["note", "/* one"]], [["note", " two */"]], []]);
  });

  it("is known by the name of its file", () => {
    expect(["app.tsx", "Cargo.toml", "Dockerfile", "a.b.PY", "Makefile"].map(languageOf)).toEqual([
      "typescript",
      "ini",
      "dockerfile",
      "python",
      "makefile",
    ]);
    expect([".gitignore", "notes.xyz", "без конца"].map(languageOf)).toEqual([undefined, undefined, undefined]);
  });
});
