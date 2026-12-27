import { useId } from "react";
import { Link } from "wouter";
import type { Chat } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortAgo } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { historyAddress } from "@/lib/windows";
import { Coming } from "@/overview/at-hand";
import { usePlace } from "@/overview/context";
import { cover } from "@/overview/row";
import { Part } from "@/project/part";
import { text } from "@/text";
import { type Row, widthOf } from "./graph";
import { colorOf, type Frame, Lanes, useHeight } from "./lanes";
import { isLoose, type Line, type Sign } from "./rows";
import { Signs } from "./signs";
import { useRows } from "./use-rows";

/** On the page of a project, and beside a chat, where there is less room. */
const [MOST, FEW] = [8, 5];
const COLUMNS = 4;

/** The last commits of a project, on its page. */
export function HistoryPart() {
  const { project } = usePlace();
  return (
    <Part
      title={text.history.title}
      side={
        <Button asChild variant="ghost" size="compact">
          <Link href={historyAddress(project.id)}>{text.history.all}</Link>
        </Button>
      }
    >
      <div className="px-2 py-1.5">
        <Newest most={MOST} />
      </div>
    </Part>
  );
}

/** The same beside a chat. */
export function FewSteps() {
  const { project } = usePlace();
  return (
    <div className="-mx-2">
      <Newest most={FEW} />
      <Link
        href={historyAddress(project.id)}
        className="flex min-h-row items-center rounded-md ps-8 pe-2 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground pointer-coarse:min-h-control"
      >
        {text.history.all}
      </Link>
    </div>
  );
}

function Newest({ most }: { most: number }) {
  const { value, isLoading, problem, again, rows, signsOf, chatOf, own } = useRows();
  const isSlow = useSlow(value === undefined && isLoading);
  const now = useNow();
  const height = useHeight(30);
  const words = text.history;
  if (!value) {
    if (problem === undefined) return isSlow ? <Coming lines={3} /> : null;
    return (
      <div role="alert" className="flex items-center gap-2 px-2 text-small">
        <p className="min-w-0 flex-1 text-soft-foreground">{words.failed(problem)}</p>
        <Button variant="ghost" size="compact" onClick={again}>
          {text.common.retry}
        </Button>
      </div>
    );
  }
  if (value.commits.length === 0) return <p className="px-2 py-1 text-small text-muted-foreground">{words.none}</p>;
  const shown = rows.slice(0, most);
  const frame: Frame = { columns: widthOf(shown), most: COLUMNS, height };
  return (
    <ol aria-label={words.title}>
      {shown.map((row) => (
        <NewStep key={row.step.hash} row={row} frame={frame} own={own} now={now} {...(isLoose(row.step) ? { signs: [] } : { signs: signsOf(row.step), chat: chatOf(row.step) })} />
      ))}
    </ol>
  );
}

interface NewStepProps {
  row: Row<Line>;
  frame: Frame;
  own?: string;
  now: number;
  signs: readonly Sign[];
  /** In which it was made. */
  chat?: Chat;
}

/** One line that leads to the same commit in the whole history. */
function NewStep({ row, frame, own, now, signs, chat }: NewStepProps) {
  const { project } = usePlace();
  const title = useId();
  const { step } = row;
  const isInWork = isLoose(step);
  const isMerge = !isInWork && step.parents.length > 1;
  const member = isInWork ? undefined : chat?.members.find(({ id }) => id === step.memberId);
  return (
    // Its first line stands under the icons of the lists above it.
    <li style={{ minHeight: frame.height }} className="relative flex min-w-0 items-center gap-1 rounded-md ps-1.75 pe-2 text-small transition-colors duration-150 hover:bg-hover">
      <Lanes row={row} frame={frame} isLoose={isInWork} isMerge={isMerge} isHere={own !== undefined && signs.some(({ tree }) => tree?.path === own)} />
      <Link href={historyAddress(project.id, isInWork ? {} : { at: step.hash })} aria-labelledby={title} className={cover} />
      <span id={title} className={cn("min-w-0 flex-1 truncate", (isMerge || isInWork) && "text-muted-foreground")}>
        {isInWork ? text.history.loose(step.tree.changed) : step.subject}
      </span>
      <span className="flex min-w-0 shrink-0 items-center gap-1.5">
        <Signs signs={signs} own={own} color={colorOf(row.color)} most={1} isShort />
        {member ? <ProviderMark provider={member.provider} className="size-3.5" /> : null}
        {isInWork ? null : (
          <time dateTime={step.at} className="min-w-11 shrink-0 text-end text-label text-muted-foreground tabular-nums">
            {shortAgo(step.at, now)}
          </time>
        )}
      </span>
    </li>
  );
}
