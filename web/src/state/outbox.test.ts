import { describe, expect, it } from "vitest";
import type { ChatEvent } from "@/api/types";
import { type Outgoing, undelivered } from "./outbox";

const stored = (seq: number, text: string, to = ["m1", "m2"]): ChatEvent => ({
  seq,
  chatId: "c1",
  at: "2026-12-23T10:00:00Z",
  body: { kind: "user", text, to },
});

const message = (key: string, text: string, more: Partial<Outgoing> = {}): Outgoing => ({
  key,
  chatId: "c1",
  text,
  to: ["m1", "m2"],
  status: "sending",
  after: 10,
  ...more,
});

const keys = (outbox: Outgoing[], events: ChatEvent[]) => undelivered(outbox, events).map(({ key }) => key);

describe("messages on their way", () => {
  it("stay until the stored copy arrives", () => {
    expect(keys([message("a", "Привет")], [])).toEqual(["a"]);
    expect(keys([message("a", "Привет")], [stored(11, "Привет")])).toEqual([]);
  });

  it("are recognised whatever the order of the members", () => {
    expect(keys([message("a", "Привет")], [stored(11, "Привет", ["m2", "m1"])])).toEqual([]);
    expect(keys([message("a", "Привет")], [stored(11, "Привет", ["m1"])])).toEqual(["a"]);
  });

  it("are not confused with the same words said earlier", () => {
    expect(keys([message("a", "да")], [stored(9, "да")])).toEqual(["a"]);
  });

  it("take one stored copy each when the same words are sent twice", () => {
    const outbox = [message("a", "да"), message("b", "да")];
    expect(keys(outbox, [stored(11, "да")])).toEqual(["b"]);
    expect(keys(outbox, [stored(11, "да"), stored(12, "да")])).toEqual([]);
  });

  it("trust the number from the Mac more than the content", () => {
    const outbox = [message("failed", "да", { status: "failed" }), message("again", "да", { status: "sent", seq: 11 })];
    expect(keys(outbox, [stored(11, "да")])).toEqual(["failed"]);
  });

  it("are not confused with the same words in another chat", () => {
    expect(keys([message("a", "да", { chatId: "c2" })], [stored(11, "да")])).toEqual(["a"]);
  });

  it("disappear when a message marked as failed did reach the Mac", () => {
    expect(keys([message("a", "Привет", { status: "failed" })], [stored(14, "Привет")])).toEqual([]);
  });
});
