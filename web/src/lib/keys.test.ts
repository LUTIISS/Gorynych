import { describe, expect, it } from "vitest";
import { ariaCombo, comboOf, refusal, type ShortcutId, shortcuts, showCombo } from "./keys";

const press = (code: string, held: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...held,
});

const usual = (id: ShortcutId) => shortcuts.find((shortcut) => shortcut.id === id)!.usual;

describe("keys that are pressed", () => {
  it("are known by their place, with what is held always in the same order", () => {
    expect(comboOf(press("KeyK", { metaKey: true }), true)).toBe("mod+KeyK");
    expect(comboOf(press("ArrowDown", { altKey: true, metaKey: true }), true)).toBe("mod+alt+ArrowDown");
    expect(comboOf(press("Tab", { shiftKey: true }), true)).toBe("shift+Tab");
  });

  it("have Command on a Mac where others have Control, and Control on a Mac is a key of its own", () => {
    expect(comboOf(press("KeyK", { ctrlKey: true }), false)).toBe("mod+KeyK");
    expect(comboOf(press("KeyK", { ctrlKey: true }), true)).toBe("ctrl+KeyK");
    expect(comboOf(press("KeyK", { metaKey: true }), false)).toBe("meta+KeyK");
  });

  it("are nothing while only Command and the like are down", () => {
    expect(comboOf(press("MetaLeft", { metaKey: true }), true)).toBeUndefined();
    expect(comboOf(press("ShiftRight", { shiftKey: true }), true)).toBeUndefined();
  });

  it("are shown as macOS does, and in words elsewhere", () => {
    expect(["mod+KeyK", "mod+shift+KeyN", "mod+alt+ArrowUp", "mod+Period", "shift+Tab"].map((keys) => showCombo(keys, true))).toEqual(
      ["⌘K", "⇧⌘N", "⌥⌘↑", "⌘.", "⇧Tab"],
    );
    expect(showCombo("mod+alt+ArrowUp", false)).toBe("Ctrl+Alt+↑");
    expect([ariaCombo("mod+shift+KeyN", true), ariaCombo("mod+KeyK", false)]).toEqual(["Meta+Shift+N", "Control+K"]);
  });
});

describe("new keys for a shortcut", () => {
  it("need something held, or every letter would be a command", () => {
    expect(refusal("KeyK", "search", usual)).toEqual({ why: "bare" });
    expect(refusal("shift+KeyK", "search", usual)).toEqual({ why: "bare" });
    expect(refusal("alt+KeyK", "search", usual)).toBeUndefined();
    expect(refusal("F6", "search", usual)).toBeUndefined();
  });

  it("may not belong to another shortcut, also one of the app, and it is said to which", () => {
    expect(refusal("mod+KeyE", "search", usual)).toEqual({ why: "shortcut", id: "archive" });
    expect(refusal("mod+KeyN", "search", usual)).toEqual({ why: "shortcut", id: "new-chat" });
    // Its own keys are no other's.
    expect(refusal("mod+KeyK", "search", usual)).toBeUndefined();
  });

  it("may not be what every field and every window has already", () => {
    expect(refusal("mod+KeyC", "archive", usual)).toEqual({ why: "taken", by: "copy" });
  });

  it("leave the way back through the page alone, except for the mode, which knows how to give it back", () => {
    expect(refusal("shift+Tab", "search", usual)).toEqual({ why: "bare" });
    expect(refusal("shift+Tab", "mode", usual)).toBeUndefined();
  });

  it("are all different to begin with", () => {
    expect(new Set(shortcuts.map((shortcut) => shortcut.usual)).size).toBe(shortcuts.length);
  });
});
