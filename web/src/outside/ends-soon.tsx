import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/hooks";
import { date } from "@/lib/time";
import { text } from "@/text";

/** The page of Tailscale with the computers of the person, where the end can be taken away. */
const COMPUTERS = "https://login.tailscale.com/admin/machines";
/** Enough for somebody who is away for a week: the sign-in can be renewed only at the Mac. */
const IN_TIME = 14 * 24 * 60 * 60_000;

export function EndsSoon({ until }: { until: string }) {
  const words = text.outside;
  const now = useNow();
  if (Date.parse(until) - now > IN_TIME) return null;
  return (
    <div className="flex max-w-read flex-col items-start gap-3 rounded-xl border border-warning-mark/50 bg-warning-tint/50 p-3.5">
      <div>
        <p className="font-medium">{words.ends(date(until, now))}</p>
        <p className="mt-0.5 text-small text-soft-foreground">{words.endsText}</p>
      </div>
      <Button asChild>
        <a href={COMPUTERS} target="_blank" rel="noopener noreferrer">
          <ExternalLink />
          {words.endsOpen}
        </a>
      </Button>
    </div>
  );
}
