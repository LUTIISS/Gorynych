import { Dialog } from "radix-ui";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AskButton } from "@/face/ask-button";
import { useAsking } from "@/face/use-asking";
import { ownKey } from "@/face/ways";
import { TOUCH } from "@/lib/hooks";
import { Logo } from "@/shell/sidebar";
import { startOver, useSession } from "@/state/session";
import { text } from "@/text";

/** The mark stands in the same place, whatever comes under it. */
function Quiet({ children }: { children?: ReactNode }) {
  return (
    <div className="scroller absolute inset-x-0 top-app-top flex h-app flex-col px-5 pt-safe-top pb-safe-bottom">
      <div className="flex flex-1 items-end justify-center pt-8 pb-6">
        <Logo className="size-14" />
      </div>
      <div className="mx-auto flex w-full max-w-dialog flex-1 flex-col items-center gap-6 pb-4 text-center">{children}</div>
    </div>
  );
}

/** From outside nothing is shown before the Mac has said who this is, not even an empty list. */
export function Splash() {
  return (
    <div role="status" aria-label={text.common.loading} className="fixed inset-0">
      <Quiet />
    </div>
  );
}

const stay = (event: Event) => event.preventDefault();

/** Otherwise the button would have a ring around it from the first moment, as if somebody had come to it with the keyboard. */
function focusItself(event: Event) {
  event.preventDefault();
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
}

/**
 * «Это ты?» lies over everything until the person has shown a face. What is under it stays as it was, with every open
 * dialog and every word that was not sent, and can be neither seen nor reached.
 */
export function Lock() {
  const locked = useSession(({ phase }) => phase === "show_face");
  return (
    <Dialog.Root open={locked}>
      <Dialog.Portal>
        <Locked />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A dialog leaves those parts of the page alone that read out what is new. Here they have to be silent as well. */
function useNothingElse(lock: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const others = [...document.body.children].filter(
      (one): one is HTMLElement => one instanceof HTMLElement && one !== lock.current && !one.inert,
    );
    for (const one of others) one.inert = true;
    return () => {
      for (const one of others) one.inert = false;
    };
  }, [lock]);
}

function Locked() {
  const question = useAsking(ownKey, true);
  const [focused] = useState(() => document.activeElement);
  const lock = useRef<HTMLDivElement>(null);
  useNothingElse(lock);

  // The name of a chat is not for everybody either.
  useEffect(() => {
    const { title } = document;
    document.title = text.app.name;
    return () => {
      // The page may have got another name already, while the lock was fading away.
      if (document.title === text.app.name) document.title = title;
    };
  }, []);

  return (
    <Dialog.Content
      ref={lock}
      onOpenAutoFocus={focusItself}
      onEscapeKeyDown={stay}
      onInteractOutside={stay}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // On a touch screen it would bring up the keyboard, and nobody has asked for it.
        if (focused instanceof HTMLElement && !matchMedia(TOUCH).matches) focused.focus({ preventScroll: true });
      }}
      className="fixed inset-0 bg-background outline-none data-[state=closed]:animate-fade-out"
    >
      <Quiet>
        <div className="flex flex-col gap-2">
          <Dialog.Title className="text-heading font-semibold">{text.face.lockTitle}</Dialog.Title>
          <Dialog.Description className="text-soft-foreground">{text.face.lockText}</Dialog.Description>
        </div>
        {/* On a phone under the thumb: this is pressed every day */}
        <div className="flex w-full flex-col items-center gap-2 max-md:mt-auto md:max-w-popup">
          <AskButton question={question} />
          <Button variant="ghost" onClick={startOver}>
            {text.face.startOver}
          </Button>
        </div>
      </Quiet>
    </Dialog.Content>
  );
}
