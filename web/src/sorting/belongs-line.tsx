import { FolderInput } from "lucide-react";
import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { shortPath } from "@/lib/path";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { moveThem, useGoing } from "./moving";
import { letStay, usePlaceOf } from "./shelf";

/**
 * Under the last answer of a chat that was begun in a folder full of different things, once its agents have worked in one of them. It is
 * said until the person has moved it or has said no, and never while somebody answers.
 */
export function BelongsLine({ chat }: { chat: Chat }) {
  const place = usePlaceOf(chat);
  const going = useGoing();
  if (!place) return null;
  const { path, name, projectId, folder } = place;
  const words = text.move;
  const move = async () => {
    const to = projectId === undefined ? { path } : { projectId };
    const refused = await moveThem([chat], [{ chatId: chat.id, ...to, folder }], name);
    if (refused !== undefined) showNotice(text.actions.failed(refused));
  };
  return (
    <div className="-mt-3 flex min-h-control flex-wrap items-center gap-x-2 gap-y-1 px-3.5 text-small text-soft-foreground md:px-4">
      <p title={shortPath(path)} className="flex min-w-0 items-center gap-2">
        <FolderInput aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 wrap-anywhere">{words.belongs(name)}</span>
      </p>
      <span className="flex">
        <Button variant="ghost" size="compact" disabled={going !== null} onClick={() => void move()} className="text-primary-text">
          {words.there}
        </Button>
        <Button variant="ghost" size="compact" onClick={() => letStay([chat.id])}>
          {words.stays}
        </Button>
      </span>
    </div>
  );
}
