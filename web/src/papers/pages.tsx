import { ChevronLeft, ChevronRight, Minus, Plus, RotateCw } from "lucide-react";
import { type KeyboardEvent, memo, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { pageAddress } from "@/api/calls";
import type { Extent } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import type { Point } from "@/files/zoom";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import type { Place } from "./desk";
import { GAP, type Layout, layOut, nearby, placeAt, seenPage, topOf, widthFor } from "./layout";
import { useHands } from "./use-hands";
import { useMayPull } from "./pull";

interface PagesProps {
  chatId: string;
  path: string;
  name: string;
  version: string;
  sizes: [number, number][];
  /** Where it was read the last time, or where it is to be opened. */
  start: Place | undefined;
  onPlace(place: Place): void;
}

/** Wider than this a page does not become by itself: nobody reads a line of a metre. */
const WIDEST = 1200;
const MOST = 6;
/** With two presses. */
const CLOSER = 2.2;
/** In milliseconds. Pages that only fly by while somebody goes to the end are gone sooner, and nobody draws them. */
const FLIES_BY = 80;

/** What has to stay where it is while everything around it becomes larger. */
interface Anchor {
  place: Place;
  /** From left to right in its page, from 0 to 1. */
  across: number;
  /** Where in the window of the pages it is, in pixels. */
  at: Point;
}

const sideOf = (layout: Layout, room: number) => Math.max(0, (room - layout.width) / 2);
const pageOf = (layout: Layout, { page }: Place) => layout.pages[Math.min(page, layout.pages.length) - 1]!;

/** Pages under one another, as wide as there is room, drawn by the Mac as they come into sight. */
export function Pages({ chatId, path, name, version, sizes, start, onPlace }: PagesProps) {
  const box = useRef<HTMLDivElement>(null);
  const room = useRoom(box);
  const [zoom, setZoom] = useState(1);
  const layout = useMemo(
    () => (room ? layOut(sizes, Math.max(80, Math.min(room.width - 2 * GAP, WIDEST)) * zoom) : undefined),
    [sizes, room, zoom],
  );
  const [[first, last], setNear] = useState<[number, number]>([0, 0]);
  const [{ page, isChosen }, setSeen] = useState({ page: start?.chosen ?? start?.page ?? 1, isChosen: start?.chosen !== undefined });
  const place = useRef<Place>(start ?? { page: 1, part: 0 });
  const chosen = useRef(start?.chosen);
  /** Where a leaf that has been turned comes to rest. The pages that fly by on the way are not counted. */
  const aim = useRef<number>(undefined);
  const hasMoved = useRef(false);
  const anchor = useRef<Anchor>(undefined);
  const sharp = useSettled(zoom);
  useMayPull(() => zoom === 1 && (box.current?.scrollTop ?? 0) <= 0);

  const look = (layout: Layout) => {
    const { scrollTop, clientHeight } = box.current!;
    const near = nearby(layout, scrollTop, clientHeight);
    setNear((before) => (before[0] === near[0] && before[1] === near[1] ? before : near));
    if (aim.current !== undefined && Math.abs(aim.current - scrollTop) > 1) return;
    aim.current = undefined;
    const now = seenPage(layout, scrollTop, clientHeight, chosen.current);
    if (!now.isChosen) chosen.current = undefined;
    setSeen((before) => (before.page === now.page && before.isChosen === now.isChosen ? before : now));
  };

  // Whatever has changed, the window or the size, one goes on reading at the same place.
  useLayoutEffect(() => {
    const { current: element } = box;
    if (!element || !layout) return;
    const { current: kept } = anchor;
    anchor.current = undefined;
    aim.current = undefined;
    if (kept) {
      const own = pageOf(layout, kept.place);
      element.scrollTop = own.top + kept.place.part * own.height - kept.at.y;
      element.scrollLeft = sideOf(layout, element.clientWidth) + own.left + kept.across * own.width - kept.at.x;
    } else element.scrollTop = topOf(layout, place.current);
    look(layout);
  }, [layout]);

  // Asked to go to a page while it is open already.
  const wanted = useRef(start);
  useLayoutEffect(() => {
    if (!layout || start === wanted.current) return;
    wanted.current = start;
    if (start && start !== place.current) goTo(start.chosen ?? start.page);
  }, [start, layout]);

  const tell = useRef(onPlace);
  useLayoutEffect(() => {
    tell.current = onPlace;
  });
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = () => {
    clearTimeout(rest.current);
    wanted.current = place.current;
    tell.current(place.current);
  };
  useEffect(() => save, []);

  const onScroll = () => {
    if (!layout || !box.current) return;
    hasMoved.current = true;
    look(layout);
    keep(layout, box.current.scrollTop);
  };
  const keep = (layout: Layout, top: number) => {
    place.current = { ...placeAt(layout, top), chosen: chosen.current };
    clearTimeout(rest.current);
    rest.current = setTimeout(save, 400);
  };

  const zoomBy = (by: number, from: Point, to = from) => {
    const { current: element } = box;
    if (!element || !layout) return;
    const { left, top } = element.getBoundingClientRect();
    const next = Math.min(MOST, Math.max(1, zoom * by));
    if (next === zoom) return element.scrollBy(from.x - to.x, from.y - to.y);
    const [x, y] = [from.x - left, from.y - top];
    const place = placeAt(layout, element.scrollTop + y);
    const own = pageOf(layout, place);
    anchor.current = {
      place,
      across: (element.scrollLeft + x - sideOf(layout, element.clientWidth) - own.left) / own.width,
      at: { x: to.x - left, y: to.y - top },
    };
    // Several of them may come before the next frame, and each begins where the last one has ended.
    flushSync(() => setZoom(next));
  };
  const centre = (): Point => {
    const { left, top, width, height } = box.current!.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  };
  useHands(box, { zoom: zoomBy, toggle: (at) => zoomBy(zoom > 1 ? 1 / zoom : CLOSER, at) });

  const chooseOne = (number: number) => {
    chosen.current = number;
    setSeen({ page: number, isChosen: true });
  };
  const goTo = (wanted: number) => {
    const { current: element } = box;
    if (!element || !layout) return;
    const number = Math.min(sizes.length, Math.max(1, wanted));
    const top = Math.max(0, Math.min(topOf(layout, { page: number, part: 0 }), element.scrollHeight - element.clientHeight));
    // Past many pages one would only see them fly by.
    const isCalm = Math.abs(number - page) > 2 || matchMedia("(prefers-reduced-motion: reduce)").matches;
    chooseOne(number);
    aim.current = top;
    element.scrollTo({ top, behavior: isCalm ? "instant" : "smooth" });
    keep(layout, top);
  };
  /** Somebody takes the pages into their own hands. */
  const letGo = () => void (aim.current = undefined);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const act = {
      ArrowRight: () => goTo(page + 1),
      ArrowLeft: () => goTo(page - 1),
      "+": () => zoomBy(1.25, centre()),
      "=": () => zoomBy(1.25, centre()),
      "-": () => zoomBy(0.8, centre()),
      "0": () => zoomBy(1 / zoom, centre()),
    }[event.key];
    if (!act) return;
    event.preventDefault();
    act();
  };

  // The pages stay as they are while somebody leafs, so what they call has to stay the same as well.
  const latest = useRef(chooseOne);
  useLayoutEffect(() => {
    latest.current = (number) => {
      chooseOne(number);
      if (layout && box.current) keep(layout, box.current.scrollTop);
    };
  });
  const press = useCallback((number: number) => latest.current(number), []);

  const pixels = globalThis.devicePixelRatio || 1;
  const drawn = layout?.pages.slice(first, last + 1) ?? [];
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        role="region"
        aria-label={name}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onWheel={letGo}
        onPointerDown={letGo}
        className="quiet-scrollbar relative min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-contain bg-sunken -outline-offset-2"
      >
        {layout ? (
          <div className="relative mx-auto" style={{ width: layout.width, height: layout.height }}>
            {drawn.map((own, at) => {
              const number = first + at + 1;
              return (
                <Page
                  // The size of a page follows the fingers, its picture only when they have come to rest.
                  key={number}
                  {...own}
                  number={number}
                  all={sizes.length}
                  isChosen={isChosen && page === number && sizes.length > 1}
                  atOnce={!hasMoved.current}
                  onChoose={press}
                  address={pageAddress(chatId, path, version, widthFor((own.width / zoom) * sharp * pixels), number)}
                />
              );
            })}
          </div>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {text.papers.page(page, sizes.length)}
      </p>
      <Foot page={page} all={sizes.length} onStep={(by) => goTo(page + by)} onZoom={(by) => zoomBy(by, centre())} zoom={zoom} />
    </div>
  );
}

interface PageProps extends Extent {
  top: number;
  left: number;
  number: number;
  all: number;
  isChosen: boolean;
  /** Whoever opens a file does not wait to see whether they stay. */
  atOnce: boolean;
  onChoose(number: number): void;
  address: string;
}

const Page = memo(function Page({ top, left, width, height, number, all, isChosen, atOnce, onChoose, address }: PageProps) {
  const [failed, setFailed] = useState<string>();
  const [turn, setTurn] = useState(0);
  const [isWanted, setWanted] = useState(atOnce);
  useEffect(() => {
    const timer = setTimeout(() => setWanted(true), FLIES_BY);
    return () => clearTimeout(timer);
  }, []);
  const isBroken = failed === address;
  return (
    // White as paper also before the picture is there, so that nothing flashes when it comes.
    <div
      onClick={() => onChoose(number)}
      className={cn("absolute overflow-hidden bg-paper", isChosen ? "ring-2 ring-ring" : "ring-1 ring-border")}
      style={{ top, left, width, height }}
    >
      {isBroken ? (
        <div role="alert" className="flex size-full flex-col items-center justify-center gap-3 bg-card p-4 text-small text-soft-foreground">
          {text.papers.pageFailed}
          <Button
            size="compact"
            onClick={() => {
              setFailed(undefined);
              setTurn(turn + 1);
            }}
          >
            <RotateCw />
            {text.papers.again}
          </Button>
        </div>
      ) : isWanted ? (
        <img
          src={turn > 0 ? `${address}&again=${turn}` : address}
          alt={text.papers.page(number, all)}
          draggable={false}
          decoding="async"
          onError={() => setFailed(address)}
          className="size-full select-none"
        />
      ) : null}
    </div>
  );
});

interface FootProps {
  page: number;
  all: number;
  zoom: number;
  onStep(by: 1 | -1): void;
  onZoom(by: number): void;
}

/** Which page it is, and the way to the next one. On a phone only the number, and only while somebody leafs. */
function Foot({ page, all, zoom, onStep, onZoom }: FootProps) {
  const isMoving = useMoving(page);
  const words = text.papers;
  const isOne = all === 1;
  return (
    <>
      <div
        aria-hidden="true"
        hidden={isOne}
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-3 flex justify-center transition-opacity duration-300 md:hidden",
          !isMoving && "opacity-0",
        )}
      >
        <span className="rounded-full border bg-card px-3 py-1.5 text-small shadow-soft tabular-nums">{words.place(page, all)}</span>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 border-t px-1.5 py-1 max-md:hidden">
        {isOne ? null : (
          <>
            <FootButton label={words.previous} disabled={page <= 1} onPress={() => onStep(-1)}>
              <ChevronLeft />
            </FootButton>
            <span className="min-w-16 text-center text-small text-soft-foreground tabular-nums">{words.place(page, all)}</span>
            <FootButton label={words.next} disabled={page >= all} onPress={() => onStep(1)}>
              <ChevronRight />
            </FootButton>
          </>
        )}
        <span className="flex-1" />
        <FootButton label={words.smaller} disabled={zoom <= 1} onPress={() => onZoom(0.8)}>
          <Minus />
        </FootButton>
        <FootButton label={words.larger} disabled={zoom >= MOST} onPress={() => onZoom(1.25)}>
          <Plus />
        </FootButton>
      </div>
    </>
  );
}

