import type { ReactNode } from "react";
import type { Tasks } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { text } from "@/text";

interface TroubleProps {
  said: Pick<Tasks, "problem" | "lacks" | "repair">;
  /** What else can be done about it. */
  children?: ReactNode;
  className?: string;
}

/** Why tasks are missing or not new, and what helps: a sign-in right here, from any device, or a command. */
export function Trouble({ said: { problem, lacks, repair }, children, className }: TroubleProps) {
  const overlay = useOverlay();
  const canSignIn = lacks === "login" || lacks === "boards";
  return (
    <div className={cn("text-small text-soft-foreground wrap-anywhere", className)}>
      <p role="status">{problem}</p>
      {canSignIn ? (
        <Button size="compact" onClick={() => overlay.open("sign-in", "tasks")} className="mt-2">
          {lacks === "login" ? text.tasks.signIn : text.tasks.allowBoards}
        </Button>
      ) : null}
      {repair ? (
        <>
          {canSignIn ? <p className="mt-2.5 text-label text-muted-foreground">{text.tasks.orType}</p> : null}
          <div className="mt-1.5 flex items-center gap-1 rounded-lg bg-sunken ps-2.5">
            <code className="min-w-0 flex-1 py-1.5 font-mono text-label text-foreground">{repair}</code>
            <CopyButton value={repair} label={text.sessions.copy} className="[&_svg]:size-4" />
          </div>
        </>
      ) : null}
      {children}
    </div>
  );
}
