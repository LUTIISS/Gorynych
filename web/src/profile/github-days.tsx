import { type PointerEvent, useMemo, useState } from "react";
import { readDays } from "@/api/calls";
import { problemText } from "@/api/request";
import type { GithubDay, GithubDays as Said } from "@/api/types";
import { cn } from "@/lib/cn";
import { useNow, useWhileSeen } from "@/lib/hooks";
import { language, locale } from "@/lib/language";
import { date } from "@/lib/time";
import { useWidth } from "@/lib/use-width";
import { Trouble } from "@/project/trouble";
import { Card, Line } from "@/settings/parts";
import { text } from "@/text";
import { columnsOf, inARow, monthsOf, type Strength, strengthOf } from "./calendar";

const words = text.profile.github;
const EVERY = 5 * 60_000;
/** A square and the gap after it, in points. */
const [SQUARE, GAP] = [11, 3];
const STEP = SQUARE + GAP;
const MOST_WEEKS = 53;

/** The green ones, as everybody knows them (index.css). */
const greens: Record<Strength, string> = {
  0: "fill-(--square-0)",
  1: "fill-(--square-1)",
  2: "fill-(--square-2)",
  3: "fill-(--square-3)",
  4: "fill-(--square-4)",
};

const noon = (day: string) => `${day}T12:00:00`;
const month = (day: string) => new Date(noon(day)).toLocaleDateString(locale, { month: "short" }).replace(".", "");

/** How much was done on GitHub today and in the year, so that nobody has to go there for it. */
export function GithubDays() {
  const [said, setSaid] = useState<Said>();
  const [problem, setProblem] = useState<string>();
  useWhileSeen(() => void readDays().then(setSaid, (error) => setProblem(problemText(error))), EVERY, "");
  return (
    <Line id="github">
      <Card title={said?.me ? words.of(said.me) : "GitHub"}>
        <div className="flex flex-col gap-3 px-4 py-3.5">
          {said?.me ? <Squares said={said} /> : null}
          {said && !said.me ? (
            <>
              <p className="text-small text-soft-foreground">{words.lead}</p>
              <Trouble said={said} />
            </>
          ) : null}
          {said?.me && said.problem ? <p className="text-small text-muted-foreground">{words.old(said.problem)}</p> : null}
          {said ? null : problem ? (
            <p role="status" className="text-small text-soft-foreground">
              {problem}
            </p>
          ) : (
            <div role="status" aria-label={text.common.loading} className="skeleton h-28 rounded-lg" />
          )}
        </div>
      </Card>
    </Line>
  );
}

function Squares({ said: { days, total } }: { said: Said }) {
  const now = useNow();
  const [box, width] = useWidth();
  const [looked, setLooked] = useState<GithubDay>();
  const weeks = Math.min(MOST_WEEKS, Math.max(1, Math.floor((width + GAP) / STEP)));
  const columns = useMemo(() => columnsOf(days, weeks, language === "en" ? 0 : 1), [days, weeks]);
  const strength = useMemo(() => strengthOf(days), [days]);
  const today = days.at(-1)?.many ?? 0;
  const week = days.slice(-7).reduce((sum, { many }) => sum + many, 0);
  const row = inARow(days);
  const facts = [
    [words.today, today],
    [words.week, week],
    [words.row, words.days(row)],
    [words.year, total],
  ] as const;

  /** One ear for all squares, and a finger reads them as well as a mouse. */
  const look = ({ clientX, clientY, currentTarget }: PointerEvent<SVGSVGElement>) => {
    const { left, top } = currentTarget.getBoundingClientRect();
    setLooked(columns[Math.floor((clientX - left) / STEP)]?.[Math.floor((clientY - top) / STEP)]);
  };

  return (
    <>
      <dl className="grid grid-cols-4 gap-2">
        {facts.map(([name, many]) => (
          <div key={name} className="flex min-w-0 flex-col-reverse">
            <dt className="truncate text-small text-muted-foreground">{name}</dt>
            <dd className="truncate text-title font-semibold tabular-nums">{many.toLocaleString(locale)}</dd>
          </div>
        ))}
      </dl>
      <div ref={box} className="min-w-0">
        {width > 0 ? (
          <>
            <div aria-hidden="true" className="relative h-4.5 text-label text-muted-foreground">
              {monthsOf(columns).map(({ column, day }) => (
                <span key={day} className="absolute" style={{ insetInlineStart: column * STEP }}>
                  {month(day)}
                </span>
              ))}
            </div>
            <svg
              role="img"
              aria-label={words.inShort(total, today)}
              width={weeks * STEP - GAP}
              height={7 * STEP - GAP}
              onPointerMove={look}
              onPointerDown={look}
              onPointerLeave={() => setLooked(undefined)}
              className="block touch-pan-y"
            >
              {columns.map((days, column) =>
                days.map((day, place) =>
                  day ? (
                    <rect
                      key={day.day}
                      x={column * STEP}
                      y={place * STEP}
                      width={SQUARE}
                      height={SQUARE}
                      rx={2.5}
                      className={cn(greens[strength(day.many)], day === looked && "stroke-foreground")}
                    />
                  ) : null,
                ),
              )}
            </svg>
          </>
        ) : null}
      </div>
      <p className="text-small text-muted-foreground tabular-nums">{looked ? words.day(date(noon(looked.day), now), looked.many) : words.hint}</p>
    </>
  );
}
