import { Button } from "@/components/ui/button";
import { Tick } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface FooterProps {
  /** What will happen to the chosen folder. Nothing when there is none to take. */
  says: string | undefined;
  /** What the button says then. */
  usual: string;
  /** Worth knowing before it is taken. */
  hint: string | undefined;
  /** Something about it that can be chosen as well. */
  option?: { label: string; isOn: boolean; set(isOn: boolean): void };
  busy: boolean;
  problem: string | undefined;
  onChoose(): void;
  /** The window of macOS is open, and nobody knows for how long. */
  inMac: boolean;
  onMac(): void;
}

/** Only the app can open a window of macOS, and the service marks its page. */
const isAppWindow = () => document.documentElement.hasAttribute("data-app");

/** The button says what is going to happen, to the very folder. */
export function Footer({ says, usual, hint, option, busy, problem, onChoose, inMac, onMac }: FooterProps) {
  return (
    <div className="flex shrink-0 items-center gap-x-4 gap-y-2.5 border-t px-4 py-3 max-md:flex-wrap md:px-5">
      {isAppWindow() ? (
        <Button className="max-md:flex-1" disabled={inMac || busy} onClick={onMac}>
          {inMac ? text.folders.choosingInMac : text.folders.chooseInMac}
        </Button>
      ) : null}
      <p
        role={problem === undefined ? undefined : "alert"}
        className={cn(
          "min-w-0 flex-1 text-small empty:hidden max-md:order-first max-md:basis-full",
          problem === undefined ? "text-soft-foreground" : "text-danger",
        )}
      >
        {problem ?? hint}
      </p>
      {option ? (
        <label className="flex min-h-row shrink-0 cursor-pointer items-center gap-2.5 text-small text-soft-foreground max-md:basis-full md:ms-auto">
          <Tick on={option.isOn} label={option.label} onChange={option.set} />
          <span aria-hidden="true">{option.label}</span>
        </label>
      ) : null}
      <Button
        variant="primary"
        className="min-w-0 shrink max-md:flex-1 md:ms-auto"
        disabled={busy || inMac || says === undefined}
        onClick={onChoose}
      >
        <span className="truncate">{says ?? usual}</span>
      </Button>
    </div>
  );
}
