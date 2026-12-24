import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { cn } from "@/lib/cn";

interface PartProps {
  /** Its place in the address of the page. */
  id?: string;
  title: string;
  /** Beside the title, quieter. */
  below?: ReactNode;
  /** At the end of the heading: what can be done with all of it. */
  side?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** One theme on the page of a project. */
export function Part({ id, title, below, side, className, children }: PartProps) {
  const heading = useId();
  const part = useRef<HTMLElement>(null);
  useHeld(part, id);
  return (
    <section ref={part} id={id} aria-labelledby={heading} className={cn("min-w-0 scroll-mt-4 rounded-xl border bg-card", className)}>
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

/** The part that the address names stays in sight until the person scrolls: what stands above it may still be coming. */
function useHeld(part: RefObject<HTMLElement | null>, id: string | undefined) {
  useEffect(() => {
    const own = part.current;
    const view = own?.closest<HTMLElement>(".scroller");
    if (!id || !own || !view?.firstElementChild || window.location.hash !== `#${id}`) return;
    const size = new ResizeObserver(() => own.scrollIntoView({ block: "start" }));
    size.observe(view.firstElementChild);
    const letGo = () => size.disconnect();
    const hands = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const kind of hands) view.addEventListener(kind, letGo, { passive: true });
    return () => {
      letGo();
      for (const kind of hands) view.removeEventListener(kind, letGo);
    };
  }, [part, id]);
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
