import { CircleCheck, Inbox } from "lucide-react";
import type { RefObject } from "react";
import type { Chat } from "@/api/types";
import type { MenuGroups } from "@/components/ui/menu";
import { text } from "@/text";
import { canMove, type Column } from "./columns";
import { moveWithWord } from "./move";
import type { Held } from "./use-hold";

/** In the menu of a chat: the two places that are for the person to choose, but the one it is in. */
export function actionsFor(chat: Chat, column: Column): MenuGroups[number] {
  if (!canMove(chat)) return [];
  return [
    ...(column === "queue" ? [] : [{ label: text.board.toQueue, icon: Inbox, run: () => void moveWithWord(chat, "queue") }]),
    ...(column === "done" ? [] : [{ label: text.board.toDone, icon: CircleCheck, run: () => void moveWithWord(chat, "done") }]),
  ];
}

type Step<C> = { kind: "over"; column: C } | { kind: "put" } | { kind: "back" };

/**
 * What a key means while a card is in the hand of the keyboard, among these columns from left to right. Undefined when it means
 * nothing here.
 */
export function byKeys<C extends string>(
  key: string,
  { from, targets, over }: Held<C>,
  columns: readonly C[],
): Step<C> | undefined {
  if (key === "Escape") return { kind: "back" };
  if (key === "Enter" || key === " ") return { kind: "put" };
  if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
  const places = columns.filter((column) => column === from || targets.includes(column));
  const place = places.indexOf(over ?? from) + (key === "ArrowLeft" ? -1 : 1);
  return { kind: "over", column: places[Math.min(places.length - 1, Math.max(0, place))]! };
}

const linksIn = (column: Element) => [...column.querySelectorAll<HTMLElement>("[data-go]")];

/** The card the arrows lead to: up and down in the column, and to the same height in the next one that has cards. */
export function neighbourOf(link: HTMLElement, key: string): HTMLElement | undefined {
  const column = link.closest("[data-column]");
  if (!column) return undefined;
  const own = linksIn(column);
  const place = own.indexOf(link);
  if (key === "ArrowDown") return own[place + 1];
  if (key === "ArrowUp") return own[place - 1];
  if (key === "Home") return own[0];
  if (key === "End") return own.at(-1);
  if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
  const all = [...(link.closest("[role=group]")?.querySelectorAll("[data-column]") ?? [])];
  const others = key === "ArrowRight" ? all.slice(all.indexOf(column) + 1) : all.slice(0, all.indexOf(column)).reverse();
  const cards = others.map(linksIn).find(({ length }) => length > 0);
  return cards?.[Math.min(place, cards.length - 1)];
}

/** After it has moved it is another element in another column, and the keyboard goes along. */
export function focusCard(view: RefObject<HTMLElement | null>, id: string) {
  setTimeout(() => view.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"] [data-go]`)?.focus());
}
