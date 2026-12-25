import { describe, expect, it } from "vitest";
import type { Board, Stand, Task, TeamBoard, TeamCard } from "@/api/types";
import { choicesOf, lanesOf, NONE, NOWHERE } from "./team";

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
    columns: [{ id: "x", name: "Ready", color: "blue" }, { id: "y", name: "Done" }],
    cards: [card("3", "x"), card("1", "y"), card("2", "x"), { id: "note", column: "x", note: "Спросить про шрифт" }],
    more: 0,
  };
  const seen = (one: TeamBoard, words?: string) => lanesOf(one, words).map(({ id, cards }) => [id, cards.map((card) => card.id)]);

  it("stand as the team has put them, with the cards in the order of the team, also the empty ones", () => {
    expect(seen(release)).toEqual([["x", ["3", "2", "note"]], ["y", ["1"]]]);
    expect(seen({ ...release, cards: [] })).toEqual([["x", []], ["y", []]]);
  });

  it("have one before them for cards without a column, as long as there are any", () => {
    const cards = [card("1", undefined), card("2", "gone"), card("3", "x")];
    expect(seen({ ...release, cards })).toEqual([[NOWHERE, ["1", "2"]], ["x", ["3"]], ["y", []]]);
  });

  it("are searched by everything that is known about a task, and by the words of a note", () => {
    expect(seen(release, "#1")).toEqual([["x", []], ["y", ["1"]]]);
    expect(seen(release, "шрифт")).toEqual([["x", ["note"]], ["y", []]]);
  });

  it("name one work once where no board says otherwise", () => {
    const cards = [card("1", "x"), { id: "2", column: "x", task: pull(2, { with: [1] }) }];
    expect(seen({ ...release, cards })).toEqual([["x", ["1", "2"]], ["y", []]]);
    expect(seen({ ...release, id: NONE, cards })).toEqual([["x", ["1"]], ["y", []]]);
  });
});
