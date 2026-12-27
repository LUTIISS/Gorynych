import { describe, expect, it } from "vitest";
import type { ChatEvent, EventBody } from "@/api/types";
import { answersToAsks, asksIn, brokenOff, buildThread, createThreads, laneItems, openAsks, type Round, type Thread } from "./rounds";

let seq = 0;
/** In minutes. It stands still unless a test says otherwise. */
let clock = 0;

function add(body: EventBody, memberId?: string): ChatEvent {
  seq += 1;
  return { seq, chatId: "c1", memberId, at: new Date(Date.UTC(2026, 11, 23, 10, clock)).toISOString(), body };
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

/** Every message with what was said to it, whoever said it. */
const pairs = (events: ChatEvent[]) =>
  buildThread(events).parts.flatMap((part) =>
    part.type === "round" ? [[textOf(part), part.lanes.flatMap(({ events }) => events.flatMap(({ body }) => (body.kind === "answer" ? [body.text] : [])))]] : [],
  );

describe("a yes to what was refused", () => {
  const yes = (to: string) => say("Разрешаю в этом чате: «git push»", to);

  it("begins no round of its own: the answer goes on where it was, beside the others", () => {
    const first = say("Проверьте", "a", "b");
    const allowed = yes("a");
    const events = [first, answer("a", "Смотрю"), allowed, add({ kind: "read", of: allowed.seq }, "a"), answer("a", "Готово"), end("a"), answer("b", "Вижу"), end("b")];
    expect(pairs(events)).toEqual([["Проверьте", ["Смотрю", "Готово", "Вижу"]]]);
    // Also when it was through already, and begins once more because of it.
    const late = [say("Проверьте", "a"), answer("a", "Нельзя"), end("a"), yes("a"), answer("a", "Сделал"), end("a"), say("Дальше", "a"), answer("a", "Да"), end("a")];
    expect(pairs(late)).toEqual([["Проверьте", ["Нельзя", "Сделал"]], ["Дальше", ["Да"]]]);
  });

  it("is known by how the core says it, and no message that the person writes is taken for one", () => {
    expect(pairs([say("Разрешаю в этом чате всё", "a"), answer("a", "Хорошо"), end("a")])).toEqual([["Разрешаю в этом чате всё", ["Хорошо"]]]);
  });
});

describe("a chat that comes from a terminal", () => {
  const asked = (text: string) => [say(text, "a"), answer("a", `ответ: ${text}`), end("a")];

  it("has every answer under its own message, although a command had none", () => {
    const events = [say("/model", "a"), say("/effort", "a"), ...asked("Раз"), ...asked("Два"), say("Стой", "a"), ...asked("Три")];
    const told = [["/model", []], ["/effort", []], ["Раз", ["ответ: Раз"]], ["Два", ["ответ: Два"]], ["Стой", []], ["Три", ["ответ: Три"]]];
    expect(pairs(events)).toEqual(told);
    // Also while only its end is loaded, and while somebody is at work again.
    expect(pairs(events.slice(2))).toEqual(told.slice(2));
    const more = [say("Четыре", "a"), answer("a", "ответ: Четыре")];
    expect(pairs([...events, ...more])).toEqual([...told, ["Четыре", ["ответ: Четыре"]]]);
  });

  it("goes on under the same message after a stop", () => {
    const events = [say("/model", "a"), say("Раз", "a"), answer("a", "нач"), end("a", "stopped"), answer("a", "ато"), end("a"), ...asked("Два")];
    expect(pairs(events)).toEqual([["/model", []], ["Раз", ["нач", "ато"]], ["Два", ["ответ: Два"]]]);
  });

  it("begins with the message that was just written here, and not with the last one of the terminal", () => {
    const events = [...asked("Раз"), say("/exit", "a"), say("Два", "a")];
    expect(textOf(buildThread(events).at.a!)).toBe("Два");
    expect(pairs([...events, answer("a", "ответ: Два")])).toEqual([["Раз", ["ответ: Раз"]], ["/exit", []], ["Два", ["ответ: Два"]]]);
  });

  it("does not move the answers of a chat of ours, in which messages have waited", () => {
    const events = [say("Раз", "a"), say("Два", "a"), answer("a", "а1"), end("a"), answer("a", "а2"), end("a")];
    expect(pairs(events)).toEqual([["Раз", ["а1"]], ["Два", ["а2"]]]);
    // Two of them had one answer, because the second was read into it.
    const joined = [say("Ноль", "a"), answer("a", "а"), add({ kind: "user", text: "И ещё", to: ["a"] })];
    joined.push(add({ kind: "read", of: seq, during: joined[0]!.seq }, "a"), answer("a", "б"), end("a"));
    expect(pairs([...joined, ...events]).slice(2)).toEqual([["Раз", ["а1"]], ["Два", ["а2"]]]);
    // Days later the same chat went on in a terminal.
    clock = 3 * 24 * 60;
    const there = [say("/model", "a"), ...asked("Три"), ...asked("Четыре")];
    // And days later here again, where one is stopped, and what has waited goes on.
    clock *= 2;
    const here = [say("Пять", "a"), say("Шесть", "a"), answer("a", "а5"), say("Семь", "a"), end("a", "stopped")];
    here.push(answer("a", "а6"), end("a"), answer("a", "а7"), end("a"));
    clock = 0;
    expect(pairs([...events, ...there, ...here]).slice(2)).toEqual([
      ["/model", []],
      ["Три", ["ответ: Три"]],
      ["Четыре", ["ответ: Четыре"]],
      ["Пять", ["а5"]],
      ["Шесть", ["а6"]],
      ["Семь", ["а7"]],
    ]);
  });

  it("still knows it when somebody says something by themselves much later", () => {
    const events = [say("/model", "a"), ...asked("Раз")];
    clock = 24 * 60;
    const more = [answer("a", "сборка готова"), end("a")];
    clock = 0;
    expect(pairs([...events, ...more])).toEqual([["/model", []], ["Раз", ["ответ: Раз", "сборка готова"]]]);
  });

  it("knows that an answer has ended where the next message was read into it and is put aside now", () => {
    const first = say("Раз", "a");
    const events = [first, answer("a", "а1"), add({ kind: "read", of: seq + 100, during: first.seq }, "a"), say("/model", "a"), ...asked("Два")];
    expect(pairs(events)).toEqual([["Раз", ["а1"]], ["/model", []], ["Два", ["ответ: Два"]]]);
  });

  it("waits for whoever is still at an earlier message", () => {
    const events = [say("Раз", "a", "b"), answer("b", "б1"), answer("a", "а1"), end("a"), say("Два", "a", "b"), answer("a", "а2"), end("a"), end("b")];
    expect(textOf(buildThread(events).at.b!)).toBe("Два");
    // It runs something for hours before it says a word, and meanwhile the others go on.
    clock = 5 * 60;
    const more = [say("Три", "a", "b"), answer("b", "б2"), end("b"), answer("b", "б3"), end("b")];
    clock = 0;
    expect(pairs([...events, ...more])).toEqual([["Раз", ["а1", "б1"]], ["Два", ["а2", "б2"]], ["Три", ["б3"]]]);
  });
});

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
    // Nothing of the second answer is stored yet, there is only the text being written. Somebody else was free for the third one.
    const events = [say("Первый", "a"), answer("a", "а1"), end("a"), say("Второй", "a", "b"), say("Третий", "a", "b")];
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

describe("a thread that grows", () => {
  const first = [say("Раз", "a", "b"), answer("a", "первое"), end("a"), answer("b", "первое"), end("b")];
  const second = [say("Два", "a"), answer("a", "второе")];
  const third = say("Три", "a", "b");

  it("keeps every round in which nothing was said, so that nobody has to draw it again", () => {
    const threadOf = createThreads();
    const events = [...first, ...second, third];
    const before = threadOf(events);
    const more = [...events, answer("a", "дальше")];
    const now = threadOf(more);
    expect(now).toEqual(buildThread(more));
    expect(now.parts.map((part, place) => part === before.parts[place])).toEqual([true, false, true]);
    expect([now.at.a, now.at.b, now.queue.a]).toEqual([now.parts[1], now.parts[2], [now.parts[2]]]);
    expect(now.at.a, "whoever works at it is found in the parts").toBe(now.parts[1]);
    expect(now.queue.a![0]).toBe(now.parts[2]);
  });

  it("has another round where an answer goes on in the next one, though not a word was added to it", () => {
    const threadOf = createThreads();
    const [before] = threadOf([...second, third]).parts;
    const read = add({ kind: "read", of: third.seq, during: second[0]!.seq }, "a");
    const [now] = threadOf([...second, third, read]).parts;
    expect((now as Round).lanes).toMatchObject([{ goesOn: true }]);
    expect(now).not.toBe(before);
  });

  it("has another round when other words stand under the same number: a chat may be read anew", () => {
    const threadOf = createThreads();
    const [before] = threadOf(first).parts;
    const anew = first.map((event, place) => (place === 1 ? { ...event, body: { kind: "answer" as const, text: "иначе" } } : event));
    expect(read({ ...createThreads()(anew) })[0]).toEqual(["Раз", { a: ["иначе", "done"], b: ["первое", "done"] }]);
    expect(threadOf(anew).parts[0]).not.toBe(before);
  });

  it("tells what was asked and what was refused in each part", () => {
    const refused = add({ kind: "refused", id: "no", tool: "Bash", title: "rm", detail: "rm -r", beyond: ["push"] }, "a");
    const events = [say("Раз", "a"), ask("a", "yes"), askDone("a", "yes", true), refused, end("a"), ...second];
    expect(buildThread(events).parts.map(asksIn)).toEqual([["yes", "no"], []]);
  });
});
