import { type CSSProperties, useState } from "react";
import type { Member, Provider } from "@/api/types";
import { cn } from "@/lib/cn";
import { useInSight } from "@/lib/hooks";
import { useData } from "@/state/data";
import { doingOf, postureOf, shownOf } from "./doing";
import { postures } from "./postures";
import { useSpeaks } from "./talking";

const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

interface Stand {
  x: number;
  row: number;
  side: 1 | -1;
}

/** Where the necks come up for one, two and three of them, and what of that is seen. Beside each other they look apart. */
const GROUPS: readonly { box: readonly [x: number, y: number, size: number]; stands: readonly Stand[] }[] = [
  { box: [5, 3, 32], stands: [{ x: 11, row: 14, side: 1 }] },
  { box: [-1, -2, 62], stands: [{ x: 25, row: 24, side: -1 }, { x: 34.4, row: 13, side: 1 }] },
  { box: [-1, -4, 68], stands: [{ x: 23, row: 27, side: -1 }, { x: 32.4, row: 13, side: 1 }, { x: 41.8, row: 33, side: 1 }] },
];
/** In a slot of 14 pixels a head goes down by about one of them. */
const NOD = 1.1 / 14;

interface HeadsAtWorkProps {
  members: Member[];
  /** Who looks at the work of the others. */
  checker?: string;
}

/**
 * One body, and a head for everyone who works, in the colour of its program. How it holds itself says what it does, and
 * whoever waits for the person has it in its teeth. For those who do not see it the row says it in words.
 */
export function HeadsAtWork({ members, checker }: HeadsAtWorkProps) {
  const [place, setPlace] = useState<SVGSVGElement | null>(null);
  const inSight = useInSight(place);
  const shown = shownOf(members);
  const group = GROUPS[shown.length - 1];
  if (!group) return null;
  const [x, y, size] = group.box;
  return (
    <svg
      ref={setPlace}
      viewBox={`${x} ${y} ${size} ${size}`}
      className="size-full overflow-hidden"
      style={{ "--nod": `${(size * NOD).toFixed(1)}px` } as CSSProperties}
    >
      {shown.map((member, at) => (
        <Head key={member.id} member={member} stand={group.stands[at]!} isChecker={member.id === checker} inSight={inSight} />
      ))}
    </svg>
  );
}

function Head({ member, stand, isChecker, inSight }: { member: Member; stand: Stand; isChecker: boolean; inSight: boolean }) {
  const doing = useData(({ live }) => doingOf(member, live[member.id], isChecker));
  const speaks = useSpeaks(member.id);
  const { way, mouth } = postures[postureOf[doing]];
  return (
    <g data-doing={doing} transform={`translate(${stand.x} ${stand.row}) scale(${stand.side} 1)`}>
      <path d={way} fillRule="evenodd" className={cn(colors[member.provider], speaks && inSight && "animate-nod")} />
      {doing === "waits" ? <circle cx={mouth[0]} cy={mouth[1]} r="5" className="fill-warning-mark" /> : null}
    </g>
  );
}
