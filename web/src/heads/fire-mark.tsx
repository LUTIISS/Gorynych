import { useEffect, useRef, useState } from "react";
import type { Account, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { spentWindow } from "./fire";
import { postures } from "./postures";

const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

/** A head that breathes a small flame, and the flame, drawn with the fire of the site (site/src/fire.ts). It comes out of `mouth`. */
const burning = {
  way: "M-4.5 56V4A8.5 8.5 0 0 1 4 -4.5L7.9 -4.5A2 2 0 0 0 8.14 -4.51L2.72 -6.31Q2.58 -6.36 2.73 -6.38L10.97 -7.37Q11.51 -7.44 11.92 -7.07L14.73 -4.52Q15.13 -4.15 15.68 -4.21L21.64 -4.93Q22.08 -4.99 22.03 -4.54L21.59 -0.99Q21.55 -0.64 21.2 -0.6L14.15 0.25L14.27 1.19L19.8 3.38Q20.13 3.51 19.9 3.78L18.8 5.11Q18.38 5.61 17.74 5.53L9.22 4.42A11 11 0 0 1 7.9 4.5L7.5 4.5A3 3 0 0 0 4.5 7.5V56ZM10.26 -4.18A1.7 1.7 0 1 0 11.32 -4.31Z",
  fire: "M20.27 -0.78Q23.37 -5.21 28.88 -4.56Q31 -4.51 31.54 -5.91Q31.43 -3.49 32.4 -2.97Q33.68 -2.35 36.28 -2.96Q32.95 -0.94 32.15 0.01Q33.19 1.07 33.42 1.6Q31.05 3.35 27.72 3.3Q23.76 3.06 20.45 0.69Z",
  heat: "M20.32 -0.43Q22.2 -2.84 25.51 -2.43Q26.8 -2.3 27.38 -2.96Q27.05 -1.75 27.63 -1.44Q28.4 -1.08 29.31 -1.32Q27.94 -0.37 27.45 0.08Q28.06 0.67 29.26 0.87Q26.74 1.74 24.73 1.58Q22.36 1.47 20.41 0.33Z",
  mouth: "20.4px 0px",
};

/** The two things that are worth a sign, and how long each of them takes. The styles have the same times. */
const TAKES = { coughs: 2_200, burns: 1_500 } as const;
type Turn = keyof typeof TAKES;

/** What happens at this moment, for somebody who is there. Whoever comes later finds it done. */
function useTurn(isSpent: boolean): Turn | undefined {
  const [turn, setTurn] = useState<Turn>();
  const before = useRef(isSpent);
  useEffect(() => {
    if (before.current === isSpent) return;
    before.current = isSpent;
    const next: Turn = isSpent ? "coughs" : "burns";
    setTurn(next);
    const timer = setTimeout(setTurn, TAKES[next], undefined);
    return () => clearTimeout(timer);
  }, [isSpent]);
  return turn;
}

interface FireMarkProps {
  account: Pick<Account, "provider" | "limits">;
  now: number;
  busy?: boolean;
  className?: string;
}

/**
 * The mark of a program. While its subscription is used up, its head hangs there instead: it coughs when the fire runs out,
 * and once the window starts anew it breathes a small flame. Each of them happens once. What it means is always written beside it.
 */
export function FireMark({ account, now, busy, className }: FireMarkProps) {
  const { provider } = account;
  const isSpent = spentWindow(account, now) !== undefined;
  const turn = useTurn(isSpent);
  if (!isSpent && turn !== "burns") return <ProviderMark provider={provider} busy={busy} className={className} />;
  return (
    <svg
      viewBox="5 3 32 32"
      aria-hidden="true"
      data-fire={turn ?? "spent"}
      className={cn("size-4 shrink-0 overflow-visible", className)}
    >
      <g transform="translate(11 14)">
        <path
          d={isSpent ? postures.spent.way : burning.way}
          fillRule="evenodd"
          className={cn(colors[provider], turn === "coughs" && "animate-cough")}
          // The neck ends with the box. Only what comes out of a mouth goes beyond it.
          clipPath="inset(0 0 35px 0)"
        />
        {turn === "coughs" ? (
          <g className="fill-muted-foreground">
            <circle cx="24" cy="4" r="5" className="animate-puff [transform-box:fill-box]" />
            <circle cx="28" cy="1" r="3.4" className="animate-puff [animation-delay:380ms] [transform-box:fill-box]" />
          </g>
        ) : null}
        {turn === "burns" ? (
          <g className="animate-flare" style={{ transformOrigin: burning.mouth }}>
            <path d={burning.fire} className="fill-fire" />
            <path d={burning.heat} className="fill-heat" />
          </g>
        ) : null}
      </g>
    </svg>
  );
}
