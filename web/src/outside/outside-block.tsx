import { Check, ChevronRight, ExternalLink, Unlink } from "lucide-react";
import { useId, useState } from "react";
import { forgetOutside, openOutside } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Outside } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { MoreButton } from "@/components/ui/menu";
import { Pill } from "@/components/ui/pill";
import { Switch } from "@/components/ui/switch";
import { PasswordOffer } from "@/entrance/entrance-settings";
import { onThisMac } from "@/lib/link";
import { EndsSoon } from "@/outside/ends-soon";
import { LastDay } from "@/outside/last-day";
import { useTrial, WhatWasTried } from "@/outside/try-the-way";
import { mayGetThrough } from "@/outside/use-outside";
import { useOverlay } from "@/lib/overlay";
import { useApp } from "@/settings/app-settings";
import { Line } from "@/settings/parts";
import { showNotice } from "@/state/notice";
import { askOutside } from "@/state/outside";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { text } from "@/text";

/** The way to this Mac for a phone. It is opened here, and only here: a phone would saw off the branch it sits on. */
export function OutsideBlock({ way }: { way: Outside }) {
  const name = useId();
  if (way.step === "missing") return null;
  if (!onThisMac()) return <Elsewhere way={way} />;
  return (
    <section aria-labelledby={name} className="rounded-xl border bg-card p-4 md:p-5">
      {way.step === "off" ? <Offer name={name} /> : <Opened name={name} way={way} />}
      {/* It goes on by itself while the person is on another page, and whoever only listens hears that, too */}
      <p role="status" className="sr-only">
        {inShort(way)}
      </p>
    </section>
  );
}

/** Where things are, in a few words. */
function inShort({ step }: Outside): string | undefined {
  const words = text.outside;
  switch (step) {
    case "sign_in":
      return words.signIn;
    case "allow":
      return words.allow;
    case "approve":
      return words.approve;
    case "opening":
      return words.opening;
    case "open":
      return `${words.title}: ${words.isOpen}`;
    case "broken":
      return words.broken;
    default:
      return undefined;
  }
}

/** Sends a wish to the Mac. What comes of it is told by the answer and then by the stream. */
function useWish() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const wish = async (ask: () => Promise<Outside>, done?: () => void) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await askOutside(ask);
      done?.();
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  const said =
    problem === undefined ? null : (
      <p role="alert" className="text-small text-danger">
        {text.outside.failed(problem)}
      </p>
    );
  return { busy, wish, said };
}

