import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { tryOutside } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Door, Trial } from "@/api/types";
import { useNow } from "@/lib/hooks";
import { clockWithSeconds, date, tenthsOfSeconds } from "@/lib/time";
import { text } from "@/text";
import { type State, Step } from "@/way/step";
import { SEEN } from "@/way/way";
import { findingOf } from "./trial";

/** Where Tailscale writes about its own troubles. */
const STATUS = "https://status.tailscale.com";

interface Tried {
  isTrying: boolean;
  trial?: Trial;
  at?: number;
  problem?: string;
}

/** The way from the other end: with one press the Mac goes through both doors as a phone would. */
export function useTrial() {
  const [tried, setTried] = useState<Tried>({ isTrying: false });
  const start = async () => {
    if (tried.isTrying) return;
    setTried({ isTrying: true });
    const seen = new Promise((resolve) => setTimeout(resolve, SEEN));
    const next: Omit<Tried, "isTrying"> = await tryOutside().then(
      (trial) => ({ trial }),
      (error) => ({ problem: problemText(error) }),
    );
    await seen;
    setTried({ isTrying: false, at: Date.now(), ...next });
  };
  return { ...tried, start };
}

const stateOf = (isTrying: boolean, isGood: boolean | undefined): State => (isTrying ? "going" : isGood ? "good" : "bad");

/** What came of it. `until` is when the sign-in ends, which no trial can feel. */
export function WhatWasTried({ isTrying, trial, at, problem, until }: Tried & { until?: string }) {
  const words = text.outside.trial;
  const now = useNow();
  const finding = trial && findingOf(trial);
  const doorState = (door: Door | undefined): State => (door?.why === "name" ? "unknown" : stateOf(isTrying, !!door?.took));
  const how = (door: Door | undefined) =>
    !door ? words.trying : door.took ? words.through(tenthsOfSeconds(door.took)) : words.door[door.why ?? "silence"];
  const [title, what] = isTrying
    ? [words.goingTitle, words.goingWhat]
    : finding
      ? [words.title[finding], words.what[finding]]
      : [undefined, undefined];
  return (
    <>
      {/* Here from the beginning, or whoever only listens would not hear what has come of it */}
      <p role="status" className="sr-only">
        {title ? `${title}. ${what}` : undefined}
      </p>
      {problem ? (
        <p role="alert" className="text-small text-danger">
          {text.outside.failed(problem)}
        </p>
      ) : null}
      {title ? (
        <div className="flex max-w-read flex-col gap-3 rounded-lg border bg-sunken px-3.5 py-3">
          <div aria-hidden="true">
            <p className="font-medium">{title}</p>
            <p className="mt-0.5 text-small text-soft-foreground">{what}</p>
          </div>
          <ol aria-label={words.steps} className="flex flex-col gap-1.5 text-small">
            <Step state={stateOf(isTrying, trial?.net)}>{isTrying ? words.net.going : words.net[trial?.net ? "good" : "bad"]}</Step>
            {/* Without a net there is nothing to be connected to, and one cross says where to begin */}
            <Step state={trial && !trial.net && !trial.relay ? "unknown" : stateOf(isTrying, !!trial?.relay)}>
              {isTrying ? words.relay.going : trial?.relay ? words.relay.good(trial.relay) : words.relay.bad}
            </Step>
            {until ? <Step state="good">{words.until(date(until, now))}</Step> : null}
            <Step state={doorState(trial?.outer)}>{words.outer(how(trial?.outer))}</Step>
            <Step state={doorState(trial?.inner)}>{words.inner(how(trial?.inner))}</Step>
          </ol>
          {finding === "only_inner" ? (
            <a
              href={STATUS}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-control w-fit items-center gap-1.5 text-small underline underline-offset-3 hover:text-foreground"
            >
              {words.status}
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
          {at ? <p className="text-small text-muted-foreground tabular-nums">{words.asked(clockWithSeconds(at))}</p> : null}
        </div>
      ) : null}
    </>
  );
}
