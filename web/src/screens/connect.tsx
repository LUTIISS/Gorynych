import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { hello, pair } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Needs } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { FullAccess } from "@/components/full-access";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { knowsKeys } from "@/face/keys";
import { guessDeviceName, kindOf } from "@/lib/device";
import { codeOfLink } from "@/lib/link";
import { Calm } from "@/screens/calm";
import { allSteps } from "@/screens/new-key";
import { arrive } from "@/state/session";
import { text } from "@/text";

type Stage = "looking" | "form" | "already" | "bad";

/** Where a connection link leads. The code is after the hash, so only this page sees it. */
export function ConnectScreen() {
  const [, navigate] = useLocation();
  const [code, setCode] = useState(() => codeOfLink(window.location.hash));
  const [stage, setStage] = useState<Stage>("looking");
  /** Not null from outside. There the link is only the first step. */
  const [needs, setNeeds] = useState<Needs | null>(null);
  const [name, setName] = useState(() => guessDeviceName(navigator));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  // A second link opened in the same tab changes only the part after the hash.
  useEffect(() => {
    const onHash = () => {
      setCode(codeOfLink(window.location.hash));
      setProblem(undefined);
      setStage("form");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    hello().then(
      ({ connected, needs }) => {
        setNeeds(needs);
        // Only the face is missing, and it is asked for where the chats are.
        setStage(connected || needs === "show_face" ? "already" : "form");
      },
      () => setStage("form"),
    );
  }, []);

  const enter = useCallback(async () => {
    await arrive();
    // Takes the place of the link in the history, so the code is not left behind.
    navigate("/", { replace: true });
  }, [navigate]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!code || !name.trim() || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await pair(code, name.trim());
      await enter();
    } catch (error) {
      if (isRefusal(error)) {
        window.history.replaceState(null, "", "/connect");
        setStage("bad");
      }
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  if (stage === "looking") return <Calm title={text.connect.title} />;
  if (stage === "already") {
    return (
      <Calm title={text.connect.already} lead={text.connect.alreadyText}>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void enter()}>
            {text.chat.toChats}
          </Button>
          {/* The key may be lost, and then the link is the only way */}
          {needs === "show_face" && code ? (
            <Button onClick={() => setStage("form")}>{text.connect.anew}</Button>
          ) : null}
        </div>
      </Calm>
    );
  }
  if (stage === "bad") {
    return (
      <Calm title={text.connect.badLink} lead={problem}>
        <Button asChild className="self-start">
          <Link href="/">{text.connect.otherLink}</Link>
        </Button>
      </Calm>
    );
  }
  if (!code) return <Calm title={text.connect.noCode} lead={text.connect.noCodeText} />;
  // Said before the link is spent: a browser inside another app could not take the next step.
  if (needs !== null && !knowsKeys()) {
    const title = text.connect.otherBrowser[kindOf(navigator) === "other" ? "other" : "apple"];
    return (
      <Calm title={title} lead={text.connect.otherBrowserText}>
        <CopyButton value={window.location.href} label={text.connect.copyLink} worded className="self-start" />
      </Calm>
    );
  }
  // A browser on the Mac itself gets nothing that is not there already.
  const isFar = needs !== null;
  return (
    <Calm
      step={isFar ? text.connect.step(1, allSteps()) : undefined}
      title={text.connect.title}
      lead={isFar ? text.fullAccess.titleThere : text.connect.text}
    >
      {isFar ? <FullAccess /> : null}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label={text.connect.name}
          hint={isFar ? text.connect.text : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
          problem={problem}
          maxLength={60}
          autoComplete="off"
          enterKeyHint="go"
        />
        <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
          {busy ? text.connect.going : isFar ? text.fullAccess.yes : text.connect.go}
        </Button>
      </form>
    </Calm>
  );
}
