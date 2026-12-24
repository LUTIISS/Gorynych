import { describe, expect, it } from "vitest";
import type { Chat, ChatEvent, EventBody, Member, Reply } from "@/api/types";
import { unlessNo } from "@/state/settings";
import { aboutReply } from "./about";
import { authorsOf, type Bubble, possibleFor, settle } from "./bubbles";
import { withKept } from "./replies";
import { readBubbles } from "./settings";

const member = (id: string, more: Partial<Member> = {}): Member => ({
  id,
  chatId: "c",
  accountId: `${id}/own`,
  provider: "claude",
  accountName: id,
  mode: "auto",
  state: "idle",
  queued: 0,
  ...more,
});
const chat = (members: Member[], more: Partial<Chat> = {}): Chat => ({
  id: "c",
  rev: 1,
  projectId: "p",
  title: "Чат",
  createdAt: "",
  updatedAt: "",
  archived: false,
  unread: false,
  members,
  ...more,
});
let seq = 0;
const event = (body: EventBody, memberId?: string): ChatEvent => ({ seq: (seq += 1), chatId: "c", at: "", memberId, body });
const say = (...to: string[]) => event({ kind: "user", text: "Почини", to });
const answer = (text: string) => event({ kind: "answer", text }, "Claude");
const tool = (memberId: string, name: string, failed = false) =>
  event({ kind: "tool", id: "t", name, title: "a.ts", failed }, memberId);
const reply = (words: string, more: Partial<Reply> = {}): Reply => ({ words, by: "said", times: 5, ...more });

interface Asked {
  events?: ChatEvent[];
  own?: string[];
  replies?: Reply[];
  proposes?: boolean;
}

const possible = (one: Chat, { events = [], own = [], replies = [], proposes = true }: Asked) =>
  possibleFor({ chat: one, events, own, replies, proposes, name: (id) => id });
const labels = (bubbles: Bubble[]) => bubbles.map(({ label }) => label);
const show = (one: Chat, asked: Asked) => labels(settle([], possible(one, asked)));

describe("what could be said next", () => {
  const changed = [say("Claude"), tool("Claude", "Правка")];
  const one = chat([member("Claude", { suggestion: "закоммить" })]);

  it("is what the person often says, with what a program proposes in second place, the own set, and what fits, at most four", () => {
    expect(show(one, { events: changed })).toEqual(["закоммить", "Проверь себя", "Прогони тесты", "Покажи, что изменилось"]);
    expect(show(one, { events: changed, own: ["Продолжай", "Прогони тесты"], replies: [reply("Глянь логи")] })).toEqual([
      "Глянь логи",
      "закоммить",
      "Продолжай",
      "Прогони тесты",
    ]);
    const often = [reply("Глянь логи"), reply("Покажи экран")];
    expect(show(one, { own: ["Продолжай"], replies: often })).toEqual(["Глянь логи", "закоммить", "Покажи экран", "Продолжай"]);
    expect(show(one, { events: [say("Claude")], own: ["Продолжай"], proposes: false })).toEqual(["Продолжай"]);
  });

  it("goes to the one who has proposed it, when there are several", () => {
    const pair = chat([member("Claude", { suggestion: "закоммить" }), member("Codex")]);
    const [first, second] = possible(pair, { own: ["Дальше"] });
    expect([first?.to, second?.to]).toEqual([["Claude"], undefined]);
    expect(possible(one, {})[0]?.to).toBeUndefined();
  });

  it("is nothing while somebody works, waits or has the word already", () => {
    for (const busy of [{ state: "working" }, { state: "waiting" }, { queued: 1 }] satisfies Partial<Member>[]) {
      const pair = chat([member("Claude"), member("Codex", busy)]);
      expect(show(pair, { events: changed, own: ["Продолжай"], replies: [reply("Дальше")] })).toEqual([]);
    }
  });

  it("offers a second look by somebody who has not done it, and says it only to them", () => {
    const pair = chat([member("Claude"), member("Codex")]);
    const [first] = possible(pair, { events: changed });
    expect(first).toMatchObject({ label: "Пусть Codex проверит", words: "Проверь, что сделал Claude.", to: ["Codex"] });
    // With a check it happens by itself, and when both have done it nobody is left.
    expect(show({ ...pair, check: { by: "Codex", rounds: 2 } }, { events: changed })).not.toContain("Пусть Codex проверит");
    expect(show(pair, { events: [...changed, tool("Codex", "Новый файл")] })).not.toContain("Пусть Codex проверит");
  });

  it("goes by the last message only, and by changes that have been made", () => {
    expect(authorsOf([...changed, say("Claude"), tool("Claude", "Чтение")])).toEqual([]);
    expect(authorsOf([say("Claude"), tool("Claude", "Правка", true)])).toEqual([]);
    expect(authorsOf([say("Claude"), tool("Claude", "Новый файл"), tool("Claude", "Правка")])).toEqual(["Claude"]);
    // What was done before the language was changed keeps its name.
    expect(authorsOf([say("Claude"), tool("Claude", "Правка"), tool("Codex", "New file")])).toEqual(["Claude", "Codex"]);
    expect(authorsOf([say("Claude"), tool("Claude", "Edit"), tool("Codex", "Command")])).toEqual(["Claude"]);
  });
});

