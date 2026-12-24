import { Folder, FolderPlus, X } from "lucide-react";
import { useState } from "react";
import { setSources } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Note } from "@/api/types";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { useSlow } from "@/lib/use-slow";
import { Coming } from "@/overview/at-hand";
import { usePlace } from "@/overview/context";
import { Toggle } from "@/overview/plan";
import { NoteLine } from "@/project/note-line";
import { Part } from "@/project/part";
import { useNotes } from "@/project/shelf";
import { useFoundNotes } from "@/project/use-found-notes";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

const MOST = 6;

/** Notes and calls that lie beside the project, and the folders they come from. */
export function NotesPart() {
  const { project } = usePlace();
  const overlay = useOverlay();
  const connect = () => overlay.open("folders", project.id);
  const words = text.notes;
  return (
    <Part title={words.title}>
      {project.sources ? (
        <>
          <Notes />
          <Folders onConnect={connect} />
        </>
      ) : (
        <div className="flex flex-col items-start gap-3 px-4 py-3">
          <p className="text-small text-soft-foreground">{words.unconnected}</p>
          <Button onClick={connect}>
            <FolderPlus />
            {words.connect}
          </Button>
        </div>
      )}
    </Part>
  );
}

function Notes() {
  const { project } = usePlace();
  const { value, isLoading, problem, again } = useNotes(project);
  const [asked, setAsked] = useState("");
  const [showsAll, setShowsAll] = useState(false);
  const { found, isLooking } = useFoundNotes(project.id, asked);
  const isSlow = useSlow(value === undefined && isLoading);
  const now = useNow();
  const words = text.notes;
  const newest = value ?? [];
  const isShort = !showsAll && newest.length > MOST + 1;
  const list: Note[] = found ? found.notes : isShort ? newest.slice(0, MOST) : newest;

  if (value === undefined) {
    return (
      <div className="px-4 py-2">
        {isSlow ? <Coming lines={3} /> : null}
        {problem === undefined ? null : (
          <div className="flex items-center gap-2 text-small">
            <p role="alert" className="min-w-0 flex-1 py-1 text-soft-foreground">
              {words.failed(problem)}
            </p>
            <Button variant="ghost" size="compact" onClick={again}>
              {text.common.retry}
            </Button>
          </div>
        )}
      </div>
    );
  }
  if (newest.length === 0) return <p className="px-4 py-3 text-small text-muted-foreground">{words.none}</p>;
  return (
    <div className="px-4 pt-3 pb-2">
      <SearchField label={words.find} value={asked} onChange={setAsked} />
      <p role="status" className="py-1.5 text-small text-muted-foreground empty:hidden">
        {found?.problem ? words.failed(found.problem) : found?.notes.length === 0 && !isLooking ? words.nothing : null}
      </p>
      <ul aria-label={words.title} aria-busy={isLooking} className="mt-1.5">
        {list.map((note) => (
          <NoteLine key={note.path} note={note} now={now} roomy />
        ))}
      </ul>
      {!found && newest.length > MOST + 1 ? (
        <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? text.overview.less : text.overview.stepsMore(newest.length - MOST)}
        </Toggle>
      ) : null}
    </div>
  );
}

function Folders({ onConnect }: { onConnect(): void }) {
  const { project } = usePlace();
  const [leaving, setLeaving] = useState<string>();
  const { sources = [], id } = project;
  const words = text.notes;
  const disconnect = async (path: string) => {
    setLeaving(path);
    try {
      await setSources(id, sources.filter((other) => other !== path));
    } catch (error) {
      showNotice(text.actions.failed(problemText(error)));
    }
    setLeaving(undefined);
  };
  return (
    <div className="border-t px-4 py-2">
      <h3 className="flex min-h-row items-center text-small font-medium text-muted-foreground">{words.folders}</h3>
      <ul aria-label={words.folders} className="flex flex-col">
        {sources.map((path) => (
          <li key={path} className="flex min-h-row items-center gap-2 text-small">
            <span className="flex w-4 shrink-0 justify-center">
              <Folder aria-hidden="true" className="size-3.5 text-muted-foreground" />
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-soft-foreground" title={path}>
              {shortPath(path)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={words.disconnect(shortPath(path))}
              title={words.disconnect(shortPath(path))}
              disabled={leaving !== undefined}
              onClick={() => void disconnect(path)}
              className="-me-1 size-7 pointer-coarse:size-control [&_svg]:size-4"
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="compact" onClick={onConnect} className="-ms-2.5 font-normal">
        <FolderPlus />
        {words.connect}
      </Button>
    </div>
  );
}
