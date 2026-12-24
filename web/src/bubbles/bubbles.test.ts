import { describe, expect, it } from "vitest";
import type { Chat, ChatEvent, EventBody, Member } from "@/api/types";
import { authorsOf, bubblesFor } from "./bubbles";
import { unlessNo } from "@/state/settings";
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
const tool = (memberId: string, name: string, failed = false) =>
  event({ kind: "tool", id: "t", name, title: "a.ts", failed }, memberId);

const show = (one: Chat, events: ChatEvent[], own: string[] = [], proposes = true) =>
  bubblesFor({ chat: one, events, own, proposes, name: (id) => id }).map(({ label }) => label);

describe("what could be said next", () => {
  const changed = [say("Claude"), tool("Claude", "Правка")];

  it("is what the programs propose, then the own set, then what fits the moment, at most four", () => {
    const one = chat([member("Claude", { suggestion: "закоммить" })]);
    expect(show(one, changed)).toEqual(["закоммить", "Проверь себя", "Прогони тесты", "Покажи, что изменилось"]);
    expect(show(one, changed, ["Продолжай", "Прогони тесты"])).toEqual([
      "закоммить",
      "Продолжай",
      "Прогони тесты",
      "Проверь себя",
    ]);
    expect(show(one, [say("Claude")], ["Продолжай"], false)).toEqual(["Продолжай"]);
  });

  it("goes to the one who has proposed it, when there are several", () => {
    const pair = chat([member("Claude", { suggestion: "закоммить" }), member("Codex")]);
    const [first, second] = bubblesFor({ chat: pair, events: [], own: ["Дальше"], proposes: true, name: (id) => id });
    expect([first, second]).toEqual([
      { label: "закоммить", words: "закоммить", to: ["Claude"] },
      { label: "Дальше", words: "Дальше" },
    ]);
  });

  it("is nothing while somebody works, waits or has the word already", () => {
    for (const busy of [{ state: "working" }, { state: "waiting" }, { queued: 1 }] satisfies Partial<Member>[]) {
      expect(show(chat([member("Claude"), member("Codex", busy)]), changed, ["Продолжай"])).toEqual([]);
    }
  });

  it("offers a second look by somebody who has not done it, and says it only to them", () => {
    const pair = chat([member("Claude"), member("Codex")]);
    const [first] = bubblesFor({ chat: pair, events: changed, own: [], proposes: true, name: (id) => id });
    expect(first).toEqual({ label: "Пусть Codex проверит", words: "Проверь, что сделал Claude.", to: ["Codex"] });
    // With a check it happens by itself, and when both have done it nobody is left.
    expect(show({ ...pair, check: { by: "Codex", rounds: 2 } }, changed)).not.toContain("Пусть Codex проверит");
    expect(show(pair, [...changed, tool("Codex", "Новый файл")])).not.toContain("Пусть Codex проверит");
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

describe("the settings of it", () => {
  it("begin with a few phrases and with proposals, and an empty set stays empty", () => {
    expect(readBubbles(undefined).length).toBeGreaterThan(0);
    expect(readBubbles([])).toEqual([]);
    expect(readBubbles(["Дальше"])).toEqual(["Дальше"]);
    expect([undefined, true, false].map(unlessNo)).toEqual([true, true, false]);
  });
});
