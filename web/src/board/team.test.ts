import { describe, expect, it } from "vitest";
import type { Board, Stand, Task, TeamBoard, TeamCard } from "@/api/types";
import { cardOf, choicesOf, doingAfter, lanesOf, NONE, NOWHERE, peopleOn, repositoriesOn, type TeamFilters } from "./team";

const stand = (board: string): Stand => ({ board, card: `${board} card`, column: "Ready" });
const issue = (number: number, more: Partial<Task> = {}): Task => ({
  kind: "issue",
  number,
  title: `Задача ${number}`,
  url: `https://github.com/example/site/issues/${number}`,
  repository: "example/site",
  labels: [],
  assignees: [],
  mine: true,
  updatedAt: "2026-12-24T09:00:00.000Z",
  with: [],
  stands: [],
  trees: [],
  chats: [],
  notes: [],
  ...more,
});
const pull = (number: number, more: Partial<Task> = {}): Task => ({ ...issue(number, more), kind: "pull" });
const board = (id: string): Board => ({ id, title: `Доска ${id}`, url: "" });

describe("the boards to choose from", () => {
  it("begin with the one where most is on the person, and end with what stands on none", () => {
    const tasks = [
      issue(1, { stands: [stand("b")] }),
      issue(2, { stands: [stand("b"), stand("a")] }),
      issue(3),
      issue(4, { stands: [stand("a")], mine: false }),
      pull(5, { mine: false, asked: true }),
    ];
    const seen = choicesOf([board("a"), board("b"), board("a"), board("c")], tasks);
    expect(seen.map(({ id, mine }) => [id, mine])).toEqual([["b", 2], ["a", 1], ["c", 0], [NONE, 2]]);
  });

  it("count an issue and the pull request that closes it as one work", () => {
    expect(choicesOf([], [issue(1), pull(2, { with: [1] })])).toEqual([{ id: NONE, mine: 1 }]);
  });
});

describe("the columns of a team", () => {
  const card = (id: string, column: string | undefined, more: Partial<TeamCard> = {}): TeamCard => ({ id, column, task: issue(Number(id)), ...more });
  const release: TeamBoard = {
    at: "",
    id: "release",
    title: "Выпуск",
    views: [],
    view: "",
    columns: [{ id: "x", name: "Ready", color: "blue" }, { id: "y", name: "Done" }],
    cards: [card("3", "x"), card("1", "y"), card("2", "x"), { id: "note", column: "x", note: "Спросить про шрифт" }],
    more: 0,
  };
  const seen = (one: TeamBoard, filters?: TeamFilters) => lanesOf(one, filters).map(({ id, cards }) => [id, cards.map((card) => card.id)]);

  it("stand as the team has put them, with the cards in the order of the team, also the empty ones", () => {
    expect(seen(release)).toEqual([["x", ["3", "2", "note"]], ["y", ["1"]]]);
    expect(seen({ ...release, cards: [] })).toEqual([["x", []], ["y", []]]);
  });

  it("have one before them for cards without a column, as long as there are any", () => {
    const cards = [card("1", undefined), card("2", "gone"), card("3", "x")];
    expect(seen({ ...release, cards })).toEqual([[NOWHERE, ["1", "2"]], ["x", ["3"]], ["y", []]]);
  });

  it("are searched by everything that is known about a task, and by the words of a note", () => {
    expect(seen(release, { words: "#1" })).toEqual([["x", []], ["y", ["1"]]]);
    expect(seen(release, { words: "шрифт" })).toEqual([["x", ["note"]], ["y", []]]);
    const cards = [card("1", "x", { task: issue(1, { assignees: ["masha"] }) }), card("2", "x")];
    expect(seen({ ...release, cards }, { words: "masha" }), "a name as well").toEqual([["x", ["1"]], ["y", []]]);
  });

  it("are narrowed by a person and by a repository, and only those are offered that are there", () => {
    const [ours, theirs] = ["example/site", "example/app"];
    const cards = [
      card("1", "x", { task: issue(1, { assignees: ["petya", "masha"] }) }),
      card("2", "x", { task: issue(2, { assignees: ["masha"], repository: theirs }) }),
      card("3", "y"),
      { id: "note", column: "x", note: "Спросить про шрифт" },
    ];
    const team = { ...release, cards };
    expect([peopleOn(team), repositoriesOn(team)]).toEqual([["masha", "petya"], [theirs, ours]]);
    expect([peopleOn(undefined), repositoriesOn({ ...release, cards: [] })]).toEqual([[], []]);
    expect(seen(team, { person: "masha" })).toEqual([["x", ["1", "2"]], ["y", []]]);
    expect(seen(team, { person: "masha", repository: ours })).toEqual([["x", ["1"]], ["y", []]]);
    expect(seen(team, { repository: ours })).toEqual([["x", ["1"]], ["y", ["3"]]]);
  });

  it("name one work once where no board says otherwise", () => {
    const cards = [card("1", "x"), { id: "2", column: "x", task: pull(2, { with: [1] }) }];
    expect(seen({ ...release, cards })).toEqual([["x", ["1", "2"]], ["y", []]]);
    expect(seen({ ...release, id: NONE, cards })).toEqual([["x", ["1"]], ["y", []]]);
  });
});

describe("the column that a begun task goes to", () => {
  const columns = (...names: string[]) => names.map((name) => ({ id: name[0]!.toLowerCase(), name }));

  it("is the one of what is being done, however the team calls it", () => {
    for (const name of ["In progress", "In Progress 🏗", "Doing", "В работе", "Сейчас в процессе", "WIP"]) {
      expect(doingAfter([...columns("Backlog"), { id: "x", name }, ...columns("Done")], "b")?.name, name).toBe(name);
    }
    for (const name of ["Unfinished", "Progress report", "Работа"]) {
      expect(doingAfter([...columns("Backlog"), { id: "x", name }], "b"), name).toBeUndefined();
    }
  });

  it("is missing for whatever stands there already or is past it, and is there for what stands in none", () => {
    const team = columns("Ready", "In progress", "Checked");
    expect([undefined, "r", "i", "c"].map((from) => doingAfter(team, from)?.id)).toEqual(["i", "i", undefined, undefined]);
    expect(doingAfter(columns("Open", "Closed"), "o")).toBeUndefined();
  });
});

describe("the card of a task", () => {
  const team = (cards: TeamCard[]): TeamBoard => ({ at: "", id: "b", title: "", views: [], view: "", columns: [{ id: "r", name: "Ready" }, { id: "d", name: "Done" }], cards, more: 0 });

  it("is the one that the board has, and otherwise what the task says about itself", () => {
    const [task, at] = [issue(1), stand("b")];
    expect(cardOf(team([{ id: "b card", column: "d", task }]), at, task).column, "it was moved a moment ago").toBe("d");
    expect(cardOf(team([]), at, task)).toEqual({ id: "b card", column: "r", task });
    expect(cardOf(team([{ id: "b card", task }]), at, task).column, "put into none").toBeUndefined();
  });
});
