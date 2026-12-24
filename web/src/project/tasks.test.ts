import { describe, expect, it } from "vitest";
import type { Task } from "@/api/types";
import { byWorth, stateOf, withoutTwins } from "./tasks";

const task = (number: number, more: Partial<Task> = {}): Task => ({
  kind: "pull",
  number,
  title: `Задача ${number}`,
  url: `https://github.com/example/site/pull/${number}`,
  repository: "example/site",
  labels: [],
  assignees: [],
  updatedAt: "2026-12-20T10:00:00Z",
  with: [],
  stands: [],
  trees: [],
  chats: [],
  notes: [],
  ...more,
});
const issue = (number: number, more: Partial<Task> = {}) => task(number, { kind: "issue", ...more });

describe("what a task wants", () => {
  it("is told by the checks before the review: nobody merges what does not work", () => {
    expect(stateOf(task(1, { checks: "bad", review: "APPROVED" }))).toBe("failing");
    expect(stateOf(task(1, { checks: "going", review: "APPROVED" }))).toBe("going");
    expect(stateOf(task(1, { checks: "good", review: "CHANGES_REQUESTED" }))).toBe("changes");
  });

  it("is ready when it was approved, or when nobody has to approve it and the checks are good", () => {
    expect(stateOf(task(1, { checks: "good", review: "APPROVED" }))).toBe("ready");
    expect(stateOf(task(1, { checks: "good" }))).toBe("ready");
    expect(stateOf(task(1, { checks: "good", review: "REVIEW_REQUIRED" }))).toBe("review");
    expect(stateOf(task(1))).toBe("open");
  });

  it("waits for the person before all others when their review is asked for", () => {
    expect(stateOf(task(1, { asked: true, checks: "bad" }))).toBe("asked");
    expect(byWorth([task(2, { checks: "bad" }), task(1, { asked: true })]).map(({ number }) => number)).toEqual([1, 2]);
  });

  it("is nothing yet while it is a draft, whatever the checks say", () => {
    expect(stateOf(task(1, { draft: true, checks: "bad" }))).toBe("draft");
  });

  it("tells an issue that is being worked on from one that nobody has touched", () => {
    expect(stateOf(issue(1))).toBe("idle");
    expect(stateOf(issue(1, { chats: ["c1"] }))).toBe("started");
    expect(stateOf(issue(1, { trees: ["/site-trees/a"] }))).toBe("started");
    expect(stateOf(issue(1, { with: [2] }))).toBe("started");
    // A note is only talk about it.
    expect(stateOf(issue(1, { notes: [{ path: "/a.md", name: "a" }] }))).toBe("idle");
  });
});

describe("the tasks that matter most", () => {
  it("come first: what is broken, what others want, what can be merged, and last what nobody has begun", () => {
    const list = [
      issue(1),
      task(2, { draft: true }),
      task(3, { checks: "good" }),
      task(4, { review: "CHANGES_REQUESTED" }),
      issue(5, { chats: ["c1"] }),
      task(6, { checks: "bad" }),
    ];
    expect(byWorth(list).map(({ number }) => number)).toEqual([6, 4, 3, 5, 2, 1]);
  });

  it("stand by their last change when they are of one kind", () => {
    const list = [issue(1, { updatedAt: "2026-12-01T00:00:00Z" }), issue(2, { updatedAt: "2026-12-22T00:00:00Z" })];
    expect(byWorth(list).map(({ number }) => number)).toEqual([2, 1]);
  });

  it("name one work once: an issue gives way to its pull request", () => {
    const list = [issue(18, { with: [31] }), task(31, { with: [18] }), issue(20, { with: [99] })];
    expect(withoutTwins(list).map(({ number }) => number)).toEqual([31, 20]);
  });
});
