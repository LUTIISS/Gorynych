import { useCallback } from "react";
import { TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { inApp } from "@/lib/windows";
import type { Place } from "@/settings/find";
import { groups, isOwnPage } from "@/settings/map";
import { pages } from "@/settings/pages";

/** A phone has no keys to press, a browser no desktop, and what has no page yet is not offered. */
export function useIsThere(): (place: Pick<Place, "section" | "app">) => boolean {
  const isPhone = useMedia(TOUCH) && !useMedia(WIDE);
  return useCallback(
    ({ section, app }) => (section in pages || isOwnPage(section)) && !(isPhone && section === "keys") && (!app || inApp()),
    [isPhone],
  );
}

export function useSections() {
  const isThere = useIsThere();
  return groups.map(({ id, sections }) => ({ id, sections: sections.filter((section) => isThere({ section })) }));
}
