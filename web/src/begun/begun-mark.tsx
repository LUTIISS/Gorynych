import { Pencil } from "lucide-react";
import { useLocation } from "wouter";
import { cn } from "@/lib/cn";
import { useMedia, WIDE } from "@/lib/hooks";
import { NEW, useDraft } from "@/state/drafts";
import { useData } from "@/state/data";
import { isBegun } from "@/state/keeper";
import { text } from "@/text";

/** What was written in a chat and is not sent, in words for a list. Nothing where the person is looking at it already. */
export function useBegun(place: string): string | undefined {
  const [path] = useLocation();
  const isWide = useMedia(WIDE);
  const draft = useDraft(place);
  const unsent = useData(({ outbox }) => outbox.find(({ chatId, status }) => chatId === place && status === "failed"));
  // On a wide screen the first page is that form as well.
  const isInFront = place === NEW ? path === "/new" || (isWide && path === "/") : path === `/chat/${place}`;
  if (isInFront) return undefined;
  if (unsent) return text.begun.unsent(wordsOf(unsent.text, unsent.files));
  return draft && isBegun(draft) ? text.begun.draft(wordsOf(draft.words, draft.files)) : undefined;
}

export const wordsOf = (words: string, files: readonly { name: string }[] = []) =>
  words.trim() || files.map(({ name }) => name).join(", ");

/** A small pencil where there is no room for words. They come with the mouse. */
export function BegunMark({ place, className }: { place: string; className?: string }) {
  const words = useBegun(place);
  if (!words) return null;
  return (
    <span title={words} data-begun className={cn("flex shrink-0 text-muted-foreground", className)}>
      {/* Also in a button, which has a size of its own for whatever is in it */}
      <Pencil aria-hidden="true" className="size-3!" />
      <span className="sr-only">{text.begun.mark}</span>
    </span>
  );
}

/** The same on the corner of an icon. In words it belongs to the name of that: `withBegun`. */
export function BegunDot({ place }: { place: string }) {
  if (!useBegun(place)) return null;
  return <span data-begun className="absolute end-0.5 top-0.5 size-2.5 rounded-full border-2 border-sidebar bg-foreground" />;
}

/** What something is called for those who listen, with the word that a draft waits there. */
export const useNameWithBegun = (name: string, place: string) => (useBegun(place) ? `${name}. ${text.begun.mark}` : name);
