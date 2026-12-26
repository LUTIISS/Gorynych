import { Share, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { CALM } from "@/lib/hooks";
import { text } from "@/text";
import type { DeedId } from "./deeds";
import { Biscuit } from "./flat";
import { recipeOf } from "./recipe";
import { RewardRow } from "./reward-row";
import { showOthers } from "./show-others";
import type { Thing } from "./thing/thing";
import { useHands } from "./use-hands";
import { glued, sideInWords, type Told } from "./words";

export interface Held {
  id: DeedId;
  told: Told;
  /** It has not happened yet, and is only shown because the person wants to see everything. */
  isToCome?: boolean;
}

interface DeedWindowProps {
  /** Which one is wanted in the hand. Nothing sends it home. */
  wanted: Held | undefined;
  /** Where it lies on the page: the flat one. */
  placeOf(id: DeedId): HTMLElement | null;
  take(): Promise<Thing | undefined>;
  onClose(): void;
  /** What can be done with it besides turning it over. */
  actions(id: DeedId): ReactNode;
}

/**
 * A deed in the hand: the gingerbread leaves its place on the shelf, can be turned, thrown round and bitten in the light of an old window, and goes back to
 * where it was. The window waits for it, so what is wanted and what is still seen are two things.
 */
export function DeedWindow({ wanted, placeOf, take, onClose, actions }: DeedWindowProps) {
  const [held, setHeld] = useState(wanted);
  // While one is on its way home nobody can hold another.
  if (wanted && !held) setHeld(wanted);
  const isLeaving = held !== undefined && wanted?.id !== held.id;
  const onGone = useCallback(() => setHeld(undefined), []);
  return (
    <Dialog.Root open={held !== undefined} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        {held ? <InTheHand key={held.id} held={held} isLeaving={isLeaving} placeOf={placeOf} take={take} onGone={onGone} actions={actions} /> : null}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface InTheHandProps extends Pick<DeedWindowProps, "placeOf" | "take" | "actions"> {
  held: Held;
  isLeaving: boolean;
  onGone(): void;
}

const words = text.chronicle;
/** What fades in around the thing while it comes, and out while it goes. */
const around = "opacity-0 transition-opacity duration-300 group-data-shown:opacity-100";
const FADES = 300;
/** How round the corners of the table are: `rounded-xl`. */
const CORNER = 16;
/** There is room for the words of one button on a phone. The others are their pictures there. */
export const smallOnPhone = "max-md:w-control max-md:px-0";

function InTheHand({ held: { id, told, isToCome }, isLeaving, placeOf, take, onGone, actions }: InTheHandProps) {
  const [table, setTable] = useState<HTMLDivElement | null>(null);
  const over = useRef<HTMLDivElement>(null);
  const [isShown, setShown] = useState(false);
  // Until it is known whether there is a thing: nothing. Then maybe none, and the flat one stands in for it.
  const [thing, setThing] = useState<Thing | "none">();
  // It is said aloud once it has been turned over: what it says first is read with the thing itself.
  const [turned, setSide] = useState<0 | 1>();
  const side = turned ?? 0;
  const real = thing === "none" ? undefined : thing;
  // Somebody has asked for the other side while the thing was still on its way.
  const isAsked = useRef(false);
  const turnOver = () => {
    if (real) real.turnOver();
    else if (thing === "none") setSide(side ? 0 : 1);
    else isAsked.current = !isAsked.current;
  };
  const hands = useHands(real, turnOver);

  useLayoutEffect(() => {
    if (!table) return;
    let isHere = true;
    const place = placeOf(id);
    const lean = place && leanOf(place);
    requestAnimationFrame(() => isHere && setShown(true));
    void take().then((made) => {
      if (!isHere || !over.current) return;
      setThing(made ?? "none");
      if (!made) return setSide(isAsked.current ? 1 : undefined);
      made.canvas.className = "absolute inset-0 size-full";
      over.current.append(made.canvas);
      made.fit(table.getBoundingClientRect(), CORNER);
      made.open((place ?? table).getBoundingClientRect(), recipeOf(id, told), { lean: lean ?? [0, 0], isStill: matchMedia(CALM).matches, onSide: setSide });
      // In the same picture in which it appears over the page it is gone from the shelf.
      if (place) place.dataset.gone = "";
      if (isAsked.current) made.turnOver();
    });
    return () => {
      isHere = false;
      delete place?.dataset.gone;
    };
    // What it says cannot change while somebody holds it.
  }, [table, id, placeOf, take]);

  useEffect(() => {
    if (!table || !real) return;
    const follow = () => {
      real.fit(table.getBoundingClientRect(), CORNER);
      const place = placeOf(id);
      if (place) real.follow(place.getBoundingClientRect());
    };
    window.addEventListener("resize", follow);
    return () => window.removeEventListener("resize", follow);
  }, [table, real, id, placeOf]);

  useEffect(() => {
    if (!isLeaving) return;
    setShown(false);
    const place = placeOf(id);
    if (real && place) return real.close(place.getBoundingClientRect(), onGone);
    // Nothing flies home, so the window only fades.
    const timer = setTimeout(onGone, FADES);
    return () => clearTimeout(timer);
  }, [isLeaving, real, id, placeOf, onGone]);

  return (
    <Dialog.Overlay
      data-shown={isShown || undefined}
      className="group fixed inset-x-0 top-app-top grid h-app place-items-center p-2 pt-[max(var(--safe-top),0.5rem)] md:p-6 md:pt-dialog-top"
    >
      <div className={cn(around, "fixed inset-0 bg-veil")} />
      <Dialog.Content
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[role=img]")?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          placeOf(id)?.closest("button")?.focus({ preventScroll: true });
        }}
        className="relative flex max-h-full w-full max-w-224 flex-col p-2 outline-none"
      >
        <div className={cn(around, "absolute inset-0 rounded-2xl border bg-card shadow-soft")} />
        <div
          ref={setTable}
          role="img"
          tabIndex={0}
          aria-label={`${sideInWords(told, side)} ${words.how}`}
          data-bare={real ? undefined : ""}
          className="biscuit-table relative isolate touch-none rounded-xl select-none"
          {...hands}
        >
          {thing === "none" ? <Flat id={id} told={told} side={side} /> : null}
        </div>
        <RewardRow id={id} className={cn(around, "relative mx-2 mt-3 flex items-center gap-3 border-b pb-3 md:mx-4")} />
        <div className={cn(around, "relative flex flex-col gap-x-8 gap-y-4 px-2 pt-3 pb-2 md:flex-row md:items-center md:justify-between md:px-4 md:pb-3")}>
          <div className="min-w-0">
            <Dialog.Title className="text-title font-semibold text-balance">{glued(told.title)}</Dialog.Title>
            <Dialog.Description className="mt-0.5 text-pretty text-muted-foreground">{glued(told.line)}</Dialog.Description>
          </div>
          <div className="flex shrink-0 gap-2">
            {actions(id)}
            {real && !isToCome ? (
              <Button variant="ghost" title={words.showOthers} onClick={() => void showOthers(real, told)} className={smallOnPhone}>
                <Share />
                <span className="max-md:sr-only">{words.showOthers}</span>
              </Button>
            ) : null}
            <Button onClick={turnOver} className="max-md:flex-1">
              {words.turnOver}
            </Button>
          </div>
        </div>
        {/* The thing itself, over the whole page and under no finger */}
        <div ref={over} className="pointer-events-none fixed inset-0" />
        <Dialog.Close asChild>
          <button
            type="button"
            aria-label={text.common.close}
            className={cn(around, "biscuit-close absolute end-5 top-5 grid size-control place-items-center rounded-full [&_svg]:size-5")}
          >
            <X />
          </button>
        </Dialog.Close>
        <p role="status" className="sr-only">
          {turned === undefined ? null : sideInWords(told, turned)}
        </p>
      </Dialog.Content>
    </Dialog.Overlay>
  );
}

/** For a browser that cannot draw the thing: its picture, and on the other side the words. */
function Flat({ id, told, side }: Held & { side: 0 | 1 }) {
  return (
    <div className="grid size-full place-items-center p-6 text-center">
      {side === 0 ? (
        <Biscuit id={id} className="w-[min(100%,22rem)]" />
      ) : (
        <div className="flex flex-col gap-3 text-balance">
          <p>{told.when}</p>
          <p className="text-title font-semibold">{told.fact.join(" ")}</p>
          <p className="text-title font-semibold">{told.word}</p>
          {told.chat ? <p className="wrap-anywhere">{told.chat}</p> : null}
        </div>
      )}
    </div>
  );
}

/** How the pointer has tilted it on the shelf, in radians: the thing begins just so. */
function leanOf(place: HTMLElement): [number, number] | undefined {
  if (place.dataset.near === undefined) return undefined;
  const part = (name: string) => Number(place.style.getPropertyValue(name)) || 0;
  return [part("--x") * 0.26, part("--y") * 0.22];
}
