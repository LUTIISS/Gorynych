import { describe, expect, it } from "vitest";
import type { ChatEvent, EventBody } from "@/api/types";
import { answersToAsks, brokenOff, buildThread, laneItems, openAsks, type Round, type Thread } from "./rounds";

let seq = 0;

function add(body: EventBody, memberId?: string): ChatEvent {
  seq += 1;
  return { seq, chatId: "c1", memberId, at: "2026-12-23T10:00:00Z", body };
}

const say = (text: string, ...to: string[]) => add({ kind: "user", text, to });
const answer = (memberId: string, text: string) => add({ kind: "answer", text }, memberId);
const tool = (memberId: string, title: string, failed = false) =>
  add({ kind: "tool", id: title, name: "Bash", title, failed }, memberId);
const ask = (memberId: string, id: string) =>
  add({ kind: "ask", id, tool: "Bash", title: id, detail: "pnpm add sharp" }, memberId);
const askDone = (memberId: string, id: string, allowed: boolean) => add({ kind: "ask_done", id, allowed }, memberId);
const end = (memberId: string, status: "done" | "stopped" | "failed" = "done") =>
  add({ kind: "turn", status }, memberId);

/** Readable form: the message, then who said what under it. */
function read({ parts }: Thread) {
  return parts.map((part) =>
    part.type === "remark" ? part.event.body : [textOf(part), Object.fromEntries(part.lanes.map(words))],
  );
}

const textOf = (round: Round) => (round.question?.body.kind === "user" ? round.question.body.text : null);
const words = ({ memberId, events }: Round["lanes"][number]) => [
  memberId,
  events.flatMap(({ body }) => (body.kind === "answer" ? [body.text] : body.kind === "turn" ? [body.status] : [])),
];

describe("putting answers under their messages", () => {
  it("separates members who answer at the same time", () => {
    const thread = buildThread([
      say("Вопрос", "a", "b"),
      answer("a", "а1"),
      answer("b", "б1"),
      answer("a", "а2"),
      end("a"),
      end("b"),
    ]);
    expect(read(thread)).toEqual([["Вопрос", { a: ["а1", "а2", "done"], b: ["б1", "done"] }]]);
  });

  it("lets a busy member finish the earlier message in its place", () => {
    const thread = buildThread([
      say("Первый", "a", "b"),
      answer("a", "а1"),
      end("a"),
      answer("b", "б1"),
      say("Второй", "a", "b"),
      answer("b", "б1 дальше"),
      answer("a", "а2"),
      end("b"),
      answer("b", "б2"),
    ]);
    expect(read(thread)).toEqual([
      ["Первый", { a: ["а1", "done"], b: ["б1", "б1 дальше", "done"] }],
      ["Второй", { a: ["а2"], b: ["б2"] }],
    ]);
  });

  it("gives another version of a message the place of the one that stood there", () => {
    const first = say("Первый", "a");
    const [old, other] = [say("Второй", "a"), say("Второй иначе", "a")];
    const keys = (events: ChatEvent[], several: number[]) => buildThread(events, new Set(several)).parts.map(({ key }) => key);
    expect(keys([first, old], [old.seq])).toEqual(keys([first, other], [other.seq]));
    expect(keys([old], [old.seq])).toEqual(keys([other], [other.seq]));
    // One that has no versions is what it always was.
    expect(keys([first, old], [])).toEqual([`round-${first.seq}`, `round-${old.seq}`]);
  });

  it("knows what is being answered now and what waits in the queue", () => {
    const thread = buildThread([say("Первый", "a"), answer("a", "а1"), say("Второй", "a"), say("Третий", "a")]);
    expect(textOf(thread.at.a!)).toBe("Первый");
    expect(thread.queue.a!.map(textOf)).toEqual(["Второй", "Третий"]);
  });

  it("shows a member that has not begun at the message it will answer", () => {
    const thread = buildThread([say("Первый", "a"), answer("a", "а1"), end("a"), say("Второй", "a")]);
    expect(textOf(thread.at.a!)).toBe("Второй");
    expect(thread.queue.a).toEqual([]);
  });

  it("does not move an answer that has only begun when another message is sent", () => {
    // Nothing of the second answer is stored yet, there is only the text being written.
    const events = [say("Первый", "a"), answer("a", "а1"), end("a"), say("Второй", "a"), say("Третий", "a")];
    const thread = buildThread(events);
    expect(textOf(thread.at.a!)).toBe("Второй");
    expect(thread.queue.a!.map(textOf)).toEqual(["Третий"]);
  });

  it("adds a turn that nobody asked for to the last round", () => {
    const events = [say("Первый", "a"), answer("a", "а1"), end("a"), answer("a", "сборка готова"), end("a")];
    const next = [say("Второй", "a"), answer("a", "а2"), end("a")];
    expect(read(buildThread([...events, ...next]))).toEqual([
      ["Первый", { a: ["а1", "done", "сборка готова", "done"] }],
      ["Второй", { a: ["а2", "done"] }],
    ]);
  });

  it("collects what came before the first loaded message, one lane per member", () => {
    const thread = buildThread([answer("a", "конец"), answer("b", "тоже"), end("a"), say("Дальше", "a")]);
    expect(read(thread)).toEqual([
      [null, { a: ["конец", "done"], b: ["тоже"] }],
      ["Дальше", { a: [] }],
    ]);
    expect(thread.parts[0]!.key).toBe("head");
  });

  it("keeps a failed start under the message that caused it", () => {
    const thread = buildThread([say("Первый", "a"), end("a", "failed"), say("Второй", "a"), answer("a", "а2")]);
    expect(read(thread)).toEqual([
      ["Первый", { a: ["failed"] }],
      ["Второй", { a: ["а2"] }],
    ]);
  });

  it("begins a round of its own when the word is given on, for those who get it", () => {
    const relay = (what: "check" | "fix", from: string, to: string) =>
      add({ kind: "relay", what, text: "<check>", to: [to], of: [from], round: 1, rounds: 2 }, from);
    const thread = buildThread([
      say("Сделай", "a"),
      answer("a", "готово"),
      end("a"),
      relay("check", "a", "b"),
      answer("b", "Доработать"),
      end("b"),
      relay("fix", "b", "a"),
      answer("a", "исправил"),
    ]);
    expect(read(thread)).toEqual([
      ["Сделай", { a: ["готово", "done"] }],
      [null, { b: ["Доработать", "done"] }],
      [null, { a: ["исправил"] }],
    ]);
    expect(thread.at.a!.question!.body).toMatchObject({ kind: "relay", what: "fix" });
  });

  it("puts a remark about the whole chat between the rounds", () => {
    const note = add({ kind: "note", text: "Codex вышел из чата" });
    expect(read(buildThread([say("Первый", "a"), answer("a", "а1"), note]))[1]).toEqual(note.body);
  });
});

