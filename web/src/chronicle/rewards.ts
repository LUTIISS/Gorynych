import { useEffect } from "react";
import type { Icon, Palette } from "@/state/look";
import { useData } from "@/state/data";
import { useSetting } from "@/state/settings";
import { text } from "@/text";
import { type DeedId, deedIds } from "./deeds";
import { lookUp, readHow, shelvesOf, useKnown } from "./known";

/** Something to wear: a picture for the app, or a theme. */
export type Thing = { kind: "icon"; name: Icon } | { kind: "palette"; name: Palette };

const icon = (name: Icon): Thing => ({ kind: "icon", name });
const theme = (name: Palette): Thing => ({ kind: "palette", name });

/** What comes with a deed. Whatever was in the wardrobe before that is open to everybody, and stays so. */
export const rewards: Readonly<Record<DeedId, Thing>> = {
  three: icon("choir"),
  head: icon("newhead"),
  check: icon("lens"),
  night: icon("rooster"),
  bun: icon("bun"),
  turnip: icon("turnip"),
  stove: icon("boots"),
  what: icon("unknown"),
  fish: theme("trough"),
  thirty: theme("thirty"),
  iron: theme("smithy"),
  wolf: theme("wolf"),
};

/** Which deed it comes with. Nothing for one that is open to everybody. */
export const deedOf = (kind: Thing["kind"], name: string): DeedId | undefined => deedIds.find((id) => rewards[id].kind === kind && rewards[id].name === name);

export const nameOf = ({ kind, name }: Thing): string => (kind === "icon" ? text.icons.all[name][0] : text.setup.palettes[name]);

interface Rewards {
  /** Until the Mac has read the chronicle nobody knows. */
  isReady: boolean;
  isOpen(id: DeedId): boolean;
  /** How it is come by, as far as the chronicle tells it: with some deeds it only says that they come by themselves. */
  hintOf(id: DeedId): string;
}

/**
 * Whoever does not want to play has everything at once: with a chronicle that lies open, without one, and when it cannot be read. Nobody is to lose a theme by a
 * mistake of ours.
 */
export function useRewards(): Rewards {
  const how = useSetting("chronicle", readHow);
  const isLoaded = useData(({ ready }) => ready);
  const known = useKnown();
  const isPlaying = how === "on";
  useEffect(() => {
    if (isLoaded && isPlaying) void lookUp();
  }, [isLoaded, isPlaying]);
  const { done, baking, riddle } = shelvesOf(known);
  const isEverything = !isPlaying || (known.problem !== undefined && known.done === undefined);
  const words = text.chronicle;
  return {
    isReady: isLoaded && (isEverything || known.done !== undefined),
    isOpen: (id) => isEverything || done.some((deed) => deed.id === id),
    hintOf: (id) => {
      const counted = baking.find((one) => one.id === id);
      if (counted) return words.commits(counted.have, counted.of);
      return id === riddle ? words.deeds[id].hint : text.wardrobe.byItself;
    },
  };
}
