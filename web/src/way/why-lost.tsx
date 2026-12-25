import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { useNow } from "@/lib/hooks";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { verdictOf } from "./signs";
import { WayToTheMac } from "./steps";
import { way } from "./way";

/** While a page keeps what it has, one line says why nothing new comes, and a press tells the rest. */
export function WhyLost() {
  const [open, setOpen] = useState(false);
  const now = useNow();
  const known = useStore(way, (value) => value);
  const verdict = verdictOf(known, now);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        // As large as a finger, without moving what stands around it.
        className="relative flex max-w-full items-center gap-2 rounded-sm transition-colors duration-150 before:absolute before:-inset-x-2 before:-inset-y-3 hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        <span className="size-1.5 shrink-0 rounded-full bg-warning-mark" />
        <span className="truncate">{text.way.short[verdict]}</span>
        <ChevronRight aria-hidden="true" className="-ms-1 size-3.5 shrink-0" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={text.way.title[verdict]}>
        <WayToTheMac titled={false} />
      </Dialog>
    </>
  );
}
