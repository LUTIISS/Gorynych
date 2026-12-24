import { useRef } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { FolderIcon, FolderName, row } from "./folder-face";
import { underHome } from "./paths";
import { idOfFound, type Search } from "./use-search";
import { useShown } from "./use-shown";

interface FoundListProps {
  search: Search;
  home: string;
  isListed(path: string): boolean;
  onOpen(path: string): void;
}

/** What the search has found, led from its field: the focus stays where the words are typed. */
export function FoundList({ search: { results, words, hit, pick, listId }, home, isListed, onOpen }: FoundListProps) {
  const box = useRef<HTMLDivElement>(null);
  const chosen = hit?.path;
  useShown(box, chosen, results);
  return (
    <div
      ref={box}
      id={listId}
      role="listbox"
      aria-label={text.folders.find}
      // The field must not lose the focus, or the arrows would lead nowhere.
      onMouseDown={(event) => event.preventDefault()}
      className="scroller quiet-scrollbar relative min-h-0 min-w-0 flex-1 p-1.5"
    >
      {results.map((folder, at) => (
        <div
          key={folder.path}
          id={idOfFound(listId, at)}
          role="option"
          aria-selected={folder.path === chosen}
          data-path={folder.path}
          onClick={() => pick(folder.path)}
          onDoubleClick={() => onOpen(folder.path)}
          className={cn(row, "gap-2.5", folder.path === chosen ? "bg-raised" : "hover:bg-hover")}
        >
          <FolderIcon folder={folder} />
          <span className="flex min-w-0 flex-2">
            <FolderName folder={folder} words={words} />
          </span>
          <span className="min-w-0 flex-3 truncate font-mono text-muted-foreground" title={underHome(folder.path, home)}>
            {underHome(folder.path, home)}
          </span>
          {isListed(folder.path) ? <span className="ps-2 whitespace-nowrap text-muted-foreground">{text.folders.already}</span> : null}
        </div>
      ))}
    </div>
  );
}