describe("what a lane shows", () => {
  const show = (events: ChatEvent[], waits = true) =>
    laneItems(events, answersToAsks(events), waits).map((item) =>
      item.type === "actions" ? `${item.tools.length} действий, ${item.allowed.length} разрешено` : item.type,
    );

  it("folds actions that follow each other and starts a new group after an answer", () => {
    expect(show([tool("a", "1"), tool("a", "2"), tool("a", "3"), answer("a", "Готово"), tool("a", "4")])).toEqual([
      "3 действий, 0 разрешено",
      "answer",
      "1 действий, 0 разрешено",
    ]);
  });

  it("does not let a given permission break the group", () => {
    expect(show([tool("a", "1"), ask("a", "q"), askDone("a", "q", true), tool("a", "2")])).toEqual([
      "2 действий, 1 разрешено",
    ]);
  });

  it("shows a refusal and an open ask on their own", () => {
    const refused = [tool("a", "1"), ask("a", "q"), askDone("a", "q", false), tool("a", "2")];
    expect(show(refused)).toEqual(["1 действий, 0 разрешено", "ask", "1 действий, 0 разрешено"]);
    expect(show([tool("a", "1"), ask("a", "q")])).toEqual(["1 действий, 0 разрешено", "ask"]);
  });

  it("says once what was refused, however often it was tried, and not that the action has failed", () => {
    const refused = (id: string, title: string) =>
      add({ kind: "refused", id, tool: "Bash", title, beyond: ["push_main"] }, "a");
    const events = [
      tool("a", "ls"),
      refused("r1", "git push"),
      tool("a", "git push", true),
      refused("r2", "git push"),
      tool("a", "git push", true),
      refused("r3", "gh pr merge 1"),
      tool("a", "pnpm test", true),
    ];
    const items = laneItems([...events, askDone("a", "r2", true)], new Map([...answersToAsks([...events, askDone("a", "r2", true)])]), false);
    expect(show(events, false)).toEqual(["1 действий, 0 разрешено", "refused", "refused", "1 действий, 0 разрешено"]);
    expect(items.flatMap((item) => (item.type === "refused" ? [[item.event.body.id, item.times, item.done?.allowed]] : []))).toEqual([
      ["r1", 2, true],
      ["r3", 1, undefined],
    ]);
  });

  it("has no word about an ask that the mode answers, neither before the answer nor after it", () => {
    const auto = add({ kind: "ask_done", id: "q", allowed: true, auto: true }, "a");
    const events = [tool("a", "1"), ask("a", "q"), auto, tool("a", "2")];
    expect(show(events.slice(0, 2), false)).toEqual(["1 действий, 0 разрешено"]);
    expect(show(events)).toEqual(["2 действий, 0 разрешено"]);
  });

  it("says nothing about a turn that ended well", () => {
    expect(show([answer("a", "Готово"), end("a")])).toEqual(["answer"]);
    expect(show([answer("a", "Готово"), end("a", "stopped")])).toEqual(["answer", "turn"]);
  });
});

