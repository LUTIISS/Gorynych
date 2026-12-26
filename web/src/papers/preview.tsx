import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { lockedPageAddress, pageAddress, paperAddress } from "@/api/calls";
import type { PaperKind, Sight } from "@/api/types";
import { cn } from "@/lib/cn";
import { sizeText } from "@/lib/size";
import { STRIP, inApp } from "@/lib/windows";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { Contents } from "./contents";
import { FootButton } from "./foot-button";
import { KindIcon } from "./kinds";
import { widthFor } from "./layout";
import { type Box, FOOT, LEAST_WIDTH, type Placed, placePreview } from "./place-preview";
import { closePreview, type Pointed, pointed, turnTo, watchHand } from "./pointed";
import { Coming, NotShown, waitFor } from "./states";
import { TableView } from "./table";
import { useOpenPaper } from "./use-open";
import { useSight } from "./use-sight";
import { Written } from "./written";

/** What a file looks like, while somebody points at its name. There is one for the whole page. */
export function PaperPreview() {
  const now = useStore(pointed, (value) => value);
  const [place] = useLocation();
  // It is there only from the first name on that somebody points at (dialogs/overlays.tsx), and that one has to stay.
  const before = useRef(place);
  useEffect(() => {
    if (before.current !== place) closePreview();
    before.current = place;
  }, [place]);
  return now ? createPortal(<Card key={`${now.chatId} ${now.paper.path}`} pointed={now} />, document.body) : null;
}

const SLIDE = 16 / 9;
/** As much of a text as one takes in at a glance. */
const TEXT = 440 / 300;
/** A page of the web is made for a screen at least so wide. */
const SCREEN = 1024;
/** Two sentences. */
const WORDS = 440 / 170;

const isText = (kind: PaperKind) => ["markdown", "text", "code"].includes(kind);
const isLong = (kind: PaperKind) => isText(kind) || ["table", "page", "folder", "archive"].includes(kind);

/** Its width to its height. Until it is known most of what is pointed at is a deck. */
function ratioOf(kind: PaperKind, sight: Sight | undefined, hasFailed: boolean): number {
  if (hasFailed) return WORDS;
  const [page] = sight?.sizes ?? [];
  if (page) return page[0] / page[1];
  if (sight?.picture) return within(sight.picture.width / sight.picture.height, 0.4, 4);
  if (isLong(sight?.kind ?? kind)) return TEXT;
  return sight && sight.kind !== "film" ? WORDS : SLIDE;
}

const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

/** Where it stands: the words around the name are to be read on. A list stands for itself, and everything beside it is free. */
function placeFor(name: Element, line: Box, ratio: number): Placed | undefined {
  const page = { left: 0, top: inApp() ? STRIP : 0, right: window.innerWidth, bottom: window.innerHeight };
  const list = name.closest("[data-list-of-files]");
  const scroller = name.closest(".scroller");
  const column = list ?? scroller?.firstElementChild;
  const free = list || !scroller ? page : boxOf(scroller);
  return placePreview({ line, column: column ? boxOf(column) : page, free, window: page, ratio });
}

function Card({ pointed: { chatId, paper, name, line, page } }: { pointed: Pointed }) {
  const card = useRef<HTMLDivElement>(null);
  const { whose = chatId } = paper;
  const { sight, why } = useSight(whose, paper.path);
  const open = useOpenPaper(chatId);
  const all = sight?.but ? 1 : (sight?.sizes?.length ?? 1);
  const ratio = ratioOf(paper.kind, sight, why !== undefined || sight?.but !== undefined);
  const place = useMemo(() => placeFor(name, line, ratio), [name, line, ratio]);

  const turn = (by: number) => turnTo(within(page + by, 1, all));
  useEffect(() => watchHand(() => card.current), []);
  useLeafing(card, all > 1 ? turn : undefined);

  if (!place) return null;
  const { path } = paper;
  const words = text.papers;
  return (
    <div
      ref={card}
      data-preview
      role="group"
      aria-label={words.preview(paper.name)}
      style={{ left: place.left, top: place.top, width: Math.max(LEAST_WIDTH, place.width) }}
      className="fixed animate-pop-in overflow-hidden rounded-xl border bg-card shadow-soft select-none"
    >
      <div
        className="relative flex cursor-pointer flex-col items-center overflow-hidden bg-sunken"
        style={{ height: place.height }}
        onClick={({ target }) => {
          closePreview();
          // A file in a folder has opened by itself.
          if (target instanceof Element && target.closest("a, button")) return;
          open({ ...paper, page: page > 1 ? page : undefined });
        }}
      >
        {why ? <NotShown why={why} /> : !sight ? <Coming words={waitFor(paper.kind)} /> : sight.but ? <NotShown why={sight.but} /> : <Inside chatId={whose} sight={sight} pointed={paper} page={page} box={place} />}
      </div>
      <div className="flex items-center gap-1 border-t ps-3 pe-1.5" style={{ height: FOOT }}>
        <p className="line-clamp-2 min-w-0 flex-1 text-small text-muted-foreground wrap-anywhere">{path}</p>
        {all > 1 ? (
          <>
            <FootButton label={words.previous} disabled={page <= 1} onPress={() => turn(-1)}>
              <ChevronLeft />
            </FootButton>
            <span role="status" className="min-w-14 text-center text-small text-soft-foreground tabular-nums">
              {words.place(page, all)}
            </span>
            <FootButton label={words.next} disabled={page >= all} onPress={() => turn(1)}>
              <ChevronRight />
            </FootButton>
          </>
        ) : null}
      </div>
    </div>
  );
}

