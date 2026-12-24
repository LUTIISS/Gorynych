import { ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { useSlow } from "@/lib/use-slow";
import { text } from "@/text";
import { Closed, Reading } from "./columns";
import { FolderIcon, FolderName } from "./folder-face";
import { isDrive } from "./paths";
import type { Folder, Level } from "./rows";
import { useShown } from "./use-shown";

interface ListProps {
  /** What is in the list, for those who listen. */
  label: string;
  /** Whose list it is. */
  of: string;
  /** How far each list was scrolled when it was left. Coming back, one wants the same rows under the finger. */
  kept: Map<string, number>;
  folders: Folder[];
  /** The row that the keyboard has come to. */
  pointed?: string;
  onPoint?(path: string): void;
  touch: boolean;
  /** The words that were looked for. */
  words?: string;
  /** Where a folder lies, when they are from everywhere. */
  below?(folder: Folder): string;
  /** While one of them is being added. */
  disabled: boolean;
  /** One of them did not open, and this is why. */
  refused?: { path: string; problem: string };
  isListed(path: string): boolean;
  onOpen(path: string): void;
  /** Right from the row. Missing when folders are not chosen to become projects. */
  onAdd?(path: string): void;
}

/** One folder at a time. A press goes in, and what is a project already can be added right from here. */
export function List({ label, of, kept, folders, pointed, touch, refused, ...row }: ListProps) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const view = box.current;
    if (!view) return;
    view.scrollTop = kept.get(of) ?? 0;
    return () => {
      kept.set(of, view.scrollTop);
    };
  }, [of, kept]);
  useShown(box, pointed, folders);
  // One of them is reached with Tab, the others with the arrows. A finger does not care.
  const stop = pointed ?? folders[0]?.path;
  return (
    <div ref={box} className="scroller quiet-scrollbar relative min-h-0 min-w-0 flex-1 px-2 py-1.5 md:p-1.5">
      <ul aria-label={label} tabIndex={-1} data-stop className="flex flex-col focus-visible:-outline-offset-2">
        {folders.map((folder) => (
          <li key={folder.path}>
            <Row folder={folder} isPointed={folder.path === pointed} isStop={touch || folder.path === stop} touch={touch} {...row} />
            {refused?.path === folder.path ? (
              <p role="alert" className="ps-9 pe-3 pt-0.5 pb-2 text-small text-soft-foreground">
                {refused.problem}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RowProps extends Pick<ListProps, "touch" | "words" | "below" | "disabled" | "isListed" | "onPoint" | "onOpen" | "onAdd"> {
  folder: Folder;
  isPointed: boolean;
  isStop: boolean;
}

function Row({ folder, isPointed, isStop, touch, words, below, disabled, isListed, onPoint, onOpen, onAdd }: RowProps) {
  const { name, path, git } = folder;
  const listed = isListed(path);
  // What a tap does is said in one phrase, with everything that is seen. With a keyboard Enter takes the folder and the arrow
  // opens it, so there is no one word for what the row does, and it is called by the name of the folder.
  const does = isDrive(path) ? text.folders.openDrive(name) : text.folders.openLabel(name);
  const label = [does, git && text.folders.git, below?.(folder)].filter(Boolean).join(", ");
  return (
    <div className={cn("flex items-center gap-1 rounded-lg", isPointed ? "bg-raised" : "hover:bg-hover")}>
      <button
        type="button"
        data-path={path}
        tabIndex={isStop ? 0 : -1}
        aria-label={touch ? label : undefined}
        onFocus={(event) => {
          // Come to with Tab, it is what Enter takes. A press of the mouse says nothing about that.
          if (event.currentTarget.matches(":focus-visible")) onPoint?.(path);
        }}
        onClick={() => onOpen(path)}
        className={cn(
          "flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-start",
          "focus-visible:-outline-offset-2 pointer-fine:text-small pointer-coarse:min-h-11",
        )}
      >
        <FolderIcon folder={folder} />
        <span className="flex min-w-0 flex-1 flex-col py-1">
          <span className="flex min-w-0 items-center gap-2">
            <FolderName folder={folder} words={words} silent />{" "}
            {git ? (
              <Pill aria-hidden={touch} className="py-0">
                {text.folders.git}
              </Pill>
            ) : null}
          </span>
          {below ? (
            <span aria-hidden={touch} className="truncate font-mono text-small text-muted-foreground">
              {below(folder)}
            </span>
          ) : null}
        </span>
        {git || listed ? null : <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
      </button>
      {listed ? <span className="px-3 text-small whitespace-nowrap text-muted-foreground">{text.folders.already}</span> : null}
      {git && !listed && onAdd ? (
        <Button
          variant="ghost"
          size="compact"
          className="text-primary-text"
          aria-label={text.folders.addLabel(name)}
          disabled={disabled}
          onClick={() => onAdd(path)}
        >
          {text.folders.add}
        </Button>
      ) : null}
    </div>
  );
}

interface OpenFolderProps extends Omit<ListProps, "folders"> {
  level: Level | undefined;
  /** Another folder is on its way, and it takes long. */
  isLeaving: boolean;
  onAgain(): void;
}

/** The folder that is open, whatever is known about it. */
export function OpenFolder({ level, isLeaving, onAgain, ...list }: OpenFolderProps) {
  const isSlow = useSlow(level?.reading === true && !level.folders, list.of);
  if (!level?.folders) {
    if (level?.problem !== undefined) return <Closed problem={level.problem} onAgain={onAgain} />;
    return isSlow ? <Reading /> : null;
  }
  if (level.folders.length === 0) return <p className="px-4 py-3.5 text-muted-foreground">{text.folders.empty}</p>;
  return (
    <div aria-busy={isLeaving} className={cn("flex min-w-0 flex-1 transition-opacity duration-150", isLeaving && "opacity-50")}>
      <List folders={level.folders} {...list} />
    </div>
  );
}
