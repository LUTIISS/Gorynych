/** What a graph has to know of a commit. */
export interface Commit {
  hash: string;
  /** Of a merge the first one is the branch that it went into. */
  parents: readonly string[];
}

/** A line through one row: from one column at the upper edge to another at the lower one, or only half of it, from or to the dot. */
export interface Thread {
  from: number;
  to: number;
  /** `past` goes by, `in` comes to the dot from above, `out` leaves it downwards. */
  kind: "past" | "in" | "out";
  color: number;
}

export interface Row<T> {
  step: T;
  /** The column of its dot. */
  column: number;
  color: number;
  threads: Thread[];
}

/** The colour of the branch in which everything comes together. */
export const TRUNK = 0;

interface Lane {
  /** The commit that this line is on its way to. */
  waits: string;
  color: number;
}

/** From the newest commit of the main branch back, along that side of each merge into which something went. */
function trunkFrom(steps: readonly Commit[], tip: string | undefined): Set<string> {
  const known = new Map(steps.map((step) => [step.hash, step]));
  const trunk = new Set<string>();
  for (let at = tip && known.get(tip); at && !trunk.has(at.hash); at = known.get(at.parents[0] ?? "")) trunk.add(at.hash);
  return trunk;
}

/**
 * Lays the commits out as people draw them: the main branch straight down at the left, and beside it each line of work in a column of its
 * own, for as long as it goes on. A column that has ended is taken by the next line that begins, so an old project does not walk off to the
 * right. `steps` have what came out of a commit before the commit itself. `tip` is where the main branch stands.
 */
export function layOut<T extends Commit>(steps: readonly T[], tip?: string): Row<T>[] {
  const trunk = trunkFrom(steps, tip);
  const lanes: (Lane | undefined)[] = [];
  let colors = TRUNK;
  /** The one of the main branch that comes next. Only a line to that one may take its column: any other would run through a dot that it has nothing to do with. */
  let next = trunk.size > 0 ? tip : undefined;
  const free = () => {
    const first = trunk.size > 0 ? 1 : 0;
    for (let place = first; ; place += 1) if (!lanes[place]) return place;
  };
  const begin = (hash: string): number => {
    const isMain = hash === next && !lanes[0];
    const place = isMain ? 0 : free();
    lanes[place] = { waits: hash, color: isMain ? TRUNK : ++colors };
    return place;
  };
  const wayTo = (hash: string) => lanes.findIndex((lane) => lane?.waits === hash);

  return steps.map((step) => {
    const before = [...lanes];
    const known = wayTo(step.hash);
    const column = trunk.has(step.hash) ? 0 : known === -1 ? begin(step.hash) : known;
    const color = column === 0 && trunk.size > 0 ? TRUNK : lanes[column]!.color;
    // Whoever was on the way here has arrived.
    for (const [place, lane] of lanes.entries()) if (lane?.waits === step.hash) lanes[place] = undefined;
    if (step.hash === next) next = step.parents[0];
    const out = step.parents.map((parent, place): Thread => {
      const there = wayTo(parent);
      const goesOn = place === 0 && (trunk.has(step.hash) || there === -1 || there > column);
      // Whoever has gone on from the end of the main branch bends over to it.
      const toTrunk = column > 0 && parent === next && !lanes[0];
      if (goesOn && !toTrunk) {
        lanes[column] = { waits: parent, color };
        return { from: column, to: column, kind: "out", color };
      }
      const to = there === -1 ? begin(parent) : there;
      return { from: column, to, kind: "out", color: place === 0 ? color : lanes[to]!.color };
    });
    const past = before.flatMap((lane, place): Thread[] => {
      if (!lane) return [];
      if (lane.waits === step.hash) return [{ from: place, to: column, kind: "in", color: lane.color }];
      return [{ from: place, to: place, kind: "past", color: lane.color }];
    });
    return { step, column, color, threads: [...past, ...out] };
  });
}

/** In columns. */
export const widthOf = (rows: readonly Row<unknown>[]): number =>
  1 + Math.max(0, ...rows.flatMap(({ column, threads }) => [column, ...threads.flatMap(({ from, to }) => [from, to])]));

/** The lines that go on below a row, one for each column. */
export function railsOf({ threads }: Row<unknown>): { column: number; color: number }[] {
  const rails = new Map<number, number>();
  for (const { to, kind, color } of threads) if (kind !== "in" && (kind === "past" || !rails.has(to))) rails.set(to, color);
  return [...rails].map(([column, color]) => ({ column, color }));
}

/** The path of a thread in a row of this height, with the dot in its middle. `x` gives the middle of a column. */
export function pathOf({ from, to, kind }: Thread, height: number, x: (column: number) => number): string {
  const [a, b, middle] = [x(from), x(to), height / 2];
  if (kind === "past") return `M${a} 0V${height}`;
  const [top, bottom] = kind === "in" ? [0, middle] : [middle, height];
  if (a === b) return `M${a} ${top}V${bottom}`;
  const bend = (top + bottom) / 2;
  return `M${a} ${top}C${a} ${bend} ${b} ${bend} ${b} ${bottom}`;
}
