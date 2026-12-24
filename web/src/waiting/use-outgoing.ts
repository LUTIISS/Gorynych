import { useMemo } from "react";
import type { Chat } from "@/api/types";
import { useData } from "@/state/data";
import type { Outgoing } from "@/state/outbox";
import { onTheWayToLine } from "./waiting";

const NONE: Outgoing[] = [];

/** What is on its way to the Mac: those that will be said at once stand in the chat, the others over the field. */
export function useOutgoing(chat: Chat): { inChat: Outgoing[]; inLine: Outgoing[] } {
  const outbox = useData((data) => data.outbox);
  return useMemo(() => {
    const own = outbox.filter(({ chatId }) => chatId === chat.id);
    if (own.length === 0) return { inChat: NONE, inLine: NONE };
    const inLine = onTheWayToLine(chat, own);
    return { inChat: own.filter((message) => !inLine.includes(message)), inLine };
  }, [outbox, chat]);
}
