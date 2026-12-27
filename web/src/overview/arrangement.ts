import { useMemo } from "react";
import { setSettings, setting, useSetting } from "@/state/settings";

/** In the usual order: what was done, how far the plan is, what is next, what not to forget, and then the things at hand. */
export const allBlocks = ["lately", "plan", "next", "remember", "tasks", "trees", "history", "notes"] as const;
export type BlockId = (typeof allBlocks)[number];

/** Beside a chat the overview speaks of that chat, and one press away of its project and of what runs there. */
export const faces = ["chat", "project", "servers"] as const;
export type Face = (typeof faces)[number];

export const NARROWEST = 320;
export const WIDEST = 440;
export const USUAL_WIDTH = 360;

/** How the person has arranged the overview, the same for every project. */
export interface Arrangement {
  /** Beside the chat, where there is room for it. */
  shown: boolean;
  face: Face;
  width: number;
  /** All of them, also the hidden ones. */
  order: BlockId[];
  hidden: BlockId[];
  folded: BlockId[];
}

const known = (value: unknown): BlockId[] =>
  Array.isArray(value) ? allBlocks.filter((id) => value.includes(id)) : [];

/** Another version of the page may have written it, so nothing in it is taken for granted. */
export function readArrangement(value: unknown): Arrangement {
  const { shown, face, width, order, hidden, folded } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const wanted = Array.isArray(order) ? order.filter((id, place) => order.indexOf(id) === place) : [];
  const own = wanted.filter((id): id is BlockId => allBlocks.includes(id));
  return {
    shown: shown === true,
    face: faces.find((one) => one === face) ?? "chat",
    width: clampWidth(typeof width === "number" ? width : USUAL_WIDTH),
    // One that has come with a newer version stands at the end.
    order: [...own, ...allBlocks.filter((id) => !own.includes(id))],
    hidden: known(hidden),
    folded: known(folded),
  };
}

export const clampWidth = (width: number) => Math.round(Math.min(WIDEST, Math.max(NARROWEST, width)));

/** One block a place up or down, past those that are hidden or not: they all have a place in the menu. */
export function moved(order: BlockId[], id: BlockId, by: 1 | -1): BlockId[] {
  const from = order.indexOf(id);
  const to = from + by;
  if (from === -1 || to < 0 || to >= order.length) return order;
  return order.toSpliced(from, 1).toSpliced(to, 0, id);
}

export const without = (ids: BlockId[], id: BlockId) => ids.filter((other) => other !== id);

const asItIs = (value: unknown) => value;

export function useArrangement(): Arrangement {
  const value = useSetting("overview", asItIs);
  return useMemo(() => readArrangement(value), [value]);
}

export function arrange(change: Partial<Arrangement>) {
  const now = setting("overview", asItIs);
  void setSettings({ overview: { ...(typeof now === "object" ? now : {}), ...change } });
}
