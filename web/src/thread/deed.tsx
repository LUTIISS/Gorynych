import { ChevronRight, PencilLine } from "lucide-react";
import { useId, useState } from "react";
import type { ChatEvent, EventBody } from "@/api/types";
import { cn } from "@/lib/cn";
import { Output } from "@/thread/code-block";
import { text } from "@/text";

type Deed = ChatEvent & { body: Extract<EventBody, { kind: "tool" }> };

/** What the person has changed by hand in a file of the project. The agents are told of it with the next message. */
export function DeedLine({ event: { body } }: { event: Deed }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const name = body.title.split("/").at(-1)!;
  return (
    <div className="px-2 text-small text-muted-foreground md:px-2.5">
      <button
        type="button"
        title={body.title}
        aria-expanded={body.detail ? open : undefined}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-control max-w-full items-center gap-2 rounded-md px-1.5 text-start transition-colors duration-150 hover:bg-hover hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0"
      >
        <PencilLine aria-hidden="true" />
        <span className="min-w-0 truncate">{text.tools.byHand(name)}</span>
        {body.detail ? <ChevronRight aria-hidden="true" className={cn("transition-transform duration-150", open && "rotate-90")} /> : null}
      </button>
      {open && body.detail ? (
        <div id={id} className="ps-7.5 pb-2">
          <Output label={text.tools.byHandChange(name)}>{body.detail}</Output>
        </div>
      ) : null}
    </div>
  );
}
