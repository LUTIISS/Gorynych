import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

/** Coming back down this close to the end means the person wants to follow again. */
const NEAR = 32;
/** This far from the end the way back deserves a button. */
const FAR = 96;
/** A scroll this soon after a wheel, a finger or a key is the person's. */
const BY_HAND = 700;

interface ThreadScroll {
  view: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  /** The person has gone up and new text comes out of sight. */
  away: boolean;
  /** Members whose open ask is out of sight, the nearest to the beginning first. */
  hiddenAsks: string[];
  toEnd(): void;
  toAsk(memberId: string): void;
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
export function useThreadScroll(): ThreadScroll {
  const view = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);
  const [hiddenAsks, setHiddenAsks] = useState<string[]>([]);

  useLayoutEffect(() => {
    const box = view.current;
    const body = content.current;
    if (!box || !body) return;
    let lastTop = box.scrollTop;
    let lastEnd = 0;
    let hands = Number.NEGATIVE_INFINITY;
    let anchors: Anchor[] = [];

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
     * is not enough. A piece has to be where it was, moved by exactly as much as the person has scrolled since.
     */
    const hold = () => {
      const scrolled = box.scrollTop - lastTop;
      for (const { name, top } of anchors) {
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
      remember();
      setAway(!following.current && left() > FAR);
      const { top, bottom } = box.getBoundingClientRect();
      const hidden = [...body.querySelectorAll<HTMLElement>("[data-open-ask]")].filter((card) => {
        const place = card.getBoundingClientRect();
        return place.bottom < top + NEAR || place.top > bottom - NEAR;
      });
      const members = [...new Set(hidden.map((card) => card.dataset.openAsk!))];
      setHiddenAsks((before) => (before.join() === members.join() ? before : members));
    };

    const onHands = () => {
      hands = performance.now();
    };

    const onScroll = () => {
      const top = box.scrollTop;
      // The browser itself moves up when the content or the view changes and the old position is past the end.
      // So a move up means the person only when nothing else has changed, or when there was a hand in it.
      const byPerson = end() === lastEnd || performance.now() - hands < BY_HAND;
      if (left() <= 1) following.current = true;
      else if (top < lastTop && byPerson) following.current = false;
      else if (top > lastTop && left() < NEAR) following.current = true;
      if (!following.current) hold();
      look();
    };

    // Runs after the layout and before the paint, so the correction is never seen.
    const onResize = () => {
      if (following.current) box.scrollTop = box.scrollHeight;
      else hold();
      if (left() <= 1) following.current = true;
      look();
    };

    // Opening the details of something at the end must not push it out of sight.
    const onClick = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("[aria-expanded]")) following.current = false;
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
    if (!card) return;
    following.current = false;
    card.scrollIntoView({ block: "center" });
    card.focus({ preventScroll: true });
  }, []);

  return { view, content, away, hiddenAsks, toEnd, toAsk };
}
