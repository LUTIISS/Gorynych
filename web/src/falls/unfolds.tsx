import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

/** Something long that only few want to read. */
export function Unfolds({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex w-full flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-control items-center gap-1.5 self-start rounded-md text-small text-soft-foreground hover:text-foreground"
      >
        <ChevronRight className={open ? "size-4 rotate-90" : "size-4"} />
        {label}
      </button>
      {open ? children : null}
    </div>
  );
}
