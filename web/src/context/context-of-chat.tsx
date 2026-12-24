import { FolderPlus } from "lucide-react";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { text } from "@/text";
import { FolderLine } from "./folder-line";
import { useContextOf, useFolderFacts } from "./shelf";

/** In the settings of a chat: what those who answer in it know beside the project. */
export function ContextOfChat({ project }: { project: Project }) {
  const known = useContextOf(project);
  const { facts, isLoading } = useFolderFacts(project.id, known);
  const overlay = useOverlay();
  const words = text.context;
  return (
    <div className="flex flex-col items-start gap-3">
      {known.length > 0 ? (
        <ul aria-label={words.folders} className="w-full divide-y rounded-xl border">
          {known.map((path) => (
            <FolderLine key={path} path={path} facts={facts.get(path)} isLooking={isLoading} />
          ))}
        </ul>
      ) : (
        <p className="text-small text-muted-foreground">{words.unconnected}</p>
      )}
      <Button onClick={() => overlay.replace("folders", project.id)}>
        <FolderPlus />
        {words.connect}
      </Button>
    </div>
  );
}
