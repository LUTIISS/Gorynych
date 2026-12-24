import type { Project } from "@/api/types";

/** Stands where a project could: every one of them knows the folder. */
export const ALL = "all";

/** Everything that the agents of a project know beside it, its own folders first, as `context` in crates/core/src/store.rs. */
export function contextOf({ sources = [], unwanted = [] }: Project, shared: readonly string[]): string[] {
  return [...sources, ...shared.filter((path) => !sources.includes(path) && !unwanted.includes(path))];
}
