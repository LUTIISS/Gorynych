import type { History, HistoryName, HistoryStep, Task, Tree } from "@/api/types";
import { layOut, type Row } from "./graph";

/** What lies in a working copy and is in no commit yet. It stands right above the commit that it goes on from. */
export interface Loose {
  hash: string;
  parents: string[];
  tree: Tree;
}

export type Line = HistoryStep | Loose;

export const isLoose = (line: Line): line is Loose => "tree" in line;

const isHere = ({ gone, head }: Tree) => !gone && head !== undefined;

/** The commits, and between them what is still in the hands of somebody. `own` is the folder of the project. */
export function rowsOf({ commits, tip }: History, trees: readonly Tree[], own?: Tree): Row<Line>[] {
  const above = new Map<string, Loose[]>();
  for (const tree of trees) {
    if (!isHere(tree) || tree.changed === 0) continue;
    const loose = { hash: `tree ${tree.path}`, parents: [tree.head!], tree };
    const others = above.get(tree.head!) ?? [];
    above.set(tree.head!, tree === own ? [loose, ...others] : [...others, loose]);
  }
  const lines = commits.flatMap((commit): Line[] => [...(above.get(commit.hash) ?? []), commit]);
  // What was begun at the end of the main branch goes on in its column.
  const [begun] = (tip && above.get(tip)) || [];
  return layOut(lines, begun?.hash ?? tip);
}

/** Something that leads to a commit, as it is written beside it. */
export interface Sign {
  kind: HistoryName["kind"] | "copy";
  name: string;
  /** The server has this branch at the very same commit. */
  isThere?: boolean;
  /** The folder in which it lies. */
  tree?: Tree;
  /** What is asked of the others with this branch. */
  pull?: Task;
}

/** "origin/main" is "main" there. Another server than the usual one keeps its name. */
const nameThere = (name: string) => name.replace(/^origin\//, "");
const afterServer = (name: string) => name.slice(name.indexOf("/") + 1);

interface Known {
  trees: readonly Tree[];
  pulls: readonly Task[];
  own?: Tree;
  trunk?: string;
}

/** The main branch first, then the folder of the project, the others, and what is only on a server or is a mark. */
export function signsOf({ hash, names = [] }: HistoryStep, { trees, pulls, own, trunk }: Known): Sign[] {
  const here = trees.filter(isHere);
  const pullOf = (name: string) => pulls.find(({ branch }) => branch === name);
  const branches = names.filter(({ kind }) => kind === "branch");
  const remotes = names.filter(({ kind }) => kind === "remote");
  const isKnown = ({ name }: HistoryName) => branches.some((branch) => branch.name === afterServer(name));
  const local = branches.map(({ kind, name }): Sign => ({
    kind,
    name,
    isThere: remotes.some((remote) => afterServer(remote.name) === name),
    tree: here.find(({ branch }) => branch === name),
    pull: pullOf(name),
  }));
  const weight = ({ name, tree }: Sign) => (name === trunk ? 0 : tree && tree === own ? 1 : tree ? 2 : 3);
  return [
    ...local.sort((one, other) => weight(one) - weight(other)),
    ...here.filter(({ branch, head }) => !branch && head === hash).map((tree): Sign => ({ kind: "copy", name: tree.path.split("/").at(-1)!, tree })),
    ...remotes.filter((remote) => !isKnown(remote)).map(({ kind, name }): Sign => ({ kind, name: nameThere(name), pull: pullOf(afterServer(name)) })),
    ...names.filter(({ kind }) => kind === "tag"),
  ];
}

export interface Day {
  /** Any moment of it. */
  at: string;
  rows: Row<Line>[];
}

/**
 * Under the days on which they came. Branches run side by side, so now and then an older one stands before a newer one: it stays where it is
 * in the graph, under the day that was begun already.
 */
export function daysOf(rows: readonly Row<Line>[], isSameDay: (one: string, other: string) => boolean): Day[] {
  const days: Day[] = [];
  let waiting: Row<Line>[] = [];
  for (const row of rows) {
    // It has no time of its own and goes along with the commit under it.
    if (isLoose(row.step)) {
      waiting.push(row);
      continue;
    }
    const { at } = row.step;
    const last = days.at(-1);
    if (last && (isSameDay(last.at, at) || Date.parse(at) > Date.parse(last.at))) last.rows.push(...waiting, row);
    else days.push({ at, rows: [...waiting, row] });
    waiting = [];
  }
  return days;
}
