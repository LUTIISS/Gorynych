import type { LucideIcon } from "lucide-react";
import { createContext, use } from "react";
import type { Project } from "@/api/types";
import type { Lines } from "@/overview/sheets";

/** What happens to words that are taken from the overview: it depends on where the overview lies. */
export interface Say {
  label: string;
  icon: LucideIcon;
  run(words: string): void;
}

interface Place {
  project: Project;
  /** Missing where there is nobody to say anything to, as beside a chat in the trash. */
  say: Say | undefined;
}

export const PlaceContext = createContext<Place | null>(null);

/** The overview whose lines one works with. */
interface SheetPlace {
  lines: Lines;
  say: Say | undefined;
  /** Shows the message that a line has come from. Only in the overview of a chat. */
  goTo?(seq: number): void;
}

export const SheetContext = createContext<SheetPlace | null>(null);

export function useSheet(): SheetPlace {
  const sheet = use(SheetContext);
  if (!sheet) throw new Error("useSheet needs an overview around it");
  return sheet;
}

export function usePlace(): Place {
  const place = use(PlaceContext);
  if (!place) throw new Error("usePlace needs an overview around it");
  return place;
}
