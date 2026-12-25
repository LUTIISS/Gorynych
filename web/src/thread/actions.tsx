import { Check, ChevronRight, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { ChatEvent, EventBody } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/cn";
import { seenOf } from "@/thread/action";
import { Code, Output } from "@/thread/code-block";
import type { LaneItem } from "@/thread/rounds";
import { text } from "@/text";

type ToolEvent = ChatEvent & { body: Extract<EventBody, { kind: "tool" }> };

/** What a member did between two pieces of text. However much it was, it takes one quiet line until it is opened. */
export function Actions({ tools, allowed }: Extract<LaneItem, { type: "actions" }>) {
  const [first, second] = tools;
  if (!first) {
    // Permission has been given and the action itself is still to come.
    const last = allowed.at(-1);
    return last ? <Line icon={<Check />}>{text.tools.allowed(whatOf(last.body))}</Line> : null;
  }
  if (!second) return <Action event={first} />;

  const failed = tools.filter(({ body }) => body.failed).length;
  return (
    <Disclosure
      line={
        <>
          {text.tools.done(tools.length)}
          {failed > 0 ? (
            <>
              , <span className="text-danger">{text.tools.failedCount(failed)}</span>
            </>
          ) : null}
        </>
      }
    >
      <ul className="ms-2 border-s ps-2.5">
        {tools.map((event) => (
          <li key={event.seq}>
            <Action event={event} />
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function Action({ event: { body } }: { event: ToolEvent }) {
  const { words, under, isRepeated } = seenOf(body);
  const icon = body.failed ? (
    <X className="text-danger" aria-label={text.tools.failed} />
  ) : (
    <Check aria-label={text.tools.ok} />
  );
  const line = (
    <>
      <span className={body.failed ? "text-danger" : "text-soft-foreground"}>{body.name}</span> {words}
    </>
  );
  if (!body.detail && !under) return <Line icon={icon}>{line}</Line>;
  return (
    // What an agent says of it is read to its end also on a phone.
    <Disclosure line={line} icon={icon} cut={body.about ? "line-clamp-2 wrap-anywhere" : undefined} isRepeated={isRepeated}>
      <div className="flex flex-col gap-2 pb-2 ps-6">
        {under ? <Whole label={body.name}>{under}</Whole> : null}
        {body.detail ? <Output label={whatOf({ tool: body.name, title: words })}>{body.detail}</Output> : null}
      </div>
    </Disclosure>
  );
}

function Whole({ label, children }: { label: string; children: string }) {
  return (
    <div className="relative">
      <Code label={label} className="max-h-detail rounded-md border p-3 pe-control whitespace-pre-wrap wrap-anywhere">
        {children}
      </Code>
      <CopyButton value={children} label={text.tools.copy} className="absolute end-0 top-0" />
    </div>
  );
}

/** "Команда pnpm test". The title may be empty, and may say everything by itself. */
export function whatOf({ tool, title }: { tool: string; title: string }): string {
  return title && title !== tool ? `${tool} ${title}` : tool;
}

const lineStyle = "flex min-h-control w-full min-w-0 items-center gap-2 text-start text-small text-muted-foreground";

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className={cn(lineStyle, "[&_svg]:size-4 [&_svg]:shrink-0")}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </p>
  );
}

interface DisclosureProps {
  line: ReactNode;
  icon?: ReactNode;
  /** How the line is cut while it is closed. */
  cut?: string;
  /** All of the line stands below, so it does not grow when it is opened. */
  isRepeated?: boolean;
  children: ReactNode;
}

function Disclosure({ line, icon, cut = "truncate", isRepeated = false, children }: DisclosureProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const arrow = <ChevronRight className={cn("transition-transform duration-150", open && "rotate-90")} />;
  return (
    <div>
      {/* Wider than the text by its own padding, so the words stay in line with the answer */}
      <div className="-mx-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
          className={cn(
            lineStyle,
            "rounded-md px-1.5 transition-colors duration-150",
            "hover:bg-hover hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
          )}
        >
          {icon ?? arrow}
          <span className={cn("min-w-0 flex-1", open && !isRepeated ? "wrap-anywhere" : cut)}>{line}</span>
          {icon ? arrow : null}
        </button>
      </div>
      {open ? <div id={id}>{children}</div> : null}
    </div>
  );
}
