import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

interface PartProps {
  title: string;
  /** Beside the title, quieter. */
  below?: ReactNode;
  /** At the end of the heading: what can be done with all of it. */
  side?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** One theme on the page of a project. */
export function Part({ title, below, side, className, children }: PartProps) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className={cn("min-w-0 rounded-xl border bg-card", className)}>
      <div className="flex min-h-14 items-center gap-1 border-b py-1 ps-4 pe-2">
        <div className="min-w-0 flex-1">
          <h2 id={heading} className="truncate text-title font-semibold">
            {title}
          </h2>
          {below}
        </div>
        {side}
      </div>
      <div>{children}</div>
    </section>
  );
}

/** Something that belongs to a line: a copy, a chat, a note. */
export const chip = cn(
  "inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-md border px-1.5 text-small text-soft-foreground pointer-coarse:h-8",
  "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
);
/** Around a chip that can be pressed. On a phone it is higher than what is seen. */
export const chipToPress = cn(
  "group/chip relative flex min-w-0 max-w-full items-center rounded-md pointer-coarse:-my-1.5 pointer-coarse:h-control pointer-coarse:min-w-control",
  "[&>span]:transition-colors [&>span]:duration-150 hover:[&>span]:border-input hover:[&>span]:text-foreground",
);
