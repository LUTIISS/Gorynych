import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hideNotice, notice } from "@/state/notice";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Lies over the page near the top: the bottom belongs to the composer and the thumb. */
export function Notices() {
  const current = useStore(notice, (value) => value);
  return (
    <div role="alert" className="pointer-events-none fixed inset-x-0 top-app-top flex justify-center px-3 pt-safe-top">
      {current ? (
        <div
          key={current.id}
          className="pointer-events-auto mt-16 flex max-w-dialog animate-pop-in items-center gap-2 rounded-xl border bg-card py-1 ps-4 pe-1 text-small shadow-soft"
        >
          <p className="min-w-0 py-1.5 wrap-anywhere">{current.text}</p>
          <Button variant="ghost" size="icon" className="[&_svg]:size-4" aria-label={text.common.close} onClick={hideNotice}>
            <X />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
