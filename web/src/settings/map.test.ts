import { describe, expect, it } from "vitest";
import { groups, icons, movedTo, sectionAt, settingsAddress } from "./map";

const all = groups.flatMap(({ sections }) => [...sections]);

describe("the sections of the settings", () => {
  it("stand in one group each, and each has its picture", () => {
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(icons).toSorted()).toEqual(all.toSorted());
  });

  it("have an address of their own, and are found by it", () => {
    for (const section of all) {
      const address = settingsAddress(section);
      if (address.startsWith("/settings/")) expect(sectionAt(address), address).toBe(section);
      // A place with more in it than settings keeps its own address, so there are never two of them.
      else expect(sectionAt(`/settings/${section}`)).toBeUndefined();
    }
    expect(settingsAddress("look", "theme")).toBe("/settings/look#theme");
    expect(["/settings", "/settings/", "/settings/nowhere", "/chat/look"].map(sectionAt)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("are found by the links from the time when all of them were one page", () => {
    const old = ["look", "chats", "bounds", "context", "terminal", "roles", "skills", "bubbles", "clock", "voice", "notices", "keys", "copies", "app", "health"];
    expect(old.filter((id) => movedTo(`#${id}`) === undefined)).toEqual([]);
    expect([movedTo("#bubbles"), movedTo("#health"), movedTo(""), movedTo("#nonsense")]).toEqual(["replies", "state", undefined, undefined]);
  });
});
