import { DropdownMenu } from "radix-ui";
import type { Project } from "@/api/types";
import { menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";
import { text } from "@/text";
import { KnownItems } from "./known-items";
import { useContextOf } from "./shelf";

/** Under the title of a chat, after its project: how many folders with context its agents know, and which they are. */
export function KnownButton({ project }: { project: Project }) {
  const known = useContextOf(project).length;
  if (known === 0) return null;
  return (
    <DropdownMenu.Root>
      {", "}
      <DropdownMenu.Trigger className="rounded-sm hover:text-foreground hover:underline data-[state=open]:text-foreground pointer-coarse:-mx-1 pointer-coarse:-my-3.25 pointer-coarse:px-1 pointer-coarse:py-3.25">
        {text.context.count(known)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} collisionPadding={keepOff(8)} className={cn(menuPanel, "w-80")}>
          <KnownItems project={project} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
