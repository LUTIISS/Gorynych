import type { Provider } from "@/api/types";
import type { Doing } from "@/heads/doing";
import { cn } from "@/lib/cn";
import { body, cough, fires, heads, type Posture } from "./gorynych";
import { heroes } from "./heroes";
import type { Part, Piece, Pose } from "./kit";
import type { Companion } from "./mood";
import { anvil, campfire, hammer, letter, sparks } from "./props";

/** What each program does in this chat right now. Whoever is not at work is missing. */
export type AtWork = Partial<Record<Provider, Doing>>;

/** What moves, and how. Each of these is a turn or a step of something flat. */
const moves: Record<Part, string> = {
  left: "animate-stride",
  right: "animate-stride [animation-delay:-240ms]",
  hop: "animate-hop",
  smoke: "animate-drift [transform-box:fill-box]",
  hammer: "animate-strike",
  sparks: "animate-spark",
  // Around the place where it begins
  tail: "animate-sway [transform-origin:14px_56px]",
  letter: "animate-hand-over",
};
const steps: ReadonlySet<Part> = new Set(["left", "right", "hop"]);
/** Only while words come, though the work may go on longer. */
const labours: ReadonlySet<Part> = new Set(["smoke", "hammer", "sparks", "tail"]);

/** Nothing moves while nothing goes on. What is handed over does so once. */
function isMoving(part: Part | undefined, pose: Pose, busy: boolean): part is Part {
  if (part === undefined || part === "letter") return part !== undefined;
  return pose === "walks" ? steps.has(part) : pose === "works" && busy && labours.has(part);
}

/** Drawings of kit.ts as they are, moving only where the pose says so. */
export function Pieces({ pieces, pose, busy = false }: { pieces: readonly Piece[]; pose: Pose; busy?: boolean }) {
  return pieces.map(({ d, ink, part, turn, isPale }, place) => {
    const moved = isMoving(part, pose, busy);
    // A spark that does not fly is not there.
    if (part === "sparks" && !moved) return null;
    // Where it is stands around it: what moves takes the place of a transform on the same element.
    return (
      <g key={place} transform={turn}>
        <path
          d={d}
          fillRule="evenodd"
          opacity={isPale ? 0.5 : undefined}
          className={moved ? moves[part] : undefined}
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
      {who === "gorynych" ? <Gorynych pose={pose} atWork={atWork} busy={busy} /> : <Pieces pieces={drawn(who, pose)} pose={pose} busy={busy} />}
    </svg>
  );
}

const kept = new Map<string, Piece[]>();
/** Drawn once, however often the page looks at it. */
function drawn(who: Exclude<Companion, "gorynych">, pose: Pose): Piece[] {
  const name = `${who} ${pose}`;
  const pieces = kept.get(name) ?? heroes[who][pose]();
  kept.set(name, pieces);
  return pieces;
}

const PROGRAMS: readonly Provider[] = ["claude", "codex", "antigravity"];
const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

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
  const smith = pose === "works" ? SMITHS.find((program) => isForging(atWork[program])) : undefined;
  // The one in the middle runs out of fire for whichever it is: that one is named in the limits.
  const postureOf = (program: Provider, place: number): Posture => {
    if (pose === "spent" && place === 1) return "spent";
    if (program === smith) return "forges";
    const doing = atWork[program];
    return doing && (pose === "works" || pose === "needed") ? working[doing] : others[pose];
  };
  // The first head looks the other way, so its anvil stands on the other side.
  const side = smith === "claude" ? "translate(57.5 0) scale(-1 1)" : undefined;
  return (
    <>
      {pose === "sleeps" ? <Pieces pieces={campfire} pose={pose} /> : null}
      {smith ? (
        <g transform={side}>
          <Pieces pieces={[...anvil, ...sparks]} pose={pose} busy={busy} />
        </g>
      ) : null}
      <g className="transition-transform duration-300" style={{ transform: isLow ? "translateY(5px)" : undefined }}>
        <Pieces pieces={body} pose={pose} />
        {[0, 2, 1].map((place) => {
          const program = PROGRAMS[place]!;
          const { way, mouth } = heads[place]![postureOf(program, place)];
          const [x, y] = mouth;
          const [outside, inside] = fires[place]!;
          const doing = atWork[program];
          const isNodding = busy && pose === "works" && isForging(doing);
          return (
            <g key={program} style={{ transform: pose === "sleeps" ? "translateY(9px)" : undefined }}>
              <path d={way} fillRule="evenodd" className={cn(colors[program], isNodding && "animate-forge")} />
              {program === smith ? (
                <g transform={`translate(${x} ${y}) rotate(${program === "claude" ? -84 : 84})`}>
                  <g className={busy ? moves.hammer : undefined}>
                    <Pieces pieces={hammer} pose={pose} />
                  </g>
                </g>
              ) : null}
              {doing === "waits" && pose === "needed" ? (
                <g transform={`translate(${x} ${y})`}>
                  <g className={moves.letter}>
                    <Pieces pieces={letter} pose={pose} />
                  </g>
                </g>
              ) : null}
              {pose === "spent" && place === 1 ? (
                <g transform={`translate(${x + 3} ${y - 4})`}>
                  <path d={cough} className="animate-puff fill-muted-foreground [transform-box:fill-box]" />
                </g>
              ) : null}
              {pose === "done" ? (
                <g className="animate-flare" style={{ transformOrigin: `${x}px ${y}px` }}>
                  <path d={outside} className="fill-fire" />
                  <path d={inside} className="fill-heat" />
                </g>
              ) : null}
            </g>
          );
        })}
      </g>
    </>
  );
}
