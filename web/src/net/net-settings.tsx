import { Lock } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { lookForVpn, stopWithoutVpn, switchNet } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Net, Stops, Tunnel } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { onThisMac } from "@/lib/link";
import { Card, Line, Setting } from "@/settings/parts";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

const ladder = ["nobody", "agents", "sites", "everything"] as const satisfies readonly Stops[];

/** These two are kept by macOS itself, and it asks for the password in a window of its own. */
const isLocked = (stops: Stops) => stops === "sites" || stops === "everything";

export function stopsOf(net: Net | undefined): Stops {
  if (net?.lock) return net.lock.closes === "all" ? "everything" : "sites";
  return net?.vpn ? "agents" : "nobody";
}

/** What stands still while the VPN is off, and the same pause by hand. */
export function NetSettings() {
  const net = useData((data) => data.net);
  const words = text.net;
  const isPaused = net?.cut !== undefined;
  const isByVpn = net?.cut?.by === "vpn";
  const [busy, setBusy] = useState(false);
  const pause = async () => {
    setBusy(true);
    try {
      await switchNet(!isPaused);
    } catch (error) {
      showNotice(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={words.title}>
      <Line id="net">
        <WithoutVpn net={net} />
      </Line>
      <Setting id="pause" label={words.pauseTitle} hint={isPaused ? words.pausedNow : words.pauseHint}>
        {/* Behind a lock nobody would get anywhere without the VPN */}
        {isByVpn && net?.lock ? null : (
          <Button variant={isPaused ? "primary" : "secondary"} disabled={busy} onClick={() => void pause()}>
            {isByVpn ? words.goOnWithoutVpn : isPaused ? words.goOn : words.pause}
          </Button>
        )}
      </Setting>
    </Card>
  );
}

function WithoutVpn({ net }: { net: Net | undefined }) {
  const words = text.net;
  const group = useId();
  const value = stopsOf(net);
  /** What macOS is asked for at this moment. */
  const [wanted, setWanted] = useState<Stops>();
  const isHere = onThisMac();
  const how = useHow(net);

  const choose = async (stops: Stops) => {
    if (wanted || stops === value) return;
    setWanted(stops);
    try {
      const { done } = await stopWithoutVpn(stops);
      if (done && isLocked(stops)) showNotice(words.closed[stops === "everything" ? "all" : "agents"]);
    } catch (error) {
      showNotice(problemText(error));
    } finally {
      setWanted(undefined);
    }
  };

  return (
    <div className="py-1.5">
      <p aria-hidden="true" className="px-4 pt-1.5 pb-1">
        {words.question}
      </p>
      <div role="radiogroup" aria-label={words.question} aria-busy={wanted !== undefined}>
        {ladder.map((stops) => {
          const [name, hint] = words.stops[stops];
          const isOn = stops === (wanted ?? value);
          // From elsewhere nobody can type a password on the Mac, neither to put the lock up nor to take it away.
          const isOff = !isHere && (isLocked(stops) || isLocked(value)) && stops !== value;
          return (
            <label
              key={stops}
              className={cn(
                "relative flex items-start gap-3 px-4 py-2.5 transition-colors duration-150",
                "has-focus-visible:rounded-lg has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
                isOff ? "cursor-default opacity-60" : "cursor-pointer hover:bg-hover",
              )}
            >
              <input
                type="radio"
                name={group}
                value={stops}
                aria-label={name}
                aria-describedby={`${group}-${stops}`}
                checked={isOn}
                disabled={isOff}
                onChange={() => void choose(stops)}
                className="mt-0.5 size-5 shrink-0 cursor-[inherit] appearance-none rounded-full border border-input bg-card outline-none checked:border-6 checked:border-primary checked:bg-primary-foreground"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  {name}
                  {isLocked(stops) ? <Lock aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                </span>
                <span id={`${group}-${stops}`} className="mt-0.5 block text-small text-pretty text-muted-foreground">
                  {hint}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <p role="status" className={cn("px-4 pt-1.5 pb-2 text-small text-pretty", how.isBad && !wanted ? "text-warning" : "text-muted-foreground")}>
        {wanted && (isLocked(wanted) || isLocked(value)) ? words.waitsForPassword : how.words}
      </p>
    </div>
  );
}

/** How it is with that at this moment, and what the last two want before anybody has chosen one of them. */
function useHow(net: Net | undefined): { words: string; isBad?: boolean } {
  const [sees, setSees] = useState<Tunnel | "none">();
  const isHeld = net?.vpn !== undefined;
  useEffect(() => {
    if (isHeld) return;
    let isGone = false;
    // Without an answer the list says what it does, and the press says what is wrong.
    lookForVpn().then(
      (found) => isGone || setSees(found.sees ?? "none"),
      () => undefined,
    );
    return () => {
      isGone = true;
    };
  }, [isHeld]);
  const words = text.net;
  const about = onThisMac() ? words.password : words.onMac;
  const isGone = net?.vpn?.isThere === false;
  if (net?.lock && !net.lock.holds) return { words: words.lockFails, isBad: true };
  if (net?.lock) return { words: isGone ? (net.lock.closes === "all" ? words.stuck : words.vpnGone) : words.lockHolds };
  if (net?.vpn) return { words: `${isGone ? words.vpnGone : words.vpnThere} ${about}` };
  return { words: sees === undefined ? about : `${words.vpnSeen[sees]} ${about}` };
}
