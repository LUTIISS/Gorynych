import { isInField } from "@/lib/focus";

/** What a person does to a chat with a wheel, a finger, a key or the pointer. */
interface Hands {
  /** They scroll it. */
  pull(way: "up" | "down"): void;
  /** They are at it, whatever they do there. */
  touch(): void;
}

/** Where a key takes a page that is scrolled. In a field the same keys move the cursor. */
function wayOf({ key, shiftKey, target }: KeyboardEvent): "up" | "down" | undefined {
  if (isInField(target)) return undefined;
  if (key === "ArrowUp" || key === "PageUp" || key === "Home" || (key === " " && shiftKey)) return "up";
  return key === "ArrowDown" || key === "PageDown" || key === "End" || key === " " ? "down" : undefined;
}

/** A scroll alone does not tell who has made it, the person or the browser. The hands do. */
export function watchHands(box: HTMLElement, signal: AbortSignal, { pull, touch }: Hands) {
  const quiet = { passive: true, signal };

  const onWheel = ({ deltaX, deltaY, ctrlKey }: WheelEvent) => {
    // Two fingers that make the page larger turn a wheel as well.
    if (!ctrlKey && Math.abs(deltaY) > Math.abs(deltaX)) pull(deltaY < 0 ? "up" : "down");
  };

  let finger = 0;
  const onFinger = ({ type, touches }: TouchEvent) => {
    const { clientY } = touches[0] ?? { clientY: finger };
    // What is under a finger goes with it, so a finger that goes down leads up.
    if (type === "touchmove" && clientY !== finger) pull(clientY > finger ? "up" : "down");
    finger = clientY;
  };

  const onKey = (event: KeyboardEvent) => {
    const way = wayOf(event);
    if (way) pull(way);
  };

  let hand = "";
  const onPointer = ({ type, clientX, clientY }: PointerEvent) => {
    // The browser tells of a move also when the chat has moved under a hand that is still.
    const place = `${clientX} ${clientY}`;
    if (type === "pointerdown" || place !== hand) touch();
    hand = place;
  };

  box.addEventListener("wheel", onWheel, quiet);
  box.addEventListener("touchstart", onFinger, quiet);
  box.addEventListener("touchmove", onFinger, quiet);
  box.addEventListener("keydown", onKey, quiet);
  box.addEventListener("pointermove", onPointer, quiet);
  box.addEventListener("pointerdown", onPointer, quiet);
}
