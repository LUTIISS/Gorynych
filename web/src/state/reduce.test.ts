import { describe, expect, it } from "vitest";
import type { Account, Chat, ChatEvent, EventBody, Live, Login, Push, Repeat, Session, State } from "@/api/types";
import { applyPush, type Data, emptyData, isOutdated, mergeEvents } from "./reduce";

const state: State = {
  accounts: [],
  projects: [],
  sources: [],
  bounds: { everywhere: {}, projects: {}, chats: {} },
  chats: [],
  roles: [],
  repeats: [],
  begun: [],
  logins: [],
  settings: {},
  language: "ru",
  voice: { ready: false, size: 0 },
  terminal: [],
  left: [],
};

function event(seq: number, body: EventBody = { kind: "answer", text: `№${seq}` }, memberId = "m1"): ChatEvent {
  return { seq, chatId: "c1", memberId, at: "2026-12-23T10:00:00Z", body };
}

function snapshot(lastSeq: number, live: Live[] = []): Push {
  return { type: "snapshot", state, live, lastSeq };
}

function piece(block: number, at: number, text: string, memberId = "m1"): Push {
  return { type: "live", chatId: "c1", memberId, block, at, text };
}

/** Applies all of them and fails the test if any reports a gap. */
function run(data: Data, ...pushes: Push[]): Data {
  return pushes.reduce((current, push) => {
    const applied = applyPush(current, push);
    expect(applied.gap, `gap at ${JSON.stringify(push)}`).toBe(false);
    return applied.data;
  }, data);
}

const opened: Data = {
  ...emptyData,
  history: { c1: { events: [], more: false, loaded: true, status: "idle" } },
};

const seqs = (data: Data) => data.history.c1?.events.map(({ seq }) => seq);

describe("stored events", () => {
  it("keeps every event once and in order", () => {
    const data = run(
      opened,
      snapshot(3),
      { type: "event", event: event(4) },
      { type: "event", event: event(6) },
      { type: "event", event: event(4) },
      { type: "event", event: event(5) },
    );
    expect(seqs(data)).toEqual([4, 5, 6]);
    expect(data.cursor).toBe(6);
  });

  it("does not collect events of a chat that has not been opened", () => {
    const data = run(emptyData, snapshot(3), { type: "event", event: event(4) });
    expect(data.history).toEqual({});
    expect(data.cursor).toBe(4);
  });

  it("starts the cursor at the first snapshot", () => {
    expect(run(emptyData, snapshot(41)).cursor).toBe(41);
  });

  it("keeps the cursor on a later snapshot until the missed events have come", () => {
    const before = run(opened, snapshot(3), { type: "event", event: event(4) });
    const back = run(before, snapshot(9));
    expect(back.cursor).toBe(4);
    const caughtUp = run(back, { type: "event", event: event(7) }, { type: "event", event: event(9) });
    expect(seqs(caughtUp)).toEqual([4, 7, 9]);
    expect(caughtUp.cursor).toBe(9);
  });

  it("forgets what it holds when the storage on the Mac was replaced", () => {
    const before = run(opened, snapshot(30), { type: "event", event: event(31) });
    const back = run(before, snapshot(2));
    expect(back.cursor).toBe(2);
    expect(back.history).toEqual({});
  });

  it("reads the chats anew when more has come meanwhile than the Mac tells one by one", () => {
    const before = run(opened, snapshot(3), { type: "event", event: event(4) });
    const back = run(before, { type: "snapshot", state, live: [], lastSeq: 90_000, anew: true });
    expect(back.cursor).toBe(90_000);
    expect(back.history).toEqual({});
  });
});

