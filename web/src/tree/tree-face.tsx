import { ListFilter, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { findFiles, readChangedFiles } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Finds, Project } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { useSlow } from "@/lib/use-slow";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { FoundList } from "./found-list";
import { PlaceButton } from "./place-button";
import { wanted as wantedFile } from "./show";
import { goTo, keyOf, type TreePlace, useOpened, useTree, useTreePlace } from "./state";
import { TreeList } from "./tree-list";
import { useLyingActions } from "./use-actions";

/** The second face of the sidebar: the folder in which the agents of the open chat work, or any other one. */
export function TreeFace() {
  const place = useTreePlace();
  const [, open] = useRoute("/chat/:id");
  if (!place) return <p className="flex-1 px-4.5 py-1.5 text-small text-muted-foreground">{text.tree.noProject}</p>;
  return (
    <>
      <PlaceButton place={place} onGo={(next) => goTo(next, open?.id)} />
      <Files key={keyOf(place)} place={place} />
    </>
  );
}

function Files({ place }: { place: TreePlace & { project: Project } }) {
  const [typed, setTyped] = useState("");
  const [isNarrow, setNarrow] = useState(false);
  const open = useOpened(keyOf(place));
  const { tree, problem, again } = useTree(place, open);
  const isSlow = useSlow(tree === undefined && problem === undefined);
  const actions = useLyingActions(place, tree?.at ?? place.at ?? place.project.path);
  const wanted = typed.trim();
  const words = text.tree;
  const changed = tree?.changed ?? 0;
  const ask = wanted ? "find" : isNarrow && changed > 0 ? "changed" : undefined;
  const { finds, failure } = useFinds(place, ask, wanted, changed);
  // A file is to be shown in its folder, and what narrows the list would hide it.
  const isAsked = useStore(wantedFile, (one) => one?.key === keyOf(place));
  useEffect(() => {
    if (!isAsked) return;
    setTyped("");
    setNarrow(false);
  }, [isAsked]);
  return (
    <>
      <div className="flex shrink-0 gap-1 px-2.5 pb-1.5">
        <SearchField
          label={words.find}
          value={typed}
          onChange={setTyped}
          icon={Search}
          tight
          onKeyDown={(event) => event.key === "Escape" && setTyped("")}
          className="flex-1"
        />
        {changed > 0 ? (
          <Button
            variant="ghost"
            aria-pressed={isNarrow}
            aria-label={words.onlyChanged(changed)}
            title={words.onlyChanged(changed)}
            onClick={() => setNarrow(!isNarrow)}
            className="gap-1.5 px-2 text-small text-muted-foreground tabular-nums aria-pressed:bg-selected aria-pressed:text-foreground [&_svg]:size-4"
          >
            <ListFilter />
            {changed}
          </Button>
        ) : null}
      </div>
      {ask ? (
        finds ? (
          finds.files.length > 0 ? (
            <FoundList finds={finds} label={ask === "find" ? words.found : words.onlyChanged(changed)} actions={actions} />
          ) : (
            <p role="status" className="flex-1 px-4.5 py-1.5 text-small text-muted-foreground">
              {words.nothing}
            </p>
          )
        ) : failure ? (
          <Trouble problem={failure} onRetry={again} />
        ) : (
          <div className="flex-1" />
        )
      ) : tree?.folders[""]?.items.length === 0 ? (
        <p className="flex-1 px-4.5 py-1.5 text-small text-muted-foreground">{words.empty}</p>
      ) : tree ? (
        <TreeList place={place} tree={tree} label={words.label(place.project.name)} actions={actions} deskOf={actions.deskOf} />
      ) : problem ? (
        <Trouble problem={problem} onRetry={again} />
      ) : (
        <div className="min-h-24 flex-1 px-2.5">{isSlow ? <SkeletonRows count={6} className="h-row" /> : null}</div>
      )}
    </>
  );
}

function Trouble({ problem, onRetry }: { problem: string; onRetry(): void }) {
  return (
    <div className="flex-1 p-4">
      <Failure title={text.tree.failed} problem={problem} onRetry={onRetry} />
    </div>
  );
}

/** Whoever types goes on typing, and only the last question counts. */
const PAUSE = 90;

/** `changed`: how many there are. With another number the list is another one. */
function useFinds({ projectId, at }: TreePlace, ask: "find" | "changed" | undefined, words: string, changed: number) {
  const [answer, setAnswer] = useState<{ to: string; finds?: Finds; failure?: string }>();
  const question = ask && `${ask} ${words}`;
  useEffect(() => {
    if (!question) return;
    const asked = new AbortController();
    const timer = setTimeout(
      () => {
        const read = ask === "find" ? findFiles(projectId, at, words, asked.signal) : readChangedFiles(projectId, at, asked.signal);
        read.then(
          (finds) => setAnswer({ to: question, finds }),
          (error: unknown) => !asked.signal.aborted && setAnswer({ to: question, failure: problemText(error) }),
        );
      },
      ask === "find" ? PAUSE : 0,
    );
    return () => {
      clearTimeout(timer);
      asked.abort();
    };
  }, [question, projectId, at, ask === "changed" ? changed : 0]);
  // While the next answer is on its way the last one stays, if it was to the same kind of question.
  const isKind = answer && question && answer.to.split(" ")[0] === ask;
  return { finds: isKind ? answer.finds : undefined, failure: isKind ? answer.failure : undefined };
}
