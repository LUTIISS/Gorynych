import { describe, expect, it } from "vitest";
import type { History, HistoryStep, Task, Tree } from "@/api/types";
import { daysOf, isLoose, type Line, rowsOf, signsOf } from "./rows";

const commit = (hash: string, parents: string[], more: Partial<HistoryStep> = {}): HistoryStep => ({ hash, parents, subject: hash, who: "Anna", at: "2026-12-27T10:00:00Z", ...more });
const tree = (path: string, head: string, more: Partial<Tree> = {}): Tree => ({ path, head, main: false, changed: 0, subject: "", ...more });
const history = (commits: HistoryStep[], tip?: string): History => ({ commits, more: false, others: 0, tip, trunk: "main" });
const names = (lines: Line[]) => lines.map((line) => (isLoose(line) ? `(${line.tree.path})` : line.hash)).join(" ");

describe("the rows of a history", () => {
  it("have what is in no commit yet right above the commit that it goes on from", () => {
    const commits = [commit("f", ["a"]), commit("b", ["a"]), commit("a", [])];
    const [own, copy] = [tree("/site", "b", { changed: 3, main: true }), tree("/site-trees/f", "f", { changed: 1 })];
    const rows = rowsOf(history(commits, "b"), [copy, own, tree("/old", "a", { changed: 5, gone: true }), tree("/tidy", "a")], own);
    expect(names(rows.map(({ step }) => step))).toBe("(/site-trees/f) f (/site) b a");
    // Whoever goes on at the end of the main branch stands in its column, and the others beside it.
    expect(rows.map(({ column }) => column)).toEqual([1, 1, 0, 0, 0]);
  });

  it("put what somebody has begun in the middle of a branch beside it", () => {
    const own = tree("/site", "a", { changed: 2 });
    const rows = rowsOf(history([commit("b", ["a"]), commit("a", [])], "b"), [own], own);
    expect(names(rows.map(({ step }) => step))).toBe("b (/site) a");
    expect(rows.map(({ column }) => column)).toEqual([0, 1, 0]);
  });

  it("stand under the day on which they came, and one from a side branch does not begin a day anew", () => {
    const at = (day: number) => ({ at: `2026-12-${day}T10:00:00Z` });
    const steps = [commit("d", ["b"], at(27)), commit("c", ["a"], at(25)), commit("b", ["a"], at(27)), commit("a", [], at(25))];
    const own = tree("/site", "c", { changed: 1 });
    const days = daysOf(rowsOf(history(steps, "d"), [own], own), (one, other) => one.slice(0, 10) === other.slice(0, 10));
    expect(days.map(({ rows }) => names(rows.map(({ step }) => step)))).toEqual(["d", "(/site) c b a"]);
  });
});

describe("what leads to a commit", () => {
  const own = tree("/site", "a", { branch: "main", main: true });
  const pull = { kind: "pull", number: 31, branch: "limits" } as Task;
  const known = { trees: [own, tree("/site-trees/limits", "a", { branch: "limits" }), tree("/site-trees/try", "a")], pulls: [pull], own, trunk: "main" };
  const step = commit("a", [], {
    names: [
      { kind: "branch", name: "limits" },
      { kind: "branch", name: "quiet" },
      { kind: "branch", name: "main" },
      { kind: "remote", name: "origin/main" },
      { kind: "remote", name: "origin/theirs" },
      { kind: "remote", name: "studio/theirs" },
      { kind: "tag", name: "v1" },
    ],
  });

  it("stands beside it in the order in which one looks for it", () => {
    expect(signsOf(step, known).map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      "branch main",
      "branch limits",
      "branch quiet",
      "copy try",
      "remote theirs",
      "remote studio/theirs",
      "tag v1",
    ]);
  });

  it("says where a branch lies, whether the server has it, and what is asked with it", () => {
    const [main, limits, quiet] = signsOf(step, known);
    expect([main!.isThere, main!.tree?.path, main!.pull]).toEqual([true, "/site", undefined]);
    expect([limits!.isThere, limits!.tree?.path, limits!.pull?.number]).toEqual([false, "/site-trees/limits", 31]);
    expect(quiet!.tree).toBeUndefined();
  });
});
