import { describe, expect, it } from "vitest";
import { skillAddress, whereIs } from "./where";

describe("the address of a skill", () => {
  it("leads to the text, to the history and to one version, whatever letters are in the name", () => {
    for (const id of ["yours:ux-copy", "yours:Порядок", "a/b?c#d", "100%", "yours:goal.md"]) {
      expect(whereIs(skillAddress(id))).toEqual({ id, view: "text", version: undefined });
      expect(whereIs(skillAddress(id, "history"))).toEqual({ id, view: "history", version: undefined });
      expect(whereIs(skillAddress(id, "version", "12"))).toEqual({ id, view: "version", version: "12" });
    }
    expect(whereIs(skillAddress())).toEqual({ id: undefined, view: "text", version: undefined });
  });

  it("has no dot, because the Mac would look for a file with that name after a reload", () => {
    expect(skillAddress("yours:goal.md")).toBe("/skills/yours%3Agoal%2Emd");
    expect(new URL(`http://gorynych.localhost${skillAddress("yours:goal.md")}`).pathname).not.toContain(".");
  });

  it("does not break on one that was written by hand", () => {
    expect(whereIs("/skills/100%")).toEqual({ id: "100%", view: "text", version: undefined });
    expect(whereIs("/skills/")).toEqual({ id: undefined, view: "text", version: undefined });
    expect(whereIs("/skills/a/other/12").view).toBe("text");
  });
});
