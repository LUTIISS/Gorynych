import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { Mark } from "@/overview/row";

interface WideRowProps {
  mark: ReactNode;
  title: ReactNode;
  /** Beside the title: a sign, a word about it. */
  beside?: ReactNode;
  time?: { at: string; words: string };
  /** The first thing to do with it, always in sight. The menu has it as well. */
  tool?: { label: string; about: string; icon: LucideIcon; run(): void };
  menu: { label: string; groups: MenuGroups };
  children?: ReactNode;
}

/** A line of a list on the page of a project, where there is room for more than two lines of words. */
export function WideRow({ mark, title, beside, time, tool, menu, children }: WideRowProps) {
  return (
    <WithContextMenu groups={menu.groups}>
      <li className="-mx-2 flex min-w-0 gap-2 rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-hover data-[state=open]:bg-hover has-[button[data-state=open]]:bg-hover">
        <Mark>{mark}</Mark>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-2 text-small">
            <span className="min-w-0 font-medium wrap-anywhere">{title}</span>
            {beside}
          </p>
          {children}
        </div>
        {time ? (
          <time dateTime={time.at} className="shrink-0 text-label text-muted-foreground tabular-nums">
            {time.words}
          </time>
        ) : null}
        {/* As high as a button is, and yet on one line with the title */}
        <span className="-my-2 -me-1 flex shrink-0 self-start pointer-coarse:-my-3">
          {tool ? (
            // On a phone the words need the room, and the menu has the same.
            <Tip label={tool.label}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${tool.label}: ${tool.about}`}
                onClick={tool.run}
                className="size-7 max-sm:hidden pointer-coarse:size-control [&_svg]:size-4"
              >
                <tool.icon />
              </Button>
            </Tip>
          ) : null}
          <MoreButton {...menu} className="size-7 pointer-coarse:size-control" />
        </span>
      </li>
    </WithContextMenu>
  );
}
