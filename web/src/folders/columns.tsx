import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { BLINK, useSlow } from "@/lib/use-slow";
import { text } from "@/text";
import { FolderIcon, FolderName, row } from "./folder-face";
import { nameOf } from "./paths";
import { childOn, type Folder, type Level, type Levels, withFolder } from "./rows";
import { useShown } from "./use-shown";

interface ColumnsProps {
  levels: Levels;
  /** From the home folder to the chosen one. */
  way: string[];
  isListed(path: string): boolean;
  onStand(path: string): void;
  onAgain(path: string): void;
}

/** As wide as the names need, within reason. */
const column = "h-full max-w-80 min-w-44 shrink-0 border-e";

/** As in the Finder: every chosen folder opens the next column at the right, and the last one is always in sight. */
export function Columns({ levels, way, isListed, onStand, onAgain }: ColumnsProps) {
  const box = useRef<HTMLDivElement>(null);
  const place = way.at(-1)!;
  const last = useLast(place, way.length, levels[place]);

  const isShown = last !== undefined;
  useEffect(() => {
    const view = box.current;
    view?.scrollTo({ left: view.scrollWidth });
  }, [place, isShown]);

  const shown: Shown[] = [...way.slice(0, -1).map((path) => ({ path, level: levels[path] })), ...(last ? [last] : [])];
  return (
    <div
      ref={box}
      role="group"
      aria-label={text.folders.columns}
      className="quiet-scrollbar flex min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain scroll-smooth"
    >
      {shown.map(({ path, level, isOld, isHidden }) => (
        // By its path: the last column stays the same one when the next opens beside it, and as far down as it was scrolled.
        <div key={path} inert={isOld} className={cn("flex h-full shrink-0", isHidden && "invisible")}>
          {level?.folders ? (
            <Column
              path={path}
              folders={withFolder(level.folders, childOn(way, path))}
              chosen={childOn(way, path)}
              place={place}
              isStop={way.length === 1}
              isListed={isListed}
              onStand={onStand}
            />
          ) : level?.problem === undefined ? (
            <Reading />
          ) : (
            <Closed problem={level.problem} onAgain={() => onAgain(path)} />
          )}
        </div>
      ))}
    </div>
  );
}

interface Shown {
  path: string;
  /** Neither folders nor a problem: it is being read, and that takes long. */
  level: Level | undefined;
  /** What was here before. For a blink it stays, so that nothing flickers, and then it only keeps its place. */
  isOld?: boolean;
  isHidden?: boolean;
}

/** What stands in the last column. Until the inside of the chosen folder is known, that is for a while nothing new. */
function useLast(path: string, depth: number, level: Level | undefined): Shown | undefined {
  const isReady = level?.folders !== undefined || level?.problem !== undefined;
  const isSlow = useSlow(!isReady && level?.reading === true, path);
  const before = useRef<{ depth: number; shown: Shown }>(undefined);
  const [late, setLate] = useState<string>();

  useEffect(() => {
    if (isReady) {
      before.current = { depth, shown: { path, level } };
      return;
    }
    const timer = setTimeout(() => setLate(path), BLINK);
    return () => clearTimeout(timer);
  }, [path, depth, level, isReady]);

  if (isReady || isSlow) return { path, level };
  const old = before.current;
  return old?.depth === depth ? { ...old.shown, isOld: true, isHidden: late === path } : undefined;
}

interface ColumnProps {
  path: string;
  folders: Folder[];
  /** The one that has opened the next column. */
  chosen: string | undefined;
  place: string;
  /** Nothing is chosen yet, so the keyboard comes to the column itself. */
  isStop: boolean;
  isListed(path: string): boolean;
  onStand(path: string): void;
}

function Column({ path, folders, chosen, place, isStop, isListed, onStand }: ColumnProps) {
  const box = useRef<HTMLDivElement>(null);
  useShown(box, chosen, folders);
  if (folders.length === 0) {
    return <p className={cn(column, "w-44 px-3.5 py-3 text-small text-muted-foreground")}>{text.folders.nothingInside}</p>;
  }
  return (
    <div
      ref={box}
      role="listbox"
      aria-label={text.folders.inside(nameOf(path))}
      tabIndex={isStop ? 0 : -1}
      data-stop
      className={cn(column, "scroller quiet-scrollbar relative w-max p-1.5 focus-visible:-outline-offset-2")}
    >
      {folders.map((folder) => {
        const isChosen = folder.path === chosen;
        const listed = isListed(folder.path);
        return (
          <div
            key={folder.path}
            role="option"
            aria-selected={isChosen}
            tabIndex={folder.path === place ? 0 : -1}
            data-path={folder.path}
            onClick={() => onStand(folder.path)}
            className={cn(row, "hover:bg-hover", isChosen && "bg-hover", folder.path === place && "bg-raised hover:bg-raised")}
          >
            <FolderIcon folder={folder} />
            <FolderName folder={folder} />
            <span className="ms-auto ps-1 whitespace-nowrap text-muted-foreground">{listed ? text.folders.already : null}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </div>
        );
      })}
    </div>
  );
}

export function Reading() {
  return (
    <div role="status" aria-label={text.common.loading} className={cn(column, "flex w-44 flex-col gap-3 px-3.5 py-3.5")}>
      {["w-3/4", "w-1/2", "w-2/3"].map((width) => (
        <div key={width} className={cn("skeleton h-4", width)} />
      ))}
    </div>
  );
}

/** macOS does not let us in, or the Mac cannot be reached. */
export function Closed({ problem, onAgain }: { problem: string; onAgain(): void }) {
  return (
    <div role="alert" className={cn(column, "flex w-72 flex-col items-start gap-3 px-3.5 py-3 text-small text-soft-foreground")}>
      {problem}
      <Button size="compact" onClick={onAgain}>
        {text.common.retry}
      </Button>
    </div>
  );
}
