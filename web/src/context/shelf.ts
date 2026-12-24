import { useMemo } from "react";
import { readContext } from "@/api/calls";
import type { ContextFolder, Project } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { useData } from "@/state/data";
import { createShelves } from "@/state/shelves";
import { ALL, contextOf } from "./context";

const MINUTE = 60_000;

/** How the folders are at the moment, by project. `ALL` has every folder there is. */
const folders = createShelves((of) => readContext(of === ALL ? undefined : of), MINUTE / 2);

/** The folders that the agents of a project know. */
export function useContextOf(project: Project | undefined): string[] {
  const shared = useData((data) => data.sources);
  return useMemo(() => (project ? contextOf(project, shared) : []), [project, shared]);
}

/** What is known about each folder, by its path, and again after every change of the list. */
export function useFolderFacts(of: string, paths: readonly string[]) {
  useWhileSeen(() => paths.length > 0 && void folders.load(of, true), 2 * MINUTE, `${of} ${paths.join(" ")}`);
  const { value, isLoading, problem } = folders.useOne(of, paths.length > 0);
  const facts = useMemo(() => new Map<string, ContextFolder>(value?.map((one) => [one.path, one])), [value]);
  return { facts, isLoading, problem, again: () => void folders.load(of, true) };
}
