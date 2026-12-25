import { describe, expect, it } from "vitest";
import { foldOf } from "./fold";

const log = (lines: number) => Array.from({ length: lines }, (_, at) => `line ${at + 1}`);

describe("a message of one's own", () => {
  it("is seen as a whole while it is not long, however it was broken into lines", () => {
    expect(foldOf("What is wrong here?")).toBeUndefined();
    expect(foldOf(log(16).join("\n"))).toBeUndefined();
    // What stands empty at its end is nothing to unfold.
    expect(foldOf(`${log(16).join("\n")}\n\n\n`)).toBeUndefined();
    expect(foldOf("word ".repeat(250))).toBeUndefined();
  });

  it("shows its first lines and the question under a long log", () => {
    const folded = foldOf([...log(140), "", "What is wrong here?", "It was fine yesterday."].join("\n"));
    expect(folded).toEqual({ first: log(6).join("\n"), last: "What is wrong here?\nIt was fine yesterday.", lines: 143 });
  });

  it("shows no more of a last paragraph than there is room for", () => {
    expect(foldOf(log(40).join("\n"))?.last).toBe("line 38\nline 39\nline 40");
    const [short, long] = ["Look at this.", "long ".repeat(20).trim()];
    expect(foldOf([...log(40), "", short, long, long].join("\n"))?.last).toBe(long);
  });

  it("counts lines that are broken on the screen", () => {
    const wide = "x".repeat(300);
    const folded = foldOf(Array(10).fill(wide).join("\n"));
    expect(folded?.first).toBe(wide);
    expect(folded?.lines).toBe(10);
  });

  it("cuts a single endless line between two words, or anywhere when it has none", () => {
    const words = foldOf(`begin ${"word ".repeat(400)}end`)!;
    expect(words.first).toMatch(/^begin word .* word…$/);
    expect(words.last).toMatch(/^…word .* word end$/);
    expect(words.first.length).toBeLessThanOrEqual(481);
    expect(words.last.length).toBeLessThanOrEqual(241);
    expect(words.lines).toBe(1);

    const wall = foldOf("x".repeat(2000))!;
    expect([wall.first.length, wall.last.length]).toEqual([481, 241]);
  });
});
