import { useEffect, useState } from "react";
import { readDevices, removeDevice } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Device } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { askWhatIsLost } from "@/entrance/guest";
import { useNow } from "@/lib/hooks";
import { ago, span } from "@/lib/time";
import { LetInBy } from "@/settings/let-in-by";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Whoever has come in with a code has lost a device, and it is taken off before anything else. */
export function WhatIsLost() {
  const words = text.entrance.lost;
  const open = useStore(askWhatIsLost, (value) => value);
  const close = () => askWhatIsLost.set(false);
  return (
    <Dialog open={open} onClose={close} title={words.title} description={words.text}>
      <Devices />
      <Button variant="primary" className="mt-5 max-sm:w-full" onClick={close}>
        {words.done}
      </Button>
    </Dialog>
  );
}

function Devices() {
  const words = text.entrance.lost;
  const now = useNow();
  const [devices, setDevices] = useState<Device[]>();
  const [there, setThere] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();
  const look = async () => {
    const all = (await readDevices()).filter(({ current }) => !current);
    // What was taken off stays in its line and says so.
    setDevices((known) => [...(known ?? []), ...all.filter(({ id }) => !known?.some((one) => one.id === id))]);
    setThere(all.map(({ id }) => id));
  };
  const load = () => {
    setProblem(undefined);
    look().catch((error) => setProblem(problemText(error)));
  };
  useEffect(load, []);
  const takeOff = async ({ id }: Device) => {
    setProblem(undefined);
    try {
      await removeDevice(id);
      // A phone takes along its other browser and every guest that it has let in.
      await look();
    } catch (error) {
      setProblem(problemText(error));
    }
  };
  if (!devices) return problem === undefined ? <SkeletonRows count={2} className="h-14 rounded-xl" /> : <Failure title={text.devices.loadFailed} problem={problem} onRetry={load} />;
  if (devices.length === 0) return <p className="text-soft-foreground">{words.none}</p>;
  return (
    <>
      <ul className="flex flex-col divide-y rounded-xl border">
        {devices.map((device) => (
          <li key={device.id} className="flex min-h-14 items-center gap-3 py-1.5 ps-4 pe-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{device.name}</p>
              <p className="text-small text-muted-foreground tabular-nums">
                {device.endsAt ? text.entrance.lost.guest(span(Date.parse(device.endsAt) - now)) : text.devices.seen(ago(device.seenAt, now))}
              </p>
              <LetInBy device={device} among={devices} />
            </div>
            {there.includes(device.id) ? (
              <Button size="compact" aria-label={text.devices.disconnectLabel(device.name)} onClick={() => void takeOff(device)}>
                {text.devices.disconnect}
              </Button>
            ) : (
              <p role="status" className="pe-2 text-small text-muted-foreground">
                {words.gone}
              </p>
            )}
          </li>
        ))}
      </ul>
      {problem === undefined ? null : (
        <p role="alert" className="mt-3 text-small text-danger">
          {problem}
        </p>
      )}
    </>
  );
}
