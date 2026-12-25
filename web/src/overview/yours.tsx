import { ListChecks } from "lucide-react";
import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { yoursWords } from "@/overview/brief";
import { useSeesOverview, useShowOverview } from "@/overview/show";
import { useData } from "@/state/data";
import { text } from "@/text";

/**
 * Under the last answer: what the finished work leaves to the person, as long as something of it is open. A press shows it, and
 * nothing opens by itself. While somebody is at work it is not known yet. On a phone the head of the chat says the same, and where
 * the overview stands beside the chat it says all of it.
 */
export function YoursLine({ chat }: { chat: Chat }) {
  const show = useShowOverview();
  const isSeen = useSeesOverview(chat);
  const making = useData((data) => data.briefs[chat.id]?.making);
  const isQuiet = chat.members.every(({ state, queued }) => state === "idle" && queued === 0);
  const words = yoursWords(chat.yours);
  if (isSeen || !isQuiet || chat.deletedAt || (!words && !making)) return null;
  return (
    <div className="-mt-3 flex min-h-control items-center max-md:hidden">
      {words ? (
        <Button variant="ghost" size="compact" onClick={show} className="-ms-1.5 text-soft-foreground">
          <ListChecks />
          {words}
        </Button>
      ) : (
        <p role="status" className="flex items-center gap-2 px-1.5 text-small text-muted-foreground">
          <span className="size-1.5 animate-breathe rounded-full bg-current" />
          {text.overview.yours.reading}
        </p>
      )}
    </div>
  );
}
