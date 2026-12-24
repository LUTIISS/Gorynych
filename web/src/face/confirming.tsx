import { Dialog } from "@/components/ui/dialog";
import { AskButton } from "@/face/ask-button";
import { useAsking } from "@/face/use-asking";
import { ownKey } from "@/face/ways";
import { callOff, useSession } from "@/state/session";
import { text } from "@/text";

/** Something is about to let somebody or something new in. Whatever has asked for it waits underneath and then goes on. */
export function Confirming() {
  // The other screen covers this one and does the same.
  const open = useSession(({ phase, confirming }) => confirming && phase === "connected");
  return (
    <Dialog open={open} onClose={callOff} title={text.face.moreTitle} description={text.face.moreText}>
      <Ask />
    </Dialog>
  );
}

function Ask() {
  // There has been a touch a moment ago, so the system may ask at once.
  return <AskButton question={useAsking(ownKey, true)} />;
}
