import { useEffect } from "react";
import type { Brought, Chat } from "@/api/types";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { BESIDE, useMedia } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { useOpenPaper } from "@/papers/use-open";
import { useData } from "@/state/data";
import { text } from "@/text";
import { isChanged } from "./brought";
import { Things } from "./things";
import { useAnswer, useBroughtNow } from "./use-brought";

interface BroughtDialogProps {
  open: boolean;
  chatId: string | null;
  onClose(): void;
}

/** Everything that the folder of a chat brings, command by command, before somebody says yes to it. */
export function BroughtDialog({ open, chatId, onClose }: BroughtDialogProps) {
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  const brought = useBroughtNow(chat?.id);
  const isAnswered = brought !== undefined && brought.state !== "asks";
  // Maybe on another device.
  useEffect(() => {
    if (open && isAnswered) onClose();
  }, [open, isAnswered, onClose]);
  const words = text.trust;
  return (
    <Dialog
      open={open && chat !== undefined && !isAnswered}
      onClose={onClose}
      title={words.of}
      description={brought && isChanged(brought.things) ? words.asksChanged : words.asks}
      footer={brought && chat ? <Answers chat={chat} brought={brought} /> : null}
      roomy
    >
      {brought && chat ? <List chat={chat} brought={brought} /> : <SkeletonRows count={3} />}
    </Dialog>
  );
}

function List({ chat, brought }: { chat: Chat; brought: Brought }) {
  const path = useData((data) => data.projects.find(({ id }) => id === chat.projectId)?.path) ?? "";
  const show = useOpenPaper(chat.id);
  const isBeside = useMedia(BESIDE);
  const { leave } = useOverlay();
  // Beside the chat this list would lie over the file. Where there is no room for both the file comes over the list, and a step back
  // leads here again.
  const open = (path: string) => {
    const paper = { path, name: path.slice(path.lastIndexOf("/") + 1), kind: "text" } as const;
    if (isBeside) leave(() => show(paper));
    else show(paper);
  };
  return <Things things={brought.things} folder={chat.folder ?? path} onOpen={open} />;
}

function Answers({ chat, brought }: { chat: Chat; brought: Brought }) {
  const words = text.trust;
  const { answer, isBusy, note } = useAnswer(chat.id, () => {});
  // Whoever is warned is not led to a yes at the same time.
  const isGrave = brought.things.some((thing) => thing.isNew && thing.isGrave);
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {note ? (
        <p role="alert" className="min-w-0 flex-1 basis-lane text-small text-danger">
          {note}
        </p>
      ) : null}
      <Button disabled={isBusy} onClick={() => void answer(brought, false)}>
        {words.without}
      </Button>
      <Button variant={isGrave ? "secondary" : "primary"} disabled={isBusy} onClick={() => void answer(brought, true)}>
        {words.allow}
      </Button>
    </div>
  );
}
