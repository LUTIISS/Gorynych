import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

/** For the name of a group in such a list. It stands under what narrows the list until the next one takes its place. */
export const GROUP_NAME = "theme-cover sticky top-(--above) z-1";

interface ListHeadProps {
  /** What the list is narrowed to, in any words. When it changes, another list begins. */
  choice: string;
  className?: string;
  children: ReactNode;
}

/**
 * What narrows a long list stays over it while the list goes by. Everything beside it hears with `--above` how high it is, so
 * that the names of groups find their place under it.
 */
export function ListHead({ choice, className, children }: ListHeadProps) {
  const head = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = head.current!;
    const scroller = own.closest<HTMLElement>(".scroller")!;
    const tell = () => {
      const height = `${own.offsetHeight}px`;
      own.parentElement!.style.setProperty("--above", height);
      // Whoever goes back through the list with the keys sees where they are, also under the name of a group.
      scroller.style.scrollPaddingTop = `calc(${height} + var(--control))`;
    };
    const sizes = new ResizeObserver(tell);
    sizes.observe(own);
    tell();
    return () => {
      sizes.disconnect();
      scroller.style.scrollPaddingTop = "";
    };
  }, []);

  // In the middle of one list nobody wants the middle of another.
  const shown = useRef(choice);
  useLayoutEffect(() => {
    if (shown.current === choice) return;
    shown.current = choice;
    head.current!.closest(".scroller")!.scrollTop = 0;
  }, [choice]);

  return (
    <div ref={head} className={cn("theme-cover sticky top-0 z-10", className)}>
      {children}
    </div>
  );
}
