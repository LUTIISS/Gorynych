import { useCallback, useEffect, useRef, useState } from "react";
import { createDeviceLink, type DeviceLink, lettersBring, openOutside, readDevices } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Device, Outside } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { FullAccess } from "@/components/full-access";
import { QrCode } from "@/components/qr";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TickLine } from "@/components/ui/tick";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { countdown } from "@/lib/time";
import { useTrial, WhatWasTried } from "@/outside/try-the-way";
import { useNear } from "@/near/use-near";
import { mayGetThrough, useOutside } from "@/outside/use-outside";
import { useData } from "@/state/data";
import { askOutside } from "@/state/outside";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";

interface DeviceLinkDialogProps {
  open: boolean;
  onClose(): void;
}

export function DeviceLinkDialog({ open, onClose }: DeviceLinkDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={text.devices.linkTitle}>
      <Choice onClose={onClose} />
    </Dialog>
  );
}

/** A link and the moment it has come, by the clock of this page. */
type Made = DeviceLink & { since: number };

/** By then most people have found the camera, and the page is open on the phone if the way is good. */
const LONG = 25_000;

/** "phone" leads to the address outside, "near" to the one in the network at home, "here" to this very Mac. */
export type Kind = "phone" | "near" | "here";

function Choice({ onClose }: { onClose(): void }) {
  const words = text.devices;
  const way = useOutside();
  const joined = useNewDevice();
  // Each link opens the door once, so there must not be a spare one: going back and forth shows the same two.
  const [links, setLinks] = useState<Partial<Record<Kind, Made>>>({});
  const nearby = useNear();
  const [wished, setWished] = useState<Kind>();
  const atHome = onThisMac();
  const isWarned = useSetting("knowsPhones", (value) => value === true);
  if (!way && atHome) return <Loading />;

  const canOpen = way !== undefined && way.step !== "missing";
  const isNear = atHome && nearby?.near === "open";
  // On the Mac there are up to three ways, and whichever is open already comes first.
  const usual = isNear && !mayGetThrough(way) ? "near" : atHome && !canOpen ? "here" : "phone";
  const kind = wished ?? usual;
  const others = atHome ? (["phone", "near", "here"] as const).filter((one) => one !== kind && (one === "phone" ? canOpen : one === "here" || isNear)) : [];
  if (joined) {
    // Another Mac has no face to show, so it is in at once.
    const isDone = kind === "here" || joined.mac === true;
    return (
      <div role="status" className="flex flex-col items-start gap-4">
        <div>
          <p className="font-medium">{isDone ? words.joined(joined.name) : words.joining(joined.name)}</p>
          <p className="mt-1 text-soft-foreground">{joined.mac ? text.macs.joinedText : isDone ? words.joinedText : words.joiningText}</p>
        </div>
        <Button variant="primary" onClick={onClose}>
          {text.common.ready}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {kind === "phone" && atHome && !mayGetThrough(way) ? (
        <FirstOutside way={way} onClose={onClose} />
      ) : kind !== "here" && !isWarned ? (
        <Warning />
      ) : (
        <Link key={kind} kind={kind} link={links[kind]} onMade={(made) => setLinks({ ...links, [kind]: made })} />
      )}
      {kind === "phone" && way?.step === "opening" ? (
        <p className="text-small text-muted-foreground">{words.linkEarly}</p>
      ) : null}
      {others.length > 0 ? (
        <div className="-mb-2 flex flex-col items-center">
          {others.map((one) => (
            <Button key={one} variant="ghost" onClick={() => setWished(one)}>
              {words[one]}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Once, and before there is a link: whoever has one can come in. */
function Warning() {
  const words = text.fullAccess;
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="font-medium">{words.title}</p>
      <FullAccess />
      <Button variant="primary" className="max-sm:w-full" onClick={() => void setSettings({ knowsPhones: true })}>
        {words.yes}
      </Button>
    </div>
  );
}

const Loading = () => (
  <div role="status" aria-label={text.common.loading} className="skeleton mx-auto aspect-square w-full max-w-popup" />
);

/** A phone cannot come in yet. A code that leads nowhere would only cost its owner time. */
function FirstOutside({ way, onClose }: { way: Outside | undefined; onClose(): void }) {
  const words = text.devices;
  const [problem, setProblem] = useState<string>();
  const isOff = way?.step === "off";
  const go = async () => {
    try {
      if (isOff) await askOutside(() => openOutside(true));
      // What is left to do stands on the page underneath.
      onClose();
    } catch (error) {
      setProblem(problemText(error));
    }
  };
  return (
    <div className="flex flex-col items-start gap-4">
      <div>
        <p className="font-medium">{isOff ? words.firstTitle : words.notYetTitle}</p>
        <p className="mt-1 text-soft-foreground">{isOff ? words.firstText : words.notYetText}</p>
      </div>
      <Button variant="primary" onClick={() => void go()}>
        {isOff ? words.firstAction : words.notYetAction}
      </Button>
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {text.outside.failed(problem)}
        </p>
      )}
    </div>
  );
}

function Link({ kind, link, onMade }: { kind: Kind; link: Made | undefined; onMade(link: Made): void }) {
  const words = text.devices;
  const [problem, setProblem] = useState<string>();
  const now = useNow(1000);
  const begun = useRef(link !== undefined);
  const made = useRef(onMade);
  useEffect(() => {
    made.current = onMade;
  });

  const create = useCallback(async () => {
    setProblem(undefined);
    try {
      made.current({ ...(await createDeviceLink(kind === "phone" ? undefined : kind)), since: Date.now() });
    } catch (error) {
      setProblem(problemText(error));
    }
  }, [kind]);

  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void create();
  }, [create]);

  if (problem !== undefined) {
    return <Failure title={words.linkFailed} problem={problem} onRetry={() => void create()} />;
  }
  if (!link) return <Loading />;

  // The clock on this page ticks once a second, so right after the answer it is still a little behind.
  const left = Date.parse(link.expiresAt) - Math.max(now, link.since);
  if (left <= 0) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert" className="font-medium">
          {words.expired}
        </p>
        <Button variant="primary" onClick={() => void create()}>
          {words.newLink}
        </Button>
      </div>
    );
  }
  return (
    <>
      <p className="text-soft-foreground">{kind === "here" ? words.hereText : kind === "near" ? words.nearText : words.linkText}</p>
      {/* Other devices cannot reach the address of this Mac, so a code for their camera would only lead them astray */}
      {kind === "here" ? null : (
        <div className="mx-auto aspect-square w-full max-w-popup">
          <QrCode value={link.url} />
        </div>
      )}
      <div className="flex items-center gap-1 rounded-lg border bg-sunken py-0.5 ps-3.5 pe-0.5">
        <code className="min-w-0 flex-1 truncate font-mono text-small select-all">{link.url}</code>
        <CopyButton value={link.url} label={words.copyLink} />
      </div>
      <div className="text-small text-muted-foreground">
        <p className="tabular-nums">{words.validFor(countdown(left))}</p>
        {kind === "phone" ? <p>{text.fullAccess.short}</p> : null}
        <p>{kind === "phone" ? text.macs.sameLink : text.macs.sameLinkHere}</p>
      </div>
      {link.letters && link.lettersUntil ? (
        <Letters
          letters={link.letters}
          left={Date.parse(link.lettersUntil) - Math.max(now, link.since)}
          at={link.url}
          guest={link.guest === true}
          onGuest={(guest) => onMade({ ...link, guest })}
        />
      ) : null}
      {kind === "phone" && now - link.since > LONG ? <NobodyComes /> : null}
    </>
  );
}

interface LettersProps {
  letters: string;
  left: number;
  at: string;
  /** They bring an hour. This is said here and not over there: that computer may be anybody's. */
  guest: boolean;
  onGuest(guest: boolean): void;
}

/** For a computer that has no camera: they are typed there, at the address of this Mac. */
function Letters({ letters, left, at, guest, onGuest }: LettersProps) {
  const words = text.entrance;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  // The tick waits for the Mac: it must not say "in an hour" while the letters still bring somebody who stays.
  const change = async (next: boolean) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await lettersBring(next);
      onGuest(next);
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  if (left <= 0) return <p className="text-small text-pretty text-muted-foreground">{words.lettersOver}</p>;
  return (
    <div className="flex flex-col gap-1.5 border-t pt-4">
      <p className="text-small text-soft-foreground">{words.letters}</p>
      <p className="text-small wrap-anywhere select-all">{new URL(at).host}</p>
      <div className="flex items-center gap-1">
        <p className="font-mono text-heading font-semibold select-all">{letters}</p>
        <CopyButton value={letters} label={words.copyLetters} />
      </div>
      <p className="text-small text-muted-foreground tabular-nums">{words.lettersLeft(countdown(left))}</p>
      <TickLine on={guest} busy={busy} label={words.lettersGuest} hint={words.lettersGuestText} onChange={(on) => void change(on)} />
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Until its page has opened once the phone cannot say what is wrong, so whatever can be said stands here. */
function NobodyComes() {
  const { start, ...tried } = useTrial();
  const words = text.outside.trial;
  return (
    <div className="flex flex-col items-start gap-3 border-t pt-4">
      <p className="text-small text-soft-foreground">{text.devices.nobody}</p>
      {onThisMac() ? (
        <Button aria-disabled={tried.isTrying} onClick={() => void start()}>
          {words.action}
        </Button>
      ) : null}
      <WhatWasTried {...tried} />
    </div>
  );
}

/** Whoever comes while the link is open has come by it. */
function useNewDevice(): Device | undefined {
  const [joined, setJoined] = useState<Device>();
  const known = useRef<ReadonlySet<string>>(undefined);
  const asOf = useData((data) => data.devicesAsOf);
  useEffect(() => {
    let over = false;
    readDevices().then(
      (devices) => {
        if (over) return;
        const before = known.current;
        known.current ??= new Set(devices.map(({ id }) => id));
        const fresh = before && devices.find(({ id }) => !before.has(id));
        if (fresh) setJoined(fresh);
      },
      // The list on the page behind says it, and the link works all the same.
      () => {},
    );
    return () => {
      over = true;
    };
  }, [asOf]);
  return joined;
}
