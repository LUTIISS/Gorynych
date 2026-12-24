import { ScanFace } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Question } from "@/face/use-asking";
import { kindOf } from "@/lib/device";
import { text } from "@/text";

interface AskButtonProps {
  question: Question;
  /** Not the main thing on the screen. */
  quiet?: boolean;
}

/** Opens the window of the system in which the person is recognized, and says why when nothing came of it. */
export function AskButton({ question: { step, problem, offline, press }, quiet }: AskButtonProps) {
  const words = text.face;
  const onIphone = kindOf(navigator) === "iphone";
  return (
    // On a phone the button is at the end of a sheet or of the screen. Words below it would push it away from the thumb.
    <div className="flex w-full flex-col gap-3 max-md:flex-col-reverse">
      <Button
        variant={quiet ? "secondary" : "primary"}
        // Not `disabled`: the focus would be lost, and it is wanted again a moment later.
        aria-disabled={step !== "idle"}
        onClick={press}
        className="w-full"
      >
        {onIphone ? <ScanFace /> : null}
        {step === "checking" ? words.checking : onIphone ? words.confirmWithFace : words.confirm}
      </Button>
      {problem === undefined ? null : (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
      {offline ? (
        <p role="status" className="text-small text-muted-foreground">
          <span className="me-2 inline-block size-1.5 rounded-full bg-warning-mark align-middle" />
          {words.offline}
        </p>
      ) : null}
    </div>
  );
}
