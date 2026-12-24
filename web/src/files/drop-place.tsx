import { Paperclip } from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { isCarried } from "./brought";

/** A whole chat. While something is carried over the page, it says that this can be let go here. */
export function DropPlace({ children }: { children: ReactNode }) {
  const isOver = useStore(isCarried, (carried) => carried);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {children}
      {isOver ? (
        <div className="pointer-events-none absolute inset-0 z-30 flex animate-fade-in bg-background/95 p-3">
          <p className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-ring text-title font-semibold">
            <Paperclip aria-hidden="true" className="size-6 text-muted-foreground" />
            {text.files.drop}
          </p>
        </div>
      ) : null}
    </div>
  );
}
