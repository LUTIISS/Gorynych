import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { Column } from "./columns";

/** A card in the hand, of the mouse or of the keyboard. */
export interface Held<C extends string = Column> {
  id: string;
  from: C;
  /** Where it may be put. */
  targets: readonly C[];
  over?: C;
}

/** While a card is in the hand, the places for it are seen, and the one under it most of all. */
export function tint<C extends string>(column: C, held: Held<C> | undefined): string {
  if (!held || !held.targets.includes(column)) return "bg-sunken";
  const isUnder = held.over === column;
  return cn("outline-2 -outline-offset-2 outline-dashed", isUnder ? "bg-primary-tint outline-ring" : "bg-sunken outline-input");
}

interface Wires<C extends string> {
  /** The part that scrolls sideways when the hand comes to its edge. */
  view: React.RefObject<HTMLElement | null>;
  drop(held: Held<C>): void;
}

/** A hand that moves less only presses. */
const SLACK = 6;
/** So close to the edge the board goes on by itself. */
const EDGE = 56;
const PACE = 14;

const columnAt = (x: number, y: number) =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-column]")?.dataset.column;

/**
 * Cards are carried with pointer events and not with the drag and drop of the browser: that one knows no Escape for the
 * page, draws a picture of its own, and the window of the app has plans of its own for things that are dropped on it.
 * A finger swipes and scrolls here, so on a touch screen cards are moved from their menu.
 */
export function useHold<C extends string>({ view, drop }: Wires<C>) {
  const [held, setHeld] = useState<Held<C>>();
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  const letGo = useRef(() => {});
  useEffect(() => () => letGo.current(), []);

  const press = useCallback(
    (event: ReactPointerEvent<HTMLElement>, card: Held<C>) => {
      const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
      const onButton = (event.target as HTMLElement).closest("button") !== null;
      if (event.pointerType === "touch" || !isPlain || onButton) return;
      const element = event.currentTarget;
      const start = { x: event.clientX, y: event.clientY };
      const box = element.getBoundingClientRect();
      let picture: HTMLElement | undefined;
      let now: Held<C> = card;
      let pointer = start;
      let frame = 0;

      const place = () => {
        if (!picture) return;
        picture.style.transform = `translate(${box.x + pointer.x - start.x}px, ${box.y + pointer.y - start.y}px) rotate(1.5deg)`;
        const over = columnAt(pointer.x, pointer.y) as C | undefined;
        if (over !== now.over) {
          now = { ...now, over };
          setHeld(now);
        }
        const isRefused = over !== undefined && over !== card.from && !card.targets.includes(over);
        document.documentElement.style.cursor = isRefused ? "not-allowed" : "grabbing";
      };
      const walk = () => {
        const board = view.current;
        if (board) {
          const { left, right } = board.getBoundingClientRect();
          if (pointer.x > right - EDGE) board.scrollLeft += PACE;
          else if (pointer.x < left + EDGE) board.scrollLeft -= PACE;
        }
        place();
        frame = requestAnimationFrame(walk);
      };
      const lift = () => {
        picture = element.cloneNode(true) as HTMLElement;
        picture.setAttribute("aria-hidden", "true");
        picture.className += " pointer-events-none fixed top-0 left-0 z-50 shadow-soft";
        picture.style.width = `${box.width}px`;
        document.body.append(picture);
        frame = requestAnimationFrame(walk);
      };
      const onMove = (move: PointerEvent) => {
        pointer = { x: move.clientX, y: move.clientY };
        if (!picture && Math.hypot(pointer.x - start.x, pointer.y - start.y) < SLACK) return;
        if (!picture) lift();
        place();
      };
      const onUp = () => {
        if (picture) {
          // The press that ends here has begun on a link, and it was no wish to follow it.
          const swallow = (click: MouseEvent) => {
            click.preventDefault();
            click.stopPropagation();
          };
          window.addEventListener("click", swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
          latest.current(now);
        }
        end();
      };
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        end();
      };
      const noSelection = (select: Event) => select.preventDefault();
      const end = () => {
        cancelAnimationFrame(frame);
        picture?.remove();
        document.documentElement.style.cursor = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("keydown", onKey, { capture: true });
        document.removeEventListener("selectstart", noSelection);
        letGo.current = () => {};
        setHeld(undefined);
      };
      letGo.current = end;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", end);
      window.addEventListener("keydown", onKey, { capture: true });
      document.addEventListener("selectstart", noSelection);
    },
    [view],
  );

  return { held, setHeld, press };
}
