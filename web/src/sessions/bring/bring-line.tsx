import { type ReactNode, useState } from "react";
import type { Bringing } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { bring, goesOn, seen, stop, undo, useBringing } from "@/sessions/bring/bringing";
import { Progress } from "@/sessions/bring/progress";
import { text } from "@/text";

/** Over the list of the terminal: how far it is to add everything, and how that has ended. */
export function BringLine() {
  const bringing = useBringing();
  if (!bringing) return null;
  return goesOn(bringing) ? <Going {...bringing} /> : <Ended {...bringing} />;
}

function Going({ stage, added, total }: Bringing) {
  const words = text.bringing;
  const [isStopping, setStopping] = useState(false);
  return (
    <Line
      title={stage === "looking" ? words.looking : words.working(added, total)}
      below={words.meanwhile}
      foot={<Progress done={added} total={stage === "looking" ? 0 : total} label={text.sessions.title} className="mt-2.5" />}
    >
      <Button
        disabled={isStopping}
        onClick={async () => {
          setStopping(true);
          setStopping(await stop());
        }}
      >
        {isStopping ? words.stopping : words.stop}
      </Button>
    </Line>
  );
}

function Ended({ stage, wish, total, added, archived, failed, problem }: Bringing) {
  const words = text.bringing;
  const [isAsking, setAsking] = useState(false);
  const isStopped = stage === "stopped";
  const title = isStopped ? words.stopped(added, total) : added > 0 ? words.done(added) : words.nothing;
  const lines = [
    added > 0 ? words.lies(added - archived, archived) : isStopped ? undefined : words.noneLeft,
    failed > 0 ? words.failed(failed, problem) : problem,
  ];
  return (
    <Line title={title} below={lines.filter(Boolean).join(" ")} isNews>
      <div className="flex flex-wrap items-center gap-1.5 max-sm:w-full max-sm:*:grow">
        {added > 0 ? (
          <Button variant="ghost" size="compact" onClick={() => setAsking(true)}>
            {words.undo}
          </Button>
        ) : null}
        {isStopped || failed > 0 ? (
          <Button size="compact" onClick={() => void bring(wish)}>
            {isStopped ? words.goOn : words.again}
          </Button>
        ) : null}
        <Button size="compact" onClick={() => void seen()}>
          {words.understood}
        </Button>
      </div>
      <Confirm
        open={isAsking}
        onClose={() => setAsking(false)}
        title={words.undoTitle}
        text={words.undoText(added)}
        action={words.undoAction}
        onConfirm={undo}
      />
    </Line>
  );
}

interface LineProps {
  title: string;
  below: string;
  /** Said to those who listen when it comes. A number that grows is not. */
  isNews?: boolean;
  /** The whole width under the rest. */
  foot?: ReactNode;
  children: ReactNode;
}

function Line({ title, below, isNews, foot, children }: LineProps) {
  return (
    <div role="region" aria-label={text.bringing.title} className="mb-4 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-center gap-x-4 gap-y-2.5 max-sm:flex-col max-sm:items-start">
        <div role={isNews ? "status" : undefined} className="min-w-0 flex-1">
          <h2 className="font-medium tabular-nums">{title}</h2>
          <p className="text-small text-muted-foreground wrap-anywhere">{below}</p>
        </div>
        {children}
      </div>
      {foot}
    </div>
  );
}
