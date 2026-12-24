import { describe, expect, it } from "vitest";
import type { Skill } from "@/api/types";
import { callOf, findSkills, knows, lettersAt } from "./find";

const skill = (name: string, description = "", more: Partial<Skill> = {}): Skill => ({
  name,
  description,
  from: "yours",
  only: [],
  ...more,
});
const names = (skills: Skill[]) => skills.map(({ name }) => name);

describe("a call", () => {
  // The same as in the test of the core, so that the page shows as a call what is one.
  it("is a name after a slash at the very beginning", () => {
    expect(callOf("/ux-copy проверь\nвсё")).toEqual({ name: "ux-copy", rest: " проверь\nвсё" });
    expect(callOf("/compact")).toEqual({ name: "compact", rest: "" });
    expect(callOf("/gost-docs:gost-docs")).toMatchObject({ name: "gost-docs:gost-docs" });
    for (const text of ["/Users/me/a.png", "/", "/ пробел", "и/или", " /ux", "//"]) expect(callOf(text), text).toBeUndefined();
  });

  it("is being typed while the cursor stands in the name", () => {
    expect(lettersAt("/", 1)).toBe("");
    expect(lettersAt("/ux", 3)).toBe("ux");
    expect(lettersAt("/ux", 2)).toBe("u");
    expect(lettersAt("/ux ", 4)).toBeUndefined();
    expect(lettersAt("/Users/me", 9)).toBeUndefined();
    expect(lettersAt("/ux", 0)).toBeUndefined();
    expect(lettersAt("привет /ux", 10)).toBeUndefined();
  });
});

describe("looking for a skill", () => {
  const skills = [
    skill("release", "Собрать версию и проверить тексты"),
    skill("ux-copy", "Тексты интерфейса"),
    skill("copy-editing", "Вычитать"),
    skill("geist", "Шрифт"),
  ];

  it("goes by the name first, by its beginning before its middle, and then by the description", () => {
    expect(names(findSkills(skills, "copy"))).toEqual(["copy-editing", "ux-copy"]);
    expect(names(findSkills(skills, "Текст"))).toEqual(["release", "ux-copy"]);
    expect(names(findSkills(skills, "ge"))).toEqual(["geist"]);
    expect(names(findSkills(skills, ""))).toEqual(names(skills));
    expect(findSkills(skills, "ничего")).toEqual([]);
  });
});

describe("who knows a skill", () => {
  it("is everybody, unless it names those who do", () => {
    expect(knows(skill("ux"), "codex")).toBe(true);
    expect(knows(skill("code-review", "", { only: ["claude"] }), "codex")).toBe(false);
    expect(knows(undefined, "codex")).toBe(true);
  });
});
