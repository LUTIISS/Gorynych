import { Files, X } from "lucide-react";
import { Dialog, Popover } from "radix-ui";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pageAddress, readPapersOfChat } from "@/api/calls";
import type { PaperOfChat } from "@/api/types";
import { Broken } from "@/components/broken";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Handle, useFocusReturn } from "@/components/ui/dialog";
import { menuPanel } from "@/components/ui/menu";
import { isAtBeginning, usePullDown } from "@/components/ui/pull-down";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useMedia, useNow, WIDE } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { clock, dayName } from "@/lib/time";
import { keepOff } from "@/lib/windows";
import { useData } from "@/state/data";
import { createShelves } from "@/state/shelves";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import type { Wanted } from "./desk";
import { KindIcon } from "./kinds";
import { MiddleName } from "./middle-name";
import { closePreview, pageInPreview, pointAt, pointAway, pointed, showByKeys } from "./pointed";
import { useOpenPaper } from "./use-open";

/** What agents have made in each chat, and what they were given. For so long nobody asks again if nothing has happened there. */
const papersOfChats = createShelves((chatId: string) => readPapersOfChat(chatId).then(({ papers }) => papers), 60_000);

/** In the head of a chat: everything that has been made there, one press away. */
export function PapersButton({ chatId }: { chatId: string }) {
  const { name, open, close } = useOverlay();
  const isWide = useMedia(WIDE);
  const isOpen = name === "papers";
  const words = text.papers.ofChat;
  const button = (
    <Button variant="ghost" size="icon" aria-label={words.title} className="md:[&_svg]:size-4">
      <Files />
    </Button>
  );
  const toggle = (next: boolean) => (next ? open("papers") : close());
  if (!isWide) {
    return (
      <Dialog.Root open={isOpen} onOpenChange={toggle}>
        <Dialog.Trigger asChild>{button}</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app flex-col bg-veil pt-sheet-top data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
            <Sheet onClose={close}>
              <PapersOfChat chatId={chatId} />
            </Sheet>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  return (
    <Popover.Root open={isOpen} onOpenChange={toggle}>
      <Tip label={words.title}>
        <Popover.Trigger asChild>{button}</Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content
          aria-label={words.title}
          align="end"
          sideOffset={4}
          collisionPadding={keepOff(8)}
          onInteractOutside={(event) => {
            // The preview of a file in this list belongs to it.
            if (event.target instanceof Element && event.target.closest("[data-preview]")) event.preventDefault();
          }}
          className={cn(menuPanel, "flex max-h-[min(var(--radix-popover-content-available-height),36rem)] w-96 flex-col p-0 outline-none")}
        >
          <h2 className="shrink-0 border-b px-4 py-3 font-semibold">{words.title}</h2>
          <PapersOfChat chatId={chatId} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Sheet({ onClose, children }: { onClose(): void; children: ReactNode }) {
  const returnFocus = useFocusReturn();
  const sheet = useRef<HTMLDivElement>(null);
  usePullDown(sheet, isAtBeginning, onClose);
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
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl border-t bg-sidebar pb-safe-bottom shadow-soft outline-none data-[state=closed]:not-data-pulled:animate-sheet-out data-[state=open]:animate-sheet-in"
    >
      <Handle />
      <header className="flex min-h-header shrink-0 items-center border-b ps-4 pe-1.5">
        <Dialog.Title className="min-w-0 flex-1 text-title font-semibold">{text.papers.ofChat.title}</Dialog.Title>
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label={text.common.close}>
            <X />
          </Button>
        </Dialog.Close>
      </header>
      <Broken where="files">{children}</Broken>
    </Dialog.Content>
  );
}

function PapersOfChat({ chatId }: { chatId: string }) {
  const { value, problem } = papersOfChats.useOne(chatId);
  const now = useNow();
  const { leave } = useOverlay();
  const isWide = useMedia(WIDE);
  const open = useOpenPaper(chatId);

  // An agent goes on working while somebody looks at the list.
  const last = useData((data) => data.history[chatId]?.events.at(-1)?.seq);
  const [first] = useState(last);
  useEffect(() => {
    void papersOfChats.load(chatId, true);
  }, [chatId, last === first ? 0 : last]);

  const choose = useCallback(
    (paper: Wanted) => {
      closePreview();
      // Beside the chat the list has done its work. On a phone the file comes over it, and a step back leads here again.
      if (isWide) leave(() => open(paper));
      else open(paper);
    },
    [isWide, leave, open],
  );
  const days = useMemo(() => byDay(value ?? [], now), [value, now]);
  const words = text.papers.ofChat;

  if (!value) {
    return (
      <div className="p-4">
        {problem ? <Failure title={words.failed} problem={problem} onRetry={() => void papersOfChats.load(chatId, true)} /> : <SkeletonRows count={4} />}
      </div>
    );
  }
  if (value.length === 0) return <p className="px-4 pt-3 pb-4 text-small text-soft-foreground">{words.none}</p>;
  return (
    <div data-list-of-files className="scroller quiet-scrollbar min-h-0 flex-1 px-1.5 pb-2" onKeyDown={walk}>
      {days.map(({ day, papers }) => (
        <section key={day} aria-label={day}>
          <h3 className="px-2.5 pt-3 pb-1 text-small text-muted-foreground">{day}</h3>
          <ul>
            {papers.map((paper) => (
              <Row key={paper.path} chatId={chatId} paper={paper} onChoose={choose} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function byDay(papers: readonly PaperOfChat[], now: number): { day: string; papers: PaperOfChat[] }[] {
  const days: { day: string; papers: PaperOfChat[] }[] = [];
  for (const paper of papers) {
    const day = dayName(paper.at, now);
    if (days.at(-1)?.day === day) days.at(-1)!.papers.push(paper);
    else days.push({ day, papers: [paper] });
  }
  return days;
}

/** Up and down as in every list. With a preview open the next one shows its own. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (by === 0) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("button[data-row]")];
  const next = rows[rows.indexOf(document.activeElement as HTMLElement) + by];
  event.preventDefault();
  next?.focus();
}

interface RowProps {
  chatId: string;
  paper: PaperOfChat;
  onChoose(paper: Wanted): void;
}

function Row({ chatId, paper, onChoose }: RowProps) {
  const { path, name, kind, how, at, memberId } = paper;
  const people = usePeople();
  const words = text.papers.ofChat;
  const wanted: Wanted = { path, name, kind, by: memberId };
  const who = memberId === undefined ? words.fromYou : words[how === "changed" ? "changed" : "made"](people.name(memberId));
  return (
    <li>
      <button
        type="button"
        data-row
        onClick={(event) => onChoose({ ...wanted, page: pageInPreview(event.currentTarget, path) })}
        onPointerMove={(event) => pointAt(event, chatId, wanted)}
        onPointerLeave={pointAway}
        onKeyDown={(event) => {
          if (event.key !== " ") return;
          event.preventDefault();
          showByKeys(event.currentTarget, chatId, wanted);
        }}
        onFocus={(event) => {
          if (pointed.get()?.by === "keys") showByKeys(event.currentTarget, chatId, wanted);
        }}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Element && event.relatedTarget.matches("[data-row]"))) closePreview();
        }}
        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-hover"
      >
        <Thumb chatId={chatId} paper={paper} />
        <span className="min-w-0 flex-1">
          <MiddleName name={name} />
          <span className="block truncate text-small text-muted-foreground tabular-nums">
            {who}, {clock(at)}
          </span>
        </span>
      </button>
    </li>
  );
}

/** A page is known by its look sooner than by its name. */
function Thumb({ chatId, paper: { path, kind, changed } }: { chatId: string; paper: PaperOfChat }) {
  const [hasFailed, setFailed] = useState(false);
  const isDrawn = (kind === "pdf" || kind === "picture") && !hasFailed;
  return (
    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-sunken text-muted-foreground">
      {isDrawn ? (
        <img
          src={pageAddress(chatId, path, changed ?? "", 480)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="size-full object-cover object-top"
        />
      ) : (
        <KindIcon kind={kind} className="size-4.5" />
      )}
    </span>
  );
}
