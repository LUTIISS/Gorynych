import { Download, File, ImageOff } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { fileAddress } from "@/api/calls";
import type { Attachment, Extent } from "@/api/types";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { useSession } from "@/state/session";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { Mark } from "./chosen-files";
import { FileWords } from "./file-words";
import { way } from "./files";
import { isHere, pictureAddress } from "./own";
import { isTiny, ratioOfMany, shapeOfOne } from "./shape";
import { NOTHING } from "./way";

/** What stands beside the words of a message in the chat: pictures to be opened, and files to be saved. */
export function MessageFiles({ files }: { files: readonly Attachment[] }) {
  const overlay = useOverlay();
  return (
    <Together
      pictures={files.flatMap((file) =>
        file.picture
          ? {
              key: file.id,
              extent: file.picture,
              face: <Picture file={file} onOpen={() => overlay.open("picture", file.id)} />,
            }
          : [],
      )}
    >
      {files.map((file) => (file.picture ? null : <SavedFile key={file.id} file={file} />))}
    </Together>
  );
}

/** The same while the message waits for them, drawn from what the page has. */
export function GoingFiles({ of }: { of: string }) {
  const { files } = useStore(way.held, (all) => all[of] ?? NOTHING);
  return (
    <Together
      pictures={files.flatMap((file) => {
        if (file.kind !== "picture") return [];
        const { key, name, look, extent = SQUARE, state } = file;
        const face = (
          <span className={frame}>
            {look ? <img src={look} alt={name} className={cn(fill(extent), state !== "there" && "opacity-45")} /> : null}
            {state === "there" ? null : (
              <span className="absolute inset-0 m-auto flex size-fit rounded-full bg-card p-1.5">
                <Mark file={file} />
              </span>
            )}
          </span>
        );
        return { key, extent, face };
      })}
    >
      {files.map((file) =>
        file.kind === "picture" ? null : (
          <span key={file.key} className={line}>
            <Mark file={file} />
            <FileWords name={file.name} size={file.size} />
          </span>
        ),
      )}
    </Together>
  );
}

/** Nobody has looked at it yet. */
const SQUARE: Extent = { width: 160, height: 160 };

const frame = "relative flex size-full overflow-hidden rounded-lg border bg-hover";
const line = "flex min-h-14 max-w-full min-w-0 items-center gap-3 rounded-lg border bg-card py-2 ps-3 pe-3.5";
const fill = (extent: Extent) => cn("size-full", isTiny(extent) ? "object-scale-down" : "object-cover");

interface TogetherProps {
  pictures: { key: string; extent: Extent; face: ReactNode }[];
  /** The other files. */
  children: ReactNode[];
}

/** One picture stands large, several share a grid, and what is no picture goes below. All of it has its place at once. */
function Together({ pictures, children }: TogetherProps) {
  const [first] = pictures;
  const hasOthers = children.some((child) => child !== null);
  return (
    <div className="flex flex-col gap-2">
      {first && pictures.length === 1 ? <One extent={first.extent}>{first.face}</One> : null}
      {pictures.length > 1 ? <Many pictures={pictures} /> : null}
      {hasOthers ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

function One({ extent, children }: { extent: Extent; children: ReactNode }) {
  const { ratio, width } = shapeOfOne(extent);
  return (
    // Without a least height: a loaded picture would push it out of its shape.
    <div className="min-h-0 max-w-full" style={{ width, aspectRatio: ratio }}>
      {children}
    </div>
  );
}

function Many({ pictures }: Pick<TogetherProps, "pictures">) {
  const ratio = ratioOfMany(pictures.map(({ extent }) => extent));
  return (
    // A tall one takes as much ground as a wide one.
    <div className="pictures" style={{ "--side": Math.sqrt(ratio) } as CSSProperties}>
      {pictures.map(({ key, face }) => (
        <div key={key} className="min-h-0" style={{ aspectRatio: ratio }}>
          {face}
        </div>
      ))}
    </div>
  );
}

function Picture({ file, onOpen }: { file: Attachment; onOpen(): void }) {
  const [isBroken, setBroken] = useState(false);
  // It was asked for while there was no way to the Mac, or before the person had shown a face.
  const way = useSession(({ phase, lost }) => `${phase} ${lost}`);
  useEffect(() => setBroken(false), [way]);
  return (
    <button type="button" aria-haspopup="dialog" onClick={isBroken ? () => setBroken(false) : onOpen} className={frame}>
      {isBroken ? (
        <span className="flex size-full flex-col items-center justify-center gap-1 p-2 text-small text-muted-foreground">
          <ImageOff aria-hidden="true" className="size-5" />
          <span className="max-w-full truncate">{file.name}</span>
        </span>
      ) : (
        <img
          src={pictureAddress(file)}
          alt={file.name}
          loading="lazy"
          // The bubble of a message that has just arrived takes the place of the one that waited, and must not blink.
          decoding={isHere(file) ? "sync" : "async"}
          onError={() => setBroken(true)}
          className={fill(file.picture!)}
        />
      )}
    </button>
  );
}

function SavedFile({ file: { id, name, size } }: { file: Attachment }) {
  return (
    <a
      href={fileAddress(id)}
      download={name}
      title={name}
      className={cn(line, "transition-colors duration-150 hover:border-input")}
    >
      <File aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      <span className="sr-only">{text.files.save}: </span>
      <FileWords name={name} size={size} />
      <Download aria-hidden="true" className="ms-1 size-4 shrink-0 text-muted-foreground" />
    </a>
  );
}
