import { ChevronRight, Lock } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type PointerEvent, type SyntheticEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FolderItem } from "@/api/types";
import { MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { isIdle } from "@/lib/focus";
import { TOUCH, useMedia, useNow } from "@/lib/hooks";
import { KindIcon } from "@/papers/kinds";
import { MiddleName } from "@/papers/middle-name";
import { closePreview, pageInPreview, pointAt, pointAway, showByKeys } from "@/papers/pointed";
import { useHasField } from "@/state/field";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { inSight, isFolder, type Row, rowsOf, step } from "./rows";
import { wanted as wantedFile } from "./show";
import { colourOf, HandMark, StateSign } from "./sign";
import { keyOf, openFolders, type Tree, type TreePlace, useOpened } from "./state";
import type { Lying, useLyingActions } from "./use-actions";

interface TreeListProps {
  place: TreePlace;
  tree: Tree;
  label: string;
  actions: ReturnType<typeof useLyingActions>;
  /** Beside which chat, or beside nothing, a file opens. */
  deskOf: string;
}

const lying = ({ way, item }: Row): Lying => ({ way, ...item! });

/** One step to the side for each folder, in pixels. */
const STEP = 14;

/**
 * The folder as a tree. Only the lines in sight are drawn, so a folder with thousands of files is as quick as one with ten. The keys
 * lead through it as through the Finder: the arrows, a letter, Space for a look, Enter to open.
 */
export function TreeList({ place, tree, label, actions, deskOf }: TreeListProps) {
  const key = keyOf(place);
  const open = useOpened(key);
  const rows = useMemo(() => rowsOf(tree.folders, open), [tree.folders, open]);
  const [active, setActive] = useState<string>();
  const now = useNow();
  // Under a finger a long press opens the menu of a file, and a line that can be dragged would be lifted instead.
  const isTouch = useMedia(TOUCH);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const { height, isMeasured, range, look } = useWindow(box, rows.length);
  const { show, wanted, menuOf } = actions;

  // Its folders may still be on their way.
  const wantedWay = useStore(wantedFile, (one) => (one?.key === key ? one.way : undefined));
  const wantedAt = wantedWay === undefined ? -1 : rows.findIndex(({ way }) => way === wantedWay);
  useLayoutEffect(() => {
    if (wantedAt < 0 || !isMeasured) return;
    const { current: element } = box;
    setActive(wantedWay);
    if (element) element.scrollTop = wantedAt * height - element.clientHeight / 2;
    look();
    wantedFile.set(null);
  }, [wantedAt, wantedWay, height, isMeasured, look]);

  const toggle = useCallback((row: Row) => openFolders(key, [row.way], !row.isOpen), [key]);
  const act = (row: Row, name: Element | null) => {
    if (!row.item) return;
    if (isFolder(row.item)) return toggle(row);
    const page = name ? pageInPreview(name, wanted(lying(row)).path) : undefined;
    closePreview();
    if (row.item.secret) return show(lying(row));
    actions.open({ ...wanted(lying(row)), page });
  };

  // The line that the keys have reached is always in sight.
  const at = rows.findIndex(({ way }) => way === active);
  const reach = (row: Row) => {
    setActive(row.way);
    const { current: element } = box;
    if (!element) return;
    const top = rows.indexOf(row) * height;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + height > element.scrollTop + element.clientHeight) element.scrollTop = top + height - element.clientHeight;
    look();
  };
  const nameOf = (way: string | undefined) => (way === undefined ? null : (document.getElementById(`${id} ${way}`) ?? null));

  // Whoever has pressed a file with the mouse and types writes to the agents. After the arrows the letters lead through the tree.
  const hasField = useHasField();
  const isWalked = useRef(false);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target !== event.currentTarget) return;
    const isLetter = [...event.key].length === 1 && event.key !== " ";
    if (isLetter && hasField && !isWalked.current && isIdle(event.currentTarget)) return;
    const own = rows[at];
    if (event.key === "Enter" && own) act(own, nameOf(own.way));
    else if (event.key === " " && own?.item && !isFolder(own.item) && !own.item.secret) showByKeys(nameOf(own.way)!, deskOf, wanted(lying(own)));
    else if (event.key === "ArrowRight" && own && isFolder(own.item) && !own.isOpen) toggle(own);
    else if (event.key === "ArrowLeft" && own?.isOpen) toggle(own);
    else {
      const next = step(rows, active, event.key);
      if (!next) return;
      reach(next);
    }
    isWalked.current = true;
    event.preventDefault();
  };

  // One menu for the whole tree, about the line under the hand.
  const [about, setAbout] = useState<Row>();
  const under = ({ target }: SyntheticEvent) => {
    const way = target instanceof Element ? target.closest<HTMLElement>("[data-way]")?.dataset.way : undefined;
    return rows.find((one) => one.way === (way ?? active));
  };
  const onContextMenu = (event: MouseEvent) => {
    const row = under(event);
    setAbout(row);
    if (row) setActive(row.way);
  };
  // A long press is told to nobody: the menu opens by itself, and has to know by then what it is about.
  const onPointerDown = (event: PointerEvent) => {
    isWalked.current = false;
    if (event.pointerType !== "mouse") setAbout(under(event));
  };
  const menu = about?.item ? menuOf(lying(about)) : [];

  const [first, end] = range;
  return (
    <WithContextMenu groups={menu.length > 0 ? menu : NOTHING}>
      <div
        ref={box}
        data-list-of-files
        role="tree"
        aria-label={label}
        aria-activedescendant={at >= first && at < end ? `${id} ${active}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onContextMenuCapture={onContextMenu}
        onPointerDownCapture={onPointerDown}
        onScroll={look}
        onBlur={closePreview}
        className="group/tree quiet-scrollbar fade-below min-h-24 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2.5 outline-none"
      >
        <div role="none" className="relative" style={{ height: rows.length * height + 32 }}>
          {rows.slice(first, end).map((row, place) => (
            <Line
              key={row.way}
              id={`${id} ${row.way}`}
              row={row}
              top={(first + place) * height}
              isActive={row.way === active}
              now={now}
              onPress={(name) => {
                setActive(row.way);
                act(row, name);
              }}
              onPoint={(event) => row.item && !isFolder(row.item) && !row.item.secret && pointAt(event, deskOf, wanted(lying(row)))}
              menu={() => menuOf(lying(row))}
              isDraggable={!isTouch}
            />
          ))}
        </div>
      </div>
    </WithContextMenu>
  );
}

/** A menu without actions is none, and then the tree would lose the element that it hangs on. */
const NOTHING = [[]];

interface LineProps {
  id: string;
  row: Row;
  top: number;
  isActive: boolean;
  now: number;
  onPress(name: Element): void;
  onPoint(event: React.PointerEvent<Element>): void;
  menu(): ReturnType<ReturnType<typeof useLyingActions>["menuOf"]>;
  isDraggable: boolean;
}

function Line({ id, row: { way, depth, item, isOpen, place, among, more }, top, isActive, now, onPress, onPoint, menu, isDraggable }: LineProps) {
  const [isOver, setOver] = useState(false);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const look = { top, paddingInlineStart: 8 + depth * STEP };
  if (!item) {
    return (
      <div id={id} role="treeitem" aria-level={depth + 1} aria-setsize={among} aria-posinset={place} style={look} className="absolute inset-x-0 flex h-row items-center pe-2 text-small text-muted-foreground">
        <span className="ps-5">{text.papers.inside.more(more ?? 0)}</span>
      </div>
    );
  }
  const folder = isFolder(item);
  return (
    <div
      id={id}
      role="treeitem"
      data-way={way}
      aria-level={depth + 1}
      aria-setsize={among}
      aria-posinset={place}
      aria-expanded={folder ? isOpen : undefined}
      aria-selected={isActive}
      title={item.name}
      draggable={isDraggable && !item.secret}
      onDragStart={(event) => event.dataTransfer.setData("text/plain", `\`${way}${folder ? "/" : ""}\` `)}
      onClick={(event) => onPress(event.currentTarget)}
      onPointerMove={onPoint}
      onPointerEnter={({ pointerType }) => pointerType !== "touch" && setOver(true)}
      onPointerLeave={(event) => {
        setOver(false);
        pointAway(event);
      }}
      style={look}
      className={cn(
        "absolute inset-x-0 flex h-row cursor-default items-center gap-1.5 rounded-lg pe-1.5 text-small select-none hover:bg-hover",
        isActive && "bg-hover group-focus-visible/tree:outline-2 group-focus-visible/tree:-outline-offset-2 group-focus-visible/tree:outline-ring",
      )}
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
        {folder ? <ChevronRight className={cn("size-3.5 transition-transform duration-150", isOpen && "rotate-90")} /> : null}
      </span>
      {folder ? null : item.secret ? (
        <Lock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <KindIcon kind={item.kind} className="size-4 shrink-0 text-muted-foreground" />
      )}
      <MiddleName name={item.name} className={cn("flex-1", nameLook(item))} />
      {item.secret ? <span className="sr-only">{text.tree.secret}</span> : null}
      {isOver || isMenuOpen ? (
        <span
          // What is pressed here is not the line.
          onClick={(event) => event.stopPropagation()}
          onPointerMove={(event) => event.stopPropagation()}
          className="-my-1 flex"
        >
          <MoreButton label={text.tree.actions(item.name)} groups={menu()} tabIndex={-1} onOpenChange={setMenuOpen} className="size-7" />
        </span>
      ) : null}
      {item.holds ? (
        <span className="shrink-0 text-label text-warning tabular-nums">
          <span aria-hidden="true">{item.holds}</span>
          <span className="sr-only">{text.tree.holds(item.holds)}</span>
        </span>
      ) : null}
      {item.by && item.state ? <HandMark by={item.by} now={now} /> : null}
      {item.state ? <StateSign state={item.state} /> : null}
    </div>
  );
}

const nameLook = ({ state, quiet }: FolderItem) => (quiet ? "text-muted-foreground" : colourOf(state));

/** Which lines are near what is seen, and how high one is. */
function useWindow(box: React.RefObject<HTMLDivElement | null>, count: number) {
  /** The size of the letters and the kind of pointer decide it, so only a line that is there can tell. */
  const [measured, setMeasured] = useState<number>();
  const height = measured ?? 32;
  const [range, setRange] = useState<[number, number]>([0, 60]);
  const look = useCallback(() => {
    const { current: element } = box;
    if (!element) return;
    const next = inSight(count, height, element.scrollTop, element.clientHeight);
    setRange((before) => (before[0] === next[0] && before[1] === next[1] ? before : next));
  }, [box, count, height]);
  const measure = useCallback(() => {
    const row = box.current?.querySelector<HTMLElement>("[role=treeitem]");
    if (row) setMeasured(row.offsetHeight || 32);
    look();
  }, [box, look]);
  // Before anything is seen: whoever is led to a file far below would come out beside it otherwise.
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    const { current: element } = box;
    if (!element) return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [box, measure]);
  return { height, isMeasured: measured !== undefined, range, look };
}
