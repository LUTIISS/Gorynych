import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { Project } from "@/api/types";
import { lately } from "@/lib/chats";
import { useOverlay } from "@/lib/overlay";
import { Labelled } from "@/settings/parts";
import { useInForce } from "@/state/bounds";
import { data, useData } from "@/state/data";
import { text } from "@/text";
import { chainOfProject, EVERYWHERE, subjectOf } from "./bounds";
import { BoundsEditor } from "./editor";
import { summaryOf } from "./use-bounds-here";

/** What holds everywhere, and the projects that have something of their own. */
export function BoundsSettings() {
  const bounds = useData((data) => data.bounds);
  const projects = useData((data) => data.projects);
  // Chats are read, not followed: a list that is being read does not change its order.
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects]);
  const own = ordered.filter(({ id }) => bounds.projects[id]);
  const words = text.bounds;
  return (
    <>
      <p className="text-small text-muted-foreground">{words.lead}</p>
      <BoundsEditor chain={EVERYWHERE} />
      {own.length > 0 ? (
        <Labelled label={words.projects}>
          <ul aria-label={words.projects} className="w-full divide-y rounded-xl border bg-card">
            {own.map((project) => (
              <li key={project.id}>
                <ProjectLine project={project} />
              </li>
            ))}
          </ul>
        </Labelled>
      ) : null}
    </>
  );
}

function ProjectLine({ project: { id, name } }: { project: Project }) {
  const overlay = useOverlay();
  const chain = chainOfProject(id);
  const summary = summaryOf(useInForce(chain));
  const words = text.bounds;
  return (
    <button
      type="button"
      onClick={() => overlay.open("bounds", subjectOf(chain))}
      className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start transition-colors duration-150 hover:bg-hover"
    >
      <span className="sr-only">{words.ofOne}</span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="text-small text-muted-foreground">{summary}</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
