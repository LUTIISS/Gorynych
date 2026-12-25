import { describe, expect, it } from "vitest";
import type { Chat, Sorting } from "@/api/types";
import { give, goalsOf, planOf, PROPOSED, tick } from "./plan";

const chat = (id: string, more: Partial<Chat> = {}): Chat =>
  ({ id, projectId: "me", archived: false, updatedAt: `2026-12-2${id.length}T10:00:00Z`, members: [], ...more }) as unknown as Chat;

const why = (chatId: string, folder?: string) => ({ chatId, written: 1, read: 0, folder });

const sorting: Sorting = {
  projectId: "me",
  places: [
    { path: "/me/site", name: "site", chats: [why("a"), why("bb", "/me/site-trees/one")] },
    { path: "/me/shop", name: "shop", projectId: "shop", chats: [why("ccc")] },
  ],
  stays: [
    { chatId: "dddd", among: ["site", "shop"] },
    { chatId: "eeeee", among: [] },
  ],
};
const chats = ["a", "bb", "ccc", "dddd", "eeeee"].map((id) => chat(id));

const shown = ({ piles, stays }: ReturnType<typeof planOf>) => ({
  piles: piles.map(({ name, cards }) => [name, ...cards.map(({ chat, goes }) => `${chat.id}${goes ? "" : " stays"}`)]),
  stays: stays.map(({ chat }) => chat.id),
});

describe("what goes where", () => {
  it("proposes everything that has a place, the freshest first, and asks for it in the words of the Mac", () => {
    const plan = planOf(sorting, chats, PROPOSED, []);
    expect(shown(plan)).toEqual({ piles: [["site", "bb", "a"], ["shop", "ccc"]], stays: ["eeeee", "dddd"] });
    expect(plan.moves).toEqual([
      { chatId: "bb", path: "/me/site", folder: "/me/site-trees/one" },
      { chatId: "a", path: "/me/site", folder: undefined },
      { chatId: "ccc", projectId: "shop", folder: undefined },
    ]);
    expect(goalsOf(plan.moves)).toBe(2);
  });

  it("leaves out whatever has gone meanwhile: into another project, into the archive, into the trash, for good", () => {
    const now = [chat("a", { projectId: "site" }), chat("bb", { archived: true }), chat("dddd", { deletedAt: "2026-12-25T10:00:00Z" }), chat("eeeee")];
    expect(shown(planOf(sorting, now, PROPOSED, []))).toEqual({ piles: [], stays: ["eeeee"] });
  });

  it("keeps a chat without its tick where it is, and still shows where it could go", () => {
    const one = planOf(sorting, chats, tick(PROPOSED, ["a"], false), []);
    expect(shown(one).piles[0]).toEqual(["site", "bb", "a stays"]);
    expect(one.moves.map(({ chatId }) => chatId)).toEqual(["bb", "ccc"]);
    expect(one.left).toEqual(["a"]);
    const none = tick(tick(PROPOSED, ["a", "bb", "ccc"], false), ["ccc"], true);
    expect(planOf(sorting, chats, none, []).moves.map(({ chatId }) => chatId)).toEqual(["ccc"]);
  });

  it("proposes nothing for a chat of which the person has said that it stays, and it goes all the same when they tick it now", () => {
    expect(planOf(sorting, chats, PROPOSED, ["a", "bb"]).moves.map(({ chatId }) => chatId)).toEqual(["ccc"]);
    const now = planOf(sorting, chats, tick(PROPOSED, ["a"], true), ["a", "bb"]);
    expect([now.moves.map(({ chatId }) => chatId), now.left]).toEqual([["a", "ccc"], ["bb"]]);
    expect(planOf(sorting, chats, give(PROPOSED, "dddd", "/me/shop"), ["dddd"]).moves).toHaveLength(4);
  });

  it("puts a chat where the person has said, with its tick, and takes that tick away again", () => {
    const given = give(tick(PROPOSED, ["dddd"], false), "dddd", "/me/shop");
    const plan = planOf(sorting, chats, given, []);
    expect(shown(plan)).toEqual({ piles: [["site", "bb", "a"], ["shop", "dddd", "ccc"]], stays: ["eeeee"] });
    expect(plan.moves.at(-2)).toEqual({ chatId: "dddd", projectId: "shop", folder: undefined });
    expect(planOf(sorting, chats, tick(given, ["dddd"], false), []).moves).toHaveLength(3);
    // The place may be gone when the Mac is asked again, and the chat is still there.
    expect(shown(planOf({ ...sorting, places: [] }, chats, given, [])).stays).toEqual(["eeeee", "dddd"]);
  });
});
