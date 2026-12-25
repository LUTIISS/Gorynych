import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import { type ComponentProps, type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import { Handle } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { letNoticeBe } from "@/state/notice";
import { text } from "@/text";

interface PanelProps extends ComponentProps<typeof Radix.Content> {
  /** The arrows lead here, and that has to be said: nobody expects it from a dialog. */
  hasKeys: boolean;
}

/** Of one height, whatever is in it: nothing may run from under the hand while one walks. */
export function Panel({ hasKeys, children, ...props }: PanelProps) {
  const how = useId();
  return (
    <Radix.Content
      aria-describedby={hasKeys ? how : undefined}
      onOpenAutoFocus={(event) => {
        // Otherwise the first thing in focus would be the button that closes what has just been opened.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      onInteractOutside={letNoticeBe}
      className={cn(
        "relative flex h-full w-full min-w-0 flex-col rounded-t-2xl border-t bg-card pb-safe-bottom text-body shadow-soft outline-none keyboard:pb-0",
        "md:max-h-160 md:max-w-page md:rounded-2xl md:border md:pb-0 md:portrait:max-h-200",
        "data-[state=closed]:not-data-pulled:animate-sheet-out data-[state=open]:animate-sheet-in",
      )}
      {...props}
    >
      <p id={how} hidden>
        {text.folders.how}
      </p>
      <Handle />
      {children}
    </Radix.Content>
  );
}

interface WideHeadProps {
  /** How the folders are shown. */
  views?: ReactNode;
  /** The path and the search. Missing while there is nothing to walk in yet. */
  children?: ReactNode;
}

export function WideHead({ views, children }: WideHeadProps) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 ps-4 pe-2.5 pt-2.5 md:ps-5">
        <Radix.Title className="min-w-0 flex-1 truncate text-title font-semibold">{text.folders.title}</Radix.Title>
        {views}
        <Close />
      </div>
      {children ? <div className="flex shrink-0 items-start gap-2 px-5 pt-1.5 pb-3">{children}</div> : null}
    </>
  );
}

interface NarrowHeadProps {
  path: ReactNode;
  search: ReactNode;
  places: ReactNode;
  /** The search has the whole width, and the folders below it most of the height. */
  finding: boolean;
  onLeave(): void;
}

/** On a phone: where one is stands in the place of the title, because the folders need the room. */
export function NarrowHead({ path, search, places, finding, onLeave }: NarrowHeadProps) {
  return (
    <div className="flex shrink-0 flex-col gap-2 py-2.5">
      <Radix.Title className="sr-only">{text.folders.title}</Radix.Title>
      {finding ? null : (
        <div className="flex items-start gap-1 ps-4 pe-2">
          {path}
          <Close />
        </div>
      )}
      <div className="flex items-center gap-1 px-4">
        {search}
        {finding ? (
          <Button variant="ghost" size="compact" className="-me-2" onClick={onLeave}>
            {text.common.cancel}
          </Button>
        ) : null}
      </div>
      {finding ? null : places}
    </div>
  );
}

function Close() {
  return (
    <Radix.Close asChild>
      <Button variant="ghost" size="icon" aria-label={text.common.close}>
        <X />
      </Button>
    </Radix.Close>
  );
}
