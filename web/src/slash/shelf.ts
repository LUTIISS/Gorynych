import { readSkills } from "@/api/calls";
import type { Skill } from "@/api/types";
import { createShelves, type Shelf } from "@/state/shelves";

const NOTHING: Skill[] = [];

/** By project. Asked for again when it is as old as the core lets its own list become (crates/core/src/skills.rs). */
const shelves = createShelves(readSkills, 10 * 60_000);

/** Until the list of a project has come: what is the same in every project, if another one has it already. */
function known(all: Readonly<Record<string, Shelf<Skill[]>>>, projectId: string): Skill[] {
  const own = all[projectId]?.value;
  if (own) return own;
  const other = Object.values(all).find(({ value }) => value)?.value;
  return other?.filter(({ from }) => from !== "project") ?? NOTHING;
}

/** Everything that can be called in a project. It is asked for when it is `wanted`: the first time a program has to start. */
export function useSkills(projectId: string | undefined, wanted: boolean) {
  const all = shelves.useAll();
  const { isLoading, problem } = shelves.useOne(projectId, wanted);
  return {
    skills: projectId ? known(all, projectId) : NOTHING,
    isLoading,
    problem,
    again: () => projectId && void shelves.load(projectId),
  };
}
