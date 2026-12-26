import { ChevronRight, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import type { ChatEvent, EventBody } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { sumUp, undoReturn } from "./undo";

type Returned = ChatEvent & { body: Extract<EventBody, { kind: "returned" }> };

/**
 * The person has put files back to how they were. It stands in the chat for good, and as long as it was the last time one press takes it
 * back. The agents are told of it with the next message.
 */
export function ReturnedLine({ event: { chatId, body }, isLast }: { event: Returned; isLast: boolean }) {
  const [isOpen, setOpen] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const id = useId();
  const { files, more = 0, stayed = [], moment, undoes } = body;
  const isUndone = undoes !== undefined;
  const undo = async () => {
    setBusy(true);
    await undoReturn(chatId, moment!);
    setBusy(false);
  };
  return (
    <div className="px-2 text-small text-muted-foreground md:px-2.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={isOpen ? id : undefined}
          onClick={() => setOpen(!isOpen)}
          className="flex min-h-control min-w-0 items-center gap-2 rounded-md px-1.5 text-start transition-colors duration-150 hover:bg-hover hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0"
        >
          <Undo2 aria-hidden="true" className={cn(isUndone && "-scale-x-100")} />
          <span className="min-w-0">{sumUp(files.length + more, stayed.length, isUndone)}</span>
          <ChevronRight aria-hidden="true" className={cn("transition-transform duration-150", isOpen && "rotate-90")} />
        </button>
        {isLast && moment ? (
          <Button variant="ghost" size="compact" disabled={isBusy} onClick={() => void undo()} className="px-2 md:px-3">
            {isUndone ? text.before.again : text.before.undo}
          </Button>
        ) : null}
      </div>
      {isOpen ? (
        <ul id={id} className="flex max-h-detail flex-col overflow-y-auto ps-7.5 pt-0.5 pb-2 font-mono wrap-anywhere">
          {files.map((file) => (
            <li key={file}>{file}</li>
          ))}
          {more > 0 ? <li className="font-sans">{text.before.more(more)}</li> : null}
          {stayed.map((file) => (
            <li key={`stayed ${file}`} className="text-danger">
              {file}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
