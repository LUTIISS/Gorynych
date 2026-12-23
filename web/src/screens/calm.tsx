import type { ReactNode } from "react";
import { Logo } from "@/shell/sidebar";
import { usePageTitle } from "@/shell/screen";

/** One thing in the middle of an empty page, for the moments before there is anything to show. */
export function Calm({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  usePageTitle(undefined);
  return (
    <main className="scroller fixed inset-x-0 top-app-top flex h-app flex-col px-5 pt-safe-top pb-safe-bottom keyboard:pb-0">
      <div className="m-auto flex w-full max-w-dialog flex-col gap-6 py-10">
        <Logo className="size-12 text-heading" />
        <div className="flex flex-col gap-2">
          <h1 className="text-heading font-semibold">{title}</h1>
          {lead ? <p className="text-soft-foreground">{lead}</p> : null}
        </div>
        {children}
      </div>
    </main>
  );
}
