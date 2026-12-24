import { useState } from "react";
import type { Note } from "@/api/types";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { useNow } from "@/lib/hooks";
import { useSlow } from "@/lib/use-slow";
import { Coming } from "@/overview/at-hand";
import { usePlace } from "@/overview/context";
import { Toggle } from "@/overview/plan";
import { NoteLine } from "@/project/note-line";
import { useNotes } from "@/project/shelf";
import { useFoundNotes } from "@/project/use-found-notes";
import { text } from "@/text";

const MOST = 6;

/** The newest notes of the project, and those with the words that somebody looks for. */
export function NotesList() {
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
