import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { memoryText } from "@/lib/size";
import { text } from "@/text";

interface LineProps {
  icon: LucideIcon;
  look: "runs" | "ill" | "rests";
  /** Something is being done with it right now. */
  isBusy: boolean;
  name: string;
  /** All of what the name is short for. */
  about?: string;
  memory?: number;
  /** Below the name. */
  children: ReactNode;
  /** At the end: what can be done with it. */
  buttons: ReactNode;
  problem?: string;
}

const looks: Record<LineProps["look"], string> = { runs: "text-success", ill: "text-warning", rests: "text-muted-foreground" };

/** One thing that runs or could run, a server or a container: they stand under each other and are read in the same way. */
export function Line({ icon: Icon, look, isBusy, name, about, memory, children, buttons, problem }: LineProps) {
  return (
    <li aria-label={name} aria-busy={isBusy} className="py-2">
      <div className="flex items-center gap-2.5 text-small">
        <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 self-start", looks[look], isBusy && "animate-breathe")} />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate font-medium" title={about}>
              {name}
            </span>
            {memory === undefined ? null : <span className="shrink-0 tabular-nums">{memoryText(memory)}</span>}
          </p>
          {children}
        </div>
        <div className="-me-2 flex shrink-0">{buttons}</div>
      </div>
      {problem ? (
        <p role="alert" className="mt-1 ps-6.5 text-small whitespace-pre-wrap text-danger wrap-anywhere">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

/** So much of one core a server takes that only waits. From here on it does something, and that is worth a word. */
const WAITS = 5;

export const Processor = ({ share = 0 }: { share?: number }) =>
  share > WAITS ? <span>{text.servers.processor(share)}</span> : null;

/** What is worth knowing about it, one after the other. */
export const Facts = ({ children }: { children: ReactNode }) => (
  <p className="mt-0.5 flex min-w-0 flex-wrap gap-x-2 text-muted-foreground tabular-nums">{children}</p>
);