interface InsideProps {
  chatId: string;
  sight: Sight;
  pointed: Pointed["paper"];
  page: number;
  box: Placed;
}

const nowhere = () => {};

function Inside({ chatId, sight, pointed: { path, line }, page, box }: InsideProps) {
  const goal = useMemo(() => (line === undefined ? undefined : { line }), [line]);
  const { sizes, picture, name, version, kind } = sight;
  const pixels = globalThis.devicePixelRatio || 1;
  if (sizes) {
    // The ones beside it are fetched as well, or every leaf would be white for a moment.
    const near = [page, page + 1, page - 1].filter((number) => number >= 1 && number <= sizes.length);
    return near.map((number) => {
      const [width, height] = sizes[number - 1]!;
      return (
        <Picture
          key={number}
          address={pageAddress(chatId, path, version, widthFor(box.width * pixels), number)}
          alt={text.papers.page(number, sizes.length)}
          ratio={width / height}
          box={box}
          isPaper
          isSeen={number === page}
        />
      );
    });
  }
  if (picture) {
    const { width, height, plain } = picture;
    const longest = widthFor(Math.max(box.width, box.height) * pixels);
    const address = plain ? paperAddress(chatId, path, version) : pageAddress(chatId, path, version, longest);
    return <Picture address={address} alt={name} ratio={width / height} box={box} most={width} isSeen />;
  }
  const reading = { chatId, sight, start: undefined, onPlace: nowhere };
  if (kind === "page") {
    // As on a screen, and made smaller as a whole. It takes no part in what the hand does here.
    return (
      <iframe
        sandbox=""
        referrerPolicy="no-referrer"
        src={lockedPageAddress(chatId, path, version)}
        title={name}
        tabIndex={-1}
        className="pointer-events-none origin-top-left self-start bg-paper"
        style={{ width: SCREEN, height: (SCREEN * box.height) / box.width, transform: `scale(${box.width / SCREEN})` }}
      />
    );
  }
  if (kind === "film") {
    return <video src={paperAddress(chatId, path, version)} preload="metadata" muted playsInline aria-label={name} className="size-full bg-black" />;
  }
  if (isLong(kind)) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col" style={{ zoom: 0.86 } as CSSProperties}>
        {isText(kind) ? <Written {...reading} goal={goal} /> : kind === "table" ? <TableView {...reading} /> : <Contents {...reading} />}
      </div>
    );
  }
  return (
    <div className="flex size-full items-center gap-4 bg-card p-5">
      <KindIcon kind={kind} className="size-8 shrink-0 text-muted-foreground" />
      <p className="min-w-0">
        <span className="line-clamp-2 font-medium wrap-anywhere">{name}</span>
        <span className="text-small text-muted-foreground">
          {text.papers.kinds[kind]}, {sizeText(sight.size)}
        </span>
      </p>
    </div>
  );
}

interface PictureProps {
  address: string;
  alt: string;
  ratio: number;
  box: Placed;
  /** It is never made larger than it is. */
  most?: number;
  isPaper?: boolean;
  isSeen: boolean;
}

/** As large as it fits, in the middle. */
function Picture({ address, alt, ratio, box, most = Number.POSITIVE_INFINITY, isPaper, isSeen }: PictureProps) {
  const width = Math.min(box.width, box.height * ratio, most);
  return (
    <img
      src={address}
      alt={alt}
      draggable={false}
      style={{ width, height: width / ratio }}
      className={cn("absolute inset-0 m-auto max-w-none", isPaper && "bg-paper", !isSeen && "invisible")}
    />
  );
}

/** So far the wheel has to turn for the next page, in pixels. */
const A_LEAF = 90;
/** In milliseconds. Whoever swipes hard does not lose the pages out of sight. */
const PAUSE = 85;

/** The wheel and the arrows leaf, wherever the hand and the cursor are. A text that has no pages is scrolled as always. */
function useLeafing(card: RefObject<HTMLElement | null>, turn: ((by: 1 | -1) => void) | undefined) {
  const latest = useRef(turn);
  latest.current = turn;
  useEffect(() => {
    const { current: element } = card;
    if (!element) return;
    let [run, last] = [0, 0];
    const onWheel = (event: WheelEvent) => {
      if (!latest.current) return;
      event.preventDefault();
      const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const pixels = by * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 30 : 1);
      run = Math.sign(pixels) === Math.sign(run) ? run + pixels : pixels;
      if (Math.abs(run) < A_LEAF || performance.now() - last < PAUSE) return;
      latest.current(run > 0 ? 1 : -1);
      [run, last] = [0, performance.now()];
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return closePreview();
      }
      const field = document.activeElement;
      const isInField = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement;
      // In a field with words the arrows move the cursor. Up and down are for what is offered there.
      if (isInField && (field.value !== "" || event.key === "ArrowUp" || event.key === "ArrowDown")) return;
      // In a list of files up and down lead to the next file, as in the Finder.
      const isInList = field?.closest("[data-list-of-files]") !== null && field !== null;
      if (isInList && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!by || !latest.current) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current(by as 1 | -1);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      element.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [card]);
}
