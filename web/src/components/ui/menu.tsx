import { Ellipsis, type LucideIcon } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import { type ReactNode, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  run(): void;
  danger?: boolean;
  /** It opens a field right here. The menu must not give the focus back to its button then. */
  takesFocus?: boolean;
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

interface ItemsProps {
  kind: Kind;
  groups: MenuGroups;
  onSelect(action: MenuAction): void;
}

/** What is chosen, and where the focus goes after it. */
function useChoice() {
  const isTaken = useRef(false);
  return {
    choose(action: MenuAction) {
      isTaken.current = action.takesFocus === true;
      // Until the menu is gone it holds the focus fast.
      if (isTaken.current) setTimeout(action.run);
      else action.run();
    },
    leaveFocus(event: Event) {
      if (isTaken.current) event.preventDefault();
      isTaken.current = false;
    },
  };
}

function Items({ kind: Menu, groups, onSelect }: ItemsProps) {
  return groups
    .filter((group) => group.length > 0)
    .map((group, place) => (
      <Menu.Group key={group[0]!.label}>
        {place > 0 ? <Menu.Separator className={menuLine} /> : null}
        {group.map((action) => (
          <Menu.Item
            key={action.label}
            onSelect={() => onSelect(action)}
            className={cn(menuItem, action.danger && "text-danger")}
          >
            <action.icon className={action.danger ? undefined : "text-muted-foreground"} />
            {action.label}
          </Menu.Item>
        ))}
      </Menu.Group>
    ));
}

interface MoreButtonProps {
  label: string;
  groups: MenuGroups;
  /** In a list that the arrows lead through, only one of them is reached with Tab. */
  tabIndex?: number;
  className?: string;
}

/** Three dots. */
export function MoreButton({ label, groups, tabIndex, className }: MoreButtonProps) {
  const { choose, leaveFocus } = useChoice();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          title={label}
          tabIndex={tabIndex}
          className={cn("[&_svg]:size-4", className)}
        >
          <Ellipsis />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={keepOff(8)}
          onCloseAutoFocus={leaveFocus}
          className={cn(menuPanel, "min-w-56")}
        >
          <Items kind={DropdownMenu} groups={groups} onSelect={choose} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What is inside answers a right click, and a long press on a touch screen. */
export function WithContextMenu({ groups, children }: { groups: MenuGroups; children: ReactNode }) {
  const { choose, leaveFocus } = useChoice();
  // Without anything to do there is no menu, rather than an empty one.
  if (groups.length === 0) return children;
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          collisionPadding={keepOff(8)}
          onCloseAutoFocus={leaveFocus}
          className={cn(menuPanel, "min-w-56")}
        >
          <Items kind={ContextMenu} groups={groups} onSelect={choose} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
