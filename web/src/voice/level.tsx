import { useEffect, useRef } from "react";
import { countdown } from "@/lib/time";
import { useStore } from "@/state/store";
import { sound } from "./speech";

/** As many as fit on a wide screen. On a narrow one the oldest find no place in the line. */
const BARS = 128;
/** Of the height. In silence there is still a line, so that one sees where the sound will be. */
const LOWEST = 0.1;

/**
 * The sound of the last seconds, the newest at the right. Twenty times a second, so it is drawn past React. For those who
 * want less motion it steps four times a second, with the loudest of each quarter.
 */
export function Level() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = [...(box.current?.children ?? [])] as HTMLElement[];
    const heights: number[] = bars.map(() => LOWEST);
    const pace = matchMedia("(prefers-reduced-motion: reduce)").matches ? 5 : 1;
    let quarter: number[] = [];
    return sound.subscribe(() => {
      quarter.push(sound.get().level);
      if (quarter.length < pace) return;
      heights.unshift(Math.max(LOWEST, ...quarter));
      heights.pop();
      quarter = [];
      bars.forEach((bar, at) => {
        bar.style.transform = `scaleY(${heights[at]})`;
      });
    });
  }, []);
  return (
    <div
      ref={box}
      aria-hidden="true"
      data-level
      // From the right to the left. Those that do not fit go to the next line, which nobody sees.
      className="flex h-6 min-w-0 flex-1 flex-row-reverse flex-wrap gap-x-0.5 overflow-hidden mask-l-from-85% text-foreground"
    >
      {Array.from({ length: BARS }, (_, at) => (
        <span key={at} className="h-6 w-0.5 rounded-full bg-current" style={{ transform: `scaleY(${LOWEST})` }} />
      ))}
    </div>
  );
}

/** How long it has been going on, by the sound itself. */
export function Elapsed() {
  const seconds = useStore(sound, (now) => Math.floor(now.seconds));
  return (
    <span role="timer" className="shrink-0 text-small text-muted-foreground tabular-nums">
      {countdown(seconds * 1000)}
    </span>
  );
}
