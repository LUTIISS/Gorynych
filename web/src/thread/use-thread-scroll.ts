import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { aheadOf, answersIn, layAnew, layAsSeen, layAsWritten, layBy, leads, measureAll, noteSeen, UNDER } from "@/thread/along";
import { markFound, placesOf } from "@/thread/find-words";
import { BY_HAND, createFollower, NEAR, type Sight } from "@/thread/follow";
import { watchHands } from "@/thread/hands";
import { type Line, lineAgain, lineIn } from "@/thread/lines";
import { isSelectedIn } from "@/thread/selected";
import { type Turn, watchTurns } from "@/thread/stray-keys";

/** This far from the end the way back deserves a button. */
const FAR = 96;
/** What floats over the room below the last answer (`pb-16` in thread-view.tsx) does not touch the answer until here. */
const VERY_END = 12;
/** What changes this soon after a press has been changed by it. */
const BY_PRESS = 700;
/** Over an answer that is read from its beginning there is so much of what stands before it. */
const ABOVE = 16;
/** A page further so much of the last one is still in sight, with the names of the answers over it. */
const OVERLAP = 96;
/** So long a page is on its way. A second press on the key goes on from where the first one leads to. */
const GLIDES = 500;

interface Options {
  /** The end of the chat is drawn. Without it there is nothing to follow, however far down the person goes. */
  complete: boolean;
  /** Begins at the end. Otherwise whoever uses this goes to a place of its own. */
  fromEnd: boolean;
  /** Another version of the chat is on the screen, and nothing is written there. */
  isOther: boolean;
  /** Members with an open ask, also when the ask is not drawn. */
  asking: string[];
  /** A key has asked for the end, which may not be drawn. */
  onEnd(): void;
  /** The end is in sight, or nearly: what stands there has been seen. */
  onNear(): void;
  /** The chat is taken from the page. `at`: the piece at the upper edge, for whoever was reading above. */
  onGone(at: Anchor | undefined): void;
}

interface ThreadScroll {
  view: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  /** Empty, right under the content in the view. */
  below: RefObject<HTMLDivElement | null>;
  /** The person has gone up and new text comes out of sight. */
  away: boolean;
  /** The chat goes with its end at this moment. Not so while something is unfolded there, which may push out of sight what comes next. */
  follows: boolean;
  /** Something was written there since. */
  hasGrown: boolean;
  /** Nothing is left below, not even a line. */
  isAtEnd: boolean;
  /** Members whose open ask is out of sight or not drawn. */
  hiddenAsks: string[];
  toEnd(): void;
  /** All of these return false when there is no such thing on the page. */
  toAsk(askId: string): boolean;
  /**
   * Puts a piece in the middle, or the found words when the piece is taller than the view, and marks it. The focus goes there too,
   * unless it `stays` where the next words are typed.
   */
  toPiece(name: string, words: string, stays?: boolean): boolean;
  /** Puts a piece where it was once. */
  toPlace(name: string, was: Pick<Anchor, "top" | "height">): boolean;
}

export interface Anchor {
  name: string;
  /** From the top of the view, where it lies. An answer that goes along with a longer one is seen somewhere else (along.ts). */
  top: number;
  height: number;
}

const sightOf = ({ scrollTop, scrollHeight, clientHeight }: HTMLElement): Sight => ({
  top: scrollTop,
  end: scrollHeight - clientHeight,
  height: clientHeight,
});

/** Puts a piece, or something in it, into the middle of the view. Of what is taller than the view the beginning is wanted. */
function bring(box: HTMLElement, piece: Element, wanted: DOMRect) {
  const { top, height } = box.getBoundingClientRect();
  const above = wanted.height > height * 0.8 ? height * 0.2 : (height - wanted.height) / 2;
  box.scrollTop += wanted.top - aheadOf(piece) - top - above;
}

/**
 * Keeps the reading place. The chat goes with its end, and when it does is told by follow.ts. Anywhere else what the person sees
 * stays where it is, whatever grows above it: older messages, or the answer of a member that is still busy with an earlier one.
 *
 * Pieces are marked with `data-anchor`, open asks with `data-open-ask`.
 */
