import { Folder as Plain, FolderGit2, HardDrive } from "lucide-react";
import { Marked } from "@/components/marked";
import { cn } from "@/lib/cn";
import { marksOf } from "@/lib/words";
import { text } from "@/text";
import { isDrive } from "./paths";
import type { Folder } from "./rows";

export function FolderIcon({ folder: { path, git }, className }: { folder: Folder; className?: string }) {
  const Icon = isDrive(path) ? HardDrive : git ? FolderGit2 : Plain;
  return (
    <Icon aria-hidden="true" className={cn("size-4.5 shrink-0", git ? "text-foreground" : "text-muted-foreground", className)} />
  );
}

/** A folder with git is most likely a project, so its name is a little stronger. Where there is no word for it, it is said. */
export function FolderName({ folder: { name, git }, words = "", silent }: { folder: Folder; words?: string; silent?: boolean }) {
  return (
    <span className={cn("min-w-0 truncate", git && "font-medium")} title={name}>
      <Marked text={name} marks={marksOf(name, words)} />
      {git && !silent ? <span className="sr-only">{text.folders.git}</span> : null}
    </span>
  );
}

/** The row of a folder in the columns and in the tree. A finger needs a higher one. */
export const row = cn(
  "flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 text-small select-none pointer-coarse:min-h-11 pointer-coarse:text-body",
  "focus-visible:-outline-offset-2",
);
