import { FolderPlus } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Task } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useContextOf } from "@/context/shelf";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { useSlow } from "@/lib/use-slow";
import { Nothing } from "@/overview/block";
import { usePlace } from "@/overview/context";
import { Toggle } from "@/overview/plan";
import { NoteLine } from "@/project/note-line";
import { useNotes, useTasks, useTrees } from "@/project/shelf";
import { TaskLine } from "@/project/task-line";
import { Trouble } from "@/project/trouble";
import { byWorth, withoutTwins } from "@/project/tasks";
import { TreeLine } from "@/project/tree-line";
import { useShown } from "@/project/whose";
import type { Shelf } from "@/state/shelves";
import { text } from "@/text";

const NO_TASKS: Task[] = [];
const TASKS = 5;
const TREES = 4;
const NOTES = 3;

interface FewProps<T> {
  label: string;
  shelf: Shelf<unknown> & { again(): void };
  all: T[];
  /** So many are seen before the rest is asked for. */
  most: number;
  failed(problem: string): string;
  /** Instead of the list when there is nothing in it. */
  none: ReactNode;
  children(one: T): ReactNode;
}

/** A short list of something that has to be asked for: the first ones, and the rest on a press. */
function Few<T>({ label, shelf, all, most, failed, none, children }: FewProps<T>) {
  const [showsAll, setShowsAll] = useState(false);
  const isSlow = useSlow(shelf.value === undefined && shelf.isLoading);
  if (shelf.value === undefined) {
    if (shelf.problem === undefined) return isSlow ? <Coming /> : null;
    return (
      <div className="flex items-center gap-2">
        <div role="alert" className="min-w-0 flex-1">
          <Nothing>{failed(shelf.problem)}</Nothing>
        </div>
        <Button variant="ghost" size="compact" onClick={shelf.again}>
          {text.common.retry}
        </Button>
      </div>
    );
  }
  if (all.length === 0) return none;
  // One single line is never hidden: the way to it would take as much room as the line itself.
  const shown = showsAll || all.length <= most + 1 ? all : all.slice(0, most);
  return (
    <>
      <ul aria-label={label}>{shown.map(children)}</ul>
      {all.length > most + 1 ? (
        <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? text.overview.less : text.overview.stepsMore(all.length - most)}
        </Toggle>
      ) : null}
    </>
  );
}

/** Stands for lines that are on their way. */
export function Coming({ lines = 2 }: { lines?: number }) {
  return (
    <div role="status" aria-label={text.common.loading} className="flex flex-col gap-2.5 py-1.5 ps-6">
      {Array.from({ length: lines }, (_, place) => (
        <span key={place} className="skeleton block h-3 rounded-sm first:w-11/12 last:w-2/3" />
      ))}
    </div>
  );
}

export function FewTasks() {
  const { project } = usePlace();
  const shelf = useTasks(project.id);
  const { value } = shelf;
  const { shown } = useShown(value?.tasks ?? NO_TASKS);
  const all = useMemo(() => byWorth(withoutTwins(shown)), [shown]);
  const hasOthers = value !== undefined && value.tasks.length > 0;
  const none =
    value?.problem && !hasOthers ? (
      <Trouble said={value} className="py-1 ps-6" />
    ) : (
      <Nothing>{hasOthers ? text.tasks.noneOfMine : text.tasks.none}</Nothing>
    );
  return (
    <Few label={text.tasks.title} shelf={shelf} all={all} most={TASKS} failed={text.tasks.failed} none={none}>
      {(task) => <TaskLine key={task.number} task={task} />}
    </Few>
  );
}

export function FewTrees() {
  const { project } = usePlace();
  const shelf = useTrees(project.id);
  const none = <Nothing>{text.trees.none}</Nothing>;
  return (
    <Few
      label={text.trees.title}
      shelf={shelf}
      all={shelf.value ?? []}
      most={TREES}
      failed={text.trees.failed}
      none={none}
    >
      {(tree) => <TreeLine key={tree.path} tree={tree} />}
    </Few>
  );
}

export function FewNotes() {
  const { project } = usePlace();
  const shelf = useNotes(project);
  const known = useContextOf(project);
  const now = useNow();
  if (known.length === 0) return <Unconnected />;
  const none = <Nothing>{text.notes.none}</Nothing>;
  return (
    <Few
      label={text.notes.title}
      shelf={shelf}
      all={shelf.value ?? []}
      most={NOTES}
      failed={text.notes.failed}
      none={none}
    >
      {(note) => <NoteLine key={note.path} note={note} now={now} />}
    </Few>
  );
}

/** No folder with notes is known yet, so here is what it would be good for. */
function Unconnected() {
  const { project } = usePlace();
  const overlay = useOverlay();
  return (
    <div className="flex flex-col items-start gap-1.5 pb-1">
      <Nothing>{text.context.unconnected}</Nothing>
      <Button size="compact" onClick={() => overlay.open("folders", project.id)} className="ms-6">
        <FolderPlus />
        {text.context.connect}
      </Button>
    </div>
  );
}
