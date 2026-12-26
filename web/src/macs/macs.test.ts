import { describe, expect, it } from "vitest";
import type { Chat, ChatEvent, OtherMac, Project, Push } from "@/api/types";
import { arrange, placeName } from "@/lib/chats";
import { applyPush, type Data, emptyData } from "@/state/reduce";
import { text } from "@/text";
import { everyProject, ownChats } from "./everywhere";
import { isElsewhere, macOf } from "./mark";
import { howWords } from "./words";

const chat = (id: string, projectId: string, more: Partial<Chat> = {}) =>
  ({ id, projectId, title: id, updatedAt: "2026-12-25T10:00:00Z", members: [], archived: false, unread: false, rev: 1, ...more }) as unknown as Chat;
const event = (chatId: string, seq: number, text = "да"): ChatEvent => ({ seq, chatId, memberId: "~mini~m", at: "", body: { kind: "answer", text } });

const mini: OtherMac = { id: "mini", name: "Mac mini", address: "", state: "here", rev: 1, projects: [{ id: "~mini~p", name: "Блог" }], roles: [] };
const here: Project = { id: "p", name: "Сайт", path: "/p" };

const after = (data: Data, ...pushes: Push[]) => pushes.reduce((held, push) => applyPush(held, push).data, data);
const state = { accounts: [], projects: [here], sources: [], chats: [chat("c", "p")], roles: [], repeats: [], logins: [], settings: {}, voice: {}, terminal: [] };
const snapshot = { type: "snapshot", state, live: [], lastSeq: 7 } as unknown as Push;
const whole = (more: Partial<OtherMac> = {}): Push => ({ type: "mac", mac: { ...mini, ...more, chats: [chat("~mini~c", "~mini~p")], live: [] } });
const there = (push: Extract<Push, { type: "there" }>["push"]): Push => ({ type: "there", mac: "mini", push });

describe("another Mac in the page", () => {
  it("has a mark on everything that is its own", () => {
    expect([macOf("~mini~c"), macOf("c"), macOf("~mini~"), isElsewhere("~mini~c")]).toEqual(["mini", undefined, undefined, true]);
  });

  it("stands among the chats of this one, and goes with everything that it has brought", () => {
    const data = after(emptyData, snapshot, whole());
    expect(data.chats.map(({ id }) => id)).toEqual(["c", "~mini~c"]);
    expect(everyProject(data).map(({ name, mac }) => [name, mac?.name])).toEqual([["Сайт", undefined], ["Блог", "Mac mini"]]);
    expect(everyProject(data)).toBe(everyProject(data));
    expect(ownChats(data).map(({ id }) => id)).toEqual(["c"]);
    expect(placeName(data.chats[1]!, everyProject(data))).toBe("Блог, Mac mini");
    // A project without a chat is a line of the list only when it is here.
    const { groups } = arrange([], everyProject(data));
    expect(groups.map(({ projectId }) => projectId)).toEqual(["p"]);
    const gone = after(data, { type: "mac_gone", id: "mini" });
    expect([gone.chats.map(({ id }) => id), gone.macs]).toEqual([["c"], []]);
  });

  it("stays while this Mac is asked for everything once more", () => {
    const data = after(emptyData, snapshot, whole(), snapshot);
    expect(data.chats.map(({ id }) => id)).toEqual(["c", "~mini~c"]);
  });

  it("counts its words by itself, and ours are not lost by it", () => {
    const opened = after(emptyData, snapshot, whole());
    const held = { events: [event("~mini~c", 900)], more: false, loaded: true, status: "idle" as const };
    const data = after({ ...opened, history: { "~mini~c": held } }, there({ type: "event", event: event("~mini~c", 901) }));
    expect(data.history["~mini~c"]!.events.map(({ seq }) => seq)).toEqual([900, 901]);
    expect(data.cursor).toBe(7);
    // It begins to count anew, and what was read of it is asked for again.
    expect(after(data, whole()).history["~mini~c"]).toBeDefined();
    expect(after(data, whole({ rev: 2 })).history["~mini~c"]).toBeUndefined();
  });

  it("tells of one thing at a time", () => {
    const data = after(emptyData, snapshot, whole(), there({ type: "chat", chat: chat("~mini~d", "~mini~p") }), there({ type: "projects", projects: [] }));
    expect(data.chats.map(({ id }) => id)).toEqual(["c", "~mini~c", "~mini~d"]);
    expect(data.macs[0]!.projects).toEqual([]);
    expect(after(data, there({ type: "chat_gone", id: "~mini~c" })).chats.map(({ id }) => id)).toEqual(["c", "~mini~d"]);
  });
});

it("an opened line is told as such, and a Mac that sleeps as before", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  expect(howWords({ state: "away", opened: true }, now)).toBe(text.macs.states.opened);
  expect(howWords({ state: "away", since: "2026-12-26T11:00:00Z", opened: true }, now)).toBe(text.macs.states.opened);
  expect(howWords({ state: "away" }, now)).toBe(text.macs.states.away);
  expect(text.macs.openedText("mac.example")).toContain("mac.example");
});
