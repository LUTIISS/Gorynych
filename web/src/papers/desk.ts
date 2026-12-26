import type { Paper, PaperKind } from "@/api/types";
import { BESIDE } from "@/lib/hooks";
import { takesAlong } from "@/state/luggage";
import { createStore, useStore } from "@/state/store";
import { projectIn } from "./whose";

/** What is at the upper edge of where somebody reads: a page, and how far down in it, from 0 to 1. */
export interface Place {
  page: number;
  part: number;
  /** The page that was pressed or leafed to, when several are in sight. */
  chosen?: number;
  /** A text has no pages. How far down it was read, in pixels. */
  top?: number;
}

export interface OpenPaper {
  path: string;
  name: string;
  kind: PaperKind;
  place?: Place;
  /** The line that was meant. A new object is a new wish, even for the same line. */
  goal?: { line: number };
  by?: string;
  /** Through whom it is asked for (whose.ts), when it is not the chat that it lies beside. */
  whose?: string;
  /** Opened out of the list of its folder, so the others of it are near (folder-row.ts). */
  fromFolder?: boolean;
}

/** The files that are at hand beside a chat, in the order in which they were opened. */
export interface Desk {
  papers: readonly OpenPaper[];
  /** The path of the one that is seen. */
  active: string;
  /** The overview was wanted in their place. They come back with the next file. */
  folded?: boolean;
}

type Desks = Readonly<Record<string, Desk>>;

/** Every chat keeps its own. They live as long as the page. */
const desks = createStore<Desks>(takesAlong("papers", (): Desks => desks.get()) ?? {});

/** More than this nobody finds again among the tabs. */
const MOST = 12;

export const useDesk = (chatId: string | undefined): Desk | undefined =>
  useStore(desks, (all) => (chatId === undefined ? undefined : all[chatId]));

const put = (chatId: string, desk: Desk | undefined) => {
  const { [chatId]: _before, ...others } = desks.get();
  desks.set(desk ? { ...others, [chatId]: desk } : others);
};

export type Wanted = Pick<Paper, "path" | "name" | "kind" | "line"> & {
  page?: number;
  /** The member of the chat that has made it, or has named it where it was pressed. */
  by?: string;
  whose?: string;
  fromFolder?: boolean;
};

/** The files that lie beside no chat: whoever goes through the folder of a project has not opened one. */
const alone = createStore<string | undefined>(undefined);
export const useAlone = () => useStore(alone, (value) => value);

/** In front of the others. One that is open already stays where it was read, unless another place is wanted. */
export function lay(chatId: string, { path, name, kind, line, page, by, whose, fromFolder }: Wanted) {
  const { papers } = desks.get()[chatId] ?? { papers: [] };
  const known = papers.find((paper) => paper.path === path);
  const paper: OpenPaper = {
    ...(known ?? { path, name, kind }),
    whose: whose === chatId ? undefined : whose,
    ...(by !== undefined && { by }),
    ...(fromFolder && { fromFolder }),
    ...(page !== undefined && { place: { page, part: 0, chosen: page } }),
    ...(line !== undefined && { goal: { line }, place: undefined }),
  };
  const next = known ? papers.map((one) => (one === known ? paper : one)) : [...papers, paper].slice(-MOST);
  put(chatId, { papers: next, active: path });
  if (projectIn(chatId) !== undefined) alone.set(chatId);
}

/**
 * In the place of the one that is seen: whoever leafs through a folder does not leave thirty files behind. One that was at hand already comes
 * here, and stays as it was read.
 */
export function leafTo(chatId: string, { path, name, kind, whose, fromFolder }: Wanted) {
  const desk = desks.get()[chatId];
  if (!desk) return;
  const { papers, active } = desk;
  const next = papers.find((paper) => paper.path === path) ?? { path, name, kind, whose: whose === chatId ? undefined : whose, fromFolder };
  const others = papers.filter((paper) => paper.path !== path);
  put(chatId, { papers: others.map((paper) => (paper.path === active ? next : paper)), active: path });
}

export function choose(chatId: string, path: string) {
  const desk = desks.get()[chatId];
  if (desk) put(chatId, { papers: desk.papers, active: path });
}

export function fold(chatId: string) {
  const desk = desks.get()[chatId];
  if (desk) put(chatId, { ...desk, folded: true });
}

/** The one beside it is seen next. With the last one the place is empty. */
export function putAway(chatId: string, path: string) {
  const desk = desks.get()[chatId];
  if (!desk) return;
  const at = desk.papers.findIndex((paper) => paper.path === path);
  const papers = desk.papers.filter((paper) => paper.path !== path);
  const beside = papers[Math.min(at, papers.length - 1)];
  put(chatId, beside && { papers, active: desk.active === path ? beside.path : desk.active });
}

export const clear = (chatId: string) => put(chatId, undefined);

/** Where the person reads, so that a file opens there again when they come back to it. */
export function keepPlace(chatId: string, path: string, place: Place) {
  const desk = desks.get()[chatId];
  if (!desk) return;
  put(chatId, { ...desk, papers: desk.papers.map((paper) => (paper.path === path ? { ...paper, place } : paper)) });
}

/** Whether it stands beside the chat at this moment, and in front. */
export function isInFront(chatId: string, path: string): boolean {
  const desk = desks.get()[chatId];
  return desk?.active === path && !desk.folded && matchMedia(BESIDE).matches;
}

export const paperAt = (chatId: string, path: string): OpenPaper | undefined =>
  desks.get()[chatId]?.papers.find((paper) => paper.path === path);
