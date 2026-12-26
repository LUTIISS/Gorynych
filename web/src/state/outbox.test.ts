import { describe, expect, it } from "vitest";
import type { Attachment, ChatEvent } from "@/api/types";
import { type Outgoing, undelivered } from "./outbox";

const stored = (seq: number, text: string, to = ["m1", "m2"], files?: Attachment[]): ChatEvent => ({
  seq,
  chatId: "c1",
  at: "2026-12-23T10:00:00Z",
  body: { kind: "user", text, to, files },
});

const file = (id: string): Attachment => ({ id, name: `${id}.png`, size: 1 });

const message = (key: string, text: string, more: Partial<Outgoing> = {}): Outgoing => ({
  key,
  chatId: "c1",
  text,
  to: ["m1", "m2"],
  files: [],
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

  it("are the same list when nothing of it has come, or every message in another chat would have this one drawn anew", () => {
    const outbox = [message("a", "да")];
    expect(undelivered(outbox, [stored(11, "нет")])).toBe(outbox);
  });

  it("without words are told apart by their files", () => {
    const outbox = [message("a", "", { files: [file("one")] }), message("b", "", { files: [file("two")] })];
    expect(keys(outbox, [stored(11, "", undefined, [file("two")])])).toEqual(["a"]);
  });

  it("are not taken for the same words from another device while they still wait here", () => {
    const outbox = [
      message("waits", "да", { status: "waiting" }),
      // One of its files has not arrived, so it cannot have gone.
      message("broken", "да", { status: "failed", files: undefined }),
    ];
    expect(keys(outbox, [stored(11, "да"), stored(12, "да")])).toEqual(["waits", "broken"]);
  });

  it("disappear when a message marked as failed did reach the Mac", () => {
    expect(keys([message("a", "Привет", { status: "failed" })], [stored(14, "Привет")])).toEqual([]);
  });
});
