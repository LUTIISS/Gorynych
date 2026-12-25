import { Dialog } from "radix-ui";
import { type RefObject, useCallback, useEffect, useMemo, useRef } from "react";
import { Broken } from "@/components/broken";
import { useFocusReturn } from "@/components/ui/dialog";
import { BESIDE, useMedia } from "@/lib/hooks";
import { overlayNow, useOverlay } from "@/lib/overlay";
import { intoField, useHasField } from "@/state/field";
import { letNoticeBe } from "@/state/notice";
import { choose, type Desk, lay, putAway, useDesk } from "./desk";
import { useChatHere } from "./here";
import { PaperView } from "./paper-view";
import { type MayPull, PullContext } from "./pull";

const nameOf = (path: string) => path.split("/").at(-1)!;

/**
 * A file over everything, where there is no room beside the chat. It is in the address, so a step back closes it, and a page
 * that is loaded again shows it again.
 */
export function PaperSheet() {
  const overlay = useOverlay();
  const { name, subject, close, leave, open: show } = overlay;
  const chatId = useChatHere();
  const hasRoom = useMedia(BESIDE);
  const isWanted = name === "paper" && subject !== null && chatId !== undefined;
  const desk = useDesk(chatId);

  // From a link, or after the page was loaded again: nothing is known of it but its path.
  const isKnown = desk?.papers.some(({ path }) => path === subject);
  const isActive = desk?.active === subject;
  useEffect(() => {
    if (!isWanted) return;
    if (!isKnown) lay(chatId, { path: subject, name: nameOf(subject), kind: "other" });
    // A step back has led from a file to the folder that it was opened from.
    else if (!isActive) choose(chatId, subject);
  }, [isWanted, isKnown, isActive, chatId, subject]);

  // The window has become wider, or a tablet was laid on its side: the file goes beside the chat, and comes back over it.
  useEffect(() => {
    if (isWanted && isKnown && hasRoom) close();
  }, [isWanted, isKnown, hasRoom, close]);
  const hadRoom = useRef(hasRoom);
  useEffect(() => {
    const wasBeside = hadRoom.current;
    hadRoom.current = hasRoom;
    if (wasBeside && !hasRoom && desk && !desk.folded && !isWanted) show("paper", desk.active);
  }, [hasRoom]);

  const isOpen = isWanted && !hasRoom && isKnown === true;
  return (
    <Dialog.Root open={isOpen} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app flex-col bg-veil pt-sheet-top data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
          {chatId !== undefined && desk ? <Content chatId={chatId} desk={desk} onClose={close} onLeave={leave} /> : null}
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ContentProps {
  chatId: string;
  desk: Desk;
  onClose(): void;
  onLeave(then: () => void): void;
}

function Content({ chatId, desk, onClose, onLeave }: ContentProps) {
  const returnFocus = useFocusReturn();
  const hasField = useHasField();
  // The field lies under the sheet, and maybe under the list that it was opened from. It comes into sight first.
  const say = useCallback(
    (words: string, to?: string) => {
      const tell = () => (overlayNow() === null ? intoField(words, to) : onLeave(tell));
      onLeave(tell);
    },
    [onLeave],
  );
  const sheet = useRef<HTMLDivElement>(null);
  const mayPull: MayPull = useRef(null);
  usePull(sheet, mayPull, onClose);
  // On a phone one file is open at a time. The others wait in the list of the files of the chat.
  const one = useMemo(() => ({ papers: desk.papers.filter(({ path }) => path === desk.active), active: desk.active }), [desk]);
  return (
    <Dialog.Content
      ref={sheet}
      data-drawer
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      onCloseAutoFocus={returnFocus}
      onInteractOutside={letNoticeBe}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl border-t bg-sidebar pb-safe-bottom shadow-soft outline-none [--paper-top:0px] data-[state=closed]:not-data-pulled:animate-sheet-out data-[state=open]:animate-sheet-in"
    >
      <PullContext value={mayPull}>
        <Broken where="file">
          <PaperView
            chatId={chatId}
            desk={one}
            title={(name) => <Dialog.Title className="text-title font-semibold">{name}</Dialog.Title>}
            onClose={() => {
              onClose();
              putAway(chatId, desk.active);
            }}
            onSay={hasField ? say : undefined}
          />
        </Broken>
      </PullContext>
    </Dialog.Content>
  );
}

/** In pixels, and in pixels for each millisecond. Less than this was not meant, or the finger has thought better of it. */
const FAR = 130;
const FAST = 0.55;

/** A finger that moves down takes the sheet along: by its head always, by what is in it only when that is at its beginning. */
function usePull(sheet: RefObject<HTMLElement | null>, mayPull: MayPull, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const { current: element } = sheet;
    if (!element) return;
    let hand: { x: number; y: number; time: number; pulls: boolean } | undefined;
    let down = 0;

    const onStart = ({ touches, target, timeStamp }: TouchEvent) => {
      const [first] = touches;
      const byHead = target instanceof Element && target.closest("[data-grip]") !== null;
      const may = touches.length === 1 && (byHead || mayPull.current?.() === true);
      hand = may ? { x: first!.clientX, y: first!.clientY, time: timeStamp, pulls: false } : undefined;
      down = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!hand || event.touches.length !== 1) return void settle();
      const [first] = event.touches;
      const [x, y] = [first!.clientX - hand.x, first!.clientY - hand.y];
      if (!hand.pulls) {
        // To the side, or up: it is the business of what lies in the sheet.
        if (y < 0 || Math.abs(x) > Math.max(6, y)) return void (hand = undefined);
        // Before it is decided the browser must not begin to scroll.
        if (event.cancelable) event.preventDefault();
        if (y < 6) return;
        hand.pulls = true;
        element.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      down = Math.max(0, y);
      element.style.transform = `translateY(${down}px)`;
    };
    const settle = () => {
      if (hand?.pulls) {
        element.style.transition = "transform 200ms cubic-bezier(0.22, 0.8, 0.3, 1)";
        element.style.transform = "";
      }
      hand = undefined;
    };
    const onEnd = ({ timeStamp }: TouchEvent) => {
      if (!hand?.pulls) return void (hand = undefined);
      const speed = down / Math.max(1, timeStamp - hand.time);
      if (down < FAR && !(down > 40 && speed > FAST)) return settle();
      hand = undefined;
      // It leaves from where the finger has let it go.
      element.dataset.pulled = "";
      element.style.transition = "transform 160ms ease-in";
      element.style.transform = "translateY(100%)";
      setTimeout(() => close.current(), 150);
    };
    element.addEventListener("touchstart", onStart, { passive: true, capture: true });
    element.addEventListener("touchmove", onMove, { passive: false, capture: true });
    element.addEventListener("touchend", onEnd, { capture: true });
    element.addEventListener("touchcancel", settle, { capture: true });
    return () => {
      element.removeEventListener("touchstart", onStart, { capture: true });
      element.removeEventListener("touchmove", onMove, { capture: true });
      element.removeEventListener("touchend", onEnd, { capture: true });
      element.removeEventListener("touchcancel", settle, { capture: true });
    };
  }, [sheet, mayPull]);
}
