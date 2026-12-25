import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { isIdle } from "@/lib/focus";
import { isCovered } from "@/state/shortcuts";

type Press = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "isComposing">;

/** A place in the chat that somebody was led to. The keys that scroll belong to it, and letters to nobody. */
const isRead = (focused: Element | null) => focused?.matches("[data-anchor], [data-open-ask]") ?? false;

/** What a key means for the field that has lost the focus. `hasBegun`: it goes on with words. They are never begun with a space. */
export function wishOf({ key, ctrlKey, metaKey, shiftKey, altKey, isComposing }: Press, hasBegun: boolean) {
  if (ctrlKey || metaKey || isComposing) return undefined;
  if (key === "Enter") return hasBegun && !shiftKey && !altKey ? "send" : undefined;
  if (key === " " || key === "Backspace") return hasBegun ? "write" : undefined;
  return [...key].length === 1 ? "write" : undefined;
}

/** The field that was written in last. While a message is being changed there are two of them in a chat. */
let latest: HTMLTextAreaElement | null = null;

/** Whoever has pressed something beside the field goes on typing, and the letters belong into the field all the same. */
export function useStrayKeys(field: RefObject<HTMLTextAreaElement | null>, onSend: () => void) {
  const send = useRef(onSend);
  useLayoutEffect(() => {
    send.current = onSend;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const box = field.current;
      if (latest?.isConnected && latest !== box) return;
      const { activeElement: focused } = document;
      const reads = isRead(focused);
      if (!box || box === focused || event.defaultPrevented || isCovered() || !(reads || isIdle(focused))) return;
      const wish = wishOf(event, !reads && box.value !== "");
      if (!wish) return;
      box.focus({ preventScroll: true });
      if (wish === "send") send.current();
      // A letter would find its way to the focus by itself. A space would not: it belongs to the button that had been pressed.
      else if (!document.execCommand(event.key === "Backspace" ? "delete" : "insertText", false, event.key)) return;
      event.preventDefault();
    };
    const note = () => {
      if (document.activeElement === field.current) latest = field.current;
    };
    // It may have got the focus as soon as it was there.
    note();
    document.addEventListener("focusin", note);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", note);
      document.removeEventListener("keydown", onKey);
    };
  }, [field]);
}

export type Turn = "up" | "down" | "start" | "end";

const pages: Record<string, Turn> = { PageUp: "up", PageDown: "down", Home: "start", End: "end" };

/** The state of the field for messages when a key is pressed. */
interface Field {
  hasFocus: boolean;
  isEmpty: boolean;
  /** It holds more than it shows, and needs the keys for itself. */
  isFull: boolean;
}

/** Where a key turns the chat, pressed in the field or while nothing has the focus. */
export function turnOf({ key, ctrlKey, metaKey, shiftKey, altKey }: Press, { hasFocus, isEmpty, isFull }: Field): Turn | undefined {
  if (ctrlKey || metaKey || altKey) return undefined;
  if (!hasFocus && key === " " && isEmpty) return shiftKey ? "up" : "down";
  const turn = shiftKey ? undefined : pages[key];
  if (!hasFocus || !turn) return turn;
  // Among words Home and End lead to both ends of a line.
  const isWhole = turn === "up" || turn === "down" ? !isFull : isEmpty;
  return isWhole ? turn : undefined;
}

/** What is turned at this place, whatever it is: a chat, a list, the pages of a file. */
function turnedAt(place: Element): Element | null {
  for (let one: Element | null = place; one; one = one.parentElement) {
    if (one.scrollHeight > one.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(one).overflowY)) return one;
  }
  return null;
}

/**
 * Tells when the person wants another page of a chat. The field has the focus nearly always, and the chat is turned all the same.
 * Beside it a file or a list may be read, and whoever has pressed there last turns that.
 */
export function watchTurns(box: HTMLElement, signal: AbortSignal, onTurn: (turn: Turn) => void) {
  let pressedIn: Element | null = null;
  const onPress = ({ target }: PointerEvent) => {
    pressedIn = target instanceof Element ? turnedAt(target) : null;
  };
  const onKey = (event: KeyboardEvent) => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea[name=message]");
    const hasFocus = field !== null && field === document.activeElement;
    const isFree = isIdle(document.activeElement) && (!pressedIn?.isConnected || pressedIn === box);
    if (event.defaultPrevented || isCovered() || !(hasFocus || isFree)) return;
    const isFull = field !== null && field.scrollHeight > field.clientHeight + 1;
    const turn = turnOf(event, { hasFocus, isFull, isEmpty: !field?.value });
    if (!turn) return;
    event.preventDefault();
    onTurn(turn);
  };
  document.addEventListener("pointerdown", onPress, { capture: true, signal });
  document.addEventListener("keydown", onKey, { signal });
}
