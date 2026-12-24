import type { ReactNode } from "react";
import type { Tasks } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface TroubleProps {
  said: Pick<Tasks, "problem" | "repair">;
  /** What else can be done about it. */
  children?: ReactNode;
  className?: string;
}

/** Why tasks are missing or not new, and the command that helps. */
export function Trouble({ said: { problem, repair }, children, className }: TroubleProps) {
  return (
    <div className={cn("text-small text-soft-foreground wrap-anywhere", className)}>
      <p role="status">{problem}</p>
      {repair ? (
        <div className="mt-1.5 flex items-center gap-1 rounded-lg bg-sunken ps-2.5">
          <code className="min-w-0 flex-1 py-1.5 font-mono text-label text-foreground">{repair}</code>
          <CopyButton value={repair} label={text.sessions.copy} className="[&_svg]:size-4" />
        </div>
      ) : null}
      {children}
    </div>
  );
}