describe("a chat in which the person has gone back", () => {
  const chat = (turned: number, rev: number) => ({ id: "c1", rev, turned }) as Chat;
  const back: Push = { type: "chat", chat: chat(1, 2) };

  it("shows what it had until the new events have been read, and nothing in between", () => {
    const before = run(opened, snapshot(3), { type: "chat", chat: chat(0, 1) }, { type: "event", event: event(4) });
    expect(isOutdated(before, "c1")).toBe(false);
    const after = run(before, back, { type: "event", event: event(5) });
    expect(isOutdated(after, "c1")).toBe(true);
    expect(seqs(after)).toEqual([4]);
    expect(after.history.c1!.late!.map(({ seq }) => seq)).toEqual([5]);
    expect(after.cursor).toBe(5);
  });

  it("keeps the message that took the place of the old one on its way until then", () => {
    const outgoing = { key: "k", chatId: "c1", text: "Иначе", to: ["m1"], files: [], status: "sent", seq: 5, after: 3, instead: 4 } as const;
    const before = run({ ...opened, outbox: [{ ...outgoing, to: ["m1"], files: [] }] }, snapshot(3), { type: "chat", chat: chat(0, 1) });
    const after = run(before, back, { type: "event", event: event(5, { kind: "user", text: "Иначе", to: ["m1"] }) });
    expect(after.outbox).toHaveLength(1);
  });

  it("is seen after a while without a connection too, and a chat that nobody has opened is not read for it", () => {
    const missed = run(opened, { type: "snapshot", state: { ...state, chats: [chat(3, 9)] }, live: [], lastSeq: 3 });
    expect(isOutdated(missed, "c1")).toBe(true);
    expect(isOutdated(run(emptyData, back), "c1")).toBe(false);
  });
});

describe("a message on its way", () => {
  const outgoing = { key: "k", chatId: "c1", text: "Привет", to: ["m1"], status: "sending", after: 3 } as const;
  const copy = event(4, { kind: "user", text: "Привет", to: ["m1"] });

  it("gives way to its stored copy in the same step", () => {
    const data = run({ ...opened, outbox: [{ ...outgoing, to: ["m1"], files: [] }] }, snapshot(3), { type: "event", event: copy });
    expect(data.outbox).toEqual([]);
    expect(seqs(data)).toEqual([4]);
  });

  it("gives way even when the chat is not open any more", () => {
    const data = run({ ...emptyData, outbox: [{ ...outgoing, to: ["m1"], files: [] }] }, snapshot(3), { type: "event", event: copy });
    expect(data.outbox).toEqual([]);
  });
});

describe("a message that has to wait", () => {
  const sent = { key: "k", chatId: "c1", text: "Привет", to: ["m1"], files: [], after: 0 };
  const line = [{ id: "k", text: "Привет", to: ["m1"], at: "" }];
  const chat = (rev: number, more: Partial<Chat> = {}): Chat => ({
    id: "c1",
    rev,
    projectId: "p1",
    title: "Чат",
    createdAt: "",
    updatedAt: "",
    archived: false,
    unread: false,
    members: [],
    ...more,
  });

  it("is on its way no longer once it stands in the line, in the same step", () => {
    const data: Data = { ...opened, outbox: [{ ...sent, status: "sending" }] };
    expect(run(data, { type: "chat", chat: chat(1) }).outbox).toHaveLength(1);
    const after = run(data, { type: "chat", chat: chat(2, { line }) });
    expect([after.outbox, after.chats[0]!.line]).toEqual([[], line]);
  });

  it("is not told as undelivered when only the answer was lost", () => {
    const data: Data = { ...opened, outbox: [{ ...sent, status: "failed", problem: "Нет связи" }] };
    expect(run(data, { type: "snapshot", state: { ...state, chats: [chat(3, { line })] }, live: [], lastSeq: 0 }).outbox).toEqual([]);
  });
});

