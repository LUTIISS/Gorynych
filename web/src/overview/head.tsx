import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { useNow } from "@/lib/hooks";
import { ago } from "@/lib/time";
import { ArrangeMenu } from "@/overview/arrange-menu";
import { make, useDigest } from "@/overview/digest";
import type { Sheet } from "@/overview/edits";
import { text } from "@/text";

interface HeadProps {
  title: ReactNode;
  /** Under the title: how fresh it is. */
  below: ReactNode;
  /** The way back, on a phone. */
  before?: ReactNode;
  /** What can be done with it, and with the place it lies in. */
  children: ReactNode;
}

/** As high as the head of the chat beside it. */
export function Head({ title, below, before, children }: HeadProps) {
  return (
    <header data-head className="shrink-0 border-b pt-safe-top pe-1.5 ps-4 max-md:has-[[data-before]]:ps-1">
      <div className="flex min-h-header items-center">
        {before}
        <div className="min-w-0 flex-1 py-1">
          {title}
          {below}
        </div>
        {children}
      </div>
    </header>
  );
}

interface OverviewHeadProps {
  project: Project;
  title: ReactNode;
  /** What can be done with the place it lies in. */
  children?: ReactNode;
}

/** Of the overview of a project: the name of it, how fresh it is, and what can be done with it. */
export function OverviewHead({ project, title, children }: OverviewHeadProps) {
  const { digest } = useDigest(project.id);
  return (
    <Head title={title} below={<Made sheet={digest} instead={project.name} />}>
      <Renew sheet={digest} onRenew={() => void make(project.id)} />
      <ArrangeMenu />
      {children}
    </Head>
  );
}

interface MadeProps {
  sheet: Sheet | undefined;
  /** What stands there before the first one. */
  instead?: string;
}

/** When it was written, or that a new one is on its way. */
export function Made({ sheet, instead }: MadeProps) {
  const now = useNow();
  const isNewComing = sheet?.making && sheet.at !== undefined;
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
      {isNewComing ? null : <p className="truncate empty:hidden">{sheet?.at ? ago(sheet.at, now) : instead}</p>}
    </div>
  );
}

export function Renew({ sheet, onRenew }: { sheet: Sheet | undefined; onRenew(): void }) {
  if (!sheet?.at) return null;
  return (
    <Tip label={text.overview.renew}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={text.overview.renew}
        disabled={sheet.making}
        onClick={onRenew}
        className="[&_svg]:size-4"
      >
        <RotateCw className={sheet.making ? "animate-turn" : undefined} />
      </Button>
    </Tip>
  );
}
