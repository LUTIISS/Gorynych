import { useEffect } from "react";
import type { Waiting } from "@/api/types";
import { intoField } from "@/state/field";
import { takesAlong } from "@/state/luggage";
import { showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

export interface Editing {
  id: string;
  /** What is being written. */
  words: string;
  /** What stood there before. */
  was: string;
}

type All = Readonly<Record<string, Editing>>;

/** By chat. Whoever looks into another chat meanwhile finds the message open, as it was left, and so does the page after a reload. */
const all = createStore<All>(takesAlong("changes in the line", (): All => all.get()) ?? {});

export const edit = (chatId: string, editing: Editing) => all.set({ ...all.get(), [chatId]: editing });

export function stopEditing(chatId: string) {
  const { [chatId]: _over, ...others } = all.get();
  all.set(others);
}

/** The message may leave the line all the same, for example from another device. What was written then goes into the field. */
export function useEditing(chatId: string, line: Waiting[]): Editing | undefined {
  const editing = useStore(all, (all) => all[chatId]);
  const isThere = line.some(({ id }) => id === editing?.id);
  useEffect(() => {
    if (!editing || isThere) return;
    stopEditing(chatId);
    if (editing.words.trim() === editing.was.trim()) return;
    intoField(editing.words);
    showNotice(text.line.gone);
  }, [chatId, editing, isThere]);
  return isThere ? editing : undefined;
}
