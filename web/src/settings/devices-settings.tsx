import { Laptop, type LucideIcon, MonitorSmartphone, Smartphone, Tablet, Unplug } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { readDevices, removeDevice } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Device } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Pill } from "@/components/ui/pill";
import { EntranceSettings } from "@/entrance/entrance-settings";
import { useGuest } from "@/entrance/guest";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { useOverlay } from "@/lib/overlay";
import { ago, day, span } from "@/lib/time";
import { MacsSettings } from "@/macs/macs-settings";
import { NearBlock } from "@/near/near-block";
import { useNear } from "@/near/use-near";
import { OutsideBlock } from "@/outside/outside-block";
import { useOutside } from "@/outside/use-outside";
import { Brought, LetInBy } from "@/settings/let-in-by";
import { Line } from "@/settings/parts";
import { useData } from "@/state/data";
import { text } from "@/text";

/** The phones and browsers that may come in, and the way for them. */
export function DevicesSettings() {
  const overlay = useOverlay();
  const now = useNow();
  const way = useOutside();
  const nearby = useNear();
  const guest = useGuest();
  // On the Mac the next step to a phone stands in the block below, and a page has one main button.
  const isMain = !onThisMac() || way?.step === "missing";
  const [devices, setDevices] = useState<Device[]>();
  const [problem, setProblem] = useState<string>();

  const load = useCallback(async () => {
    setProblem(undefined);
    try {
      setDevices(await readDevices());
    } catch (error) {
      setProblem(problemText(error));
    }
  }, []);

  // The stream tells that a device has come or gone, and the list is asked for.
  const asOf = useData((data) => data.devicesAsOf);
  useEffect(() => void load(), [asOf, load]);

  return (
    <>
      <div data-setting="link" className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-small text-pretty text-muted-foreground">{text.devices.lead}</p>
        <Button variant={isMain ? "primary" : "secondary"} onClick={() => overlay.open("device-link")}>
          <MonitorSmartphone />
          {text.devices.add}
        </Button>
      </div>
      {way ? (
        <Line id="outside">
          <OutsideBlock way={way} />
        </Line>
      ) : null}
      {nearby ? (
        <Line id="near">
          <NearBlock way={nearby} />
        </Line>
      ) : null}
      {/* Somebody at the computer of somebody else sees none of it */}
      {way && way.step !== "missing" && !guest ? (
        <Line id="password">
          <EntranceSettings />
        </Line>
      ) : null}
      {problem !== undefined ? (
        <Failure title={text.devices.loadFailed} problem={problem} onRetry={() => void load()} />
      ) : !devices ? (
        <SkeletonRows count={3} className="h-16 rounded-xl" />
      ) : devices.length === 0 ? (
        <p className="text-small text-muted-foreground">{text.devices.none}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {devices.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              all={devices}
              now={now}
              onGone={(gone) => setDevices(devices.filter(({ id }) => !gone.includes(id)))}
            />
          ))}
        </ul>
      )}
      <Line id="macs" className="mt-4">
        <MacsSettings />
      </Line>
    </>
  );
}

function iconOf(name: string): LucideIcon {
  // "Android tablet" has both words in it. What a device is called stays in the language it was connected in.
  if (/ipad|планшет|tablet/i.test(name)) return Tablet;
  if (/iphone|телефон|phone|android/i.test(name)) return Smartphone;
  return Laptop;
}

function leavingText({ current, name, mac, endsAt }: Device): string {
  if (mac) return text.macs.disconnectText;
  if (endsAt) return text.entrance.guest.leaveText;
  if (current) return text.devices.disconnectSelfText;
  return /iphone|ipad/i.test(name) ? text.devices.disconnectPhoneText : text.devices.disconnectText;
}

interface DeviceRowProps {
  device: Device;
  all: Device[];
  now: number;
  onGone(devices: string[]): void;
}

function DeviceRow({ device, all, now, onGone }: DeviceRowProps) {
  const [leaving, setLeaving] = useState(false);
  // The one in the hands of the person is not lost, whoever has let it in.
  const brought = all.filter(({ id, current }) => !current && device.brought?.includes(id));
  const [spared, setSpared] = useState<ReadonlySet<string>>(new Set());
  // And whoever leaves a device of his own accord leaves only that one, unless he says so.
  const open = () => {
    setSpared(new Set(device.current ? brought.map(({ id }) => id) : []));
    setLeaving(true);
  };
  const Icon = device.mac ? Laptop : iconOf(device.name);
  return (
    <li className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-2 ps-4 pe-2">
      <Icon className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="min-w-0 truncate font-medium">{device.name}</span>
          {device.current ? <Pill tone="primary">{text.devices.current}</Pill> : null}
          {device.endsAt ? <Pill tone="warning">{text.entrance.guest.mark}</Pill> : null}
        </p>
        {device.mac ? <p className="text-small text-soft-foreground">{text.macs.seesChats}</p> : null}
        <LetInBy device={device} among={all} />
        <p className="text-small text-muted-foreground tabular-nums">
          {device.endsAt ? (
            text.entrance.guest.stays(span(Date.parse(device.endsAt) - now))
          ) : (
            <>
              {device.current ? text.devices.seenNow : text.devices.seen(ago(device.seenAt, now))}
              <span className="ms-3 max-sm:hidden">{text.devices.since(day(device.createdAt, now))}</span>
            </>
          )}
        </p>
      </div>
      <Button
        variant="ghost"
        size="compact"
        aria-label={text.devices.disconnectLabel(device.name)}
        onClick={open}
      >
        <Unplug className="max-sm:hidden" />
        {text.devices.disconnect}
      </Button>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={text.devices.disconnectTitle(device.name)}
        text={leavingText(device)}
        action={text.devices.disconnect}
        onConfirm={async () => {
          const gone = [...brought.map(({ id }) => id).filter((id) => !spared.has(id)), device.id];
          // The device itself goes last: it may be this one, and from then on nobody listens to it.
          for (const id of gone) await removeDevice(id);
          onGone(gone);
        }}
      >
        {brought.length > 0 ? <Brought devices={brought} spared={spared} onSpare={setSpared} now={now} /> : null}
      </Confirm>
    </li>
  );
}
