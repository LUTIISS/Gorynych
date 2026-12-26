import { createContext, useEffect, useMemo, useState } from "react";
import { lookInside } from "@/api/calls";
import type { PaperInside, PaperKind } from "@/api/types";
import type { Wanted } from "./desk";

/** Where a file stands among the others of its folder, in the order in which the folder itself lists them. */
export interface Row {
  at: number;
  all: number;
  previous?: Wanted;
  next?: Wanted;
}

/** The row with the way through it. */
export interface Way extends Row {
  go(by: 1 | -1): void;
}

/** From an open file to the ones beside it. Nothing where it stands alone, or where nobody leafs. */
export const WayContext = createContext<Way | null>(null);

/** Whoever looks at one of these looks at the next one as well, wherever the first was found. The others only out of their folder. */
export const isLookedAt = (kind: PaperKind) => kind === "picture" || kind === "film" || kind === "sound";

export function rowIn({ entries, more = 0 }: PaperInside, path: string, whose: string): Row | undefined {
  const files = entries.flatMap(({ path, name, kind }) =>
    path === undefined || kind === "folder" ? [] : [{ path, name, kind, whose, fromFolder: true }],
  );
  // On a Mac "й" may be one letter or two.
  const at = files.findIndex((file) => file.path.normalize() === path.normalize());
  const all = files.length + more;
  return at === -1 || all < 2 ? undefined : { at: at + 1, all, previous: files[at - 1], next: files[at + 1] };
}

/** Folders that were looked into a moment ago: with every step through one of them it would be asked about again. */
const known = new Map<string, { inside: PaperInside; asked: number }>();
const MOST = 20;
/** In milliseconds. An agent may put another picture there while somebody leafs. */
const FRESH = 5000;

function remember(key: string, inside: PaperInside) {
  known.delete(key);
  known.set(key, { inside, asked: Date.now() });
  if (known.size > MOST) known.delete(known.keys().next().value!);
}

export function useRow(whose: string, path: string, isWanted: boolean): Row | undefined {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const key = `${whose} ${folder}`;
  const [inside, setInside] = useState(() => known.get(key)?.inside);
  useEffect(() => {
    if (!isWanted || folder === "" || Date.now() - (known.get(key)?.asked ?? 0) < FRESH) return;
    const asked = new AbortController();
    lookInside(whose, folder, asked.signal).then(
      (inside) => {
        remember(key, inside);
        if (!asked.signal.aborted) setInside(inside);
      },
      // Not every folder may be shown. Through such a one there is no way.
      () => {},
    );
    return () => asked.abort();
  }, [whose, folder, key, isWanted]);
  return useMemo(() => (isWanted && inside ? rowIn(inside, path, whose) : undefined), [isWanted, inside, path, whose]);
}
