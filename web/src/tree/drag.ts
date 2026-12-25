import type { DragEvent } from "react";

/** A chat that is dragged to another project. No other program can drop such a thing here, and none understands it. */
const CHAT = "application/x-gorynych-chat";

export function takeChat({ dataTransfer }: DragEvent, chatId: string) {
  dataTransfer.setData(CHAT, chatId);
  dataTransfer.effectAllowed = "move";
}

/** While it is dragged a page may only know that it is one, and not which. */
export const holdsChat = ({ dataTransfer }: DragEvent) => dataTransfer.types.includes(CHAT);

export const droppedChat = ({ dataTransfer }: DragEvent): string | undefined => dataTransfer.getData(CHAT) || undefined;
