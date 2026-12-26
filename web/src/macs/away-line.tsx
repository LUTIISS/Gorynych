import { MoonStar, TriangleAlert } from "lucide-react";
import type { Chat } from "@/api/types";
import { saidTime } from "@/copies/when";
import { useNow } from "@/lib/hooks";
import { useMacOf } from "@/macs/everywhere";
import { text } from "@/text";

/** Over the field of a chat whose Mac does not answer. One can still write: it goes when that Mac is back. */
export function AwayLine({ chat }: { chat: Chat }) {
  const mac = useMacOf(chat.id);
  const now = useNow();
  if (mac?.state !== "away") return null;
  const Icon = mac.opened ? TriangleAlert : MoonStar;
  const awayWords = () => text.macs.awayLine(mac.name, mac.since ? saidTime(mac.since, now) : undefined);
  return (
    <p role="status" className="mb-2 flex items-center gap-2 px-3.5 text-small text-muted-foreground md:px-4">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{mac.opened ? text.macs.openedLine(mac.name, mac.address) : awayWords()}</span>
    </p>
  );
}
