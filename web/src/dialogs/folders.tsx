import { ChevronRight, CornerLeftUp, Folder, FolderGit2, HardDrive } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { addProject, readFolders } from "@/api/calls";
import { problemText } from "@/api/request";
import type { FolderList } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { putProject, useData } from "@/state/data";
import { editNewChat } from "@/state/new-chat";
import { text } from "@/text";

/** Walks through the folders of the Mac and adds one of them as a project. */
export function FoldersDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Dialog open={open} onClose={onClose} title={text.folders.title} roomy>
      <Folders onAdded={onClose} />
    </Dialog>
  );
}

function Folders({ onAdded }: { onAdded(): void }) {
  const projects = useData((data) => data.projects);
  const [list, setList] = useState<FolderList>();
  const [failure, setFailure] = useState<{ path?: string; problem: string }>();
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const wanted = useRef<string>(undefined);
  /** How the lists call each folder, by path. A drive is "Диск HDD" there, and only "HDD" at the end of its path. */
  const names = useRef(new Map<string, string>());

  const go = useCallback(async (path?: string) => {
    wanted.current = path;
    setLoading(true);
    setProblem(undefined);
    try {
      const next = await readFolders(path);
      // Someone who taps quickly has already gone on to another folder.
      if (wanted.current !== path) return;
      for (const folder of next.folders) names.current.set(folder.path, folder.name);
      setList(next);
      setFailure(undefined);
    } catch (error) {
      if (wanted.current !== path) return;
      setFailure({ path, problem: problemText(error) });
    }
    setLoading(false);
  }, []);

  useEffect(() => void go(), [go]);

  const add = async (path: string) => {
    setAdding(path);
    setProblem(undefined);
    try {
      const project = await addProject(path);
      putProject(project);
      // Whoever has just added a project most likely wants to talk in it.
      editNewChat({ projectId: project.id });
      onAdded();
    } catch (error) {
      setProblem(problemText(error));
      setAdding(undefined);
    }
  };

  const isProject = (path: string) => projects.some((project) => project.path === path);

  if (!list && failure) {
    return <Failure title={text.folders.failed} problem={failure.problem} onRetry={() => void go(failure.path)} />;
  }
  if (!list) return <SkeletonRows count={6} className="h-control" />;

  const name = names.current.get(list.path) ?? (list.path.split("/").at(-1) || list.path);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1">
        {list.parent ? (
          <Button
            variant="ghost"
            size="icon"
            className="-ms-2.5"
            aria-label={text.folders.up}
            title={text.folders.up}
            onClick={() => void go(list.parent)}
          >
            <CornerLeftUp />
          </Button>
        ) : null}
        {/* The end of a long path says more than its beginning */}
        <p className="min-w-0 flex-1 text-small text-muted-foreground wrap-anywhere" aria-live="polite">
          <span className="font-mono">{list.path}</span>
        </p>
      </div>
      {failure ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {text.folders.failed}. {failure.problem}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      {list.folders.length === 0 ? <p className="py-2 text-muted-foreground">{text.folders.empty}</p> : null}
      <ul
        aria-busy={loading}
        className={cn("-mx-2 flex flex-col transition-opacity duration-150", loading && "opacity-50")}
      >
        {list.folders.map((folder) => {
          const isDrive = folder.path.startsWith("/Volumes/") && folder.path.split("/").length === 3;
          const Icon = isDrive ? HardDrive : folder.git ? FolderGit2 : Folder;
          return (
            <li key={folder.path} className="flex items-center gap-1 rounded-lg hover:bg-hover">
              <button
                type="button"
                aria-label={isDrive ? text.folders.openDrive(folder.name) : text.folders.openLabel(folder.name)}
                onClick={() => void go(folder.path)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-start"
              >
                <Icon className={cn("size-4.5 shrink-0 text-muted-foreground", folder.git && "text-primary-text")} />
                <span className="min-w-0 truncate">{folder.name}</span>
                {folder.git ? <Pill>{text.folders.git}</Pill> : null}
                {folder.git ? null : <ChevronRight className="ms-auto size-4 shrink-0 text-muted-foreground" />}
              </button>
              {folder.git && isProject(folder.path) ? (
                <span className="px-3 text-small text-muted-foreground">{text.folders.already}</span>
              ) : null}
              {folder.git && !isProject(folder.path) ? (
                <Button
                  variant="ghost"
                  size="compact"
                  className="text-primary-text"
                  aria-label={text.folders.addLabel(folder.name)}
                  disabled={adding !== undefined}
                  onClick={() => void add(folder.path)}
                >
                  {text.folders.add}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {/* The home folder has no way up, and it is too much for an agent */}
      {list.parent && !isProject(list.path) ? (
        <div className="sticky bottom-0 -mx-5 border-t bg-card px-5 pt-3">
          {/* Not the main colour: more often one of the folders above is meant */}
          <Button
            className="w-full min-w-0"
            disabled={adding !== undefined || loading}
            onClick={() => void add(list.path)}
          >
            <span className="truncate">{text.folders.addThis(name)}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
