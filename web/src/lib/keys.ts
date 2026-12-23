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
