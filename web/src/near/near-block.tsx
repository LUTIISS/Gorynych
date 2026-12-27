import { Check, ChevronRight, House, Send, Unlink } from "lucide-react";
import { useId, useState } from "react";
import { airDropNear, forgetNear, nearHere, openNear } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Near } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { QrCode } from "@/components/qr";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { MoreButton } from "@/components/ui/menu";
import { Pill } from "@/components/ui/pill";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { useOverlay } from "@/lib/overlay";
import { ago } from "@/lib/time";
import { useApp } from "@/settings/app-settings";
import { askNear } from "@/state/near";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** The way for a phone in the network at home. Like the one outside it is opened only on the Mac itself. */
export function NearBlock({ way }: { way: Near }) {
  const name = useId();
  const words = text.near;
  if (way.near === "missing") return null;
  if (!onThisMac()) {
    // On a phone it is only seen how things are, and one that is switched off is no news there.
    return way.near === "off" ? null : (
      <section aria-label={words.title} className="flex flex-col gap-1 rounded-xl border bg-card px-4 py-3.5">
        <Title words={words.title} isOpen={way.near === "open"} />
        <p className="text-small text-muted-foreground">{words.onlyOnMac}</p>
      </section>
    );
  }
  return (
    <section aria-labelledby={name} className="rounded-xl border bg-card p-4 md:p-5">
      {way.near === "off" ? <Offer name={name} /> : <Opened name={name} way={way} />}
    </section>
  );
}

const Title = ({ id, words, isOpen }: { id?: string; words: string; isOpen: boolean }) => (
  <>
    <h2 id={id} className="flex items-center gap-2 text-title font-semibold">
      {words}
    </h2>
    {isOpen ? <Pill tone="success">{text.near.isOpen}</Pill> : null}
  </>
);

/** Sends a wish to the Mac. What comes of it is told by the answer and then by the stream. */
function useWish() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const wish = async (ask: () => Promise<Near>, done?: () => void) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await askNear(ask);
      done?.();
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  const said = problem === undefined ? null : (
    <p role="alert" className="text-small text-danger">
      {text.near.failed(problem)}
    </p>
  );
  return { busy, wish, said };
}

function Offer({ name }: { name: string }) {
  const words = text.near;
  const { busy, wish, said } = useWish();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 id={name} className="text-title font-semibold text-balance">
          <span className="sr-only">{words.title}. </span>
          {words.offer}
        </h2>
        <p className="mt-1 text-soft-foreground">{words.offerText}</p>
      </div>
      <ul className="flex flex-col gap-1.5">
        {words.facts.map((fact) => (
          <li key={fact} className="flex gap-2.5">
            <Check className="mt-1 size-4 shrink-0 text-success" />
            <span className="min-w-0">{fact}</span>
          </li>
        ))}
      </ul>
      <p className="text-small text-muted-foreground">{words.needs}</p>
      <Button className="self-start max-sm:w-full" disabled={busy} onClick={() => void wish(() => openNear(true))}>
        {words.turnOn}
      </Button>
      {said}
      <details className="group text-small">
        <summary className="flex min-h-control w-fit list-none items-center gap-1.5 rounded-md text-muted-foreground transition-colors duration-150 hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 transition-transform duration-150 group-open:rotate-90" />
          {words.how}
        </summary>
        <ul className="flex max-w-read flex-col gap-2 ps-5.5 text-soft-foreground">
          {words.howText.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Opened({ name, way }: { name: string; way: Near }) {
  const words = text.near;
  const now = useNow();
  const { busy, wish, said } = useWish();
  const [leaving, setLeaving] = useState(false);
  const isOpen = way.near === "open";
  const [title, more] = {
    starting: [words.starting],
    elsewhere: [words.elsewhere, words.elsewhereText],
    offline: [words.offline, words.offlineText],
    broken: [words.broken, way.problem && text.outside.because(way.problem)],
  }[way.near as "starting" | "elsewhere" | "offline" | "broken"] ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div className="-my-1.5 -me-2 flex min-h-control items-center gap-2">
        <Title id={name} words={words.title} isOpen={isOpen} />
        <MoreButton
          label={words.more}
          groups={[[{ label: words.forget, icon: Unlink, run: () => setLeaving(true), danger: true }]]}
          className="ms-auto"
        />
      </div>
      <div role="status" className="empty:hidden">
        {title ? <p>{title}</p> : null}
        {more ? <p className="mt-1 text-small text-muted-foreground wrap-anywhere">{more}</p> : null}
      </div>
      {way.address ? (
        <>
          <div className="flex max-w-read items-center gap-1 rounded-lg border bg-sunken py-0.5 ps-3.5 pe-0.5">
            <code className="min-w-0 flex-1 truncate font-mono text-small select-all">{way.address}</code>
            <CopyButton value={way.address} label={words.copyAddress} />
          </div>
          <ToDo way={way} />
          {way.came ? <p className="text-small text-muted-foreground">{words.came(ago(way.came, now))}</p> : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {way.near === "elsewhere" ? (
          <Button disabled={busy} onClick={() => void wish(nearHere)}>
            <House />
            {words.here}
          </Button>
        ) : null}
        <Button variant="ghost" className={way.near === "elsewhere" ? undefined : "-ms-4"} disabled={busy} onClick={() => void wish(() => openNear(false), () => showNotice(words.closed))}>
          {words.close}
        </Button>
      </div>
      {said}
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={words.forgetTitle}
        text={words.forgetText}
        action={words.forgetAction}
        onConfirm={() => askNear(forgetNear)}
      />
    </div>
  );
}

/** What there is to do with a phone: once so that it knows this Mac, and then the link as everywhere. */
function ToDo({ way }: { way: Near }) {
  const words = text.near;
  const overlay = useOverlay();
  const { facts } = useApp();
  const [isShown, setShown] = useState(false);
  const canAirDrop = facts?.window !== undefined;
  const airDrop = async () => {
    try {
      await airDropNear();
    } catch (error) {
      showNotice(words.airDropFailed(problemText(error)));
    }
  };
  return (
    <ol aria-label={words.steps} className="flex flex-col gap-4">
      <Step number={1} title={words.meet}>
        <p className="-mt-2 text-small text-pretty text-muted-foreground">{canAirDrop ? words.meetText : words.byCameraText}</p>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {canAirDrop ? (
            <Button onClick={() => void airDrop()}>
              <Send />
              {words.airDrop}
            </Button>
          ) : null}
          {isShown ? null : (
            <Button variant={canAirDrop ? "ghost" : "secondary"} onClick={() => setShown(true)}>
              {words.byCamera}
            </Button>
          )}
        </div>
        {isShown && way.steps ? (
          <div className="flex flex-col gap-3">
            {canAirDrop ? <p className="text-small text-pretty text-muted-foreground">{words.byCameraText}</p> : null}
            <div className="aspect-square w-full max-w-60">
              <QrCode value={way.steps} label={words.qr} />
            </div>
            <code className="font-mono text-small break-all select-all">{way.steps}</code>
          </div>
        ) : null}
        {way.mark ? <p className="text-small text-pretty text-muted-foreground">{words.mark(way.mark)}</p> : null}
      </Step>
      <Step number={2} title={words.join}>
        <p className="-mt-2 text-small text-pretty text-muted-foreground">{words.joinText}</p>
        <Button className="self-start" onClick={() => overlay.open("device-link")}>
          {words.connect}
        </Button>
      </Step>
    </ol>
  );
}
