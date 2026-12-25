import { NotebookText } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { Project } from "@/api/types";
import { menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";
import { text } from "@/text";
import { KnownItems } from "./known-items";
import { useContextOf } from "./shelf";

/**
 * Under the title of a chat, after its project: how many folders with context its agents know, and which they are. On a phone
 * three buttons stand beside it, so there it is a sign and a number, and the name of the project gives way to it.
 */
export function KnownButton({ project }: { project: Project }) {
  const known = useContextOf(project).length;
  if (known === 0) return null;
  return (
    <DropdownMenu.Root>
      <span className="shrink-0 whitespace-pre max-md:hidden">, </span>
      <DropdownMenu.Trigger
        className={cn(
          "flex shrink-0 items-center gap-1 rounded-sm hover:text-foreground hover:underline data-[state=open]:text-foreground",
          "max-md:pointer-fine:ms-2.5 pointer-coarse:-my-3.25 pointer-coarse:min-w-control pointer-coarse:justify-center",
          "pointer-coarse:px-1 pointer-coarse:py-3.25 md:pointer-coarse:-mx-1",
        )}
      >
        <NotebookText aria-hidden="true" className="size-4 md:hidden" />
        <span aria-hidden="true" className="tabular-nums md:hidden">
          {known}
        </span>
        <span className="max-md:sr-only">{text.context.count(known)}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} collisionPadding={keepOff(8)} className={cn(menuPanel, "w-80")}>
          <KnownItems project={project} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
