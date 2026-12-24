import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface FooterProps {
  /** The folder that will be taken, as it is called in the list. Nothing when there is none to take. */
  name: string | undefined;
  isHome: boolean;
  /** It is a project already. */
  isListed: boolean;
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
export function Footer({ name, isHome, isListed, busy, problem, onChoose, inMac, onMac }: FooterProps) {
  const says = name === undefined ? text.folders.add : isListed ? text.folders.newChatIn(name) : text.folders.addThis(name);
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
        {problem ?? (isHome && !isListed ? text.folders.wholeHome : null)}
      </p>
      <Button
        variant="primary"
        className="min-w-0 shrink max-md:flex-1 md:ms-auto"
        disabled={busy || inMac || name === undefined}
        onClick={onChoose}
      >
        <span className="truncate">{says}</span>
      </Button>
    </div>
  );
}
