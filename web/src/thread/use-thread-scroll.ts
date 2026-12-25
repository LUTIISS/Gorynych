import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { markForMoment, placesOf } from "@/thread/find-words";

/** Coming back down this close to the end means the person wants to follow again. */
const NEAR = 32;
/** This far from the end the way back deserves a button. */
const FAR = 96;
/** What floats over the room below the last answer (`pb-16` in thread-view.tsx) does not touch the answer until here. */
const VERY_END = 12;
/** A scroll this soon after a wheel, a finger or a key is the person's. */
const BY_HAND = 700;

interface Options {
  /** The end of the chat is drawn. Without it there is nothing to follow, however far down the person goes. */
  complete: boolean;
  /** Begins at the end. Otherwise whoever uses this goes to a place of its own. */
  fromEnd: boolean;
  /** Members with an open ask, also when the ask is not drawn. */
  asking: string[];
}

interface ThreadScroll {
  view: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  /** The person has gone up and new text comes out of sight. */
  away: boolean;
  /** Nothing is left below, not even a line. */
  isAtEnd: boolean;
  /** Members whose open ask is out of sight or not drawn. */
  hiddenAsks: string[];
  toEnd(): void;
  /** All of these return false when there is no such thing on the page. */
  toAsk(memberId: string): boolean;
  /** Puts a piece in the middle, or the found words when the piece is taller than the view, marks it and goes to it. */
  toPiece(name: string, words: string): boolean;
}

interface Anchor {
  name: string;
  /** From the top of the view. */
  top: number;
}

/**
 * Keeps the reading place. At the end it follows new text. Anywhere else what the person sees stays where it is,
 * whatever grows above it: older messages, or the answer of a member that is still busy with an earlier one.
 *
 * Pieces are marked with `data-anchor`, open asks with `data-open-ask`.
 */
