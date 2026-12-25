import { ChevronRight } from "lucide-react";
import type { Miss, Pauses } from "@/api/types";
import { clock, isSameDay, moment } from "@/lib/time";
import { bothSides, type Case } from "@/outside/both-sides";
import { text } from "@/text";

/** So many are read at once. */
const AT_ONCE = 2;

/** When phones did not get through during the last day, and on which side the fault was. */
export function PhoneSide({ known, now }: { known: Pauses; now: number }) {
  const cases = bothSides(known, now);
  if (cases.length === 0) return null;
  const [first, others] = [cases.slice(0, AT_ONCE), cases.slice(AT_ONCE)];
  return (
    <div className="flex flex-col gap-2 text-small">
      <Cases cases={first} now={now} />
      {others.length > 0 ? (
        <details className="group">
          <summary className="flex min-h-control w-fit list-none items-center gap-1.5 rounded-md text-muted-foreground transition-colors duration-150 hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform duration-150 group-open:rotate-90" />
            {text.outside.missedMore(others.length)}
          </summary>
          <div className="ps-5.5 pb-1">
            <Cases cases={others} now={now} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

function Cases({ cases, now }: { cases: Case[]; now: number }) {
  const words = text.outside;
  return (
    <ul className="flex max-w-read flex-col gap-2">
      {cases.map((one) => (
        <li key={one.miss.from}>
          <p className="font-medium tabular-nums">{words.missed(one.miss.name ?? words.somePhone, whenOf(one.miss, now))}</p>
          <p className="text-muted-foreground">{reasonOf(one)}</p>
        </li>
      ))}
    </ul>
  );
}

function whenOf({ from, to }: Miss, now: number): string {
  const words = text.outside;
  const [begin, end] = [moment(from, now), isSameDay(to, now) || isSameDay(to, Date.parse(from)) ? clock(to) : moment(to, now)];
  return begin === end ? words.missedAt(begin) : words.missedFrom(begin, end);
}

function reasonOf({ miss: { why }, here, isClear }: Case): string {
  const words = text.outside;
  if (here) return words.missHere[here];
  if (!isClear && (why === "refused" || why === "asleep" || why === "silent")) return words.missUnknown[why];
  return words.missThere[why];
}
