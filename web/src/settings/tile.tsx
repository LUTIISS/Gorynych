import type { LucideIcon } from "lucide-react";

/** The picture of a section, at the left of its row. */
export const Tile = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span aria-hidden="true" className="flex size-7.5 shrink-0 items-center justify-center rounded-sm bg-raised text-soft-foreground">
    <Icon className="size-4.5" strokeWidth={1.75} />
  </span>
);