describe("merging pages of history", () => {
  const list = (...numbers: number[]) => numbers.map((seq) => event(seq));
  const merged = (a: ChatEvent[], b: ChatEvent[]) => mergeEvents(a, b).map(({ seq }) => seq);

  it("puts an older page in front", () => {
    expect(merged(list(5, 6), list(1, 3))).toEqual([1, 3, 5, 6]);
  });

  it("joins a page that overlaps what the stream has already brought", () => {
    expect(merged(list(5, 6, 7), list(3, 4, 5, 6))).toEqual([3, 4, 5, 6, 7]);
  });

  it("returns the same list when there is nothing new", () => {
    const held = list(1, 2, 3);
    expect(mergeEvents(held, list(2, 3))).toBe(held);
    expect(mergeEvents(held, [])).toBe(held);
  });
});

describe("the answer being written", () => {
  const text = (data: Data, member = "m1") => data.live[member]?.text;

  it("adds pieces one after another", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "При"), piece(0, 3, "вет"));
    expect(text(data)).toBe("Привет");
  });

  it("cuts a piece that overlaps what is already there", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "Привет"), piece(0, 4, "ет, мир"));
    expect(text(data)).toBe("Привет, мир");
  });

  it("ignores a piece that came twice", () => {
    const once = run(emptyData, snapshot(0), piece(0, 0, "Привет"));
    expect(run(once, piece(0, 0, "Привет"))).toBe(once);
    expect(run(once, piece(0, 2, "ив"))).toBe(once);
  });

  it("reports a gap and keeps what it has", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "Привет"));
    const applied = applyPush(data, piece(0, 9, "потеряно"));
    expect(applied).toEqual({ data, gap: true });
  });

  it("reports a gap when the beginning of a block was missed", () => {
    expect(applyPush(run(emptyData, snapshot(0)), piece(2, 5, "хвост")).gap).toBe(true);
  });

  it("counts places in UTF-16 units, as the core does", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "𝒜б"), piece(0, 3, "в"));
    expect(text(data)).toBe("𝒜бв");
  });

  it("goes when the finished block arrives as an event, and the next block starts from nothing", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "Первый"), { type: "event", event: event(1) });
    expect(text(data)).toBe("");
    expect(text(run(data, piece(1, 0, "Второй")))).toBe("Второй");
  });

  it("ignores a late piece of a finished block", () => {
    const data = run(emptyData, snapshot(0), piece(0, 0, "Первый"), { type: "event", event: event(1) });
    expect(run(data, piece(0, 6, " и ещё"))).toBe(data);
  });

  it("keeps the answers of two members apart", () => {
    const data = run(
      emptyData,
      snapshot(0),
      piece(0, 0, "Я Claude", "m1"),
      piece(0, 0, "Я Codex", "m2"),
      { type: "event", event: event(1, { kind: "answer", text: "Я Claude" }, "m1") },
    );
    expect(text(data, "m1")).toBe("");
    expect(text(data, "m2")).toBe("Я Codex");
  });

  it("is taken from the snapshot after a break, and a replayed answer does not wipe it", () => {
    const before = run(opened, snapshot(1), piece(3, 0, "Старый бл"));
    const live: Live = { chatId: "c1", memberId: "m1", block: 4, text: "Новый" };
    const back = run(before, snapshot(5, [live]), { type: "event", event: event(5) });
    expect(text(back)).toBe("Новый");
    expect(text(run(back, piece(4, 5, " блок")))).toBe("Новый блок");
  });

  it("is not wiped by an event that came twice", () => {
    const finished: Push = { type: "event", event: event(1) };
    const data = run(emptyData, snapshot(0), piece(0, 0, "Первый"), finished, piece(1, 0, "Второй"), finished);
    expect(text(data)).toBe("Второй");
  });

  it("disappears at the end of the turn", () => {
    const end: Push = { type: "event", event: event(1, { kind: "turn", status: "stopped" }) };
    expect(run(emptyData, snapshot(0), piece(0, 0, "Не дого"), end).live).toEqual({});
  });
});

