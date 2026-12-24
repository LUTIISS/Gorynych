import { CircleArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { inApp } from "@/lib/windows";
import { useData } from "@/state/data";
import { useStore } from "@/state/store";
import { isRenewing, renew } from "@/state/update";
import { text } from "@/text";

/** The newer version that waits for a press. A browser cannot change the app, so it is told nothing. */
export function useReadyUpdate(): string | undefined {
  const update = useData((data) => data.update);
  return inApp() && update && update.problem === undefined ? update.version : undefined;
}

/** At the bottom of the sidebar, and only while there is something to do. */
export function UpdateRow() {
  const version = useReadyUpdate();
  const busy = useStore(isRenewing, (is) => is);
  if (version === undefined) return null;
  return (
    <div role="status" className="mx-2.5 mb-2 flex shrink-0 items-center gap-2 rounded-lg border bg-card py-1 ps-3 pe-1 text-small">
      <span className="min-w-0 flex-1 truncate">{text.update.ready(version)}</span>
      <Button size="compact" disabled={busy} onClick={() => void renew()} title={text.update.hint}>
        {text.update.renew}
      </Button>
    </div>
  );
}

/** The same where the sidebar is a strip of icons. */
export function UpdateButton() {
  const version = useReadyUpdate();
  const busy = useStore(isRenewing, (is) => is);
  if (version === undefined) return null;
  const label = text.update.renewTo(version);
  return (
    <Tip label={label} side="right">
      <Button variant="ghost" size="icon" aria-label={label} disabled={busy} onClick={() => void renew()}>
        <CircleArrowUp />
      </Button>
    </Tip>
  );
}
