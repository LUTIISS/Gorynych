import { Ellipsis, type LucideIcon } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  run(): void;
  danger?: boolean;
}

/** Groups of actions, with a line between them. */
export type MenuGroups = MenuAction[][];

export const menuPanel = cn(
  "max-h-(--radix-popper-available-height) max-w-(--radix-popper-available-width) overflow-x-hidden overflow-y-auto",
  "overscroll-contain rounded-lg border p-1 text-small shadow-soft shade-below data-[state=open]:animate-pop-in",
);

export const menuItem = cn(
  "flex min-h-control cursor-default items-center gap-2.5 rounded-md px-2.5 outline-none select-none",
  "data-highlighted:bg-hover [&_svg]:size-4 [&_svg]:shrink-0",
);

export const menuLine = "mx-1.5 my-1 h-px bg-border";

/** The same actions behind a button and behind a right click, so that nobody has to know both ways. */
type Kind = typeof DropdownMenu | typeof ContextMenu;

function Items({ kind: Menu, groups }: { kind: Kind; groups: MenuGroups }) {
  return groups
    .filter((group) => group.length > 0)
    .map((group, place) => (
      <Menu.Group key={group[0]!.label}>
        {place > 0 ? <Menu.Separator className={menuLine} /> : null}
        {group.map(({ label, icon: Icon, run, danger }) => (
          <Menu.Item key={label} onSelect={run} className={cn(menuItem, danger && "text-danger")}>
            <Icon className={danger ? undefined : "text-muted-foreground"} />
            {label}
          </Menu.Item>
        ))}
      </Menu.Group>
    ));
}

interface MoreButtonProps {
  label: string;
  groups: MenuGroups;
  className?: string;
}

/** Three dots. */
export function MoreButton({ label, groups, className }: MoreButtonProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} title={label} className={cn("[&_svg]:size-4", className)}>
          <Ellipsis />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={keepOff(8)}
          className={cn(menuPanel, "min-w-56")}
        >
          <Items kind={DropdownMenu} groups={groups} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What is inside answers a right click, and a long press on a touch screen. */
export function WithContextMenu({ groups, children }: { groups: MenuGroups; children: ReactNode }) {
  // Without anything to do there is no menu, rather than an empty one.
  if (groups.length === 0) return children;
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content collisionPadding={keepOff(8)} className={cn(menuPanel, "min-w-56")}>
          <Items kind={ContextMenu} groups={groups} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
