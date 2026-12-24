import { type FormEvent, type ReactNode, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { AskButton } from "@/face/ask-button";
import { knowsKeys } from "@/face/keys";
import { useAsking } from "@/face/use-asking";
import { ownKey } from "@/face/ways";
import { isInstalled, kindOf } from "@/lib/device";
import { codeOfLink } from "@/lib/link";
import { Calm } from "@/screens/calm";
import { useSession } from "@/state/session";
import { text } from "@/text";

/**
 * This browser is not connected. From outside there are two ways in: a link from the Mac, and the key that the person may
 * have already. The page on the Home Screen begins without the cookie of Safari but with its key, so there it comes first.
 */
export function StrangerScreen() {
  const outside = useSession(({ phase }) => phase === "link_or_face");
  const words = text.stranger;
  if (!outside) {
    return (
      <Calm title={words.title} lead={words.text}>
        <LinkForm />
      </Calm>
    );
  }
  if (!knowsKeys()) {
    return <Calm title={words.title} lead={words.noKeys[kindOf(navigator) === "other" ? "other" : "apple"]} />;
  }
  if (isInstalled()) {
    return (
      <Calm title={text.face.lockTitle} lead={words.installedText}>
        <WithKey />
        <Other title={words.lostKeyTitle} text={words.lostKeyText}>
          <LinkForm />
        </Other>
      </Calm>
    );
  }
  return (
    <Calm title={words.title} lead={words.fromOutside}>
      <LinkForm />
      <Other title={words.keyTitle} text={words.keyText}>
        <WithKey quiet />
      </Other>
    </Calm>
  );
}

/** The way for the rarer case. */
function Other({ title, text: why, children }: { title: string; text: string; children: ReactNode }) {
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

function WithKey({ quiet }: { quiet?: boolean }) {
  return <AskButton question={useAsking(ownKey)} quiet={quiet} />;
}

/**
 * Not a luxury: on an iPhone the page on the Home Screen keeps cookies of its own, and a link opened from the camera goes
 * to Safari, so there is no other way to bring it here.
 */
function LinkForm() {
  const [, navigate] = useLocation();
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = codeOfLink(link);
    if (code) navigate(`/connect#${code}`);
    else setProblem(text.stranger.notALink);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={text.stranger.linkLabel}
        value={link}
        onChange={(event) => {
          setLink(event.target.value);
          setProblem(undefined);
        }}
        problem={problem}
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      <Button type="submit" disabled={!link.trim()}>
        {text.stranger.go}
      </Button>
    </form>
  );
}
