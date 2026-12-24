import { type ReactNode, useEffect, useRef } from "react";
import { Logo } from "@/shell/sidebar";
import { usePageTitle } from "@/shell/screen";

interface CalmProps {
  /** Where the person is on a way of several screens. */
  step?: string;
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
}

/** One thing in the middle of an empty page, for the moments before there is anything to show. */
export function Calm({ step, title, lead, children }: CalmProps) {
  usePageTitle(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  // The next screen takes the place of the last one together with the button that was pressed. Whoever listens hears of it.
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, [title]);
  return (
    <main className="scroller fixed inset-x-0 top-app-top flex h-app flex-col px-5 pt-safe-top pb-safe-bottom keyboard:pb-0">
      <div className="m-auto flex w-full max-w-dialog flex-col gap-6 py-10">
        <Logo className="size-12" />
        <div className="flex flex-col gap-2">
          {step ? <p className="text-small text-muted-foreground tabular-nums">{step}</p> : null}
          <h1 ref={heading} tabIndex={-1} className="text-heading font-semibold text-balance outline-none">
            {title}
          </h1>
          {lead ? <p className="text-pretty text-soft-foreground">{lead}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}
