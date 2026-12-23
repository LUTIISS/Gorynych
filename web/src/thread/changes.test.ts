import { describe, expect, it } from "vitest";
import { linesOfChange } from "./changes";

const marks = (source: string) => linesOfChange(source)?.map(({ change }) => change?.[0] ?? " ").join("");

describe("showing a change of a file", () => {
  it("marks lines of a unified diff, but not the names of the files", () => {
    expect(marks("--- a/x.ts\n+++ b/x.ts\n@@ -1,2 +1,2 @@\n same\n-old\n+new")).toBe("    ra");
  });

  it("marks what an agent asks to replace", () => {
    expect(marks("src/app.tsx\n\n- const a = 1;\n- \n+ const a = 2;")).toBe("  rra");
  });

  it("leaves commands, lists and other text alone", () => {
    expect(linesOfChange("pnpm add sharp")).toBeUndefined();
    expect(linesOfChange("План\n\n- раз\n- два\nи ещё")).toBeUndefined();
    expect(linesOfChange("git log --oneline\n\nпосмотреть историю")).toBeUndefined();
    expect(linesOfChange("")).toBeUndefined();
  });
});
