import type { DragEvent } from "react";
import { text } from "@/text";

/** Chats that are dragged to another project. No other program can drop such a thing here, and none understands it. */
const CHATS = "application/x-gorynych-chats";

export function takeChats({ dataTransfer }: DragEvent, ids: readonly string[]) {
  dataTransfer.setData(CHATS, ids.join("\n"));
  dataTransfer.effectAllowed = "move";
  if (ids.length > 1) dataTransfer.setDragImage(sign(text.choosing.dragged(ids.length)), -12, -8);
}

/** Under the pointer: how many are on their way. The browser takes a picture of it at once, and it has to be on the page for that. */
function sign(words: string): Element {
  const own = document.createElement("div");
  own.className = "fixed -top-20 left-0 rounded-lg border bg-card px-3 py-1.5 text-small font-medium shadow-soft";
  own.textContent = words;
  document.body.append(own);
  setTimeout(() => own.remove());
  return own;
}

/** While they are dragged a page may only know that they are some, and not which. */
export const holdsChats = ({ dataTransfer }: DragEvent) => dataTransfer.types.includes(CHATS);

export const droppedChats = ({ dataTransfer }: DragEvent): string[] => dataTransfer.getData(CHATS).split("\n").filter(Boolean);
