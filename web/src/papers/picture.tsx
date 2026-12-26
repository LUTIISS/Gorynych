import { ImageOff } from "lucide-react";
import { type CSSProperties, use, useEffect, useRef, useState } from "react";
import { pageAddress, paperAddress } from "@/api/calls";
import type { Extent, Sight } from "@/api/types";
import { useZoom } from "@/files/use-zoom";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { WayContext } from "./folder-row";
import { Foot, Note } from "./foot";
import { widthFor } from "./layout";
import { useRoom } from "./pages";
import { useMayPull } from "./pull";
import { prepare } from "./use-sight";

interface PictureProps {
  chatId: string;
  sight: Sight;
  picture: NonNullable<Sight["picture"]>;
  note?: string;
}

const nothing = () => {};

/** As wide as it stands there, and sharp as well when somebody looks closer. */
function addressOf(chatId: string, { path, version }: Sight, { width, height, plain }: PictureProps["picture"], room: Extent, isCloser = false) {
  if (plain) return paperAddress(chatId, path, version);
  const seen = Math.min(width, room.width, room.height * (width / height));
  const wanted = seen * (globalThis.devicePixelRatio || 1) * (isCloser ? 3 : 1);
  return pageAddress(chatId, path, version, widthFor(Math.max(wanted, wanted * (height / width))));
}

/** The one that is leafed to next is here already when somebody goes there. */
async function fetchAhead(chatId: string, path: string, room: Extent) {
  const sight = await prepare(chatId, path);
  if (sight?.picture) new Image().src = addressOf(chatId, sight, sight.picture, room);
}

/** A picture as a whole, and closer with two fingers or a press. Of a very large one the Mac draws a copy that fits. */
export function PaperPicture({ chatId, sight, picture: whole, note }: PictureProps) {
  const { name } = sight;
  const { width, height } = whole;
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const room = useRoom(stage);
  const [broken, setBroken] = useState<string>();
  const way = use(WayContext);
  const { view, isHeld, hands } = useZoom({ stage, picture, onSwipe: way?.go ?? nothing, onBeside: nothing });
  useMayPull(() => view.scale === 1);

  const address = room && addressOf(chatId, sight, whole, room, view.scale > 1);
  const isBroken = address !== undefined && broken === address;
  // First the one that somebody looks at, and then the two beside it.
  const [isThere, setThere] = useState(false);
  useEffect(() => {
    if (!isThere || !room) return;
    for (const beside of [way?.next, way?.previous]) if (beside?.kind === "picture") void fetchAhead(chatId, beside.path, room);
  }, [isThere, way, chatId, room]);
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
            onLoad={() => setThere(true)}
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
