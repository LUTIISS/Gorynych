import { Dialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Broken } from "@/components/broken";
import { useFocusReturn } from "@/components/ui/dialog";
import { usePullDown } from "@/components/ui/pull-down";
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
  usePullDown(sheet, (target) => target.closest("[data-grip]") !== null || mayPull.current?.() === true, onClose);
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
