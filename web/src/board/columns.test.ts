import { describe, expect, it } from "vitest";
import type { Chat, Member, Task } from "@/api/types";
import { aboutOf, canMove, cardsOf, columnOf, type Stage, stageOf, stageWords, untaken, withoutChat } from "./columns";

const member = (id: string, more: Partial<Member> = {}): Member => ({
  id,
  chatId: "c",
  accountId: `claude/${id}`,
  provider: "claude",
  accountName: id,
  mode: "auto",
  state: "idle",
  queued: 0,
  ...more,
});

const T = "2026-12-24T09:00:00.000Z";
const later = "2026-12-24T10:00:00.000Z";

const chat = (more: Partial<Chat> = {}): Chat => ({
  id: "c",
  rev: 1,
  projectId: "site",
  title: "Чат",
  createdAt: T,
  updatedAt: T,
  archived: false,
  unread: false,
  outcome: "done",
  members: [member("a")],
  ...more,
});
const putInto = (stage: Stage, of: Chat, at = new Date(later)): Chat => ({ ...of, stage: stageWords(stage, of, at) });

const issue = (number: number, more: Partial<Task> = {}): Task => ({
  kind: "issue",
  number,
  title: `Задача ${number}`,
  url: `https://github.com/example/site/issues/${number}`,
  repository: "example/site",
  projectId: "site",
  labels: [],
  assignees: [],
  updatedAt: T,
  with: [],
  stands: [],
  trees: [],
  chats: [],
  notes: [],
  ...more,
});

describe("the column of a chat", () => {
  it("is found by what goes on in it", () => {
    expect(columnOf(chat({ members: [member("a", { state: "working" })] }))).toBe("work");
    expect(columnOf(chat({ members: [member("a", { queued: 1 })] }))).toBe("work");
    expect(columnOf(chat({ members: [member("a", { state: "working" }), member("b", { state: "waiting" })] }))).toBe("needs");
  });

  it("is the one to look at when an answer has ended and nobody has seen it, or when somebody checks it", () => {
    expect(columnOf(chat({ unread: true }))).toBe("review");
    expect(columnOf(chat({ unread: true, outcome: "failed" }))).toBe("review");
    const checked = chat({ members: [member("a"), member("b", { state: "working" })], check: { by: "b", rounds: 2 } });
    expect(columnOf(checked)).toBe("review");
    // The author is at it again.
    expect(columnOf({ ...checked, members: [member("a", { state: "working" }), member("b")] })).toBe("work");
  });

  it("is over when it has ended well and was seen, and otherwise still to be done", () => {
    expect(columnOf(chat())).toBe("done");
    expect(columnOf(chat({ outcome: "failed" }))).toBe("queue");
    expect(columnOf(chat({ outcome: "stopped" }))).toBe("queue");
    expect(columnOf(chat({ outcome: undefined }))).toBe("queue");
  });
});

describe("a chat that the person has put somewhere", () => {
  it("stays there, also when it has something new to look at", () => {
    expect(columnOf(putInto("queue", chat()))).toBe("queue");
    expect(columnOf(putInto("done", chat({ unread: true, outcome: "failed" })))).toBe("done");
  });

  it("goes its own way again as soon as something happens in it, even with no page open", () => {
    const over = putInto("done", chat());
    expect(columnOf({ ...over, members: [member("a", { state: "working" })] })).toBe("work");
    const answered = { ...over, updatedAt: "2026-12-24T10:00:05.000Z", unread: true };
    expect(stageOf(answered)).toBeUndefined();
    expect(columnOf(answered)).toBe("review");
  });

  it("stays there although the clock of this device is behind the one of the Mac", () => {
    const one = chat({ updatedAt: later });
    expect(columnOf(putInto("queue", one, new Date(T)))).toBe("queue");
  });

  it("is kept in words that the core takes", () => {
    expect(stageWords("queue", chat(), new Date(later)).length).toBeLessThanOrEqual(40);
  });

  it("is not lost to words of another version", () => {
    for (const stage of ["later", "done", "done soon", "queue "]) expect(columnOf(chat({ stage }))).toBe("done");
  });

  it("can only be moved while nobody is at it", () => {
    expect(canMove(chat())).toBe(true);
    expect(canMove(chat({ members: [member("a", { state: "waiting" })] }))).toBe(false);
    expect(canMove(chat({ members: [member("a", { state: "starting" })] }))).toBe(false);
  });
});