export function useThreadScroll(options: Options): ThreadScroll {
  const view = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(options.fromEnd);
  const [away, setAway] = useState(!options.fromEnd);
  const [isAtEnd, setAtEnd] = useState(options.fromEnd);
  const [hiddenAsks, setHiddenAsks] = useState<string[]>([]);

  // Read by what runs between renders.
  const now = useRef(options);
  const lookAgain = useRef(() => {});
  const asking = options.asking.join();
  useLayoutEffect(() => {
    now.current = options;
  });
  useLayoutEffect(() => lookAgain.current(), [options.complete, asking]);

  useLayoutEffect(() => {
    const box = view.current;
    const body = content.current;
    if (!box || !body) return;
    let lastTop = box.scrollTop;
    let lastEnd = 0;
    let lastWidth = box.clientWidth;
    let hands = Number.NEGATIVE_INFINITY;
    let anchors: Anchor[] = [];
    /** The name of a file that was pressed. It opens beside the chat, and there is less room for the words then. */
    let pressed: { name: Element; top: number } | undefined;

    /** The largest possible position. */
    const end = () => box.scrollHeight - box.clientHeight;
    const left = () => end() - box.scrollTop;

    const remember = () => {
      const { top: start, bottom: end } = box.getBoundingClientRect();
      anchors = [];
      for (const piece of body.querySelectorAll<HTMLElement>("[data-anchor]")) {
        const { top, bottom } = piece.getBoundingClientRect();
        if (bottom > start && top < end) anchors.push({ name: piece.dataset.anchor!, top: top - start });
      }
    };

    /**
     * New content may already be in the page when the browser tells about a scroll, so looking at where things are now
     * is not enough. A piece has to be where it was, moved by exactly as much as the person has scrolled since. When the chat
     * has become shorter than that place, it was the browser that has moved, and the person has not scrolled at all.
     *
     * `isAnew`: all lines are broken in other places, so the piece that begins above the view has another height now. What
     * begins in sight stays where it is instead.
     */
    const hold = (isAnew = false) => {
      const scrolled = lastTop > end() ? 0 : box.scrollTop - lastTop;
      const begin = isAnew ? anchors.filter(({ top }) => top >= 0) : [];
      for (const { name, top } of [...begin, ...anchors]) {
        // Several are remembered, because one may go: actions that follow each other become one line.
        const piece = body.querySelector(`[data-anchor="${name}"]`);
        if (!piece) continue;
        const shift = piece.getBoundingClientRect().top - box.getBoundingClientRect().top - (top - scrolled);
        if (Math.abs(shift) >= 1) box.scrollTop += shift;
        return;
      }
    };

    const look = () => {
      lastTop = box.scrollTop;
      lastEnd = end();
      lastWidth = box.clientWidth;
      remember();
      const { complete, asking } = now.current;
      setAway(!following.current && (left() > FAR || !complete));
      setAtEnd(complete && left() <= VERY_END);
      const { top, bottom } = box.getBoundingClientRect();
      const isHidden = (card: Element) => {
        const place = card.getBoundingClientRect();
        return place.bottom < top + NEAR || place.top > bottom - NEAR;
      };
      const hidden = asking.filter((member) => {
        const cards = [...body.querySelectorAll(`[data-open-ask="${CSS.escape(member)}"]`)];
        return cards.length === 0 || cards.some(isHidden);
      });
      setHiddenAsks((before) => (before.join() === hidden.join() ? before : hidden));
    };

    const onHands = () => {
      hands = performance.now();
    };

    const onScroll = () => {
      const top = box.scrollTop;
      // The browser itself moves up when the content or the view changes and the old position is past the end.
      // So a move means the person only when nothing else has changed, or when there was a hand in it.
      const byHand = performance.now() - hands < BY_HAND;
      const byPerson = byHand || (top !== lastTop && end() === lastEnd);
      if (left() <= 1 && byPerson) following.current = now.current.complete;
      else if (top < lastTop && byPerson) following.current = false;
      else if (top > lastTop && left() < NEAR) following.current = now.current.complete;
      if (!following.current) hold();
      look();
    };

    /** The words that somebody has just pressed stay under their hand, however the others around them are laid out now. */
    const holdPressed = (): boolean => {
      if (!pressed?.name.isConnected || performance.now() - hands > BY_HAND) return false;
      const place = () => pressed!.name.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (following.current) {
        box.scrollTop = box.scrollHeight;
        if (place() >= 0) return true;
        following.current = false;
      }
      box.scrollTop += place() - pressed.top;
      return true;
    };

    // Runs after the layout and before the paint, so the correction is never seen.
    const onResize = () => {
      // At another width everything is as long as it never was before. Whoever is at the end then has not gone there.
      const isAnew = box.clientWidth !== lastWidth;
      if (!holdPressed()) {
        if (following.current) box.scrollTop = box.scrollHeight;
        else hold(isAnew);
      }
      if (left() <= 1 && (!isAnew || end() <= 1)) following.current = now.current.complete;
      look();
    };
    lookAgain.current = look;

    // Opening the details of something at the end must not push it out of sight.
    const onClick = ({ target }: MouseEvent) => {
      if (!(target instanceof Element)) return;
      if (target.closest("[aria-expanded]")) following.current = false;
      const name = target.closest(".paper-name");
      pressed = name ? { name, top: name.getBoundingClientRect().top - box.getBoundingClientRect().top } : undefined;
      if (name) onHands();
    };

    const observer = new ResizeObserver(onResize);
    observer.observe(box);
    observer.observe(body);
    const listening = new AbortController();
    const { signal } = listening;
    box.addEventListener("scroll", onScroll, { passive: true, signal });
    for (const kind of ["wheel", "touchmove", "pointerdown", "keydown"]) {
      box.addEventListener(kind, onHands, { passive: true, signal });
    }
    body.addEventListener("click", onClick, { capture: true, signal });
    onResize();
    return () => {
      observer.disconnect();
      listening.abort();
    };
  }, []);

  const toEnd = useCallback(() => {
    const box = view.current;
    if (!box) return;
    following.current = true;
    setAway(false);
    // At once: a glide would run against the text that is being added meanwhile, and stop short of the end.
    box.scrollTop = box.scrollHeight;
  }, []);

  const toAsk = useCallback((memberId: string) => {
    const card = content.current?.querySelector<HTMLElement>(`[data-open-ask="${CSS.escape(memberId)}"]`);
    if (!card) return false;
    following.current = false;
    card.scrollIntoView({ block: "center" });
    lookAgain.current();
    card.focus({ preventScroll: true });
    return true;
  }, []);

  const toPiece = useCallback((name: string, words: string) => {
    const box = view.current;
    const piece = content.current?.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(name)}"]`);
    if (!box || !piece) return false;
    following.current = false;
    const places = placesOf(piece, words);
    const { top, height } = box.getBoundingClientRect();
    // An answer may be several screens long. Then its middle means nothing, and the found words are what is wanted.
    const whole = piece.getBoundingClientRect();
    const wanted = whole.height > height * 0.8 && places[0] ? places[0].getBoundingClientRect() : whole;
    const above = wanted.height > height * 0.8 ? height * 0.2 : (height - wanted.height) / 2;
    box.scrollTop += wanted.top - top - above;
    // What was in sight before has nothing to do with this place, so it must not be held on to.
    lookAgain.current();
    markForMoment(piece, places);
    // Whoever listens hears it, and the keys that scroll work at once.
    piece.tabIndex = -1;
    piece.focus({ preventScroll: true });
    return true;
  }, []);

  return { view, content, away, isAtEnd, hiddenAsks, toEnd, toAsk, toPiece };
}
