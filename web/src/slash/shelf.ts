import { useEffect } from "react";
import { readSkills } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Skill } from "@/api/types";
import { createStore, useStore } from "@/state/store";

/** What can be called in one project. */
interface Shelf {
  skills?: Skill[];
  /** When they came. */
  at: number;
  status: "idle" | "loading" | "failed";
  problem?: string;
}

const EMPTY: Shelf = { at: 0, status: "idle" };
const NOTHING: Skill[] = [];

/** By project. Asked for again when it is as old as the core lets its own list become (crates/core/src/skills.rs). */
const shelves = createStore<Readonly<Record<string, Shelf>>>({});
const FRESH = 10 * 60_000;

const put = (projectId: string, change: Partial<Shelf>) =>
  shelves.set({ ...shelves.get(), [projectId]: { ...(shelves.get()[projectId] ?? EMPTY), ...change } });

async function loadSkills(projectId: string) {
  const { status, at } = shelves.get()[projectId] ?? EMPTY;
  if (status === "loading" || Date.now() - at < FRESH) return;
  put(projectId, { status: "loading", problem: undefined });
  try {
    put(projectId, { skills: await readSkills(projectId), at: Date.now(), status: "idle" });
  } catch (error) {
    put(projectId, { status: "failed", problem: problemText(error) });
  }
}

/** Until the list of a project has come: what is the same in every project, if another one has it already. */
function known(all: Readonly<Record<string, Shelf>>, projectId: string): Skill[] {
  const own = all[projectId]?.skills;
  if (own) return own;
  const other = Object.values(all).find(({ skills }) => skills)?.skills;
  return other?.filter(({ from }) => from !== "project") ?? NOTHING;
}

/** Everything that can be called in a project. It is asked for when it is `wanted`: the first time a program has to start. */
export function useSkills(projectId: string | undefined, wanted: boolean) {
  const all = useStore(shelves, (now) => now);
  useEffect(() => {
    if (projectId && wanted) void loadSkills(projectId);
  }, [projectId, wanted]);
  const shelf = (projectId && all[projectId]) || EMPTY;
  return {
    skills: projectId ? known(all, projectId) : NOTHING,
    isLoading: shelf.status === "loading",
    problem: shelf.problem,
    again: () => projectId && void loadSkills(projectId),
  };
}
