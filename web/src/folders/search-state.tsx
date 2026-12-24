import { Button } from "@/components/ui/button";
import { text } from "@/text";
import type { Found } from "./use-found";

/** How the search goes, under what it has found so far. */
export function SearchState({ found: { folders = [], isFull, looking, problem, again } }: { found: Found }) {
  const nothing = !looking && problem === undefined && folders.length === 0;
  return (
    <div className="shrink-0 px-4 text-small text-muted-foreground md:px-3.5">
      {problem === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2 py-2.5 text-soft-foreground">
          <p role="alert" className="min-w-0 flex-1 basis-popup">
            {text.folders.findFailed(problem)}
          </p>
          <Button size="compact" onClick={again}>
            {text.common.retry}
          </Button>
        </div>
      )}
      {nothing ? (
        <div className="py-5">
          <p className="text-body font-medium text-foreground">{text.folders.nothing}</p>
          <p className="mt-1">{text.folders.nothingText}</p>
        </div>
      ) : null}
      {isFull && !looking ? <p className="py-2.5">{text.search.more}</p> : null}
      <p role="status">
        {looking ? (
          <span className="flex items-center gap-2 py-2.5">
            <span className="size-1.5 animate-breathe rounded-full bg-current" />
            {text.folders.looking}
          </span>
        ) : (
          <span className="sr-only">{nothing || problem !== undefined ? null : text.folders.found(folders.length)}</span>
        )}
      </p>
    </div>
  );
}
