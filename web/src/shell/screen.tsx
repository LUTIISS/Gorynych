import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { onThisMac } from "@/lib/link";
import { isAlone } from "@/lib/windows";
import { useWaitingCount } from "@/state/data";
import { useSession } from "@/state/session";
import { text } from "@/text";
import { WhyLost } from "@/way/why-lost";

/** The name of the page in the tab, and how many chats wait for the person. A window of a chat is named by the chat. */
export function usePageTitle(title: string | undefined, asksHere = 0) {
  const waiting = useWaitingCount();
  useEffect(() => {
    document.title =
      isAlone() && title ? text.app.windowTitle(title, asksHere) : text.app.title(title, waiting);
  }, [title, waiting, asksHere]);
}

/** A step back leads to the list as it was left, with its filters. Without one there is still a way. */
function BackLink({ to, always }: { to: string; always: boolean }) {
  return (
    <Button asChild variant="ghost" size="icon" className={cn(!always && "md:hidden")}>
      <Link
        href={to}
        aria-label={text.common.back}
        onClick={(event) => {
          if (!(window.history.state as { fromList?: boolean } | null)?.fromList) return;
          event.preventDefault();
          window.history.back();
        }}
      >
        <ChevronLeft />
      </Link>
    </Button>
  );
}

const places = new Map<string, number>();

/** Where a page was scrolled to when it was left. Coming back to a long list, one wants the same row under the finger. */
export function useKeptScroll(own?: string) {
  const view = useRef<HTMLDivElement>(null);
  const [here] = useLocation();
  const path = own ?? here;
  useLayoutEffect(() => {
    const box = view.current;
    if (!box) return;
    box.scrollTop = places.get(path) ?? 0;
    return () => {
      places.set(path, box.scrollTop);
    };
  }, [path]);
  return view;
}

interface HeaderProps {
  title: string;
  /** It is a word of the app and is never cut on a wide screen: what stands beside it gives way. */
  isWhole?: boolean;
  /** Where the arrow leads on a phone. On a wide screen the sidebar is always at hand. */
  back?: string;
  /** The page is a step deeper than the sidebar leads, so a wide screen needs the arrow as well. */
  isDeep?: boolean;
  /** Beside the title. */
  mark?: ReactNode;
  /** Under the title, quieter. */
  below?: ReactNode;
  /** The page itself says that there is no connection, and why. */
  saysLost?: boolean;
  actions?: ReactNode;
  /** How many questions are open in this very chat. Only for a window of its own. */
  asksHere?: number;
  /** The width and the sides of what stands under the header, so the title begins where the text does. */
  column?: { gutter: string; width: string; inset?: string };
}

const pageColumn = { gutter: "px-4 md:px-8", width: "max-w-page" };

export function ScreenHeader({
  title,
  isWhole = false,
  back,
  isDeep = false,
  mark,
  below,
  saysLost = false,
  actions,
  asksHere,
  column = pageColumn,
}: HeaderProps) {
  usePageTitle(title, asksHere);
  return (
    <header
      data-head
      className={cn(
        "shrink-0 border-b pt-safe-top",
        column.gutter,
        back && (isDeep ? "ps-1 md:ps-2" : "max-md:ps-1"),
      )}
    >
      <div
        className={cn(
          "mx-auto flex min-h-header items-center gap-1 md:gap-3",
          column.width,
          column.inset,
        )}
      >
        {back ? <BackLink to={back} always={isDeep} /> : null}
        <div className={cn("min-w-0 flex-1 py-1", isWhole && "md:min-w-max")}>
          <div className="flex min-w-0 items-center gap-0.5">
            <h1 className={cn("truncate text-title font-semibold", !back && "max-md:text-heading")} title={title}>
              {title}
            </h1>
            {mark}
          </div>
          {saysLost ? null : <Below>{below}</Below>}
        </div>
        {actions}
      </div>
    </header>
  );
}

/**
 * The quiet line under the title. While the connection is lost it says so, in a place where it covers nothing and
 * moves nothing.
 */
function Below({ children }: { children?: ReactNode }) {
  const lost = useSession((session) => session.lost);
  return (
    // As wide as the title leaves it, and never the reason why that is wider.
    <div className="w-0 min-w-full text-small text-muted-foreground">
      {lost ? null : <p className="truncate">{children}</p>}
      <div role="status" className="flex items-center gap-2">
        {!lost ? null : onThisMac() ? (
          <>
            <span className="size-1.5 shrink-0 rounded-full bg-warning-mark" />
            <span className="truncate">{text.connection.lost}</span>
          </>
        ) : (
          <WhyLost />
        )}
      </div>
    </div>
  );
}

/** A page that is read from top to bottom. */
export function Screen({ children, ...header }: HeaderProps & { children: ReactNode }) {
  const view = useKeptScroll();
  const { gutter, width } = header.column ?? pageColumn;
  return (
    <>
      <ScreenHeader {...header} />
      <div ref={view} className="scroller quiet-scrollbar min-h-0 flex-1">
        <div className={cn("pt-4 pb-10 md:pt-6", gutter)}>
          <div className={cn("mx-auto", width)}>{children}</div>
        </div>
      </div>
    </>
  );
}