export function useThreadScroll(options: Options): ThreadScroll {
  const view = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  /**
   * Where a chat ends, the arrows under its last answer may have been pressed higher than the end lets them stand: an answer of three
   * words has nothing under it but the empty view. So there is room under the longer one for as long as it is in sight.
   */
  const giveRoom = useCallback((pixels: number) => {
    if (below.current) below.current.style.height = `${pixels}px`;
  }, []);
  // Read by what runs between renders.
  const now = useRef(options);
  const [follower] = useState(() => createFollower(options.fromEnd, () => now.current.complete));
  const [away, setAway] = useState(!options.fromEnd);
  const [follows, setFollows] = useState(options.fromEnd);
  const [hasGrown, setGrown] = useState(false);
  const [isAtEnd, setAtEnd] = useState(options.fromEnd);
  const [hiddenAsks, setHiddenAsks] = useState<string[]>([]);

  /** Puts everything into its place, and looks at where that is. */
  const settleAgain = useRef(() => {});
  const lookAgain = useRef(() => {});
  const asking = options.asking.join();
  useLayoutEffect(() => {
    now.current = options;
  });
  useLayoutEffect(() => settleAgain.current(), [options.complete, asking]);

  useLayoutEffect(() => {
    const box = view.current;
    const body = content.current;
    if (!box || !body) return;
    let last = sightOf(box);
    /** So much of it was the room under the chat. */
    let lastRoom = 0;
    const roomBelow = () => below.current?.offsetHeight ?? 0;
    let lastWidth = box.clientWidth;
    let hadEnd = now.current.complete;
    let anchors: Anchor[] = [];
    /** What begins first in sight. */
    let line: Line | undefined;
    /** Which way the person was scrolling when the answers that stop twice were laid as they are seen. Nothing: they are not. */
    let way: "up" | "down" | undefined;
    /**
     * What was pressed and stays under the hand. The name of a file: it opens beside the chat, and there is less room for the words
     * then. What folds a long text from its end. Or the arrows between two versions, and the one that comes is longer or shorter.
     */
    let pressed: { name: Element; top: number; at: number } | undefined;
    /** When details in the text were opened or folded. */
    let unfolded = Number.NEGATIVE_INFINITY;
    /** A message is a field for the moment, which grows with the words of the person. */
    let wasChanging = false;

    const remember = (isStill: boolean) => {
      const sight = box.getBoundingClientRect();
      const { top: start, bottom: end } = sight;
      anchors = [];
      const holds = (piece: Element) => aheadOf(piece) === 0 && leads(piece);
      const before = isStill ? lineAgain(line, sight) : undefined;
      const its = before?.element.closest("[data-anchor]");
      line = its && holds(its) ? before : undefined;
      for (const piece of body.querySelectorAll<HTMLElement>("[data-anchor]")) {
        const { top, bottom } = piece.getBoundingClientRect();
        if (bottom <= start || top >= end) continue;
        const ahead = aheadOf(piece);
        if (bottom - ahead > start) anchors.push({ name: piece.dataset.anchor!, top: top - ahead - start, height: bottom - top });
        if (!line && holds(piece)) line = lineIn(piece, sight);
      }
    };

    /**
     * How far what the person reads has been moved by something above it. New content may already be in the page when the
     * browser tells about a scroll, so looking at where things are now is not enough. A piece has to be where it was, moved by
     * exactly as much as the person has scrolled since. When the chat has become shorter than that place, it was the browser that
     * has moved, and the person has not scrolled at all.
     *
     * `isAnew`: all lines are broken in other places, so the piece that begins above the view has another height now. The first
     * line that begins in sight stays where it is instead. Where there is none, like in a long piece of code, the same share of
     * the piece is above the view.
     */
    const shiftOf = (isAnew = false) => {
      const { top: at, end } = sightOf(box);
      const scrolled = last.top > end ? 0 : at - last.top;
      const { top: edge } = box.getBoundingClientRect();
      if (isAnew && line?.element.isConnected) return line.element.getBoundingClientRect().top - edge - (line.top - scrolled);
      for (const { name, top, height } of anchors) {
        // Several are remembered, because one may go: actions that follow each other become one line.
        const piece = body.querySelector(`[data-anchor="${name}"]`);
        if (!piece) continue;
        const now = piece.getBoundingClientRect();
        const was = isAnew && top < 0 ? (top * now.height) / height : top;
        return now.top - aheadOf(piece) - edge - (was - scrolled);
      }
      return 0;
    };

    const moveBy = (shift: number) => {
      if (Math.abs(shift) >= 1) box.scrollTop += shift;
    };
    const moveToEnd = () => {
      giveRoom(0);
      box.scrollTop = box.scrollHeight;
    };

    /** `isStill`: nobody has scrolled since the last time. */
    const look = (isStill = false) => {
      noteSeen(body, box.getBoundingClientRect(), follower.goes(), isStill);
      if (follower.goes()) way = undefined;
      last = sightOf(box);
      // Out of sight nobody misses the room under the chat.
      lastRoom = roomBelow();
      if (lastRoom > 0 && last.end - last.top >= lastRoom) {
        giveRoom(0);
        [last, lastRoom] = [sightOf(box), 0];
      }
      lastWidth = box.clientWidth;
      follower.looked(last);
      remember(isStill);
      const { complete, asking } = now.current;
      hadEnd = complete;
      const left = last.end - last.top;
      const isAway = !follower.goes() && (left > FAR || !complete);
      setAway(isAway);
      setFollows(follower.goes());
      if (!isAway) setGrown(false);
      if (!isAway) now.current.onNear();
      setAtEnd(complete && left <= VERY_END);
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

    const onScroll = () => {
      // The browser has moved it because it has become shorter at another width, and has not told about that yet.
      if (box.clientWidth !== lastWidth) return settle();
      const { top, end } = sightOf(box);
      const isStill = top === last.top;
      const goes = top < last.top ? "up" : "down";
      if (!isStill && goes !== way) {
        way = goes;
        layAsSeen(body);
      }
      follower.moved(sightOf(box), performance.now());
      if (!follower.goes()) moveBy(shiftOf());
      // The browser has taken it away from the end, or more was written, and nobody may come by to measure it.
      else if (top <= last.top && end - top > 1) moveToEnd();
      look(isStill);
    };

    /** The words that somebody has just pressed stay under their hand, however the others around them are laid out now. */
    const holdPressed = (): boolean => {
      if (!pressed?.name.isConnected || performance.now() - pressed.at > BY_PRESS) return false;
      const { name, top } = pressed;
      const place = () => name.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (follower.goes()) {
        moveToEnd();
        if (place() >= 0) return true;
        follower.rest(() => name.isConnected, performance.now());
      }
      // One that goes along is not moved by the scroll alone, and the longer one beside it has its own place.
      const answer = name.closest<HTMLElement>("[data-goes]");
      if (answer && aheadOf(answer) > 0) {
        layBy(answer, top - place());
        return true;
      }
      box.scrollTop += place() - top;
      const missing = place() - top;
      if (missing >= 1 && name.matches("[data-ways]")) {
        giveRoom(missing);
        box.scrollTop += missing;
      }
      return true;
    };

    // Runs after the layout and before the paint, so the correction is never seen. `isAsked`: somebody asks, or does not any more.
    // Whether that is in sight can only be told once it stands where it will be seen.
    const settle = (isAsked = false) => {
      // At another width everything is as long as it never was before. That is no news. An answer that still lies as low as it did
      // could make its row longer than the longest one, so all of them begin where they were written.
      const isAnew = box.clientWidth !== lastWidth;
      if (isAnew) layAsWritten(body);
      // What is held now says anew how much it needs.
      if (pressed && performance.now() - pressed.at <= BY_PRESS) giveRoom(0);
      const { end, height } = sightOf(box);
      if (isAsked || height !== last.height) measureAll(answersIn(body), height);
      const shift = shiftOf(isAnew);
      const longer = end - roomBelow() + height - (last.end - lastRoom) - last.height - shift;
      const isChanging = body.querySelector("[data-changing]") !== null;
      // Nor is what has been there all the time and is only drawn now, what the person has unfolded, or what they write themselves.
      const isOld = isAnew || !hadEnd || isChanging || wasChanging || performance.now() - unfolded < BY_PRESS;
      wasChanging = isChanging;
      const written = isOld ? 0 : longer;
      follower.settled(written, performance.now());
      if (!follower.goes()) {
        moveBy(shift);
        if (isAnew) layAnew(body, box.getBoundingClientRect());
      }
      if (!holdPressed() && follower.goes()) moveToEnd();
      // All of it is in sight, or it has become so much shorter that its end is.
      if (end <= 1 || (!isAnew && longer < -1 && box.scrollTop >= end - 1)) follower.go();
      if (written > 1) setGrown(true);
      look(true);
    };
    settleAgain.current = () => settle(true);
    lookAgain.current = () => {
      way = undefined;
      look();
    };

    /** To the first word of an answer: from its end (`AnswerActs`), or from another one (`OtherAnswers`). */
    const toBeginning = (answer: HTMLElement) => {
      // One that goes along has its beginning close by, and the longer one beside it stays nearly where it is read.
      const isClose = aheadOf(answer) > 0;
      if (isClose) layAsSeen(body);
      else layAsWritten(body);
      way = undefined;
      box.scrollTop += answer.getBoundingClientRect().top - box.getBoundingClientRect().top - (isClose ? UNDER : ABOVE);
      follower.led(sightOf(box), () => answer.isConnected, performance.now());
      look();
      // The button is out of sight now. Whoever listens hears whose answer it is, and the keys that scroll work at once.
      answer.tabIndex = -1;
      answer.focus({ preventScroll: true });
    };

    const onClick = ({ target }: MouseEvent) => {
      if (!(target instanceof Element)) return;
      const long = target.closest("[data-to-beginning]")?.closest<HTMLElement>("[data-answer]");
      if (long) return toBeginning(long);
      const other = target.closest<HTMLElement>("[data-to-answer]");
      const wanted = other?.closest(".lanes")?.querySelector<HTMLElement>(`[data-answer="${CSS.escape(other.dataset.toAnswer!)}"]`);
      if (wanted) return toBeginning(wanted);
      const at = performance.now();
      // Opening the details of something at the end must not push it out of sight. A menu says in the same way that it is open,
      // but nothing in the text does.
      const line = target.closest("[aria-expanded]:not([aria-haspopup])");
      if (line) {
        unfolded = at;
        follower.rest(() => line.isConnected && line.getAttribute("aria-expanded") === "true", at);
        // Told now: words may come before anything is measured again.
        setFollows(follower.goes());
      }
      const arrows = target.closest("[data-ways]");
      if (arrows) {
        unfolded = at;
        // It takes a moment to come. Whoever is back in the one that counts goes with its end again.
        follower.rest(() => now.current.isOther || performance.now() - at < BY_PRESS, at);
      }
      const name = target.closest(".paper-name, [data-holds]") ?? arrows;
      const sight = box.getBoundingClientRect();
      // What is opened at the end of the chat is read from now on, and the end does not count for the moment.
      noteSeen(body, sight, follower.goes());
      // In a short answer that goes along the name stays in sight by itself.
      const isHeld = name && (aheadOf(name) === 0 || name.closest("[data-goes]"));
      // Pressed again before everything stands: the hand is where it was.
      const before = pressed && pressed.name === name && at - pressed.at < BY_PRESS ? pressed.top : undefined;
      pressed = isHeld ? { name, at, top: before ?? name.getBoundingClientRect().top - sight.top } : undefined;
    };

    let stillness: ReturnType<typeof setTimeout> | undefined;
    const pull = (way: "up" | "down") => {
      // Whoever scrolls goes on from there.
      pressed = undefined;
      follower.pull(way, performance.now());
      // The last words may have come while the hand was moving, and nothing after them.
      clearTimeout(stillness);
      stillness = setTimeout(settle, BY_HAND);
    };

    let aim = { top: 0, at: Number.NEGATIVE_INFINITY };
    const onTurn = (turn: Turn) => {
      if (turn === "end") {
        // At once, so nothing is on its way any more.
        aim.at = Number.NEGATIVE_INFINITY;
        return now.current.onEnd();
      }
      pull(turn === "down" ? "down" : "up");
      const { top, end, height } = sightOf(box);
      const from = performance.now() - aim.at < GLIDES ? aim.top : top;
      const by = height - OVERLAP;
      const to = { up: from - by, down: from + by, start: 0 }[turn];
      aim = { top: Math.max(0, Math.min(end, to)), at: performance.now() };
      box.scrollTo({ top: aim.top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };

    // Whoever has selected something wants to copy it, and it must not run away before that.
    const onSelect = () => {
      const isSelected = () => isSelectedIn(body);
      if (isSelected()) follower.rest(isSelected, performance.now());
    };

    const onLeave = () => follower.leaves();
    // While a window is covered nothing is measured, and nobody knows what the browser tells first when it is seen again.
    const onReturn = () => {
      settle();
      follower.comesBack(performance.now());
    };
    const onSeen = () => {
      if (document.hidden) onLeave();
      else if (document.hasFocus()) onReturn();
      else settle();
    };

    const observer = new ResizeObserver(() => settle());
    observer.observe(box);
    observer.observe(body);
    const listening = new AbortController();
    const { signal } = listening;
    watchHands(box, signal, { pull, touch: () => follower.touch(performance.now()) });
    watchTurns(box, signal, onTurn);
    box.addEventListener("scroll", onScroll, { passive: true, signal });
    body.addEventListener("click", onClick, { capture: true, signal });
    document.addEventListener("selectionchange", onSelect, { signal });
    window.addEventListener("blur", onLeave, { signal });
    window.addEventListener("focus", onReturn, { signal });
    document.addEventListener("visibilitychange", onSeen, { signal });
    settle();
    return () => {
      clearTimeout(stillness);
      observer.disconnect();
      listening.abort();
      // The first one that begins in sight, or the one that fills all of it.
      const first = anchors.find(({ top }) => top >= 0) ?? anchors[0];
      now.current.onGone(follower.readsAbove() ? first : undefined);
    };
  }, []);

  const toEnd = useCallback(() => {
    const box = view.current;
    if (!box) return;
    follower.go();
    giveRoom(0);
    // At once: a glide would run against the text that is being added meanwhile, and stop short of the end.
    box.scrollTop = box.scrollHeight;
    lookAgain.current();
  }, []);

  const toAsk = useCallback((askId: string) => {
    const box = view.current;
    const card = content.current?.querySelector<HTMLElement>(`[data-ask="${CSS.escape(askId)}"]`);
    if (!box || !card) return false;
    layAsWritten(box);
    bring(box, card, card.getBoundingClientRect());
    // The card is gone once somebody has answered.
    follower.led(sightOf(box), () => card.isConnected, performance.now());
    lookAgain.current();
    card.focus({ preventScroll: true });
    return true;
  }, []);

  const toPiece = useCallback((name: string, words: string, stays = false) => {
    const box = view.current;
    const piece = content.current?.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(name)}"]`);
    if (!box || !piece) return false;
    layAsWritten(box);
    const places = placesOf(piece, words);
    // An answer may be several screens long. Then its middle means nothing, and the found words are what is wanted.
    const whole = piece.getBoundingClientRect();
    bring(box, piece, whole.height > box.clientHeight * 0.8 && places[0] ? places[0].getBoundingClientRect() : whole);
    follower.led(sightOf(box), () => piece.isConnected, performance.now());
    // What was in sight before has nothing to do with this place, so it must not be held on to.
    lookAgain.current();
    markFound(piece, places, stays);
    if (stays) return true;
    // Whoever listens hears it, and the keys that scroll work at once.
    piece.tabIndex = -1;
    piece.focus({ preventScroll: true });
    return true;
  }, []);

  const toPlace = useCallback((name: string, { top, height }: Pick<Anchor, "top" | "height">) => {
    const box = view.current;
    const piece = content.current?.querySelector(`[data-anchor="${CSS.escape(name)}"]`);
    if (!box || !piece) return false;
    layAsWritten(box);
    const place = piece.getBoundingClientRect();
    // What had gone by at the upper edge has another height at another width.
    const wanted = top < 0 && height > 0 ? (top * place.height) / height : top;
    box.scrollTop += place.top - aheadOf(piece) - box.getBoundingClientRect().top - wanted;
    follower.led(sightOf(box), () => piece.isConnected, performance.now());
    lookAgain.current();
    return true;
  }, []);

  return { view, content, below, away, follows, hasGrown, isAtEnd, hiddenAsks, toEnd, toAsk, toPiece, toPlace };
}
