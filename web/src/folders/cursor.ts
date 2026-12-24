import { parentOf, wayTo } from "./paths";
import { type Folder, treeRows, withFolder } from "./rows";
import type { Walk } from "./walk";

/** What the keyboard moves in, whatever it looks like. */
export interface Cursor {
  /** What up and down go through. */
  rows: Folder[];
  /** -1 while the keyboard stands on none of them. */
  at: number;
  to(path: string): void;
  /** Right and left. */
  into(): void;
  out(): void;
  /** Command with up: always to the folder around this one, the home folder too. */
  up(): void;
}

/**
 * With the arrows one passes by many folders. A folder that is only passed by is not looked into: macOS may ask the
 * person whether it is allowed, and such a question must not come up for nothing.
 */
const PASSING = 300;

const placeOf = (rows: Folder[], path: string | undefined) => rows.findIndex((row) => row.path === path);

/** Up and down in one column, right and left from one to the next. `moved` hears of a step that had to wait for the Mac. */
export function columnsCursor(walk: Walk, moved: () => void): Cursor {
  const { home = "", place = home, levels } = walk.state.get();
  const around = parentOf(place, home);
  const beside = levels[around ?? home]?.folders ?? [];
  const rows = around === undefined ? beside : withFolder(beside, place);
  const to = (path: string) => walk.stand(path, walk.isKnown(path) ? undefined : PASSING);
  return {
    rows,
    at: placeOf(rows, place),
    to,
    async into() {
      if (!walk.isKnown(place) && !(await walk.look(place))) return;
      const now = walk.state.get();
      const first = now.levels[place]?.folders?.[0];
      // The person may have gone on while it was being read.
      if (now.place !== place || !first) return;
      to(first.path);
      moved();
    },
    out() {
      if (around !== undefined && around !== home) to(around);
    },
    up() {
      if (around !== undefined) to(around);
    },
  };
}

/** Up and down through everything that is unfolded, right and left unfold and fold. */
export function treeCursor(walk: Walk): Cursor {
  const { home = "", place = home, levels, unfolded } = walk.state.get();
  const around = parentOf(place, home);
  const shown = treeRows(levels, unfolded, wayTo(place, home)).filter((row) => row.kind === "folder");
  const rows = shown.map(({ folder }) => folder);
  const at = placeOf(rows, place);
  const [here, next] = [shown[at], shown[at + 1]];
  return {
    rows,
    at,
    to: (path) => walk.stand(path),
    into() {
      if (!here || here.unfolded === undefined) return;
      // Refused before, and maybe allowed by now.
      if (!here.unfolded || levels[place]?.problem !== undefined) walk.unfold(place);
      else if (next && next.depth > here.depth) walk.stand(next.folder.path);
    },
    out() {
      if (here?.unfolded) walk.fold(place);
      else if (around !== undefined && around !== home) walk.stand(around);
    },
    up() {
      if (around !== undefined) walk.stand(around);
    },
  };
}

interface InList {
  /** The row that the keyboard has come to. */
  pointed: string | undefined;
  point(path: string | undefined): void;
  go(path: string): Promise<boolean>;
  /** To the folder around this one. */
  goUp(): Promise<boolean>;
  moved(): void;
}

/** One folder at a time: up and down in it, right goes in, left goes back. */
export function listCursor(walk: Walk, { pointed, point, go, goUp, moved }: InList): Cursor {
  const { place = "", levels } = walk.state.get();
  const rows = levels[place]?.folders ?? [];
  const back = async () => {
    if (!(await goUp())) return;
    // Onto the row one has come from.
    point(place);
    moved();
  };
  return {
    rows,
    at: placeOf(rows, pointed),
    to: point,
    async into() {
      if (pointed === undefined || !(await go(pointed))) return;
      point(walk.state.get().levels[pointed]?.folders?.[0]?.path);
      moved();
    },
    out: back,
    up: back,
  };
}
