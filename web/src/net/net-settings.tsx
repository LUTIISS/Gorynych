import { useEffect, useState } from "react";
import { holdToVpn, lookForVpn, switchNet } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Tunnel, Vpn } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card, Line, Setting } from "@/settings/parts";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** The pause that the VPN presses by going away, and the same by hand. */
export function NetSettings() {
  const net = useData((data) => data.net);
  const words = text.net;
  const isPaused = net?.cut !== undefined;
  const isByVpn = net?.cut?.by === "vpn";
  const [busy, setBusy] = useState(false);
  const vpnHint = useVpnHint(net?.vpn);
  const attempt = async (act: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await act();
    } catch (error) {
      showNotice(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={words.title}>
      <Line id="net" className="px-4 py-3">
        <Switch
          label={words.vpnTitle}
          hint={vpnHint}
          on={net?.vpn !== undefined}
          disabled={busy}
          onChange={(hold) => attempt(() => holdToVpn(hold))}
        />
      </Line>
      <Setting id="pause" label={words.pauseTitle} hint={isPaused ? words.pausedNow : words.pauseHint}>
        <Button variant={isPaused ? "primary" : "secondary"} disabled={busy} onClick={() => attempt(() => switchNet(!isPaused))}>
          {isByVpn ? words.goOnWithoutVpn : isPaused ? words.goOn : words.pause}
        </Button>
      </Setting>
    </Card>
  );
}

/** Before anybody presses: what it would hold to. Afterwards: how it is with that. */
function useVpnHint(held: Vpn | undefined): string {
  const [sees, setSees] = useState<Tunnel | "none">();
  const isHeld = held !== undefined;
  useEffect(() => {
    if (isHeld) return;
    let isGone = false;
    // Without an answer the switch says what it does, and the press says what is wrong.
    lookForVpn().then(
      (found) => isGone || setSees(found.sees ?? "none"),
      () => undefined,
    );
    return () => {
      isGone = true;
    };
  }, [isHeld]);
  const words = text.net;
  if (held) return held.isThere ? words.vpnThere : words.vpnGone;
  return sees === undefined ? words.vpnHint : `${words.vpnHint} ${words.vpnSeen[sees]}`;
}
