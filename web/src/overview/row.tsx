import type { ReactNode, SyntheticEvent } from "react";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";

interface RowProps {
  /** At the left, in one column with everything else: a tick, a dot, an icon. */
  mark: ReactNode;
  children: ReactNode;
  /** Comes with the mouse and with the focus. A finger finds the same in the menu. */
  tool?: ReactNode;
  /** The name of the menu, and what is in it. */
  menu?: { label: string; groups: MenuGroups };
  /** Something in it can be pressed, so it answers the pointer. */
  isAlive?: boolean;
  /** Under all of it, as wide as the line. */
  foot?: ReactNode;
}

const shy = cn(
  "opacity-0 transition-opacity duration-150 group-hover/line:opacity-100 group-has-[:focus-visible]/line:opacity-100",
  "has-[[data-state=open]]:opacity-100",
);

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** One line of the overview: words with a mark at the left, and what can be done with it. */
export function Row({ mark, children, tool, menu, isAlive = true, foot }: RowProps) {
  const groups = menu?.groups ?? [];
  return (
    <WithContextMenu groups={groups}>
      <li
        className={cn(
          "group/line relative -mx-2 flex min-w-0 flex-wrap gap-x-2 rounded-md px-2 py-1 text-small",
          isAlive && "transition-colors duration-150 hover:bg-hover has-[[data-state=open]]:bg-hover data-[state=open]:bg-hover",
          (isAlive || menu) && "pointer-coarse:py-3.25",
        )}
      >
        <Mark>{mark}</Mark>
        <div className="min-w-0 flex-1">{children}</div>
        {tool || menu ? (
          <span className={cn("absolute end-1 top-0.5 flex rounded-md bg-raised pointer-coarse:hidden", shy)}>
            {tool}
            {menu ? <MoreButton {...menu} className="size-6" /> : null}
          </span>
        ) : null}
        {/* Over the words, which may be one large thing to press */}
        {menu ? <MoreButton {...menu} className="relative -my-3.25 -me-2 self-start pointer-fine:hidden" /> : null}
        {foot ? (
          // A field and a link in it have menus of their own, and a long press on a phone is how one puts words into a field.
          <div className="relative min-w-0 basis-full ps-6" onContextMenu={stop} onPointerDown={stop}>
            {foot}
          </div>
        ) : null}
      </li>
    </WithContextMenu>
  );
}

/**
 * A link or a button that is the whole of its line, for those who press and for those who listen: it lies over the words
 * and is named by them. What else can be pressed lies over it.
 */
export const cover = "absolute inset-0 rounded-md";

/** Makes words inside a line as high as a finger, and moves nothing. */
export const tall = "pointer-coarse:py-3.25";

/** The column of marks. It is as high as the first line of the words, so both stand on one line. */
export function Mark({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-(--text-small--line-height) w-4 shrink-0 items-center justify-center [&_svg]:size-3.5 [&_svg]:shrink-0">
      {children}
    </span>
  );
}
