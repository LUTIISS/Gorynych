import { X } from "lucide-react";
import { haveSeenFalls } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { useGuest } from "@/entrance/guest";
import { useOverlay } from "@/lib/overlay";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** Over every page after the app itself has fallen, until somebody has looked. Whoever comes back finds the app open and an answer broken off, and wants to know why. */
export function FallLine() {
  const fall = useData((data) => data.fall);
  const guest = useGuest();
  const overlay = useOverlay();
  if (!fall || guest) return null;
  const words = text.falls;
  return (
    <div role="status" data-top-line data-head className="flex shrink-0 items-center gap-1 border-b bg-danger-tint py-0.5 ps-4 pe-1 text-small text-danger">
      <p className="min-w-0 flex-1 py-1.5 text-pretty">
        {words.line(fall.times)} <span className="max-md:sr-only">{words.lineMore}</span>
      </p>
      <Button variant="ghost" size="compact" className="text-danger" onClick={() => overlay.open("fall", fall.at)}>
        {words.why}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="text-danger [&_svg]:size-4"
        aria-label={words.dismiss}
        onClick={() => haveSeenFalls().catch((error) => showNotice(problemText(error)))}
      >
        <X />
      </Button>
    </div>
  );
}
