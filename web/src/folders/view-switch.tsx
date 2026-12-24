import { Columns3, List as ListIcon, ListTree } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { cn } from "@/lib/cn";
import { text } from "@/text";

export const views = ["columns", "tree", "list"] as const;
export type View = (typeof views)[number];

const icons = { columns: Columns3, tree: ListTree, list: ListIcon };

/** As in the Finder: the same folders, shown in another way. */
export function ViewSwitch({ view, onChange }: { view: View; onChange(view: View): void }) {
  return (
    <RadioGroup.Root
      value={view}
      onValueChange={(next) => onChange(next as View)}
      aria-label={text.folders.view}
      orientation="horizontal"
      className="flex shrink-0 rounded-lg bg-sunken p-0.5"
    >
      {views.map((one) => {
        const Icon = icons[one];
        return (
          <RadioGroup.Item
            key={one}
            value={one}
            aria-label={text.folders[one]}
            title={text.folders[one]}
            className={cn(
              "flex h-8 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 pointer-coarse:size-11",
              "hover:text-foreground data-[state=checked]:bg-raised data-[state=checked]:text-foreground",
            )}
          >
            <Icon className="size-4.5" />
          </RadioGroup.Item>
        );
      })}
    </RadioGroup.Root>
  );
}
