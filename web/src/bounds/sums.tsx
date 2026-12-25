import type { Finish, Mode, Never } from "@/api/types";
import { text } from "@/text";

interface SumsProps {
  finish: Finish;
  /** What is left alone. */
  never: readonly Never[];
  /** See `InForce`. */
  ownBranch: boolean;
  /** Of those who are meant. "each": everybody has another one. Missing where it is not about one chat. */
  mode?: Mode | "each";
}

/** The whole of it in three plain sentences: what will be done, what will not, and what is asked about. */
export function Sums({ finish, never, ownBranch, mode }: SumsProps) {
  const words = text.bounds;
  const { does, doesHere, leaves, short } = words;
  const left = [...(finish === "task" ? [] : [leaves[finish]]), ...never.map((what) => short[what])];
  const isHeld = finish !== "task" || never.length > 0;
  const asksOf = (one: Mode) => (one === "auto" && isHeld ? words.asksBeyond : words.asksIn[one]);
  const asks = mode === undefined ? words.asksByMode : mode === "each" ? words.asksEach : asksOf(mode);
  const rows = [
    [words.will, ownBranch ? does[finish] : { ...does, ...doesHere }[finish]],
    [words.willNot, left.length > 0 ? left.join(", ") : words.leavesNothing],
    [words.asks, asks],
  ];
  return (
    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-raised px-3.5 py-3 text-small">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
