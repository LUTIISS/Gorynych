import { describe, expect, it } from "vitest";
import type { Chat, ChatEvent, EventBody, Member } from "@/api/types";
import { atHand } from "./at-hand";
import { lastTo, lastWords } from "./last-words";

const member = (id: string, state: Member["state"]) => ({ id, state, queued: 0 }) as Member;

function chat(id: string, hour: number, state: Member["state"], more: Partial<Chat> = {}): Chat {
  const updatedAt = `2026-12-25T${String(hour).padStart(2, "0")}:00:00Z`;
  return { id, title: id, members: [member(`${id}-1`, state)], updatedAt, unread: false, archived: false, ...more } as Chat;
}

const names = (chats: Chat[]) => atHand(chats).chats.map(({ id }) => id);

describe("what is at hand on the slate", () => {
  it("is whoever waits, then what has ended unseen, then who is at work, and the newest of each first", () => {
    const chats = [
      chat("quiet", 20, "idle", { outcome: "done" }),
      chat("works", 9, "working"),
      chat("works later", 12, "working"),
      chat("ended", 11, "idle", { unread: true, outcome: "done" }),
      chat("lost", 8, "idle", { unread: true, outcome: "failed" }),
      chat("waits", 7, "waiting"),
      chat("archived", 13, "waiting", { archived: true }),
      chat("thrown away", 14, "waiting", { deletedAt: "2026-12-25T14:00:00Z" }),
    ];
    expect(names(chats)).toEqual(["waits", "lost", "ended", "works later", "works"]);
    expect(atHand([chats[0]!]), "nothing to say").toEqual({ chats: [], more: 0 });
  });

  it("is never more than a glance, and a single one more is no word about it but itself", () => {
    const many = (n: number) => Array.from({ length: n }, (_, place) => chat(`${place}`, place, "working"));
    expect([5, 6, 7, 9].map((n) => [atHand(many(n)).chats.length, atHand(many(n)).more])).toEqual([[5, 0], [6, 0], [5, 2], [5, 4]]);
  });
});

const event = (body: EventBody): ChatEvent => ({ seq: 1, chatId: "c", at: "", body });

describe("the last words of a chat", () => {
  it("are read without the marks they were written with, and without code", () => {
    const answer = "## Готово\n\n- Починил `вход`, **тесты** зелёные.\n\n```ts\nconst a = 1;\n```\n> Осталось проверить.";
    const events = [event({ kind: "answer", text: "Раньше" }), event({ kind: "answer", text: answer }), event({ kind: "user", text: "Да", to: [] })];
    expect(lastWords(events)).toBe("Готово Починил вход, тесты зелёные. Осталось проверить.");
    expect(lastWords([])).toBeUndefined();
    expect(lastWords([event({ kind: "answer", text: "```\nвсё в коде" })])).toBeUndefined();
  });

  it("are answered to whom the person has spoken last, and to all when nobody of them is left", () => {
    const two = { members: [member("a", "idle"), member("b", "idle")] } as Chat;
    const said = (to: string[]) => [event({ kind: "user", text: "Дальше", to })];
    expect(lastTo(two, said(["b"]))).toEqual(["b"]);
    expect(lastTo(two, said(["gone"]))).toEqual(["a", "b"]);
    expect(lastTo(two, [])).toEqual(["a", "b"]);
  });
});
