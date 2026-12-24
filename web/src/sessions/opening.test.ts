import { describe, expect, it } from "vitest";
import type { Opening } from "@/api/calls";
import { Problem } from "@/api/request";
import type { Chat, Session } from "@/api/types";
import { createOpener } from "./opening";
import { keyOf } from "./sessions";

const session = (id: string): Session => ({
  provider: "claude",
  accountId: "claude/own",
  id,
  title: id,
  folder: "/p",
  at: "2026-12-24T10:00:00Z",
});

const chat = (id: string) => ({ id, members: [] }) as unknown as Chat;

/** A pretend Mac: the test says when and what it answers. */
function desk() {
  const asked: { opening: Opening; answer(chat: Chat): void; refuse(words: string): void }[] = [];
  const here: string[] = [];
  let keys = 0;
  const opener = createOpener({
    open: (opening) =>
      new Promise((resolve, reject) =>
        asked.push({ opening, answer: resolve, refuse: (words) => reject(new Problem("refused", words)) }),
      ),
    newKey: () => `key-${(keys += 1)}`,
    mode: () => "auto",
    opened: ({ id }, { id: chatId }) => here.push(`${id} in ${chatId}`),
  });
  return { opener, asked, here };
}

describe("opening a conversation", () => {
  it("names nobody when only the same subscription goes on, so that the Mac never opens it twice", async () => {
    const { opener, asked, here } = desk();
    const opened = opener.open(session("a"));
    expect(opener.now.get()).toEqual({ busy: keyOf(session("a")) });
    // It works as in every new chat, and not as the terminal was set up.
    expect(asked[0]!.opening).toEqual({ key: "key-1", provider: "claude", accountId: "claude/own", id: "a", mode: "auto" });
    asked[0]!.answer(chat("new"));
    expect((await opened)?.id).toBe("new");
    expect(here).toEqual(["a in new"]);
    expect(opener.now.get()).toEqual({});
  });

  it("names those that were chosen, each with a mode of its own", async () => {
    const { opener, asked } = desk();
    void opener.open(session("a"), [{ accountId: "codex/own", mode: "plan" }]);
    expect(asked[0]!.opening.members).toEqual([{ accountId: "codex/own", mode: "plan" }]);
    expect(asked[0]!.opening).not.toHaveProperty("mode");
  });

  it("does one thing at a time, and an impatient press does nothing", async () => {
    const { opener, asked } = desk();
    const first = opener.open(session("a"));
    expect(await opener.open(session("a"))).toBeUndefined();
    expect(await opener.open(session("b"))).toBeUndefined();
    expect(asked).toHaveLength(1);
    asked[0]!.answer(chat("new"));
    await first;
    void opener.open(session("b"));
    expect(asked).toHaveLength(2);
  });

  it("says at which one it has failed, and repeats the same wish under the same key", async () => {
    const { opener, asked } = desk();
    const first = opener.open(session("a"));
    asked[0]!.refuse("Папки больше нет");
    expect(await first).toBeUndefined();
    expect(opener.now.get()).toEqual({ problem: { of: keyOf(session("a")), words: "Папки больше нет" } });
    const again = opener.open(session("a"));
    expect(opener.now.get().problem).toBeUndefined();
    asked[1]!.refuse("Папки больше нет");
    await again;
    void opener.open(session("a"), [{ accountId: "codex/own" }]);
    expect(asked.map(({ opening }) => opening.key)).toEqual(["key-1", "key-1", "key-2"]);
  });

  it("opens the same one anew after it has been opened: that is another wish", async () => {
    const { opener, asked } = desk();
    const members = [{ accountId: "claude/own" }];
    const first = opener.open(session("a"), members);
    asked[0]!.answer(chat("one"));
    await first;
    void opener.open(session("a"), members);
    expect(asked.map(({ opening }) => opening.key)).toEqual(["key-1", "key-2"]);
  });

  it("forgets a problem that has been seen, and nothing else", async () => {
    const { opener, asked } = desk();
    const first = opener.open(session("a"));
    opener.forget();
    expect(opener.now.get().busy).toBeDefined();
    asked[0]!.refuse("Нет");
    await first;
    opener.forget();
    expect(opener.now.get()).toEqual({});
  });
});
