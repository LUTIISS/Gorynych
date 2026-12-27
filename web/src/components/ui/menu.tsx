import { Ellipsis, type LucideIcon } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import { type ComponentProps, type ComponentType, createContext, type ReactNode, use, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";

export interface MenuAction {
  label: string;
  icon: ComponentType<{ className?: string }>;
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

/** Beside a finger in the middle of a narrow phone there may be less room than that, on either side. */
const menuWidth = "min-w-[min(--spacing(56),var(--radix-popper-available-width))]";

export const menuItem = cn(
  "flex min-h-control cursor-default items-center gap-2.5 rounded-md px-2.5 outline-none select-none",
  "data-highlighted:bg-hover [&_svg]:size-4 [&_svg]:shrink-0",
);

export const menuLine = "mx-1.5 my-1 h-px shrink-0 bg-border";

/** The same actions behind a button and behind a right click, so that nobody has to know both ways. */
type Kind = typeof DropdownMenu | typeof ContextMenu;

interface ItemsProps {
  kind: Kind;
  /** A word before the actions, when it is not clear what they are about. */
  about?: string;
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

function Items({ kind: Menu, about, groups, onSelect }: ItemsProps) {
  const actions = groups
    .filter((group) => group.length > 0)
    .map((group, place) => (
      <Menu.Group key={group[0]!.label} aria-label={place === 0 ? about : undefined}>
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
  return (
    <>
      {about ? (
        <Menu.Label aria-hidden="true" className="max-w-popup px-2.5 pt-1.5 pb-1 text-muted-foreground">
          {about}
        </Menu.Label>
      ) : null}
      {actions}
    </>
  );
}

const ChooseContext = createContext<((action: MenuAction) => void) | null>(null);

/** In a `MoreButton`: the actions of a menu that are found out only while it is open. */
export function MenuItems({ groups }: { groups: MenuGroups }) {
  const choose = use(ChooseContext);
  if (!choose) throw new Error("MenuItems need a menu around them");
  return <Items kind={DropdownMenu} groups={groups} onSelect={choose} />;
}

interface MoreButtonProps {
  label: string;
  /** On pointing, when there is more to say than the name. */
  tip?: string;
  /** Instead of the three dots. */
  icon?: LucideIcon;
  /** Which of its sides stands over the same side of the button. */
  align?: "start" | "end";
  about?: string;
  groups?: MenuGroups;
  /** Instead of `groups`, with `MenuItems` in it. A long chat has hundreds of menus, and nobody asks what is in them until one is opened. */
  children?: ReactNode;
  /** In a list that the arrows lead through, only one of them is reached with Tab. */
  tabIndex?: number;
  /** For whoever shows the button only for a while. */
  onOpenChange?(open: boolean): void;
  variant?: ComponentProps<typeof Button>["variant"];
  className?: string;
}

/** Three dots. */
export function MoreButton({
  label,
  tip,
  icon: Icon = Ellipsis,
  align = "end",
  about,
  groups = [],
  children,
  tabIndex,
  onOpenChange,
  variant = "ghost",
  className,
}: MoreButtonProps) {
  const { choose, leaveFocus } = useChoice();
  const trigger = (
    <DropdownMenu.Trigger asChild>
      <Button
        variant={variant}
        size="icon"
        aria-label={label}
        title={tip ? undefined : label}
        tabIndex={tabIndex}
        className={cn("[&_svg]:size-4", className)}
      >
        <Icon />
      </Button>
    </DropdownMenu.Trigger>
  );
  return (
    <DropdownMenu.Root onOpenChange={onOpenChange}>
      {tip ? (
        <Tip label={tip} side="top">
          {trigger}
        </Tip>
      ) : (
        trigger
      )}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={keepOff(8)}
          // Also when what it belongs to has been scrolled out of sight by half.
          sticky="always"
          onCloseAutoFocus={leaveFocus}
          className={cn(menuPanel, menuWidth)}
        >
          {children ? (
            <ChooseContext value={choose}>{children}</ChooseContext>
          ) : (
            <Items kind={DropdownMenu} about={about} groups={groups} onSelect={choose} />
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What is inside answers a right click, and a long press on a touch screen. */
export function WithContextMenu({ about, groups, children }: { about?: string; groups: MenuGroups; children: ReactNode }) {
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
          className={cn(menuPanel, menuWidth)}
        >
          <Items kind={ContextMenu} about={about} groups={groups} onSelect={choose} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
