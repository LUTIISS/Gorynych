import { Button } from "@/components/ui/button";
import { type Offer, useOffer } from "./act";

/** Under a field in which somebody has pasted a link: what it is, and what one press does with it. */
export function PastedCard({ offer: { icon: Icon, title, about, run }, onDone }: { offer: Offer; onDone?(): void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card py-2.5 ps-4 pe-2.5">
      <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      {about ? <p className="min-w-0 flex-1 basis-60 text-small text-pretty text-soft-foreground">{about}</p> : <span className="flex-1" />}
      <Button
        onClick={() => {
          run();
          onDone?.();
        }}
        className="max-sm:grow"
      >
        {title}
      </Button>
    </div>
  );
}

/** The same for whoever has only the words. */
export function PastedWords({ words, onDone }: { words: string; onDone?(): void }) {
  const offer = useOffer(words);
  return offer ? <PastedCard offer={offer} onDone={onDone} /> : null;
}
