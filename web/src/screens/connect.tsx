import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { hello, pair } from "@/api/calls";
import { Problem, problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { guessDeviceName } from "@/lib/device";
import { codeOfLink } from "@/lib/link";
import { Calm } from "@/screens/calm";
import { connectSession } from "@/state/session";
import { text } from "@/text";

type Stage = "looking" | "form" | "already" | "bad";

/** Where a connection link leads. The code is after the hash, so only this page sees it. */
export function ConnectScreen() {
  const [, navigate] = useLocation();
  const [code, setCode] = useState(() => codeOfLink(window.location.hash));
  const [stage, setStage] = useState<Stage>("looking");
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
      ({ connected }) => setStage(connected ? "already" : "form"),
      () => setStage("form"),
    );
  }, []);

  const enter = useCallback(() => {
    connectSession();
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
      enter();
    } catch (error) {
      if (error instanceof Problem && error.code !== "no_connection") {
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
        <Button variant="primary" className="self-start" onClick={enter}>
          {text.chat.toChats}
        </Button>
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
  return (
    <Calm title={text.connect.title} lead={text.connect.text}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label={text.connect.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
          problem={problem}
          maxLength={60}
          autoComplete="off"
          enterKeyHint="go"
        />
        <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
          {busy ? text.connect.going : text.connect.go}
        </Button>
      </form>
    </Calm>
  );
}
