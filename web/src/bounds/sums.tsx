import type { Finish, Mode } from "@/api/types";
import { text } from "@/text";

interface SumsProps {
  finish: Finish;
  /** Of those who are meant. "each": everybody has another one. Missing where it is not about one chat. */
  mode?: Mode | "each";
}

/** The whole of it in three plain sentences: what will be done, what will not, and what is asked about. */
export function Sums({ finish, mode }: SumsProps) {
  const words = text.bounds;
  const asks = mode === undefined ? words.asksByMode : mode === "each" ? words.asksEach : words.asksIn[mode];
  const rows = [
    [words.will, words.does[finish]],
    [words.willNot, words.leaves[finish]],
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
