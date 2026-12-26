import { describe, expect, it } from "vitest";
import { experiments, icons, usualPalettes } from "@/state/look";
import { deedIds } from "./deeds";
import { deedOf, nameOf, rewards } from "./rewards";

/** What was in the wardrobe before anything came with a deed. */
const OPEN = {
  icon: ["heads", "hats", "asleep", "cough", "fire", "stove", "hut", "dark", "dots", "prince", "egg"],
  palette: [...usualPalettes, "newyear", "aurora", "stove", "forest", "lake", "village", "mine", "birch"],
} as const;

describe("what comes with the deeds", () => {
  it("is one thing for each, and never the same one twice", () => {
    const things = deedIds.map((id) => `${rewards[id].kind} ${rewards[id].name}`);
    expect(new Set(things).size).toBe(deedIds.length);
    for (const id of deedIds) {
      const { kind, name } = rewards[id];
      expect(kind === "icon" ? icons : experiments).toContain(name);
      expect(deedOf(kind, name)).toBe(id);
      expect(nameOf(rewards[id])).not.toBe("");
    }
  });

  it("takes nothing away that was open to everybody", () => {
    for (const kind of ["icon", "palette"] as const) for (const name of OPEN[kind]) expect(deedOf(kind, name), name).toBeUndefined();
  });
});
