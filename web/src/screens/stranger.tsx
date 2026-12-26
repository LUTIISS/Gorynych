import { useState } from "react";
import type { WhyNot } from "@/api/types";
import { type Asks, LettersOrLink, NotLetIn, NumberForThePhone, Other, useAsGuest, WithPassword } from "@/entrance/ways-in";
import { AskButton } from "@/face/ask-button";
import { knowsKeys } from "@/face/keys";
import { useAsking } from "@/face/use-asking";
import { ownKey } from "@/face/ways";
import { isInstalled, kindOf } from "@/lib/device";
import { Calm } from "@/screens/calm";
import { useSession } from "@/state/session";
import { text } from "@/text";

/**
 * This browser is not connected. On this Mac a link is all that it needs. From outside there are more ways: a link or its letters, the
 * password, and the key that the person may have already. The page on the Home Screen begins without the cookie of Safari but with its key, so
 * there that comes first.
 */
export function StrangerScreen() {
  const outside = useSession(({ phase }) => phase === "link_or_face");
  const words = text.stranger;
  if (outside) return <FromOutside />;
  return (
    <Calm title={words.title} lead={words.text}>
      <LettersOrLink isHere />
    </Calm>
  );
}

/** Where the person is after the password. The rest of the page gives way to it. */
type Stage = { at: "ways" } | { at: "asks"; asks: Asks } | { at: "code"; password: string } | { at: "no"; why: WhyNot };

function FromOutside() {
  const words = text.stranger;
  const asGuest = useAsGuest();
  const [stage, setStage] = useState<Stage>({ at: "ways" });
  if (stage.at === "asks") {
    const { asks } = stage;
    return (
      <NumberForThePhone
        asks={asks}
        onCode={() => setStage({ at: "code", password: asks.password })}
        onEnd={(why) => setStage({ at: "no", why })}
      />
    );
  }
  const toWays = () => setStage({ at: "ways" });
  if (stage.at === "no") return <NotLetIn why={stage.why} onAgain={toWays} />;
  const onAsks = (asks: Asks) => setStage({ at: "asks", asks });
  if (stage.at === "code") {
    return (
      <Calm title={text.entrance.wayIn.codeTitle} lead={text.entrance.wayIn.codeText}>
        <WithPassword asGuest={asGuest} password={stage.password} onBack={toWays} onAsks={onAsks} />
      </Calm>
    );
  }

  const password = (
    <Other title={text.entrance.wayIn.title} text={text.entrance.wayIn.text}>
      <WithPassword asGuest={asGuest} onAsks={onAsks} />
    </Other>
  );
  const kind = kindOf(navigator);
  if (isInstalled() && knowsKeys()) {
    return (
      <Calm title={text.face.lockTitle} lead={words.installedText}>
        <WithKey />
        <Other title={words.lostKeyTitle} text={words.lostKeyText}>
          <LettersOrLink />
        </Other>
        {password}
      </Calm>
    );
  }
  // In a browser inside another app there is no key and never will be. On an iPhone the way out is Safari.
  const lead = !knowsKeys() && kind !== "other" ? words.noKeys : kind === "other" ? text.entrance.wayIn.fromComputer : words.fromOutside;
  return (
    <Calm title={words.title} lead={lead}>
      <LettersOrLink guest={asGuest.isOnlyGuest} />
      {password}
      {/* It holds for both ways above */}
      {asGuest.isOnlyGuest ? <p className="text-small text-pretty text-muted-foreground">{text.entrance.wayIn.onlyGuest}</p> : null}
      {knowsKeys() ? (
        <Other title={words.keyTitle} text={words.keyText}>
          <WithKey quiet />
        </Other>
      ) : null}
    </Calm>
  );
}

function WithKey({ quiet }: { quiet?: boolean }) {
  return <AskButton question={useAsking(ownKey)} quiet={quiet} />;
}
