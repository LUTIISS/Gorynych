import { describe, expect, it } from "vitest";
import { type Commit, layOut, pathOf, railsOf, type Row, TRUNK, widthOf } from "./graph";

const step = (hash: string, ...parents: string[]): Commit => ({ hash, parents });
const drawn = ({ step, column, threads }: Row<Commit>) =>
  `${step.hash}@${column} ${threads.map(({ from, to, kind }) => `${kind} ${from}>${to}`).join(", ")}`.trim();
const columns = (rows: Row<Commit>[]) => rows.map(({ step, column }) => `${step.hash}${column}`).join(" ");

describe("the graph of a history", () => {
  it("is one straight line where everybody works one after another", () => {
    const rows = layOut([step("c", "b"), step("b", "a"), step("a")], "c");
    expect(rows.map(drawn)).toEqual(["c@0 out 0>0", "b@0 in 0>0, out 0>0", "a@0 in 0>0"]);
    expect(widthOf(rows)).toBe(1);
  });

  it("has a branch beside the line that it left, up to where it came back", () => {
    // m is the merge of f into the main branch.
    const rows = layOut([step("m", "b", "f"), step("b", "a"), step("f", "a"), step("a")], "m");
    expect(rows.map(drawn)).toEqual([
      "m@0 out 0>0, out 0>1",
      "b@0 in 0>0, past 1>1, out 0>0",
      "f@1 past 0>0, in 1>1, out 1>0",
      "a@0 in 0>0",
    ]);
    expect(rows.map(({ color }) => color === TRUNK)).toEqual([true, true, false, true]);
    expect(widthOf(rows)).toBe(2);
  });

  it("keeps the main branch at the left, also when somebody else was here last", () => {
    // x and y go on from places in the main branch, and are newer than its end.
    const rows = layOut([step("x", "b"), step("y", "c"), step("c", "b"), step("b", "a"), step("a")], "c");
    expect(columns(rows)).toBe("x1 y2 c0 b0 a0");
    // The line of x does not run through c, which it has nothing to do with.
    expect(rows.map(drawn).slice(0, 4)).toEqual([
      "x@1 out 1>1",
      "y@2 past 1>1, out 2>0",
      "c@0 in 0>0, past 1>1, out 0>0",
      "b@0 in 0>0, in 1>0, out 0>0",
    ]);
    expect(rows.every(({ step, color }) => (color === TRUNK) === ["a", "b", "c"].includes(step.hash))).toBe(true);
  });

  it("gives a column that has ended to the next line, so that it does not walk off to the right", () => {
    const rows = layOut(
      [step("m2", "m1", "g"), step("g", "m1"), step("m1", "a", "f"), step("f", "a"), step("a")],
      "m2",
    );
    expect(columns(rows)).toBe("m20 g1 m10 f1 a0");
    expect(widthOf(rows)).toBe(2);
  });

  it("does not end in the middle when the oldest ones are not there yet", () => {
    const rows = layOut([step("c", "b"), step("b", "far away")], "c");
    expect(drawn(rows[1]!)).toBe("b@0 in 0>0, out 0>0");
    expect(railsOf(rows[1]!)).toEqual([{ column: 0, color: TRUNK }]);
  });

  it("is drawn without a main branch as well", () => {
    const rows = layOut([step("b", "a"), step("a")]);
    expect(columns(rows)).toBe("b0 a0");
  });

  it("goes on below a row in each column once", () => {
    const [merge] = layOut([step("m", "b", "f"), step("b"), step("f")], "m");
    expect(railsOf(merge!).map(({ column }) => column)).toEqual([0, 1]);
  });

  it("draws a thread from edge to edge and a half one to the dot", () => {
    const x = (column: number) => 10 + column * 14;
    expect(pathOf({ from: 1, to: 1, kind: "past", color: 0 }, 40, x)).toBe("M24 0V40");
    expect(pathOf({ from: 0, to: 0, kind: "in", color: 0 }, 40, x)).toBe("M10 0V20");
    expect(pathOf({ from: 0, to: 1, kind: "out", color: 0 }, 40, x)).toBe("M10 20C10 30 24 30 24 40");
  });
});
