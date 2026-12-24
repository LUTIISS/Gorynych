import { ImageOff } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { pageAddress, paperAddress } from "@/api/calls";
import type { Sight } from "@/api/types";
import { useZoom } from "@/files/use-zoom";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { Foot, Note } from "./foot";
import { widthFor } from "./layout";
import { useRoom } from "./pages";
import { useMayPull } from "./pull";

interface PictureProps {
  chatId: string;
  sight: Sight;
  picture: NonNullable<Sight["picture"]>;
  note?: string;
}

const nothing = () => {};

/** A picture as a whole, and closer with two fingers or a press. Of a very large one the Mac draws a copy that fits. */
export function PaperPicture({ chatId, sight: { path, name, version }, picture: { width, height, plain }, note }: PictureProps) {
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const room = useRoom(stage);
  const [broken, setBroken] = useState<string>();
  const { view, isHeld, hands } = useZoom({ stage, picture, onSwipe: nothing, onBeside: nothing });
  useMayPull(() => view.scale === 1);

  // As wide as it stands there, and sharp as well when somebody looks closer.
  const seen = room ? Math.min(width, room.width, room.height * (width / height)) : 0;
  const wanted = seen * (globalThis.devicePixelRatio || 1) * (view.scale > 1 ? 3 : 1);
  const longest = widthFor(Math.max(wanted, wanted * (height / width)));
  const address = plain ? paperAddress(chatId, path, version) : pageAddress(chatId, path, version, longest);
  const isBroken = broken === address;
  return (
    <>
      <div
        ref={stage}
        {...hands}
        className="picture-stage relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-sunken select-none"
      >
        {room ? (
          <img
            ref={picture}
            src={address}
            alt={name}
            draggable={false}
            onError={() => setBroken(address)}
            className={cn(
              "whole-picture shrink-0 cursor-zoom-in bg-hover",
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
        ) : null}
        {isBroken ? (
          <p role="alert" className="absolute flex items-center gap-2 text-small text-muted-foreground">
            <ImageOff aria-hidden="true" className="size-5" />
            {text.papers.pictureFailed}
          </p>
        ) : null}
      </div>
      {note ? <Note>{note}</Note> : null}
      <Foot />
    </>
  );
}
