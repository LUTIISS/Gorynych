import { describe, expect, it } from "vitest";
import { turnOf, wishOf } from "./stray-keys";

const press = (key: string, held: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing", boolean>> = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  isComposing: false,
  ...held,
});

describe("a key while nothing has the focus", () => {
  it("writes when it is a letter, a digit or a sign", () => {
    for (const key of ["а", "Q", "7", "?", "é"]) {
      expect(wishOf(press(key), false), key).toBe("write");
      expect(wishOf(press(key), true), key).toBe("write");
    }
  });

  it("goes on with what was begun, and begins nothing with a space", () => {
    expect([" ", "Backspace", "Enter"].map((key) => wishOf(press(key), true))).toEqual(["write", "write", "send"]);
    expect([" ", "Backspace", "Enter"].map((key) => wishOf(press(key), false))).toEqual([undefined, undefined, undefined]);
    expect(wishOf(press("Enter", { shiftKey: true }), true)).toBeUndefined();
  });

  it("is left alone when it is a shortcut, a word that is not finished, or no sign at all", () => {
    expect(wishOf(press("c", { metaKey: true }), true)).toBeUndefined();
    expect(wishOf(press("c", { ctrlKey: true }), true)).toBeUndefined();
    expect(wishOf(press("к", { isComposing: true }), true)).toBeUndefined();
    for (const key of ["Escape", "Tab", "ArrowUp", "Shift", "F5", "Dead", "PageUp"]) expect(wishOf(press(key), true), key).toBeUndefined();
  });
});

describe("a key that turns the chat", () => {
  const nowhere = { hasFocus: false, isEmpty: true, isFull: false };
  const field = { hasFocus: true, isEmpty: true, isFull: false };

  it("does it from anywhere, and from the empty field", () => {
    for (const place of [nowhere, field]) {
      expect(["PageUp", "PageDown", "Home", "End"].map((key) => turnOf(press(key), place))).toEqual(["up", "down", "start", "end"]);
    }
  });

  it("leaves the field what it needs for its words", () => {
    const written = { ...field, isEmpty: false };
    expect(["PageUp", "PageDown", "Home", "End"].map((key) => turnOf(press(key), written))).toEqual(["up", "down", undefined, undefined]);
    const full = { ...written, isFull: true };
    expect(["PageUp", "PageDown", "Home", "End"].map((key) => turnOf(press(key), full))).toEqual(Array(4).fill(undefined));
  });

  it("is a space only while nothing is begun and nothing has the focus", () => {
    expect(turnOf(press(" "), nowhere)).toBe("down");
    expect(turnOf(press(" ", { shiftKey: true }), nowhere)).toBe("up");
    expect(turnOf(press(" "), { ...nowhere, isEmpty: false })).toBeUndefined();
    expect(turnOf(press(" "), field)).toBeUndefined();
  });

  it("is no key that something else is held with", () => {
    for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) {
      expect(turnOf(press("PageUp", held), nowhere), Object.keys(held)[0]).toBeUndefined();
    }
  });
});
