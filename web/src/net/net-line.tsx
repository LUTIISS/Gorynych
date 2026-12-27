import { useState } from "react";
import { switchNet } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { useGuest } from "@/entrance/guest";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** Over every page as long as nobody goes to the net: otherwise a chat in which nothing happens looks broken. */
export function NetLine() {
  const cut = useData((data) => data.net?.cut);
  const guest = useGuest();
  const [busy, setBusy] = useState(false);
  if (!cut) return null;
  const words = text.net;
  const isByVpn = cut.by === "vpn";
  const goOn = async () => {
    setBusy(true);
    try {
      await switchNet(false);
    } catch (error) {
      showNotice(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b bg-warning-tint py-0.5 ps-4 pe-1 text-small text-warning">
      <p className="min-w-0 flex-1 py-1.5 text-pretty">
        {isByVpn ? words.lineVpn : words.line}{" "}
        <span className="max-md:sr-only">{isByVpn ? words.lineVpnMore : words.lineMore}</span>
      </p>
      {guest ? null : (
        <Button variant="ghost" size="compact" className="text-warning" disabled={busy} onClick={goOn}>
          {isByVpn ? words.goOnWithoutVpn : words.goOn}
        </Button>
      )}
    </div>
  );
}