function Offer({ name }: { name: string }) {
  const words = text.outside;
  const { busy, wish, said } = useWish();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 id={name} className="text-title font-semibold text-balance">
          <span className="sr-only">{words.title}. </span>
          {words.offer} <Pill className="align-middle">{words.beta}</Pill>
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
      <p className="max-w-read text-soft-foreground">{text.fullAccess.offer}</p>
      <p className="text-small text-muted-foreground">{words.needs}</p>
      <Button variant="primary" className="self-start max-sm:w-full" disabled={busy} onClick={() => void wish(() => openOutside(true))}>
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

/** Open, or on the way there. */
function Opened({ name, way }: { name: string; way: Outside }) {
  const words = text.outside;
  const overlay = useOverlay();
  const { busy, wish, said } = useWish();
  const [leaving, setLeaving] = useState(false);
  const { start, ...tried } = useTrial();
  const isOpen = way.step === "open";
  const until = way.step === "open" ? way.until : undefined;
  const isSetUp = isOpen || way.step === "broken";
  return (
    <div className="flex flex-col gap-4">
      <div className="-my-1.5 -me-2 flex min-h-control items-center gap-2">
        <h2 id={name} className="text-title font-semibold">
          {words.title}
        </h2>
        <Pill>{words.beta}</Pill>
        {isOpen ? <Pill tone="success">{words.isOpen}</Pill> : null}
        {isSetUp || way.step === "opening" ? (
          <MoreButton
            label={words.more}
            groups={[[{ label: words.forget, icon: Unlink, run: () => setLeaving(true), danger: true }]]}
            className="ms-auto"
          />
        ) : null}
      </div>
      {way.step === "open" ? <Address>{way.address}</Address> : null}
      {until ? <EndsSoon until={until} /> : null}
      {way.step === "broken" ? (
        <div>
          <p>{words.broken}</p>
          <p className="mt-1 text-small text-muted-foreground wrap-anywhere">{words.because(way.problem)}</p>
        </div>
      ) : null}
      {isSetUp ? <LastDay way={way} /> : null}
      {isSetUp ? <Lasting /> : <Steps way={way} />}
      <div className="flex flex-wrap gap-2">
        {isOpen ? (
          <Button variant="primary" onClick={() => overlay.open("device-link")}>
            {words.connectPhone}
          </Button>
        ) : null}
        {isSetUp ? (
          <Button aria-disabled={tried.isTrying} onClick={() => void start()}>
            {words.trial.action}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          className={isSetUp ? undefined : "-ms-4"}
          disabled={busy}
          onClick={() => void wish(() => openOutside(false), isSetUp ? () => showNotice(words.closed) : undefined)}
        >
          {isSetUp ? words.close : text.common.cancel}
        </Button>
      </div>
      {said}
      {isSetUp ? <WhatWasTried {...tried} until={until} /> : null}
      {isOpen ? <PasswordOffer /> : null}
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={words.forgetTitle}
        text={words.forgetText}
        action={words.forgetAction}
        onConfirm={() => askOutside(forgetOutside)}
      />
    </div>
  );
}

/** What the way needs to last while nobody is at the Mac. */
function Lasting() {
  const words = text.outside;
  const isAwake = useSetting("awake", unlessNo);
  const { facts, openAtLogin } = useApp();
  // Whoever has it on already does not need to read about it here. Pressed, it stays where the finger is.
  const [isTouched, setTouched] = useState(false);
  const atLogin = facts?.window?.atLogin;
  return (
    <div className="flex flex-col gap-3">
      {/* The usual thing, but it costs power, so it is said and can be ended */}
      <Line id="awake">
        <Switch
          label={words.awake}
          hint={words.awakeHint}
          on={isAwake}
          onChange={(on) => void setSettings({ awake: on ? null : false })}
        />
      </Line>
      {atLogin === false || (atLogin && isTouched) ? (
        <Switch
          label={words.atLogin}
          hint={words.atLoginHint}
          on={atLogin}
          onChange={(on) => {
            setTouched(true);
            openAtLogin(on);
          }}
        />
      ) : null}
    </div>
  );
}

function Address({ children }: { children: string }) {
  return (
    <div className="flex max-w-read items-center gap-1 rounded-lg border bg-sunken py-0.5 ps-3.5 pe-0.5">
      <code className="min-w-0 flex-1 truncate font-mono text-small select-all">{children}</code>
      <CopyButton value={children} label={text.outside.copyAddress} />
    </div>
  );
}

/** Which of the three things to do it is about. */
const places: Partial<Record<Outside["step"], number>> = { starting: 1, sign_in: 1, approve: 2, allow: 2, opening: 3 };

/** All three from the beginning, so that one knows how much there is. Each goes on by itself when the last one is done. */
function Steps({ way }: { way: Outside }) {
  const words = text.outside;
  const { step } = way;
  const current = places[step] ?? 1;
  const stateOf = (place: number) => (place === current ? "now" : place < current ? "done" : "next");
  return (
    <ol aria-label={words.steps} className="flex flex-col gap-4">
      <Step number={1} state={stateOf(1)} title={current === 1 ? words.signIn : words.signedIn}>
        {step === "starting" ? <Soon>{words.signInSoon}</Soon> : null}
        {step === "sign_in" ? (
          <There url={way.url} action={words.signInOpen}>
            {words.signInText}
          </There>
        ) : null}
      </Step>
      <Step
        number={2}
        state={stateOf(2)}
        title={step === "approve" ? words.approve : step === "allow" ? words.allow : words.allowed}
      >
        {step === "allow" ? (
          <There url={way.url} action={words.allowOpen}>
            {words.allowText}
          </There>
        ) : null}
        {step === "approve" ? (
          <There url={way.url} action={words.approveOpen}>
            {words.approveText}
          </There>
        ) : null}
      </Step>
      <Step number={3} state={stateOf(3)} title={current === 3 ? words.opening : words.address}>
        {step === "opening" ? (
          <>
            <code className="-mt-2 truncate font-mono text-small text-soft-foreground select-all">{way.address}</code>
            <Soon>{words.openingText}</Soon>
            <Missing way={way} />
          </>
        ) : null}
      </Step>
    </ol>
  );
}

/**
 * What the address is still waiting for. The Mac may be the last to know that it works, behind a VPN or another resolver of
 * names, so a phone can be tried at once: the first one that gets through ends the waiting.
 */
function Missing({ way }: { way: Extract<Outside, { step: "opening" }> }) {
  const words = text.outside;
  const overlay = useOverlay();
  if (!way.why) return null;
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="text-small text-muted-foreground">
        <p>{words.openingWhy[way.why]}</p>
        {way.problem && way.why !== "name" ? <p className="mt-1 wrap-anywhere">{words.because(way.problem)}</p> : null}
      </div>
      {mayGetThrough(way) ? <Button onClick={() => overlay.open("device-link")}>{words.tryPhone}</Button> : null}
    </div>
  );
}

/** Something to be done on a page of somebody else. */
function There({ url, action, children }: { url: string; action: string; children: string }) {
  return (
    <>
      <p className="-mt-2 text-small text-muted-foreground">{children}</p>
      <Button asChild variant="primary" className="self-start">
        <a href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink />
          {action}
        </a>
      </Button>
      <Soon>{text.outside.waits}</Soon>
    </>
  );
}

function Soon({ children }: { children: string }) {
  return (
    <p className="flex items-center gap-2.5 text-small text-muted-foreground">
      <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
      {children}
    </p>
  );
}

/** On a phone it is only seen how things are. */
function Elsewhere({ way }: { way: Outside }) {
  const words = text.outside;
  return (
    <section aria-label={words.title} className="flex flex-col gap-1 rounded-xl border bg-card px-4 py-3.5">
      <h2 className="flex items-center gap-2 font-medium">
        {words.title}
        {way.step === "open" ? <Pill tone="success">{words.isOpen}</Pill> : null}
      </h2>
      {"address" in way ? <p className="truncate font-mono text-small text-soft-foreground">{way.address}</p> : null}
      <p className="text-small text-muted-foreground">{words.onlyOnMac}</p>
      <div className="mt-2 empty:hidden">
        <LastDay way={way} />
      </div>
    </section>
  );
}
