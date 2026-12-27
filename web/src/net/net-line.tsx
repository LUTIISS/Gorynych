import { useState } from "react";
import { Link } from "wouter";
import { switchNet } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Net } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useGuest } from "@/entrance/guest";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

const SETTINGS = "/settings/bounds#net";

/** What there is to say: that the lock is broken, or that everybody stands still. The first is worse. */
function wordsFor({ cut, lock }: Net): [string, string] | undefined {
  const words = text.net;
  if (lock && !lock.holds) return [words.lineLock, words.lineLockMore];
  if (!cut) return undefined;
  if (cut.by === "person") return [words.line, words.lineMore];
  return lock?.closes === "all" ? [words.lineAll, words.lineAllMore] : [words.lineVpn, words.lineVpnMore];
}

/** Over every page as long as nobody goes to the net: otherwise a chat in which nothing happens looks broken. */
export function NetLine() {
  const net = useData((data) => data.net);
  const guest = useGuest();
  const [busy, setBusy] = useState(false);
  const said = net && wordsFor(net);
  if (!said) return null;
  const words = text.net;
  const isByVpn = net.cut?.by === "vpn";
  // Behind a lock nobody would get anywhere without the VPN.
  const canGoOn = net.cut !== undefined && !(isByVpn && net.lock);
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
    <div role="status" data-top-line data-head className="flex shrink-0 items-center justify-between gap-3 border-b bg-warning-tint py-0.5 ps-4 pe-1 text-small text-warning">
      <p className="min-w-0 flex-1 py-1.5 text-pretty">
        {said[0]} <span className="max-md:sr-only">{said[1]}</span>
      </p>
      {guest ? null : canGoOn ? (
        <Button variant="ghost" size="compact" className="text-warning" disabled={busy} onClick={goOn}>
          {isByVpn ? words.goOnWithoutVpn : words.goOn}
        </Button>
      ) : (
        <Button asChild variant="ghost" size="compact" className="text-warning">
          <Link href={SETTINGS}>{words.settings}</Link>
        </Button>
      )}
    </div>
  );
}
