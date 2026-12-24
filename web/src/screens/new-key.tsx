import { useEffect, useState } from "react";
import { AskButton } from "@/face/ask-button";
import { canRecognize } from "@/face/keys";
import { useAsking } from "@/face/use-asking";
import { newKey } from "@/face/ways";
import { becomesApp, kindOf } from "@/lib/device";
import { Calm } from "@/screens/calm";
import { text } from "@/text";

/** How many screens there are between the link and the chats. */
export const allSteps = () => (becomesApp() ? 3 : 2);

/** The link was good. From outside it is not enough: the device makes a key that only the person can use. */
export function NewKeyScreen() {
  const kind = kindOf(navigator);
  const able = useAbleToRecognize();
  const question = useAsking(newKey);
  return (
    <Calm step={text.connect.step(2, allSteps())} title={text.face.newTitle} lead={text.face.newText[kind]}>
      {able ? null : (
        <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">
          {text.face.problem.noLock[kind === "iphone" ? "iphone" : "other"]}
        </p>
      )}
      <AskButton question={question} />
    </Calm>
  );
}

/** False when neither a face nor a code is set up here. It is looked at again when the person comes back from there. */
function useAbleToRecognize(): boolean {
  const [able, setAble] = useState(true);
  useEffect(() => {
    const look = () => void canRecognize().then(setAble, () => {});
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  return able;
}
