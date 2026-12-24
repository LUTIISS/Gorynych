import { setSharedSources, setSources, setUnwanted } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Project } from "@/api/types";
import { data } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** The list of a project, or the one for all of them. */
const listOf = (project: Project | undefined) => (project ? (project.sources ?? []) : data.get().sources);
const keep = (project: Project | undefined, paths: string[]) =>
  project ? setSources(project.id, paths) : setSharedSources(paths);

/** Fails with the reason, for whoever can show it beside the folder. */
export const connect = (project: Project | undefined, path: string) => keep(project, [...listOf(project), path]);

async function attempt(act: () => Promise<unknown>) {
  try {
    await act();
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

export const disconnect = (project: Project | undefined, path: string) =>
  attempt(() => keep(project, listOf(project).filter((other) => other !== path)));

/** Whether the agents of a project are told about a folder that is there for all of them. */
export const want = ({ id, unwanted = [] }: Project, path: string, wanted: boolean) =>
  attempt(() => setUnwanted(id, wanted ? unwanted.filter((other) => other !== path) : [...unwanted, path]));
