import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useSearchParams } from "wouter";
import type { HistoryStep } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useMedia, useNow } from "@/lib/hooks";
import { dayName, isSameDay } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { historyAddress, projectAddress } from "@/lib/windows";
import { PlaceContext, usePlace } from "@/overview/context";
import { useSayInNewChat } from "@/overview/say";
import { ProjectScreen } from "@/project/project-screen";
import { Screen } from "@/shell/screen";
import { useData } from "@/state/data";
import { text } from "@/text";
import { type Row, widthOf } from "./graph";
import { Between, type Frame, useHeight } from "./lanes";
import { daysOf, isLoose, type Line, type Loose } from "./rows";
import { useHistory } from "./shelf";
import { LooseRow, StepRow } from "./step-row";
import { useRows } from "./use-rows";

/** Of the columns that have a place of their own: on a narrow page the words need the room. */
const [FEW, MANY] = [4, 12];
const NARROW = "(width < 48rem)";

/** Every commit of a project with the branches and the working copies, and with the chat that has made it. */
export function HistoryScreen({ id }: { id: string }) {
  const project = useData((data) => data.projects.find((one) => one.id === id));
  const say = useSayInNewChat(id);
  const place = useMemo(() => project && { project, say }, [project, say]);
  // It has the words for a project that is not there, or not yet.
  if (!place) return <ProjectScreen id={id} />;
  return (
    <PlaceContext value={place}>
      <Whole key={id} />
    </PlaceContext>
  );
}

function Whole() {
  const { project } = usePlace();
  const [params] = useSearchParams();
  const [, navigate] = useLocation();
  const everybody = params.has("all");
  const { value, isLoading, problem, again, older, isWhole } = useHistory(project.id, everybody);
  // A chat only knows how the number begins.
  const asked = params.get("at") ?? undefined;
  const open = asked && (value?.commits.find(({ hash }) => hash.startsWith(asked))?.hash ?? asked);
  const isSlow = useSlow(value === undefined && isLoading);
  const words = text.history;

  // Whoever comes for one that lies further back is led there.
  const isMissing = open !== undefined && value !== undefined && !value.commits.some(({ hash }) => hash === open);
  const looksFurther = isMissing && value.more && !isWhole;
  useEffect(() => {
    if (looksFurther && !isLoading) older();
  }, [looksFurther, isLoading, value]);

  const go = useCallback(
    (at: string | undefined, all: boolean) => navigate(historyAddress(project.id, { at, everybody: all }), { replace: true }),
    [project.id, navigate],
  );
  // Where all branches of the servers are here as well there is nothing to choose.
  const isChoice = everybody || (value?.others ?? 0) > 0;
  return (
    <Screen title={words.title} below={project.name} back={projectAddress(project.id)} isDeep>
      {isChoice ? (
        <div className="mb-4">
          <Segmented
            label={words.whose}
            value={everybody ? "everybody" : "here"}
            options={[
              { value: "here", label: words.onThisMac },
              { value: "everybody", label: words.everybody },
            ]}
            onChange={(whose) => go(open, whose === "everybody")}
          />
        </div>
      ) : null}
      {isMissing && !looksFurther && !isLoading ? (
        <p role="status" className="mb-4 text-small text-soft-foreground">
          {words.gone(open.slice(0, 7))}
        </p>
      ) : null}
      {value ? (
        value.commits.length > 0 ? (
          <Graph open={open} everybody={everybody} onOpen={(at) => go(at, everybody)} />
        ) : (
          <p className="text-soft-foreground">{words.none}</p>
        )
      ) : problem !== undefined ? (
        <Failure title={words.title} problem={words.failed(problem)} onRetry={again} />
      ) : isSlow ? (
        <SkeletonRows count={8} className="h-row rounded-md" />
      ) : null}
    </Screen>
  );
}

interface GraphProps {
  open: string | undefined;
  everybody: boolean;
  onOpen(hash: string | undefined): void;
}

function Graph({ open, everybody, onOpen }: GraphProps) {
  const { value, isLoading, older, isWhole, rows, signsOf, chatOf, own } = useRows({ everybody, asksForPulls: true });
  const now = useNow();
  const height = useHeight();
  const most = useMedia(NARROW) ? FEW : MANY;
  const columns = useMemo(() => widthOf(rows), [rows]);
  const frame = useMemo((): Frame => ({ columns, most, height }), [columns, most, height]);
  const days = useMemo(() => daysOf(rows, (one, other) => isSameDay(one, Date.parse(other))), [rows]);
  const list = useRef<HTMLDivElement>(null);
  const words = text.history;

  // Only whoever has come by an address is led to the place: under a finger nothing moves.
  const asked = useRef(open);
  const isThere = asked.current !== undefined && rows.some(({ step }) => step.hash === asked.current);
  useEffect(() => {
    if (!isThere) return;
    list.current?.querySelector(`[data-step="${asked.current}"]`)?.scrollIntoView({ block: "center" });
    asked.current = undefined;
  }, [isThere]);

  const latest = useRef({ open, onOpen });
  latest.current = { open, onOpen };
  const toggle = useCallback((hash: string) => latest.current.onOpen(latest.current.open === hash ? undefined : hash), []);

  return (
    <div ref={list} onKeyDown={walk} className="@container min-w-0">
      {days.map((day, place) => (
        <section key={day.at} aria-label={dayName(day.at, now)}>
          <div className="flex gap-1">
            <Between row={days[place - 1]?.rows.at(-1)} frame={frame} />
            <h2 className="px-2 pt-4 pb-1 text-small font-medium text-muted-foreground first-letter:uppercase">{dayName(day.at, now)}</h2>
          </div>
          <ol>
            {day.rows.map((row) =>
              isRowLoose(row) ? (
                <LooseRow key={row.step.hash} row={row} frame={frame} own={own} isNamed={isOneOfMany(row, day.rows)} />
              ) : (
                <StepRow
                  key={row.step.hash}
                  row={row as Row<HistoryStep>}
                  frame={frame}
                  signs={signsOf(row.step as HistoryStep)}
                  own={own}
                  chat={chatOf(row.step as HistoryStep)}
                  day={day.at}
                  now={now}
                  isOpen={row.step.hash === open}
                  onToggle={toggle}
                />
              ),
            )}
          </ol>
        </section>
      ))}
      <div className="flex min-h-12 items-end gap-1">
        <Between row={value?.more ? rows.at(-1) : undefined} frame={frame} fades />
        {value?.more && !isWhole ? (
          <Button variant="ghost" size="compact" disabled={isLoading} onClick={older} className="px-2">
            {words.older}
          </Button>
        ) : (
          <p className="px-2 py-2 text-small text-muted-foreground">{value?.more ? words.farther : words.begin}</p>
        )}
      </div>
    </div>
  );
}

const isOneOfMany = ({ step }: Row<Loose>, rows: readonly Row<Line>[]) =>
  rows.filter((row) => isRowLoose(row) && row.step.tree.head === step.tree.head).length > 1;

const isRowLoose = (row: Row<Line>): row is Row<Loose> => isLoose(row.step);

/** Up and down from one commit to the next, as in every list. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const row = event.target instanceof Element ? event.target.closest("li[data-step]") : null;
  if (!by || !row || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("li[data-step]")];
  const next = all[all.indexOf(row as HTMLElement) + by]?.querySelector<HTMLElement>("button[aria-expanded]");
  if (!next) return;
  event.preventDefault();
  next.focus();
}
