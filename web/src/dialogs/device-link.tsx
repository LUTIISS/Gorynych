import { useCallback, useEffect, useRef, useState } from "react";
import { createDeviceLink, type DeviceLink, readDevices } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Device } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { QrCode } from "@/components/qr";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useNow } from "@/lib/hooks";
import { isOnlyForThisMac } from "@/lib/link";
import { countdown } from "@/lib/time";
import { text } from "@/text";

interface DeviceLinkDialogProps {
  open: boolean;
  onClose(): void;
}

export function DeviceLinkDialog({ open, onClose }: DeviceLinkDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={text.devices.linkTitle}>
      <Link onClose={onClose} />
    </Dialog>
  );
}

function Link({ onClose }: { onClose(): void }) {
  const [link, setLink] = useState<DeviceLink & { since: number }>();
  const [problem, setProblem] = useState<string>();
  const now = useNow(1000);
  const joined = useNewDevice();
  const begun = useRef(false);

  const create = useCallback(async () => {
    setProblem(undefined);
    try {
      setLink({ ...(await createDeviceLink()), since: Date.now() });
    } catch (error) {
      setProblem(problemText(error));
    }
  }, []);

  // Each link opens the door once, so there must not be a spare one.
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void create();
  }, [create]);

  if (joined) {
    return (
      <div role="status" className="flex flex-col items-start gap-4">
        <div>
          <p className="font-medium">{text.devices.joined(joined.name)}</p>
          <p className="mt-1 text-soft-foreground">{text.devices.joinedText}</p>
        </div>
        <Button variant="primary" onClick={onClose}>
          {text.common.ready}
        </Button>
      </div>
    );
  }
  if (problem !== undefined) {
    return <Failure title={text.devices.linkFailed} problem={problem} onRetry={() => void create()} />;
  }

  if (!link) {
    return <div role="status" aria-label={text.common.loading} className="skeleton mx-auto aspect-square w-full max-w-popup" />;
  }

  // The clock on this page ticks once a second, so right after the answer it is still a little behind.
  const left = Date.parse(link.expiresAt) - Math.max(now, link.since);
  // Other devices cannot reach such an address, so a code for their camera would only lead them astray.
  const onlyHere = isOnlyForThisMac(link.url);
  if (left <= 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert" className="font-medium">
          {text.devices.expired}
        </p>
        <Button variant="primary" onClick={() => void create()}>
          {text.devices.newLink}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-soft-foreground">{onlyHere ? text.devices.onlyHere : text.devices.linkText}</p>
      {onlyHere ? null : (
        <div className="mx-auto aspect-square w-full max-w-popup">
          <QrCode value={link.url} />
        </div>
      )}
      <div className="flex items-center gap-1 rounded-lg border bg-sunken py-0.5 ps-3.5 pe-0.5">
        <code className="min-w-0 flex-1 truncate font-mono text-small select-all">{link.url}</code>
        <CopyButton value={link.url} label={text.devices.copyLink} />
      </div>
      <p className="text-small text-muted-foreground tabular-nums">{text.devices.validFor(countdown(left))}</p>
    </div>
  );
}

/** Nobody tells the page that the link has been used, so while it is open the page looks at the list itself. */
function useNewDevice(): Device | undefined {
  const [joined, setJoined] = useState<Device>();
  useEffect(() => {
    let known: Set<string> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const look = async () => {
      try {
        const devices = await readDevices();
        if (over) return;
        const fresh = known && devices.find(({ id }) => !known!.has(id));
        if (fresh) {
          setJoined(fresh);
          return;
        }
        known = new Set(devices.map(({ id }) => id));
      } catch {
        // The next look may be luckier.
      }
      if (!over) timer = setTimeout(look, 2500);
    };
    void look();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, []);
  return joined;
}
