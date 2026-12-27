/** An iPad with a keyboard calls itself a Mac, and has the same keys. */
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Keys are kept as "mod+shift+KeyK": first what is held, always in one order, then the place on the keyboard. The place
 * and not the letter, because with the Russian layout the letter there is "л", and the shortcut is the same.
 * "mod" is Command on anything from Apple and Control elsewhere. "ctrl" is Control on a Mac, where it is a key of its own.
 */
export type Combo = string;

export type ShortcutId =
  | "search"
  | "find"
  | "needs-me"
  | "next-chat"
  | "previous-chat"
  | "mode"
  | "mind"
  | "stop"
  | "dictate"
  | "archive"
  | "sidebar"
  | "overview"
  | "net"
  | "new-chat"
  | "own-window"
  | "back"
  | "forward"
  | "settings"
  | "close-window"
  | "slate";

export interface Shortcut {
  id: ShortcutId;
  /** What it is until the person has chosen something else. */
  usual: Combo;
  /** Belongs to the menu of the app (apps/mac/src/menus.rs). In a browser these keys are the browser's own. */
  app?: boolean;
  /** The app hears it whatever program is in front (apps/mac/src/companion/shortcut.rs), and no page does. */
  everywhere?: boolean;
}

/** Every shortcut there is. Names are in text.ts, what they do is told by whoever can do it: `useShortcut`. */
export const shortcuts: readonly Shortcut[] = [
  { id: "search", usual: "mod+KeyK" },
  { id: "find", usual: "mod+KeyF" },
  { id: "needs-me", usual: "mod+KeyJ" },
  { id: "next-chat", usual: "mod+alt+ArrowDown" },
  { id: "previous-chat", usual: "mod+alt+ArrowUp" },
  { id: "mode", usual: "shift+Tab" },
  // The app of Claude has its effort under the same keys.
  { id: "mind", usual: "mod+shift+KeyE" },
  { id: "stop", usual: "mod+Period" },
  { id: "dictate", usual: "mod+KeyD" },
  { id: "archive", usual: "mod+KeyE" },
  { id: "sidebar", usual: "mod+KeyB" },
  { id: "overview", usual: "mod+alt+KeyB" },
  // Nobody presses four keys by mistake.
  { id: "net", usual: "mod+alt+shift+KeyK" },
  { id: "new-chat", usual: "mod+KeyN", app: true },
  { id: "own-window", usual: "mod+shift+KeyN", app: true },
  { id: "back", usual: "mod+BracketLeft", app: true },
  { id: "forward", usual: "mod+BracketRight", app: true },
  { id: "settings", usual: "mod+Comma", app: true },
  { id: "close-window", usual: "mod+KeyW", app: true },
  { id: "slate", usual: "alt+shift+Space", everywhere: true },
];

/** Going back through the fields of a page. It means something else only inside a message, see message-box.tsx. */
export const BACK_TAB: Combo = "shift+Tab";

