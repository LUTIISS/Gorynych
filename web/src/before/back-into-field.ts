import { way } from "@/files/files";
import { keeper, readDraft } from "@/state/drafts";
import { showNotice } from "@/state/notice";
import type { Outgoing } from "@/state/outbox";
import { choiceOf } from "@/together/recipients";

/** A message of the field that could not go with its files stands there again. `false`: something else is written there by now. */
export function backIntoField({ chatId, text, to, files = [] }: Outgoing, problem: string): boolean {
  if (readDraft(chatId) !== "" || (way.held.get()[chatId]?.files.length ?? 0) > 0) return false;
  keeper.write(chatId, { words: text, choice: choiceOf({ turned: [], once: to }) });
  if (files.length > 0) way.add(chatId, files.map((there) => ({ name: there.name, there })));
  showNotice(problem);
  return true;
}