describe("the cards of the board", () => {
  const idsIn = (chats: Chat[], filters = {}) =>
    Object.fromEntries(Object.entries(cardsOf(chats, [], filters).chats).map(([column, all]) => [column, all.map(({ id }) => id)]));

  it("leave out what was put away, but not somebody who waits there", () => {
    const list = [
      chat({ id: "kept" }),
      chat({ id: "archived", archived: true }),
      chat({ id: "thrown", deletedAt: T, unread: true }),
      chat({ id: "asks", archived: true, members: [member("a", { state: "waiting" })] }),
    ];
    expect(idsIn(list)).toEqual({ queue: [], work: [], needs: ["asks"], review: [], done: ["kept"] });
  });

  it("stand with the freshest first, and only those that were asked for", () => {
    const list = [
      chat({ id: "old", title: "Письмо" }),
      chat({ id: "new", title: "Письмо студии", updatedAt: later }),
      chat({ id: "other", projectId: "app" }),
      chat({ id: "codex", members: [member("x", { accountId: "codex/own" })] }),
    ];
    expect(idsIn(list, { words: "письмо" }).done).toEqual(["new", "old"]);
    expect(idsIn(list, { projectId: "app" }).done).toEqual(["other"]);
    expect(idsIn(list, { accountId: "codex/own" }).done).toEqual(["codex"]);
  });

  const numbersOf = (tasks: Task[] | undefined) => tasks?.map(({ number }) => number);

  it("have tasks that nobody has begun, also found by their number, their labels, their status and where they are from", () => {
    const tasks = untaken([
      issue(1),
      issue(2, { chats: ["c"] }),
      issue(3, { with: [9] }),
      issue(4, { labels: ["ошибка"], updatedAt: later, stands: [{ board: "b", card: "k", column: "In review", color: "purple" }] }),
      { ...issue(5), kind: "pull" },
    ]);
    const numbers = (filters = {}) => numbersOf(cardsOf([], tasks, filters).tasks);
    expect(numbers()).toEqual([4, 1]);
    expect(numbers({ words: "#1" })).toEqual([1]);
    expect(numbers({ words: "ошибка" })).toEqual([4]);
    expect(numbers({ words: "in review" })).toEqual([4]);
    expect(numbers({ words: "example/site" })).toEqual([4, 1]);
    expect(numbers({ projectId: "app" })).toEqual([]);
    expect(numbers({ accountId: "codex/own" })).toEqual([]);
  });

  it("have everything that is on the person and has no chat, and one card for one work", () => {
    const pull = (number: number, more: Partial<Task> = {}): Task => ({ ...issue(number, more), kind: "pull" });
    const tasks = withoutChat([
      issue(1),
      issue(2, { chats: ["c"] }),
      issue(3, { with: [9] }),
      // It closes the issue above, and that one has the place on the board of the team.
      pull(9, { with: [3] }),
      // The same numbers in another repository are another work.
      pull(10, { with: [3], repository: "example/app" }),
      pull(11),
      // Somebody waits for a look at it, whatever it closes.
      pull(12, { with: [1], asked: true }),
      // Its issue is in a chat already.
      pull(13, { with: [2] }),
    ]);
    expect(numbersOf(tasks)).toEqual([1, 3, 10, 11, 12]);
  });

  it("know the tasks they are about", () => {
    const about = aboutOf([issue(12, { chats: ["c", "d"] }), issue(31, { chats: ["c"] })]);
    const seen = (all = about.get("c")) => all?.map(({ task, pull }) => [task.number, pull?.number]);
    expect(seen()).toEqual([[12, undefined], [31, undefined]]);
    expect(seen(about.get("d"))).toEqual([[12, undefined]]);
    expect(about.get("e")).toBeUndefined();
    const pull: Task = { ...issue(41, { chats: ["c"], with: [12] }), kind: "pull" };
    expect(seen(aboutOf([pull, issue(12, { chats: ["c"] })]).get("c")), "one work, and the pull request says how far it is").toEqual([[12, 41]]);
    expect(seen(aboutOf([pull]).get("c")), "without an issue").toEqual([[41, 41]]);
    const foreign: Task = { ...pull, repository: "studio/other", chats: [] };
    expect(seen(aboutOf([foreign, issue(12, { chats: ["c"] })]).get("c")), "the same number somewhere else").toEqual([[12, undefined]]);
  });
});
