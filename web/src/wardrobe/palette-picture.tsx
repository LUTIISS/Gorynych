import { cn } from "@/lib/cn";
import type { Palette } from "@/state/look";

/** The interface in small, in colours and light of its own: the tokens of the palette count from `data-palette` down. */
export function PalettePicture({ palette, className }: { palette: Palette; className?: string }) {
  const line = "h-1 rounded-full";
  return (
    <span aria-hidden="true" data-palette={palette} className={cn("theme-ground flex h-24 overflow-hidden rounded-lg border", className)}>
      <span className="theme-trunk flex w-2/5 flex-col gap-2 border-e bg-sidebar p-2">
        <span className="h-2.5 rounded-sm bg-selected" />
        <Row mark="bg-warning-mark" wide />
        <Row mark="bg-claude" />
        <span className="-mx-1 flex rounded-sm bg-selected p-1">
          <Row mark="bg-codex" wide />
        </span>
        <Row />
      </span>
      <span className="theme-peek flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className="flex h-3 items-center rounded-sm bg-raised px-1.5">
          <span className={cn(line, "w-3/4 bg-soft-foreground")} />
        </span>
        <span className="flex flex-col gap-1.5 rounded-sm border bg-card p-1.5">
          <span className={cn(line, "w-1/3 bg-foreground")} />
          <span className={cn(line, "w-2/3 bg-muted-foreground/60")} />
        </span>
        <span className="ms-auto mt-auto flex h-4 w-1/2 items-center justify-end rounded-md border bg-card p-0.5">
          <span className="size-3 rounded-full bg-primary" />
        </span>
      </span>
    </span>
  );
}

function Row({ mark, wide }: { mark?: string; wide?: boolean }) {
  return (
    <span className="flex w-full items-center gap-1">
      <span className={cn("size-1 shrink-0 rounded-full", mark)} />
      <span className={cn("h-1 rounded-full", wide ? "w-4/5 bg-soft-foreground" : "w-3/5 bg-muted-foreground/60")} />
    </span>
  );
}
