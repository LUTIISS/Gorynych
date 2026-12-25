import { ChevronLeft, ChevronRight, Download, ImageOff, Maximize2, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { fileAddress } from "@/api/calls";
import type { Attachment } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { isInstalled } from "@/lib/device";
import { kindText, sizeText } from "@/lib/size";
import { inApp } from "@/lib/windows";
import { useShown } from "@/messages/looking";
import { useData } from "@/state/data";
import { text } from "@/text";
import { pictureAddress } from "./own";
import { useZoom } from "./use-zoom";

interface PictureViewerProps {
  open: boolean;
  /** The picture that is shown. */
  id: string | null;
  chatId: string | undefined;
  /** Another one of the same message. */
  onShow(id: string): void;
  onClose(): void;
}

/** A picture of a message, over everything and as a whole. */
export function PictureViewer({ open, id, chatId, onShow, onClose }: PictureViewerProps) {
  const pictures = usePicturesBeside(id, chatId);
  const place = pictures.findIndex((picture) => picture.id === id);
  return (
    <Dialog.Root open={open && place !== -1} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top h-app bg-sunken data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
          {place === -1 ? null : <Content pictures={pictures} place={place} onShow={onShow} onClose={onClose} />}
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** All pictures of the message that this one belongs to. */
function usePicturesBeside(id: string | null, chatId: string | undefined): Attachment[] {
  const chat = useData((data) => data.chats.find((one) => one.id === chatId));
  const { events } = useShown(chat);
  const outbox = useData((data) => data.outbox);
  return useMemo(() => {
    const said = events.map(({ body }) => (body.kind === "user" ? body.files : undefined));
    const beside = [...said, ...outbox.map(({ files }) => files)].find((files) => files?.some((file) => file.id === id));
    return beside?.filter(({ picture }) => picture) ?? [];
  }, [events, outbox, id]);
}

interface ContentProps extends Pick<PictureViewerProps, "onShow" | "onClose"> {
  pictures: Attachment[];
  place: number;
}

const words = text.files.viewer;

function Content({ pictures, place, onShow, onClose }: ContentProps) {
  const returnFocus = useFocusReturn();
  const file = pictures[place]!;
  const hasOthers = pictures.length > 1;
  const original = useOriginal(file);
  const walk = (by: 1 | -1) => {
    if (hasOthers) onShow(pictures.at((place + by) % pictures.length)!.id);
  };
  const onKeyDown = ({ key }: KeyboardEvent) => {
    if (key === "ArrowRight") walk(1);
    if (key === "ArrowLeft") walk(-1);
  };
  const actions = (className: string) => (
    <div className={cn("flex gap-2", className)}>
      <Button asChild>
        <a href={fileAddress(file.id)} target="_blank" rel="noopener" onClick={original.onOpen}>
          <Maximize2 />
          {words.original}
        </a>
      </Button>
      <Button asChild>
        <a href={fileAddress(file.id)} download={file.name}>
          <Download />
          {text.common.save}
        </a>
      </Button>
    </div>
  );
  return (
    <Dialog.Content
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).focus();
      }}
      onCloseAutoFocus={returnFocus}
      onKeyDown={onKeyDown}
      className="flex h-full flex-col outline-none"
    >
      <header className="flex shrink-0 items-center gap-2 border-b bg-card ps-4 pe-1.5 pt-safe-top md:ps-5 md:pe-2.5">
        <div className="min-w-0 flex-1 py-2">
          <Dialog.Title className="truncate text-title font-semibold" title={file.name}>
            {file.name}
          </Dialog.Title>
          <p className="flex gap-3 text-small text-muted-foreground tabular-nums">
            {hasOthers ? <span>{words.place(place + 1, pictures.length)}</span> : null}
            <span>
              {kindText(file.name)} {sizeText(file.size)}
            </span>
          </p>
          <p role="status" className="sr-only">
            {hasOthers ? `${file.name}, ${words.place(place + 1, pictures.length)}` : null}
          </p>
        </div>
        {actions("max-md:hidden")}
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label={text.common.close}>
            <X />
          </Button>
        </Dialog.Close>
      </header>
      <div className="relative flex min-h-0 flex-1">
        {/* The key begins every picture anew, as a whole and in the middle */}
        <Stage
          key={file.id}
          file={file}
          isOriginal={original.state === "shown"}
          isWide={!hasOthers}
          onSwipe={walk}
          onBeside={onClose}
        />
        {hasOthers ? (
          <>
            <Step label={words.previous} className="start-3 md:start-4" onPress={() => walk(-1)}>
              <ChevronLeft />
            </Step>
            <Step label={words.next} className="end-3 md:end-4" onPress={() => walk(1)}>
              <ChevronRight />
            </Step>
          </>
        ) : null}
        <p role="status" className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
          {original.state === "loading" || original.state === "failed" ? (
            <span className="rounded-lg border bg-card px-3 py-2 text-small shadow-soft">
              {original.state === "loading" ? words.originalComes : words.originalFailed}
            </span>
          ) : null}
        </p>
      </div>
      <footer className="flex shrink-0 justify-center border-t bg-card px-4 pt-2 above-home-bar md:hidden">
        {actions("w-full *:flex-1")}
      </footer>
    </Dialog.Content>
  );
}

