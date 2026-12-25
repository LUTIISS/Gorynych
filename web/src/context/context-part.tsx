import { FolderPlus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Knob } from "@/components/ui/switch";
import { nameOf } from "@/folders/paths";
import { useOverlay } from "@/lib/overlay";
import { usePlace } from "@/overview/context";
import { NotesList } from "@/project/notes-list";
import { Part } from "@/project/part";
import { useData } from "@/state/data";
import { text } from "@/text";
import { disconnect, want } from "./connect";
import { FolderLine } from "./folder-line";
import { useContextOf, useFolderFacts } from "./shelf";

/** Calls, plans and notes that the agents of this project know beside it, and the folders they lie in. */
export function ContextPart() {
  const { project } = usePlace();
  const overlay = useOverlay();
  const shared = useData((data) => data.sources);
  const known = useContextOf(project);
  const words = text.context;
  const isEmpty = known.length + shared.length === 0;
  return (
    <Part
      id="context"
      title={words.title}
      below={<p className="truncate text-small text-muted-foreground">{words.below}</p>}
      side={
        isEmpty ? null : (
          <Button variant="ghost" size="compact" onClick={() => overlay.open("folders", project.id)}>
            <FolderPlus />
            <span className="max-sm:sr-only">{words.connect}</span>
          </Button>
        )
      }
    >
      {isEmpty ? (
        <div className="flex flex-col items-start gap-3 px-4 py-3">
          <p className="text-small text-soft-foreground">{words.lead}</p>
          <p className="text-small text-muted-foreground">{words.promise}</p>
          <Button onClick={() => overlay.open("folders", project.id)}>
            <FolderPlus />
            {words.connect}
          </Button>
        </div>
      ) : (
        <>
          {known.length > 0 ? <NotesList /> : null}
          <Folders />
        </>
      )}
    </Part>
  );
}

function Folders() {
  const { project } = usePlace();
  const shared = useData((data) => data.sources);
  const { sources = [], unwanted = [] } = project;
  // Its own one says already that it is known here.
  const others = shared.filter((path) => !sources.includes(path));
  const { facts, isLoading } = useFolderFacts(project.id, [...sources, ...others]);
  const words = text.context;
  return (
    <div className="border-t py-1.5 first:border-t-0">
      <ul aria-label={words.folders} className="flex flex-col">
        {sources.map((path) => (
          <FolderLine key={path} path={path} facts={facts.get(path)} isLooking={isLoading}>
            <Disconnect path={path} onPress={() => disconnect(project, path)} />
          </FolderLine>
        ))}
        {others.map((path) => {
          const isOn = !unwanted.includes(path);
          return (
            <FolderLine key={path} path={path} facts={facts.get(path)} isLooking={isLoading} isOff={!isOn}>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-label={words.uses(nameOf(path))}
                title={words.shared}
                onClick={() => void want(project, path, !isOn)}
                className="relative -my-1 flex h-control min-w-control shrink-0 items-center justify-end gap-2.5 rounded-md text-muted-foreground"
              >
                <span aria-hidden="true" className="max-sm:hidden">
                  {words.shared}
                </span>
                <Knob on={isOn} />
              </button>
            </FolderLine>
          );
        })}
      </ul>
    </div>
  );
}

/** Takes a folder off the list. What lies in it stays as it is, so nobody is asked twice. */
export function Disconnect({ path, onPress }: { path: string; onPress(): Promise<unknown> }) {
  const [isLeaving, setLeaving] = useState(false);
  const label = text.context.disconnect(nameOf(path));
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={isLeaving}
      onClick={async () => {
        setLeaving(true);
        await onPress();
        setLeaving(false);
      }}
      className="-my-1 -me-2 [&_svg]:size-4"
    >
      <X />
    </Button>
  );
}
