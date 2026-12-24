import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { bring } from "@/sessions/bring/bringing";
import { useSessions } from "@/sessions/shelf";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { setSettings, useSetting, yes } from "@/state/settings";
import { text } from "@/text";

/** The person has said yes or no to it. It is asked once. */
const ANSWERED = "bringOffered";

/** For somebody who has just come and has worked in a terminal before: that need not be left behind. */
export function BringWelcome({ className }: { className?: string }) {
  const isEmpty = useData(({ chats, bringing }) => chats.length === 0 && bringing === undefined);
  const isAnswered = useSetting(ANSWERED, yes);
  return isEmpty && !isAnswered ? <Offer className={className} /> : null;
}

function Offer({ className }: { className?: string }) {
  const { offer, isLoading } = useSessions(undefined);
  const overlay = useOverlay();
  const words = text.bringing;
  // It holds its place while the programs are asked, or the form below would run from under the hands.
  if (!offer) {
    return isLoading ? (
      <div className={className}>
        <SkeletonRows count={1} className="h-36 rounded-xl" />
      </div>
    ) : null;
  }
  if (offer.total === 0) return null;
  const answered = () => void setSettings({ [ANSWERED]: true });
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border bg-card p-3.5 md:p-4", className)}>
      <div className="flex max-w-read flex-col gap-1">
        <h2 className="text-title font-semibold">{words.welcome(offer.total)}</h2>
        <p className="text-soft-foreground">{words.welcomeText}</p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:*:grow">
        <Button
          variant="primary"
          onClick={async () => {
            if (await bring({})) answered();
          }}
        >
          {words.all}
        </Button>
        <Button onClick={() => overlay.open("bring")}>{words.choose}</Button>
        <Button
          variant="ghost"
          onClick={() => {
            answered();
            showNotice(words.laterText);
          }}
        >
          {words.later}
        </Button>
      </div>
    </section>
  );
}