describe("what a member is doing right now", () => {
  const tool = { id: "t1", name: "Bash", title: "pnpm test" };
  const start: Push = { type: "live_tool", chatId: "c1", memberId: "m1", tool };

  it("is shown before any text", () => {
    const data = run(emptyData, snapshot(0), start);
    expect(data.live.m1?.tool).toEqual(tool);
    expect(run(data, piece(6, 0, "Готово")).live.m1).toMatchObject({ text: "Готово", block: 6, tool });
  });

  it("goes when the finished action arrives, so it is never shown twice", () => {
    const done: Push = { type: "event", event: event(1, { kind: "tool", ...tool, failed: false }) };
    expect(run(emptyData, snapshot(0), start, done).live.m1?.tool).toBeUndefined();
  });

  it("goes when the core says so", () => {
    const stop: Push = { type: "live_tool", chatId: "c1", memberId: "m1", tool: null };
    expect(run(emptyData, snapshot(0), start, stop).live.m1?.tool).toBeUndefined();
    expect(run(emptyData, snapshot(0), stop).live).toEqual({});
  });
});

describe("everything else", () => {
  const chat: Chat = {
    id: "c1",
    rev: 1,
    projectId: "p1",
    title: "Чат",
    createdAt: "2026-12-23T10:00:00Z",
    updatedAt: "2026-12-23T10:00:00Z",
    archived: false,
    unread: false,
    members: [
      {
        id: "m1",
        chatId: "c1",
        accountId: "claude/own",
        provider: "claude",
        accountName: "Личный",
        mode: "program",
        state: "idle",
        queued: 0,
      },
    ],
  };

  it("replaces a chat in place and adds an unknown one", () => {
    const data = run(emptyData, snapshot(0), { type: "chat", chat }, { type: "chat", chat: { ...chat, rev: 2, title: "Новое" } });
    expect(data.chats.map(({ title }) => title)).toEqual(["Новое"]);
  });

  it("takes the boundaries as a whole, so that what is not set any more is gone", () => {
    const known = { everywhere: { finish: "commit" as const }, projects: {}, chats: { menu: { words: "Коротко" } } };
    const first = run(emptyData, { type: "bounds", bounds: known });
    expect(first.bounds).toEqual(known);
    expect(run(first, { type: "bounds", bounds: { ...known, chats: {} } }).bounds.chats).toEqual({});
    expect(run(first, snapshot(1)).bounds, "after a break they come with everything else").toEqual(state.bounds);
  });

  it("forgets an erased chat with everything it held of it", () => {
    const waiting: Data["outbox"] = [
      { key: "k", chatId: "c1", text: "Не успело", to: ["m1"], status: "failed", after: 0 },
      { key: "l", chatId: "c2", text: "Другое", to: ["m2"], status: "failed", after: 0 },
    ];
    const data = run(
      { ...opened, outbox: waiting },
      snapshot(0),
      { type: "chat", chat },
      { type: "chat", chat: { ...chat, id: "c2" } },
      { type: "chat_gone", id: "c1" },
    );
    expect(data.chats.map(({ id }) => id)).toEqual(["c2"]);
    expect(data.history).toEqual({});
    expect(data.outbox.map(({ key }) => key)).toEqual(["l"]);
  });

  it("drops a sign-in that was called off elsewhere", () => {
    const login: Login = { id: "l1", rev: 1, accountId: "claude/work", step: "open_link", wantsCode: true };
    const data = run(emptyData, snapshot(0), { type: "login", login }, { type: "login_gone", id: "l1" });
    expect(data.logins).toEqual([]);
  });

  it("keeps one sign-in per account, the last one", () => {
    const login = (id: string, rev: number, accountId: string, step: Login["step"]): Push => ({
      type: "login",
      login: { id, rev, accountId, step, wantsCode: false },
    });
    const data = run(
      emptyData,
      snapshot(0),
      login("l1", 1, "claude/work", "failed"),
      login("l2", 2, "codex/own", "show_code"),
      login("l3", 4, "claude/work", "starting"),
      // Late words about the try that has been replaced.
      login("l1", 3, "claude/work", "open_link"),
    );
    expect(data.logins.map(({ id, step }) => [id, step])).toEqual([
      ["l2", "show_code"],
      ["l3", "starting"],
    ]);
  });

  it("does not let an older copy of a chat or an account hide the newer one, whichever comes last", () => {
    const [member] = chat.members;
    const working: Chat = { ...chat, rev: 9, members: [{ ...member!, state: "working" }] };
    const account: Account = {
      id: "claude/own",
      rev: 9,
      provider: "claude",
      name: "Основная",
      own: true,
      status: "ready",
      limits: [],
      models: [],
    };
    const data = run(
      emptyData,
      snapshot(0),
      { type: "chat", chat: working },
      { type: "chat", chat: { ...chat, rev: 8 } },
      { type: "account", account },
      { type: "account", account: { ...account, rev: 8, status: "checking" } },
    );
    expect(data.chats).toEqual([working]);
    expect(data.accounts).toEqual([account]);
  });

  it("takes a snapshot as it is, even with smaller numbers", () => {
    const before = run(emptyData, snapshot(0), { type: "chat", chat: { ...chat, rev: 9, title: "Старое" } });
    const now = { ...state, chats: [{ ...chat, rev: 1 }] };
    expect(run(before, { type: "snapshot", state: now, live: [], lastSeq: 0 }).chats[0]!.title).toBe("Чат");
  });

  it("forgets the repeats of a chat that is erased, because the Mac does not tell about them", () => {
    const repeat = (id: string, chatId: string): Repeat => ({
      id,
      chatId,
      text: "Прогони тесты",
      to: ["m1"],
      rule: { kind: "every", minutes: 60 },
      on: true,
    });
    const repeats = [repeat("r1", "c1"), repeat("r2", "c2")];
    const data = run(emptyData, snapshot(0), { type: "repeats", repeats }, { type: "chat_gone", id: "c1" });
    expect(data.repeats).toEqual([repeats[1]]);
  });

  it("keeps the overview of every project apart, the last one that has come", () => {
    const digest = (text: string) => ({ lately: [{ text }], next: [], remember: [] });
    const { data } = [
      { type: "digest", projectId: "a", digest: digest("старое") } as const,
      { type: "digest", projectId: "b", digest: digest("другое") } as const,
      { type: "digest", projectId: "a", digest: digest("новое") } as const,
    ].reduce((held, push) => applyPush(held.data, push), { data: emptyData, gap: false });
    expect(data.digests.a?.lately[0]?.text).toBe("новое");
    expect(data.digests.b?.lately[0]?.text).toBe("другое");
  });

  it("has what is open in a terminal as it was told last, also after the connection was missing", () => {
    const session = (id: string): Session => ({ provider: "claude", accountId: "a", id, title: id, folder: "/p", at: "", live: "idle" });
    const data = run(emptyData, snapshot(1), { type: "terminal", sessions: [session("a"), session("b")] });
    expect(data.terminal.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(run(data, { type: "terminal", sessions: [session("b")] }).terminal.map(({ id }) => id)).toEqual(["b"]);
    expect(run(data, snapshot(2)).terminal).toEqual([]);
  });

  it("knows which language the Mac speaks, from the first moment and after every change", () => {
    expect(emptyData.language).toBeUndefined();
    expect(run(emptyData, snapshot(0)).language).toBe("ru");
    const data = run(emptyData, snapshot(0), { type: "settings", settings: { language: "system" }, language: "en" });
    expect([data.language, data.settings]).toEqual(["en", { language: "system" }]);
  });

  it("does not break on a message from a newer core", () => {
    const data = run(emptyData, snapshot(0));
    expect(applyPush(data, { type: "weather" } as unknown as Push)).toEqual({ data, gap: false });
  });
});
