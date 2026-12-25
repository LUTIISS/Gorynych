import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { Coming } from "@/overview/at-hand";
import type { Sheet } from "@/overview/edits";
import { readChosen, writerName, writerOf } from "@/overview/writer";
import { useData } from "@/state/data";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

interface FirstTimeProps {
  sheet: Sheet | undefined;
  /** While the first one is being written. */
  making: string;
  /** There is none, and this is who would write it from what. */
  none: string;
  willWrite(name: string): string;
  onMake(): void;
}

/** Who would write one, by name. Undefined when there is nobody who could. */
export function useWriterName(): string | undefined {
  const accounts = useData((data) => data.accounts);
  const chosen = useSetting("digest", asItIs);
  const writer = writerOf(accounts, readChosen(chosen));
  if (writer) return writerName(writer);
  // Right after the start of the Mac nobody is known to be signed in, and most likely somebody is.
  return accounts.some(({ status }) => status === "checking") ? text.overview.somebody : undefined;
}

/** Before the first one: who will write it and from what. It costs a little, so it begins with a press. */
export function FirstTime({ sheet, making, none, willWrite, onMake }: FirstTimeProps) {
  const name = useWriterName();
  const overlay = useOverlay();
  const words = text.overview;
  if (!sheet || sheet.at) return null;
  if (sheet.making) {
    return (
      <div className="px-4 py-3">
        <p role="status" className="flex items-center gap-2 text-small text-soft-foreground">
          <span className="flex w-4 shrink-0 justify-center">
            <span className="size-1.5 animate-breathe rounded-full bg-current" />
          </span>
          {making}
        </p>
        <Coming lines={3} />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-4 text-small">
      <div>
        <h3 className="font-semibold">{none}</h3>
        <p className="mt-0.5 text-soft-foreground">{name ? willWrite(name) : words.nobodyWrites}</p>
      </div>
      {name ? (
        <Button variant="primary" onClick={onMake}>
          {words.make}
        </Button>
      ) : (
        <Button onClick={() => overlay.open("add-account")}>{text.accounts.addAny}</Button>
      )}
    </div>
  );
}

const asItIs = (value: unknown) => value;

interface ProblemProps {
  problem: string;
  onRetry(): void;
}

/** The old one stays as it was, and this is why there is no new one. */
export function NotWritten({ problem, onRetry }: ProblemProps) {
  return (
    <div className="flex items-center gap-2 bg-danger-tint py-2 ps-4 pe-2 text-small text-danger">
      <p role="alert" className="min-w-0 flex-1 wrap-anywhere">
        {text.overview.failed(problem)}
      </p>
      <Button variant="ghost" size="compact" className="text-danger" onClick={onRetry}>
        {text.common.retry}
      </Button>
    </div>
  );
}

export function NotLoaded({ problem, onRetry }: ProblemProps) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-4 text-small">
      <div>
        <p className="font-semibold">{text.overview.loadFailed}</p>
        <p className="mt-0.5 text-soft-foreground">{problem}</p>
      </div>
      <Button onClick={onRetry}>{text.common.retry}</Button>
    </div>
  );
}
