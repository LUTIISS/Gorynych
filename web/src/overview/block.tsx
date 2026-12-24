import { ChevronRight } from "lucide-react";
import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";
import { arrange, type BlockId, useArrangement, without } from "@/overview/arrangement";
import { text } from "@/text";

interface BlockProps {
  id: BlockId;
  /** At the end of the heading, also while the block is folded: the one thing worth knowing about it. */
  side?: ReactNode;
  children: ReactNode;
}

/** One theme of the overview. Its name folds it. */
export function Block({ id, side, children }: BlockProps) {
  const { folded } = useArrangement();
  const isFolded = folded.includes(id);
  const heading = useId();
  const body = useId();
  return (
    <section aria-labelledby={heading} data-block={id} className="px-4 py-2 not-first:border-t">
      <h3>
        <button
          type="button"
          aria-expanded={!isFolded}
          aria-controls={isFolded ? undefined : body}
          onClick={() => arrange({ folded: isFolded ? without(folded, id) : [...folded, id] })}
          className="-mx-2 flex min-h-row w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-start text-small font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          <span className="flex w-4 shrink-0 justify-center">
            <ChevronRight
              aria-hidden="true"
              className={cn("size-3.5 transition-transform duration-150", !isFolded && "rotate-90")}
            />
          </span>
          <span id={heading} className="min-w-0 flex-1 truncate">
            {text.overview.blocks[id]}
          </span>
          {side}
        </button>
      </h3>
      {isFolded ? null : (
        <div id={body} className="pb-1.5">
          {children}
        </div>
      )}
    </section>
  );
}

/** Instead of content: why there is none. In line with the words of the other blocks. */
export function Nothing({ children }: { children: ReactNode }) {
  return <p className="py-1 ps-6 text-small text-muted-foreground">{children}</p>;
}
