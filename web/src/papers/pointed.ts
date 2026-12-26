import type { PointerEvent } from "react";
import { createStore } from "@/state/store";
import { isInFront, type Wanted } from "./desk";
import { type Box, isOnTheWay } from "./place-preview";
import { prepare } from "./use-sight";

/** The name of a file that somebody points at, or has pressed Space on. */
export interface Pointed {
  /** Beside this chat it opens. */
  chatId: string;
  paper: Wanted;
  /** The name itself, on the page. */
  name: Element;
  by: "hand" | "keys";
  /** The line of it that the hand is in. */
  line: Box;
  /** Which page is seen in the preview. */
  page: number;
}

export const pointed = createStore<Pointed | null>(null);

/** In milliseconds. The hand has to rest, or a preview would come up on the way across the text. */
const RESTS = 350;
/** Whoever has just seen one goes from name to name. */
const NEXT = 130;
const LEAVES = 180;
/** Until then it is worth asking the Mac already, so that the preview has something to show when it comes. */
const LIKELY = 70;

let opens: ReturnType<typeof setTimeout> | undefined;
let asks: ReturnType<typeof setTimeout> | undefined;
let closes: ReturnType<typeof setTimeout> | undefined;
let likely: Element | undefined;
let closedAt = 0;

const boxOf = ({ left, top, right, bottom }: DOMRect): Box => ({ left, top, right, bottom });

/** A name can go over two lines. */
function lineOf(name: Element, y?: number): Box {
  const lines = [...name.getClientRects()];
  const own = lines.find(({ top, bottom }) => y !== undefined && y >= top - 2 && y <= bottom + 2) ?? lines[0];
  return boxOf(own ?? name.getBoundingClientRect());
}

function show(next: Omit<Pointed, "page">) {
  forget();
  // It is seen beside the words already, and larger.
  if (isInFront(next.chatId, next.paper.path)) return;
  pointed.set({ ...next, page: 1 });
}

function forget() {
  for (const timer of [opens, asks, closes]) clearTimeout(timer);
  opens = asks = closes = likely = undefined;
}

/** The hand moves over a name. */
export function pointAt(event: PointerEvent<Element>, chatId: string, paper: Wanted) {
  const { currentTarget: name, pointerType, buttons, movementX, movementY, clientY } = event;
  // A finger does not point. And when the text moves under a hand that is still, nobody has pointed at anything.
  if (pointerType === "touch" || buttons !== 0 || (movementX === 0 && movementY === 0)) return;
  const now = pointed.get();
  if (now?.name === name || likely === name) return;
  clearTimeout(opens);
  clearTimeout(asks);
  likely = name;
  const wait = now || Date.now() - closedAt < RESTS ? NEXT : RESTS;
  asks = setTimeout(() => void prepare(paper.whose ?? chatId, paper.path), LIKELY);
  opens = setTimeout(() => show({ chatId, paper, name, by: "hand", line: lineOf(name, clientY) }), wait);
}

/** It has gone on before it had rested. */
export function pointAway({ currentTarget }: PointerEvent<Element>) {
  if (likely !== currentTarget) return;
  clearTimeout(opens);
  clearTimeout(asks);
  likely = undefined;
}

/** Space on a name, as in the Finder: once to see it, and once more to be done with it. */
export function showByKeys(name: Element, chatId: string, paper: Wanted) {
  if (pointed.get()?.name === name) return closePreview();
  show({ chatId, paper, name, by: "keys", line: lineOf(name) });
}

export function closePreview() {
  forget();
  if (!pointed.get()) return;
  closedAt = Date.now();
  pointed.set(null);
}

/** Somebody leafs in the preview. */
export function turnTo(page: number) {
  const now = pointed.get();
  if (now) pointed.set({ ...now, page });
}

/** The page that was leafed to in the preview of this very name. The first one is nothing special. */
export function pageInPreview(name: Element, path: string): number | undefined {
  const now = pointed.get();
  return now?.name === name && now.paper.path === path && now.page > 1 ? now.page : undefined;
}

/** Closes when the hand has left both the name and the preview, and is not on its way from one to the other. */
export function watchHand(card: () => Element | null): () => void {
  // Whoever rests at another name by then is shown that one, so what is about to open is let be.
  const goAway = () => {
    closes = undefined;
    closedAt = Date.now();
    pointed.set(null);
  };
  const leave = () => void (closes ??= setTimeout(goAway, LEAVES));
  const onMove = ({ clientX: x, clientY: y }: globalThis.PointerEvent) => {
    const now = pointed.get();
    const box = card()?.getBoundingClientRect();
    if (!now || !box || now.by === "keys") return;
    if (!isOnTheWay({ x, y }, now.line, box)) return leave();
    clearTimeout(closes);
    closes = undefined;
  };
  window.addEventListener("pointermove", onMove);
  document.documentElement.addEventListener("pointerleave", leave);
  return () => {
    window.removeEventListener("pointermove", onMove);
    document.documentElement.removeEventListener("pointerleave", leave);
  };
}