describe("open asks", () => {
  it("are those without an answer", () => {
    const events = [ask("a", "q1"), askDone("a", "q1", true), ask("b", "q2")];
    expect(openAsks(events, new Set(["a", "b"])).map(({ body }) => body.id)).toEqual(["q2"]);
  });

  it("are only those of members who have stopped for them", () => {
    expect(openAsks([ask("a", "q1"), ask("b", "q2")], new Set(["b"])).map(({ body }) => body.id)).toEqual(["q2"]);
  });
});

describe("a message that was read in the middle of an answer", () => {
  const mark = (memberId: string, of: ChatEvent, during?: ChatEvent) =>
    add({ kind: "read", of: of.seq, during: during?.seq }, memberId);
  const lanesOf = (events: ChatEvent[]) =>
    buildThread(events).parts.flatMap((part) =>
      part.type === "round" ? [part.lanes.map(({ events, goesOn }) => [events.map(({ body }) => (body.kind === "answer" ? body.text : body.kind)), goesOn])] : [],
    );

  it("has everything that comes after it, and the answer above ends there", () => {
    const [first, second] = [say("Раз", "a"), say("Два", "a")];
    const events = [first, answer("a", "Начал"), second, mark("a", second, first), answer("a", "Учёл"), end("a")];
    expect(lanesOf(events)).toEqual([[[["Начал"], true]], [[["Учёл", "turn"], undefined]]]);
    const { at, queue } = buildThread(events.slice(0, -1));
    expect([at.a?.question?.seq, queue.a]).toEqual([second.seq, []]);
  });

  it("comes after an answer that had not said a word yet, and that one waits for nothing more", () => {
    const [first, second] = [say("Раз", "a"), say("Два", "a")];
    const { parts, queue } = buildThread([first, second, mark("a", second, first)]);
    expect(parts.map((part) => part.type === "round" && part.lanes[0]!.goesOn)).toEqual([true, undefined]);
    expect(queue.a).toEqual([]);
  });

  it("does not take the place of an earlier one that still waits, and a new answer can begin with it", () => {
    const [first, waits, now] = [say("Раз", "a"), say("Ждёт", "a", "b"), say("Сейчас", "a")];
    const events = [first, end("a"), waits, now, mark("a", now), answer("a", "Сейчас"), end("a"), answer("a", "Дождалось"), end("a")];
    expect(lanesOf(events).map((lanes) => lanes[0]![0])).toEqual([["turn"], ["Дождалось", "turn"], ["Сейчас", "turn"]]);
  });

  it("ends the answer above it when it was put aside, and what comes then belongs to another message", () => {
    const [first, gone, other] = [say("Раз", "a"), say("Два", "a"), undefined];
    const events = [first, answer("a", "Начал"), mark("a", gone, first), say("Два иначе", "a"), answer("a", "Учёл"), end("a")];
    expect(lanesOf(events)).toEqual([[[["Начал"], other]], [[["Учёл", "turn"], other]]]);
    const { at, queue } = buildThread(events.slice(0, 3));
    expect([at.a?.question?.seq, queue.a]).toEqual([first.seq, []]);
  });

  it("goes on where it was when the message has not been loaded", () => {
    const old = { ...say("Давно", "a"), seq: -1 };
    const events = [say("Раз", "a"), answer("a", "Начал"), say("Ждёт", "a"), mark("a", old), answer("a", "и дальше")];
    expect(lanesOf(events)).toEqual([[[["Начал", "и дальше"], undefined]], [[[], undefined]]]);
  });
});

describe("an answer that has broken off", () => {
  /** For every round and everybody in it. */
  const left = (events: ChatEvent[]) => {
    const thread = buildThread(events);
    const rounds = thread.parts.filter((part) => part.type === "round");
    return rounds.map((round) => round.lanes.map((lane) => brokenOff(thread, round, lane)));
  };

  it("can go on when there is something of it, and is asked for once more when there is nothing", () => {
    expect(left([say("Раз", "a", "b", "c"), answer("a", "Начал"), end("a", "failed"), end("b", "failed"), end("c")])).toEqual([
      ["some", "nothing", undefined],
    ]);
    expect(left([say("Раз", "a"), tool("a", "cargo test"), end("a", "stopped")])).toEqual([["some"]]);
  });

  it("goes on in its place, and is over with its end", () => {
    const broken = [say("Раз", "a"), answer("a", "Начал"), end("a", "failed")];
    expect(left([...broken, answer("a", "и закончил")])).toEqual([[undefined]]);
    expect(left([...broken, answer("a", "и закончил"), end("a")])).toEqual([[undefined]]);
    expect(left([...broken, end("a", "failed")])).toEqual([["some"]]);
  });

  it("is over when something else has been said since", () => {
    expect(left([say("Раз", "a"), end("a", "failed"), say("Два", "a")])).toEqual([[undefined], [undefined]]);
    expect(left([say("Раз", "a"), end("a", "failed"), say("Два", "a"), end("a", "failed")])).toEqual([[undefined], ["nothing"]]);
  });
});
