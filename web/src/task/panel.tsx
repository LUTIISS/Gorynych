import { ChevronLeft, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import { Broken } from "@/components/broken";
import { Side } from "@/components/side";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { SPACIOUS, useMedia } from "@/lib/hooks";
import { byKeyboard, currentOpener } from "@/lib/opener";
import { useOverlay } from "@/lib/overlay";
import { letNoticeBe } from "@/state/notice";
import { isCovered } from "@/state/shortcuts";
import { text } from "@/text";
import { useTaskHere } from "./open";
import { TaskView } from "./task-view";

const LEAST = 340;
const USUAL = 420;
const MOST = 640;
/** For as long as the page is open. The next time it begins as wide as it reads well. */
let kept = USUAL;

/** Only the board has columns to look at while a task is read, and room for both on a wide screen. */
function useIsBeside(): boolean {
  const [onBoard] = useRoute("/board");
  return useMedia(SPACIOUS) && onBoard;
}

/** Beside the columns of the board. A press on another card shows that one. */
export function TaskSide() {
  const url = useTaskHere();
  const isBeside = useIsBeside();
  return url && isBeside ? <Beside url={url} /> : null;
}

function Beside({ url }: { url: string }) {
  const { close } = useOverlay();
  const [width, setWidth] = useState(kept);
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement>(null);

  useEffect(() => {
    // A number in the text leads on as well, and the way back is still the one to the card.
    const from = currentOpener();
    if (!box.current?.contains(from)) opener.current = from;
    // Whoever has opened it with a key reads on with the keys.
    if (byKeyboard()) box.current?.querySelector<HTMLElement>("[role=region]")?.focus();
  }, [url]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A menu, a dialog or a card in the hand takes it first.
      if (event.key !== "Escape" || event.defaultPrevented || isCovered()) return;
      const isInside = box.current?.contains(document.activeElement);
      close();
      if (isInside) opener.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const shut = () => {
    close();
    if (byKeyboard()) opener.current?.focus();
  };
  return (
    <Side
      label={text.task.one}
      widthLabel={text.task.width}
      width={width}
      least={LEAST}
      most={MOST}
      onWidth={(wanted) => setWidth((kept = wanted))}
      onUsual={() => setWidth((kept = USUAL))}
      // It begins under the head of the board, and that one leaves the strip of macOS free already
      className="[--safe-top:0px]"
    >
      <div ref={box} className="flex min-h-0 flex-1 flex-col">
        <Broken key={url} where="task">
          <TaskView
            url={url}
            title={(name) => <h2 className="truncate text-small font-medium">{name}</h2>}
            after={
              <Tip label={text.common.close}>
                <Button variant="ghost" size="icon" aria-label={text.common.close} onClick={shut} className="[&_svg]:size-4">
                  <X />
                </Button>
              </Tip>
            }
          />
        </Broken>
      </div>
    </Side>
  );
}

/** Anywhere else it comes over the page from the side, and on a phone it takes the whole screen. */
export function TaskDrawer() {
  const url = useTaskHere();
  const isBeside = useIsBeside();
  const { close } = useOverlay();
  // While it goes away the address has forgotten it already.
  const last = useRef(url);
  useEffect(() => {
    if (url) last.current = url;
  }, [url]);
  const shown = url ?? last.current;
  return (
    <Dialog.Root open={url !== undefined && !isBeside} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app justify-end bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
          {shown ? <DrawerContent url={shown} /> : null}
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DrawerContent({ url }: { url: string }) {
  const returnFocus = useFocusReturn();
  return (
    <Dialog.Content
      data-drawer
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        // Otherwise the first thing in focus would be a button in the head of what has just been opened.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      onCloseAutoFocus={returnFocus}
      onInteractOutside={letNoticeBe}
      className="flex h-full w-full flex-col bg-sidebar shadow-soft outline-none data-[state=closed]:animate-aside-out data-[state=open]:animate-aside-in md:max-w-drawer md:border-s"
    >
      <Broken key={url} where="task">
        <TaskView
          url={url}
          title={(name) => <Dialog.Title className="truncate text-small font-medium">{name}</Dialog.Title>}
          before={
            <Dialog.Close asChild>
              <Button data-before variant="ghost" size="icon" aria-label={text.common.back} className="md:hidden">
                <ChevronLeft />
              </Button>
            </Dialog.Close>
          }
          after={
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={text.common.close} className="max-md:hidden [&_svg]:size-4">
                <X />
              </Button>
            </Dialog.Close>
          }
        />
      </Broken>
    </Dialog.Content>
  );
}
