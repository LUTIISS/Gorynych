import { Copy, MessageSquarePlus, TextCursorInput } from "lucide-react";
import { useMemo, useRef } from "react";
import { copyWithWord } from "@/lib/copy";
import type { Say } from "@/overview/context";
import { useBeginChat } from "@/project/begin-chat";
import { intoField, useHasField } from "@/state/field";
import { text } from "@/text";

/** Into the field of the chat beside it. `before` makes way to that field where the overview lies over it. */
export function useSayInChat(before?: (then: () => void) => void): Say | undefined {
  const hasField = useHasField();
  const latest = useRef(before);
  latest.current = before;
  return useMemo(() => {
    if (!hasField) return undefined;
    const run = (words: string) => {
      const say = () => intoField(words);
      if (latest.current) latest.current(say);
      else say();
    };
    return { label: text.overview.toChat, icon: TextCursorInput, run };
  }, [hasField]);
}

/** With no chat at hand a new one begins with these words. */
export function useSayInNewChat(projectId: string): Say {
  const begin = useBeginChat();
  const latest = useRef(begin);
  latest.current = begin;
  return useMemo(
    () => ({
      label: text.overview.toNewChat,
      icon: MessageSquarePlus,
      run: (words) => latest.current({ projectId, words }),
    }),
    [projectId],
  );
}

/** A window of its own shares nothing with the windows of the chats, so the words go there by the clipboard. */
export const byClipboard: Say = {
  label: text.overview.copy,
  icon: Copy,
  run: (words) => void copyWithWord(words),
};
