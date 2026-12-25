import { ShieldQuestionMark } from "lucide-react";
import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { byKeyboard } from "@/lib/opener";
import { useOverlay } from "@/lib/overlay";
import { text } from "@/text";
import { graveOf, question } from "./brought";
import { useAnswer, useBrought } from "./use-brought";

interface BroughtCardProps {
  chat: Chat;
  /** The buttons go with the card, and whoever has come to them with the keyboard goes on here. */
  onLeave(): void;
}

/** The folder brings commands that run by themselves. The agents work without them, so there is no hurry: it says so and asks once. */
export function BroughtCard({ chat, onLeave }: BroughtCardProps) {
  const brought = useBrought(chat);
  const overlay = useOverlay();
  const { answer, isBusy, note } = useAnswer(chat.id, () => byKeyboard() && onLeave());
  if (brought?.state !== "asks" || chat.deletedAt) return null;
  const words = text.trust;
  const graves = [...new Set(brought.things.filter(({ isNew }) => isNew).flatMap((thing) => graveOf(thing) ?? []))];
  return (
    <div role="group" aria-label={words.of} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-xl border bg-card py-1.5 ps-3.5 pe-1.5 text-small">
      <div className="flex min-w-0 flex-1 basis-lane gap-2.5 py-1">
        <ShieldQuestionMark aria-hidden="true" className="mt-px size-4 shrink-0 text-warning" />
        <p role="status" className="min-w-0 text-pretty text-soft-foreground wrap-anywhere">
          {note ? <span className="text-danger">{note} </span> : null}
          {graves.length > 0 ? <span className="font-medium text-danger">{graves.join(" ")} </span> : null}
          {question(brought.things)}
        </p>
      </div>
      <div className="flex gap-1">
        <Button variant="ghost" size="compact" onClick={() => overlay.open("brought", chat.id)}>
          {words.show}
        </Button>
        <Button variant="ghost" size="compact" disabled={isBusy} onClick={() => void answer(brought, false)}>
          <span className="max-md:hidden">{words.without}</span>
          <span className="md:hidden">{words.withoutShort}</span>
        </Button>
        {/* Whoever is warned is not led to a yes at the same time */}
        <Button size="compact" variant={graves.length > 0 ? "ghost" : undefined} disabled={isBusy} onClick={() => void answer(brought, true)}>
          {words.allow}
        </Button>
      </div>
    </div>
  );
}
