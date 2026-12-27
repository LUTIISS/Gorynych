import { Sparkles } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { sketchRole } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Sketch } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { text } from "@/text";

/** As the core reads it (crates/core/src/casting.rs). */
const LONGEST_WISH = 2000;

interface WishBoxProps {
  wish: string;
  onWish(wish: string): void;
  /** What stands in the form already. With words in it, the wish is about a change of them. */
  now?: Sketch;
  onWritten(sketch: Sketch): void;
  /** Brings back what stood there before the model has written. */
  onBack?(): void;
  /** A new part begins with it. For one that is there it is only one more way to change it. */
  isFirst: boolean;
}

/** Whom the person needs, in a sentence of theirs. A model makes a part out of it, and the person reads it in the form. */
export function WishBox({ wish, onWish, now, onWritten, onBack, isFirst }: WishBoxProps) {
  const words = text.roles.wish;
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const write = async () => {
    if (busy || !wish.trim()) return;
    setBusy(true);
    setProblem(undefined);
    try {
      onWritten(await sketchRole(wish.trim(), now));
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  const press = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // In a field of a form Enter would keep a part that is only being thought of.
    event.preventDefault();
    void write();
  };

  return (
    <div className={cn("flex flex-col gap-2", isFirst && "rounded-xl bg-sunken p-3")}>
      <label htmlFor={id} className="text-small font-medium text-soft-foreground">
        {now ? words.change : words.who}
      </label>
      <textarea
        id={id}
        rows={isFirst ? 2 : 1}
        value={wish}
        onChange={(event) => onWish(event.target.value)}
        onKeyDown={press}
        readOnly={busy}
        maxLength={LONGEST_WISH}
        placeholder={now ? words.changeSample : words.whoSample}
        aria-describedby={`${id}-below`}
        className={cn(
          "quiet-scrollbar field-sizing-content max-h-40 w-full min-w-0 resize-none overscroll-contain rounded-lg border border-input",
          "bg-background px-3 py-2 text-field placeholder:text-muted-foreground",
          isFirst ? "min-h-16.5" : "min-h-control",
        )}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || !wish.trim()} onClick={() => void write()}>
          <Sparkles className={busy ? "animate-pulse motion-reduce:animate-none" : undefined} />
          {busy ? words.writing : now ? words.rewrite : words.write}
        </Button>
        {onBack && !busy ? (
          <Button variant="ghost" onClick={onBack}>
            {text.roles.asItWas}
          </Button>
        ) : null}
      </div>
      <p id={`${id}-below`} role="status" className={cn("text-small text-pretty", problem ? "text-danger" : "text-muted-foreground")}>
        {problem ?? (onBack ? words.written : words.hint)}
      </p>
    </div>
  );
}
