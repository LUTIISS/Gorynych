import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { enter, enterWithLetters, waitForYes } from "@/api/calls";
import { isRefusal, Problem, problemText } from "@/api/request";
import type { LetIn, Ticket, WhyNot } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { TickSign } from "@/components/ui/tick";
import { askWhatIsLost } from "@/entrance/guest";
import { knowsKeys } from "@/face/keys";
import { kindOf } from "@/lib/device";
import { useNow } from "@/lib/hooks";
import { codeOfLink } from "@/lib/link";
import { countdown, span } from "@/lib/time";
import { Calm } from "@/screens/calm";
import { arrive } from "@/state/session";
import { text } from "@/text";

/** As many as the Mac shows beside a link, with or without the gap. */
const LETTERS = 8;
const areLetters = (words: string) => words.replace(/[\s-]/g, "").length === LETTERS && !/[/#:.]/.test(words);

/** What a yes brings: an hour here, or a link that leads on to a key. */
function useLetIn() {
  const [, navigate] = useLocation();
  return async ({ code }: LetIn, byCode = false) => {
    if (byCode) askWhatIsLost.set(true);
    if (code) navigate(`/connect#${code}`);
    else await arrive();
  };
}

/** A computer of somebody else is forgotten in an hour unless the person says otherwise. A phone is mostly his own. */
export function useAsGuest() {
  const isOnlyGuest = !knowsKeys();
  const [guest, setGuest] = useState(kindOf(navigator) === "other");
  return { guest: guest || isOnlyGuest, setGuest, isOnlyGuest };
}

type AsGuest = ReturnType<typeof useAsGuest>;

/** The whole line is the tick, so that nobody has to aim at a small box. */
export function ForAnHour({ guest, setGuest, isOnlyGuest }: AsGuest) {
  const words = text.entrance.wayIn;
  const hint = useId();
  if (isOnlyGuest) return <p className="text-small text-pretty text-muted-foreground">{words.onlyGuest}</p>;
  return (
    <label className="relative -mx-2 flex cursor-pointer gap-3 rounded-lg px-2 py-2 hover:bg-hover">
      <input
        type="checkbox"
        checked={guest}
        aria-describedby={hint}
        onChange={(event) => setGuest(event.target.checked)}
        className="peer sr-only"
      />
      <span className="flex h-[1lh] items-center rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
        <TickSign on={guest} />
      </span>
      <span className="min-w-0">
        {words.guest}
        <span id={hint} className="block text-small text-muted-foreground">
          {words.guestText}
        </span>
      </span>
    </label>
  );
}

/**
 * Eight letters from a connected device, or the link itself: a link opened from the camera goes to Safari, and the page on the Home Screen has
 * no other way to get it. On the Mac itself (`isHere`) nobody has to type letters.
 */
export function LettersOrLink({ guest, isHere = false }: { guest: boolean; isHere?: boolean }) {
  const words = text.entrance.wayIn;
  const [, navigate] = useLocation();
  const goIn = useLetIn();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (isHere || !areLetters(typed)) {
      const code = codeOfLink(typed);
      if (code) navigate(`/connect#${code}`);
      else setProblem(isHere ? text.stranger.notALink : words.notLetters);
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      await goIn(await enterWithLetters(typed, guest));
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={isHere ? text.stranger.linkLabel : words.lettersLabel}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setProblem(undefined);
        }}
        problem={problem}
        autoComplete="off"
        autoCapitalize={isHere ? "none" : "characters"}
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      <Button type="submit" disabled={!typed.trim() || busy}>
        {busy ? words.going : text.stranger.go}
      </Button>
    </form>
  );
}

/** What is waited for after the right password, with the number that has to be pressed on a device. */
export interface Asks {
  ticket: Ticket;
  /** If the phone is not at hand after all, a code can be typed without typing the password again. */
  password: string;
}

interface WithPasswordProps {
  guest: boolean;
  onAsks(asks: Asks): void;
  /** Coming back from the number: only the code is still to be typed, and this leads to all the other ways. */
  password?: string;
  onBack?(): void;
}