interface StepProps {
  label: string;
  className: string;
  onPress(): void;
  children: ReactNode;
}

function Step({ label, className, onPress, children }: StepProps) {
  return (
    <Button
      size="icon"
      aria-label={label}
      title={label}
      onClick={onPress}
      // On a phone the picture is as wide as the screen, and there is mostly nothing at its foot.
      className={cn("absolute rounded-full bg-card shadow-soft max-md:bottom-3 md:inset-y-0 md:my-auto", className)}
    >
      {children}
    </Button>
  );
}

/**
 * A window of the app has no tabs, and a page on the Home Screen of a phone would have no way back from one. There the
 * original takes the place of the picture and comes closer.
 */
function useOriginal({ id }: Attachment) {
  const [asked, setAsked] = useState<{ id: string; state: "loading" | "shown" | "failed" }>();
  const bring = async () => {
    setAsked({ id, state: "loading" });
    const image = new Image();
    image.src = fileAddress(id);
    const state = await image.decode().then(
      () => "shown" as const,
      () => "failed" as const,
    );
    // Another picture may be shown by now.
    setAsked((now) => (now?.id === id ? { id, state } : now));
  };
  return {
    state: asked?.id === id ? asked.state : undefined,
    onOpen(event: MouseEvent) {
      if (!inApp() && !isInstalled()) return;
      event.preventDefault();
      void bring();
    },
  };
}

interface StageProps {
  file: Attachment;
  isOriginal: boolean;
  /** Nothing stands at the sides. */
  isWide: boolean;
  onSwipe(way: 1 | -1): void;
  onBeside(): void;
}

function Stage({ file, isOriginal, isWide, onSwipe, onBeside }: StageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [isBroken, setBroken] = useState(false);
  const { view, isHeld, hands, comeCloser } = useZoom({ stage, picture, onSwipe, onBeside });
  const { width, height } = file.picture!;
  return (
    <div
      ref={stage}
      {...hands}
      className={cn(
        "picture-stage flex flex-1 touch-none items-center justify-center overflow-hidden select-none",
        !isWide && "between-steps",
      )}
    >
      <img
        ref={picture}
        src={isOriginal ? fileAddress(file.id) : pictureAddress(file)}
        alt={file.name}
        draggable={false}
        onLoad={() => isOriginal && comeCloser()}
        onError={() => setBroken(true)}
        className={cn(
          "whole-picture shrink-0 cursor-zoom-in bg-hover shadow-soft",
          view.scale > 1 && (isHeld ? "cursor-grabbing" : "cursor-zoom-out"),
          !isHeld && "transition-transform duration-200 ease-out",
          isBroken && "invisible",
        )}
        style={
          {
            "--wide": `${width}px`,
            "--ratio": width / height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          } as CSSProperties
        }
      />
      {isBroken ? (
        <p role="alert" className="absolute flex items-center gap-2 text-small text-muted-foreground">
          <ImageOff aria-hidden="true" className="size-5" />
          {words.failed}
        </p>
      ) : null}
    </div>
  );
}
