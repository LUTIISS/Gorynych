import type { Provider } from "@/api/types";
import { cn } from "@/lib/cn";
import type { Doing } from "@/heads/doing";
import type { Companion, Mood } from "./mood";
import { body, cough, fires, heads, type Part, props, type Row, shapes, states } from "./outlines";

/** Also what he does only once in a while, and once. */
export type Pose = Mood | "walks" | "done";
/** What each program does in this chat right now. Whoever is not at work is missing. */
export type AtWork = Partial<Record<Provider, Doing>>;

/** What moves, and how. Each of these is a turn or a step of something flat, and none runs while nothing goes on. */
const moves: Record<Part, string> = {
  smoke: "animate-drift [transform-box:fill-box]",
  flame: "animate-flicker [transform-box:fill-box]",
  hammer: "animate-strike",
  sparks: "animate-spark",
  left: "animate-stride",
  right: "animate-stride [animation-delay:-240ms]",
  letter: "animate-hand-over",
  hop: "animate-hop",
  // Around the place where it begins
  tail: "animate-sway [transform-origin:14px_56px]",
};
/** What goes on as long as the state does. Everything else happens once, or while he is doing it. */
const lasting: ReadonlySet<Part> = new Set(["smoke", "hammer", "sparks", "tail"]);

function Pieces({ rows, busy = true }: { rows: readonly Row[]; busy?: boolean }) {
  return rows.map(([shape, ink, { part, turn, pale } = {}], place) => {
    // A spark that does not fly is not there.
    if (part === "sparks" && !busy) return null;
    // Where it is stands around it: what moves takes the place of a transform on the same element.
    return (
      <g key={place} transform={turn}>
        <path
          d={shapes[shape]}
          opacity={pale ? 0.6 : undefined}
          fillRule="evenodd"
          className={part && (busy || !lasting.has(part)) ? moves[part] : undefined}
          style={{ fill: `var(--ink-${ink})` }}
        />
      </g>
    );
  });
}

interface FigureProps {
  who: Companion;
  pose: Pose;
  atWork?: AtWork;
  /** Words come or a command runs at this moment. Without that he stands still, though he is at work. */
  busy?: boolean;
  className?: string;
}

/** A companion on the ground of its picture. It says nothing that is not written somewhere else. */
export function Figure({ who, pose, atWork = {}, busy = false, className }: FigureProps) {
  return (
    <svg viewBox="-16 -14 112 78" aria-hidden="true" data-pose={pose} data-busy={busy || undefined} className={cn("overflow-visible", className)}>
      {who === "gorynych" ? <Gorynych pose={pose} atWork={atWork} busy={busy} /> : <Pieces rows={states[who][pose]} busy={busy} />}
    </svg>
  );
}

const PROGRAMS: readonly Provider[] = ["claude", "codex", "antigravity"];
const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

type Posture = keyof (typeof heads)[number];
const working: Record<Doing, Posture> = { waits: "awake", writes: "bowed", works: "bowed", checks: "narrow", thinks: "up" };
const others: Record<Pose, Posture> = {
  needed: "awake",
  works: "calm",
  sits: "calm",
  spent: "awake",
  sleeps: "asleep",
  rests: "calm",
  walks: "calm",
  done: "salute",
};

const isForging = (doing: Doing | undefined) => doing === "writes" || doing === "works";
/** Who has the hammer when several work: whoever stands nearest to the anvil. */
const SMITHS: readonly Provider[] = ["antigravity", "codex", "claude"];

/** His heads are the programs: whoever works has its head at work, and the others are up to what the whole of him does. */
function Gorynych({ pose, atWork, busy }: { pose: Pose; atWork: AtWork; busy: boolean }) {
  const isLow = pose === "sits" || pose === "sleeps";
  const isWalking = pose === "walks";
  // The one in the middle runs out of fire for whichever it is: that one is named in the limits.
  const postureOf = (program: Provider, place: number): Posture => {
    if (pose === "spent" && place === 1) return "spent";
    if (program === smith) return "forges";
    const doing = atWork[program];
    return doing && (pose === "works" || pose === "needed") ? working[doing] : others[pose];
  };
  const smith = pose === "works" ? SMITHS.find((program) => isForging(atWork[program])) : undefined;
  // The first head looks the other way, so its anvil stands on the other side.
  const side = smith === "claude" ? "translate(57.5 0) scale(-1 1)" : undefined;
  const [left, right] = body.legs;
  return (
    <>
      {pose === "sleeps" ? <Pieces rows={props.campfire} /> : null}
      {smith ? (
        <g transform={side}>
          <Pieces rows={props.anvil} />
          <Pieces rows={props.iron} />
          <Pieces rows={props.sparks} busy={busy} />
        </g>
      ) : null}
      <g className="transition-transform duration-300" style={{ transform: isLow ? "translateY(5px)" : undefined }}>
        <Pieces rows={[body.tail]} />
        <Pieces rows={isWalking ? [left, right] : [still(left), still(right)]} />
        <Pieces rows={body.belly} />
        {[0, 2, 1].map((place) => {
          const program = PROGRAMS[place]!;
          const head = heads[place]![postureOf(program, place)];
          const doing = atWork[program];
          const isNodding = busy && pose === "works" && isForging(doing);
          return (
            <g key={program} style={{ transform: pose === "sleeps" ? "translateY(9px)" : undefined }}>
              <path d={shapes[head.way]} fillRule="evenodd" className={cn(colors[program], isNodding && "animate-forge")} />
              {program === smith ? (
                <g transform={`translate(${head.mouth[0]} ${head.mouth[1]}) rotate(${program === "claude" ? -84 : 84})`}>
                  <g className={busy ? "animate-strike" : undefined}>
                    <Pieces rows={props.hammer} />
                  </g>
                </g>
              ) : null}
              {doing === "waits" && pose === "needed" ? (
                <g transform={`translate(${head.mouth[0]} ${head.mouth[1]})`}>
                  <g className="animate-hand-over">
                    <Pieces rows={props.letter} />
                  </g>
                </g>
              ) : null}
              {pose === "spent" && place === 1 ? (
                <g transform={`translate(${head.mouth[0] + 3} ${head.mouth[1] - 4})`}>
                  <path d={shapes[cough]} className="animate-puff fill-muted-foreground [transform-box:fill-box]" />
                </g>
              ) : null}
              {pose === "done" ? (
                <g className="animate-flare" style={{ transformOrigin: `${head.mouth[0]}px ${head.mouth[1]}px` }}>
                  <path d={shapes[fires[place]![0]]} className="fill-fire" />
                  <path d={shapes[fires[place]![1]]} className="fill-heat" />
                </g>
              ) : null}
            </g>
          );
        })}
      </g>
    </>
  );
}

const still = ([shape, ink]: Row): Row => [shape, ink];
