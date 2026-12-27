import { Button } from "@/components/ui/button";
import { kindOf } from "@/lib/device";
import { useNow } from "@/lib/hooks";
import { clockWithSeconds, moment } from "@/lib/time";
import { tryNow } from "@/state/session";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { stepsOf, verdictOf } from "./signs";
import { Step } from "./step";
import { tryTheWay, way } from "./way";

const deviceName = () => ({ iphone: "iPhone", ipad: "iPad", other: undefined })[kindOf(navigator)];

/** Why the Mac cannot be reached, as far as it can be known from here, and what to do about it. */
export function WayToTheMac({ titled = true }: { titled?: boolean }) {
  const words = text.way;
  const now = useNow();
  const known = useStore(way, (value) => value);
  const { isTrying, mac, asked, heard } = known;
  const verdict = verdictOf(known, now);
  const steps = stepsOf(known, isTrying);
  const device = deviceName();
  const [title, what] = [words.title[verdict], words.what[verdict](device)];
  return (
    <div className="flex max-w-read flex-col items-start gap-5">
      {/* It changes by itself, and whoever only listens hears that */}
      <div role="status" className="flex flex-col gap-1">
        {/* A dialog has it above already */}
        {titled ? <h2 className="text-title font-semibold">{title}</h2> : <p className="sr-only">{title}</p>}
        <p className="text-soft-foreground">{what}</p>
      </div>
      <ol aria-label={words.steps} className="flex flex-col gap-2">
        <Step state={steps.net}>{words.net[steps.net](device)}</Step>
        {known.isNear ? null : <Step state={steps.tailscale}>{words.tailscale[steps.tailscale]}</Step>}
        <Step state={steps.address}>
          {steps.address === "going" || steps.address === "unknown" ? words.address[steps.address] : words.address[mac ?? "going"]}
        </Step>
        <Step state={steps.mac}>
          {steps.mac === "good" ? words.mac.awake : heard ? words.mac.heard(moment(heard.at, now), heard.onBattery) : words.mac.unknown}
        </Step>
      </ol>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button aria-disabled={isTrying} onClick={() => void tryTheWay(() => void tryNow())}>
          {isTrying ? words.trying : words.tryNow}
        </Button>
        {asked && !isTrying ? (
          <p className="text-small text-muted-foreground tabular-nums">{words.asked(clockWithSeconds(asked))}</p>
        ) : null}
      </div>
    </div>
  );
}
