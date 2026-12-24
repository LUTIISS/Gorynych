import { type FormEvent, type ReactNode, useId, useState } from "react";
import type { BringWish, Offer } from "@/api/types";
import { Failure, Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { date } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { bring, countOf } from "@/sessions/bring/bringing";
import { NewOnes } from "@/sessions/bring/new-ones";
import { whereOf } from "@/sessions/sessions";
import { useSessions } from "@/sessions/shelf";
import { useData } from "@/state/data";
import { text } from "@/text";

/** Says what would come before anything comes: how many, from where, since when, and that nothing changes in the terminal. */
export function BringDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const words = text.bringing;
  return (
    <Dialog open={open} onClose={onClose} title={words.title} description={words.lead}>
      <Content onClose={onClose} />
    </Dialog>
  );
}

function Content({ onClose }: { onClose(): void }) {
  const { offer, isLoading, problem, again } = useSessions(undefined);
  const isSlow = useSlow(isLoading);
  const words = text.bringing;
  if (offer && offer.total > 0) return <Choice offer={offer} onClose={onClose} />;
  if (isLoading && !offer) {
    return (
      <>
        <p role="status" className="min-h-9 text-small text-muted-foreground">
          {isSlow ? text.sessions.asking : null}
        </p>
        <SkeletonRows count={3} className="h-12" />
      </>
    );
  }
  if (problem !== undefined) return <Failure title={text.common.failed} problem={problem} onRetry={again} />;
  return (
    <div className="flex flex-col gap-4">
      <Message title={words.nothing}>{offer && offer.here > 0 ? words.nothingText : words.nothingThere}</Message>
      <NewOnes />
    </div>
  );
}

type Which = "all" | "month" | "place";

function Choice({ offer, onClose }: { offer: Offer; onClose(): void }) {
  const projects = useData((data) => data.projects);
  const now = useNow();
  const name = useId();
  const [which, setWhich] = useState<Which>("all");
  const [folder, setFolder] = useState(offer.places[0]!.folder);
  const [busy, setBusy] = useState(false);
  const words = text.bringing;
  const { total, month, places, since } = offer;
  const wish: BringWish = which === "month" ? { month: true } : which === "place" ? { folder } : {};
  const count = countOf(offer, wish);

  const nameOf = (place: Offer["places"][number]) =>
    projects.find(({ id }) => id === place.projectId)?.name ?? whereOf(place);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    if (await bring(wish)) onClose();
    else setBusy(false);
  };
  const row = (one: Which, label: string, many: number, hint?: string, more?: ReactNode) => (
    <Row name={name} label={label} count={many} hint={hint} checked={which === one} onChoose={() => setWhich(one)}>
      {more}
    </Row>
  );
  return (
    <form onSubmit={add} className="flex flex-col gap-4">
      <fieldset className="min-w-0">
        <legend className="mb-2 text-small font-medium text-soft-foreground">{words.which}</legend>
        <ul className="divide-y rounded-xl border">
          {row("all", words.everything, total, words.about(places.length, since && date(since, now)))}
          {/* Where all of them are of the last month, there is nothing to choose */}
          {month > 0 && month < total ? row("month", words.month, month) : null}
          {places.length > 1
            ? row(
                "place",
                words.place,
                countOf(offer, { folder }),
                undefined,
                which === "place" ? (
                  <Select
                    label={words.choosePlace}
                    value={folder}
                    options={places.map((place) => ({ value: place.folder, label: nameOf(place), hint: words.count(place.total) }))}
                    onChange={setFolder}
                    className="bg-card"
                  />
                ) : null,
              )
            : null}
        </ul>
      </fieldset>
      <p className="text-small text-muted-foreground">
        {words.where} {words.keeps}
      </p>
      <NewOnes />
      <Button type="submit" variant="primary" disabled={busy || count === 0} className="tabular-nums md:self-start">
        {words.add(count)}
      </Button>
    </form>
  );
}

interface RowProps {
  name: string;
  label: string;
  hint?: string;
  count: number;
  checked: boolean;
  onChoose(): void;
  /** Under it, once it is chosen. */
  children?: ReactNode;
}

function Row({ name, label, hint, count, checked, onChoose, children }: RowProps) {
  const about = useId();
  return (
    <li className="first:rounded-t-xl last:rounded-b-xl">
      <label
        className={cn(
          "relative flex min-h-12 cursor-pointer items-center gap-3 rounded-[inherit] px-3.5 py-2 transition-colors duration-150 hover:bg-hover",
          "has-focus-visible:outline-2 has-focus-visible:outline-ring",
        )}
      >
        <input
          type="radio"
          name={name}
          aria-label={label}
          aria-describedby={about}
          checked={checked}
          onChange={onChoose}
          className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-input outline-none checked:border-6 checked:border-primary"
        />
        <span id={about} className="flex min-w-0 flex-1 items-baseline gap-3">
          <span className="min-w-0 flex-1">
            {label}
            {hint ? <span className="block text-small text-muted-foreground">{hint}</span> : null}
          </span>
          <span className="shrink-0 text-muted-foreground tabular-nums">{count}</span>
        </span>
      </label>
      {children ? <div className="px-3.5 pb-3 ps-11.5">{children}</div> : null}
    </li>
  );
}
