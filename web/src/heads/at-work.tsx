import { type CSSProperties, useState } from "react";
import type { Member, Provider } from "@/api/types";
import { cn } from "@/lib/cn";
import { useInSight } from "@/lib/hooks";
import { useIsCut } from "@/net/switch";
import { useData } from "@/state/data";
import { doingOf, postureOf, shownOf } from "./doing";
import { postures, question } from "./postures";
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
/** One that asks is alone, whoever else is at work: the fire needs the room of all of them to be read. */
const ASKS = { box: [1.5, -8.5, 44], stand: { x: 8, row: 25, side: 1 }, fire: { x: 27.5, y: -8.5, size: 0.84 } } as const;
/** In a slot of 14 pixels a head goes down by about one of them. */
const NOD = 1.1 / 14;

interface HeadsAtWorkProps {
  members: Member[];
  /** Who looks at the work of the others. */
  checker?: string;
}

/**
 * One body, and a head for everyone who works, in the colour of its program. How it holds itself says what it does. Whoever waits for the
 * person looks up at them and asks with its fire. For those who do not see it the row says it in words.
 */
export function HeadsAtWork({ members, checker }: HeadsAtWorkProps) {
  const [place, setPlace] = useState<SVGSVGElement | null>(null);
  const inSight = useInSight(place);
  const asks = members.find(({ state }) => state === "waiting");
  const shown = asks ? [asks] : shownOf(members);
  const group = asks ? { box: ASKS.box, stands: [ASKS.stand] } : GROUPS[shown.length - 1];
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
  const isHeld = useIsCut() && doing !== "waits";
  const { way } = postures[postureOf[doing]];
  const { x, y, size } = ASKS.fire;
  return (
    <g data-doing={isHeld ? "held" : doing} transform={`translate(${stand.x} ${stand.row}) scale(${stand.side} 1)`}>
      {/* Whoever is held has no colour, as if frozen in the middle of a word */}
      <path
        d={way}
        fillRule="evenodd"
        className={cn(isHeld ? "fill-muted-foreground" : colors[member.provider], speaks && inSight && !isHeld && "animate-nod")}
      />
      {doing === "waits" ? (
        <g transform={`translate(${x} ${y}) scale(${size})`} className="fill-ball">
          <path d={question.flame} />
          <circle cx={question.spark.x} cy={question.spark.y} r={question.spark.r} />
        </g>
      ) : null}
    </g>
  );
}
