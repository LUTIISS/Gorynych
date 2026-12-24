import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { NewOnes } from "@/sessions/bring/new-ones";
import { text } from "@/text";

/** What was said in a terminal and is wanted here, once or from now on. */
export function TerminalSettings() {
  const overlay = useOverlay();
  const words = text.bringing;
  return (
    <>
      <p className="text-small text-muted-foreground">
        {words.lead} {words.keeps}
      </p>
      <NewOnes />
      <Button onClick={() => overlay.open("bring")} className="self-start">
        {words.all}
      </Button>
    </>
  );
}
