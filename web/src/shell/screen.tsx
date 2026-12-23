import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useWaitingCount } from "@/state/data";
import { useSession } from "@/state/session";
import { text } from "@/text";

/** The name of the page in the tab, and how many chats wait for the person. */
export function usePageTitle(title: string | undefined) {
  const waiting = useWaitingCount();
  useEffect(() => {
    document.title = text.app.title(title, waiting);
  }, [title, waiting]);
}

interface HeaderProps {
  title: string;
  /** Where the arrow leads on a phone. On a wide screen the sidebar is always at hand. */
  back?: string;
  /** Under the title, quieter. */
  below?: string;
  actions?: ReactNode;
  /** The width and the sides of what stands under the header, so the title begins where the text does. */
  column?: { gutter: string; width: string; inset?: string };
}

const pageColumn = { gutter: "px-4 md:px-8", width: "max-w-page" };

export function ScreenHeader({ title, back, below, actions, column = pageColumn }: HeaderProps) {
  usePageTitle(title);
  return (
    <header className={cn("shrink-0 border-b bg-background pt-safe-top", column.gutter, back && "max-md:ps-1")}>
      <div
        className={cn(
          "mx-auto flex min-h-14 items-center gap-1 md:min-h-16 md:gap-3",
          column.width,
          column.inset,
        )}
      >
        {back ? (
          <Button asChild variant="ghost" size="icon" className="md:hidden">
            <Link href={back} aria-label={text.common.back}>
              <ChevronLeft />
            </Link>
          </Button>
        ) : null}
        <div className="min-w-0 flex-1 py-1">
          <h1 className={cn("truncate text-title font-semibold", !back && "max-md:text-heading")} title={title}>
            {title}
          </h1>
          <Below>{below}</Below>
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
function Below({ children }: { children?: string }) {
  const lost = useSession((session) => session.lost);
  return (
    <div className="text-small text-muted-foreground">
      {lost ? null : <p className="truncate">{children}</p>}
      <p role="status" className="flex items-center gap-2">
        {lost ? (
          <>
            <span className="size-1.5 shrink-0 rounded-full bg-bar-warning" />
            <span className="truncate">{text.connection.lost}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** A page that is read from top to bottom. */
export function Screen({ children, ...header }: HeaderProps & { children: ReactNode }) {
  return (
    <>
      <ScreenHeader {...header} />
      <div className="scroller quiet-scrollbar min-h-0 flex-1">
        <div className={cn("pt-4 pb-10 md:pt-6", pageColumn.gutter)}>
          <div className={cn("mx-auto", pageColumn.width)}>{children}</div>
        </div>
      </div>
    </>
  );
}
