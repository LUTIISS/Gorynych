import { describe, expect, it } from "vitest";
import type { Role } from "@/api/types";
import { gistOf, withMode, withRole } from "./roles";

const planner: Role = { id: "planner", name: "Планировщик", words: "Предлагай.", mode: "plan" };
const maker: Role = { id: "maker", name: "Исполнитель", words: "Делай.", mode: "edits" };
const critic: Role = { id: "critic", name: "Критик", words: "Спорь." };

describe("giving a part", () => {
  it("brings the mode of the part and takes it away again with it", () => {
    const planning = withRole({ mode: "auto" }, planner);
    expect(planning).toMatchObject({ role: "planner", mode: "plan" });
    expect(withRole(planning, maker)).toMatchObject({ role: "maker", mode: "edits" });
    // Neither a part without a mode nor no part at all leaves somebody planning.
    expect(withRole(planning, critic)).toMatchObject({ role: "critic", mode: "auto" });
    expect(withRole(withRole(planning, maker), undefined)).toEqual({ role: undefined, mode: "auto" });
  });

  it("leaves a mode alone that the person has chosen by hand", () => {
    expect(withRole(withMode({ mode: "auto" }, "ask"), planner)).toMatchObject({ role: "planner", mode: "ask" });
    // Also when it was chosen after the part, and the part changes once more.
    const changed = withMode(withRole({ mode: "auto" }, planner), "edits");
    expect(withRole(changed, undefined)).toMatchObject({ role: undefined, mode: "edits" });
  });

  it("does not take away what the person allows everybody, as long as the mode of the part is nobody's choice", () => {
    const builder: Role = { id: "maker", name: "Builder", words: "Finish the task.", mode: "auto" };
    expect(withRole({ mode: "full" }, builder)).toEqual({ role: "maker", mode: "full" });
    expect(withRole({ mode: "ask" }, builder)).toMatchObject({ role: "maker", mode: "auto" });
    // A plan is another way to work, and whoever has changed a part or written one has meant it.
    expect(withRole({ mode: "full" }, planner)).toMatchObject({ role: "planner", mode: "plan" });
    expect(withRole({ mode: "full" }, { ...builder, mode: "edits" })).toMatchObject({ mode: "edits", before: "full" });
    expect(withRole({ mode: "full" }, { ...builder, id: "5f0c" })).toMatchObject({ mode: "auto", before: "full" });
  });
});

describe("the gist of a part", () => {
  it("is its first sentence, or its first line", () => {
    expect(gistOf("Проверяй чужую работу и ничего не правь сам. Смотри на дело.")).toBe(
      "Проверяй чужую работу и ничего не правь сам.",
    );
    expect(gistOf("Версия 2.0 важнее всего. Дальше")).toBe("Версия 2.0 важнее всего.");
    expect(gistOf("  Без точки\nвторая строка")).toBe("Без точки");
    expect(gistOf("")).toBe("");
  });
});
