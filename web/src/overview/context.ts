import type { LucideIcon } from "lucide-react";
import { createContext, use } from "react";
import type { Project } from "@/api/types";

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

export function usePlace(): Place {
  const place = use(PlaceContext);
  if (!place) throw new Error("usePlace needs an overview around it");
  return place;
}
