import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { useNow } from "@/lib/hooks";
import { ago } from "@/lib/time";
import { ArrangeMenu } from "@/overview/arrange-menu";
import { make, useDigest } from "@/overview/digest";
import { text } from "@/text";

interface OverviewHeadProps {
  project: Project;
  title: ReactNode;
  /** The way back, on a phone. */
  before?: ReactNode;
  /** What can be done with the place it lies in: a window, a panel. */
  children?: ReactNode;
}

/** The name of it, how fresh it is, and what can be done with it. As high as the head of the chat beside it. */
export function OverviewHead({ project, title, before, children }: OverviewHeadProps) {
  return (
    <header data-head className="shrink-0 border-b pt-safe-top pe-1.5 ps-4 max-md:has-[[data-before]]:ps-1">
      <div className="flex min-h-header items-center">
        {before}
        <div className="min-w-0 flex-1 py-1">
          {title}
          <Made project={project} instead={project.name} />
        </div>
        <Renew project={project} />
        <ArrangeMenu />
        {children}
      </div>
    </header>
  );
}

interface MadeProps {
  project: Project;
  /** What stands there before the first one. */
  instead?: string;
}

/** When it was written, or that a new one is on its way. */
export function Made({ project, instead }: MadeProps) {
  const { digest } = useDigest(project.id);
  const now = useNow();
  const isNewComing = digest?.making && digest.at !== undefined;
  return (
    <div className="text-small text-muted-foreground tabular-nums">
      <p role="status" className="flex items-center gap-1.5 empty:hidden">
        {isNewComing ? (
          <>
            <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
            <span className="truncate">{text.overview.making}</span>
          </>
        ) : null}
      </p>
      {isNewComing ? null : <p className="truncate empty:hidden">{digest?.at ? ago(digest.at, now) : instead}</p>}
    </div>
  );
}

export function Renew({ project }: { project: Project }) {
  const { digest } = useDigest(project.id);
  if (!digest?.at) return null;
  return (
    <Tip label={text.overview.renew}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={text.overview.renew}
        disabled={digest.making}
        onClick={() => void make(project.id)}
        className="[&_svg]:size-4"
      >
        <RotateCw className={digest.making ? "animate-turn" : undefined} />
      </Button>
    </Tip>
  );
}
