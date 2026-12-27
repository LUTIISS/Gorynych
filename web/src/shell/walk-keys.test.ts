import { describe, expect, it } from "vitest";
import { stepOf } from "./walk-keys";

const press = (key: string, more = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, ...more });
const nowhere = { isInList: false, hasWords: false, isTaken: false };

describe("the arrows among the chats", () => {
  it("lead on in the list that was pressed last, and leave everything else alone", () => {
    const inList = { ...nowhere, isInList: true };
    expect(["ArrowDown", "ArrowUp", "ArrowLeft", "Enter"].map((key) => stepOf(press(key), inList))).toEqual([1, -1, undefined, undefined]);
    expect(stepOf(press("ArrowUp"), nowhere)).toBeUndefined();
  });

  it("lead on from anywhere with Option", () => {
    expect(stepOf(press("ArrowUp", { altKey: true }), nowhere)).toBe(-1);
  });

  it("belong to the words where there are any, and to whoever waits for them", () => {
    for (const more of [{}, { altKey: true }]) {
      expect(stepOf(press("ArrowUp", more), { isInList: true, hasWords: true, isTaken: false })).toBeUndefined();
      expect(stepOf(press("ArrowUp", more), { isInList: true, hasWords: false, isTaken: true })).toBeUndefined();
    }
    for (const held of ["ctrlKey", "metaKey", "shiftKey", "isComposing"]) {
      expect(stepOf(press("ArrowUp", { [held]: true }), { ...nowhere, isInList: true })).toBeUndefined();
    }
  });
});
