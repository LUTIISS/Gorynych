import { useState } from "react";
import { removeDevice } from "@/api/calls";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { useGuest } from "@/entrance/guest";
import { useNow } from "@/lib/hooks";
import { span } from "@/lib/time";
import { arrive } from "@/state/session";
import { text } from "@/text";

/** Over every page of a guest: how long there is left, and the way out. Nobody should forget an open door at a computer of somebody else. */
export function GuestLine() {
  const words = text.entrance.guest;
  const guest = useGuest();
  const now = useNow();
  const [leaving, setLeaving] = useState(false);
  if (!guest) return null;
  return (
    <div data-top-line data-head className="flex shrink-0 items-center justify-between gap-3 border-b bg-warning-tint py-0.5 ps-4 pe-1 text-small text-warning">
      <p className="min-w-0 truncate tabular-nums">{words.line(span(Date.parse(guest.endsAt) - now))}</p>
      <Button variant="ghost" size="compact" className="text-warning" onClick={() => setLeaving(true)}>
        {words.leave}
      </Button>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={words.leaveTitle}
        text={words.leaveText}
        action={words.leave}
        onConfirm={async () => {
          await removeDevice(guest.id);
          await arrive();
        }}
      />
    </div>
  );
}
