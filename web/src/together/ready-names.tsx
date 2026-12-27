import { useState } from "react";
import type { Sketch } from "@/api/types";
import { useData } from "@/state/data";
import { ready } from "@/together/ready";
import { text } from "@/text";

/** So many stand there at once, or the form would begin under them. */
const FEW = 6;

/** The names of parts that are ready, over an empty form. A press fills it. */
export function ReadyNames({ onTake }: { onTake(sketch: Sketch): void }) {
  const names = useData(({ roles }) => roles.map(({ name }) => name).join("\n"));
  const [all, setAll] = useState(false);
  const left = ready.filter(({ name }) => !names.split("\n").includes(name));
  if (left.length === 0) return null;
  const shown = all ? left : left.slice(0, FEW);
  const pill = "h-control rounded-full border bg-background px-3 text-small transition-colors duration-150 hover:bg-hover";
  return (
    <section aria-label={text.roles.orReady} className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
        {text.roles.orReady}
      </p>
      <ul className="flex flex-wrap gap-2">
        {shown.map((sketch) => (
          <li key={sketch.name}>
            <button type="button" className={pill} onClick={() => onTake(sketch)}>
              {sketch.name}
            </button>
          </li>
        ))}
        {left.length > shown.length ? (
          <li>
            <button type="button" className={`${pill} border-transparent text-muted-foreground`} onClick={() => setAll(true)}>
              {text.roles.moreReady(left.length - shown.length)}
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
