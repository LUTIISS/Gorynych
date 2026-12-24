import { ChevronRight } from "lucide-react";
import { type MouseEvent, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { useSlow } from "@/lib/use-slow";
import { text } from "@/text";
import { FolderIcon, FolderName, row } from "./folder-face";
import type { FolderRow, NoteRow, TreeRow } from "./rows";
import { useShown, useShownWhole } from "./use-shown";

interface TreeProps {
  rows: TreeRow[];
  place: string;
  /** Has just been unfolded. */
  opened: { path: string } | undefined;
  /** The home folder itself is chosen. It is not among the rows, so the keyboard comes to the tree. */
  isStop: boolean;
  /** A finger has no double click, so a tap chooses and unfolds at once. */
  touch: boolean;
  isListed(path: string): boolean;
  onStand(path: string): void;
  onFold(path: string, unfold: boolean): void;
  onAgain(path: string): void;
}

/** Every step inwards is as wide as the triangle, so the name stands under the name above. */
const indent = (depth: number) => ({ paddingInlineStart: `${depth * 1.25 - 0.75}rem` });

/** A folder unfolds in its place, and what is around it stays. */
export function Tree({ rows, place, opened, isStop, touch, isListed, onStand, onFold, onAgain }: TreeProps) {
  const box = useRef<HTMLDivElement>(null);
  useShown(box, place);
  useShownWhole(box, opened, opened && lastInside(rows, opened.path));
  return (
    <div
      ref={box}
      role="tree"
      aria-label={text.folders.tree}
      tabIndex={isStop ? 0 : -1}
      data-stop
      className="scroller quiet-scrollbar relative min-h-0 min-w-0 flex-1 p-1.5 focus-visible:-outline-offset-2"
    >
      {rows.map((one) =>
        one.kind === "folder" ? (
          <Item
            key={one.folder.path}
            {...one}
            isChosen={one.folder.path === place}
            touch={touch}
            isListed={isListed(one.folder.path)}
            onStand={() => onStand(one.folder.path)}
            onFold={(unfold) => onFold(one.folder.path, unfold)}
          />
        ) : (
          <Note key={`${one.under} ${one.kind}`} {...one} onAgain={() => onAgain(one.under)} />
        ),
      )}
    </div>
  );
}

function lastInside(rows: TreeRow[], path: string): string | undefined {
  const inside = rows.filter((row) => row.kind === "folder" && row.folder.path.startsWith(`${path}/`));
  const last = inside.at(-1);
  return last?.kind === "folder" ? last.folder.path : undefined;
}

interface ItemProps extends FolderRow {
  isChosen: boolean;
  touch: boolean;
  isListed: boolean;
  onStand(): void;
  onFold(unfold: boolean): void;
}

function Item({ folder, depth, unfolded, place, of, isChosen, touch, isListed, onStand, onFold }: ItemProps) {
  const canFold = unfolded !== undefined;
  const isTriangle = ({ target }: MouseEvent) => (target as Element).closest("[data-triangle]") !== null;
  return (
    <div
      role="treeitem"
      aria-level={depth}
      aria-setsize={of}
      aria-posinset={place}
      aria-expanded={unfolded}
      aria-selected={isChosen}
      tabIndex={isChosen ? 0 : -1}
      data-path={folder.path}
      style={indent(depth)}
      onClick={(event) => {
        // The triangle folds without choosing, as in the Finder.
        if (canFold && isTriangle(event)) return onFold(!unfolded);
        onStand();
        if (touch && canFold && (!unfolded || isChosen)) onFold(!unfolded);
      }}
      onDoubleClick={(event) => {
        if (!touch && canFold && !isTriangle(event)) onFold(!unfolded);
      }}
      className={cn(row, "gap-1.5", isChosen ? "bg-raised" : "hover:bg-hover")}
    >
      <span data-triangle className="flex size-5 shrink-0 items-center justify-center text-muted-foreground pointer-coarse:size-8">
        {canFold ? <ChevronRight className={cn("size-4 transition-transform duration-150", unfolded && "rotate-90")} /> : null}
      </span>
      <FolderIcon folder={folder} />
      <FolderName folder={folder} silent />
      {folder.git ? <Pill className="py-0">{text.folders.git}</Pill> : null}
      {isListed ? <span className="ms-auto ps-2 whitespace-nowrap text-muted-foreground">{text.folders.already}</span> : null}
    </div>
  );
}

/** Stands where the folders inside would be. */
function Note({ kind, under, depth, problem, onAgain }: NoteRow & { onAgain(): void }) {
  const isSlow = useSlow(kind === "reading", under);
  if (kind === "reading") {
    if (!isSlow) return null;
    return (
      <div role="treeitem" aria-level={depth} aria-label={text.common.loading} style={indent(depth)} className={cn(row, "gap-1.5")}>
        <span className="size-5 shrink-0" />
        <span className="skeleton h-4 w-32" />
      </div>
    );
  }
  return (
    <div role="treeitem" aria-level={depth} style={indent(depth)} className="flex items-start gap-1.5 py-1.5 pe-2 text-small">
      <span className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-col items-start gap-2 text-soft-foreground">
        <span role="alert">{problem}</span>
        <Button size="compact" onClick={onAgain}>
          {text.common.retry}
        </Button>
      </span>
    </div>
  );
}
