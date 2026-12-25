import type { Copies } from "@/api/types";
import { Button } from "@/components/ui/button";
import { giveBack } from "@/copies/copies";
import { saidTime } from "@/copies/when";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { showNotice } from "@/state/notice";
import { setSettings } from "@/state/settings";
import { text } from "@/text";

/** The person has said yes or no to it. It is asked once. */
export const COPIES_ANSWERED = "copiesOffered";

/** On a new Mac, or after everything was cleaned away: the chats are not lost. */
export function CopiesWelcome({ copies, className }: { copies: Copies; className?: string }) {
  const now = useNow();
  const overlay = useOverlay();
  const words = text.copies;
  const last = copies.list[0]!;
  const answered = () => void setSettings({ [COPIES_ANSWERED]: true });
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border bg-card p-3.5 md:p-4", className)}>
      <div className="flex max-w-read flex-col gap-1">
        <h2 className="text-title font-semibold">{words.found}</h2>
        <p className="text-soft-foreground">{words.foundText(saidTime(last.at, now))}</p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:*:grow">
        <Button
          variant="primary"
          disabled={copies.doing !== undefined}
          onClick={async () => {
            if (await giveBack(last.name)) answered();
          }}
        >
          {words.back}
        </Button>
        {copies.list.length > 1 ? <Button onClick={() => overlay.open("return")}>{words.chooseAnother}</Button> : null}
        <Button
          variant="ghost"
          onClick={() => {
            answered();
            showNotice(words.laterText);
          }}
        >
          {text.bringing.later}
        </Button>
      </div>
    </section>
  );
}
