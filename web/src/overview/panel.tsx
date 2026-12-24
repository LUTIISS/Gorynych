import { AppWindow, ChevronLeft, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { useRoute } from "wouter";
import type { Project } from "@/api/types";
import { Broken } from "@/components/broken";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { SPACIOUS, TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { openOverviewWindow } from "@/lib/windows";
import { arrange, clampWidth, NARROWEST, useArrangement, WIDEST } from "@/overview/arrangement";
import type { Say } from "@/overview/context";
import { OverviewHead } from "@/overview/head";
import { Overview } from "@/overview/overview";
import { useIsOut } from "@/overview/own-window";
import { useSayInChat } from "@/overview/say";
import { useData } from "@/state/data";
import { letNoticeBe } from "@/state/notice";
import { text } from "@/text";

const titleStyle = "truncate text-title font-semibold outline-none";

/** The project of the chat that is open, in a window of its own as well. */
function useProjectOfChat(): Project | undefined {
  const [, inPage] = useRoute("/chat/:id");
  const [, alone] = useRoute("/w/:id");
  const id = (inPage ?? alone)?.id;
  const projectId = useData((data) => data.chats.find((chat) => chat.id === id)?.projectId);
  return useData((data) => data.projects.find((project) => project.id === projectId));
}

/**
 * Beside a chat, where there is room for both. It belongs to the frame of the page and not to the chat, so a walk from one
 * chat of a project to another leaves it as it is.
 */
export function OverviewPanel() {
  const project = useProjectOfChat();
  const isSpacious = useMedia(SPACIOUS);
  const isOut = useIsOut(project?.id);
  const { shown } = useArrangement();
  const say = useSayInChat();
  if (!project || !isSpacious || !shown || isOut) return null;
  return (
    <Resizable>
      <Broken key={project.id}>
        <OverviewHead project={project} title={<h2 className={titleStyle}>{text.overview.title}</h2>}>
          <ToWindow project={project} />
          <Tip label={text.overview.hide}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.overview.hide}
              onClick={() => arrange({ shown: false })}
              className="[&_svg]:size-4"
            >
              <X />
            </Button>
          </Tip>
        </OverviewHead>
        <Body project={project} say={say} />
      </Broken>
    </Resizable>
  );
}

function Body({ project, say }: { project: Project; say: Say | undefined }) {
  return (
    <div className="scroller quiet-scrollbar min-h-0 flex-1 pb-safe-bottom">
      <Overview project={project} say={say} />
    </div>
  );
}

function ToWindow({ project }: { project: Project }) {
  const touch = useMedia(TOUCH);
  if (touch) return null;
  return (
    <Tip label={text.windows.open}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={text.windows.open}
        onClick={() => openOverviewWindow(project.id)}
        className="[&_svg]:size-4"
      >
        <AppWindow />
      </Button>
    </Tip>
  );
}

const STEP = 16;

/** Its left edge can be pulled, and the arrows do the same. The Mac hears of a width only when the hand lets go. */
function Resizable({ children }: { children: ReactNode }) {
  const { width: kept } = useArrangement();
  const [pulled, setPulled] = useState<number>();
  const from = useRef({ x: 0, width: 0 });
  const width = pulled ?? kept;

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, width };
    setPulled(width);
  };
  const pull = (event: PointerEvent) => {
    if (pulled !== undefined) setPulled(clampWidth(from.current.width + from.current.x - event.clientX));
  };
  const end = () => {
    if (pulled !== undefined && pulled !== kept) arrange({ width: pulled });
    setPulled(undefined);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? STEP : event.key === "ArrowRight" ? -STEP : 0;
    if (by === 0) return;
    event.preventDefault();
    arrange({ width: clampWidth(kept + by) });
  };

  return (
    <aside
      aria-label={text.overview.title}
      style={{ width }}
      className="relative flex shrink-0 flex-col border-s bg-sidebar"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={text.overview.width}
        aria-valuemin={NARROWEST}
        aria-valuemax={WIDEST}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={begin}
        onPointerMove={pull}
        onPointerUp={end}
        onPointerCancel={() => setPulled(undefined)}
        onKeyDown={onKeyDown}
        className="group/edge absolute inset-y-0 -start-1.5 z-10 w-3 cursor-col-resize touch-none outline-none"
      >
        <span className="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 bg-ring opacity-0 transition-opacity duration-150 group-hover/edge:opacity-60 group-focus-visible/edge:opacity-100 group-active/edge:opacity-100" />
      </div>
      {children}
    </aside>
  );
}

/** Where there is no room beside the chat it lies over it, and on a phone it takes the whole screen. It has an address. */
export function OverviewDrawer() {
  const project = useProjectOfChat();
  const isSpacious = useMedia(SPACIOUS);
  const isOut = useIsOut(project?.id);
  const { name, close } = useOverlay();
  const open = name === "overview" && !isSpacious && !isOut && project !== undefined;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app justify-end bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
          {project ? <DrawerContent project={project} /> : null}
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DrawerContent({ project }: { project: Project }) {
  const wide = useMedia(WIDE);
  const { width } = useArrangement();
  const { leave } = useOverlay();
  const say = useSayInChat(leave);
  const returnFocus = useFocusReturn();
  return (
    <Dialog.Content
      data-drawer
      aria-describedby={undefined}
      style={{ width: wide ? width : undefined }}
      onOpenAutoFocus={(event) => {
        // Otherwise the first thing in focus would be the button that closes what has just been opened.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      onCloseAutoFocus={returnFocus}
      onInteractOutside={letNoticeBe}
      onEscapeKeyDown={(event) => {
        // The first one only leaves the line that is being written.
        if (event.target instanceof HTMLElement && event.target.dataset.line !== undefined) event.preventDefault();
      }}
      className="flex h-full w-full flex-col bg-sidebar shadow-soft outline-none data-[state=closed]:animate-aside-out data-[state=open]:animate-aside-in md:w-auto md:border-s"
    >
      <Broken>
        <OverviewHead
          project={project}
          title={<Dialog.Title className={titleStyle}>{text.overview.title}</Dialog.Title>}
          before={
            <Dialog.Close asChild>
              <Button data-before variant="ghost" size="icon" aria-label={text.common.back} className="md:hidden">
                <ChevronLeft />
              </Button>
            </Dialog.Close>
          }
        >
          {wide ? <ToWindow project={project} /> : null}
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" aria-label={text.common.close} className="max-md:hidden [&_svg]:size-4">
              <X />
            </Button>
          </Dialog.Close>
        </OverviewHead>
        <Body project={project} say={say} />
      </Broken>
    </Dialog.Content>
  );
}
