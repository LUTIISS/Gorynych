import { describe, expect, it } from "vitest";
import type { ChatEvent, EventBody, Member } from "@/api/types";
import { buildThread } from "@/thread/rounds";
import { asideOf, hasDeedsAfter, hasWritten } from "./aside";
import { isLaterAsked } from "./later-asked";

let seq = 0;
const add = (body: EventBody, memberId?: string): ChatEvent => ({ seq: ++seq, chatId: "c", memberId, at: "2026-12-24T10:00:00Z", body });
const say = (...to: string[]) => add({ kind: "user", text: "Почини", to });
const tool = (memberId: string, name: string, title: string, failed = false) => add({ kind: "tool", id: `${seq}`, name, title, failed }, memberId);
const end = (memberId: string) => add({ kind: "turn", status: "done" }, memberId);
const member = (id: string, state: Member["state"] = "idle") => ({ id, state }) as Member;

describe("what goes aside when the chat goes on from another place", () => {
  it("is every file that was changed from there on, each once, and no other", () => {
    const first = say("a");
    const second = say("a", "b");
    const events = [
      first,
      tool("a", "Правка", "before.ts"),
      end("a"),
      second,
      tool("a", "Правка", "a.ts, b.ts"),
      tool("b", "Edit", "a.ts"),
      tool("b", "Новый файл", "no.ts", true),
      tool("b", "Чтение", "read.ts"),
      end("a"),
      end("b"),
    ];
    const { files, hasCommands, later } = asideOf(buildThread(events), [member("a"), member("b")], second.seq);
    expect([files, hasCommands, later]).toEqual([["a.ts", "b.ts"], false, 0]);
    expect(asideOf(buildThread(events), [], first.seq).files).toEqual(["before.ts", "a.ts", "b.ts"]);
    expect(asideOf(buildThread(events), [], first.seq).later).toBe(1);
    expect(events.filter(hasWritten)).toHaveLength(3);
  });

  it("may have files to give back only when somebody has done more than look since then", () => {
    const first = say("a");
    const events = [first, tool("a", "Помощник", "Найти ошибку"), end("a")];
    const second = say("a");
    events.push(second, tool("a", "Чтение", "a.ts"), tool("a", "Web search", "a"), end("a"));
    const thread = buildThread(events);
    expect([first, second].map(({ seq }) => hasDeedsAfter(thread, seq))).toEqual([true, false]);
    const later = buildThread([...events, tool("a", "Command", "cargo fmt")]);
    expect(hasDeedsAfter(later, second.seq)).toBe(true);
  });

  it("has the files that the person has changed by hand since then", () => {
    const byHand = (title: string) => add({ kind: "tool", id: title, name: "Edit", title, failed: false });
    const [before, first, after] = [byHand("before.css"), say("a"), byHand("after.css")];
    expect(asideOf(buildThread([before, first, end("a"), after]), [], first.seq).files).toEqual(["after.css"]);
  });

  it("is only the one answer that is given anew, with everything that was said after it", () => {
    const question = say("a", "b");
    const events = [question, tool("a", "Правка", "mine.ts"), tool("b", "Правка", "other.ts"), end("a"), end("b")];
    expect(asideOf(buildThread(events), [], question.seq, "a").files).toEqual(["mine.ts"]);
    const later = [...events, say("b"), tool("b", "Command", "pnpm format"), end("b")];
    const aside = asideOf(buildThread(later), [], question.seq, "a");
    expect([aside.files, aside.hasCommands, aside.later]).toEqual([["mine.ts"], true, 1]);
  });

  it("stops whoever is at work there, and nobody who still answers something from before", () => {
    const first = say("a", "b");
    // The one that is still at the first message has not begun with this one.
    const second = say("a", "b");
    const events = [first, tool("a", "Чтение", "x"), tool("b", "Чтение", "x"), end("b"), second, tool("b", "Чтение", "y")];
    const members = [member("a", "working"), member("b", "waiting")];
    const stops = (seq: number, id?: string) => asideOf(buildThread(events), members, seq, id).stops.map(({ id }) => id);
    expect(stops(second.seq)).toEqual(["b"]);
    expect(stops(first.seq)).toEqual(["a", "b"]);
    expect(stops(first.seq, "b")).toEqual(["b"]);
    expect(asideOf(buildThread(events), [member("b")], second.seq).stops).toEqual([]);
  });

  it("knows who was asked something later and cannot be asked about an old message", () => {
    const first = say("a");
    const thread = buildThread([first, end("a"), say("a", "b"), end("a"), end("b")]);
    const isLater = (id: string, after: number) => isLaterAsked(thread, id, after);
    expect([isLater("b", first.seq), isLater("c", first.seq), isLater("b", seq)]).toEqual([true, false, false]);
  });
});
