import { ArrowUp } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import type { Bubble } from "@/bubbles/bubbles";
import { text } from "@/text";

interface BubblesRowProps {
  row: RefObject<HTMLDivElement | null>;
  bubbles: Bubble[];
  /** Into the field, to be changed there. */
  onTake(bubble: Bubble): void;
  /** At once. */
  onSend(bubble: Bubble): void;
  /** The field gets the focus back. A letter that is being pressed goes on into it. */
  onLeave(): void;
}

/**
 * What could be said next, over the empty field. It lies above the end of the chat without taking any room: it goes with
 * the first letter, and nothing may move then. Tab passes it by, an arrow up from the empty field leads here.
 */
export function BubblesRow({ row, bubbles, onTake, onSend, onLeave }: BubblesRowProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, place: number) => {
    const { key, metaKey, ctrlKey, altKey } = event;
    if (metaKey || ctrlKey || altKey) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
    if (step) {
      const all = [...(row.current?.querySelectorAll<HTMLElement>("[data-bubble]") ?? [])];
      all[(place + step + all.length) % all.length]?.focus();
    } else if (key === "Enter") onSend(bubbles[place]!);
    else if (key === "ArrowDown" || key === "Escape") onLeave();
    else {
      // The field takes the letter itself, as if it had had the focus all the time. A space presses the bubble.
      if (key.length === 1 && key !== " ") onLeave();
      return;
    }
    event.preventDefault();
  };

  return (
    <div
      ref={row}
      role="group"
      aria-label={text.bubbles.group}
      className="no-scrollbar fade-aside absolute inset-x-0 bottom-full mb-2 flex animate-fade-in gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 ps-0.5"
    >
      {bubbles.map((bubble, place) => (
        <span key={bubble.label} className="flex shrink-0 rounded-full border bg-card text-small">
          <button
            type="button"
            tabIndex={-1}
            data-bubble
            onClick={() => onTake(bubble)}
            onKeyDown={(event) => onKeyDown(event, place)}
            className="h-control max-w-72 truncate rounded-s-full ps-3.5 pe-1.5 text-soft-foreground transition-colors duration-150 hover:text-foreground"
          >
            {bubble.label}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={text.bubbles.send(bubble.label)}
            title={text.bubbles.send(bubble.label)}
            onClick={() => onSend(bubble)}
            className="flex h-control min-w-8 items-center justify-center rounded-e-full pe-2 ps-1 text-muted-foreground transition-colors duration-150 hover:text-foreground pointer-coarse:min-w-control"
          >
            <ArrowUp className="size-3.5" />
          </button>
        </span>
      ))}
    </div>
  );
}
