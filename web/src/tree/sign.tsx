import type { Chat, FileState, Hand } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { shortName } from "@/lib/names";
import { ago } from "@/lib/time";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";

/** A sign and a colour for whoever sees them, a word for whoever does not. */
const signs: Record<FileState, { sign: string; className: string }> = {
  changed: { sign: "•", className: "text-warning" },
  moved: { sign: "•", className: "text-warning" },
  new: { sign: "+", className: "text-success" },
  gone: { sign: "−", className: "text-muted-foreground" },
};

export const colourOf = (state: FileState | undefined) => (state ? signs[state].className : undefined);

export function StateSign({ state, className }: { state: FileState; className?: string }) {
  return (
    <span title={text.tree.states[state]} className={cn("w-3 shrink-0 text-center font-semibold", signs[state].className, className)}>
      <span aria-hidden="true">{signs[state].sign}</span>
      <span className="sr-only">{text.tree.states[state]}</span>
    </span>
  );
}

/** Whose hand it was, as far as the chat is still there. */
export function useHand(by: Hand | undefined) {
  const chat = useData((data) => by && data.chats.find(({ id }) => id === by.chatId));
  return by && chat ? handIn(chat, by) : undefined;
}

export function handIn(chat: Chat, { memberId, at }: Hand) {
  const everybody = [...chat.members, ...(chat.former ?? [])];
  const member = everybody.find(({ id }) => id === memberId);
  return member && { chat, member, name: shortName(member, everybody), at };
}

/** The agent that has changed it last. Where it was is said when somebody points at it. */
export function HandMark({ by, now }: { by: Hand; now: number }) {
  const hand = useHand(by);
  if (!hand) return null;
  const words = text.tree.by(hand.name, titleOf(hand.chat), ago(hand.at, now));
  return (
    <span title={words} className="flex shrink-0 items-center">
      <ProviderMark provider={hand.member.provider} className="size-3.5" />
      <span className="sr-only">{words}</span>
    </span>
  );
}
