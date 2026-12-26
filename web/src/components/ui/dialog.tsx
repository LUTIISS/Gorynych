import { X } from "lucide-react";
import { AlertDialog, Dialog as Radix } from "radix-ui";
import { type ReactNode, useRef, useState } from "react";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { isAtBeginning, usePullDown } from "@/components/ui/pull-down";
import { cn } from "@/lib/cn";
import { noteStart } from "@/lib/focus";
import { currentOpener } from "@/lib/opener";
import { letNoticeBe } from "@/state/notice";
import { text } from "@/text";

/** Covers only what is visible above the keyboard, so a dialog with a field never hides behind it. */
const veil = cn(
  "fixed inset-x-0 top-app-top flex h-app items-end justify-center bg-veil pt-10 md:items-center md:px-6 md:pt-dialog-top md:pb-6",
  "data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
);

/** On a phone it comes from below, where the thumb is. On a larger screen it stands in the middle. */
const panel = cn(
  "flex max-h-full w-full min-w-0 flex-col border-t bg-card text-body shadow-soft outline-none",
  "rounded-t-2xl md:rounded-2xl md:border",
  "data-[state=open]:animate-sheet-in data-[state=closed]:not-data-pulled:animate-sheet-out",
);

/**
 * Radix returns focus only to its own trigger, and dialogs here are opened by the address. What was done in the dialog
 * may have given the focus to somebody else already: a chat that was chosen, a message that was found.
 */
export function useFocusReturn() {
  const [opener] = useState(currentOpener);
  return (event: Event) => {
    event.preventDefault();
    if (document.activeElement !== document.body) return;
    opener?.focus();
    noteStart();
  };
}

/** Over a sheet that a finger can pull down (`usePullDown`), as on every phone. */
export const Handle = () => (
  <span
    aria-hidden="true"
    className="absolute inset-x-0 top-1.5 mx-auto h-1 w-9 rounded-full bg-input md:hidden pointer-fine:hidden"
  />
);

/** For a dialog with lines that are kept by themselves: the first Escape only leaves the one that is being written. */
export function leaveLineFirst(event: KeyboardEvent) {
  if (event.target instanceof HTMLElement && event.target.dataset.line !== undefined) event.preventDefault();
}

/** Otherwise the first thing in focus would be the button that closes what has just been opened. */
function focusItself(event: Event) {
  event.preventDefault();
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
}

interface DialogProps {
  open: boolean;
  onClose(): void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Stays in place while the rest scrolls. */
  footer?: ReactNode;
  roomy?: boolean;
}

export function Dialog({ open, onClose, ...content }: DialogProps) {
  return (
    <Radix.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Radix.Portal>
        <Radix.Overlay className={veil}>
          <DialogContent onClose={onClose} {...content} />
        </Radix.Overlay>
      </Radix.Portal>
    </Radix.Root>
  );
}

function DialogContent({ onClose, title, description, children, footer, roomy }: Omit<DialogProps, "open">) {
  const returnFocus = useFocusReturn();
  const sheet = useRef<HTMLDivElement>(null);
  usePullDown(sheet, isAtBeginning, onClose);
  return (
    <Radix.Content
      ref={sheet}
      className={cn(panel, "relative", roomy ? "md:max-w-drawer" : "md:max-w-dialog")}
      onOpenAutoFocus={focusItself}
      onCloseAutoFocus={returnFocus}
      onEscapeKeyDown={leaveLineFirst}
      onInteractOutside={letNoticeBe}
      {...(description ? {} : { "aria-describedby": undefined })}
    >
      <Handle />
      <div className="flex items-center gap-2 ps-5 pe-2.5 pt-2.5 pb-1">
        <Radix.Title className="min-w-0 flex-1 truncate text-title font-semibold">{title}</Radix.Title>
        <Radix.Close asChild>
          <Button variant="ghost" size="icon" aria-label={text.common.close}>
            <X />
          </Button>
        </Radix.Close>
      </div>
      <div className={cn("scroller min-h-0 flex-1 px-5 pt-1", footer ? "pb-5" : "sheet-end")}>
        {description ? (
          <Radix.Description className="mb-4 text-soft-foreground">{description}</Radix.Description>
        ) : null}
        {children}
      </div>
      {footer ? <div className="border-t px-5 pt-3 above-home-bar">{footer}</div> : null}
    </Radix.Content>
  );
}

interface ConfirmProps {
  open: boolean;
  onClose(): void;
  title: string;
  text: string;
  /** What else there is to choose before the answer. */
  children?: ReactNode;
  action: string;
  /** What is done can be taken back, so the button for it does not warn. */
  isMild?: boolean;
  /** Until it is known what would happen, nobody can agree to it. */
  isReady?: boolean;
  /** The dialog closes when it is done and shows the problem when it is not. */
  onConfirm(): Promise<unknown>;
}

export function Confirm({ open, onClose, ...content }: ConfirmProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={veil}>
          <ConfirmContent onClose={onClose} {...content} />
        </AlertDialog.Overlay>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function ConfirmContent({ onClose, title, text: words, children, action, isMild, isReady = true, onConfirm }: Omit<ConfirmProps, "open">) {
  const returnFocus = useFocusReturn();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const confirm = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Content className={cn(panel, "scroller p-5 md:max-w-dialog md:pb-5")} onCloseAutoFocus={returnFocus}>
      <AlertDialog.Title className="text-title font-semibold wrap-anywhere">{title}</AlertDialog.Title>
      <AlertDialog.Description className="mt-1.5 text-soft-foreground">{words}</AlertDialog.Description>
      {children}
      {problem ? (
        <p role="alert" className="mt-3 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <div className="mt-5 grid grid-cols-2 gap-2 max-md:pb-5 md:flex md:justify-end">
        <AlertDialog.Cancel asChild>
          <Button>{text.common.cancel}</Button>
        </AlertDialog.Cancel>
        <Button variant={isMild ? "primary" : "danger"} onClick={confirm} disabled={busy || !isReady}>
          {action}
        </Button>
      </div>
    </AlertDialog.Content>
  );
}