interface Press {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Undefined while only keys like Command are down. */
export function comboOf({ code, metaKey, ctrlKey, shiftKey, altKey }: Press, mac = isMac): Combo | undefined {
  if (!code || /^(Meta|Control|Shift|Alt|OS|Fn|CapsLock)/.test(code)) return undefined;
  const held = [
    (mac ? metaKey : ctrlKey) && "mod",
    // The key with the window on it belongs to Windows, and no shortcut has it.
    mac ? ctrlKey && "ctrl" : metaKey && "meta",
    altKey && "alt",
    shiftKey && "shift",
  ];
  return [...held.filter(Boolean), code].join("+");
}

const signs: Record<string, string> = {
  ArrowUp: "\u2191",
  ArrowDown: "\u2193",
  ArrowLeft: "\u2190",
  ArrowRight: "\u2192",
  Period: ".",
  Comma: ",",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Escape: "Esc",
};

const keyName = (code: string) => signs[code] ?? code.replace(/^(Key|Digit|Numpad)/, "");

/** As macOS writes them in its menus, and in words elsewhere. */
export function showCombo(combo: Combo, mac = isMac): string {
  const parts = combo.split("+");
  const key = keyName(parts.pop()!);
  if (!mac) {
    const names: Record<string, string> = { mod: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" };
    return [...parts.map((part) => names[part]), key].join("+");
  }
  // The order of the menus: Control, Option, Shift, Command.
  const marks: [string, string][] = [["ctrl", "\u2303"], ["alt", "\u2325"], ["shift", "\u21e7"], ["mod", "\u2318"]];
  return marks.filter(([name]) => parts.includes(name)).map(([, mark]) => mark).join("") + key;
}

/** For `aria-keyshortcuts`. */
export function ariaCombo(combo: Combo, mac = isMac): string {
  const parts = combo.split("+");
  const key = keyName(parts.pop()!);
  const names: Record<string, string> = { mod: mac ? "Meta" : "Control", ctrl: "Control", alt: "Alt", shift: "Shift" };
  return [...parts.map((part) => names[part]), key].join("+");
}

/** Keys that every app and every field has already. The values are names in text.ts. */
export const taken = {
  "mod+KeyC": "copy",
  "mod+KeyV": "paste",
  "mod+KeyX": "cut",
  "mod+KeyA": "selectAll",
  "mod+KeyZ": "undo",
  "mod+shift+KeyZ": "redo",
  "mod+KeyQ": "quit",
  "mod+KeyR": "reload",
  "mod+KeyM": "minimize",
  "mod+KeyH": "hide",
  "mod+KeyT": "newTab",
  "mod+Tab": "switchApps",
  "mod+Space": "systemSearch",
  "mod+Equal": "bigger",
  "mod+Minus": "smaller",
  "mod+Digit0": "usualSize",
  "mod+Enter": "send",
} as const satisfies Record<Combo, string>;

export type Taken = (typeof taken)[keyof typeof taken];

export type Refused =
  /** Without Command, Control or Option it would be a letter in every field. */
  | { why: "bare" }
  | { why: "shortcut"; id: ShortcutId }
  | { why: "taken"; by: Taken };

/** Whether these keys may be given to a shortcut, and if not, whose they are. `keysOf` tells the keys of the others. */
export function refusal(combo: Combo, id: ShortcutId, keysOf: (id: ShortcutId) => Combo): Refused | undefined {
  const held = combo.split("+").slice(0, -1);
  const isFunctionKey = /(^|\+)F\d+$/.test(combo);
  if (combo !== BACK_TAB && !isFunctionKey && !held.some((part) => part !== "shift")) return { why: "bare" };
  if (combo === BACK_TAB && id !== "mode") return { why: "bare" };
  const owner = shortcuts.find((other) => other.id !== id && keysOf(other.id) === combo);
  if (owner) return { why: "shortcut", id: owner.id };
  return combo in taken ? { why: "taken", by: taken[combo as keyof typeof taken] } : undefined;
}

export interface KeyPress {
  key: string;
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  /** Enter that only confirms a word in an input method. */
  isComposing: boolean;
}

export interface Hands {
  /** The main way to point at things is a finger. */
  touch: boolean;
  /** Wide enough to be a tablet. */
  wide: boolean;
  /** The keyboard drawn on the screen is open. */
  onScreenKeyboard: boolean;
}

/**
 * Enter sends on a real keyboard and breaks the line on a touch device, where the button sends.
 * A tablet may have a real keyboard attached: WebKit names the physical key in `code` only for such a keyboard.
 */
export function sendsMessage(press: KeyPress, { touch, wide, onScreenKeyboard }: Hands): boolean {
  if (press.key !== "Enter" || press.isComposing) return false;
  if (press.metaKey || press.ctrlKey) return true;
  if (press.shiftKey || press.altKey) return false;
  if (!touch) return true;
  const physicalKey = press.code === "Enter" || press.code === "NumpadEnter";
  return wide && physicalKey && !onScreenKeyboard;
}
