import { describe, expect, it } from "vitest";
import type { Cursor } from "./cursor";
import { createKeys, type Press } from "./keys";

/** A list of names, and what the keys have done in it. */
function list(names: string[], at = -1) {
  const done: string[] = [];
  let time = 0;
  const cursor: Cursor = {
    rows: names.map((name) => ({ name, path: name, git: false })),
    at,
    to(path) {
      cursor.at = names.indexOf(path);
      done.push(path);
    },
    into: () => done.push("(into)"),
    out: () => done.push("(out)"),
    up: () => done.push("(up)"),
  };
  const keys = createKeys(() => time);
  const press = (key: string, more: Partial<Press> = {}) => {
    time += 100;
    return keys({ key, code: "", altKey: false, ctrlKey: false, metaKey: false, ...more }, cursor);
  };
  return { done, press, wait: () => (time += 1000) };
}

describe("the keys of the Finder", () => {
  it("walk up and down, and stop at the ends", () => {
    const { done, press } = list(["a", "b", "c"]);
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "Home", "ArrowUp", "End"]) press(key);
    expect(done).toEqual(["a", "b", "c", "c", "b", "a", "a", "c"]);
    const fromBelow = list(["a", "b", "c"]);
    fromBelow.press("ArrowUp");
    expect(fromBelow.done).toEqual(["c"]);
  });

  it("go in and out, and with Command to the folder around", () => {
    const { done, press } = list(["a"]);
    press("ArrowRight");
    press("ArrowLeft");
    press("ArrowDown", { metaKey: true });
    press("ArrowUp", { metaKey: true });
    expect(done).toEqual(["(into)", "(out)", "(into)", "(up)"]);
  });

  it("leave everything else to others", () => {
    const { done, press } = list(["a", "r"]);
    expect(press("r", { metaKey: true })).toBe(false);
    expect(press("a", { ctrlKey: true })).toBe(false);
    expect(press("å", { altKey: true })).toBe(false);
    expect(press("ArrowLeft", { metaKey: true })).toBe(false);
    expect(press("Tab")).toBe(false);
    expect(press(" ")).toBe(false);
    expect(done).toEqual([]);
  });

  it("make one word of letters that follow each other, also with a space inside", () => {
    const { done, press, wait } = list(["Moon", "My Music", "My Projects", "Projects"]);
    for (const letter of "my p") press(letter);
    expect(done.at(-1)).toBe("My Projects");
    wait();
    press("p");
    expect(done.at(-1)).toBe("Projects");
    wait();
    press("m");
    // An arrow in between begins a new word at once.
    press("ArrowDown");
    press("p");
    expect(done.at(-1)).toBe("Projects");
  });

  it("find Latin names with the Russian layout on, and Russian names first", () => {
    const { done, press, wait } = list(["Projects", "recipes", "Звук"]);
    press("з", { code: "KeyP" });
    expect(done.at(-1)).toBe("Звук");
    press("к", { code: "KeyR" });
    expect(done.at(-1)).toBe("Projects");
    wait();
    press("ю", { code: "Period" });
    expect(done).toHaveLength(2);
  });
});
