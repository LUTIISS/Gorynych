import { Folder, HardDrive, House } from "lucide-react";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { underHome } from "./paths";
import type { Place } from "./places";

const icons = { home: House, drive: HardDrive, folder: Folder };

interface PlaceBarProps {
  places: Place[];
  home: string;
  /** Where one is. */
  place: string;
  /** At the left of a wide window, otherwise in a row above the folders. */
  side: boolean;
  onGo(path: string): void;
}

/** Shortcuts, so that nobody has to walk from home every time. */
export function PlaceBar({ places, home, place, side, onGo }: PlaceBarProps) {
  return (
    <nav aria-label={text.folders.places} className={cn(side && "scroller quiet-scrollbar w-44 shrink-0 border-e bg-sunken p-1.5")}>
      <ul className={cn(side ? "flex flex-col" : "no-scrollbar fade-aside flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 py-0.5")}>
        {places.map(({ kind, name, path }) => {
          const Icon = icons[kind];
          const isHere = path === place;
          return (
            <li key={path} className={cn(!side && "shrink-0")}>
              <button
                type="button"
                aria-current={isHere ? "true" : undefined}
                title={underHome(path, home)}
                onClick={() => onGo(path)}
                className={cn(
                  "flex items-center gap-2 text-start text-small",
                  side
                    ? "min-h-8 w-full rounded-md px-2 hover:bg-hover focus-visible:-outline-offset-2 pointer-coarse:min-h-11"
                    : "h-control rounded-full border px-3.5",
                  isHere && (side ? "bg-hover font-medium" : "bg-raised"),
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{kind === "home" ? text.folders.home : name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