describe("the words of the person", () => {
  const one = chat([member("Claude")]);
  const own = ["Продолжай", "Что осталось?"];

  it("take the place of ours for the same", () => {
    const replies = [reply("давай дальше", { concept: "continue" }), reply("Прогоняй тесты", { concept: "test" })];
    const events = [say("Claude"), tool("Claude", "Правка")];
    expect(show(one, { events, own, replies })).toEqual(["давай дальше", "Прогоняй тесты", "Что осталось?", "Проверь себя"]);
  });

  it("have a sign until they are among the own ones, and come first in their moment also then", () => {
    const replies = [reply("Запушь"), reply("Глянь логи")];
    const signs = (asked: Asked) => settle([], possible(one, asked)).map((bubble) => [bubble.label, bubble.reply?.by]);
    expect(signs({ own, replies }).slice(0, 2)).toEqual([["Запушь", "said"], ["Глянь логи", "said"]]);
    // Kept a moment ago, and as the Mac tells it from the next moment on.
    for (const first of [replies[0]!, reply("Запушь", { by: "own", times: undefined })]) {
      expect(signs({ own: ["Запушь", ...own], replies: [first, replies[1]!] })).toEqual([
        ["Запушь", undefined],
        ["Глянь логи", "said"],
        ["Продолжай", undefined],
        ["Что осталось?", undefined],
      ]);
    }
    // Taken out of the set again.
    expect(signs({ own: ["Дальше"], replies: [reply("Запушь", { by: "own" })] })).toEqual([["Дальше", undefined]]);
  });

  it("stand before ours in the own set, and take the place of what means the same", () => {
    expect(withKept(own, reply("Запушь"))).toEqual(["Запушь", ...own]);
    expect(withKept(["Глянь логи", ...own], reply("дальше", { concept: "continue" }))).toEqual(["Глянь логи", "дальше", "Что осталось?"]);
    expect(withKept(["Глянь логи"], reply("Запушь"))).toEqual(["Глянь логи", "Запушь"]);
  });

  it("say how often and when, and of what a model has written only that", () => {
    expect(aboutReply(reply("Запушь", { times: 14, sign: "commit" }))).toBe("Ты часто так пишешь: 14 раз, обычно после коммита");
    expect(aboutReply(reply("Дальше", { times: 3 }))).toBe("Ты часто так пишешь: 3 раза");
    expect(aboutReply({ words: "Сделай короче", by: "meant" })).toBe("Придумано по твоим сообщениям");
  });
});

describe("the row", () => {
  const one = chat([member("Claude")]);
  const suggests = chat([member("Claude", { suggestion: "Собери экспорт" })]);
  const own = ["Продолжай", "Что осталось?"];

  it("does not move under a finger: what comes later joins at the end", () => {
    const before = settle([], possible(one, { own }));
    const after = settle(before, possible(suggests, { own, replies: [reply("Глянь логи")] }));
    expect(labels(after)).toEqual(["Продолжай", "Что осталось?", "Глянь логи", "Собери экспорт"]);
    const full = settle(after, possible(suggests, { own, replies: [reply("Покажи экран"), reply("Глянь логи")] }));
    expect(labels(full)).toEqual(labels(after));
  });

  it("never says the same twice, also when the own words for it come late", () => {
    const before = settle([], possible(one, { own }));
    const after = settle(before, possible(one, { own, replies: [reply("дальше", { concept: "continue" })] }));
    expect(labels(after)).toEqual(own);
    expect(show(suggests, { own: ["собери экспорт"] })).toEqual(["Собери экспорт"]);
  });

  it("keeps the last place free for what a program may still propose", () => {
    const events = [say("Claude"), tool("Claude", "Правка")];
    const before = settle([], possible(one, { events, own }), true);
    expect(labels(before)).toEqual(["Продолжай", "Что осталось?", "Проверь себя"]);
    expect(labels(settle(before, possible(suggests, { events, own }), true))).toEqual([...labels(before), "Собери экспорт"]);
    // What it proposes stands there already, so the place is for something else.
    const same = chat([member("Claude", { suggestion: "Продолжай" })]);
    expect(labels(settle(before, possible(same, { events, own }), true))).toEqual([...labels(before), "Прогони тесты"]);
  });

  it("closes the gap when something goes, and nothing else changes its place", () => {
    const replies = [reply("Запушь"), reply("Глянь логи")];
    const before = settle([], possible(one, { own, replies }));
    const after = settle(before, possible(one, { own, replies: [replies[1]!] }));
    expect(labels(after)).toEqual(["Глянь логи", "Продолжай", "Что осталось?"]);
  });
});

describe("what one press must not do", () => {
  const one = chat([member("Claude", { suggestion: "Commit and push" })]);
  const graves = (asked: Asked) => labels(possible(one, asked).filter(({ isGrave }) => isGrave));

  it("is to delete, publish or pay, whoever has proposed it", () => {
    expect(graves({ own: ["Удали старое", "Продолжай"], replies: [reply("Запушь")] })).toEqual([
      "Запушь",
      "Commit and push",
      "Удали старое",
    ]);
  });

  it("is to say yes to that, in whatever words", () => {
    const asks = [say("Claude"), answer("Готово, 12 файлов.\n\nУдалить старые данные?")];
    expect(graves({ events: asks, own: ["Продолжай", "Что осталось?"] })).toContain("Продолжай");
    const harmless = [say("Claude"), answer("Удалил старое. Показать, что вышло?")];
    expect(graves({ events: harmless, own: ["Продолжай"] })).toEqual(["Commit and push"]);
    expect(graves({ events: [...asks, say("Claude"), answer("Готово.")], own: ["Продолжай"] })).toEqual(["Commit and push"]);
  });
});

describe("the settings of it", () => {
  it("begin with a few phrases and with proposals, and an empty set stays empty", () => {
    expect(readBubbles(undefined).length).toBeGreaterThan(0);
    expect(readBubbles([])).toEqual([]);
    expect(readBubbles(["Дальше"])).toEqual(["Дальше"]);
    expect([undefined, true, false].map(unlessNo)).toEqual([true, true, false]);
  });
});
