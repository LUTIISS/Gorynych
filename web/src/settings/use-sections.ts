import { useCallback } from "react";
import { TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { groups, isOwnPage, type SettingsSection } from "@/settings/map";
import { pages } from "@/settings/pages";

/** A phone has no keys to press, and what has no page yet is not offered. */
export function useIsThere(): (section: SettingsSection) => boolean {
  const isPhone = useMedia(TOUCH) && !useMedia(WIDE);
  return useCallback((section) => (section in pages || isOwnPage(section)) && !(isPhone && section === "keys"), [isPhone]);
}

export function useSections() {
  const isThere = useIsThere();
  return groups.map(({ id, sections }) => ({ id, sections: sections.filter(isThere) }));
}
