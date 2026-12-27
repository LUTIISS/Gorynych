import type { Provider } from "@/api/types";
import { cn } from "@/lib/cn";
import type { Thinks } from "./mind";

/** How far up its scale somebody is, from 0 to 1. Nothing while it has none. */
export function shareOf({ model, level }: Thinks): number | undefined {
  const levels = model?.levels ?? [];
  const place = levels.findIndex(({ id }) => id === level?.id);
  return place === -1 ? undefined : (place + 1) / levels.length;
}

const STEPS = [4, 7, 10, 13];

/** The scale as an icon: as many bars stand out as there is thinking. */
export function Bars({ share = 0, className }: { share?: number; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor" className={cn("size-4 shrink-0", className)}>
      {STEPS.map((height, place) => (
        <rect key={height} x={place * 4 + 0.5} y={15 - height} width="3" height={height} rx="1" opacity={share * STEPS.length > place + 0.01 ? 1 : 0.28} />
      ))}
    </svg>
  );
}

const tones: Record<Provider, string> = { claude: "var(--claude)", codex: "var(--codex)", antigravity: "var(--antigravity)" };

/** For a row without room for words: one bar for each who will answer, as high as they think. */
export function BarOfEach({ all }: { all: { id: string; provider: Provider; now: Thinks }[] }) {
  const shown = all.slice(0, 4);
  const gap = (16 - shown.length * 3) / (shown.length + 1);
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0">
      {shown.map(({ id, provider, now }, place) => {
        const height = 13 * (shareOf(now) ?? 0);
        const x = gap + place * (3 + gap);
        return (
          <g key={id} fill={tones[provider]}>
            <rect x={x} y="2" width="3" height="13" rx="1" opacity="0.25" />
            <rect x={x} y={15 - height} width="3" height={height} rx="1" />
          </g>
        );
      })}
    </svg>
  );
}
