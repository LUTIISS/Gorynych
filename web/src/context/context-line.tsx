import { NotebookText } from "lucide-react";
import type { Project } from "@/api/types";
import { nameOf } from "@/folders/paths";
import { useOverlay } from "@/lib/overlay";
import { useData } from "@/state/data";
import { text } from "@/text";
import { useContextOf } from "./shelf";

/** After so many chats it has been read often enough. */
const YOUNG = 3;

/** Under the project of a new chat: what its agents know beside it, or whether there is something they should know. */
export function ContextLine({ project }: { project: Project }) {
  const known = useContextOf(project);
  const isYoung = useData((data) => data.chats.filter(({ projectId }) => projectId === project.id).length < YOUNG);
  const overlay = useOverlay();
  const words = text.context;
  if (known.length === 0 && !isYoung) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 text-small text-muted-foreground">
      <NotebookText aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{known.length > 0 ? words.also(known.map(nameOf)) : words.question}</span>
      {known.length > 0 ? null : (
        <button
          type="button"
          onClick={() => overlay.open("folders", project.id)}
          className="rounded-sm text-soft-foreground underline underline-offset-3 hover:text-foreground pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
        >
          {words.connect}
        </button>
      )}
    </p>
  );
}
