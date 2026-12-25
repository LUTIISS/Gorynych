import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { readApp, readPauses } from "@/api/calls";
import type { Outside, Pause, Pauses } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { useNow } from "@/lib/hooks";
import { clock, moment, span } from "@/lib/time";
import { lastDay, report } from "@/outside/pauses";
import { PhoneSide } from "@/outside/phone-side";
import { text } from "@/text";

const long = (ms: number) => (ms < 60_000 ? text.time.seconds(Math.round(ms / 1000)) : span(ms));

/** Whether a phone could have come in, how often it could not, and what was behind that. */
export function LastDay({ way }: { way: Outside }) {
  const now = useNow();
  const [known, setKnown] = useState<{ kept: Pauses; version: string }>();
  // The Mac tells of the way again when there is something new to ask for.
  useEffect(() => {
    Promise.all([readPauses(), readApp()]).then(
      ([kept, { version }]) => setKnown({ kept, version }),
      // It is only news about what is over. The page has words of its own for a Mac that does not answer.
      () => {},
    );
  }, [way]);
  if (!known) return null;
  return (
    <div className="flex flex-col gap-3 empty:hidden">
      <PhoneSide known={known.kept} now={now} />
      <OwnSide {...known} now={now} />
    </div>
  );
}

/** When the Mac itself has seen that nobody could come in. */
function OwnSide({ kept, version, now }: { kept: Pauses; version: string; now: number }) {
  const words = text.outside;
  const told = lastDay(kept, now);
  if (!told) return null;
  const { pauses, count, longest, why } = told;
  const when = told.isWhole ? words.wholeDay : words.sinceThen(clock(told.since));
  if (!why) return <p className="text-small text-muted-foreground">{words.noPause(when)}</p>;
  return (
    <div className="flex flex-col gap-1 text-small">
      <p>{words.pauses(when, count, long(longest))}</p>
      <p className="max-w-read text-muted-foreground">{words.pauseWhy[why]}</p>
      <details className="group">
        <summary className="flex min-h-control w-fit list-none items-center gap-1.5 rounded-md text-muted-foreground transition-colors duration-150 hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 transition-transform duration-150 group-open:rotate-90" />
          {words.pausesWhen}
        </summary>
        <div className="flex flex-col items-start gap-3 ps-5.5 pb-1">
          <ul
            // After a bad day it scrolls, and there is nothing in it that a key could reach.
            tabIndex={0}
            aria-label={words.pausesWhen}
            className="scroller grid max-h-48 w-full max-w-read grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 sm:grid-cols-[auto_auto_minmax(0,1fr)]"
          >
            {pauses.map((one) => (
              <Row key={one.from} pause={one} now={now} />
            ))}
          </ul>
          <CopyButton value={report(kept, version, now)} label={words.copyPauses} worded />
          <p className="text-muted-foreground">{words.copyPausesHint}</p>
        </div>
      </details>
    </div>
  );
}

function Row({ pause: { from, to, why }, now }: { pause: Pause; now: number }) {
  return (
    <li className="col-span-full grid grid-cols-subgrid tabular-nums">
      <time dateTime={from} className="text-muted-foreground">
        {moment(from, now)}
      </time>
      <span>{long(Date.parse(to) - Date.parse(from))}</span>
      {/* On a phone "yesterday, 10:45 PM" and how long it was fill the whole line */}
      <span className="text-soft-foreground max-sm:col-span-full max-sm:mb-1.5">{text.outside.pauseShort[why]}</span>
    </li>
  );
}
