import { type FormEvent, useEffect, useId, useState } from "react";
import { lookIntoCopy } from "@/api/calls";
import { problemText } from "@/api/request";
import type { InsideCopy, OneCopy } from "@/api/types";
import { Failure, Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { giveBack, useCopies } from "@/copies/copies";
import { rowTime } from "@/copies/when";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { sizeText } from "@/lib/size";
import { text } from "@/text";

/** What was lost comes back beside what is here. So nothing has to be weighed up, only the right copy has to be found. */
export function ReturnDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const words = text.copies;
  return (
    <Dialog open={open} onClose={onClose} title={words.back} description={words.backText}>
      <Content onClose={onClose} />
    </Dialog>
  );
}

function Content({ onClose }: { onClose(): void }) {
  const { copies, problem, again } = useCopies();
  if (problem !== undefined) return <Failure title={text.common.failed} problem={problem} onRetry={again} />;
  if (!copies) return <SkeletonRows count={3} className="h-12" />;
  if (copies.list.length === 0) return <Message title={text.copies.none}>{text.copies.noneText}</Message>;
  return <Choice list={copies.list} onClose={onClose} />;
}

function Choice({ list, onClose }: { list: OneCopy[]; onClose(): void }) {
  const now = useNow();
  const name = useId();
  const [chosen, setChosen] = useState(list[0]!.name);
  const [busy, setBusy] = useState(false);
  const { inside, problem } = useInside(chosen);
  const words = text.copies;
  const bringBack = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    if (await giveBack(chosen)) onClose();
    else setBusy(false);
  };
  return (
    <form onSubmit={bringBack} className="flex flex-col gap-4">
      <fieldset className="min-w-0">
        <legend className="mb-2 text-small font-medium text-soft-foreground">{words.which}</legend>
        <ul className="divide-y rounded-xl border">
          {list.map((copy) => (
            <li key={copy.name} className="first:rounded-t-xl last:rounded-b-xl">
              <label
                className={cn(
                  "relative flex min-h-12 cursor-pointer items-center gap-3 rounded-[inherit] px-3.5 py-2 transition-colors duration-150 hover:bg-hover",
                  "has-focus-visible:outline-2 has-focus-visible:outline-ring",
                )}
              >
                <input
                  type="radio"
                  name={name}
                  checked={copy.name === chosen}
                  onChange={() => setChosen(copy.name)}
                  className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-input outline-none checked:border-6 checked:border-primary"
                />
                <span className="min-w-0 flex-1">{rowTime(copy.at, now)}</span>
                <span className="shrink-0 text-small text-muted-foreground tabular-nums">{sizeText(copy.size)}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <p role={problem ? "alert" : "status"} className={cn("min-h-5 text-small", problem ? "text-danger" : "text-muted-foreground")}>
        {problem ?? (inside ? (inside.missing > 0 ? words.inside(inside.chats, inside.missing) : words.allHere(inside.chats)) : words.looking)}
      </p>
      <Button type="submit" variant="primary" disabled={busy || !inside || inside.missing === 0} className="tabular-nums md:self-start">
        {inside && inside.missing > 0 ? words.bringBack(inside.missing) : words.back}
      </Button>
    </form>
  );
}

/** What would come back from this one. The Mac has to unpack it for that, and that takes a moment. */
function useInside(name: string): { inside?: InsideCopy; problem?: string } {
  const [found, setFound] = useState<{ of: string; inside?: InsideCopy; problem?: string }>();
  useEffect(() => {
    let isWanted = true;
    lookIntoCopy(name).then(
      (inside) => isWanted && setFound({ of: name, inside }),
      (error: unknown) => isWanted && setFound({ of: name, problem: problemText(error) }),
    );
    return () => {
      isWanted = false;
    };
  }, [name]);
  return found?.of === name ? found : {};
}
