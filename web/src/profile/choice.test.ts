import { describe, expect, it } from "vitest";
import type { ProfileInside, ProfileItem } from "@/api/types";
import { asked, counted, firstChoice, howMuch, keyOf, NEVER, sorted, toggled } from "./choice";
import { button, takenWords } from "./words";

const item = (part: ProfileItem["part"], id: string, more: Partial<ProfileItem> = {}): ProfileItem => ({ part, id, how: "new", there: null, ...more });

const inside: ProfileInside = {
  id: "i",
  at: "2026-12-20T10:00:00Z",
  own: false,
  items: [
    item("phrases", "Запушь"),
    item("phrases", "Дальше", { how: "same" }),
    item("phrases", NEVER, { there: { count: 3 } }),
    item("roles", "Редактор", { how: "differs" }),
    item("skills", "tidy", { careful: true }),
    item("look", "theme"),
    item("chats", "mode", { careful: true, how: "differs" }),
    item("allowed", "github/push", { careful: true }),
  ],
};

describe("what is taken from a profile", () => {
  it("is what is new here, and nothing that opens a door or stands here in other words", () => {
    expect([...firstChoice(inside)]).toEqual(["phrases Запушь", `phrases ${NEVER}`, "look theme"]);
  });

  it("is shown by part, and what one has to read stands apart", () => {
    const { groups, careful, same } = sorted(inside);
    expect(groups.map(({ part, items }) => [part, items.length])).toEqual([["phrases", 2], ["roles", 1], ["look", 1]]);
    expect(careful.map(keyOf)).toEqual(["skills tidy", "chats mode", "allowed github/push"]);
    expect(same).toBe(1);
  });

  it("can be changed for one thing and for a whole part", () => {
    const { groups } = sorted(inside);
    const first = firstChoice(inside);
    expect(howMuch(first, groups[0]!.items)).toBe("all");
    const without = toggled(first, groups[0]!.items, false);
    expect([howMuch(without, groups[0]!.items), [...without]]).toEqual(["none", ["look theme"]]);
    const one = toggled(without, [groups[0]!.items[0]!], true);
    expect(howMuch(one, groups[0]!.items)).toBe("some");
    expect(asked(one, inside)).toEqual([["phrases", "Запушь"], ["look", "theme"]]);
  });

  it("is said on the button before it is taken", () => {
    const first = firstChoice(inside);
    // What is never to be offered is no phrase that comes.
    expect(counted(first, inside)).toEqual([["phrases", 1], ["look", 1]]);
    expect(button(first, inside)).toBe("Взять 1 фразу и вид");
    expect(button(toggled(first, inside.items, true), inside)).toBe("Взять выбранное");
    expect(button(new Set(), inside)).toBe("Взять");
    expect(takenWords({ phrases: 12, roles: 3, look: 2 })).toBe("12 фраз, 3 роли и вид");
  });
});