export function WithPassword({ guest, onAsks, password: before = "", onBack }: WithPasswordProps) {
  const words = text.entrance.wayIn;
  const goIn = useLetIn();
  const [password, setPassword] = useState(before);
  const [code, setCode] = useState("");
  const [hasCode, setHasCode] = useState(onBack !== undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [until, setUntil] = useState<number>();
  const now = useNow(1000);
  const rests = until !== undefined && until > now ? until - now : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const said = await enter(password, hasCode ? code : "", guest);
      if (said.asks) onAsks({ ticket: said.asks, password });
      else await goIn(said, true);
    } catch (error) {
      setProblem(problemText(error));
      setUntil(error instanceof Problem && error.wait !== undefined ? Date.now() + error.wait * 1000 : undefined);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {/* A program that keeps passwords wants to know whose this one is. Nobody types it, so nobody sees it. */}
      <input type="text" name="username" autoComplete="username" value={window.location.host} readOnly hidden />
      <Field
        label={words.password}
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setProblem(undefined);
        }}
        problem={hasCode ? undefined : problem}
        enterKeyHint={hasCode ? "next" : "go"}
      />
      {hasCode ? (
        <Field
          label={words.code}
          hint={words.codeHint}
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setProblem(undefined);
          }}
          problem={problem}
          className="[&_input]:font-mono"
          autoFocus={onBack !== undefined}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
        />
      ) : null}
      {rests !== undefined && !hasCode ? (
        <p role="status" className="text-small text-pretty text-muted-foreground tabular-nums">
          {words.wait(span(Math.max(rests, 60_000)))}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
        <Button type="submit" disabled={!password || busy || (hasCode && !code.trim())}>
          {busy ? words.going : words.go}
        </Button>
        {onBack ? (
          <Button variant="ghost" onClick={onBack}>
            {words.others}
          </Button>
        ) : (
          <Button
            variant="ghost"
            onClick={() => {
              setHasCode(!hasCode);
              setProblem(undefined);
            }}
          >
            {hasCode ? words.hasPhone : words.noPhone}
          </Button>
        )}
      </div>
    </form>
  );
}

/** After a break of the line it is asked again a moment later. */
const PAUSE = 2000;

/** The number for the question that is open on the devices now, until one of them has answered. */
export function NumberForThePhone({ asks, onCode, onEnd }: { asks: Asks; onCode(): void; onEnd(why: WhyNot): void }) {
  const words = text.entrance.wayIn;
  const goIn = useLetIn();
  const now = useNow(1000);
  const { ticket, number, endsAt } = asks.ticket;
  const ends = useRef(onEnd);
  const goes = useRef(goIn);
  useEffect(() => {
    [ends.current, goes.current] = [onEnd, goIn];
  });
  useEffect(() => {
    const call = new AbortController();
    const listen = async () => {
      while (!call.signal.aborted) {
        try {
          const said = await waitForYes(ticket, call.signal);
          if (call.signal.aborted || said.state === "waits") continue;
          return said.state ? ends.current(said.state) : await goes.current(said);
        } catch (error) {
          if (call.signal.aborted) return;
          // Nobody knows that ticket any more: the time was over while the line was broken, or Gorynych has begun anew.
          if (isRefusal(error)) return ends.current("late");
          await new Promise((resolve) => setTimeout(resolve, PAUSE));
        }
      }
    };
    void listen();
    return () => call.abort();
  }, [ticket]);
  return (
    <Calm title={words.asksTitle} lead={words.asksText}>
      <p className="rounded-xl border bg-card py-6 text-center text-number font-semibold tabular-nums">
        <span aria-hidden="true">{number}</span>
        <span className="sr-only">{words.number(number)}</span>
      </p>
      <p className="-mt-3 text-center text-small text-muted-foreground tabular-nums">
        {words.left(countdown(Date.parse(endsAt) - now))}
      </p>
      <Other title={words.noPhoneTitle} text={words.noPhoneText}>
        <Button className="self-start max-sm:w-full" onClick={onCode}>
          {words.enterCode}
        </Button>
      </Other>
    </Calm>
  );
}

/** Nobody was let in, and why. */
export function NotLetIn({ why, onAgain }: { why: WhyNot; onAgain(): void }) {
  const words = text.entrance.wayIn;
  return (
    <Calm title={words.no[why].title} lead={words.no[why].text}>
      <Button variant="primary" className="self-start max-sm:w-full" onClick={onAgain}>
        {words.again}
      </Button>
    </Calm>
  );
}

/** The way for the rarer case. */
export function Other({ title, text: why, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t pt-6">
      <div>
        <h2 className="font-medium">{title}</h2>
        <p className="mt-1 text-small text-pretty text-soft-foreground">{why}</p>
      </div>
      {children}
    </section>
  );
}