interface FootButtonProps {
  label: string;
  disabled: boolean;
  onPress(): void;
  children: React.ReactNode;
}

export function FootButton({ label, disabled, onPress, children }: FootButtonProps) {
  return (
    <Tip label={label} side="top">
      {/* It stays in the row of the keyboard: the focus must not fall out of the file at its last page */}
      <Button variant="ghost" size="icon" aria-label={label} aria-disabled={disabled} onClick={() => !disabled && onPress()} className="[&_svg]:size-4">
        {children}
      </Button>
    </Tip>
  );
}

/** How much room there is, as soon as it is known. */
export function useRoom(box: RefObject<HTMLElement | null>): Extent | undefined {
  const [room, setRoom] = useState<Extent>();
  useLayoutEffect(() => {
    const { current: element } = box;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setRoom((before) => (before?.width === width && before.height === height ? before : { width, height }));
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [box]);
  return room;
}

/** The value, once it has not changed for a moment. */
export function useSettled(value: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 220);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** True for a moment after every change, and when it is seen for the first time. */
function useMoving(value: number): boolean {
  const [isMoving, setMoving] = useState(true);
  useEffect(() => {
    setMoving(true);
    const timer = setTimeout(() => setMoving(false), 1600);
    return () => clearTimeout(timer);
  }, [value]);
  return isMoving;
}
